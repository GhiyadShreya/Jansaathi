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
    occupations: tuple[str, ...] = ()  # farmer | worker | vendor | artisan | business; checked when the work is known
    max_monthly_income: int | None = None  # the person's own income
    open_from_age: int | None = None  # everyone this old qualifies, whatever else applies
    checkable: bool = True  # False when eligibility also depends on things the profile can't show
    residence: str | None = None  # "Rural" | "Urban"
    students_only: bool = False
    # Life stages it is for: girl | youth | pregnant | widow (judged from age, gender, marital status).
    life_stages: tuple[str, ...] = ()
    # Conditions the profile can't show; the person is asked to confirm them.
    confirm: tuple[str, ...] = ()


_NOT_TAXPAYER = "You do not pay income tax"
_NO_PF = "You are not a member of EPFO, ESIC or NPS"

RULES: dict[str, Rule] = {
    "PM-KISAN": Rule(min_age=18, no_govt_employee=True, occupations=("farmer",),
                     confirm=("The farm land is in your family's name", _NOT_TAXPAYER)),
    "PMFBY": Rule(min_age=18, occupations=("farmer",), confirm=("You grow a notified crop in a notified area",)),
    "KCC": Rule(min_age=18, occupations=("farmer",)),
    "PMKSY": Rule(min_age=18, occupations=("farmer",)),
    "PM-KMY": Rule(min_age=18, max_age=40, no_govt_employee=True, occupations=("farmer",),
                   confirm=("You own up to 2 hectares of farm land",)),
    "PM-SYM": Rule(min_age=18, max_age=40, no_govt_employee=True, occupations=("worker", "vendor", "artisan"),
                   max_monthly_income=15000, confirm=(_NOT_TAXPAYER, _NO_PF)),
    "APY": Rule(min_age=18, max_age=40, confirm=(_NOT_TAXPAYER, "You have a bank or post office savings account")),
    "PMJJBY": Rule(min_age=18, max_age=50, confirm=("You have a bank or post office savings account",)),
    "PMSBY": Rule(min_age=18, max_age=70, confirm=("You have a bank or post office savings account",)),
    "PMMY": Rule(min_age=18, occupations=("business", "vendor", "artisan"),
                 confirm=("The loan is for a non-farm business",)),
    "PMUY": Rule(min_age=18, female_only=True, checkable=False,
                 confirm=("Your household is poor (BPL, Antyodaya or similar list)", "No one in your household has an LPG connection")),
    "PMMVY": Rule(min_age=18, female_only=True, checkable=False, life_stages=("pregnant",)),
    "PM SVANidhi": Rule(min_age=18, occupations=("vendor",), confirm=("You were vending on the street",)),
    "PM Vishwakarma": Rule(min_age=18, no_govt_employee=True, occupations=("artisan",),
                           confirm=("You work in one of the 18 listed traditional trades",)),
    "e-Shram": Rule(min_age=16, max_age=59, no_govt_employee=True, occupations=("worker", "vendor", "artisan", "farmer"),
                    confirm=(_NOT_TAXPAYER, _NO_PF)),
    "PMJDY": Rule(min_age=10),
    "AB PM-JAY": Rule(guardian_ok=True, open_from_age=70, checkable=False,
                      confirm=("Your family is on the PM-JAY list (check at the Ayushman portal or a CSC)",)),
    "PMAY-G": Rule(guardian_ok=True, checkable=False, residence="Rural",
                   confirm=("Your household has no pucca house",)),
    "PMAY-U": Rule(guardian_ok=True, checkable=False, residence="Urban",
                   confirm=("Your household has no pucca house anywhere in India",)),
    "SSY": Rule(guardian_ok=True, checkable=False, confirm=("You have a daughter under 10",)),
    "NSP": Rule(guardian_ok=True, checkable=False, students_only=True,
                confirm=("You are studying in a recognised school, college or course",)),
}

def _key(s: str) -> str:
    return re.sub(r"[\s\-‐-―_().]+", "", s or "").lower()

_CODE_KEYS = sorted(((_key(c), c) for c in RULES), key=lambda kc: -len(kc[0]))

def scheme_code(scheme: dict) -> str | None:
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

def prompt_note(profile: dict) -> str:
    if not is_minor(profile):
        return ""
    return ("\nThe user is a CHILD (under 18). Suggest only schemes a child benefits from "
            "(family health cover, scholarships, a girl child's savings account, household housing) "
            "and say a parent or guardian applies. Never suggest loans, pensions, insurance, jobs, "
            "LPG or maternity schemes.\n")
