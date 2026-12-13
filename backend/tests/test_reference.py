from app.services.documents import REQUIRED
from app.services.eligibility import RULES
from app.services.scheme_reference import BENEFITS, SCHEMES

FACTS = {code: facts for _, code, _, facts, _ in SCHEMES}


def rupees(n: int) -> str:
    if n >= 100000 and n % 100000 == 0:
        return f"₹{n // 100000} lakh"
    head, tail = str(n)[:-3], str(n)[-3:]
    while len(head) > 2:
        head, tail = head[:-2], f"{head[-2:]},{tail}"
    return f"₹{head},{tail}" if head else f"₹{tail}"


def test_benefit_amounts_come_from_the_reference():
    for code, benefit in BENEFITS.items():
        for key in ("amount", "max_amount", "premium"):
            if key in benefit:
                assert rupees(benefit[key]) in FACTS[code], (code, key)


def test_every_scheme_has_rules_and_documents():
    assert set(FACTS) == set(RULES) == set(REQUIRED)
