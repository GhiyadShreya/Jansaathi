from __future__ import annotations
import json, re
from app.services.ai import _call_ai
from app.services.eligibility import ADULT_AGE, parse_age

STATES = ["Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chhattisgarh", "Goa", "Gujarat",
          "Haryana", "Himachal Pradesh", "Jharkhand", "Karnataka", "Kerala", "Madhya Pradesh", "Maharashtra",
          "Manipur", "Meghalaya", "Mizoram", "Nagaland", "Odisha", "Punjab", "Rajasthan", "Sikkim",
          "Tamil Nadu", "Telangana", "Tripura", "Uttar Pradesh", "Uttarakhand", "West Bengal", "Delhi",
          "Jammu and Kashmir", "Chandigarh", "Puducherry"]
CATS = {"general": "General", "obc": "OBC", "sc": "SC", "st": "ST", "ews": "EWS"}
GENDERS = {"male": "Male", "man": "Male", "female": "Female", "woman": "Female", "transgender": "Transgender"}
YN = {"yes": "Yes", "no": "No", "true": "Yes", "false": "No"}

Q = {
 "intro": {"en": "Tell me a little about yourself: your name, your age, and which state and village or city you live in.",
           "hi": "अपने बारे में थोड़ा बताइए: आपका नाम, आपकी उम्र, और आप किस राज्य और गाँव या शहर में रहते हैं।",
           "gu": "તમારા વિશે થોડું કહો: તમારું નામ, તમારી ઉંમર, અને તમે કયા રાજ્યમાં અને કયા ગામ કે શહેરમાં રહો છો.",
           "pa": "ਆਪਣੇ ਬਾਰੇ ਥੋੜ੍ਹਾ ਦੱਸੋ: ਤੁਹਾਡਾ ਨਾਮ, ਤੁਹਾਡੀ ਉਮਰ, ਅਤੇ ਤੁਸੀਂ ਕਿਹੜੇ ਰਾਜ ਅਤੇ ਕਿਹੜੇ ਪਿੰਡ ਜਾਂ ਸ਼ਹਿਰ ਵਿੱਚ ਰਹਿੰਦੇ ਹੋ।"},
 "work": {"en": "What work do you do, and roughly how much does your family earn in a year?",
          "hi": "आप क्या काम करते हैं, और आपके परिवार की साल भर की कमाई लगभग कितनी है?",
          "gu": "તમે શું કામ કરો છો, અને તમારા પરિવારની વર્ષની આવક આશરે કેટલી છે?",
          "pa": "ਤੁਸੀਂ ਕੀ ਕੰਮ ਕਰਦੇ ਹੋ, ਅਤੇ ਤੁਹਾਡੇ ਪਰਿਵਾਰ ਦੀ ਸਾਲ ਦੀ ਕਮਾਈ ਲਗਭਗ ਕਿੰਨੀ ਹੈ?"},
 "work_minor": {"en": "Do you go to school or college? And roughly how much does your family earn in a year?",
                "hi": "क्या आप स्कूल या कॉलेज जाते हैं? और आपके परिवार की साल भर की कमाई लगभग कितनी है?",
                "gu": "શું તમે શાળા કે કૉલેજમાં ભણો છો? અને તમારા પરિવારની વર્ષની આવક આશરે કેટલી છે?",
                "pa": "ਕੀ ਤੁਸੀਂ ਸਕੂਲ ਜਾਂ ਕਾਲਜ ਜਾਂਦੇ ਹੋ? ਅਤੇ ਤੁਹਾਡੇ ਪਰਿਵਾਰ ਦੀ ਸਾਲ ਦੀ ਕਮਾਈ ਲਗਭਗ ਕਿੰਨੀ ਹੈ?"},
 "family": {"en": "Roughly how much does your family earn in a year?", "hi": "आपके परिवार की साल भर की कमाई लगभग कितनी है?",
            "gu": "તમારા પરિવારની વર્ષની આવક આશરે કેટલી છે?", "pa": "ਤੁਹਾਡੇ ਪਰਿਵਾਰ ਦੀ ਸਾਲ ਦੀ ਕਮਾਈ ਲਗਭਗ ਕਿੰਨੀ ਹੈ?"},
 "gender": {"en": "Are you a man, a woman, or transgender?", "hi": "आप पुरुष हैं, महिला हैं, या ट्रांसजेंडर?",
            "gu": "તમે પુરુષ છો, સ્ત્રી છો, કે ટ્રાન્સજેન્ડર?", "pa": "ਤੁਸੀਂ ਮਰਦ ਹੋ, ਔਰਤ ਹੋ, ਜਾਂ ਟ੍ਰਾਂਸਜੈਂਡਰ?"},
 "category": {"en": "Which category do you belong to: General, OBC, SC or ST? You can say skip.",
              "hi": "आप किस वर्ग से हैं: सामान्य, OBC, SC या ST? चाहें तो छोड़ दीजिए।",
              "gu": "તમે કયા વર્ગના છો: સામાન્ય, OBC, SC કે ST? ઇચ્છો તો છોડી શકો છો.",
              "pa": "ਤੁਸੀਂ ਕਿਸ ਵਰਗ ਨਾਲ ਸਬੰਧਤ ਹੋ: ਜਨਰਲ, OBC, SC ਜਾਂ ST? ਚਾਹੋ ਤਾਂ ਛੱਡ ਸਕਦੇ ਹੋ।"},
 "name": {"en": "What is your name?", "hi": "आपका नाम क्या है?", "gu": "તમારું નામ શું છે?", "pa": "ਤੁਹਾਡਾ ਨਾਮ ਕੀ ਹੈ?"},
 "age": {"en": "How old are you?", "hi": "आपकी उम्र कितनी है?", "gu": "તમારી ઉંમર કેટલી છે?", "pa": "ਤੁਹਾਡੀ ਉਮਰ ਕਿੰਨੀ ਹੈ?"},
 "state": {"en": "Which state do you live in, and is it a village or a city?",
           "hi": "आप किस राज्य में रहते हैं, और गाँव में या शहर में?",
           "gu": "તમે કયા રાજ્યમાં રહો છો, અને ગામમાં કે શહેરમાં?",
           "pa": "ਤੁਸੀਂ ਕਿਹੜੇ ਰਾਜ ਵਿੱਚ ਰਹਿੰਦੇ ਹੋ, ਅਤੇ ਪਿੰਡ ਵਿੱਚ ਜਾਂ ਸ਼ਹਿਰ ਵਿੱਚ?"},
 "occupation": {"en": "What work do you do?", "hi": "आप क्या काम करते हैं?", "gu": "તમે શું કામ કરો છો?", "pa": "ਤੁਸੀਂ ਕੀ ਕੰਮ ਕਰਦੇ ਹੋ?"},
 "student": {"en": "Do you go to school or college?", "hi": "क्या आप स्कूल या कॉलेज जाते हैं?",
             "gu": "શું તમે શાળા કે કૉલેજમાં ભણો છો?", "pa": "ਕੀ ਤੁਸੀਂ ਸਕੂਲ ਜਾਂ ਕਾਲਜ ਜਾਂਦੇ ਹੋ?"},
 "done": {"en": "I have filled in your form. Please check it on the screen and confirm.",
          "hi": "मैंने आपका फ़ॉर्म भर दिया है। स्क्रीन पर एक बार जाँच लीजिए और पुष्टि कीजिए।",
          "gu": "મેં તમારું ફોર્મ ભરી દીધું છે. સ્ક્રીન પર એક વાર તપાસીને પુષ્ટિ કરો.",
          "pa": "ਮੈਂ ਤੁਹਾਡਾ ਫ਼ਾਰਮ ਭਰ ਦਿੱਤਾ ਹੈ। ਸਕਰੀਨ ’ਤੇ ਇੱਕ ਵਾਰ ਜਾਂਚ ਕੇ ਪੁਸ਼ਟੀ ਕਰੋ।"},
}
_PROMPT = ("Extract a person's details from what they said (any Indian language, maybe mixed with English, "
           "maybe a speech transcript). Return ONLY a JSON object with keys that were actually said: name, "
           "age (number), gender (male|female|transgender), state (English name), residence (urban|rural), "
           "occupation (short English phrase), income (own yearly rupees, number), family_income (family yearly "
           "rupees, number), category (general|obc|sc|st|ews), marital_status (single|married|widowed|divorced), "
           "student (yes|no), disability (yes|no), govt_employee (yes|no), skipped (list of keys refused). "
           "'1.5 lakh'/'dedh lakh' = 150000; '10 hazaar mahina' = 120000 per year. Village means rural. "
           "Never guess a key that was not said. Keep the name in the script it was spoken in.")

def _num(v):
    try:
        n = int(float(str(v).replace(",", "")))
    except (TypeError, ValueError):
        return None
    return n if 0 <= n <= 100_000_000 else None

def validate(raw: dict) -> dict[str, str]:
    out: dict[str, str] = {}
    name = str(raw.get("name") or "").strip()
    if 1 < len(name) <= 60 and not re.search(r"\d", name):
        out["name"] = name
    age = parse_age(raw.get("age"))
    if age:
        out["age"] = str(age)
    if g := GENDERS.get(str(raw.get("gender") or "").strip().lower()):
        out["gender"] = g
    st = str(raw.get("state") or "").strip().lower()
    if m := next((s for s in STATES if s.lower() == st), None) or next(
            (s for s in STATES if st and (st in s.lower() or s.lower() in st)), None):
        out["state"] = m
    if (res := str(raw.get("residence") or "").strip().lower()) in ("urban", "rural"):
        out["residence"] = res.title()
    if (occ := str(raw.get("occupation") or "").strip()) and len(occ) <= 60:
        out["occupation"] = occ
    for k in ("income", "family_income"):
        if (n := _num(raw.get(k))) is not None:
            out[k] = str(n)
    if c := CATS.get(str(raw.get("category") or "").strip().lower()):
        out["category"] = c
    if (ms := str(raw.get("marital_status") or "").strip().lower()) in ("single", "married", "widowed", "divorced"):
        out["marital_status"] = ms.title()
    for k in ("student", "disability", "govt_employee"):
        if yn := YN.get(str(raw.get(k) or "").strip().lower()):
            out[k] = yn
    if age and age < ADULT_AGE:
        for k in ("marital_status", "govt_employee", "income"):
            out.pop(k, None)
        if out.get("occupation", "").lower() not in ("student", ""):
            out.pop("occupation", None)
    if "income" in out and "family_income" in out and int(out["family_income"]) < int(out["income"]):
        out["family_income"] = out["income"]
    return out

def next_question(p: dict, skipped: set[str], language: str):
    lang = language if language in ("en", "hi", "gu", "pa") else "en"
    age = parse_age(p.get("age"))
    intro_missing = [k for k, v in (("name", p.get("name")), ("age", age), ("state", p.get("state"))) if not v]
    work_missing = not (p.get("occupation") or p.get("student"))
    if len(intro_missing) == 3:
        k = "intro"
    elif intro_missing:
        # Part of the intro was understood: ask only for what is still missing, not the whole thing again.
        k = intro_missing[0]
    elif age < 6 and not p.get("family_income"):
        k = "family"
    elif work_missing and not p.get("family_income"):
        k = "work_minor" if age < ADULT_AGE else "work"
    elif work_missing:
        k = "student" if age < ADULT_AGE else "occupation"
    elif not p.get("family_income"):
        k = "family"
    elif not p.get("gender") and "gender" not in skipped:
        k = "gender"
    elif not p.get("category") and "category" not in skipped:
        k = "category"
    else:
        k = "done"
    return k, Q[k][lang]

async def extract(text: str, profile: dict, language: str, asked: str = "") -> dict:
    ctx = f"The assistant had asked: {Q.get(asked, {}).get('en', asked)}\n" if asked else ""
    raw = await _call_ai(_PROMPT, f"{ctx}The person said: {text}", max_tokens=300, temperature=0, json_mode=True)
    try:
        data = json.loads(re.sub(r"^```(?:json)?|```$", "", raw.strip()))
    except json.JSONDecodeError:
        data = {}
    data = data if isinstance(data, dict) else {}
    updates = validate(data)
    # The model tends to list every key that wasn't mentioned as "skipped". Only a question that was
    # just asked can be skipped; otherwise gender and category would never be asked at all.
    skipped = {str(s) for s in (data.get("skipped") or [])} & {asked}
    if asked in ("gender", "category") and asked not in updates:
        skipped.add(asked)
    key, q = next_question({**profile, **updates}, skipped | set(profile.get("_skipped", [])), language)
    print(f"[Voice] asked={asked or '-'} filled={sorted(updates) or 'nothing'} next={key}")  # field names only
    if key == asked and not updates:
        # Nothing new was understood: say so, instead of repeating the question word for word.
        q = f"{_SORRY.get(language, _SORRY['en'])} {q}"
    return {"updates": updates, "skipped": sorted(skipped), "next": key, "question": q}


_SORRY = {"en": "Sorry, I did not catch that.", "hi": "माफ़ कीजिए, मैं समझ नहीं पाई।",
          "gu": "માફ કરશો, હું સમજી ન શકી.", "pa": "ਮਾਫ਼ ਕਰਨਾ, ਮੈਂ ਸਮਝ ਨਹੀਂ ਸਕੀ।"}
