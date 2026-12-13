"""Compare details read from a document with the user's profile and with their other documents.

Names may be in different scripts (गुरप्रीत on one card, GURPREET on another) and carry OCR slips,
so they are transliterated to Latin and compared by sound, word by word.
"""
from __future__ import annotations

import re
from datetime import date
from difflib import SequenceMatcher

# Devanagari-layout offsets (also Gurmukhi and Gujarati, which share the layout) -> Latin.
_CONS = {
    0x15: "k", 0x16: "kh", 0x17: "g", 0x18: "gh", 0x19: "n", 0x1A: "ch", 0x1B: "chh", 0x1C: "j", 0x1D: "jh", 0x1E: "n",
    0x1F: "t", 0x20: "th", 0x21: "d", 0x22: "dh", 0x23: "n", 0x24: "t", 0x25: "th", 0x26: "d", 0x27: "dh", 0x28: "n",
    0x2A: "p", 0x2B: "ph", 0x2C: "b", 0x2D: "bh", 0x2E: "m", 0x2F: "y", 0x30: "r", 0x32: "l", 0x33: "l", 0x35: "v",
    0x36: "sh", 0x37: "sh", 0x38: "s", 0x39: "h", 0x5C: "r", 0x5D: "rh", 0x5E: "f", 0x5B: "z",
}
_VOWELS = {0x05: "a", 0x06: "aa", 0x07: "i", 0x08: "ee", 0x09: "u", 0x0A: "oo", 0x0B: "ri", 0x0F: "e", 0x10: "ai", 0x13: "o", 0x14: "au"}
_SIGNS = {0x3E: "aa", 0x3F: "i", 0x40: "ee", 0x41: "u", 0x42: "oo", 0x43: "ri", 0x47: "e", 0x48: "ai", 0x4B: "o", 0x4C: "au"}
_BLOCKS = (0x0900, 0x0A00, 0x0A80)


def to_latin(text: str) -> str:
    out, chars = [], list(text or "")
    for i, ch in enumerate(chars):
        cp = ord(ch)
        block = next((b for b in _BLOCKS if b <= cp < b + 0x80), None)
        if block is None:
            out.append(ch)
            continue
        off = cp - block
        if off in _CONS:
            out.append(_CONS[off])
            nxt = chars[i + 1] if i + 1 < len(chars) else ""
            n_off = ord(nxt) - block if nxt and block <= ord(nxt) < block + 0x80 else None
            if n_off is not None and (n_off in _CONS or n_off in (0x02, 0x70)):
                out.append("a")  # inherent vowel inside a word; silent at the end of a word
        elif off in _VOWELS:
            out.append(_VOWELS[off])
        elif off in _SIGNS:
            out.append(_SIGNS[off])
        elif off in (0x01, 0x02, 0x70):
            out.append("n")
    return "".join(out)


# Abbreviations used on Indian documents.
_ALIASES = {"mohd": "mohammad", "md": "mohammad", "mohammed": "mohammad", "muhammad": "mohammad",
            "kr": "kumar", "kmr": "kumar", "pd": "prasad", "prasaad": "prasad"}


def _sound(word: str) -> str:
    """A rough phonetic key: spelling variants (aa/a, ee/i, sh/s, ph/f, v/w, x/ks, doubled letters) collapse."""
    w = to_latin(word).lower()
    w = re.sub(r"[^a-z]", "", w)
    w = _ALIASES.get(w, w).replace("x", "ks")
    for a, b in (("chh", "ch"), ("aa", "a"), ("ee", "i"), ("ii", "i"), ("oo", "u"), ("uu", "u"), ("sh", "s"),
                 ("ph", "f"), ("w", "v"), ("z", "j"), ("q", "k"), ("y", "i")):
        w = w.replace(a, b)
    w = re.sub(r"([bcdgjkpt])h", r"\1", w)
    w = re.sub(r"(.)\1+", r"\1", w)
    return w


def _words(name: str) -> list[str]:
    return [k for k in (_sound(w) for w in re.split(r"[\s.]+", name or "")) if len(k) > 1]


def compare_names(a: str, b: str) -> str:
    """'match', 'partial' (one name is a shortened form of the other, or OCR cut a word) or 'mismatch'."""
    wa, wb = _words(a), _words(b)
    if not wa or not wb:
        return "unknown"
    short, long_ = (wa, wb) if len(wa) <= len(wb) else (wb, wa)

    def same(x: str, y: str) -> bool:
        if min(len(x), len(y)) >= 4 and (x.startswith(y) or y.startswith(x)):
            return True  # OCR cut the word short, or an initial was spelled out
        ratio = SequenceMatcher(None, x, y).ratio()
        # A different first sound is a different name (Sita / Gita) unless nearly everything else agrees.
        return ratio >= 0.9 or (x[0] == y[0] and ratio >= 0.75)

    hits = sum(1 for w in short if any(same(w, v) for v in long_))
    if hits == len(short) and len(short) == len(long_):
        return "match"
    if hits == len(short) or (hits and hits >= len(short) - 1 and same(short[0], long_[0])):
        return "partial"
    return "mismatch"


def _age(birth: str, today: date | None = None) -> int | None:
    today = today or date.today()
    if re.fullmatch(r"\d{4}", birth or ""):
        return today.year - int(birth)
    try:
        d = date.fromisoformat(birth)
    except (TypeError, ValueError):
        return None
    return today.year - d.year - ((today.month, today.day) < (d.month, d.day))


def _check(kind: str, field: str, status: str, value, other, other_doc: str | None = None) -> dict:
    c = {"kind": kind, "field": field, "status": status, "value": value, "other": other}
    if other_doc:
        c["other_doc"] = other_doc
    return c


def against_profile(fields: dict, profile: dict) -> list[dict]:
    """Name, age, gender and state on the document vs what the user filled in."""
    checks = []
    if fields.get("name") and profile.get("name"):
        checks.append(_check("profile", "name", compare_names(fields["name"], profile["name"]), fields["name"], profile["name"]))
    if fields.get("birth") and str(profile.get("age") or "").strip().isdigit():
        age, stated = _age(fields["birth"]), int(profile["age"])
        if age is not None:
            # Year of birth alone can be a year out; a full date should agree exactly (allow 1 for typos).
            checks.append(_check("profile", "age", "match" if abs(age - stated) <= 1 else "mismatch", age, stated))
    if fields.get("gender") and profile.get("gender"):
        same = fields["gender"].lower() == str(profile["gender"]).lower()
        checks.append(_check("profile", "gender", "match" if same else "mismatch", fields["gender"], profile["gender"]))
    if fields.get("state") and profile.get("state"):
        same = fields["state"].lower() == str(profile["state"]).lower()
        checks.append(_check("profile", "state", "match" if same else "mismatch", fields["state"], profile["state"]))
    return [c for c in checks if c["status"] != "unknown"]


def across_documents(fields: dict, others: list[dict]) -> list[dict]:
    """Name, father's name, date of birth and gender vs the user's other documents."""
    checks = []
    for other in others:
        of, doc = other.get("fields") or {}, other.get("doc_type")
        for f in ("name", "father"):
            if fields.get(f) and of.get(f):
                status = compare_names(fields[f], of[f])
                if status != "unknown":
                    checks.append(_check("document", f, status, fields[f], of[f], doc))
        if fields.get("birth") and of.get("birth"):
            a, b = fields["birth"], of["birth"]
            same = a == b or a[:4] == b[:4] and (len(a) == 4 or len(b) == 4)  # year of birth vs full date
            checks.append(_check("document", "birth", "match" if same else "mismatch", a, b, doc))
        if fields.get("gender") and of.get("gender"):
            same = fields["gender"] == of["gender"]
            checks.append(_check("document", "gender", "match" if same else "mismatch", fields["gender"], of["gender"], doc))
    return checks
