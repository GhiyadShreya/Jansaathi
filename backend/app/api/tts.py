"""ElevenLabs text-to-speech with a disk cache and optional Rhubarb lip-sync data.

Without ELEVENLABS_API_KEY / ELEVENLABS_VOICE_ID the frontend falls back to the browser's voice.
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

import httpx
from dotenv import load_dotenv
from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from app.services.visemes import track_from_alignment

load_dotenv(Path(__file__).resolve().parents[2] / ".env")

router = APIRouter()

SUPPORTED_LANGS = ("en", "hi", "pa", "gu")
SUPPORTED_CATEGORIES = ("choose_language", "welcome", "chat_response", "generic")
PRESET_CATEGORIES = ("choose_language", "welcome")
TTS_TIMEOUT = float(os.getenv("TTS_TIMEOUT", "12"))  # seconds to wait for ElevenLabs


ELEVENLABS_API_KEY = os.getenv("ELEVENLABS_API_KEY", "").strip()
ELEVENLABS_BASE_URL = os.getenv("ELEVENLABS_BASE_URL", "https://api.elevenlabs.io").rstrip("/")

# One multilingual voice for every language; ELEVENLABS_VOICE_ID_<LANG> overrides one language.
ELEVENLABS_VOICE_ID = os.getenv("ELEVENLABS_VOICE_ID", "").strip()
ELEVENLABS_VOICE_IDS = {
    lang: os.getenv(f"ELEVENLABS_VOICE_ID_{lang.upper()}", "").strip() or ELEVENLABS_VOICE_ID
    for lang in SUPPORTED_LANGS
}

# English and Hindi use eleven_multilingual_v2: the most natural voice, about 3x faster than v3,
# and it accepts previous_text/next_text so chunks of one reply join smoothly.
# Gujarati and Punjabi need eleven_v3 (v2 doesn't speak them).
_DEFAULT_MODELS = {"en": "eleven_multilingual_v2", "hi": "eleven_multilingual_v2", "pa": "eleven_v3", "gu": "eleven_v3"}
ELEVENLABS_MODEL_ID = os.getenv("ELEVENLABS_MODEL_ID", "").strip()
ELEVENLABS_MODEL_IDS = {
    lang: os.getenv(f"ELEVENLABS_MODEL_ID_{lang.upper()}", "").strip() or ELEVENLABS_MODEL_ID or _DEFAULT_MODELS[lang]
    for lang in SUPPORTED_LANGS
}

# Only mp3_* and wav_* play in every browser.
ELEVENLABS_OUTPUT_FORMAT = os.getenv("ELEVENLABS_OUTPUT_FORMAT", "mp3_44100_128").strip().lower()
if not ELEVENLABS_OUTPUT_FORMAT.startswith(("mp3_", "wav_")):
    print(f"[TTS] ELEVENLABS_OUTPUT_FORMAT={ELEVENLABS_OUTPUT_FORMAT} is not mp3_*/wav_*; using mp3_44100_128.")
    ELEVENLABS_OUTPUT_FORMAT = "mp3_44100_128"
AUDIO_FORMAT = ELEVENLABS_OUTPUT_FORMAT.split("_", 1)[0]  # file extension: mp3 | wav

# Conversational delivery: slightly lower stability gives livelier intonation.
# (eleven_v3 only accepts fixed stability values, so it keeps its own defaults.)
ELEVENLABS_VOICE_SETTINGS = {
    "stability": float(os.getenv("ELEVENLABS_STABILITY", "0.4")),
    "similarity_boost": float(os.getenv("ELEVENLABS_SIMILARITY", "0.8")),
    "style": float(os.getenv("ELEVENLABS_STYLE", "0.15")),
    "use_speaker_boost": True,
    # A little slower than normal: easier to follow for first-time users.
    "speed": float(os.getenv("ELEVENLABS_SPEED", "0.85")),
}
# The fixed prompts (language choice, welcome) are spoken slower still.
ELEVENLABS_PRESET_SPEED = float(os.getenv("ELEVENLABS_PRESET_SPEED", "0.8"))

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


def _speed_for(category: str) -> float:
    return ELEVENLABS_PRESET_SPEED if category in PRESET_CATEGORIES else ELEVENLABS_VOICE_SETTINGS["speed"]


def _supports_context(model_id: str) -> bool:
    """eleven_v3 ignores voice settings and previous_text/next_text; the other models use them."""
    return not model_id.startswith("eleven_v3")


def _missing_config() -> list[str]:
    """Settings still needed before ElevenLabs can speak (empty list when ready)."""
    missing = [] if ELEVENLABS_API_KEY else ["ELEVENLABS_API_KEY"]
    no_voice = [lang for lang, voice in ELEVENLABS_VOICE_IDS.items() if not voice]
    if no_voice:
        missing.append("ELEVENLABS_VOICE_ID" if len(no_voice) == len(SUPPORTED_LANGS)
                       else f"ELEVENLABS_VOICE_ID_* for {', '.join(no_voice)}")
    return missing


async def _request_elevenlabs_audio(text: str, lang: str, previous_text: str | None = None,
                                    next_text: str | None = None, speed: float | None = None) -> tuple[bytes, dict | None]:
    """Audio plus ElevenLabs' character timings (None if the model doesn't return them)."""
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

    url = f"{ELEVENLABS_BASE_URL}/v1/text-to-speech/{voice_id}"
    params = {"output_format": ELEVENLABS_OUTPUT_FORMAT}
    async with httpx.AsyncClient(timeout=60.0) as client:
        # Same audio and price, plus when each character is spoken: that drives the lip-sync.
        response = await client.post(f"{url}/with-timestamps", params=params, json=payload,
                                     headers={"xi-api-key": ELEVENLABS_API_KEY})
        if response.is_success:
            try:
                data = response.json()
                return base64.b64decode(data["audio_base64"]), data.get("alignment")
            except (ValueError, KeyError, TypeError) as exc:
                print(f"[TTS] Timestamped response unreadable ({exc}); requesting plain audio.")
        if response.is_success or response.status_code in (400, 404, 422):
            # Timestamps unsupported for this model: plain audio, lip-sync from the audio instead.
            response = await client.post(url, params=params, json=payload,
                                         headers={"xi-api-key": ELEVENLABS_API_KEY, "Accept": "audio/*"})
            if response.is_success and response.content:
                return response.content, None

    try:
        detail = response.json().get("detail")
        if isinstance(detail, dict):
            detail = detail.get("message") or detail.get("status")
    except Exception:
        detail = response.text[:300]
    raise RuntimeError(f"ElevenLabs error {response.status_code}: {str(detail)[:300]}")


async def _request_audio(text: str, lang: str, previous_text: str | None = None,
                         next_text: str | None = None, speed: float | None = None) -> tuple[bytes, dict | None]:
    """ElevenLabs audio, or an error after TTS_TIMEOUT seconds (the browser voice then takes over)."""
    return await asyncio.wait_for(
        _request_elevenlabs_audio(text, lang, previous_text, next_text, speed), TTS_TIMEOUT
    )


# Cache layout: data/tts_cache/<category>/<lang>/<hash>.<mp3|wav>, indexed in index.json.

CACHE_DIR = Path(os.getenv("DATA_DIR", Path(__file__).resolve().parents[2] / "data")) / "tts_cache"
CACHE_DIR.mkdir(parents=True, exist_ok=True)
INDEX_PATH = CACHE_DIR / "index.json"
_cache_locks: dict[str, asyncio.Lock] = {}  # one per clip, so different clips generate in parallel


def _read_cache_index() -> dict[str, Any]:
    try:
        return json.loads(INDEX_PATH.read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        return {}


def _write_cache_index(data: dict[str, Any]) -> None:
    INDEX_PATH.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")


def _context_key(lang: str, previous_text: str | None, next_text: str | None) -> str:
    """The neighbouring text changes how a chunk sounds, so it's part of the cache key
    (only for models that use it)."""
    if not _supports_context(ELEVENLABS_MODEL_IDS.get(lang, "")) or not (previous_text or next_text):
        return ""
    return hashlib.sha256(f"{previous_text or ''}|{next_text or ''}".encode("utf-8")).hexdigest()[:12]


def _cache_path(category: str, lang: str, text: str, cache_key: str | None = None, context: str = "") -> Path:
    source = cache_key.strip() if cache_key else text.strip()
    if context:
        source = f"{source}|ctx:{context}"
    # A new voice, model, format or speed must not reuse clips made with the old one.
    source = (f"elevenlabs|{ELEVENLABS_VOICE_IDS.get(lang, '')}|{ELEVENLABS_MODEL_IDS.get(lang, '')}"
              f"|{ELEVENLABS_OUTPUT_FORMAT}|speed={_speed_for(category)}|{source}")
    digest = hashlib.sha256(f"{category}|{lang}|{source}".encode("utf-8")).hexdigest()[:20]
    directory = CACHE_DIR / category / lang
    directory.mkdir(parents=True, exist_ok=True)
    return directory / f"{digest}.{AUDIO_FORMAT}"


def _alignment_path(audio_path: Path) -> Path:
    return audio_path.with_name(f"{audio_path.stem}.alignment.json")


def _cache_media_type(path: Path) -> str:
    return {".wav": "audio/wav", ".ogg": "audio/ogg"}.get(path.suffix.lower(), "audio/mpeg")


def _validate_lang(lang: str) -> None:
    if lang not in SUPPORTED_LANGS:
        raise HTTPException(status_code=400, detail=f"Unsupported lang '{lang}'. Supported: {list(SUPPORTED_LANGS)}")


def _validate_category(category: str) -> None:
    if category not in SUPPORTED_CATEGORIES:
        raise HTTPException(status_code=400,
                            detail=f"Unsupported category '{category}'. Supported: {list(SUPPORTED_CATEGORIES)}")


async def _cache_audio(*, category: str, lang: str, text: str, cache_key: str | None = None,
                       previous_text: str | None = None, next_text: str | None = None) -> Path:
    """Path to the clip on disk, generating it with ElevenLabs first if it isn't cached yet."""
    _validate_lang(lang)
    _validate_category(category)
    path = _cache_path(category, lang, text, cache_key, _context_key(lang, previous_text, next_text))
    def done() -> bool:
        # A clip cached before timings were stored is made again once, so it gets text-timed lip-sync.
        aligned = _alignment_path(path)
        return path.exists() and (aligned.exists() or aligned.with_suffix(".none").exists())

    if done():
        return path

    async with _cache_locks.setdefault(str(path), asyncio.Lock()):
        if done():  # another request made it while we waited
            return path
        audio, alignment = await _request_audio(text, lang, previous_text, next_text, _speed_for(category))
        path.write_bytes(audio)
        if alignment:
            _alignment_path(path).write_text(json.dumps(alignment, ensure_ascii=False), encoding="utf-8")
        else:
            _alignment_path(path).with_suffix(".none").touch()  # don't ask again for this clip

        index = _read_cache_index()
        index[str(path.relative_to(CACHE_DIR))] = {
            "category": category,
            "lang": lang,
            "cache_key": cache_key,
            "text": text,
            "created_at": datetime.now(timezone.utc).isoformat(),
            "format": AUDIO_FORMAT,
            "provider": "elevenlabs",
        }
        _write_cache_index(index)
    return path


RHUBARB_PATH = os.getenv("RHUBARB_PATH") or shutil.which("rhubarb") or "/opt/rhubarb/rhubarb"
MPG123_PATH = os.getenv("MPG123_PATH") or shutil.which("mpg123")  # small MP3 -> WAV decoder
FFMPEG_PATH = os.getenv("FFMPEG_PATH") or shutil.which("ffmpeg")  # only for other formats
RHUBARB_TIMEOUT = float(os.getenv("RHUBARB_TIMEOUT", "20"))
# Rhubarb mouth shapes -> avatar visemes. X (mouth at rest) is skipped.
RHUBARB_TO_VISEME = {"A": "PP", "B": "kk", "C": "I", "D": "aa", "E": "O", "F": "U", "G": "FF", "H": "TH"}
_rhubarb_slots = asyncio.Semaphore(2)  # at most 2 Rhubarb processes at once
_viseme_locks: dict[str, asyncio.Lock] = {}


def rhubarb_available() -> bool:
    return os.path.isfile(RHUBARB_PATH) and os.access(RHUBARB_PATH, os.X_OK)


async def _run(args: list[str], timeout: float) -> bytes:
    proc = await asyncio.create_subprocess_exec(*args, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE)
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
        start, end = round(float(cue["start"]) * 1000), round(float(cue["end"]) * 1000)
        if viseme and end > start:
            track["visemes"].append(viseme)
            track["vtimes"].append(start)
            track["vdurations"].append(end - start)
    return track


def _visemes_path(audio_path: Path) -> Path:
    return audio_path.with_name(f"{audio_path.stem}.visemes.json")


async def _compute_visemes(audio_path: Path) -> dict[str, list]:
    """Run Rhubarb on a cached clip; the result is cached next to the audio."""
    out_path = _visemes_path(audio_path)
    if out_path.exists():
        return json.loads(out_path.read_text(encoding="utf-8"))
    if not rhubarb_available():
        raise HTTPException(status_code=503, detail="Rhubarb Lip Sync is not installed.")

    async with _viseme_locks.setdefault(str(audio_path), asyncio.Lock()):
        if out_path.exists():
            return json.loads(out_path.read_text(encoding="utf-8"))
        async with _rhubarb_slots:
            with tempfile.TemporaryDirectory() as tmp:
                # Rhubarb reads WAV/OGG only, so MP3 is converted first.
                source, suffix = audio_path, audio_path.suffix.lower()
                if suffix in (".wav", ".ogg"):
                    pass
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
    """Mouth shapes timed from the text when ElevenLabs gave timings; otherwise Rhubarb on the audio."""
    aligned = _alignment_path(audio_path)
    if aligned.exists():
        track = track_from_alignment(json.loads(aligned.read_text(encoding="utf-8")))
        if track:
            return track
    try:
        return await _compute_visemes(audio_path)
    except HTTPException:
        raise
    except Exception as exc:
        print(f"[TTS] Viseme generation failed for {audio_path.name}: {exc}")
        raise HTTPException(status_code=503, detail="Viseme generation failed.")


def _warm_visemes(audio_path: Path) -> None:
    """Start Rhubarb in the background so visemes are often ready before the browser asks."""
    if rhubarb_available() and not _visemes_path(audio_path).exists() and not _alignment_path(audio_path).exists():
        task = asyncio.create_task(_compute_visemes(audio_path))
        task.add_done_callback(lambda t: t.cancelled() or t.exception())


def _preset_text(preset_key: str, lang: str) -> str:
    texts = PRESET_TEXTS.get(preset_key)
    if not texts:
        raise HTTPException(status_code=404, detail=f"Unknown preset '{preset_key}'.")
    if lang not in texts:
        raise HTTPException(status_code=400, detail=f"Preset '{preset_key}' is not available for '{lang}'.")
    return texts[lang]


async def _preset_audio(preset_key: str, lang: str) -> Path:
    return await _cache_audio(category=preset_key, lang=lang, text=_preset_text(preset_key, lang),
                              cache_key=f"{preset_key}:{lang}")


async def preload_model() -> None:
    """Startup hook (called from main.py): make the preset clips and their lip-sync data."""
    missing = _missing_config()
    if missing:
        print(f"[TTS] Preset preload skipped. Missing: {', '.join(missing)}")
        return

    print("[TTS] Preloading ElevenLabs preset audio clips...")
    for preset_key, langs in PRESET_TEXTS.items():
        for lang in langs:
            try:
                path = await _preset_audio(preset_key, lang)
                if rhubarb_available():
                    await _compute_visemes(path)
            except Exception as exc:
                print(f"[TTS] Could not preload {preset_key}/{lang}: {exc}")
    print(f"[TTS] Presets ready (lip-sync visemes: {'yes' if rhubarb_available() else 'no Rhubarb'}).")


class TTSRequest(BaseModel):
    text: str = Field(min_length=1)
    lang: str
    category: str = "generic"
    cache_key: str | None = None
    # The text spoken just before / after this clip (same reply): keeps intonation continuous
    # across chunks. Ignored by models that don't support it.
    previous_text: str | None = Field(default=None, max_length=1000)
    next_text: str | None = Field(default=None, max_length=1000)


@router.get("/tts/preset/{preset_key}/{lang}")
async def preset_audio(preset_key: str, lang: str):
    path = await _preset_audio(preset_key, lang)
    return FileResponse(str(path), media_type=_cache_media_type(path))


@router.get("/tts/preset/{preset_key}/{lang}/visemes")
async def preset_visemes(preset_key: str, lang: str):
    path = _cache_path(preset_key, lang, _preset_text(preset_key, lang), f"{preset_key}:{lang}")
    if not path.exists():
        raise HTTPException(status_code=404, detail="Audio not generated yet.")
    return await _visemes_response(path)


@router.get("/tts/welcome/{lang}")
async def welcome_audio(lang: str):
    return await preset_audio("welcome", lang)


@router.post("/tts")
async def synthesize(req: TTSRequest):
    text = req.text.strip()
    if not text:
        raise HTTPException(status_code=400, detail="Text is required.")
    category = req.category.strip() or "generic"
    try:
        path = await _cache_audio(category=category, lang=req.lang, text=text, cache_key=req.cache_key,
                                  previous_text=req.previous_text, next_text=req.next_text)
    except HTTPException:
        raise
    except Exception as exc:
        print(f"[TTS] ElevenLabs synthesis error: {str(exc) or type(exc).__name__}")
        raise HTTPException(status_code=503, detail=f"TTS unavailable: {str(exc)[:300]}")

    _warm_visemes(path)
    return FileResponse(str(path), media_type=_cache_media_type(path))


@router.post("/tts/visemes")
async def synthesize_visemes(req: TTSRequest):
    """Rhubarb mouth cues for audio already made by POST /api/tts (same request body)."""
    _validate_lang(req.lang)
    category = req.category.strip() or "generic"
    _validate_category(category)
    path = _cache_path(category, req.lang, req.text.strip(), req.cache_key,
                       _context_key(req.lang, req.previous_text, req.next_text))
    if not path.exists():
        raise HTTPException(status_code=404, detail="Audio not generated yet.")
    return await _visemes_response(path)
