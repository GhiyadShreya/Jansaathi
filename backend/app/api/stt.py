"""
Speech-to-text through Wispr Flow (https://api-docs.wisprflow.ai).

The browser records, converts to 16 kHz mono WAV and posts it here; the Flow API key
stays on the server (FLOW_API_KEY). Without a key, GET /api/stt/status reports
unavailable and the frontend uses the browser's own speech recognition.
"""

from __future__ import annotations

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


@router.get("/stt/status")
async def stt_status():
    return {"available": bool(FLOW_API_KEY), "provider": "wispr-flow" if FLOW_API_KEY else None}


@router.post("/stt")
async def transcribe(req: STTRequest):
    if not FLOW_API_KEY:
        raise HTTPException(status_code=503, detail="Wispr Flow is not configured (FLOW_API_KEY).")
    if req.language not in SUPPORTED_LANGS:
        raise HTTPException(status_code=400, detail=f"Unsupported language '{req.language}'.")
    if len(req.audio) > MAX_AUDIO_B64_CHARS:
        raise HTTPException(status_code=413, detail="Recording is too long.")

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
