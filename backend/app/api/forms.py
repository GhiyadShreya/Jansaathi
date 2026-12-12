"""Voice help for official application forms.

Only names, addresses and relationships come through here. ID, bank and phone numbers are
typed in the app and checked on the device: they are never spoken or sent to the AI.
"""
import json
import re

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from app.services.ai import AIKeyNotSet, _call_ai

router = APIRouter()

SECTIONS: dict[str, tuple[str, ...]] = {
    "about": ("name", "father_husband"),
    "address": ("address", "city", "district", "state"),
    "nominee": ("nominee_name", "nominee_address", "nominee_relation", "guardian_name", "guardian_address", "guardian_relation"),
}
_DESCRIPTIONS = {
    "name": "applicant's full name", "father_husband": "father's or husband's full name",
    "address": "house number, street, ward, mohalla, tehsil and locality; never the village, city, district or state",
    "city": "name of the city, town or village (a village name goes here, not in address)",
    "district": "district", "state": "Indian state, English name",
    "nominee_name": "nominee's full name", "nominee_address": "nominee's address, or 'Same as account holder'",
    "nominee_relation": "nominee's relation to the applicant in one English word (Wife, Husband, Son, Daughter, Mother, Father, Brother, Sister)",
    "guardian_name": "guardian's full name (only if the nominee is a child)", "guardian_address": "guardian's address",
    "guardian_relation": "guardian's relation to the NOMINEE, not to the applicant, in one English word "
                         "(the applicant's wife caring for their son is the son's Mother; the applicant's "
                         "mother caring for their daughter is the daughter's Grandmother)",
}
_PROMPT = (
    "Fill part of an Indian bank's insurance enrolment form from what the person said (any Indian "
    "language, maybe mixed with English). Return ONLY a JSON object with these keys when they were "
    "actually said: {keys}. Write every value in English letters as a bank clerk would (transliterate "
    "names and places, e.g. 'गुरप्रीत सिंह' -> 'Gurpreet Singh', 'ਖੰਨਾ' -> 'Khanna'). Never guess a key "
    "that was not said. Leave out Aadhaar, PAN, bank account and phone numbers."
)


class ExtractRequest(BaseModel):
    section: str
    text: str = Field(min_length=1, max_length=1500)


def _clean(value: object) -> str | None:
    s = re.sub(r"\s+", " ", str(value or "")).strip()
    if not s or len(s) > 120 or not re.fullmatch(r"[\x20-\x7E]+", s):
        return None
    if re.search(r"\d{5,}", s):  # never let an ID, account or phone number through
        return None
    return s


@router.post("/extract")
async def extract(req: ExtractRequest):
    keys = SECTIONS.get(req.section)
    if not keys:
        raise HTTPException(400, f"Unknown section '{req.section}'.")
    prompt = _PROMPT.replace("{keys}", ", ".join(f"{k} ({_DESCRIPTIONS[k]})" for k in keys))
    try:
        raw = await _call_ai(prompt, f"The person said: {req.text}", max_tokens=300, temperature=0, json_mode=True)
    except AIKeyNotSet as e:
        raise HTTPException(503, str(e))
    try:
        data = json.loads(re.sub(r"^```(?:json)?|```$", "", raw.strip()))
    except json.JSONDecodeError:
        data = {}
    data = data if isinstance(data, dict) else {}
    updates = {k: v for k in keys if (v := _clean(data.get(k)))}
    for k in ("name", "father_husband", "nominee_name", "guardian_name"):
        if k in updates:  # "Pooja Nominee": the role word was taken as part of the name
            name = re.sub(r"\s*\b(nominee|guardian|appointee)\b", "", updates[k], flags=re.I).strip()
            if name:
                updates[k] = name
            else:
                del updates[k]
    return {"updates": updates}
