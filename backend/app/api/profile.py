from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from app.models.models import UserProfile
from app.services import profile_extract
from app.services.ai import AIKeyNotSet
from app.utils.storage import get_profile, save_profile

router = APIRouter()


@router.get("/")
async def fetch_profile(user_id: str = "default"):
    profile = get_profile(user_id)
    if not profile:
        return {"profile": None}
    return {"profile": profile}


@router.post("/")
async def upsert_profile(profile: UserProfile, user_id: str = "default"):
    save_profile(profile.model_dump(), user_id)
    return {"message": "Profile saved", "profile": profile}


class ExtractRequest(BaseModel):
    text: str = Field(min_length=1, max_length=2000)
    language: str = "en"
    asked: str = ""
    profile: dict = {}


@router.get("/voice/start")
async def voice_start(language: str = "en"):
    key, q = profile_extract.next_question({}, set(), language)
    return {"next": key, "question": q}


@router.post("/voice")
async def voice_fill(req: ExtractRequest):
    try:
        return await profile_extract.extract(req.text, req.profile, req.language, req.asked)
    except AIKeyNotSet as e:
        raise HTTPException(503, str(e))
