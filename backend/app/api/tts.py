"""
TTS endpoints with persistent local audio caching.

Provider: ElevenLabs (default), or Speakatoo when only SPEAKATOO_API_KEY is set.
Force one with TTS_PROVIDER=elevenlabs|speakatoo.

The cache is split by category so we can keep demo clips predictable:
  - choose_language
  - welcome
  - chat_response
  - generic
"""

from __future__ import annotations

import asyncio
import base64
import hashlib
import json
import os
import shutil
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import urljoin

import httpx
from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parents[2] / ".env")

router = APIRouter()

SPEAKATOO_BASE_URL = os.getenv("SPEAKATOO_BASE_URL", "https://www.speakatoo.com").rstrip("/")
SPEAKATOO_API_URL = os.getenv("SPEAKATOO_API_URL", f"{SPEAKATOO_BASE_URL}/api/v1/voiceapi")
SPEAKATOO_API_KEY = os.getenv("SPEAKATOO_API_KEY", "").strip()
SPEAKATOO_USERNAME = (os.getenv("SPEAKATOO_USERNAME") or os.getenv("SPEAKATOO_EMAIL", "")).strip()
SPEAKATOO_PASSWORD = os.getenv("SPEAKATOO_PASSWORD", "").strip()
SPEAKATOO_ENGINE = os.getenv("SPEAKATOO_TTS_ENGINE", "neural")
SPEAKATOO_FORMAT = os.getenv("SPEAKATOO_TTS_FORMAT", "wav").lower()

# --- ElevenLabs ----------------------------------------------------------------
ELEVENLABS_API_KEY = os.getenv("ELEVENLABS_API_KEY", "").strip()
ELEVENLABS_BASE_URL = os.getenv("ELEVENLABS_BASE_URL", "https://api.elevenlabs.io").rstrip("/")
# English and Hindi use eleven_multilingual_v2: the most natural-sounding model, about 3x
# faster than v3 (0.9 s vs 2.6 s for a sentence), and it accepts previous_text/next_text so
# chunks of one reply join smoothly. Gujarati and Punjabi need eleven_v3 (v2 has neither).
# ELEVENLABS_MODEL_ID overrides every language; ELEVENLABS_MODEL_ID_<LANG> one language.
ELEVENLABS_MODEL_ID = os.getenv("ELEVENLABS_MODEL_ID", "").strip()
_DEFAULT_MODELS = {"en": "eleven_multilingual_v2", "hi": "eleven_multilingual_v2", "pa": "eleven_v3", "gu": "eleven_v3"}
# mp3_* or wav_* only: those play in every browser. MP3 is converted for Rhubarb by mpg123.
ELEVENLABS_OUTPUT_FORMAT = os.getenv("ELEVENLABS_OUTPUT_FORMAT", "mp3_44100_128").strip().lower()
# One multilingual voice for all languages; per-language overrides are optional.
ELEVENLABS_VOICE_ID = os.getenv("ELEVENLABS_VOICE_ID", "").strip()
ELEVENLABS_VOICE_IDS = {
    lang: (os.getenv(f"ELEVENLABS_VOICE_ID_{lang.upper()}", "").strip() or ELEVENLABS_VOICE_ID)
    for lang in ("en", "hi", "pa", "gu")
}
ELEVENLABS_MODEL_IDS = {
    lang: (os.getenv(f"ELEVENLABS_MODEL_ID_{lang.upper()}", "").strip() or ELEVENLABS_MODEL_ID or _DEFAULT_MODELS[lang])
    for lang in ("en", "hi", "pa", "gu")
}
# Conversational delivery: a little less stability gives livelier intonation; v3 only accepts
# stability 0.0 / 0.5 / 1.0, so it keeps its default ("natural").
ELEVENLABS_VOICE_SETTINGS = {
    "stability": float(os.getenv("ELEVENLABS_STABILITY", "0.4")),
    "similarity_boost": float(os.getenv("ELEVENLABS_SIMILARITY", "0.8")),
    "style": float(os.getenv("ELEVENLABS_STYLE", "0.15")),
    "use_speaker_boost": True,
    # Slightly slower than default: easier to follow, especially for first-time users.
    "speed": float(os.getenv("ELEVENLABS_SPEED", "0.92")),
}
# The fixed prompts (language choice, welcome) are spoken slower still.
ELEVENLABS_PRESET_SPEED = float(os.getenv("ELEVENLABS_PRESET_SPEED", "0.85"))
PRESET_CATEGORIES = ("choose_language", "welcome")


def _speed_for(category: str) -> float:
    return ELEVENLABS_PRESET_SPEED if category in PRESET_CATEGORIES else ELEVENLABS_VOICE_SETTINGS["speed"]

TTS_PROVIDER = (os.getenv("TTS_PROVIDER", "").strip().lower()
                or ("speakatoo" if SPEAKATOO_API_KEY and not ELEVENLABS_API_KEY else "elevenlabs"))
if TTS_PROVIDER == "elevenlabs":
    if not ELEVENLABS_OUTPUT_FORMAT.startswith(("mp3_", "wav_")):
        print(f"[TTS] ELEVENLABS_OUTPUT_FORMAT={ELEVENLABS_OUTPUT_FORMAT} is not mp3_*/wav_*; using mp3_44100_128.")
        ELEVENLABS_OUTPUT_FORMAT = "mp3_44100_128"
    AUDIO_FORMAT = ELEVENLABS_OUTPUT_FORMAT.split("_", 1)[0]  # mp3 | wav
else:
    AUDIO_FORMAT = SPEAKATOO_FORMAT
SPEAKATOO_SYNTHESIZE_TYPE = os.getenv("SPEAKATOO_SYNTHESIZE_TYPE", "save")

CACHE_DIR = Path(os.getenv("DATA_DIR", Path(__file__).resolve().parents[2] / "data")) / "tts_cache"
CACHE_DIR.mkdir(parents=True, exist_ok=True)
INDEX_PATH = CACHE_DIR / "index.json"

SUPPORTED_LANGS = ("en", "hi", "pa", "gu")
SUPPORTED_CATEGORIES = ("choose_language", "welcome", "chat_response", "generic")

LANGUAGE_VOICE_IDS = {
    "en": os.getenv("SPEAKATOO_VOICE_ID_EN", ""),
    "hi": os.getenv("SPEAKATOO_VOICE_ID_HI", ""),
    "pa": os.getenv("SPEAKATOO_VOICE_ID_PA", ""),
    "gu": os.getenv("SPEAKATOO_VOICE_ID_GU", ""),
}

PRESET_TEXTS: dict[str, dict[str, str]] = {
    "choose_language": {
        # <break> tags give real pauses (supported by eleven_multilingual_v2).
        "en": 'Namaste! <break time="0.4s" /> Please choose your language. <break time="0.6s" /> '
              'Hindi, <break time="0.4s" /> English, <break time="0.4s" /> Punjabi, <break time="0.4s" /> or Gujarati.',
    },
    "welcome": {
        "en": "Hello! How can I help you today?",
        "hi": "नमस्ते! मैं आपकी कैसे मदद कर सकती हूँ?",
        "pa": "ਸਤ ਸ੍ਰੀ ਅਕਾਲ! ਮੈਂ ਤੁਹਾਡੀ ਕਿਵੇਂ ਮਦਦ ਕਰ ਸਕਦੀ ਹਾਂ?",
        "gu": "નમસ્તે! હું આજે તમારી કેવી રીતે મદદ કરી શકું?",
    },
}

_cache_locks: dict[str, asyncio.Lock] = {}  # one per clip, so different clips generate in parallel

# --- Rhubarb Lip Sync (optional) -------------------------------------------------
# Rhubarb's phonetic recognizer is language-independent. If the binary is missing the
# viseme endpoints answer 503 and the frontend builds mouth shapes from the audio itself.
RHUBARB_PATH = os.getenv("RHUBARB_PATH") or shutil.which("rhubarb") or "/opt/rhubarb/rhubarb"
FFMPEG_PATH = os.getenv("FFMPEG_PATH") or shutil.which("ffmpeg")
MPG123_PATH = os.getenv("MPG123_PATH") or shutil.which("mpg123")  # small MP3 decoder
RHUBARB_TIMEOUT = float(os.getenv("RHUBARB_TIMEOUT", "20"))
# Rhubarb mouth shapes -> TalkingHead visemes. X (rest) is skipped.
RHUBARB_TO_VISEME = {"A": "PP", "B": "kk", "C": "I", "D": "aa", "E": "O", "F": "U", "G": "FF", "H": "TH"}
_rhubarb_slots = asyncio.Semaphore(2)
_viseme_locks: dict[str, asyncio.Lock] = {}


class TTSRequest(BaseModel):
    text: str = Field(min_length=1)
    lang: str
    category: str = "generic"
    cache_key: str | None = None
    # The text spoken just before / after this clip (same reply): ElevenLabs uses it to keep
    # the intonation continuous across chunks. Ignored by models that don't support it.
    previous_text: str | None = Field(default=None, max_length=1000)
    next_text: str | None = Field(default=None, max_length=1000)


def _ensure_cache_index() -> None:
    if not INDEX_PATH.exists():
        INDEX_PATH.write_text("{}", encoding="utf-8")


def _read_cache_index() -> dict[str, Any]:
    _ensure_cache_index()
    try:
        return json.loads(INDEX_PATH.read_text(encoding="utf-8"))
    except json.JSONDecodeError:
        return {}


def _write_cache_index(data: dict[str, Any]) -> None:
    INDEX_PATH.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")


def _build_cache_key(category: str, lang: str, text: str, cache_key: str | None = None, context: str = "") -> str:
    source = cache_key.strip() if cache_key else text.strip()
    if context:
        source = f"{source}|ctx:{context}"
    if TTS_PROVIDER == "elevenlabs":
        # A new voice, model or format must not reuse clips made with the old one.
        voice = ELEVENLABS_VOICE_IDS.get(lang, "")
        source = (f"elevenlabs|{voice}|{ELEVENLABS_MODEL_IDS.get(lang, '')}|{ELEVENLABS_OUTPUT_FORMAT}"
                  f"|speed={_speed_for(category)}|{source}")
    digest = hashlib.sha256(f"{category}|{lang}|{source}".encode("utf-8")).hexdigest()[:20]
    return digest


def _cache_path(category: str, lang: str, text: str, cache_key: str | None = None, context: str = "") -> Path:
    digest = _build_cache_key(category, lang, text, cache_key, context)
    directory = CACHE_DIR / category / lang
    directory.mkdir(parents=True, exist_ok=True)
    return directory / f"{digest}.{AUDIO_FORMAT}"


def _cache_media_type(path: Path) -> str:
    suffix = path.suffix.lower()
    if suffix == ".wav":
        return "audio/wav"
    if suffix == ".ogg":
        return "audio/ogg"
    return "audio/mpeg"


def _validate_lang(lang: str) -> None:
    if lang not in SUPPORTED_LANGS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported lang '{lang}'. Supported: {list(SUPPORTED_LANGS)}",
        )


def _validate_category(category: str) -> None:
    if category not in SUPPORTED_CATEGORIES:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported category '{category}'. Supported: {list(SUPPORTED_CATEGORIES)}",
        )


def _get_voice_id(lang: str) -> str:
    _validate_lang(lang)
    voice_id = LANGUAGE_VOICE_IDS.get(lang, "").strip()
    if not voice_id:
        raise HTTPException(
            status_code=503,
            detail=f"Speakatoo voice id not configured for '{lang}'.",
        )
    return voice_id


def _assert_speakatoo_ready() -> None:
    missing: list[str] = []
    if not SPEAKATOO_API_KEY:
        missing.append("SPEAKATOO_API_KEY")
    if not SPEAKATOO_USERNAME:
        missing.append("SPEAKATOO_USERNAME")
    if not SPEAKATOO_PASSWORD:
        missing.append("SPEAKATOO_PASSWORD")

    if missing:
        raise HTTPException(
            status_code=503,
            detail=f"Speakatoo is not fully configured. Missing: {', '.join(missing)}",
        )


def _safe_title(text: str) -> str:
    cleaned = "".join(ch if ch.isalnum() or ch in (" ", "_", "-") else " " for ch in text)
    compact = " ".join(cleaned.split())
    return (compact[:48] or "JanSaathi").replace(" ", "_")


def _preview_text(text: str, limit: int = 120) -> str:
    compact = " ".join(text.split())
    if len(compact) <= limit:
        return compact
    return f"{compact[:limit]}..."


def _extract_audio_bytes(payload: Any) -> bytes | None:
    candidates: list[str] = []

    def _collect(obj: Any) -> None:
        if isinstance(obj, dict):
            for key, value in obj.items():
                lowered = key.lower()
                if isinstance(value, str) and any(token in lowered for token in ("base64", "audio_content", "audio")):
                    candidates.append(value)
                else:
                    _collect(value)
        elif isinstance(obj, list):
            for item in obj:
                _collect(item)

    _collect(payload)
    for value in candidates:
        try:
            return base64.b64decode(value, validate=True)
        except Exception:
            continue
    return None


def _extract_audio_url(payload: Any) -> str | None:
    keys = {
        "url",
        "uri",
        "tts_uri",
        "audio_url",
        "audio_file",
        "file_url",
        "download_url",
        "path",
        "audio_path",
        "file_path",
        "voice_url",
    }

    def _search(obj: Any) -> str | None:
        if isinstance(obj, dict):
            for key, value in obj.items():
                if isinstance(value, str) and key.lower() in keys and value.strip():
                    return value
                found = _search(value)
                if found:
                    return found
        elif isinstance(obj, list):
            for item in obj:
                found = _search(item)
                if found:
                    return found
        return None

    return _search(payload)


async def _download_audio(url: str) -> bytes:
    target = url if url.startswith("http") else urljoin(SPEAKATOO_BASE_URL, url)
    async with httpx.AsyncClient(timeout=90.0, follow_redirects=True) as client:
        response = await client.get(target)
    if not response.is_success:
        raise RuntimeError(f"Could not download Speakatoo audio: {response.status_code}")
    return response.content


def _missing_config() -> list[str]:
    """Settings the active TTS provider still needs (empty when ready)."""
    if TTS_PROVIDER == "elevenlabs":
        missing = [] if ELEVENLABS_API_KEY else ["ELEVENLABS_API_KEY"]
        no_voice = [lang for lang, voice in ELEVENLABS_VOICE_IDS.items() if not voice]
        if no_voice:
            missing.append("ELEVENLABS_VOICE_ID" if len(no_voice) == 4
                           else f"ELEVENLABS_VOICE_ID_* for {', '.join(no_voice)}")
        return missing
    missing = [name for name, value in (
        ("SPEAKATOO_API_KEY", SPEAKATOO_API_KEY),
        ("SPEAKATOO_USERNAME", SPEAKATOO_USERNAME),
        ("SPEAKATOO_PASSWORD", SPEAKATOO_PASSWORD),
    ) if not value]
    no_voice = [lang for lang, voice_id in LANGUAGE_VOICE_IDS.items() if not voice_id]
    if no_voice:
        missing.append(f"voice ids for {', '.join(no_voice)}")
    return missing


def _supports_context(model_id: str) -> bool:
    return not model_id.startswith("eleven_v3")


def _context_key(lang: str, previous_text: str | None, next_text: str | None) -> str:
    """Part of the cache key for chunk context, only when the language's model uses it."""
    if TTS_PROVIDER != "elevenlabs" or not _supports_context(ELEVENLABS_MODEL_IDS.get(lang, "")):
        return ""
    if not (previous_text or next_text):
        return ""
    return hashlib.sha256(f"{previous_text or ''}|{next_text or ''}".encode("utf-8")).hexdigest()[:12]


async def _request_elevenlabs_audio(text: str, lang: str, previous_text: str | None = None, next_text: str | None = None,
                                   speed: float | None = None) -> bytes:
    _validate_lang(lang)
    if not ELEVENLABS_API_KEY:
        raise HTTPException(status_code=503, detail="ElevenLabs is not configured. Missing: ELEVENLABS_API_KEY")
    voice_id = ELEVENLABS_VOICE_IDS.get(lang, "")
    if not voice_id:
        raise HTTPException(status_code=503, detail=f"ElevenLabs voice id not configured for '{lang}'.")
    model_id = ELEVENLABS_MODEL_IDS[lang]

    payload: dict[str, Any] = {"text": text, "model_id": model_id}
    if not model_id.startswith("eleven_multilingual_v2"):  # that model rejects language_code
        payload["language_code"] = lang
    if _supports_context(model_id):
        payload["voice_settings"] = {**ELEVENLABS_VOICE_SETTINGS, "speed": speed or ELEVENLABS_VOICE_SETTINGS["speed"]}
        if previous_text:
            payload["previous_text"] = previous_text
        if next_text:
            payload["next_text"] = next_text
    async with httpx.AsyncClient(timeout=60.0) as client:
        response = await client.post(
            f"{ELEVENLABS_BASE_URL}/v1/text-to-speech/{voice_id}",
            params={"output_format": ELEVENLABS_OUTPUT_FORMAT},
            json=payload,
            headers={"xi-api-key": ELEVENLABS_API_KEY, "Accept": "audio/*"},
        )
    if response.is_success and response.content:
        return response.content
    try:
        detail = response.json().get("detail")
        if isinstance(detail, dict):
            detail = detail.get("message") or detail.get("status")
    except Exception:
        detail = response.text[:300]
    raise RuntimeError(f"ElevenLabs error {response.status_code}: {str(detail)[:300]}")


async def _request_audio(text: str, lang: str, previous_text: str | None = None, next_text: str | None = None,
                         speed: float | None = None) -> bytes:
    if TTS_PROVIDER == "elevenlabs":
        return await _request_elevenlabs_audio(text, lang, previous_text, next_text, speed)
    return await _request_speakatoo_audio(text, lang)


async def _request_speakatoo_audio(text: str, lang: str) -> bytes:
    _assert_speakatoo_ready()
    voice_id = _get_voice_id(lang)

    headers = {
        "Content-Type": "application/json",
        "X-API-KEY": SPEAKATOO_API_KEY,
    }
    payload = {
        "username": SPEAKATOO_USERNAME,
        "password": SPEAKATOO_PASSWORD,
        "tts_title": _safe_title(text),
        "ssml_mode": "0",
        "tts_engine": SPEAKATOO_ENGINE,
        "tts_format": SPEAKATOO_FORMAT,
        "tts_text": text,
        "tts_resource_ids": voice_id,
        "synthesize_type": SPEAKATOO_SYNTHESIZE_TYPE,
    }

    # print(
    #     "[TTS] Speakatoo request:",
    #     {
    #         "lang": lang,
    #         "voice_id": voice_id,
    #         "engine": SPEAKATOO_ENGINE,
    #         "format": SPEAKATOO_FORMAT,
    #         "synthesize_type": SPEAKATOO_SYNTHESIZE_TYPE,
    #         "title": payload["tts_title"],
    #         "text_preview": _preview_text(text),
    #         "text_length": len(text),
    #     },
    # )

    async with httpx.AsyncClient(timeout=120.0, follow_redirects=True) as client:
        response = await client.post(SPEAKATOO_API_URL, json=payload, headers=headers)

    content_type = response.headers.get("content-type", "").lower()
    if response.is_success and content_type.startswith("audio/"):
        return response.content

    try:
        data = response.json()
    except Exception:
        print(f"[TTS] Speakatoo raw response text: {response.text[:1000]}")
        raise RuntimeError(f"Speakatoo error {response.status_code}: {response.text[:300]}")

    print(f"[TTS] Speakatoo response meta: status={response.status_code} content_type={content_type}")
    print(f"[TTS] Speakatoo response payload: {json.dumps(data, ensure_ascii=False)[:1500]}")
    if response.status_code >= 400:
        message = data.get("message") if isinstance(data, dict) else None
        raise RuntimeError(message or f"Speakatoo error {response.status_code}")

    print(f"[TTS] Speakatoo JSON response: {json.dumps(data, ensure_ascii=False)[:1500]}")

    if response.status_code >= 400:
        message = data.get("message") if isinstance(data, dict) else None
        raise RuntimeError(message or f"Speakatoo error {response.status_code}")

    if isinstance(data, dict) and (data.get("status") is False or data.get("result") is False):
        raise RuntimeError(data.get("message") or "Speakatoo synthesis failed.")

    audio_bytes = _extract_audio_bytes(data)
    if audio_bytes:
        return audio_bytes

    audio_url = _extract_audio_url(data)
    if audio_url:
        return await _download_audio(audio_url)

    raise RuntimeError("Speakatoo response did not include playable audio content.")


async def _cache_audio(
    *,
    category: str,
    lang: str,
    text: str,
    cache_key: str | None = None,
    previous_text: str | None = None,
    next_text: str | None = None,
) -> Path:
    _validate_lang(lang)
    _validate_category(category)
    path = _cache_path(category, lang, text, cache_key, _context_key(lang, previous_text, next_text))
    if path.exists():
        return path

    lock = _cache_locks.setdefault(str(path), asyncio.Lock())
    async with lock:
        if path.exists():
            return path

        audio_bytes = await _request_audio(text, lang, previous_text, next_text, _speed_for(category))
        path.write_bytes(audio_bytes)

        index = _read_cache_index()
        index[str(path.relative_to(CACHE_DIR))] = {
            "category": category,
            "lang": lang,
            "cache_key": cache_key,
            "text": text,
            "created_at": datetime.now(timezone.utc).isoformat(),
            "format": AUDIO_FORMAT,
            "provider": TTS_PROVIDER,
        }
        _write_cache_index(index)

    return path


def rhubarb_available() -> bool:
    return os.path.isfile(RHUBARB_PATH) and os.access(RHUBARB_PATH, os.X_OK)


async def _run(args: list[str], timeout: float) -> bytes:
    proc = await asyncio.create_subprocess_exec(
        *args, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE
    )
    try:
        stdout, stderr = await asyncio.wait_for(proc.communicate(), timeout)
    except asyncio.TimeoutError:
        proc.kill()
        await proc.wait()
        raise RuntimeError(f"{os.path.basename(args[0])} timed out after {timeout:.0f}s")
    if proc.returncode != 0:
        raise RuntimeError(f"{os.path.basename(args[0])} failed: {stderr.decode(errors='replace')[:300]}")
    return stdout


def _cues_to_track(cues: list[dict[str, Any]]) -> dict[str, list]:
    track: dict[str, list] = {"visemes": [], "vtimes": [], "vdurations": []}
    for cue in cues:
        viseme = RHUBARB_TO_VISEME.get(str(cue.get("value")))
        if not viseme:
            continue
        start = round(float(cue["start"]) * 1000)
        end = round(float(cue["end"]) * 1000)
        if end <= start:
            continue
        track["visemes"].append(viseme)
        track["vtimes"].append(start)
        track["vdurations"].append(end - start)
    return track


def _visemes_path(audio_path: Path) -> Path:
    return audio_path.with_name(f"{audio_path.stem}.visemes.json")


async def _compute_visemes(audio_path: Path) -> dict[str, list]:
    """Runs ffmpeg + Rhubarb on a cached TTS file; the result is cached next to the audio."""
    out_path = _visemes_path(audio_path)
    if out_path.exists():
        return json.loads(out_path.read_text(encoding="utf-8"))
    if not rhubarb_available():
        raise HTTPException(status_code=503, detail="Rhubarb Lip Sync is not installed.")

    lock = _viseme_locks.setdefault(str(audio_path), asyncio.Lock())
    async with lock:
        if out_path.exists():
            return json.loads(out_path.read_text(encoding="utf-8"))
        async with _rhubarb_slots:
            with tempfile.TemporaryDirectory() as tmp:
                source = audio_path
                suffix = audio_path.suffix.lower()
                if suffix in (".wav", ".ogg"):
                    pass  # Rhubarb reads these directly
                elif suffix == ".mp3" and MPG123_PATH:
                    source = Path(tmp) / "speech.wav"
                    await _run([MPG123_PATH, "-q", "-m", "-w", str(source), str(audio_path)], RHUBARB_TIMEOUT)
                elif FFMPEG_PATH:
                    source = Path(tmp) / "speech.wav"
                    await _run([FFMPEG_PATH, "-v", "error", "-y", "-i", str(audio_path),
                                "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", str(source)], RHUBARB_TIMEOUT)
                else:
                    raise HTTPException(status_code=503, detail=f"No decoder installed for {suffix} audio.")
                raw = await _run([RHUBARB_PATH, "-r", "phonetic", "-f", "json", "-q", str(source)], RHUBARB_TIMEOUT)
        track = _cues_to_track(json.loads(raw).get("mouthCues", []))
        out_path.write_text(json.dumps(track), encoding="utf-8")
        _viseme_locks.pop(str(audio_path), None)
        return track


async def _visemes_response(audio_path: Path) -> dict[str, list]:
    try:
        return await _compute_visemes(audio_path)
    except HTTPException:
        raise
    except Exception as exc:
        print(f"[TTS] Viseme generation failed for {audio_path.name}: {exc}")
        raise HTTPException(status_code=503, detail="Viseme generation failed.")


def _warm_visemes(audio_path: Path) -> None:
    """Start Rhubarb in the background so visemes are often ready before the browser asks."""
    if rhubarb_available() and not _visemes_path(audio_path).exists():
        task = asyncio.create_task(_compute_visemes(audio_path))
        task.add_done_callback(lambda t: t.cancelled() or t.exception())


def _preset_path(preset_key: str, lang: str) -> Path:
    texts = PRESET_TEXTS.get(preset_key)
    if not texts:
        raise HTTPException(status_code=404, detail=f"Unknown preset '{preset_key}'.")
    if lang not in texts:
        raise HTTPException(status_code=400, detail=f"Preset '{preset_key}' is not available for '{lang}'.")
    return _cache_path(preset_key, lang, texts[lang], f"{preset_key}:{lang}")


async def _serve_preset(preset_key: str, lang: str) -> FileResponse:
    texts = PRESET_TEXTS.get(preset_key)
    if not texts:
        raise HTTPException(status_code=404, detail=f"Unknown preset '{preset_key}'.")
    if lang not in texts:
        raise HTTPException(
            status_code=400,
            detail=f"Preset '{preset_key}' is not available for '{lang}'.",
        )

    path = await _cache_audio(
        category=preset_key,
        lang=lang,
        text=texts[lang],
        cache_key=f"{preset_key}:{lang}",
    )
    return FileResponse(str(path), media_type=_cache_media_type(path))


async def preload_model() -> None:
    """
    Keep the original startup hook name so the rest of the backend can stay unchanged.
    Pre-generates only the fixed preset clips if the TTS provider is configured.
    """
    missing = _missing_config()
    if missing:
        print(f"[TTS] {TTS_PROVIDER} preset preload skipped. Missing: {', '.join(missing)}")
        return

    print(f"[TTS] Preloading {TTS_PROVIDER} preset audio clips...")
    for preset_key, langs in PRESET_TEXTS.items():
        for lang, text in langs.items():
            try:
                path = await _cache_audio(
                    category=preset_key,
                    lang=lang,
                    text=text,
                    cache_key=f"{preset_key}:{lang}",
                )
                if rhubarb_available():
                    await _compute_visemes(path)
            except Exception as exc:
                print(f"[TTS] Could not preload {preset_key}/{lang}: {exc}")
    print(f"[TTS] {TTS_PROVIDER} presets ready (lip-sync visemes: {'yes' if rhubarb_available() else 'no Rhubarb'}).")


@router.get("/tts/preset/{preset_key}/{lang}")
async def preset_audio(preset_key: str, lang: str):
    return await _serve_preset(preset_key, lang)


@router.get("/tts/preset/{preset_key}/{lang}/visemes")
async def preset_visemes(preset_key: str, lang: str):
    path = _preset_path(preset_key, lang)
    if not path.exists():
        raise HTTPException(status_code=404, detail="Audio not generated yet.")
    return await _visemes_response(path)


@router.get("/tts/welcome/{lang}")
async def welcome_audio(lang: str):
    return await _serve_preset("welcome", lang)


@router.post("/tts")
async def synthesize(req: TTSRequest):
    text = req.text.strip()
    if not text:
        raise HTTPException(status_code=400, detail="Text is required.")

    _validate_lang(req.lang)
    category = req.category.strip() or "generic"
    _validate_category(category)

    try:
        path = await _cache_audio(
            category=category,
            lang=req.lang,
            text=text,
            cache_key=req.cache_key,
            previous_text=req.previous_text,
            next_text=req.next_text,
        )
    except HTTPException:
        raise
    except Exception as exc:
        print(f"[TTS] {TTS_PROVIDER} synthesis error: {exc}")
        raise HTTPException(status_code=503, detail=f"TTS unavailable: {str(exc)[:300]}")

    _warm_visemes(path)
    return FileResponse(str(path), media_type=_cache_media_type(path))


@router.post("/tts/visemes")
async def synthesize_visemes(req: TTSRequest):
    """Rhubarb mouth cues for audio already made by POST /api/tts (same request body)."""
    text = req.text.strip()
    _validate_lang(req.lang)
    category = req.category.strip() or "generic"
    _validate_category(category)
    path = _cache_path(category, req.lang, text, req.cache_key, _context_key(req.lang, req.previous_text, req.next_text))
    if not path.exists():
        raise HTTPException(status_code=404, detail="Audio not generated yet.")
    return await _visemes_response(path)
