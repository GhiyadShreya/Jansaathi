"""Read the details printed on an Indian ID or certificate, and check it against its usual template.

Works on OCR text, so it tolerates the usual slips: Indian-script digits, "5/0" for "S/O",
"1 986" for "1986". Only the details needed for matching are returned; ID numbers are masked.
"""
from __future__ import annotations

import re
from datetime import date

from app.services.pii import find_aadhaar, mask_aadhaar

STATES = ["Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chhattisgarh", "Goa", "Gujarat",
          "Haryana", "Himachal Pradesh", "Jharkhand", "Karnataka", "Kerala", "Madhya Pradesh", "Maharashtra",
          "Manipur", "Meghalaya", "Mizoram", "Nagaland", "Odisha", "Punjab", "Rajasthan", "Sikkim",
          "Tamil Nadu", "Telangana", "Tripura", "Uttar Pradesh", "Uttarakhand", "West Bengal", "Delhi",
          "Jammu and Kashmir", "Ladakh", "Chandigarh", "Puducherry"]

# Words that identify each document, and the details its template must show. A document matches
# its template when at least one marker is present and every required detail could be read.
TEMPLATES: dict[str, dict] = {
    "aadhaar": {
        "markers": ("government of india", "भारत सरकार", "unique identification", "uidai", "aadhaar", "आधार", "enrolment"),
        # The front carries the details that are checked; a back-only upload reports what is missing.
        "required": [("aadhaar", "name", "birth", "gender")],
    },
    "pan": {"markers": ("income tax department", "आयकर विभाग", "permanent account number"), "required": [("pan", "name", "birth")]},
    "bank": {"markers": ("bank", "passbook", "ifsc", "account no", "a/c no", "savings", "पासबुक"), "required": [("account", "name"), ("ifsc", "name")]},
    "income": {"markers": ("income certificate", "annual income", "आय प्रमाण", "वार्षिक आय", "આવકનો દાખલો", "ਆਮਦਨ"), "required": [("name", "income")]},
    "caste": {"markers": ("caste certificate", "scheduled caste", "scheduled tribe", "other backward", "जाति प्रमाण", "જાતિ"), "required": [("name", "caste")]},
    "ration": {"markers": ("ration card", "public distribution", "राशन कार्ड", "રેશન કાર્ડ", "ਰਾਸ਼ਨ"), "required": [("name", "card_number")]},
    "land": {"markers": ("khasra", "khatauni", "jamabandi", "7/12", "record of rights", "land record", "खसरा", "खतौनी", "ਜਮ੍ਹਾਂਬੰਦੀ"), "required": [("name", "plot")]},
    "birth": {"markers": ("birth certificate", "certificate of birth", "जन्म प्रमाण", "જન્મ પ્રમાણપત્ર"), "required": [("name", "birth")]},
    "marksheet": {"markers": ("marksheet", "mark sheet", "statement of marks", "board of", "अंक पत्र"), "required": [("name", "roll")]},
}

# Names of the details, for messages (the app shows them in the user's language).
DETAILS = ("aadhaar", "pan", "account", "ifsc", "name", "father", "birth", "gender", "address", "state",
           "income", "caste", "card_number", "plot", "roll")

_INDIC_DIGITS = {start + i: str(i) for start in (0x0966, 0x0AE6, 0x0A66) for i in range(10)}
_STOP_WORDS = {"government", "india", "of", "male", "female", "dob", "address", "income", "tax", "department", "card",
               "number", "account", "permanent", "unique", "identification", "authority", "bank", "branch", "name",
               "father", "husband", "date", "birth", "year", "the", "republic", "state", "savings", "specimen"}


def normalise(text: str) -> str:
    text = (text or "").translate(_INDIC_DIGITS)
    text = re.sub(r"\b([SDWC])\s*[/\\|]\s*[O0o]\b", lambda m: f"{m.group(1).upper()}/O", text)  # 5/0 is S/O
    text = re.sub(r"(?<![\d/])5\s*/\s*[O0o]\b", "S/O", text)  # OCR reads S as 5
    text = re.sub(r"(\d)\s(?=\d{2,3}\b)", r"\1", text)  # "1 986" -> "1986"
    return text


def clean_name(raw: str) -> str | None:
    raw = re.split(r"[,;|]|\s{2,}|\b(?:DOB|Date|Year|Address|House|Male|Female)\b", raw, maxsplit=1, flags=re.I)[0]
    words = [w for w in re.findall(r"[A-Za-zऀ-૿.]+", raw) if w.lower().strip(".") not in {"mr", "mrs", "ms", "shri", "smt", "kumari", "late"}]
    words = [w.strip(".") for w in words if len(w.strip(".")) > 1]
    if not (1 <= len(words) <= 5) or {w.lower() for w in words} & _STOP_WORDS:
        return None
    return " ".join(words)


def _date(text: str) -> date | None:
    m = re.search(r"\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\b", text)
    if not m:
        return None
    try:
        d = date(int(m.group(3)), int(m.group(2)), int(m.group(1)))
    except ValueError:
        return None
    return d if 1900 < d.year <= date.today().year else None


def extract(text: str) -> dict:
    """Details printed on the document (missing ones are left out)."""
    t = normalise(text)
    low = t.lower()
    lines = [l.strip() for l in t.splitlines() if l.strip()]
    out: dict = {}

    if a := find_aadhaar(t):
        out["aadhaar"] = mask_aadhaar(a)
    elif m := re.search(r"(?<![\w])[Xx*]{4}\s?[Xx*]{4}\s?(\d{4})(?!\d)", t):
        out["aadhaar"] = f"XXXX XXXX {m.group(1)}"  # masked Aadhaar, as UIDAI recommends sharing
    if m := re.search(r"\b([A-Z]{5})(\d{4})([A-Z])\b", t):
        out["pan"] = f"XXXXX{m.group(2)[-2:].rjust(4, 'X')}X"
    if m := re.search(r"\b([A-Z]{4}0[A-Z0-9]{6})\b", t):
        out["ifsc"] = m.group(1)
    if m := re.search(r"(?:a/?c|account)\s*(?:no|number)?\.?\s*[:.\-|]?\s*(\d[\d ]{8,20}\d)", t, re.I):
        digits = re.sub(r"\D", "", m.group(1))
        if 9 <= len(digits) <= 18:
            out["account"] = "X" * (len(digits) - 4) + digits[-4:]

    # Name: a labelled line, or on Aadhaar the Latin line just above the date of birth.
    if m := re.search(r"(?<![a-z'])name\s*[:.\-|]?\s*([^\n]*)\n?([^\n]*)", t, re.I):
        if name := clean_name(m.group(1)) or clean_name(m.group(2)):  # value on the same or next line
            out["name"] = name
    if "name" not in out:
        # Tables are often read column by column: the holder's name is the line before "S/O ...".
        for i, line in enumerate(lines):
            if re.match(r"[|\s]*[SDWC]/O\b", line) and i:
                for cand in reversed(lines[max(0, i - 2):i]):
                    if name := clean_name(cand.strip("| ")):
                        out["name"] = name
                        break
                break
    if "name" not in out:
        for i, line in enumerate(lines):
            if re.search(r"\b(DOB|Date of Birth|Year of Birth)\b|जन्म", line, re.I):
                for cand in reversed(lines[max(0, i - 3):i]):
                    if re.fullmatch(r"[A-Za-z .]{3,40}", cand) and (name := clean_name(cand)):
                        out["name"] = name
                        break
                break
    # Prefer the English line when the card prints the relation in both scripts.
    relations = [clean_name(m.group(1)) for m in re.finditer(r"\b[SDWC]/O\s*[:.\-]?\s*([^\n,]+)", t)]
    relations += [clean_name(m.group(1)) for m in re.finditer(r"(?:father'?s?|husband'?s?)\s*(?:/\s*husband)?\s*name\s*[:.\-|]?\s*([^\n]+)", t, re.I)]
    relations = [r for r in relations if r]
    if relations:
        out["father"] = next((r for r in relations if re.fullmatch(r"[A-Za-z .]+", r)), relations[0])

    # The label may be misread ("DOB" as "008"), so allow a few characters between it and the date.
    # PAN prints the date on the line below its label.
    if m := re.search(r"(?:dob|date of birth|birth|जन्म तिथि|जन्म की तारीख|જન્મ તારીખ|ਜਨਮ ਮਿਤੀ)[^\n]{0,12}?(?:(?:\s*\n){1,3}[^\n\d]{0,4})?(\d{1,2}[/.-]\d{1,2}[/.-]\d{4})", t, re.I):
        if d := _date(m.group(1)):
            out["birth"] = d.isoformat()
    elif m := re.search(r"(?:year of birth|yob|जन्म वर्ष)[^\d]{0,6}(\d{4})", t, re.I):
        out["birth"] = m.group(1)
    if re.search(r"\bfemale\b|महिला|स्त्री|ਔਰਤ|સ્ત્રી", t, re.I):
        out["gender"] = "Female"
    elif re.search(r"\bmale\b|पुरुष|ਮਰਦ|પુરુષ", t, re.I):
        out["gender"] = "Male"
    elif re.search(r"transgender", t, re.I):
        out["gender"] = "Transgender"

    if re.search(r"\baddress\b|पता|સરનામું|ਪਤਾ", t, re.I) or re.search(r"\b[1-9]\d{5}\b", t):
        if any(s.lower() in low for s in STATES) or re.search(r"\b[1-9]\d{5}\b", t):
            out["address"] = True
    for s in STATES:
        if re.search(rf"\b{re.escape(s)}\b", t, re.I):
            out["state"] = s
            break
    if m := re.search(r"(?:₹|rs\.?|rupees|inr)\s*([\d,]{3,})", t, re.I):
        out["income"] = int(m.group(1).replace(",", ""))
    if m := re.search(r"\b(scheduled caste|scheduled tribe|other backward class(?:es)?|obc|sc|st)\b", low):
        out["caste"] = {"scheduled caste": "SC", "scheduled tribe": "ST", "obc": "OBC", "sc": "SC", "st": "ST"}.get(m.group(1), "OBC")
    if re.search(r"(?:card|ration)\s*(?:no|number)\.?\s*[:.\-]?\s*[A-Z0-9/-]{6,}", t, re.I):
        out["card_number"] = True
    if re.search(r"(?:khasra|khata|survey|plot|गाटा|खसरा)\s*(?:no|number|सं)?\.?\s*[:.\-]?\s*\d", t, re.I):
        out["plot"] = True
    if re.search(r"roll\s*(?:no|number)\.?\s*[:.\-]?\s*\d", t, re.I):
        out["roll"] = True
    return out


# 4th letter: the holder type (P person, C company, H family, F firm, A AOP, T trust, B BOI, L, J, G).
PAN_NUMBER = re.compile(r"\b[A-Z]{3}[ABCFGHJLPT][A-Z]\d{4}[A-Z]\b")


def classify(text: str) -> str:
    """The document type whose markers appear, preferring the one whose template is most complete."""
    low = normalise(text).lower()
    fields = extract(text)
    best, best_score = "unknown", 0.0
    for doc_type, tpl in TEMPLATES.items():
        hits = sum(1 for m in tpl["markers"] if m in low or m in text)
        if not hits:
            continue
        completeness = max(sum(1 for f in req if f in fields) / len(req) for req in tpl["required"])
        score = hits + 2 * completeness
        if score > best_score:
            best, best_score = doc_type, score
    if best == "unknown" and "aadhaar" in fields:
        best = "aadhaar"  # a valid Aadhaar number alone is strong evidence
    elif best == "unknown" and PAN_NUMBER.search(normalise(text)):
        best = "pan"  # so is a PAN number (often the only clear text in a small or soft photo of the card)
    return best


def template_check(doc_type: str, fields: dict) -> dict:
    """Which of the template's required details were found (the most complete variant, e.g. front or back)."""
    tpl = TEMPLATES.get(doc_type)
    if not tpl:
        return {"matched": False, "found": [], "missing": []}
    best = max(tpl["required"], key=lambda req: sum(1 for f in req if f in fields))
    found = [f for f in best if f in fields]
    return {"matched": len(found) == len(best), "found": found, "missing": [f for f in best if f not in fields]}
