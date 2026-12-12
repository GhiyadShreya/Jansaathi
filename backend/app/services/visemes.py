"""Mouth shapes (visemes) from ElevenLabs character timings.

ElevenLabs' /with-timestamps returns when each character of the text is spoken. Indian scripts
are written almost as they sound, so each letter maps to a mouth shape:

- Devanagari, Gurmukhi and Gujarati share Unicode's layout (a letter has the same offset in
  each block), so one table keyed by that offset covers Hindi, Punjabi and Gujarati.
- A consonant carries an inherent "a" unless a vowel sign or virama follows; at the end of a
  word that "a" is silent (schwa deletion).
- English uses a few letter rules (digraphs first). It is rougher, but still timed to the voice.

Viseme names are the avatar's morph targets: sil PP FF TH DD kk CH SS nn RR aa E I O U.
"""
from __future__ import annotations

from typing import Any

# Offsets within a Devanagari-layout block (0x0900 Devanagari, 0x0A00 Gurmukhi, 0x0A80 Gujarati).
_INDIC_BLOCKS = (0x0900, 0x0A00, 0x0A80)

_VOWEL_LETTERS = {  # independent vowels
    0x05: "aa", 0x06: "aa", 0x07: "I", 0x08: "I", 0x09: "U", 0x0A: "U", 0x0B: "RR",
    0x0D: "E", 0x0E: "E", 0x0F: "E", 0x10: "E", 0x11: "O", 0x12: "O", 0x13: "O", 0x14: "O",
}
_VOWEL_SIGNS = {  # matras
    0x3E: "aa", 0x3F: "I", 0x40: "I", 0x41: "U", 0x42: "U", 0x43: "RR", 0x45: "E", 0x46: "E",
    0x47: "E", 0x48: "E", 0x49: "O", 0x4A: "O", 0x4B: "O", 0x4C: "O",
}
_CONSONANTS = {
    0x15: "kk", 0x16: "kk", 0x17: "kk", 0x18: "kk", 0x19: "nn",          # k kh g gh ng
    0x1A: "CH", 0x1B: "CH", 0x1C: "CH", 0x1D: "CH", 0x1E: "nn",          # ch chh j jh ny
    0x1F: "DD", 0x20: "DD", 0x21: "DD", 0x22: "DD", 0x23: "nn",          # retroflex t th d dh n
    0x24: "DD", 0x25: "DD", 0x26: "DD", 0x27: "DD", 0x28: "nn",          # dental t th d dh n
    0x2A: "PP", 0x2B: "PP", 0x2C: "PP", 0x2D: "PP", 0x2E: "PP",          # p ph b bh m
    0x2F: "I", 0x30: "RR", 0x32: "nn", 0x33: "nn", 0x35: "FF",           # y r l ll v
    0x36: "CH", 0x37: "CH", 0x38: "SS", 0x39: "aa",                      # sh ssh s h
    0x58: "kk", 0x59: "kk", 0x5A: "kk", 0x5B: "SS", 0x5C: "RR", 0x5D: "RR", 0x5E: "FF",  # nukta forms
}
_NASAL = {0x01, 0x02, 0x70}   # chandrabindu, anusvara, Gurmukhi tippi
_VIRAMA, _NUKTA = 0x4D, 0x3C
_NUKTA_SHAPE = {"PP": "FF", "CH": "SS", "DD": "RR"}  # ph -> f, j -> z, d -> r

_ENGLISH_DIGRAPHS = {"th": "TH", "sh": "CH", "ch": "CH", "ph": "FF", "oo": "U", "ee": "I", "ng": "nn", "qu": "kk"}
_ENGLISH = {
    "a": "aa", "e": "E", "i": "I", "o": "O", "u": "U", "y": "I",
    "p": "PP", "b": "PP", "m": "PP", "f": "FF", "v": "FF", "w": "U",
    "t": "DD", "d": "DD", "k": "kk", "g": "kk", "c": "kk", "q": "kk", "x": "kk", "j": "CH",
    "s": "SS", "z": "SS", "n": "nn", "l": "nn", "r": "RR", "h": "aa",
}

_MIN_CUE_S = 0.035       # shorter cues are merged into their neighbour
_PAUSE_S = 0.12          # a gap this long closes the mouth


def _indic(ch: str) -> tuple[str, int] | None:
    cp = ord(ch)
    for start in _INDIC_BLOCKS:
        if start <= cp < start + 0x80:
            off = cp - start
            if off in _CONSONANTS:
                return "consonant", off
            if off in _VOWEL_SIGNS:
                return "sign", off
            if off in _VOWEL_LETTERS:
                return "vowel", off
            if off in _NASAL:
                return "nasal", off
            if off == _VIRAMA:
                return "virama", off
            if off == _NUKTA:
                return "nukta", off
            if 0x66 <= off <= 0x6F:
                return "digit", off
            return "other", off
    return None


def _events(chars: list[str], starts: list[float], ends: list[float]) -> list[list[Any]]:
    """[viseme, start, end] per sound, in order."""
    out: list[list[Any]] = []
    n = len(chars)
    i = 0
    while i < n:
        ch, t0, t1 = chars[i], starts[i], ends[i]
        kind = _indic(ch)
        if kind:
            what, off = kind
            if what == "consonant":
                shape = _CONSONANTS[off]
                j = i + 1
                if j < n and (_indic(chars[j]) or ("", 0))[0] == "nukta":
                    shape = _NUKTA_SHAPE.get(shape, shape)
                    t1 = max(t1, ends[j])
                    j += 1
                nxt = _indic(chars[j]) if j < n else None
                if nxt and nxt[0] in ("sign", "virama"):
                    out.append([shape, t0, t1])  # the sign carries its own vowel
                elif nxt and nxt[0] in ("consonant", "vowel", "sign", "nasal", "digit"):
                    mid = t0 + (t1 - t0) * 0.5   # inherent "a" inside the word
                    out += [[shape, t0, mid], ["aa", mid, t1]]
                else:
                    out.append([shape, t0, t1])  # word-final: the "a" is silent
                i = j
                continue
            if what in ("sign", "vowel"):
                shape = (_VOWEL_SIGNS if what == "sign" else _VOWEL_LETTERS)[off]
                if t1 - t0 < 0.01 and out:  # signs sometimes get no time of their own
                    prev = out[-1]
                    mid = prev[1] + (prev[2] - prev[1]) * 0.5
                    prev[2] = mid
                    out.append([shape, mid, max(t1, prev[2] + 0.05)])
                else:
                    out.append([shape, t0, t1])
            elif what == "nasal":
                out.append(["nn", t0, t1])
            elif what == "digit":
                out.append(["E", t0, t1])
            i += 1
            continue

        low = ch.lower()
        pair = (low + chars[i + 1].lower()) if i + 1 < n else ""
        if pair in _ENGLISH_DIGRAPHS:
            out.append([_ENGLISH_DIGRAPHS[pair], t0, ends[i + 1]])
            i += 2
            continue
        if low in _ENGLISH:
            out.append([_ENGLISH[low], t0, t1])
        elif low.isdigit():
            out.append(["E", t0, t1])
        i += 1
    return out


def track_from_alignment(alignment: dict) -> dict | None:
    """The avatar's viseme track ({visemes, vtimes, vdurations} in ms) from ElevenLabs timings."""
    chars = alignment.get("characters") or []
    starts = alignment.get("character_start_times_seconds") or []
    ends = alignment.get("character_end_times_seconds") or []
    if not chars or len(chars) != len(starts) or len(chars) != len(ends):
        return None
    events = [e for e in _events(chars, starts, ends) if e[2] > e[1]]
    if not events:
        return None

    merged: list[list[Any]] = []
    for shape, t0, t1 in events:
        if merged and t0 - merged[-1][2] >= _PAUSE_S:
            merged.append(["sil", merged[-1][2], t0])
        last = merged[-1] if merged else None
        if last and (last[0] == shape or t1 - t0 < _MIN_CUE_S):
            last[2] = max(last[2], t1)
        elif last and last[2] - last[1] < _MIN_CUE_S:
            last[0], last[2] = shape, t1
        else:
            merged.append([shape, max(t0, last[2]) if last else t0, t1])

    cues = [m for m in merged if m[0] != "sil"]
    return {
        "visemes": [m[0] for m in cues],
        "vtimes": [round(m[1] * 1000) for m in cues],
        "vdurations": [max(1, round((m[2] - m[1]) * 1000)) for m in cues],
        "source": "alignment",
    }
