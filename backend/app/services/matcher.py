"""
Scheme matching by rules: one generic engine for every scheme. The rules decide; the LLM never
chooses schemes (it only translates the cards).

Every scheme is described the same way, as Criteria: a list of Conditions (kind, value, weight),
plus "open to everyone from age X" and "a guardian may apply for a child". The conditions come
from data, never from code written for one scheme:
  verified schemes  -> RULES in eligibility.py          (criteria_from_rule)
  indexed schemes   -> conditions read from their text   (criteria_from_tags, scheme_tags.py)

Each condition is checked against the profile and comes out MET, FAILED or UNKNOWN:
  any FAILED            -> "no": left out
  all MET               -> "eligible"
  otherwise             -> "maybe": the UNKNOWN ones are listed for the person to confirm
Unknown is never failed: a missing profile field or a condition the profile can't show asks
the person instead of hiding the scheme.

Ranking: a condition's weight says how much it narrows who the scheme is for (a scheme for
farmers, or for SC students, is more about this person than one for "any resident"). Score =
weights of the MET conditions; each thing to confirm costs a little. Indexed schemes are shown
only with score >= 3 (aimed at something in the profile); verified ones whenever not ruled out.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Any, Callable

from app.services import scheme_store
from app.services.eligibility import ADULT_AGE, RULES, Rule, parse_age
from app.services.scheme_reference import SCHEMES
from app.services.scheme_tags import SPECIFIC_GROUPS

# How people describe their work -> the occupation groups the conditions use.
_WORK = {
    "farmer": r"farm|kisan|kheti|khedut|agricultur|cultivat|किसान|खेती|કિસાન|ખેડૂત|ખેતી|ਕਿਸਾਨ|ਖੇਤੀ|zamindar|dairy|animal husbandry",
    "student": r"student|studying|college|school|छात्र|विद्यार्थी|વિદ્યાર્થી|ਵਿਦਿਆਰਥੀ",
    "business": r"business|shop|trader|merchant|entrepreneur|self.employ|dukan|व्यापार|दुकान|વેપાર|દુકાન|ਕਾਰੋਬਾਰ|ਦੁਕਾਨ",
    "vendor": r"vendor|hawker|thela|rehri|रेहड़ी|ठेला|फेरीवाला|ਰੇਹੜੀ|લારી",
    "artisan": r"artisan|weaver|potter|carpenter|blacksmith|goldsmith|tailor|cobbler|barber|mason|craft|kumhar|lohar|darzi|बुनकर|कारीगर|કારીગર|ਕਾਰੀਗਰ",
    "worker": r"labou?r|worker|mazdoor|majdoor|driver|helper|maid|domestic|construction|daily wage|rickshaw|security guard|मजदूर|श्रमिक|મજૂર|ਮਜ਼ਦੂਰ",
    "construction": r"construction|mason|मिस्त्री|राजमिस्त्री",
    "fisher": r"fisher|machhi|मछुआ|માછીમાર|ਮਛੇਰ",
    "ex-servicemen": r"ex.?servicem|army|veteran|retired soldier|fauji",
    "sports": r"sports|athlete|player",
    "teacher": r"teacher|lecturer|professor|शिक्षक|અધ્યાપક|ਅਧਿਆਪਕ",
}
_NO_WORK = r"^(none|no|nothing|unemployed|housewife|homemaker|retired|not working|गृहिणी|बेरोजगार)$"

_YES = {"yes", "y", "true", "हाँ", "हां", "હા", "ਹਾਂ"}
_NO = {"no", "n", "false", "नहीं", "ના", "ਨਹੀਂ"}


def _yn(value) -> bool | None:
    v = str(value or "").strip().lower()
    return True if v in _YES else False if v in _NO else None


def _money(value) -> int | None:
    t = str(value or "").lower().replace(",", "")
    m = re.search(r"\d+(?:\.\d+)?", t)
    if not m:
        return None
    n = float(m.group())
    if re.search(r"lakh|lac|लाख|લાખ|ਲੱਖ", t):
        n *= 100_000
    return int(n)


def _rupees(n: int) -> str:
    return f"₹{n / 100_000:g} lakh" if n >= 100_000 else f"₹{n:,}"


# ---------------------------------------------------------------- the person

@dataclass
class Facts:
    age: int | None
    female: bool | None
    category: str | None          # SC | ST | OBC | EWS | General
    minority: bool | None
    own_income: int | None        # per year
    family_income: int | None     # per year
    work: set[str] | None         # None: not known
    student: bool | None
    disability: bool | None
    govt_employee: bool | None
    residence: str | None         # Rural | Urban
    state: str | None
    marital: str | None           # Single | Married | Widowed | Divorced


def facts_of(p: dict) -> Facts:
    gender = str(p.get("gender") or "").strip().lower()
    female = True if gender in ("female", "f", "woman") else False if gender in ("male", "m", "man", "transgender") else None
    cat = str(p.get("category") or "").strip().upper()
    category = {"GENERAL": "General", "GEN": "General", "SC": "SC", "ST": "ST", "OBC": "OBC", "EWS": "EWS"}.get(cat)
    occ = str(p.get("occupation") or "").strip().lower()
    work = {w for w, pat in _WORK.items() if re.search(pat, occ)} if occ else None
    if occ and not work and re.match(_NO_WORK, occ):
        work = set()
    student = _yn(p.get("student"))
    if student is None and work is not None:
        # Their stated work answers it: "student" yes; "farmer" or "housewife" no.
        student = "student" in work
    residence = str(p.get("residence") or "").strip().title() or None
    marital = str(p.get("marital_status") or "").strip().title() or None
    return Facts(
        age=parse_age(p.get("age")), female=female, category=category, minority=_yn(p.get("minority")),
        own_income=_money(p.get("income")), family_income=_money(p.get("family_income")),
        work=work if (work or occ) else None, student=student, disability=_yn(p.get("disability")),
        govt_employee=_yn(p.get("govt_employee")), residence=residence if residence in ("Rural", "Urban") else None,
        state=str(p.get("state") or "").strip() or None,
        marital=marital if marital in ("Single", "Married", "Widowed", "Divorced") else None,
    )


# ---------------------------------------------------------------- conditions

MET, FAILED, UNKNOWN = "met", "failed", "unknown"


@dataclass(frozen=True)
class Condition:
    kind: str           # a key of EVALUATORS
    value: Any = None
    weight: int = 0     # how much it narrows who the scheme is for (ranking only)


@dataclass
class Criteria:
    conditions: list[Condition] = field(default_factory=list)
    open_from_age: int | None = None   # everyone this old qualifies, whatever else applies
    guardian_ok: bool = False          # a child can benefit, with a parent or guardian applying


# An evaluator returns (state, text): for MET the reason shown, for UNKNOWN what to confirm,
# for FAILED why it was ruled out (logged).
Result = tuple[str, str]


def _age(value, f: Facts) -> Result:
    lo, hi, guardian_ok = value
    span = f"{lo or 0}–{hi}" if hi else f"{lo}+"
    if f.age is None:
        return UNKNOWN, f"Age {span}"
    if hi is not None and f.age > hi:
        return FAILED, f"age limit {span}"
    if lo is not None and f.age < lo:
        if guardian_ok and f.age < ADULT_AGE:
            return MET, "A parent or guardian applies for you"
        return FAILED, f"age limit {span}"
    return MET, (f"For people aged {lo}+" if lo and lo >= 55 else f"Your age fits ({span})")


def _female(_, f: Facts) -> Result:
    return {True: (MET, "For women"), False: (FAILED, "for women")}.get(f.female, (UNKNOWN, "This scheme is for women"))


def _category(cats, f: Facts) -> Result:
    if f.category is None:
        return UNKNOWN, f"You belong to: {', '.join(cats)}"
    if f.category in cats:
        return MET, "For the general category" if f.category == "General" else f"For {f.category} applicants"
    return FAILED, f"for {', '.join(cats)}"


def _flag(field_name: str, met: str, failed: str, confirm: str) -> Callable[[Any, Facts], Result]:
    def check(_, f: Facts) -> Result:
        v = getattr(f, field_name)
        return (MET, met) if v else (FAILED, failed) if v is False else (UNKNOWN, confirm)
    return check


def _household_income(limit, f: Facts) -> Result:
    income = f.family_income if f.family_income is not None else f.own_income
    if income is None:
        return UNKNOWN, f"Income up to {_rupees(limit)} a year"
    return (MET, f"Income up to {_rupees(limit)} a year") if income <= limit else (FAILED, "income above limit")


def _own_income(limit, f: Facts) -> Result:
    if f.own_income is None:
        return UNKNOWN, f"You earn up to {_rupees(limit // 12)} a month"
    return (MET, f"Your income is within {_rupees(limit // 12)} a month") if f.own_income <= limit else (FAILED, "own income above limit")


def _occupation(groups, f: Facts) -> Result:
    groups = set(groups)
    # A scheme for a specific group (construction board members, bonded labourers...) needs that
    # group; being a "worker" in general isn't enough.
    needed = groups & SPECIFIC_GROUPS or groups
    if f.work is None:
        return UNKNOWN, f"Your work: {' / '.join(sorted(needed))}"
    overlap = f.work & needed
    return (MET, f"For your kind of work ({', '.join(sorted(overlap))})") if overlap else (FAILED, f"for {', '.join(sorted(needed))}")


def _not_student(f: Facts) -> bool:
    """Said no, or nothing says so and they are past the usual age for study."""
    if f.age is not None and f.age < ADULT_AGE:
        return False
    return f.student is False or (f.student is None and f.age is not None and f.age >= 35)


def _student(_, f: Facts) -> Result:
    if f.student:
        return MET, "For students"
    return (FAILED, "for students") if _not_student(f) else (UNKNOWN, "You are a student")


def _not_govt(_, f: Facts) -> Result:
    # Unknown counts as met: most people aren't government employees, and asking everyone is noise.
    return (FAILED, "government employees are excluded") if f.govt_employee else (MET, "")


def _residence(where, f: Facts) -> Result:
    place = "village" if where == "Rural" else "town or city"
    if f.residence is None:
        return UNKNOWN, f"You live in a {place}"
    return (MET, f"For people living in a {place}") if f.residence == where else (FAILED, f"for {where.lower()} areas")


def _state(states, f: Facts) -> Result:
    if f.state is None:
        return UNKNOWN, f"You live in {', '.join(states)}"
    return (MET, f"For people in {f.state}") if f.state in states else (FAILED, "other state")


def _life_stage(stage, f: Facts) -> Result:
    if stage == "girl":
        if f.female is False or (f.age is not None and f.age >= 30):
            return FAILED, "for girls"
        return (MET, "For girls and young women") if f.female and f.age is not None else (UNKNOWN, "This scheme is for girls")
    if stage == "youth":
        if f.age is None:
            return UNKNOWN, "This scheme is for young people"
        return (MET, "For young people") if 15 <= f.age <= 35 else (FAILED, "for young people")
    if stage == "pregnant":
        if f.female is False or (f.age is not None and not 15 <= f.age <= 49):
            return FAILED, "for pregnant women and new mothers"
        return UNKNOWN, "You are pregnant or have a baby"
    if stage == "widow":
        if f.female is False or f.marital in ("Single", "Married", "Divorced"):
            return FAILED, "for widows"
        return (MET, "For widows") if f.marital == "Widowed" else (UNKNOWN, "This scheme is for widows")
    return UNKNOWN, stage


EVALUATORS: dict[str, Callable[[Any, Facts], Result]] = {
    "age": _age,
    "female": _female,
    "category": _category,
    "minority": _flag("minority", "For minority communities", "for minorities", "You belong to a minority community"),
    "household_income": _household_income,
    "own_income": _own_income,
    "occupation": _occupation,
    "student": _student,
    "disability": _flag("disability", "For persons with disability", "for persons with disability",
                        "You have a disability certificate"),
    "not_govt_employee": _not_govt,
    "residence": _residence,
    "state": _state,
    "life_stage": _life_stage,
    "organisations": lambda _, f: (FAILED, "for organisations, not people"),
    "confirm": lambda text, f: (UNKNOWN, text),   # a condition the profile can't show
}

# Weights: how much a met condition says the scheme is aimed at this person.
W_OCCUPATION, W_GROUP, W_LIFE, W_SENIOR, W_FEMALE, W_PLACE, W_INCOME = 4, 3, 4, 4, 2, 1, 1


def _age_condition(lo, hi, guardian_ok=False) -> list[Condition]:
    if lo is None and hi is None:
        return []
    return [Condition("age", (lo, hi, guardian_ok), W_SENIOR if lo and lo >= 55 else 0)]


def criteria_from_rule(rule: Rule) -> Criteria:
    """A verified scheme's RULES entry, as conditions."""
    c: list[Condition] = _age_condition(rule.min_age, rule.max_age, rule.guardian_ok)
    if rule.female_only:
        c.append(Condition("female", None, 1))
    if rule.no_govt_employee:
        c.append(Condition("not_govt_employee"))
    if rule.occupations:
        c.append(Condition("occupation", tuple(rule.occupations), W_OCCUPATION))
    if rule.max_monthly_income is not None:
        c.append(Condition("own_income", rule.max_monthly_income * 12, W_INCOME))
    if rule.residence:
        c.append(Condition("residence", rule.residence, W_PLACE))
    if rule.students_only:
        c.append(Condition("student", None, W_OCCUPATION))
    c += [Condition("life_stage", s, W_LIFE) for s in rule.life_stages]
    c += [Condition("confirm", text) for text in rule.confirm]
    return Criteria(c, open_from_age=rule.open_from_age, guardian_ok=rule.guardian_ok)


def criteria_from_tags(t: dict, states: list[str]) -> Criteria:
    """An indexed scheme's conditions, as read from its text by scheme_tags.py."""
    c: list[Condition] = []
    if t.get("for_organisations"):
        c.append(Condition("organisations"))
    if "All" not in states:
        c.append(Condition("state", tuple(states), W_PLACE))
    c += _age_condition(t.get("min_age"), t.get("max_age"))
    if t.get("female_only") and not (t.get("for_girls") or t.get("for_widows") or t.get("for_pregnant")):
        c.append(Condition("female", None, W_FEMALE))
    cats = [x for x in t.get("categories", []) if x != "Minority"]
    if cats:
        c.append(Condition("category", tuple(cats), W_GROUP))
    elif "Minority" in t.get("categories", []):
        c.append(Condition("minority", None, W_GROUP))
    if t.get("max_annual_income"):
        c.append(Condition("household_income", t["max_annual_income"], W_INCOME))
    if t.get("for_students"):
        c.append(Condition("student", None, W_GROUP))
    if t.get("for_disability"):
        c.append(Condition("disability", None, W_GROUP))
    if t.get("occupations"):
        c.append(Condition("occupation", tuple(t["occupations"]), W_OCCUPATION))
    for stage, tag, weight in (("girl", "for_girls", 2), ("youth", "for_youth", 1),
                               ("pregnant", "for_pregnant", W_LIFE), ("widow", "for_widows", W_LIFE)):
        if t.get(tag):
            c.append(Condition("life_stage", stage, weight))
    if t.get("residence"):
        c.append(Condition("residence", t["residence"], W_PLACE))
    if t.get("needs_bpl"):
        c.append(Condition("confirm", "You have a BPL / Antyodaya ration card"))
    return Criteria(c)


@dataclass
class Verdict:
    status: str                    # eligible | maybe | no
    reasons: list[str] = field(default_factory=list)   # why it fits (shown), most specific first
    confirm: list[str] = field(default_factory=list)   # what to confirm (shown)
    blocked: str | None = None     # why it doesn't (logged)
    score: int = 0


def evaluate(criteria: Criteria, f: Facts) -> Verdict:
    """The one evaluation used for every scheme."""
    if criteria.open_from_age is not None and f.age is not None and f.age >= criteria.open_from_age:
        return Verdict("eligible", [f"Everyone aged {criteria.open_from_age} or more is covered"], score=5)
    met: list[tuple[int, str]] = []
    confirm: list[str] = []
    score = 0
    for cond in criteria.conditions:
        state, text = EVALUATORS[cond.kind](cond.value, f)
        if state == FAILED:
            return Verdict("no", blocked=text)
        if state == MET:
            score += cond.weight
            if text:
                met.append((cond.weight, text))
        else:
            confirm.append(text)
    met.sort(key=lambda wt: -wt[0])  # most specific reason first
    return Verdict("maybe" if confirm else "eligible", [t for _, t in met], confirm, score=score)


_CATEGORY_OF = {
    "PM-KISAN": "Agriculture", "PMFBY": "Agriculture", "KCC": "Agriculture", "PMKSY": "Agriculture",
    "PM-KMY": "Pension", "PM-SYM": "Pension", "APY": "Pension", "AB PM-JAY": "Health", "PMMY": "Business",
    "PM SVANidhi": "Business", "PM Vishwakarma": "Business", "PMUY": "Energy", "PMMVY": "Women", "SSY": "Women",
    "PMAY-G": "Housing", "PMAY-U": "Housing", "NSP": "Education", "PMJDY": "Banking", "PMJJBY": "Insurance",
    "PMSBY": "Insurance", "e-Shram": "Social Welfare",
}


_CARD_CATEGORY = (("agricultur", "Agriculture"), ("health", "Health"), ("education", "Education"),
                  ("skill", "Education"), ("business", "Business"), ("housing", "Housing"), ("women", "Women"),
                  ("energy", "Energy"), ("bank", "Banking"))


def _card_category(categories: list[str]) -> str:
    for c in categories:
        for key, label in _CARD_CATEGORY:
            if key in c.lower():
                return label
    return "Default"


def _short(text: str, n: int = 280) -> str:
    text = re.sub(r"\s+", " ", text or "").strip()
    if len(text) <= n:
        return text
    cut = text[:n]
    end = max(cut.rfind(". "), cut.rfind("। "))
    return (cut[:end + 1] if end > n // 2 else cut.rsplit(" ", 1)[0] + "…").strip()


def _docs(text: str) -> list[str]:
    parts = [p.strip(" .-•") for p in re.split(r"\n|(?<=[a-z)])\.\s+(?=[A-Z])", text or "")]
    return [p for p in parts if 3 < len(p) < 90][:6]


def _verified_card(code: str, v: Verdict) -> dict:
    name, _, hindi, facts, url = next(x for x in SCHEMES if x[1] == code)
    return {
        "id": code, "code": code, "title": f"{name} ({code})", "hindi_name": hindi,
        "description": facts, "eligibility": "; ".join(v.reasons) or "Open to most people",
        "benefits": facts, "category": _CATEGORY_OF.get(code, "Default"), "required_documents": [],
        "url": url, "verified": True, "level": "Central", "states": ["All"],
        "status": v.status, "reasons": v.reasons, "to_confirm": v.confirm,
        "source": "Checked against the official scheme website",
    }


def _indexed_card(s: dict, v: Verdict) -> dict:
    return {
        "id": s["id"], "code": None, "title": s["name"] + (f" ({s['short_title']})" if s["short_title"] and s["short_title"] not in s["name"] else ""),
        "description": _short(s["details"]), "eligibility": _short(s["eligibility"]),
        "benefits": _short(s["benefits"]), "category": _card_category(s["categories"]),
        "required_documents": _docs(s["documents"]), "url": s["url"] or scheme_store.MYSCHEME_SEARCH,
        "verified": False, "level": s["level"], "states": s["states"],
        "status": v.status, "reasons": v.reasons, "to_confirm": v.confirm, "source": s["source"],
    }


_VERIFIED_CRITERIA = {code: criteria_from_rule(rule) for code, rule in RULES.items()}


def assess_verified(code: str, f: Facts) -> Verdict:
    return evaluate(_VERIFIED_CRITERIA[code], f)


_INDEXED_CRITERIA: dict[str, Criteria] = {}


def assess_indexed(s: dict, f: Facts) -> Verdict:
    criteria = _INDEXED_CRITERIA.get(s["id"])
    if criteria is None:
        criteria = _INDEXED_CRITERIA[s["id"]] = criteria_from_tags(s["tags"], s["states"])
    return evaluate(criteria, f)


def _rank(v: Verdict, verified: bool) -> int:
    return v.score * 2 - min(len(v.confirm), 2) + (1 if v.status == "eligible" else 0) + (1 if verified else 0)


REPEAT_PENALTY = 4   # rank lost by each further scheme picked for the same main reason


def _aim(card: dict) -> str:
    reason = card["reasons"][0] if card["reasons"] else ""
    return "" if reason.startswith("Your age fits") else reason


def _diverse(ranked: list[tuple], n: int) -> list[tuple]:
    """The best n, picked one at a time, each scheme losing REPEAT_PENALTY of rank for every scheme
    already picked for the same main reason. So no single fact (say "farmer") takes every place: a
    farmer who is also a widow sees a widow pension, yet a third farm scheme still beats one that only
    fits by age."""
    pool, picked, seen = list(ranked), [], {}
    while pool and len(picked) < n:
        best = max(pool, key=lambda it: (it[0] - REPEAT_PENALTY * seen.get(_aim(it[-1]), 0), it[1]))
        pool.remove(best)
        picked.append(best)
        if aim := _aim(best[-1]):
            seen[aim] = seen.get(aim, 0) + 1
    return picked


MIN_INDEXED_SCORE = 3   # an indexed scheme must be aimed at something in the profile


def match(profile: dict, limit: int = 10, max_indexed: int = 6) -> tuple[list[dict], list[tuple[str, str]]]:
    """Cards for the schemes that fit, best first, and (code, reason) for the verified ones ruled out.
    Every scheme goes through the same evaluate(); only the source of its conditions differs."""
    f = facts_of(profile)
    ranked, ruled_out = [], []
    for code in RULES:
        v = assess_verified(code, f)
        if v.status == "no":
            ruled_out.append((code, v.blocked or ""))
        else:
            ranked.append((_rank(v, True), 1, _verified_card(code, v)))

    indexed = []
    for s in scheme_store.candidates(f.state):
        v = assess_indexed(s, f)
        if v.status != "no" and v.score >= MIN_INDEXED_SCORE:
            indexed.append((_rank(v, False), 0, _indexed_card(s, v)))
    indexed.sort(key=lambda x: -x[0])
    ranked += _diverse(indexed, max_indexed)
    ranked.sort(key=lambda x: (-x[0], -x[1]))
    return [c for *_, c in _diverse(ranked, limit)], ruled_out
