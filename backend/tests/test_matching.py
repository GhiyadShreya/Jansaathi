from app.services import matcher, scheme_store
from app.services.scheme_tags import extract_tags


def test_tags_read_plain_conditions():
    t = extract_tags("1. The applicant should be a woman. 2. The applicant should be 18 years or above in age. "
                     "3. The annual family income should not exceed ₹ 2.5 lakh.", "Widow Support Scheme")
    assert t.female_only and t.min_age == 18 and t.max_annual_income == 250000


def test_tags_ignore_residence_years_and_benefit_mentions():
    t = extract_tags("The applicant must be a resident of Goa for at least 15 years. SC/ST applicants get a "
                     "higher subsidy. Men and women can apply.", "Dairy Scheme")
    assert t.min_age is None and t.categories == [] and not t.female_only


def test_tags_caste_from_requirement_or_name():
    assert extract_tags("The applicant should belong to a Scheduled Caste community.").categories == ["SC"]
    assert extract_tags("The applicant should be a resident of Haryana.",
                        "Scholarship for Scheduled Caste Students").categories == ["SC"]


def _profile(**kw):
    return {"age": "45", "gender": "Male", "state": "Gujarat", "occupation": "farmer", "category": "OBC",
            "family_income": "150000", "residence": "Rural", **kw}


def _codes(cards):
    return {c["code"] for c in cards if c["verified"]}


def _no_index(monkeypatch):
    monkeypatch.setattr(scheme_store, "candidates", lambda state: ())


def test_occupation_decides_farm_schemes(monkeypatch):
    _no_index(monkeypatch)
    farmer, _ = matcher.match(_profile())
    driver, _ = matcher.match(_profile(occupation="driver"))
    assert {"PM-KISAN", "KCC"} <= _codes(farmer)
    assert not {"PM-KISAN", "KCC", "PMFBY"} & _codes(driver)


def test_limits_the_llm_used_to_skip(monkeypatch):
    _no_index(monkeypatch)
    _, out = matcher.match(_profile(occupation="driver", age="30", income="400000", residence="Rural"))
    ruled_out = dict(out)
    assert "PM-SYM" in ruled_out           # own income above ₹15,000 a month
    assert "PMAY-U" in ruled_out           # urban housing for a village resident
    _, out = matcher.match(_profile(age="72", gender="Female", occupation="none"))
    assert "PMMVY" in dict(out)            # maternity benefit at 72


def test_seventy_plus_always_gets_pm_jay(monkeypatch):
    _no_index(monkeypatch)
    cards, _ = matcher.match(_profile(age="74", occupation="none"))
    jay = next(c for c in cards if c["code"] == "AB PM-JAY")
    assert jay["status"] == "eligible"


def test_indexed_scheme_needs_a_reason_and_respects_state(monkeypatch):
    def row(name, states, eligibility):
        return {"id": name, "name": name, "short_title": "", "level": "State", "states": states, "categories": [],
                "details": "", "benefits": "", "eligibility": eligibility, "documents": "", "url": "", "source": "",
                "tags": extract_tags(eligibility, name).to_dict()}
    rows = (row("Gujarat Dairy Help", ["Gujarat"], "The applicant should be a farmer."),
            row("Punjab Farm Help", ["Punjab"], "The applicant should be a farmer."),
            row("Any Resident Scheme", ["Gujarat"], "The applicant should be a resident of Gujarat."))
    monkeypatch.setattr(scheme_store, "candidates",
                        lambda state: tuple(r for r in rows if "All" in r["states"] or state in r["states"]))
    names = {c["title"] for c in matcher.match(_profile())[0] if not c["verified"]}
    assert names == {"Gujarat Dairy Help"}


# ---- the generic engine: same evaluation for every scheme, no scheme-specific code

from app.services.matcher import Condition, Criteria, evaluate, facts_of  # noqa: E402


def test_unknown_asks_instead_of_hiding():
    crit = Criteria([Condition("category", ("SC",), 3), Condition("household_income", 200000, 1)])
    v = evaluate(crit, facts_of({}))
    assert v.status == "maybe" and len(v.confirm) == 2
    assert evaluate(crit, facts_of({"category": "SC", "family_income": "150000"})).status == "eligible"
    assert evaluate(crit, facts_of({"category": "General"})).status == "no"


def test_life_stages_follow_age_gender_and_marital_status():
    widow = Criteria([Condition("life_stage", "widow", 3)])
    assert evaluate(widow, facts_of({"gender": "Female", "marital_status": "Widowed"})).status == "eligible"
    assert evaluate(widow, facts_of({"gender": "Female", "marital_status": "Married"})).status == "no"
    pregnant = Criteria([Condition("life_stage", "pregnant", 3)])
    assert evaluate(pregnant, facts_of({"gender": "Female", "age": "72"})).status == "no"
    assert evaluate(pregnant, facts_of({"gender": "Female", "age": "26"})).status == "maybe"
    girls = Criteria([Condition("life_stage", "girl", 2)])
    assert evaluate(girls, facts_of({"gender": "Female", "age": "45"})).status == "no"


def test_occupation_answers_student_and_specific_groups_need_membership():
    student = Criteria([Condition("student", None, 3)])
    assert evaluate(student, facts_of({"age": "24", "occupation": "housewife"})).status == "no"
    construction = Criteria([Condition("occupation", ("construction", "worker"), 4)])
    assert evaluate(construction, facts_of({"occupation": "driver"})).status == "no"
    assert evaluate(construction, facts_of({"occupation": "construction worker"})).status == "eligible"


def test_organisation_schemes_never_match_people():
    t = extract_tags("The applicant should be a registered NGO.", "Assistance to Voluntary Organizations for Welfare")
    assert t.for_organisations
