from __future__ import annotations
import re
from dataclasses import dataclass

ADULT_AGE = 18

@dataclass(frozen=True)
class Rule:
    min_age: int | None = None
    max_age: int | None = None
    female_only: bool = False
    no_govt_employee: bool = False
    guardian_ok: bool = False
    # Used by the what-if / value insights only (the AI match may infer these itself):
    occupations: tuple[str, ...] = ()  # farmer | worker | vendor | artisan | business
    max_monthly_income: int | None = None
    open_from_age: int | None = None  # everyone this old qualifies, whatever else applies
    checkable: bool = True  # False when eligibility also depends on things the profile can't show


RULES: dict[str, Rule] = {
    "PM-KISAN": Rule(min_age=18, no_govt_employee=True, occupations=("farmer",)),
    "PMFBY": Rule(min_age=18, occupations=("farmer",)),
    "KCC": Rule(min_age=18, occupations=("farmer",)),
    "PMKSY": Rule(min_age=18, occupations=("farmer",)),
    "PM-KMY": Rule(min_age=18, max_age=40, no_govt_employee=True, occupations=("farmer",)),
    "PM-SYM": Rule(min_age=18, max_age=40, no_govt_employee=True, occupations=("worker",), max_monthly_income=15000),
    "APY": Rule(min_age=18, max_age=40), "PMJJBY": Rule(min_age=18, max_age=50),
    "PMSBY": Rule(min_age=18, max_age=70), "PMMY": Rule(min_age=18, occupations=("business",)),
    "PMUY": Rule(min_age=18, female_only=True, checkable=False),
    "PMMVY": Rule(min_age=18, female_only=True, checkable=False),
    "PM SVANidhi": Rule(min_age=18, occupations=("vendor",)),
    "PM Vishwakarma": Rule(min_age=18, occupations=("artisan",)),
    "e-Shram": Rule(min_age=16, max_age=59, no_govt_employee=True, occupations=("worker",)),
    "PMJDY": Rule(min_age=10),
    "AB PM-JAY": Rule(guardian_ok=True, open_from_age=70, checkable=False),
    "PMAY-G": Rule(guardian_ok=True, checkable=False), "PMAY-U": Rule(guardian_ok=True, checkable=False),
    "SSY": Rule(guardian_ok=True, checkable=False), "NSP": Rule(guardian_ok=True, checkable=False),
}
DEMO_ID_TO_CODE = {"pmkisan": "PM-KISAN", "ayushman": "AB PM-JAY", "scholarship": "NSP",
                   "ujjwala": "PMUY", "mudra": "PMMY"}

def _key(s: str) -> str:
    return re.sub(r"[\s\-‐-―_().]+", "", s or "").lower()

_CODE_KEYS = sorted(((_key(c), c) for c in RULES), key=lambda kc: -len(kc[0]))

def scheme_code(scheme: dict) -> str | None:
    if scheme.get("id") in DEMO_ID_TO_CODE:
        return DEMO_ID_TO_CODE[scheme["id"]]
    m = re.search(r"\(([^()]+)\)\s*$", str(scheme.get("title", "")))
    if m:
        exact = dict(_CODE_KEYS).get(_key(m.group(1)))
        if exact:
            return exact
    hay = _key(f"{scheme.get('title', '')} {scheme.get('id', '')}")
    for key, code in _CODE_KEYS:
        if key and key in hay:
            return code
    return None

def parse_age(value) -> int | None:
    m = re.search(r"\d{1,3}", str(value or ""))
    if not m:
        return None
    age = int(m.group())
    return age if 0 < age < 120 else None

def is_minor(profile: dict) -> bool:
    age = parse_age(profile.get("age"))
    return age is not None and age < ADULT_AGE

def blocked_reason(code, profile: dict) -> str | None:
    rule = RULES.get(code or "")
    if rule is None:
        return None
    age = parse_age(profile.get("age"))
    if age is not None:
        if rule.min_age is not None and age < rule.min_age and not rule.guardian_ok:
            return f"needs age {rule.min_age}+"
        if rule.max_age is not None and age > rule.max_age:
            return f"joining age is up to {rule.max_age}"
    gender = str(profile.get("gender") or "").strip().lower()
    if rule.female_only and gender and gender not in ("female", "f", "woman"):
        return "for women only"
    if rule.no_govt_employee and str(profile.get("govt_employee") or "").lower() == "yes":
        return "government employees are excluded"
    return None

def filter_schemes(schemes: list[dict], profile: dict):
    kept, dropped, minor = [], [], is_minor(profile)
    for s in schemes:
        code = scheme_code(s)
        reason = blocked_reason(code, profile)
        if reason:
            dropped.append((s.get("title", "?"), reason))
            continue
        if minor and code and RULES.get(code, Rule()).guardian_ok:
            s = {**s, "applied_by_guardian": True}
        kept.append(s)
    return kept, dropped

def prompt_note(profile: dict) -> str:
    if not is_minor(profile):
        return ""
    return ("\nThe user is a CHILD (under 18). Suggest only schemes a child benefits from "
            "(family health cover, scholarships, a girl child's savings account, household housing) "
            "and say a parent or guardian applies. Never suggest loans, pensions, insurance, jobs, "
            "LPG or maternity schemes.\n")
