from __future__ import annotations

import io
import json
import re
from typing import Any

import pypdfium2 as pdfium
import pytesseract
from PIL import Image, ImageOps

from app.services.ai import LocalModelUnavailable, call_local
from app.services.documents import REQUIRED
from app.services.eligibility import scheme_code
from app.services.pii import find_aadhaar, mask_aadhaar, redact

DOC_KEYWORDS = {
    "pan": ("income tax department", "permanent account number"),
    "income": ("income certificate", "annual income", "tehsildar", "mamlatdar", "आय प्रमाण", "આવકનો દાખલો", "ਆਮਦਨ ਸਰਟੀਫਿਕੇਟ"),
    "caste": ("caste certificate", "scheduled caste", "scheduled tribe", "other backward", "जाति प्रमाण", "જાતિનો દાખલો"),
    "ration": ("ration card", "public distribution", "राशन कार्ड", "રેશન કાર્ડ", "ਰਾਸ਼ਨ ਕਾਰਡ"),
    "land": ("land record", "record of rights", "khatauni", "jamabandi", "7/12", "khasra", "ਜਮ੍ਹਾਂਬੰਦੀ", "खतौनी"),
    "bank": ("passbook", "ifsc", "account no", "a/c no", "savings account", "पासबुक", "પાસબુક", "ਪਾਸਬੁੱਕ"),
    "birth": ("birth certificate", "certificate of birth", "जन्म प्रमाण", "જન્મ પ્રમાણપત્ર", "ਜਨਮ ਸਰਟੀਫਿਕੇਟ"),
    "marksheet": ("marksheet", "mark sheet", "statement of marks", "board of secondary", "अंक पत्र", "માર્કશીટ"),
}

MAX_PDF_PAGES = 3
_LANG = {"en": "English", "hi": "Hindi", "gu": "Gujarati", "pa": "Punjabi"}
_PROMPT = ("You check an Indian government document for a scheme application. The text is OCR output "
           "with personal numbers masked (XXXX). Return ONLY JSON: "
           '{"readable": true/false, "issuer": "...", "issue_year": "YYYY or empty", "problems": ["..."]}. '
           "problems: only real issues visible in the text (cut off, expired, unreadable). Never guess. "
           "Write problems in {lang}.")


def is_pdf(data: bytes) -> bool:
    return data[:5] == b"%PDF-"


def _ocr_image(img: Image.Image) -> str:
    img = img.convert("L")
    if max(img.size) > 2000:
        img.thumbnail((2000, 2000))
    try:
        return pytesseract.image_to_string(img, lang="eng+hin+guj+pan")
    except pytesseract.TesseractError:
        return pytesseract.image_to_string(img)


def _pdf_text(data: bytes) -> str:
    """Digital PDFs carry their own text; scanned ones are rendered and OCR'd page by page."""
    pdf = pdfium.PdfDocument(data)
    try:
        parts = []
        for i in range(min(len(pdf), MAX_PDF_PAGES)):
            page = pdf[i]
            text = page.get_textpage().get_text_bounded().strip()
            if len(text) < 40:
                text = _ocr_image(page.render(scale=200 / 72).to_pil())
            parts.append(text)
        return "\n".join(parts)
    finally:
        pdf.close()


def read_text(data: bytes) -> str:
    if is_pdf(data):
        return _pdf_text(data)
    return _ocr_image(ImageOps.exif_transpose(Image.open(io.BytesIO(data))))


def detect(text: str) -> tuple[str, str | None]:
    a, low = find_aadhaar(text), text.lower()
    if a and ("government of india" in low or "aadhaar" in low or "भारत सरकार" in text or "unique identification" in low):
        return "aadhaar", mask_aadhaar(a)
    for doc_type, words in DOC_KEYWORDS.items():
        if any(w in low or w in text for w in words):
            return doc_type, None
    return "unknown", None


def required_for(scheme_title: str) -> list[str]:
    return list(REQUIRED.get(scheme_code({"title": scheme_title}) or "", ()))


async def check(data: bytes, scheme_title: str, language: str, expected: str = "") -> dict[str, Any]:
    """`expected` is the document the user meant to upload (its slot); the verdict says whether it matches."""
    text = read_text(data)
    doc_type, masked = detect(text)
    required = required_for(scheme_title)
    r: dict[str, Any] = {
        "doc_type": doc_type, "masked_id": masked, "expected": expected or None, "required": required,
        "still_needed": [d for d in required if d != doc_type], "checksum_failed": False,
        "checked_by": "rules", "problems": [],
    }
    if doc_type == "unknown":
        r["checksum_failed"] = bool(re.search(r"(?<!\d)\d{4}\s?\d{4}\s?\d{4}(?!\d)", text)
                                    and ("government of india" in text.lower() or "aadhaar" in text.lower()))
        r["verdict"] = "invalid_aadhaar" if r["checksum_failed"] else "unreadable"
        r["valid"] = False
        return r

    if expected:
        r["verdict"] = "ok" if doc_type == expected else "wrong_document"
    else:
        r["verdict"] = "ok" if not required or doc_type in required else "not_needed"

    try:
        raw = await call_local(_PROMPT.replace("{lang}", _LANG.get(language, "English")),
                               redact(text)[:1500], json_mode=True, max_tokens=250)
        d = json.loads(re.sub(r"^```(?:json)?|```$", "", raw.strip()))
        r.update(checked_by="local-ai", problems=[str(p) for p in d.get("problems", []) if str(p).strip()][:3])
        if d.get("readable") is False and r["verdict"] == "ok":
            r["verdict"] = "unreadable"
    except (LocalModelUnavailable, json.JSONDecodeError, AttributeError) as e:
        print(f"[DOC] Local model skipped ({str(e)[:80]}); rules-only result.")
    r["valid"] = r["verdict"] == "ok"
    return r
