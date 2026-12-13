"""
Reads who a scheme is for out of its eligibility text: age limits, women only, caste
categories, an income ceiling, and whether it is meant for students, people with a
disability, BPL households, particular occupations, or organisations rather than people.

Deliberately conservative: a condition is only recorded when the text states it plainly.
Anything missed is left open, so a scheme is never hidden because of a misread sentence;
the matcher treats unknown conditions as "please confirm", not as "not eligible".
"""
from __future__ import annotations

import re
from dataclasses import asdict, dataclass, field

_SENTENCE = re.compile(r"(?<=[.;\n])\s+|\n+")
_AGE_CONTEXT = re.compile(r"\bage[ds]?\b|years? old|years? of age|\byrs\b", re.I)


@dataclass
class SchemeTags:
    min_age: int | None = None
    max_age: int | None = None
    female_only: bool = False
    categories: list[str] = field(default_factory=list)  # SC, ST, OBC, EWS, Minority: it is limited to these
    max_annual_income: int | None = None
    for_students: bool = False
    for_disability: bool = False
    needs_bpl: bool = False
    occupations: list[str] = field(default_factory=list)
    for_organisations: bool = False
    # Life stages the text is aimed at (matched against age, gender and marital status).
    for_girls: bool = False
    for_youth: bool = False
    for_pregnant: bool = False
    for_widows: bool = False
    residence: str | None = None   # "Rural" | "Urban" when it says it is only for one of them

    def to_dict(self) -> dict:
        return asdict(self)


def _sentences(text: str) -> list[str]:
    # List markers ("1.", "-", "•") start a new sentence, and must not become one themselves.
    text = re.sub(r"(?:^|\s)(?:\d{1,2}[.)]|[-•*])\s+", "\n", text or "")
    return [s.strip() for s in _SENTENCE.split(text) if s.strip(" .-")]


def _age_bounds(text: str) -> tuple[int | None, int | None]:
    lo = hi = None
    for s in _sentences(text):
        if not _AGE_CONTEXT.search(s):
            continue  # "resident for 15 years" is not an age
        t = s.lower()
        for a, b in re.findall(r"(\d{1,2})\s*(?:years?)?\s*(?:-|–|to|and)\s*(\d{1,3})\s*(?:years?|yrs)", t):
            a, b = int(a), int(b)
            if 0 <= a < b <= 100:
                lo, hi = (a if lo is None else min(lo, a)), (b if hi is None else max(hi, b))
        if lo is None:
            m = re.search(r"(\d{1,2})\s*(?:years?|yrs)\s*(?:of age\s*)?(?:or|and)\s*(?:above|more|older|over)", t)
            if m:
                lo = int(m.group(1))
        if hi is None:
            m = re.search(r"(\d{1,2})\s*(?:years?|yrs)\s*(?:of age\s*)?(?:or|and)\s*(?:below|less|younger|under)", t)
            if m and int(m.group(1)) > 5:
                hi = int(m.group(1))
        if lo is None:
            m = re.search(r"(?:at least|minimum(?: age)?(?: of)?|above|over|more than|not less than|attained(?: the age of)?)\s*(\d{1,2})\s*(?:years?|yrs)", t)
            if m:
                lo = int(m.group(1))
        if hi is None:
            m = re.search(r"(?:below|under|less than|not more than|maximum(?: age)?(?: of)?|up ?to|not exceed(?:ing)?|not be more than)\s*(\d{1,2})\s*(?:years?|yrs)", t)
            if m and int(m.group(1)) > 5:
                hi = int(m.group(1))
    if lo is not None and hi is not None and lo >= hi:
        return None, None
    return lo, hi


_FEMALE = re.compile(r"\b(wom[ae]n|girls?|female|widows?|mothers?|pregnant|lactating|daughters?|wives|wife)\b", re.I)
_MALE = re.compile(r"\b(men|male|boys?|man|husbands?|fathers?|sons?|transgender)\b", re.I)

_CATEGORY_PATTERNS = {
    "SC": r"scheduled castes?|\bsc\b",
    "ST": r"scheduled tribes?|\bst\b",
    "OBC": r"other backward|\bobcs?\b|backward class",
    "EWS": r"\bews\b|economically weaker",
    "Minority": r"minorit",
    "General": r"non-reserved|unreserved|general category",
}

_NAME_CATEGORY = {
    "SC": r"scheduled castes?|\(sc\)|\bsc students|for sc\b",
    "ST": r"scheduled tribes?|\(st\)|\bst students|for st\b",
    "OBC": r"\bobcs?\b|backward class",
    "Minority": r"minorit",
}


def name_of(extra: str) -> str:
    return (extra or "").split("\n", 1)[0]


_OCCUPATIONS = {
    "farmer": r"\bfarm(er|ers|ing)\b|cultivat|agricultur(ist|al labour)|land ?holding",
    "fisher": r"fisher(man|men|folk|ies)?\b",
    "artisan": r"artisans?|weavers?|craftsm[ae]n|handloom|handicraft",
    "vendor": r"street vendors?|hawkers?",
    "construction": r"construction workers?|building and other construction",
    "worker": r"unorgani[sz]ed|labou?rers?|daily wage|migrant workers?",
    "business": r"entrepreneur|\bmsmes?\b|enterprises?\b|start-?ups?\b|self[- ]employ",
    "ex-servicemen": r"ex-? ?servicem[ae]n|veterans?|armed forces",
    "sports": r"sports ?persons?|athletes?|players?\b",
    "teacher": r"\bteachers?\b|faculty|lecturers?",
    "bonded": r"bonded labou?r",
    "emigrant": r"emigra|overseas employment|pravasi|working abroad",
}

# Occupations that name a specific group: a scheme for one of them needs that group.
SPECIFIC_GROUPS = {"construction", "bonded", "emigrant", "ex-servicemen", "teacher", "sports", "fisher"}

_ORGANISATION = re.compile(
    r"^\W*(the\s+)?(applicant\s+)?(institutions?|organi[sz]ations?|ngos?|compan(y|ies)|societ(y|ies)|universit(y|ies)|"
    r"colleges?|schools?|hospitals?|panchayats?|co-?operatives?|fpos?|trusts?|firms?|banks?|industr(y|ies)|units?)\b", re.I)


def _income_limit(text: str) -> int | None:
    t = (text or "").lower().replace(",", "")
    m = re.search(
        r"income[^.;\n]{0,80}?(?:not exceed(?:ing)?|does not exceed|should not exceed|less than|below|up ?to|"
        r"not more than|should not be more than|maximum of|within|upper limit of|ceiling of)\s*(?:of\s*)?"
        r"(?:rs\.?|₹|inr)?\s*([\d.]+)\s*(lakhs?|lacs?|lakh|crore)?([^.;\n]{0,25})", t)
    if not m:
        return None
    try:
        value = float(m.group(1))
    except ValueError:
        return None
    unit, tail = m.group(2) or "", m.group(3) or ""
    if unit.startswith(("lakh", "lac")):
        value *= 100_000
    elif unit == "crore":
        value *= 10_000_000
    if "month" in tail or "month" in m.group(0)[:40]:
        value *= 12
    return int(value) if 10_000 <= value <= 10_000_000 else None


def extract_tags(eligibility: str, extra: str = "") -> SchemeTags:
    """eligibility: the scheme's eligibility text. extra: the name on its first line, then tags and
    details; used only for who it targets (occupation, caste in the name...), never for limits."""
    elig = eligibility or ""
    low = elig.lower()
    everything = f"{elig}\n{extra}".lower()
    tags = SchemeTags()
    tags.min_age, tags.max_age = _age_bounds(elig)
    # Women only when the first condition says so ("The applicant should be a woman...") and men are
    # never mentioned; a later "widows get extra" in a scheme for everyone doesn't count.
    first = next(iter(_sentences(elig)), "")
    tags.female_only = bool(_FEMALE.search(first)) and not _MALE.search(elig)

    # Only a stated requirement ("should belong to SC"), not "SC/ST applicants get more", or a scheme
    # whose very name says who it is for ("... for Scheduled Caste students").
    belong = " ".join(s for s in _sentences(low)
                      if re.search(r"(should|must|shall)\s+(belong|be\s+(from|of|a member of))|belonging to", s))
    found = [c for c, p in _CATEGORY_PATTERNS.items() if re.search(p, belong)]
    if found != ["General"] and re.search(r"all categor|any categor|irrespective", belong):
        found = []
    name = name_of(extra).lower()
    found += [c for c, p in _NAME_CATEGORY.items() if re.search(p, name) and c not in found]
    tags.categories = found

    tags.max_annual_income = _income_limit(elig)
    tags.for_students = bool(re.search(r"\bstudents?\b|studying|enrolled in|pursuing|scholar", low)
                             or re.search(r"scholarship|\bstudents?\b|fellowship|stipend", name_of(extra), re.I))
    tags.for_disability = bool(re.search(r"disab|divyang|handicap|\bpwds?\b|differently.abled|visual(ly)? impair|blind|deaf|hearing impair", low))
    tags.needs_bpl = bool(re.search(r"\bbpl\b|below (the )?poverty line|antyodaya", low))
    tags.occupations = [o for o, p in _OCCUPATIONS.items() if re.search(p, everything)]
    if set(tags.occupations) & SPECIFIC_GROUPS:
        # "construction workers" or "bonded labourers" is that group, not workers in general.
        tags.occupations = [o for o in tags.occupations if o != "worker"]
    # Who it is aimed at: said in its name or its first condition, not mentioned in passing
    # ("girl students get 30% of seats", "widows get priority").
    name_and_rules = f"{name_of(extra)}\n{first}"
    tags.for_girls = bool(re.search(r"\bgirls?\b|girl child|\bdaughters?\b|kanya|beti", name_and_rules, re.I))
    tags.for_youth = bool(re.search(r"\byouths?\b|young (people|persons?)|unemployed|job.?seekers?|coaching|"
                                    r"competitive exam|entrance exam|civil se[rw]|apprentice|internship|fellowship",
                                    name_and_rules, re.I))
    tags.for_pregnant = bool(re.search(r"pregnan|lactating|maternity|new(ly)?[ -]born|delivery|matru|janani",
                                       name_and_rules, re.I))
    tags.for_widows = bool(re.search(r"\bwidows?\b|vidhva|destitute wom", name_and_rules, re.I))
    if re.search(r"only (in|for) rural|rural areas? only|resident of (a )?rural|in rural areas?", low):
        tags.residence = "Rural"
    elif re.search(r"only (in|for) urban|urban areas? only|resident of (an )?urban|in urban areas?", low):
        tags.residence = "Urban"
    tags.for_organisations = bool(_ORGANISATION.search(elig.strip())) or bool(re.search(
        r"(to|for) (voluntary |non-governmental )?(organi[sz]ations|ngos|institutions|societies|universities|"
        r"colleges|panchayats|states|industries|msme units)\b|grant-in-aid to", name_of(extra), re.I))
    return tags
