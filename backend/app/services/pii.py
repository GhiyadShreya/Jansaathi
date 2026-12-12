from __future__ import annotations
import re

_D = [[0,1,2,3,4,5,6,7,8,9],[1,2,3,4,0,6,7,8,9,5],[2,3,4,0,1,7,8,9,5,6],[3,4,0,1,2,8,9,5,6,7],
      [4,0,1,2,3,9,5,6,7,8],[5,9,8,7,6,0,4,3,2,1],[6,5,9,8,7,1,0,4,3,2],[7,6,5,9,8,2,1,0,4,3],
      [8,7,6,5,9,3,2,1,0,4],[9,8,7,6,5,4,3,2,1,0]]
_P = [[0,1,2,3,4,5,6,7,8,9],[1,5,7,6,2,8,3,0,9,4],[5,8,0,3,7,9,6,1,4,2],[8,9,1,6,0,4,3,5,2,7],
      [9,4,5,3,1,2,6,8,7,0],[4,2,8,6,5,7,3,9,0,1],[2,7,9,3,8,0,6,4,1,5],[7,0,4,6,9,1,3,2,5,8]]

AADHAAR_RE = re.compile(r"(?<!\d)([2-9]\d{3})[\s-]?(\d{4})[\s-]?(\d{4})(?!\d)")
PAN_RE = re.compile(r"\b([A-Z]{5})(\d{4})([A-Z])\b")
PHONE_RE = re.compile(r"(?<!\d)(?:\+?91[\s-]?)?([6-9]\d{9})(?!\d)")
DOB_RE = re.compile(r"\b(\d{2})[/-](\d{2})[/-](\d{4})\b")

def verhoeff_ok(n: str) -> bool:
    c = 0
    for i, ch in enumerate(reversed(n)):
        c = _D[c][_P[i % 8][int(ch)]]
    return c == 0

def find_aadhaar(text: str) -> str | None:
    for m in AADHAAR_RE.finditer(text or ""):
        d = "".join(m.groups())
        if verhoeff_ok(d):
            return d
    return None

def mask_aadhaar(d: str) -> str:
    return f"XXXX XXXX {d[-4:]}"

def redact(text: str) -> str:
    text = AADHAAR_RE.sub(lambda m: mask_aadhaar("".join(m.groups())), text or "")
    text = PAN_RE.sub(lambda m: f"XXXXX{m.group(2)[-2:].rjust(4, 'X')}X", text)
    text = PHONE_RE.sub(lambda m: "XXXXXX" + m.group(1)[-4:], text)
    return DOB_RE.sub(lambda m: f"XX/XX/{m.group(3)}", text)
