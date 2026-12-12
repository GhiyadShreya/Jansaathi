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


@router.post("/document")
async def verify_document(file: UploadFile = File(...), scheme_title: str = Form(""), language: str = Form("en"),
                          expected: str = Form("")):
    data = await file.read()
    if not ((file.content_type or "").startswith("image/") or doc_check.is_pdf(data)):
        raise HTTPException(400, "Please upload a photo (JPG or PNG) or a PDF of the document.")
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(413, "File is too large (max 10 MB).")
    try:
        return await doc_check.check(data, scheme_title, language, expected)
    except Exception as e:
        print(f"[DOC] Check failed: {e!r}")
        raise HTTPException(500, "Could not read this document. Try another photo or PDF.")
