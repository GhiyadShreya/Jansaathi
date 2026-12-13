from __future__ import annotations

from app.services.eligibility import scheme_code

# Documents most schemes ask for at application time (check the scheme's official site for the full list).
REQUIRED: dict[str, tuple[str, ...]] = {
    "PM-KISAN": ("aadhaar", "land", "bank"), "PMFBY": ("aadhaar", "land", "bank"), "KCC": ("aadhaar", "land"),
    "PMKSY": ("aadhaar", "land"), "PM-KMY": ("aadhaar", "land", "bank"), "PM-SYM": ("aadhaar", "bank"),
    "AB PM-JAY": ("aadhaar", "ration"), "PMAY-G": ("aadhaar", "bank"), "PMAY-U": ("aadhaar", "income", "bank"),
    "PMMY": ("aadhaar", "pan", "bank"), "PMUY": ("aadhaar", "ration", "bank"), "PMJDY": ("aadhaar",),
    "PMJJBY": ("aadhaar", "bank"), "PMSBY": ("aadhaar", "bank"), "APY": ("aadhaar", "bank"),
    "SSY": ("birth", "aadhaar"), "PMMVY": ("aadhaar", "bank"), "PM SVANidhi": ("aadhaar", "bank"),
    "PM Vishwakarma": ("aadhaar", "bank"), "NSP": ("aadhaar", "income", "caste", "marksheet", "bank"),
    "e-Shram": ("aadhaar", "bank"),
}


def doc_types_for(scheme: dict) -> list[str]:
    return list(REQUIRED.get(scheme_code(scheme) or "", ()))
