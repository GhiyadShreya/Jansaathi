"""
speech_text.py
Turns reply text into what the avatar should say aloud: no markdown, links or symbols,
and scheme codes / acronyms written the way people say them in the reply language, so
the voice doesn't read "PMFBY" as a word or "₹" as nothing.
"""

import re

# How each scheme code is said, per language (codes from scheme_reference.py, plus common terms).
_SPOKEN_CODES: dict[str, dict[str, str]] = {
    "en": {
        "PM-KISAN": "P M Kisan", "PMFBY": "P M Fasal Bima Yojana", "KCC": "Kisan Credit Card",
        "PMKSY": "P M Krishi Sinchayee Yojana", "PM-JAY": "Ayushman Bharat", "AB": "Ayushman Bharat",
        "PMAY-G": "P M Awas Yojana Gramin", "PMAY-U": "P M Awas Yojana Urban", "PMUY": "Ujjwala Yojana",
        "PMJDY": "Jan Dhan Yojana", "PMSBY": "P M Suraksha Bima Yojana",
        "PMJJBY": "P M Jeevan Jyoti Bima Yojana", "APY": "Atal Pension Yojana", "PMMY": "Mudra Yojana",
        "PMMVY": "Matru Vandana Yojana", "SSY": "Sukanya Samriddhi Yojana",
        "PM-SYM": "P M Shram Yogi Maandhan", "PM-KMY": "P M Kisan Maandhan Yojana",
        "NSP": "National Scholarship Portal",
    },
    "hi": {
        "PM-KISAN": "पीएम किसान", "PMFBY": "पीएम फसल बीमा योजना", "KCC": "किसान क्रेडिट कार्ड",
        "PMKSY": "पीएम कृषि सिंचाई योजना", "PM-JAY": "आयुष्मान भारत", "AB": "आयुष्मान भारत",
        "PMAY-G": "पीएम आवास योजना ग्रामीण", "PMAY-U": "पीएम आवास योजना शहरी", "PMUY": "उज्ज्वला योजना",
        "PMJDY": "जन धन योजना", "PMSBY": "पीएम सुरक्षा बीमा योजना", "PMJJBY": "पीएम जीवन ज्योति बीमा योजना",
        "APY": "अटल पेंशन योजना", "PMMY": "मुद्रा योजना", "PMMVY": "मातृ वंदना योजना",
        "SSY": "सुकन्या समृद्धि योजना", "PM-SYM": "पीएम श्रम योगी मानधन", "PM-KMY": "पीएम किसान मानधन योजना",
        "NSP": "नेशनल स्कॉलरशिप पोर्टल", "DBT": "डीबीटी", "LPG": "एलपीजी", "UAN": "यूएएन", "OTP": "ओटीपी",
        "RuPay": "रुपे", "Aadhaar": "आधार",
    },
    "gu": {
        "PM-KISAN": "પીએમ કિસાન", "PMFBY": "પીએમ ફસલ બીમા યોજના", "KCC": "કિસાન ક્રેડિટ કાર્ડ",
        "PMKSY": "પીએમ કૃષિ સિંચાઈ યોજના", "PM-JAY": "આયુષ્માન ભારત", "AB": "આયુષ્માન ભારત",
        "PMAY-G": "પીએમ આવાસ યોજના ગ્રામીણ", "PMAY-U": "પીએમ આવાસ યોજના શહેરી", "PMUY": "ઉજ્જ્વલા યોજના",
        "PMJDY": "જન ધન યોજના", "PMSBY": "પીએમ સુરક્ષા બીમા યોજના", "PMJJBY": "પીએમ જીવન જ્યોતિ બીમા યોજના",
        "APY": "અટલ પેન્શન યોજના", "PMMY": "મુદ્રા યોજના", "PMMVY": "માતૃ વંદના યોજના",
        "SSY": "સુકન્યા સમૃદ્ધિ યોજના", "PM-SYM": "પીએમ શ્રમ યોગી માનધન", "PM-KMY": "પીએમ કિસાન માનધન યોજના",
        "NSP": "નેશનલ સ્કોલરશિપ પોર્ટલ", "DBT": "ડીબીટી", "LPG": "એલપીજી", "UAN": "યુએએન", "OTP": "ઓટીપી",
        "RuPay": "રુપે", "Aadhaar": "આધાર",
    },
    "pa": {
        "PM-KISAN": "ਪੀਐਮ ਕਿਸਾਨ", "PMFBY": "ਪੀਐਮ ਫ਼ਸਲ ਬੀਮਾ ਯੋਜਨਾ", "KCC": "ਕਿਸਾਨ ਕ੍ਰੈਡਿਟ ਕਾਰਡ",
        "PMKSY": "ਪੀਐਮ ਕ੍ਰਿਸ਼ੀ ਸਿੰਚਾਈ ਯੋਜਨਾ", "PM-JAY": "ਆਯੁਸ਼ਮਾਨ ਭਾਰਤ", "AB": "ਆਯੁਸ਼ਮਾਨ ਭਾਰਤ",
        "PMAY-G": "ਪੀਐਮ ਆਵਾਸ ਯੋਜਨਾ ਗ੍ਰਾਮੀਣ", "PMAY-U": "ਪੀਐਮ ਆਵਾਸ ਯੋਜਨਾ ਸ਼ਹਿਰੀ", "PMUY": "ਉੱਜਵਲਾ ਯੋਜਨਾ",
        "PMJDY": "ਜਨ ਧਨ ਯੋਜਨਾ", "PMSBY": "ਪੀਐਮ ਸੁਰੱਖਿਆ ਬੀਮਾ ਯੋਜਨਾ", "PMJJBY": "ਪੀਐਮ ਜੀਵਨ ਜਯੋਤੀ ਬੀਮਾ ਯੋਜਨਾ",
        "APY": "ਅਟਲ ਪੈਨਸ਼ਨ ਯੋਜਨਾ", "PMMY": "ਮੁਦਰਾ ਯੋਜਨਾ", "PMMVY": "ਮਾਤ੍ਰ ਵੰਦਨਾ ਯੋਜਨਾ",
        "SSY": "ਸੁਕੰਨਿਆ ਸਮ੍ਰਿੱਧੀ ਯੋਜਨਾ", "PM-SYM": "ਪੀਐਮ ਸ਼੍ਰਮ ਯੋਗੀ ਮਾਨਧਨ", "PM-KMY": "ਪੀਐਮ ਕਿਸਾਨ ਮਾਨਧਨ ਯੋਜਨਾ",
        "NSP": "ਨੈਸ਼ਨਲ ਸਕਾਲਰਸ਼ਿਪ ਪੋਰਟਲ", "DBT": "ਡੀਬੀਟੀ", "LPG": "ਐਲਪੀਜੀ", "UAN": "ਯੂਏਐਨ", "OTP": "ਓਟੀਪੀ",
        "RuPay": "ਰੁਪੇ", "Aadhaar": "ਆਧਾਰ",
    },
}

# Letter names for spelling out any other acronym in the reply's script.
_LETTERS = {
    "hi": "ए बी सी डी ई एफ जी एच आई जे के एल एम एन ओ पी क्यू आर एस टी यू वी डब्ल्यू एक्स वाई ज़ेड",
    "gu": "એ બી સી ડી ઈ એફ જી એચ આઈ જે કે એલ એમ એન ઓ પી ક્યૂ આર એસ ટી યુ વી ડબલ્યુ એક્સ વાય ઝેડ",
    "pa": "ਏ ਬੀ ਸੀ ਡੀ ਈ ਐਫ ਜੀ ਐਚ ਆਈ ਜੇ ਕੇ ਐਲ ਐਮ ਐਨ ਓ ਪੀ ਕਿਊ ਆਰ ਐਸ ਟੀ ਯੂ ਵੀ ਡਬਲਿਊ ਐਕਸ ਵਾਈ ਜ਼ੈੱਡ",
}
_RUPEES = {"en": "rupees", "hi": "रुपये", "gu": "રૂપિયા", "pa": "ਰੁਪਏ"}
_PERCENT = {"en": " percent", "hi": " प्रतिशत", "gu": " ટકા", "pa": " ਪ੍ਰਤੀਸ਼ਤ"}


def _strip_markdown(text: str) -> str:
    text = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", text)          # [label](url) -> label
    text = re.sub(r"https?://\S+|www\.\S+", "", text)                # bare links
    text = re.sub(r"\b[\w-]+\.(?:gov|nic|org|com)\.in\S*|\b[\w-]+\.(?:gov|org|com|in)\b\S*", "", text)
    text = re.sub(r"[*_`#>]+", "", text)                            # emphasis, code, headings, quotes
    text = re.sub(r"^\s*(?:[-•+]|\d+[.)])\s+", "", text, flags=re.M)  # list markers
    text = re.sub(r"\s*\n\s*\n\s*", ". ", text)
    text = re.sub(r"\s*\n\s*", ", ", text)
    return text


def spoken_text(text: str, language: str) -> str:
    """The version of `text` to send to the voice."""
    out = _strip_markdown(text)
    codes = _SPOKEN_CODES.get(language, _SPOKEN_CODES["en"])

    # "प्रधानमंत्री किसान सम्मान निधि (PM-KISAN)": the full name is said, the code in brackets isn't.
    out = re.sub(r"\s*\(\s*[A-Z][A-Za-z0-9-]*\s*\)", "", out)
    for code in sorted(codes, key=len, reverse=True):
        out = re.sub(rf"(?<![A-Za-z0-9-]){re.escape(code)}(?![A-Za-z0-9-])", codes[code], out)

    rupees = _RUPEES.get(language, "rupees")
    out = re.sub(r"(?:₹|Rs\.?|INR)\s?([\d,]+(?:\.\d+)?(?:\s?(?:lakh|crore|लाख|करोड़|લાખ|કરોડ|ਲੱਖ|ਕਰੋੜ))?)",
                 rf"\1 {rupees}", out)
    out = out.replace("%", _PERCENT.get(language, " percent"))

    letters = _LETTERS.get(language)
    if letters:
        names = letters.split()
        out = re.sub(r"\b[A-Z]{2,6}\b", lambda m: "".join(names[ord(c) - 65] for c in m.group(0)), out)

    out = re.sub(r"[|/\\–—]+", ", ", out)
    out = re.sub(r"\s+([,.!?।])", r"\1", out)
    out = re.sub(r"([,.!?।])(?:\s*[,.])+", r"\1", out)
    return re.sub(r"\s{2,}", " ", out).strip(" ,:")
