"""
AI service layer: Groq (two models, one as backup for the other), then Ollama if Groq is unavailable.
Set GROQ_API_KEY (and optionally GROQ_MODEL / GROQ_FALLBACK_MODEL) in backend/.env for Groq.
Set OLLAMA_BASE_URL and OLLAMA_MODEL in backend/.env to use Ollama.
"""
import asyncio
import json
import os
import re
from typing import Any

import httpx

from app.services.reply_guard import FigureChecker, has_wrong_script, strip_wrong_script
from app.services.scheme_reference import MYSCHEME_URL, reference_block
from app.services.speech_text import spoken_text

GROQ_API_KEY = os.getenv("GROQ_API_KEY", "").strip()
GROQ_BASE_URL = os.getenv("GROQ_BASE_URL", "https://api.groq.com/openai/v1")
# qwen3.8-27b writes noticeably better Gujarati and Punjabi (and cleaner Hindi) than
# gpt-oss-120b, follows the JSON/spoken-text rules more reliably and answers faster.
# When one model hits Groq's per-minute limit, the other answers (each has its own quota).
GROQ_MODEL = os.getenv("GROQ_MODEL", "").strip() or "qwen/qwen3.8-27b"
GROQ_FALLBACK_MODEL = os.getenv("GROQ_FALLBACK_MODEL", "openai/gpt-oss-120b").strip()
OLLAMA_BASE_URL = os.getenv("OLLAMA_BASE_URL", "http://localhost:11434")
OLLAMA_MODEL = os.getenv("OLLAMA_MODEL", "llama3.2")


class GroqRateLimited(RuntimeError):
    """This model's per-minute quota is used up."""


async def _call_groq(
    system_prompt: str,
    user_message: str,
    max_tokens: int = 1024,
    temperature: float = 0.3,
    json_mode: bool = False,
    model: str = GROQ_MODEL,
    retry_on_limit: bool = True,
) -> str:
    payload = {
        "model": model,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_message},
        ],
        # Low temperature: fewer spelling slips and invented details in Indian languages.
        "temperature": temperature,
        # Reasoning models spend part of this on hidden reasoning tokens. Groq also counts
        # max_tokens against the per-minute token limit, so don't set it higher than needed.
        "max_tokens": max_tokens,
    }
    if model.startswith("openai/gpt-oss"):
        payload["reasoning_effort"] = "low"
    if json_mode:
        payload["response_format"] = {"type": "json_object"}
    async with httpx.AsyncClient(timeout=120) as client:
        url = f"{GROQ_BASE_URL}/chat/completions"
        headers = {
            "Authorization": f"Bearer {GROQ_API_KEY}",
            "Content-Type": "application/json",
        }
        resp = await client.post(url, json=payload, headers=headers)
        if resp.status_code == 429:
            if not retry_on_limit:
                raise GroqRateLimited(f"{model} hit its per-minute limit")
            # Per-minute limit hit: wait the few seconds Groq asks for, then retry once.
            try:
                wait = float(resp.headers.get("retry-after", "2"))
            except ValueError:
                wait = 2.0
            if wait <= 15:
                await asyncio.sleep(wait)
                resp = await client.post(url, json=payload, headers=headers)
        if resp.status_code == 400 and json_mode:
            # JSON mode rejected (unsupported model, or output failed JSON validation):
            # ask again without it; the caller parses leniently.
            print(f"[AI] Groq JSON mode failed ({resp.text[:200]}); retrying without it.")
            payload.pop("response_format", None)
            resp = await client.post(url, json=payload, headers=headers)
        resp.raise_for_status()
        data = resp.json()

    try:
        return data["choices"][0]["message"]["content"].strip()
    except (KeyError, IndexError) as e:
        raise ValueError(f"Unexpected Groq response format: {data}") from e


class AIKeyNotSet(RuntimeError):
    """No Groq key is configured and no Ollama server answered."""


async def _call_ollama(system_prompt: str, user_message: str, json_mode: bool = False) -> str:
    payload: dict[str, Any] = {
        "model": OLLAMA_MODEL,
        "stream": False,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_message},
        ],
    }
    if json_mode:
        payload["format"] = "json"
    async with httpx.AsyncClient(timeout=120) as client:
        resp = await client.post(f"{OLLAMA_BASE_URL}/api/chat", json=payload)
        resp.raise_for_status()
        data = resp.json()
        return data["message"]["content"].strip()


async def _call_ai(
    system_prompt: str,
    user_message: str,
    max_tokens: int = 1024,
    temperature: float = 0.3,
    json_mode: bool = False,
) -> str:
    if GROQ_API_KEY:
        models = [GROQ_MODEL] + ([GROQ_FALLBACK_MODEL] if GROQ_FALLBACK_MODEL and GROQ_FALLBACK_MODEL != GROQ_MODEL else [])
        for i, model in enumerate(models):
            last = i == len(models) - 1
            try:
                # Rate-limited: go straight to the next model rather than waiting (the last one waits).
                return await _call_groq(system_prompt, user_message, max_tokens, temperature, json_mode,
                                        model=model, retry_on_limit=last)
            except Exception as groq_error:
                if not last:
                    print(f"[AI] Groq {model} failed ({str(groq_error)[:120]}); trying {models[i + 1]}.")
                    continue
                print(f"Groq failed: {groq_error}. Falling back to Ollama...")

    try:
        return await _call_ollama(system_prompt, user_message, json_mode)
    except Exception as e:
        print(f"Ollama failed: {e}")
        if not GROQ_API_KEY:
            raise AIKeyNotSet(
                "AI key not set. Add GROQ_API_KEY to backend/.env (or run Ollama) to enable AI replies."
            ) from e
        raise e


_SEE_OFFICIAL = {
    "en": "See the official website for current details.",
    "hi": "ताज़ा जानकारी के लिए आधिकारिक वेबसाइट देखें।",
    "pa": "ਤਾਜ਼ਾ ਜਾਣਕਾਰੀ ਲਈ ਸਰਕਾਰੀ ਵੈੱਬਸਾਈਟ ਵੇਖੋ।",
    "gu": "તાજી માહિતી માટે સત્તાવાર વેબસાઇટ જુઓ.",
}

_SPELLING_RULE = (
    "SPELLING: write brand names, acronyms and technical terms in English letters exactly as "
    "spelled here: RuPay, DBT, LPG, Aadhaar, OTP, and scheme codes such as PM-KISAN. Do not "
    "transliterate them. "
    "Apart from those, use only the script of the reply language; never mix in letters from "
    "another Indian script. Translate every other English word into the simple everyday word of the "
    "reply language instead of writing it in that script (e.g. 'concessional interest' is "
    "'ઓછું વ્યાજ' / 'ਘੱਟ ਵਿਆਜ' / 'कम ब्याज', 'instalments' is 'હપ્તા' / 'ਕਿਸ਼ਤਾਂ' / 'किस्तें'; "
    "never 'કન્વેન્શનલ' or 'इंस्टॉलमेंट'). Write link labels in the reply language too."
)


def _chat_system_prompt(profile: dict, language: str) -> str:
    lang_instructions = {
        "en": "Respond in English.",
        "hi": "हिंदी में उत्तर दें।",
        "pa": "ਪੰਜਾਬੀ ਵਿੱਚ ਜਵਾਬ ਦਿਓ।",
        "gu": "ગુજરાતીમાં જવાબ આપો.",
    }
    return (
        "You are Saathi, a helpful Indian government schemes assistant.\n"
        f"{lang_instructions.get(language, 'Respond in English.')}\n"
        f"User profile: Name={profile.get('name') or 'Unknown'}, "
        f"Age={profile.get('age') or 'Unknown'}, "
        f"State={profile.get('state') or 'Unknown'}, "
        f"Income={profile.get('income') or 'Unknown'}, "
        f"Occupation={profile.get('occupation') or 'Unknown'}, "
        f"Category={profile.get('category') or 'Unknown'}.\n"
        "Provide concise, accurate, helpful answers about Indian government welfare schemes. "
        "Use simple language.\n\n"
        f"{reference_block(include_hindi=language == 'hi')}\n\n"
        "ACCURACY RULES:\n"
        "- Prefer schemes from the reference above. Name each one exactly as written there "
        "(official name or its short code, e.g. PM-KISAN); you may add a translation, but never "
        "rename, abbreviate differently, or invent a scheme.\n"
        "- Quote amounts, ages and limits ONLY from the reference. If a detail is not in it, "
        "do not guess numbers; say the user should check the official site.\n"
        "- Do not state dates, months, deadlines, instalment numbers or payment schedules, and do "
        "not attach a feature or card to a scheme unless the reference says so for that scheme.\n"
        "- For every scheme you mention, include its official site as a markdown link.\n"
        f"- For state-specific schemes or anything outside the reference, say so and point to {MYSCHEME_URL} "
        "or the state government portal.\n\n"
        "FORMAT RULES (replies show in a small chat bubble and are read aloud):\n"
        "- No tables and no headings. Use short paragraphs and simple bullet lists.\n"
        "- Put each scheme on its own line as a bullet: '- **Scheme name**: one short line. [official site](url)' "
        "(link label in the reply language). "
        "Never run several schemes together in one paragraph.\n"
        "- Mention at most 4 schemes, about 150 words in total.\n"
        "- Bold only scheme names.\n"
        f"{_SPELLING_RULE}"
    )


AVATAR_MOODS = ("neutral", "happy", "sad")

_SAY_RULES = {
    "en": "Call schemes by their short spoken name, not a letter code (P M Kisan, crop insurance "
          "scheme, Kisan Credit Card; not PMFBY or KCC). Amounts like 6,000 rupees.",
    "hi": "Write everything in Devanagari as it is spoken. Call schemes by their short spoken name, "
          "not a letter code (पीएम किसान, फसल बीमा योजना, किसान क्रेडिट कार्ड; not PMFBY, "
          "पीएमएफबीवाई or KCC), and ₹6,000 as 6,000 रुपये.",
    "pa": "Write everything in Gurmukhi as it is spoken. Call schemes by their short spoken name, "
          "not a letter code (ਪੀਐਮ ਕਿਸਾਨ, ਫ਼ਸਲ ਬੀਮਾ ਯੋਜਨਾ, ਕਿਸਾਨ ਕ੍ਰੈਡਿਟ ਕਾਰਡ; not PMFBY, "
          "ਪੀਐਮਐਫਬੀਵਾਈ or KCC), and ₹6,000 as 6,000 ਰੁਪਏ.",
    "gu": "Write everything in Gujarati script as it is spoken. Call schemes by their short spoken "
          "name, not a letter code (પીએમ કિસાન, પાક વીમા યોજના, કિસાન ક્રેડિટ કાર્ડ; not PMFBY, "
          "પીએમએફબીવાય or KCC), and ₹6,000 as 6,000 રૂપિયા.",
}


def _segments_rule(language: str) -> str:
    return (
        "\n\nOUTPUT: return ONLY a JSON object, no other text, shaped like "
        '{"segments": [{"text": "...", "say": "...", "mood": "neutral"}]}. '
        "Split the reply into 1 to 3 segments in reading order; each text is part of the reply and "
        "follows all the rules above (markdown allowed). Make the first segment one short sentence "
        "(a greeting or the gist): it is spoken while the rest is prepared.\n"
        "say: what the avatar says aloud for that segment, like a friendly person talking, not "
        "reading the screen. At most 2 short sentences per segment. Summarise lists (name the "
        "schemes, skip the details shown on screen, e.g. 'details and links are on your screen'). "
        "No links, no markdown, no symbols, no bullet points. Use only facts and numbers that are "
        f"in that segment's text. {_SAY_RULES.get(language, _SAY_RULES['en'])} Phrases about the "
        "screen ('details are on your screen') belong only in say, never in text.\n"
        "mood: one of neutral, happy, sad. Use happy for greetings and good news (for example the "
        "user is likely eligible), sad for sympathy (hardship, or not eligible), otherwise neutral."
    )


def _parse_segments(raw: str) -> list[dict[str, str]] | None:
    """Lenient parse of {"segments": [...]}; None if no usable segment is found."""
    text = re.sub(r"^```(?:json)?\s*|\s*```$", "", raw.strip())
    candidates = [text]
    start, end = text.find("{"), text.rfind("}")
    if 0 <= start < end:
        candidates.append(text[start:end + 1])
    for candidate in candidates:
        try:
            data = json.loads(candidate)
        except (json.JSONDecodeError, ValueError):
            continue
        items = data.get("segments") if isinstance(data, dict) else data
        if not isinstance(items, list):
            continue
        segments = []
        for item in items:
            say = None
            if isinstance(item, str):
                seg_text, mood = item, "neutral"
            elif isinstance(item, dict):
                seg_text, mood, say = item.get("text"), item.get("mood"), item.get("say")
            else:
                continue
            if isinstance(seg_text, str) and seg_text.strip():
                segment = {"text": seg_text.strip(), "mood": mood if mood in AVATAR_MOODS else "neutral"}
                if isinstance(say, str) and say.strip():
                    segment["say"] = say.strip()
                segments.append(segment)
        if segments:
            if len(segments) > 3:  # keep at most 3: fold the rest into the third
                rest = segments[2:]
                folded = {"text": "\n\n".join(s["text"] for s in rest), "mood": rest[0]["mood"]}
                says = [s["say"] for s in rest if s.get("say")]
                if says:
                    folded["say"] = " ".join(says)
                segments = segments[:2] + [folded]
            return segments
    return None


async def _ask_segments(base_prompt: str, message: str, language: str, temperature: float = 0.3) -> list[dict[str, str]]:
    raw = await _call_ai(base_prompt + _segments_rule(language), message, temperature=temperature, json_mode=True)
    segments = _parse_segments(raw)
    if segments:
        return segments
    print("[AI] Reply was not valid segment JSON.")
    if raw.lstrip().startswith(("{", "[", "```")):
        # Broken JSON must never reach the user: ask once more for a plain reply.
        raw = await _call_ai(base_prompt, message, temperature=temperature)
    return [{"text": raw.strip(), "mood": "neutral"}]


async def get_chat_segments(message: str, profile: dict, language: str) -> list[dict[str, str]]:
    """The reply as 1-3 segments {text, mood}, each checked by the reply guard."""
    base_prompt = _chat_system_prompt(profile, language)
    segments = await _ask_segments(base_prompt, message, language)
    if has_wrong_script("\n\n".join(s["text"] for s in segments), language):
        print("[AI] Reply mixed in letters from another script; regenerating once.")
        segments = await _ask_segments(base_prompt, message, language, temperature=0.1)
        segments = [{**s, "text": strip_wrong_script(s["text"], language)} for s in segments]

    checker = FigureChecker([message, *profile.values()], context="\n\n".join(s["text"] for s in segments))
    guarded = []
    for segment in segments:
        cleaned, dropped = checker.clean(segment["text"])
        if dropped:
            print(f"[AI] Removed sentences with unverified figures: {dropped}")
        if not cleaned:
            continue
        out = {**segment, "text": cleaned}
        say = segment.get("say")
        if say:
            # The spoken version goes through the same guard; if the guard changed the text
            # or the speech, or the speech is in the wrong script, read the checked text instead.
            say_clean, say_dropped = checker.clean(say)
            if dropped or say_dropped or not say_clean or has_wrong_script(say_clean, language):
                out.pop("say")
            else:
                out["say"] = say_clean
        guarded.append(out)
    # Same as before segments: if the guard removed everything, keep the reply as it was.
    result = guarded or [{k: v for k, v in s.items() if k != "say"} for s in segments if s["text"]]
    # Always send a clean spoken version: no markdown/links, codes and symbols said in words.
    for segment in result:
        segment["say"] = spoken_text(segment.get("say") or segment["text"], language) or spoken_text(segment["text"], language)
    return result


async def get_chat_response(message: str, profile: dict, language: str) -> str:
    """Plain-text reply (all segments joined)."""
    segments = await get_chat_segments(message, profile, language)
    return "\n\n".join(s["text"] for s in segments)


async def get_matched_schemes(profile: dict, language: str) -> list[dict]:
    language_instructions = {
        "en": "Return all scheme fields in English.",
        "hi": "Return all scheme fields in Hindi written in Devanagari script only.",
        "pa": "Return all scheme fields in Punjabi.",
        "gu": "Return all scheme fields in Gujarati.",
    }
    system_prompt = (
        "You are a government scheme matcher for India.\n"
        "Given a user profile, return ONLY a valid JSON array with no markdown or extra text.\n"
        "Each object must have exactly these fields:\n"
        "id (string), title (string), description (string), eligibility (string), "
        "benefits (string), category (string), required_documents (array of strings).\n"
        "Return 3 to 5 schemes most relevant to the profile.\n"
        "Choose schemes from the verified reference below. "
        "Take benefit amounts and limits only from the reference; never invent figures or schemes.\n"
        + (
            "title: use the official Hindi name from the reference followed by the code, "
            "e.g. 'प्रधानमंत्री किसान सम्मान निधि (PM-KISAN)'.\n"
            if language == "hi" else
            "title: use the official English name from the reference exactly, followed by the code, "
            "e.g. 'Pradhan Mantri Kisan Samman Nidhi (PM-KISAN)'. Never translate or transliterate "
            "the title; translate only the other fields.\n"
        )
        + f"{reference_block(include_hindi=language == 'hi')}\n"
        f"{language_instructions.get(language, 'Return all scheme fields in English.')}\n"
        f"{_SPELLING_RULE}"
    )
    user_message = (
        f"Profile: Name={profile.get('name')}, Age={profile.get('age')}, "
        f"State={profile.get('state')}, Income={profile.get('income')}, "
        f"Occupation={profile.get('occupation')}, Category={profile.get('category')}, "
        f"Gender={profile.get('gender')}, "
        f"Documents={', '.join(profile.get('documents', [])) or 'None'}.\n"
        f"Language preference: {language}.\n"
        "Return matched schemes as a JSON array."
    )
    raw = await _call_ai(system_prompt, user_message, max_tokens=2500)
    if has_wrong_script(raw, language):
        print("[AI] Scheme list mixed in letters from another script; regenerating once.")
        raw = strip_wrong_script(
            await _call_ai(system_prompt, user_message, max_tokens=2500, temperature=0.1), language
        )
    cleaned = raw.replace("```json", "").replace("```", "").strip()
    parsed = json.loads(cleaned)
    if isinstance(parsed, list) and parsed:
        for scheme in parsed:
            checker = FigureChecker(
                [str(v) for v in profile.values()],
                context=f"{scheme.get('title', '')} {scheme.get('id', '')}",
            )
            for field in ("description", "eligibility", "benefits"):
                if isinstance(scheme.get(field), str):
                    text, dropped = checker.clean(scheme[field])
                    if dropped:
                        print(f"[AI] Removed unverified figures from {scheme.get('title')}/{field}: {dropped}")
                    scheme[field] = text or _SEE_OFFICIAL.get(language, _SEE_OFFICIAL["en"])
            title = scheme.get("title")
            if isinstance(title, str):
                # "e-Shram (e-Shram)" -> "e-Shram"
                scheme["title"] = re.sub(r"^(.+?)\s*\(\s*\1\s*\)$", r"\1", title.strip())
        return parsed
    raise ValueError("Empty or invalid scheme list returned")


async def verify_document(doc_name: str, scheme_title: str, language: str) -> dict[str, Any]:
    default_reason_instruction = "The 'reason' in the JSON response must be in English."
    lang_instructions = {
        "en": "The 'reason' in the JSON response must be in English.",
        "hi": "JSON प्रतिक्रिया में 'reason' फ़ील्ड हिंदी में होना चाहिए।",
        "pa": "JSON ਜਵਾਬ ਵਿੱਚ 'reason' ਫੀਲਡ ਪੰਜਾਬੀ ਵਿੱਚ ਹੋਣੀ ਚਾਹੀਦੀ ਹੈ।",
        "gu": "JSON પ્રતિસાદમાં 'reason' ફીલ્ડ ગુજરાતી ભાષામાં હોવી જોઈએ.",
    }
    system_prompt = (
        "You are a document verification assistant for Indian government schemes.\n"
        "Given a document name and a scheme name, determine if the document is valid or accepted for that scheme.\n"
        "Be highly forgiving and inclusive. For example, 12th marksheet, 10th certificate, and fee receipt are valid for post-matric and educational scholarships.\n"
        "Standard identity documents, income certificates, and caste certificates are valid for most welfare schemes.\n"
        'Return ONLY valid JSON with exactly two fields: "valid" (boolean) and "reason" (string, 1 to 2 sentences).\n'
        "No markdown and no extra text.\n"
        f"{lang_instructions.get(language, default_reason_instruction)}"
    )
    user_message = (
        f'Document: "{doc_name}"\n'
        f'Scheme: "{scheme_title}"\n'
        "Is this document accepted for this scheme? Return JSON."
    )
    raw = await _call_ai(system_prompt, user_message)
    cleaned = raw.replace("```json", "").replace("```", "").strip()
    result = json.loads(cleaned)
    if isinstance(result.get("valid"), bool) and isinstance(result.get("reason"), str):
        return result
    raise ValueError("Unexpected response shape from the AI service")
