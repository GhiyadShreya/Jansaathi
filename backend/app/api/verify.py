import json

from fastapi import APIRouter, File, Form, HTTPException, UploadFile

from app.services import doc_check
from app.services.documents import REQUIRED
from app.services.scheme_reference import SCHEMES

router = APIRouter()

MAX_UPLOAD_BYTES = 10 * 1024 * 1024


@router.get("/schemes")
async def schemes_with_documents():
    """Every scheme in the reference with the documents it usually needs."""
    return {"schemes": [{"code": code, "name": name, "doc_types": list(REQUIRED.get(code, ()))}
                        for name, code, *_ in SCHEMES]}


def _json_form(value: str, kind: type):
    try:
        parsed = json.loads(value) if value else kind()
    except json.JSONDecodeError:
        return kind()
    return parsed if isinstance(parsed, kind) else kind()


@router.post("/document")
async def verify_document(file: UploadFile = File(...), scheme_title: str = Form(""), expected: str = Form(""),
                          profile: str = Form(""), others: str = Form(""), password: str = Form("")):
    """`profile`: the user's details (name, age, gender, state) as JSON. `others`: details read from their
    other documents, [{doc_type, fields}], so this one can be checked against them. Nothing is stored."""
    data = await file.read()
    if not ((file.content_type or "").startswith("image/") or doc_check.is_pdf(data)):
        raise HTTPException(400, "Please upload a photo (JPG or PNG) or a PDF of the document.")
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(413, "File is too large (max 10 MB).")
    try:
        return await doc_check.check(data, scheme_title, expected, _json_form(profile, dict), _json_form(others, list),
                                     password or None)
    except doc_check.LockedPdf:
        return {"doc_type": "unknown", "expected": expected or None, "verdict": "locked_pdf", "status": "rejected",
                "valid": False, "wrong_password": bool(password), "masked_id": None, "required": [], "still_needed": [],
                "checksum_failed": False, "checked_by": "rules", "problems": [],
                "template": {"matched": False, "found": [], "missing": []}, "fields": {}, "checks": []}
    except Exception as e:
        print(f"[DOC] Check failed: {e!r}")
        raise HTTPException(500, "Could not read this document. Try another photo or PDF.")
