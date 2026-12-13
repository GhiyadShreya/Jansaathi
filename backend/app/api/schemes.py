from dataclasses import asdict

from fastapi import APIRouter, Query

from app.models.models import SchemeRequest
from app.services import matcher, scheme_store
from app.services.ai import translate_texts
from app.services.documents import REQUIRED, doc_types_for
from app.services.eligibility import RULES
from app.services.scheme_reference import BENEFITS, SCHEMES

router = APIRouter()

_TRANSLATED = ("description", "eligibility", "benefits")


async def _localize(cards: list[dict], language: str) -> list[dict]:
    """Translates the card text (not the titles: official names stay as they are; Hindi gets the
    official Hindi name of verified schemes). Falls back to English for anything not translated."""
    if language == "en" or not cards:
        return cards
    texts: list[str] = []
    for c in cards:
        texts += [c[k] for k in _TRANSLATED] + c["reasons"] + c["to_confirm"] + c["required_documents"]
    done = iter(await translate_texts(texts, language))
    out = []
    for c in cards:
        c = {**c, **{k: next(done) for k in _TRANSLATED}}
        c["reasons"] = [next(done) for _ in c["reasons"]]
        c["to_confirm"] = [next(done) for _ in c["to_confirm"]]
        c["required_documents"] = [next(done) for _ in c["required_documents"]]
        if language == "hi" and c.get("hindi_name"):
            c["title"] = f"{c['hindi_name']} ({c['code']})"
        out.append(c)
    return out


@router.get("/reference")
async def reference():
    """Verified scheme facts, rules, documents and amounts; the app caches this for offline use."""
    return {"schemes": [
        {"code": code, "name": name, "hindi_name": hindi, "facts": facts, "url": url,
         "doc_types": list(REQUIRED.get(code, ())), "rule": asdict(RULES[code]), "benefit": BENEFITS.get(code)}
        for name, code, hindi, facts, url in SCHEMES
    ]}


@router.post("/match")
async def match_schemes(request: SchemeRequest):
    """Schemes the person qualifies for (or may, with things to confirm), chosen by rules."""
    profile = request.profile.model_dump()
    cards, ruled_out = matcher.match(profile)
    if ruled_out:
        print(f"[Match] verified schemes ruled out: {ruled_out}")
    cards = [{**c, "doc_types": doc_types_for(c)} for c in cards]
    return {"schemes": await _localize(cards, request.language.value), "index": scheme_store.meta()}


@router.get("/search")
async def search_schemes(q: str = Query(min_length=2, max_length=200), state: str = "", limit: int = Query(8, ge=1, le=25)):
    """Full-text search over the scheme index (central schemes and the given state's)."""
    hits = scheme_store.search(q, state or None, limit)
    return {"schemes": [
        {"id": s["id"], "name": s["name"], "level": s["level"], "states": s["states"], "url": s["url"],
         "verified": bool(s["verified"]), "matched_section": s["matched_section"],
         "snippet": (s.get(s["matched_section"]) or "")[:300]}
        for s in hits
    ], "index": scheme_store.meta()}
