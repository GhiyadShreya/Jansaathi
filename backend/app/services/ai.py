"""
AI service layer: Groq (two models, one as backup for the other), then Ollama if Groq is unavailable.
Set GROQ_API_KEY (and optionally GROQ_MODEL / GROQ_FALLBACK_MODEL) in backend/.env for Groq.
Set OLLAMA_BASE_URL and OLLAMA_MODEL in backend/.env to use Ollama.
"""
import asyncio
import contextvars
import json
import os
import re
import shutil
import subprocess
from typing import Any

import httpx

from app.services import scheme_store
from app.services.query_terms import english_terms
from app.services.eligibility import prompt_note
from app.services.reply_guard import FigureChecker, has_wrong_script, strip_wrong_script
from app.services.scheme_reference import MYSCHEME_URL, names_scheme, reference_block, relevant_schemes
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
OLLAMA_KEEP_ALIVE = os.getenv("OLLAMA_KEEP_ALIVE", "30m")
OLLAMA_TIMEOUT = float(os.getenv("OLLAMA_TIMEOUT", "45"))  # quick local tasks (document details)
# Ollama's default window is small enough to silently cut off the scheme facts in the prompt.
OLLAMA_NUM_CTX = int(os.getenv("OLLAMA_NUM_CTX", "4096"))
# On a CPU-only machine a small model reads the long chat prompt slowly: more time, a shorter answer.
OLLAMA_CHAT_TIMEOUT = float(os.getenv("OLLAMA_CHAT_TIMEOUT", "120"))
OLLAMA_MAX_TOKENS = int(os.getenv("OLLAMA_MAX_TOKENS", "512"))


# Which model answered the last _call_ai in this request ("groq" or "ollama").
_provider: contextvars.ContextVar[str] = contextvars.ContextVar("ai_provider", default="")


def _messages(system_prompt: str, user_message: str, history: list[dict] | None) -> list[dict]:
    """system, then the earlier turns of the conversation (so "how do I apply for it?" knows what
    "it" is), then the new message."""
    turns = [{"role": t["role"], "content": t["content"]} for t in (history or [])]
    return [{"role": "system", "content": system_prompt}, *turns, {"role": "user", "content": user_message}]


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
    history: list[dict] | None = None,
) -> str:
    payload = {
        "model": model,
        "messages": _messages(system_prompt, user_message, history),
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


async def _call_ollama(system_prompt, user_message, json_mode=False, max_tokens=400, history=None,
                       timeout=OLLAMA_TIMEOUT) -> str:
    payload: dict[str, Any] = {
        "model": OLLAMA_MODEL, "stream": False, "keep_alive": OLLAMA_KEEP_ALIVE,
        "options": {"temperature": 0, "num_predict": max_tokens, "num_ctx": OLLAMA_NUM_CTX},
        # The small local model gets only the last exchange: enough for "it", cheap on a CPU.
        "messages": _messages(system_prompt, user_message, (history or [])[-2:]),
    }
    if json_mode:
        payload["format"] = "json"
    async with httpx.AsyncClient(timeout=timeout) as client:
        resp = await client.post(f"{OLLAMA_BASE_URL}/api/chat", json=payload)
        resp.raise_for_status()
        return resp.json()["message"]["content"].strip()


async def _start_local_ollama() -> None:
    """If Ollama is installed here but not running, start it, so the fallback is there without a
    manual `ollama serve`. Only for a local OLLAMA_BASE_URL; a hosted one is left alone."""
    if not re.match(r"https?://(localhost|127\.0\.0\.1)(:|/|$)", OLLAMA_BASE_URL) or not shutil.which("ollama"):
        return
    try:
        async with httpx.AsyncClient(timeout=2) as c:
            await c.get(f"{OLLAMA_BASE_URL}/api/tags")
        return  # already running
    except httpx.HTTPError:
        pass
    print("[AI] Starting the local Ollama server...")
    subprocess.Popen(["ollama", "serve"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                     stdin=subprocess.DEVNULL, start_new_session=True)
    for _ in range(20):
        await asyncio.sleep(1)
        try:
            async with httpx.AsyncClient(timeout=2) as c:
                await c.get(f"{OLLAMA_BASE_URL}/api/tags")
            return
        except httpx.HTTPError:
            continue


async def warm_ollama() -> bool:
    await _start_local_ollama()
    try:
        async with httpx.AsyncClient(timeout=OLLAMA_TIMEOUT) as c:
            ok = (await c.post(f"{OLLAMA_BASE_URL}/api/generate",
                               json={"model": OLLAMA_MODEL, "keep_alive": OLLAMA_KEEP_ALIVE})).status_code == 200
    except Exception:
        ok = False
    print(f"[AI] Local model {OLLAMA_MODEL} {'ready' if ok else 'not available (documents use rules only)'}.")
    return ok


class LocalModelUnavailable(RuntimeError):
    pass


async def call_local(system_prompt, user_message, json_mode=False, max_tokens=400) -> str:
    """Documents go ONLY to the local model. No cloud fallback on purpose."""
    try:
        return await _call_ollama(system_prompt, user_message, json_mode, max_tokens)
    except Exception as e:
        raise LocalModelUnavailable(str(e)[:200]) from e


async def _call_ai(
    system_prompt: str,
    user_message: str,
    max_tokens: int = 1024,
    temperature: float = 0.3,
    json_mode: bool = False,
    local: tuple[str, str, int, bool] | None = None,
    local_ok: bool = True,
    history: list[dict] | None = None,
) -> str:
    """local: (system_prompt, user_message, max_tokens, json_mode) to use instead when it falls
    back to Ollama, so a small local model gets a short task it can do well and in time."""
    if GROQ_API_KEY:
        models = [GROQ_MODEL] + ([GROQ_FALLBACK_MODEL] if GROQ_FALLBACK_MODEL and GROQ_FALLBACK_MODEL != GROQ_MODEL else [])
        for i, model in enumerate(models):
            last = i == len(models) - 1
            try:
                # Rate-limited: go straight to the next model rather than waiting (the last one waits).
                reply = await _call_groq(system_prompt, user_message, max_tokens, temperature, json_mode,
                                         model=model, retry_on_limit=last, history=history)
                _provider.set("groq")
                return reply
            except Exception as groq_error:
                if not last:
                    print(f"[AI] Groq {model} failed ({str(groq_error)[:120]}); trying {models[i + 1]}.")
                    continue
                print(f"Groq failed: {groq_error}. Falling back to Ollama...")

    if not local_ok:
        raise RuntimeError("Groq is unavailable and this task is too slow for the local model.")
    try:
        if local:
            reply = await _call_ollama(local[0], local[1], local[3], min(local[2], OLLAMA_MAX_TOKENS), history,
                                       timeout=OLLAMA_CHAT_TIMEOUT)
        else:
            reply = await _call_ollama(system_prompt, user_message, json_mode, min(max_tokens, OLLAMA_MAX_TOKENS),
                                       history, timeout=OLLAMA_CHAT_TIMEOUT)
        _provider.set("ollama")
        return reply
    except Exception as e:
        print(f"Ollama failed: {type(e).__name__}: {e}")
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


_PROFILE_FIELDS = (("Name", "name"), ("Age", "age"), ("Gender", "gender"), ("State", "state"),
    ("Area", "residence"), ("Own income", "income"), ("Family income", "family_income"),
    ("Occupation", "occupation"), ("Category", "category"), ("Marital status", "marital_status"),
    ("Student", "student"), ("Person with disability", "disability"), ("Minority", "minority"),
    ("Government employee", "govt_employee"))


def profile_line(p: dict) -> str:
    return ", ".join(f"{l}={p.get(k)}" for l, k in _PROFILE_FIELDS if p.get(k)) or "not given"


def _chat_system_prompt(profile: dict, language: str, retrieved: str = "", guidance: str = "") -> str:
    lang_instructions = {
        "en": "Respond in English.",
        "hi": "हिंदी में उत्तर दें।",
        "pa": "ਪੰਜਾਬੀ ਵਿੱਚ ਜਵਾਬ ਦਿਓ।",
        "gu": "ગુજરાતીમાં જવાબ આપો.",
    }
    return (
        "You are Saathi, a helpful Indian government schemes assistant.\n"
        f"{lang_instructions.get(language, 'Respond in English.')}\n"
        f"User profile: {profile_line(profile)}.\n"
        f"{prompt_note(profile)}"
        "Provide concise, accurate, helpful answers about Indian government welfare schemes. "
        "Use simple language.\n\n"
        f"{reference_block(include_hindi=language == 'hi')}\n\n"
        + (f"SEARCH RESULTS for this question, from the scheme index ([S1], [S2]...):\n{retrieved}\n\n" if retrieved else "")
        + (f"{guidance}\n\n" if guidance else "")
        + "WHEN YOU CAN'T ANSWER:\n"
        "- Not about government schemes or welfare: say kindly that you help with government schemes, "
        "and ask what they need.\n"
        "- About their own case (payment or instalment status, application status, why they were "
        "rejected): you cannot see anyone's records. Say so, and point them to the scheme's official "
        "site (its status page) or the nearest CSC / block office.\n"
        "- Never guess or fill gaps from memory; it is fine to say you don't know.\n\n"
        + "ACCURACY RULES:\n"
        "- Use only schemes from the reference or the search results above"
        + (" (search results marked UNVERIFIED come from a copy of myScheme and may be out of date: when you "
           "use one, say the details should be checked on its page, and link that page)" if retrieved else "")
        + ". Name each one exactly as written there "
        "(official name or its short code, e.g. PM-KISAN); you may add a translation, but never "
        "rename, abbreviate differently, or invent a scheme.\n"
        "- Quote amounts, ages and limits ONLY from the reference or search results. If a detail is not in it, "
        "do not guess numbers; say the user should check the official site.\n"
        "- Do not state dates, months, deadlines, instalment numbers or payment schedules, and do "
        "not attach a feature or card to a scheme unless the reference says so for that scheme.\n"
        "- For every scheme you mention, include its official site as a markdown link.\n"
        f"- For anything outside the reference and search results, say so and point to {MYSCHEME_URL} "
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
        "say: what the avatar says aloud for that segment, like a friendly person explaining it "
        "face to face. Explain everything in that segment's text: for each scheme say what it is, "
        "who it is for and what the person gets, giving each scheme its own one or two simple "
        "sentences. Leave out only "
        "links, markdown, symbols and bullet points. Never say that details are on the screen. "
        "Use only facts and numbers that are in that segment's text. "
        f"{_SAY_RULES.get(language, _SAY_RULES['en'])}\n"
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


def _local_chat_prompt(message: str, profile: dict, language: str,
                       hits: list[dict] | None = None) -> tuple[str, str | None]:
    """For the local fallback model: only the schemes the question is about, and plain text out.
    Also returns those facts when the question matched schemes, to check the reply's figures against."""
    facts, matched = relevant_schemes(message)
    if not matched and hits:
        # Not one of the verified schemes: ground it on the top search results instead.
        facts = "SCHEME FACTS (unverified copies of myScheme pages; say to confirm on the page):\n" + \
            scheme_store.context_block(hits[:2], max_chars=350)
        matched = True
    unknown = "" if matched else (
        "- If the question asks about a scheme that is not in SCHEME FACTS (for example a state "
        f"scheme), do not describe it: say you do not have checked details for it and that "
        f"{MYSCHEME_URL} or the state government portal has them.\n")
    return (
        "You are Saathi, an assistant for Indian government welfare schemes.\n"
        f"{_LOCAL_LANG.get(language, _LOCAL_LANG['en'])}\n"
        f"User profile: {profile_line(profile)}.\n\n"
        f"{facts}\n\n"
        "RULES:\n"
        "- Answer ONLY with facts written in SCHEME FACTS above. Copy amounts, ages and how money "
        "is paid exactly as written there. Never add other numbers, dates or details.\n"
        "- If the answer is not in SCHEME FACTS, say you are not sure and that the user should "
        f"check {MYSCHEME_URL}.\n"
        "- Use the scheme names and codes exactly as written. End with the official site link.\n"
        f"{unknown}"
        "- Reply in 2 to 4 short, simple sentences. No tables, no headings."
    ), (facts if matched else None)


_LOCAL_LANG = {
    "en": "Reply in simple English.",
    "hi": "Reply in simple Hindi, in Devanagari script.",
    "pa": "Reply in simple Punjabi, in Gurmukhi script.",
    "gu": "Reply in simple Gujarati, in Gujarati script.",
}


async def _ask_segments(base_prompt: str, message: str, language: str, temperature: float = 0.3,
                        local_prompt: str | None = None, history: list[dict] | None = None) -> list[dict[str, str]]:
    # The spoken version roughly doubles the output, and Indic scripts cost more tokens.
    # Locally, plain text only: a small model on a CPU can't write the segment JSON well or in time.
    raw = await _call_ai(base_prompt + _segments_rule(language), message, max_tokens=2048,
                         temperature=temperature, json_mode=True, history=history,
                         local=(local_prompt, message, 350, False) if local_prompt else None)
    segments = _parse_segments(raw)
    if segments:
        return segments
    if _provider.get() != "ollama":  # the local model is asked for plain text
        print("[AI] Reply was not valid segment JSON.")
    if raw.lstrip().startswith(("{", "[", "```")):
        # Broken JSON must never reach the user: ask once more for a plain reply.
        raw = await _call_ai(base_prompt, message, temperature=temperature, history=history)
    return [{"text": raw.strip(), "mood": "neutral"}]


HISTORY_TURNS = 6          # earlier messages sent with each question (3 exchanges)
_HISTORY_CHARS = 700       # per message: enough to know what was discussed, cheap on tokens


def clean_history(raw: list[dict] | None) -> list[dict]:
    """The conversation so far, as the client sent it, made safe and short for the prompt:
    roles user/assistant only, links reduced to their labels, long replies cut."""
    out = []
    for t in (raw or [])[-HISTORY_TURNS:]:
        if not isinstance(t, dict):
            continue
        role = {"user": "user", "ai": "assistant", "assistant": "assistant"}.get(str(t.get("role")))
        text = str(t.get("text") or t.get("content") or "")
        text = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", text)   # [label](url) -> label
        text = re.sub(r"\s+", " ", text).strip()[:_HISTORY_CHARS]
        if role and text:
            out.append({"role": role, "content": text})
    return out


# "it", "this scheme", "इसके लिए"...: the question is about something said before.
_REFERS_BACK = re.compile(
    r"\b(it|its|this|that|these|those|them|they|same|above|the scheme|this scheme|that one)\b"
    r"|इस|उस|यह|वह|इन्हें|उन्हें|ਇਹ|ਉਹ|ਇਸ|ਉਸ|ਇਨ੍ਹਾਂ|આ\b|તે\b|તેના|આના|એમાં", re.I)
_APPLY_INTENT = re.compile(
    r"appl|register|document|paper|form|where|how (do|can|to)|steps?|process|"
    r"आवेदन|अप्लाई|दस्तावेज़|दस्तावेज|कागज|कैसे|कहाँ|ਅਰਜ਼ੀ|ਦਸਤਾਵੇਜ਼|ਕਿਵੇਂ|ਕਿੱਥੇ|અરજી|દસ્તાવેજ|કેવી રીતે|ક્યાં", re.I)


def _follow_up_context(message: str, history: list[dict]) -> str:
    """For a follow-up, what it refers to: the schemes named (in bold) in the last reply, or else the
    previous question. Empty for a question that stands on its own."""
    if not history or not (_REFERS_BACK.search(message) or len(message.split()) <= 5):
        return ""
    last_ai = next((t["content"] for t in reversed(history) if t["role"] == "assistant"), "")
    names = re.findall(r"\*\*([^*]{3,90})\*\*", last_ai)
    if names:
        return " ".join(dict.fromkeys(names))
    return next((t["content"] for t in reversed(history) if t["role"] == "user"), "")


_queries: dict[str, str] = {}
_UNVERIFIED_NOTE = {
    "en": "Please check the details of these schemes on the official website before you apply: our copy may be out of date.",
    "hi": "आवेदन से पहले इन योजनाओं की जानकारी आधिकारिक वेबसाइट पर ज़रूर जाँच लें: हमारी जानकारी पुरानी हो सकती है।",
    "pa": "ਅਰਜ਼ੀ ਦੇਣ ਤੋਂ ਪਹਿਲਾਂ ਇਨ੍ਹਾਂ ਯੋਜਨਾਵਾਂ ਦੀ ਜਾਣਕਾਰੀ ਸਰਕਾਰੀ ਵੈੱਬਸਾਈਟ ’ਤੇ ਜ਼ਰੂਰ ਜਾਂਚੋ: ਸਾਡੀ ਜਾਣਕਾਰੀ ਪੁਰਾਣੀ ਹੋ ਸਕਦੀ ਹੈ।",
    "gu": "અરજી કરતા પહેલાં આ યોજનાઓની વિગતો સત્તાવાર વેબસાઇટ પર જરૂર તપાસો: અમારી માહિતી જૂની હોઈ શકે છે.",
}


async def _search_query(message: str) -> str:
    """The index is in English: a question in another script is first turned into English search
    words: from a glossary of everyday welfare words when it finds enough (free, no quota), else by
    the LLM (cached). If neither works, whatever the glossary found is used."""
    if not re.search(r"[\u0900-\u0D7F]", message):
        return message
    if message in _queries:
        return _queries[message]
    glossary = english_terms(message)
    if len(glossary.split()) >= 3:
        _queries[message] = glossary
        return glossary
    try:
        raw = await _call_ai(
            "Turn the user's question about Indian government schemes into a short English search query: "
            "scheme names, who it is for, what they want (e.g. 'pension old age widow Bihar'). "
            "Reply with the query only.", message, max_tokens=40, temperature=0, local_ok=False)
        query = re.sub(r"[^\w\s-]", " ", raw).strip()[:200] or glossary or message
    except Exception:
        query = glossary or message
    _queries[message] = query
    return query


async def retrieve(message: str, profile: dict, history: list[dict] | None = None, limit: int = 3) -> list[dict]:
    """RAG retrieval: the index's best schemes for the question, central or in the user's state.
    A follow-up ("how do I apply for it?") is searched together with what it refers to."""
    if not scheme_store.available():
        return []
    context = _follow_up_context(message, history or [])
    query = await _search_query(f"{context} {message}".strip() if context else message)
    if context:
        # The names of the schemes being discussed count most: search them on their own first.
        first = scheme_store.search(await _search_query(context), profile.get("state") or None, 2)
        rest = scheme_store.search(query, profile.get("state") or None, limit + 2)
        hits = list({h["id"]: h for h in first + rest}.values())
    else:
        hits = scheme_store.search(query, profile.get("state") or None, limit + 2)
    # Verified schemes' facts are in every prompt; from the index they add how to apply.
    return hits[:limit]


MIN_COVERAGE = 0.5   # a search hit must contain at least half of the question's words


def _profile_suggestions(profile: dict, n: int = 4) -> list[dict]:
    """The person's best rule-matched schemes: what to offer when the question is too general."""
    from app.services import matcher  # local import: matcher imports scheme_store, not ai
    if not any(str(v).strip() for k, v in profile.items() if k not in ("name", "phone", "documents")):
        return []
    return matcher.match(profile, limit=n)[0]


def _suggestion_block(cards: list[dict]) -> str:
    lines = [f"- {c['title']}: {'; '.join(c['reasons'][:2]) or 'open to most people'}"
             + (f" (to confirm: {'; '.join(c['to_confirm'][:2])})" if c["to_confirm"] else "") + f" {c['url']}"
             for c in cards]
    return "SCHEMES THAT FIT THIS PERSON (chosen by eligibility rules from their profile):\n" + "\n".join(lines)


def _guidance(kind: str, suggestions: list[dict]) -> str:
    if kind == "vague":
        if suggestions:
            return (_suggestion_block(suggestions) + "\nTHE QUESTION IS GENERAL: suggest these schemes (one short line "
                    "each, with its link), then ask ONE short question about what they need most (for example "
                    "farming, health, education, a house, a pension, a loan or a job).")
        return ("THE QUESTION IS GENERAL and their profile is empty: ask ONE short question about what they need "
                "(farming, health, education, a house, a pension, a loan or a job), and say that filling in "
                "their profile lets you find the schemes that fit them.")
    if kind == "no_match":
        return ("NOTHING RELEVANT WAS FOUND for this question in the reference or the scheme index. Do not "
                "describe any scheme from memory, and never say that no such scheme exists (our data is "
                "incomplete). Say you don't have checked information on it, suggest "
                f"{MYSCHEME_URL}, the state government portal or the nearest CSC / block office, and offer help "
                "with something else.")
    return ""


_FALLBACK = {
    "busy": {"en": "I can't reach the AI right now, so here is what I found for your question:",
             "hi": "अभी AI से जुड़ नहीं पा रही, इसलिए आपके सवाल के लिए जो मिला वह यह है:",
             "pa": "ਹੁਣੇ AI ਨਾਲ ਜੁੜ ਨਹੀਂ ਪਾ ਰਹੀ, ਇਸ ਲਈ ਤੁਹਾਡੇ ਸਵਾਲ ਲਈ ਜੋ ਮਿਲਿਆ ਉਹ ਇਹ ਹੈ:",
             "gu": "અત્યારે AI સાથે જોડાઈ શકતી નથી, તેથી તમારા પ્રશ્ન માટે જે મળ્યું તે આ છે:"},
    "fits": {"en": "I can't reach the AI right now. Based on your profile, these schemes may fit you:",
             "hi": "अभी AI से जुड़ नहीं पा रही। आपकी प्रोफ़ाइल के अनुसार ये योजनाएँ आपके लिए हो सकती हैं:",
             "pa": "ਹੁਣੇ AI ਨਾਲ ਜੁੜ ਨਹੀਂ ਪਾ ਰਹੀ। ਤੁਹਾਡੀ ਪ੍ਰੋਫ਼ਾਈਲ ਅਨੁਸਾਰ ਇਹ ਯੋਜਨਾਵਾਂ ਤੁਹਾਡੇ ਲਈ ਹੋ ਸਕਦੀਆਂ ਹਨ:",
             "gu": "અત્યારે AI સાથે જોડાઈ શકતી નથી. તમારી પ્રોફાઇલ મુજબ આ યોજનાઓ તમારા માટે હોઈ શકે:"},
    "none": {"en": f"I can't answer that right now. Please try again in a minute, or look it up on {MYSCHEME_URL} or at your nearest CSC or block office.",
             "hi": f"अभी इसका जवाब नहीं दे पा रही। एक मिनट बाद फिर कोशिश करें, या {MYSCHEME_URL} पर या नज़दीकी CSC या ब्लॉक ऑफ़िस में पता करें।",
             "pa": f"ਹੁਣੇ ਇਸਦਾ ਜਵਾਬ ਨਹੀਂ ਦੇ ਪਾ ਰਹੀ। ਇੱਕ ਮਿੰਟ ਬਾਅਦ ਫਿਰ ਕੋਸ਼ਿਸ਼ ਕਰੋ, ਜਾਂ {MYSCHEME_URL} ’ਤੇ ਜਾਂ ਨੇੜਲੇ CSC ਜਾਂ ਬਲਾਕ ਦਫ਼ਤਰ ਵਿੱਚ ਪਤਾ ਕਰੋ।",
             "gu": f"અત્યારે આનો જવાબ આપી શકતી નથી. એક મિનિટ પછી ફરી પ્રયાસ કરો, અથવા {MYSCHEME_URL} પર કે નજીકના CSC અથવા બ્લોક ઑફિસમાં તપાસ કરો."},
    "ask": {"en": "Tell me what you need help with: farming, health, education, a house, a pension, a loan or a job?",
            "hi": "बताइए आपको किसमें मदद चाहिए: खेती, इलाज, पढ़ाई, घर, पेंशन, लोन या रोज़गार?",
            "pa": "ਦੱਸੋ ਤੁਹਾਨੂੰ ਕਿਸ ਵਿੱਚ ਮਦਦ ਚਾਹੀਦੀ ਹੈ: ਖੇਤੀ, ਇਲਾਜ, ਪੜ੍ਹਾਈ, ਘਰ, ਪੈਨਸ਼ਨ, ਲੋਨ ਜਾਂ ਰੁਜ਼ਗਾਰ?",
            "gu": "કહો તમને શેમાં મદદ જોઈએ છે: ખેતી, સારવાર, ભણતર, ઘર, પેન્શન, લોન કે રોજગાર?"},
}


def _t(key: str, language: str) -> str:
    return _FALLBACK[key].get(language, _FALLBACK[key]["en"])


def fallback_segments(language: str, hits: list[dict], suggestions: list[dict], kind: str) -> list[dict[str, str]]:
    """A reply without the AI (Groq and the local model both unavailable): what the search or the
    eligibility rules found, with links. Never an invented answer."""
    if hits and kind == "ok":
        items = [f"- **{h['name']}**: [{h['url'] or MYSCHEME_URL}]({h['url'] or MYSCHEME_URL})" for h in hits]
        segs = [{"text": _t("busy", language) + "\n" + "\n".join(items), "mood": "neutral"}]
        if any(not h["verified"] for h in hits):
            segs.append({"text": _UNVERIFIED_NOTE.get(language, _UNVERIFIED_NOTE["en"]), "mood": "neutral"})
    elif suggestions:
        items = [f"- **{c['title']}**: [{c['url']}]({c['url']})" for c in suggestions]
        segs = [{"text": _t("fits", language) + "\n" + "\n".join(items), "mood": "neutral"},
                {"text": _t("ask", language), "mood": "neutral"}]
    elif kind == "vague":
        segs = [{"text": _t("ask", language), "mood": "neutral"}]
    else:
        segs = [{"text": _t("none", language), "mood": "neutral"}]
    for seg in segs:
        seg["say"] = spoken_text(seg["text"], language)
    return segs


def question_kind(message: str, query: str, hits: list[dict], follow_up: bool) -> str:
    """ok | vague (nothing specific asked) | no_match (specific, but nothing relevant found).
    The user's own words decide "vague" (the search rewrite may add guesses); for a question in
    Indian script, which has no English words, the rewritten query does."""
    if follow_up or names_scheme(message) or names_scheme(query):
        return "ok"
    latin = not re.search(r"[\u0900-\u0DFF]", message)
    topic = scheme_store.topic_words(message if latin else f"{english_terms(message)} {query}")
    if not topic:
        return "vague"
    if not any(h.get("coverage", 1) >= MIN_COVERAGE for h in hits):
        return "no_match"
    return "ok"


async def get_chat_segments(message: str, profile: dict, language: str,
                            history: list[dict] | None = None) -> list[dict[str, str]]:
    """The reply as 1-3 segments {text, mood}, each checked by the reply guard.
    history: the earlier turns [{role: user|ai, text}], oldest first, so follow-ups make sense."""
    history = clean_history(history)
    follow_up = bool(_follow_up_context(message, history))
    hits = await retrieve(message, profile, history)
    query = await _search_query(message)
    kind = question_kind(message, query, hits, follow_up)
    if kind != "ok":
        hits = []  # stray hits only mislead
    suggestions = _profile_suggestions(profile) if kind == "vague" else []
    apply_intent = bool(_APPLY_INTENT.search(message))
    retrieved = scheme_store.context_block(hits, max_chars=450, how_to_apply=apply_intent)
    print(f"[RAG] kind={kind} history={len(history)} apply={apply_intent} hits={[h['name'][:40] for h in hits]}")
    base_prompt = _chat_system_prompt(profile, language, retrieved, _guidance(kind, suggestions))
    local_message = message
    if history and _follow_up_context(message, history):
        local_message = f"{_follow_up_context(message, history)}: {message}"
    local_prompt, local_facts = _local_chat_prompt(local_message, profile, language, hits)
    try:
        segments = await _ask_segments(base_prompt, message, language, local_prompt=local_prompt, history=history)
    except Exception as e:
        print(f"[AI] No model could answer ({type(e).__name__}); replying from search and rules.")
        return fallback_segments(language, hits, suggestions or _profile_suggestions(profile), kind)
    if has_wrong_script("\n\n".join(s["text"] for s in segments), language):
        print("[AI] Reply mixed in letters from another script; regenerating once.")
        segments = await _ask_segments(base_prompt, message, language, temperature=0.1,
                                       local_prompt=local_prompt, history=history)
        segments = [{**s, "text": strip_wrong_script(s["text"], language)} for s in segments]

    reply_text = "\n\n".join(s["text"] for s in segments)
    if _provider.get() == "ollama" and local_facts:
        # A small model mixes up amounts across schemes: allow only the figures it was given.
        reply_text = local_facts
    # Figures in the retrieved schemes are allowed too: they are what the answer was grounded on.
    # So are numbers the person said earlier ("I earn 2 lakh").
    said = [t["content"] for t in history if t["role"] == "user"]
    checker = FigureChecker([message, *said, *profile.values(), retrieved], context=reply_text)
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
    if not guarded and _provider.get() == "ollama" and local_facts:
        # The local model got every figure wrong: give the checked facts instead of its reply.
        guarded = [{"text": local_facts.split("\n", 1)[1], "mood": "neutral"}]
    # Same as before segments: if the guard removed everything, keep the reply as it was.
    result = guarded or [{k: v for k, v in s.items() if k != "say"} for s in segments if s["text"]]
    used = [h for h in hits if not h["verified"]
            and h["name"].lower()[:30] in "\n".join(s["text"] for s in result).lower()]
    if used:
        # Said every time, not left to the model: these come from a copy of myScheme, not checked by us.
        result.append({"text": _UNVERIFIED_NOTE.get(language, _UNVERIFIED_NOTE["en"]), "mood": "neutral"})
    # Always send a clean spoken version: no markdown/links, codes and symbols said in words.
    for segment in result:
        segment["say"] = spoken_text(segment.get("say") or segment["text"], language) or spoken_text(segment["text"], language)
    return result


_LANG_NAMES = {"hi": "Hindi (Devanagari script)", "pa": "Punjabi (Gurmukhi script)", "gu": "Gujarati (Gujarati script)"}
_translations: dict[tuple[str, str], str] = {}  # (language, English) -> translation, kept between requests


async def translate_texts(texts: list[str], language: str) -> list[str]:
    """Scheme card text in the user's language. The schemes were chosen by rules; this only translates.
    Cached; any text that can't be translated safely (an amount changed, wrong script) stays English."""
    if language not in _LANG_NAMES:
        return texts
    todo = list(dict.fromkeys(t for t in texts if t and (language, t) not in _translations))
    for i in range(0, len(todo), 20):
        batch = todo[i:i + 20]
        prompt = (
            f"Translate each string into simple, everyday {_LANG_NAMES[language]} for people with little "
            "schooling. Keep every number, amount, age and percentage exactly. Keep scheme names, codes and "
            'acronyms (PM-KISAN, BPL, EPFO, SC, OBC...) in English letters. Return ONLY a JSON object {"t": [...]} with '
            "exactly one translation per input string, in the same order.\n" + _SPELLING_RULE)
        try:
            raw = await _call_ai(prompt, json.dumps({"strings": batch}, ensure_ascii=False),
                                 max_tokens=4000, temperature=0, json_mode=True, local_ok=False)
            out = json.loads(re.sub(r"^```(?:json)?|```$", "", raw.strip())).get("t", [])
        except Exception as e:
            print(f"[AI] Card translation failed ({type(e).__name__}); showing English.")
            break
        if len(out) != len(batch):
            print("[AI] Card translation returned the wrong number of strings; showing English.")
            continue
        for en, tr in zip(batch, out):
            tr = str(tr or "").strip()
            checker = FigureChecker([en])
            if tr and not checker.unverified(tr) and not has_wrong_script(tr, language):
                _translations[(language, en)] = tr
    return [_translations.get((language, t), t) for t in texts]
