"""
Speech-to-text through Wispr Flow (https://api-docs.wisprflow.ai), or Groq's Whisper.

The browser records, converts to 16 kHz mono WAV and posts it here; the keys stay on the
server. Wispr Flow is used when FLOW_API_KEY is set; otherwise (or if Flow fails) Groq's
Whisper, with GROQ_API_KEY. It hears Indian names and Gujarati/Punjabi far better than the
browser's own recognition, which the frontend uses only when neither is configured.
"""

from __future__ import annotations

import base64
import os
import time

import httpx
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from app.services.scheme_reference import SCHEMES

router = APIRouter()

FLOW_API_KEY = os.getenv("FLOW_API_KEY", "").strip()
FLOW_API_URL = os.getenv("FLOW_API_URL", "https://platform-api.wisprflow.ai/api/v1/dash/api")
FLOW_TIMEOUT = float(os.getenv("FLOW_TIMEOUT", "20"))
GROQ_API_KEY = os.getenv("GROQ_API_KEY", "").strip()
GROQ_BASE_URL = os.getenv("GROQ_BASE_URL", "https://api.groq.com/openai/v1")
# large-v3 rather than turbo: noticeably better with Indian names and Gujarati/Punjabi.
GROQ_STT_MODEL = os.getenv("GROQ_STT_MODEL", "whisper-large-v3")

# Flow's limit is 25 MB of audio; push-to-talk clips are far smaller. Base64 adds a third.
MAX_AUDIO_B64_CHARS = 12 * 1024 * 1024

SUPPORTED_LANGS = ("en", "hi", "gu", "pa")

# Words Flow should spell exactly as written: scheme names and codes, and app terms.
DICTIONARY = sorted({
    *(name for name, *_ in SCHEMES),
    *(code for _, code, *_ in SCHEMES),
    "PM-KISAN", "Ayushman Bharat", "PM-JAY", "Ujjwala", "Mudra", "e-Shram",
    "Aadhaar", "JanSaathi", "Saathi", "DBT", "LPG",
})


class ChatTurn(BaseModel):
    role: str
    content: str


class STTRequest(BaseModel):
    audio: str = Field(min_length=1, description="Base64 16 kHz mono PCM WAV")
    language: str = "en"
    conversation_id: str | None = None
    messages: list[ChatTurn] = []


def _provider() -> str | None:
    return "wispr-flow" if FLOW_API_KEY else "groq-whisper" if GROQ_API_KEY else None


@router.get("/stt/status")
async def stt_status():
    provider = _provider()
    return {"available": provider is not None, "provider": provider}


async def _whisper(req: STTRequest) -> dict:
    """Groq Whisper. The prompt carries what the assistant just asked (so it expects a name,
    an age, a state...) and the scheme names, which steers spelling."""
    asked = " ".join(t.content for t in req.messages[-2:] if t.role in ("ai", "assistant"))[:300]
    prompt = (asked + " " if asked else "") + "PM-KISAN, Aadhaar, Ayushman Bharat, OBC, SC, ST."
    started = time.perf_counter()
    try:
        async with httpx.AsyncClient(timeout=FLOW_TIMEOUT) as client:
            resp = await client.post(
                f"{GROQ_BASE_URL}/audio/transcriptions",
                headers={"Authorization": f"Bearer {GROQ_API_KEY}"},
                files={"file": ("speech.wav", base64.b64decode(req.audio), "audio/wav")},
                data={"model": GROQ_STT_MODEL, "language": req.language, "prompt": prompt,
                      "temperature": "0", "response_format": "json"},
            )
    except httpx.HTTPError as exc:
        print(f"[STT] Groq Whisper request failed: {exc!r}")
        raise HTTPException(status_code=502, detail="Speech service is unreachable.")
    if resp.status_code != 200:
        print(f"[STT] Groq Whisper error {resp.status_code}: {resp.text[:200]}")
        raise HTTPException(status_code=502, detail=f"Speech service error {resp.status_code}.")
    text = (resp.json().get("text") or "").strip()
    if not text:
        raise HTTPException(status_code=422, detail="No speech recognised.")
    return {"text": text, "detected_language": req.language, "flow_ms": None,
            "round_trip_ms": round((time.perf_counter() - started) * 1000), "provider": "groq-whisper"}


@router.post("/stt")
async def transcribe(req: STTRequest):
    if not _provider():
        raise HTTPException(status_code=503, detail="Speech-to-text is not configured (FLOW_API_KEY or GROQ_API_KEY).")
    if req.language not in SUPPORTED_LANGS:
        raise HTTPException(status_code=400, detail=f"Unsupported language '{req.language}'.")
    if len(req.audio) > MAX_AUDIO_B64_CHARS:
        raise HTTPException(status_code=413, detail="Recording is too long.")
    if not FLOW_API_KEY:
        return await _whisper(req)
    try:
        return await _flow(req)
    except HTTPException as exc:
        if GROQ_API_KEY and exc.status_code >= 500:
            print("[STT] Wispr Flow failed; using Groq Whisper.")
            return await _whisper(req)
        raise


async def _flow(req: STTRequest) -> dict:
    # Indian users mix English into their own language; English alone is forced to English.
    languages = ["en"] if req.language == "en" else [req.language, "en"]
    context: dict = {
        "app": {"name": "JanSaathi", "type": "ai"},
        "dictionary_context": DICTIONARY,
    }
    turns = [
        {"role": "assistant" if t.role in ("ai", "assistant") else "user", "content": t.content[:500]}
        for t in req.messages[-6:]
        if t.content.strip()
    ]
    if turns:
        context["conversation"] = {"id": req.conversation_id or "jansaathi-chat", "messages": turns}

    started = time.perf_counter()
    try:
        async with httpx.AsyncClient(timeout=FLOW_TIMEOUT) as client:
            resp = await client.post(
                FLOW_API_URL,
                json={"audio": req.audio, "language": languages, "context": context},
                headers={"Authorization": f"Bearer {FLOW_API_KEY}"},
            )
    except httpx.HTTPError as exc:
        print(f"[STT] Wispr Flow request failed: {exc!r}")
        raise HTTPException(status_code=502, detail="Wispr Flow is unreachable.")
    round_trip_ms = round((time.perf_counter() - started) * 1000)

    if resp.status_code != 200:
        try:
            detail = resp.json().get("detail")
        except Exception:
            detail = resp.text[:200]
        print(f"[STT] Wispr Flow error {resp.status_code}: {detail}")
        raise HTTPException(status_code=502, detail=f"Wispr Flow error {resp.status_code}.")

    data = resp.json()
    text = (data.get("text") or "").strip()
    if not text:
        raise HTTPException(status_code=422, detail="No speech recognised.")
    return {
        "text": text,
        "detected_language": data.get("detected_language"),
        "flow_ms": data.get("total_time"),
        "round_trip_ms": round_trip_ms,
        "provider": "wispr-flow",
    }
