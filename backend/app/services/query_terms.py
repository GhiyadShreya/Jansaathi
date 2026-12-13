"""
English search words for questions asked in Hindi, Punjabi or Gujarati, without calling an LLM.
The scheme index is in English; this covers the everyday words people use when asking about
welfare schemes. The LLM rewrite is only needed when this finds too little.
"""
from __future__ import annotations

from app.services.scheme_reference import SCHEMES, SPOKEN_NAMES

# English term -> how it is commonly said (Hindi, Punjabi, Gujarati, and romanised).
GLOSSARY: dict[str, tuple[str, ...]] = {
    "pension": ("पेंशन", "पेन्शन", "ਪੈਨਸ਼ਨ", "પેન્શન", "pension"),
    "old age": ("बुढ़ापा", "बुजुर्ग", "वृद्ध", "वृद्धावस्था", "ਬੁਢਾਪਾ", "ਬਜ਼ੁਰਗ", "વૃદ્ધ", "વૃદ્ધાવસ્થા", "ઘડપણ", "budhapa"),
    "widow": ("विधवा", "ਵਿਧਵਾ", "વિધવા", "vidhva"),
    "disability": ("विकलांग", "दिव्यांग", "अपंग", "ਅਪਾਹਜ", "ਦਿਵਿਆਂਗ", "દિવ્યાંગ", "વિકલાંગ", "divyang"),
    "farmer": ("किसान", "कृषक", "ਕਿਸਾਨ", "કિસાન", "ખેડૂત", "kisan"),
    "agriculture crop": ("खेती", "फसल", "ਖੇਤੀ", "ਫ਼ਸਲ", "ਫਸਲ", "ખેતી", "પાક", "kheti", "fasal"),
    "dairy milch animal cattle": ("डेयरी", "दूध", "गाय", "भैंस", "पशु", "ਡੇਅਰੀ", "ਦੁੱਧ", "ਗਾਂ", "ਮੱਝ", "ਪਸ਼ੂ",
                                  "ડેરી", "દૂધ", "ગાય", "ભેંસ", "પશુ", "dairy", "gaay", "bhains"),
    "goat sheep poultry": ("बकरी", "भेड़", "मुर्गी", "ਬੱਕਰੀ", "ਮੁਰਗੀ", "બકરી", "ઘેટાં", "મરઘાં"),
    "fisherman fish": ("मछली", "मछुआरा", "ਮੱਛੀ", "ਮਛੇਰਾ", "માછલી", "માછીમાર"),
    "tractor equipment machinery": ("ट्रैक्टर", "मशीन", "औज़ार", "ਟਰੈਕਟਰ", "ਮਸ਼ੀਨ", "ટ્રેક્ટર", "મશીન", "સાધન"),
    "seed fertilizer": ("बीज", "खाद", "ਬੀਜ", "ਖਾਦ", "બિયારણ", "ખાતર"),
    "irrigation water": ("सिंचाई", "पानी", "कुआँ", "ਸਿੰਚਾਈ", "ਪਾਣੀ", "સિંચાઈ", "પાણી", "કૂવો"),
    "loan": ("लोन", "ऋण", "कर्ज", "क़र्ज़", "ਲੋਨ", "ਕਰਜ਼ਾ", "લોન", "ધિરાણ", "karz"),
    "subsidy": ("सब्सिडी", "अनुदान", "ਸਬਸਿਡੀ", "ਗ੍ਰਾਂਟ", "સબસિડી", "સહાય"),
    "financial assistance": ("मदद", "सहायता", "पैसा", "आर्थिक", "ਮਦਦ", "ਸਹਾਇਤਾ", "ਪੈਸਾ", "મદદ", "આર્થિક", "પૈસા"),
    "house housing": ("घर", "मकान", "आवास", "ਘਰ", "ਮਕਾਨ", "ਆਵਾਸ", "ઘર", "મકાન", "આવાસ", "makaan"),
    "toilet sanitation": ("शौचालय", "ਪਖਾਨਾ", "ਸ਼ੌਚਾਲਯ", "શૌચાલય"),
    "scholarship": ("छात्रवृत्ति", "वजीफा", "स्कॉलरशिप", "ਵਜ਼ੀਫ਼ਾ", "ਵਜੀਫਾ", "ਸਕਾਲਰਸ਼ਿਪ", "શિષ્યવૃત્તિ", "સ્કોલરશિપ"),
    "student education": ("छात्र", "विद्यार्थी", "पढ़ाई", "शिक्षा", "स्कूल", "कॉलेज", "ਵਿਦਿਆਰਥੀ", "ਪੜ੍ਹਾਈ", "ਸਿੱਖਿਆ",
                          "ਸਕੂਲ", "ਕਾਲਜ", "વિદ્યાર્થી", "ભણતર", "શિક્ષણ", "શાળા", "કૉલેજ"),
    "girl daughter": ("बेटी", "लड़की", "कन्या", "ਧੀ", "ਕੁੜੀ", "દીકરી", "કન્યા", "beti"),
    "women": ("महिला", "औरत", "स्त्री", "ਔਰਤ", "ਮਹਿਲਾ", "ਇਸਤਰੀ", "મહિલા", "સ્ત્રી", "mahila"),
    "pregnant maternity": ("गर्भवती", "प्रसव", "ਗਰਭਵਤੀ", "ਜਣੇਪਾ", "સગર્ભા", "પ્રસૂતિ"),
    "marriage": ("शादी", "विवाह", "ਵਿਆਹ", "ਸ਼ਾਦੀ", "લગ્ન", "shaadi"),
    "child children": ("बच्चा", "बच्चे", "शिशु", "ਬੱਚਾ", "ਬੱਚੇ", "બાળક"),
    "health hospital treatment": ("इलाज", "अस्पताल", "स्वास्थ्य", "बीमारी", "ਇਲਾਜ", "ਹਸਪਤਾਲ", "ਸਿਹਤ", "ਬਿਮਾਰੀ",
                                  "સારવાર", "હોસ્પિટલ", "આરોગ્ય", "બીમારી", "ilaj"),
    "insurance": ("बीमा", "ਬੀਮਾ", "વીમો", "વીમા", "bima"),
    "business enterprise": ("व्यापार", "व्यवसाय", "दुकान", "धंधा", "ਕਾਰੋਬਾਰ", "ਦੁਕਾਨ", "ਵਪਾਰ", "વેપાર", "ધંધો", "દુકાન"),
    "street vendor": ("रेहड़ी", "ठेला", "फेरीवाला", "ਰੇਹੜੀ", "ਫੇਰੀਵਾਲਾ", "લારી", "ફેરિયો"),
    "artisan weaver": ("कारीगर", "बुनकर", "शिल्पकार", "ਕਾਰੀਗਰ", "ਜੁਲਾਹਾ", "કારીગર", "વણકર"),
    "worker labourer": ("मजदूर", "मज़दूर", "श्रमिक", "ਮਜ਼ਦੂਰ", "ਕਾਮੇ", "મજૂર", "શ્રમિક", "mazdoor"),
    "construction worker": ("निर्माण", "राजमिस्त्री", "ਉਸਾਰੀ", "ਮਿਸਤਰੀ", "બાંધકામ", "કડિયા"),
    "employment job": ("नौकरी", "रोजगार", "रोज़गार", "ਨੌਕਰੀ", "ਰੁਜ਼ਗਾਰ", "નોકરી", "રોજગાર", "naukri"),
    "skill training": ("प्रशिक्षण", "ट्रेनिंग", "कौशल", "ਸਿਖਲਾਈ", "ਹੁਨਰ", "તાલીમ", "કૌશલ્ય"),
    "ration food": ("राशन", "अनाज", "ਰਾਸ਼ਨ", "ਅਨਾਜ", "રેશન", "અનાજ"),
    "lpg gas": ("गैस", "सिलेंडर", "ਗੈਸ", "ਸਿਲੰਡਰ", "ગેસ", "સિલિન્ડર"),
    "electricity solar": ("बिजली", "सोलर", "ਬਿਜਲੀ", "ਸੋਲਰ", "વીજળી", "સોલર"),
    "scheduled caste": ("अनुसूचित जाति", "दलित", "ਅਨੁਸੂਚਿਤ ਜਾਤੀ", "ਦਲਿਤ", "અનુસૂચિત જાતિ"),
    "scheduled tribe": ("अनुसूचित जनजाति", "आदिवासी", "ਅਨੁਸੂਚਿਤ ਕਬੀਲੇ", "આદિવાસી", "અનુસૂચિત જનજાતિ"),
    "backward class": ("पिछड़ा", "पिछड़ा वर्ग", "ਪਛੜੀ", "પછાત"),
    "minority": ("अल्पसंख्यक", "ਘੱਟ ਗਿਣਤੀ", "લઘુમતી"),
    "senior citizen": ("वरिष्ठ नागरिक", "ਸੀਨੀਅਰ ਸਿਟੀਜ਼ਨ", "વરિષ્ઠ નાગરિક"),
    "bank account": ("बैंक खाता", "खाता", "ਬੈਂਕ ਖਾਤਾ", "બેંક ખાતું", "ખાતું"),
    "funeral death": ("मृत्यु", "अंतिम संस्कार", "ਮੌਤ", "ਸਸਕਾਰ", "મૃત્યુ", "અંતિમ સંસ્કાર"),
    "accident": ("दुर्घटना", "हादसा", "ਹਾਦਸਾ", "ਦੁਰਘਟਨਾ", "અકસ્માત"),
}
_NAMES = {code: name for name, code, *_ in SCHEMES}


def english_terms(message: str) -> str:
    """English search words found in the message (scheme names and everyday welfare words)."""
    q = (message or "").lower()
    terms = [f"{_NAMES[code]} {code}" for code, aliases in SPOKEN_NAMES.items() if any(a in q for a in aliases)]
    terms += [en for en, says in GLOSSARY.items() if any(s.lower() in q for s in says)]
    return " ".join(dict.fromkeys(terms))
