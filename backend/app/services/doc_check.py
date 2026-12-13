from __future__ import annotations

import asyncio
import io
import json
import re
import threading
import time
from typing import Any

import pypdfium2 as pdfium
import pytesseract
from PIL import Image, ImageFilter, ImageOps, ImageStat

from app.services.ai import LocalModelUnavailable, call_local
from app.services import doc_fields, doc_match
from app.services.documents import REQUIRED
from app.services.eligibility import scheme_code
from app.services.pii import redact

MAX_PDF_PAGES = 3
def is_pdf(data: bytes) -> bool:
    return data[:5] == b"%PDF-"


def _words(text: str) -> int:
    return len(re.findall(r"[A-Za-z\u0900-\u0aff]{3,}", text))


_deadline = threading.local()  # when the current document's reading must stop (set per reading thread)


def _tesseract(img: Image.Image, sparse: bool = False) -> str:
    config = "--psm 11" if sparse else ""  # 11: scattered text, as on ID cards
    left = getattr(_deadline, "at", 0) - time.monotonic()
    timeout = max(1.0, left) if getattr(_deadline, "at", 0) else 0  # one slow pass mustn't overrun the budget
    try:
        try:
            return pytesseract.image_to_string(img, lang="eng+hin+guj+pan", config=config, timeout=timeout)
        except pytesseract.TesseractError:
            return pytesseract.image_to_string(img, config=config, timeout=timeout)
    except RuntimeError:  # pytesseract's timeout
        return ""


class LockedPdf(Exception):
    """The PDF needs a password (e-Aadhaar: first 4 letters of the name in capitals + year of birth)."""


def _score(text: str, expected: str) -> tuple:
    """How well a reading identifies a document: right type, then template complete, then details, then words."""
    doc_type = doc_fields.classify(text)
    fields = doc_fields.extract(text)
    matched = doc_type != "unknown" and doc_fields.template_check(doc_type, fields)["matched"]
    return (doc_type == expected if expected else doc_type != "unknown", doc_type != "unknown", matched, len(fields), _words(text))


def _clearly_other(text: str, expected: str) -> bool:
    """The reading already shows another document by its own ID number or complete template:
    reading it more ways won't turn it into the expected one."""
    doc_type = doc_fields.classify(text)
    if not expected or doc_type in ("unknown", expected):
        return False
    fields = doc_fields.extract(text)
    return doc_type in fields or doc_fields.template_check(doc_type, fields)["matched"]


def _gaps(profile: list[float], min_gap: int) -> list[tuple[int, int]]:
    """Content spans of a 1-D ink profile, separated by blank runs at least `min_gap` long."""
    spans, start, blank = [], None, 0
    for i, v in enumerate(profile + [0.0] * (min_gap + 1)):
        if v > 1.5:  # some ink (0-255 mean); speckle stays below this after the median filter
            if start is None:
                start = i
            blank = 0
        elif start is not None:
            blank += 1
            if blank >= min_gap:
                spans.append((start, i - blank + 1))
                start, blank = None, 0
    return spans


def _blocks(gray: Image.Image) -> list[Image.Image]:
    """Separate printed areas on a page (e.g. the front and back of a card printed side by side), so each
    is read on its own instead of OCR reading straight across both. [] when the page is one block."""
    small = ImageOps.autocontrast(gray, cutoff=2)
    small.thumbnail((800, 800))
    ink = small.point(lambda v: 255 if v < 150 else 0).filter(ImageFilter.MedianFilter(3))
    sx, sy = gray.width / small.width, gray.height / small.height
    w, h = ink.size
    out = []
    for top, bottom in _gaps(list(ink.resize((1, h), Image.BOX).getdata()), max(8, h // 30)):
        band = ink.crop((0, top, w, bottom))
        for left, right in _gaps(list(band.resize((w, 1), Image.BOX).getdata()), max(8, w // 30)):
            if (right - left) < w * 0.12 or (bottom - top) < h * 0.04:
                continue  # stray marks
            m = 6
            box = (max(0, (left - m) * sx), max(0, (top - m) * sy), min(gray.width, (right + m) * sx), min(gray.height, (bottom + m) * sy))
            out.append(gray.crop(tuple(int(v) for v in box)))
    return out if len(out) > 1 else []


def _read_blocks(blocks: list[Image.Image]) -> str:
    parts = []
    for b in blocks:
        if b.width < 1400:  # small print: OCR wants letters around 30 px tall
            f = 1400 / b.width
            b = b.resize((int(b.width * f), int(b.height * f)), Image.LANCZOS)
        parts.append(_tesseract(b))
    return "\n".join(parts)


def _variants(img: Image.Image):
    """Readings to try, cheapest first: as is; enlarged with more contrast; turned (photos forwarded on
    WhatsApp lose their orientation); and the sparse-text mode."""
    gray = ImageOps.exif_transpose(img).convert("L")
    base = gray.copy()
    if max(base.size) > 2200:
        base.thumbnail((2200, 2200))
    big = gray.copy()
    if max(big.size) > 3200:
        big.thumbnail((3200, 3200))
    elif max(big.size) < 1600:
        big = big.resize((big.width * 2, big.height * 2), Image.LANCZOS)
    clean = ImageOps.autocontrast(big, cutoff=2).filter(ImageFilter.SHARPEN)
    yield "as is", lambda: _tesseract(base)
    blocks = _blocks(gray)
    if blocks:
        yield f"{len(blocks)} areas", lambda: _read_blocks(blocks)
    yield "enhanced", lambda: _tesseract(clean)
    for angle in (90, 270, 180):
        yield f"turned {angle}", lambda a=angle: _tesseract(clean.rotate(a, expand=True))
    yield "sparse", lambda: _tesseract(clean, sparse=True)


TIME_BUDGET_S = 15.0  # stop trying new readings after this; a hopeless photo shouldn't keep people waiting
BLURRY_BELOW, DARK_BELOW = 40.0, 35.0  # measured: readable photos scored 112+ sharpness, unreadable ones about 10


def photo_quality(img: Image.Image) -> str | None:
    """'blurry' or 'dark' when a photo is very unlikely to be readable, else None."""
    g = ImageOps.exif_transpose(img).convert("L")
    g.thumbnail((1000, 1000))
    if ImageStat.Stat(g.filter(ImageFilter.FIND_EDGES)).var[0] < BLURRY_BELOW:
        return "blurry"
    if ImageStat.Stat(g).mean[0] < DARK_BELOW:
        return "dark"
    return None


def _best_reading(img: Image.Image, expected: str) -> tuple[str, str]:
    best_text, best_how, best = "", "", None
    quality = photo_quality(img)
    started = time.monotonic()
    _deadline.at = started + TIME_BUDGET_S
    try:
        for how, read in _variants(img):
            if best is not None and not best[1] and quality:
                return best_text, f"too {quality}"  # first reading found nothing and the photo is poor: say so now
            if best is not None and time.monotonic() - started > TIME_BUDGET_S:
                break
            if how.startswith("turned") and best and best[1]:
                continue  # the document was already recognised upright: turning it won't help
            text = read()
            score = _score(text, expected)
            if best is None or score > best:
                best_text, best_how, best = text, how, score
            if best[0] and best[2]:  # the expected document, template complete: good enough
                break
            if not best[0] and _clearly_other(best_text, expected):
                break  # e.g. a PAN card in the Aadhaar slot: say so now
    finally:
        _deadline.at = 0
    return best_text, best_how


def _pdf_text(data: bytes, expected: str, password: str | None) -> tuple[str, str]:
    """A PDF's own text when it identifies the document; otherwise its pages are read like photos."""
    try:
        pdf = pdfium.PdfDocument(data, password=password or None)
    except pdfium.PdfiumError as e:
        if "password" in str(e).lower():
            raise LockedPdf() from e
        raise
    try:
        pages = [pdf[i] for i in range(min(len(pdf), MAX_PDF_PAGES))]
        text = "\n".join(p.get_textpage().get_text_bounded() for p in pages)
        if _score(text, expected)[2]:
            return text, "pdf text"
        readings = [_best_reading(p.render(scale=300 / 72).to_pil(), expected) for p in pages]
        return text + "\n" + "\n".join(r[0] for r in readings), "pdf pages"
    finally:
        pdf.close()


def read_text(data: bytes, expected: str = "", password: str | None = None) -> tuple[str, str | None]:
    """The document's text, and 'blurry' or 'dark' when the photo was too poor to read."""
    started = time.monotonic()
    text, how = (_pdf_text(data, expected, password) if is_pdf(data)
                 else _best_reading(Image.open(io.BytesIO(data)), expected))
    # Diagnostics without personal data: what was found, never the values.
    fields = doc_fields.extract(text)
    print(f"[DOC] read via {how} in {time.monotonic() - started:.1f}s: {_words(text)} words, "
          f"type={doc_fields.classify(text)}, found={sorted(fields)}")
    return text, (how[4:] if how.startswith("too ") else None)


def required_for(scheme_title: str) -> list[str]:
    return list(REQUIRED.get(scheme_code({"title": scheme_title}) or "", ()))


_FIELDS_PROMPT = (
    "The text is OCR output of an Indian ID card or certificate, with ID numbers masked (XXXX). Return ONLY "
    'JSON {"name": "...", "father_name": "...", "gender": "Male|Female|Transgender|"} with the holder\'s name, '
    "their father's or husband's name (after S/O, D/O, W/O or a Father's Name label) and gender, in English "
    "letters, exactly as printed. Use \"\" for anything not printed. Never guess."
)


async def _fill_with_local_ai(text: str, fields: dict) -> bool:
    """The local model (Ollama, never a cloud AI) reads details the rules missed. True if it ran."""
    if fields.get("name") and fields.get("father") and fields.get("gender"):
        return False
    try:
        raw = await call_local(_FIELDS_PROMPT, redact(text)[:1500], json_mode=True, max_tokens=120)
        data = json.loads(re.sub(r"^```(?:json)?|```$", "", raw.strip()))
    except (LocalModelUnavailable, json.JSONDecodeError) as e:
        print(f"[DOC] Local model skipped ({str(e)[:80]}); rules-only result.")
        return False
    if not isinstance(data, dict):
        return False
    for key, field in (("name", "name"), ("father_name", "father")):
        value = str(data.get(key) or "").strip()
        name = doc_fields.clean_name(value)
        if name and field not in fields and name.lower() in text.lower():
            fields[field] = name  # only accept a name that is really printed in the text
    gender = str(data.get("gender") or "").strip().title()
    if gender in ("Male", "Female", "Transgender") and "gender" not in fields:
        fields["gender"] = gender
    return True


async def check(data: bytes, scheme_title: str, expected: str = "",
                profile: dict | None = None, others: list[dict] | None = None, password: str | None = None) -> dict[str, Any]:
    """Three stages: does it match its document template; do its details match the user's profile;
    do they match the user's other documents. `expected` is the slot the user uploaded into."""
    # OCR is slow and blocking: run it in a thread so the server keeps answering other requests.
    text, quality = await asyncio.to_thread(read_text, data, expected, password)
    doc_type = doc_fields.classify(text)
    fields = doc_fields.extract(text)
    required = required_for(scheme_title)
    r: dict[str, Any] = {
        "doc_type": doc_type, "masked_id": fields.get("aadhaar") or fields.get("pan"), "expected": expected or None,
        "required": required, "still_needed": [d for d in required if d != doc_type], "checksum_failed": False,
        "checked_by": "rules", "problems": [], "template": doc_fields.template_check(doc_type, fields),
        "fields": {}, "checks": [],
    }

    if doc_type == "unknown":
        low = text.lower()
        r["checksum_failed"] = bool(re.search(r"(?<!\d)\d{4}\s?\d{4}\s?\d{4}(?!\d)", doc_fields.normalise(text))
                                    and ("government of india" in low or "aadhaar" in low or "आधार" in text))
        r["verdict"] = "invalid_aadhaar" if r["checksum_failed"] else quality or "unreadable"
    elif expected and doc_type != expected:
        r["verdict"] = "wrong_document"
    elif not expected and required and doc_type not in required:
        r["verdict"] = "not_needed"
    else:
        if await _fill_with_local_ai(text, fields):
            r["checked_by"] = "local-ai"
        r["template"] = doc_fields.template_check(doc_type, fields)
        r["verdict"] = "ok" if r["template"]["matched"] else "incomplete"

    # Details used for matching (no ID numbers, those stay masked above).
    r["fields"] = {k: fields[k] for k in ("name", "father", "birth", "gender", "state") if k in fields}
    if r["verdict"] in ("ok", "incomplete"):
        r["checks"] = doc_match.against_profile(r["fields"], profile or {}) + \
            doc_match.across_documents(r["fields"], [o for o in (others or []) if o.get("doc_type") != "unknown"])

    mismatch = any(c["status"] == "mismatch" for c in r["checks"])
    r["status"] = ("verified" if r["verdict"] == "ok" and not mismatch
                   else "attention" if r["verdict"] in ("ok", "incomplete") else "rejected")
    r["valid"] = r["status"] == "verified"
    return r
