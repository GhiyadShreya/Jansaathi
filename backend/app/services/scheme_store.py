"""
Read side of the scheme index built by scripts/ingest_schemes.py (backend/data/schemes.db).

search()     - retrieval for the RAG chat: full-text search (SQLite FTS5, BM25 ranking, scheme name
               weighted highest) over each scheme's sections, limited to central schemes and the
               user's state, best section per scheme.
candidates() - every person-facing scheme for a state plus the central ones, for the rule matcher.

Without the index (not built yet) both return nothing and the app works from the 21 verified schemes.
"""
from __future__ import annotations

import json
import os
import re
import sqlite3
import threading
from functools import lru_cache
from pathlib import Path

from app.services.scheme_reference import MYSCHEME_URL

DB_PATH = Path(os.getenv("SCHEMES_DB", Path(__file__).resolve().parents[2] / "data" / "schemes.db"))
MYSCHEME_SEARCH = MYSCHEME_URL

_local = threading.local()

_STOP = {
    "what", "which", "scheme", "schemes", "yojana", "with", "from", "that", "this", "have", "does", "about",
    "much", "money", "will", "there", "they", "their", "your", "want", "need", "the", "and", "for", "get",
    "how", "are", "can", "who", "you", "tell", "give", "any", "all", "some", "apply", "eligible", "know",
    "please", "help", "government", "govt", "sarkari", "need", "money", "benefit", "benefits", "yojna",
    "should", "could", "would", "like", "know", "find", "show", "list", "mine", "myself",
}


def available() -> bool:
    return DB_PATH.exists()


def _con() -> sqlite3.Connection | None:
    if not available():
        return None
    con = getattr(_local, "con", None)
    if con is None:
        con = sqlite3.connect(f"file:{DB_PATH}?mode=ro", uri=True, check_same_thread=False)
        con.row_factory = sqlite3.Row
        _local.con = con
    return con


def _row(r: sqlite3.Row) -> dict:
    d = dict(r)
    for k in ("states", "categories", "tags"):
        d[k] = json.loads(d[k] or ("{}" if k == "tags" else "[]"))
    return d


def meta() -> dict:
    con = _con()
    if con is None:
        return {"available": False}
    return {"available": True, **{k: v for k, v in con.execute("SELECT key, value FROM meta")}}


def content_words(text: str) -> list[str]:
    """The words of a question that say what it is about (no filler like "what", "scheme", "help")."""
    return list(dict.fromkeys(w for w in re.findall(r"[a-z0-9]+", (text or "").lower()) if len(w) >= 3 and w not in _STOP))


def topic_words(text: str) -> list[str]:
    """content_words without place names: "Bihar" says where, not what the question is about."""
    from app.services.profile_extract import STATES
    places = {w for st in STATES for w in content_words(st)} | {"india", "indian", "state", "central", "village", "district"}
    return [w for w in content_words(text) if w not in places]


def _coverage(words: list[str], s: dict, section: str) -> float:
    """Share of the question's words found in the scheme's name, tags and matching section: how much
    of the question it answers. (BM25's score alone can't tell a relevant hit from a stray one.)"""
    if not words:
        return 0.0
    text = f"{s['name']} {s['short_title']} {' '.join(s['categories'])} {s.get(section) or ''}".lower()
    return sum(1 for w in words if w[:5] in text) / len(words)


def _fts_query(text: str) -> str:
    words = content_words(text)
    # Each word quoted (FTS syntax can't leak in); prefix match so "farm" finds "farmers".
    return " OR ".join(f'"{w}"*' for w in dict.fromkeys(words))


def _state_ok(states: list[str], state: str | None) -> bool:
    return "All" in states or not state or state in states


def search(query: str, state: str | None = None, limit: int = 4) -> list[dict]:
    """Schemes most relevant to the query (English words), each with its best-matching section."""
    con, q = _con(), _fts_query(query)
    if con is None or not q:
        return []
    rows = con.execute(
        """SELECT c.scheme_id, c.section, bm25(chunks, 0, 0, 6.0, 1.0) AS rank
           FROM chunks c WHERE chunks MATCH ? ORDER BY rank LIMIT 200""", (q,)).fetchall()
    best: dict[str, tuple[float, str]] = {}
    for r in rows:
        if r["scheme_id"] not in best:
            best[r["scheme_id"]] = (r["rank"], r["section"])
    out = []
    for sid, (rank, section) in sorted(best.items(), key=lambda kv: kv[1][0]):
        s = get(sid)
        if s and _state_ok(s["states"], state) and not s["tags"].get("for_organisations"):
            out.append({**s, "matched_section": section, "rank": rank,
                        "coverage": _coverage(topic_words(query) or content_words(query), s, section)})
            if len(out) >= limit:
                break
    return out


@lru_cache(maxsize=8192)
def _get_cached(sid: str) -> dict | None:
    con = _con()
    r = con.execute("SELECT * FROM schemes WHERE id = ?", (sid,)).fetchone() if con else None
    return _row(r) if r else None


def get(sid: str) -> dict | None:
    return _get_cached(sid) if available() else None


@lru_cache(maxsize=64)
def _candidates(state: str) -> tuple[dict, ...]:
    con = _con()
    if con is None:
        return ()
    rows = con.execute("SELECT * FROM schemes WHERE verified = 0").fetchall()
    return tuple(s for s in map(_row, rows) if _state_ok(s["states"], state or None))


def candidates(state: str | None) -> tuple[dict, ...]:
    return _candidates(state or "")


def context_block(schemes: list[dict], max_chars: int = 700, how_to_apply: bool = False) -> str:
    """Retrieved schemes as prompt text, each with its id, link and whether it is verified.
    The section that matched the search is always included; how to apply and the documents
    are added when the question is about applying."""
    parts = []
    for i, s in enumerate(schemes, 1):
        where = "all India" if "All" in s["states"] else ", ".join(s["states"])
        if s["verified"]:
            # Its checked facts are already in the prompt's reference; the index adds the rest.
            sections = ["application", "documents"] if how_to_apply else []
            status = "VERIFIED scheme; the text below is from a copy of myScheme and may be outdated"
        else:
            sections = ["details", "benefits", "eligibility"]
            if how_to_apply:
                sections += ["application", "documents"]
            status = "UNVERIFIED copy of myScheme, may be outdated"
        matched = s.get("matched_section")
        if matched and matched not in sections:
            sections.append(matched)
        body = []
        for section in sections:
            text = re.sub(r"\s+", " ", s.get(section) or "").strip()
            if text:
                body.append(f"{section.title()}: {text[:max_chars]}")
        if body or not s["verified"]:
            parts.append(f"[S{i}] {s['name']} ({where}; {status}) {s['url'] or MYSCHEME_URL}\n" + "\n".join(body))
    return "\n\n".join(parts)
