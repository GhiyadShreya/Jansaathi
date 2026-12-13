import { Language } from '../types';
import type { DocCheck, DocMatch, DocType } from '../services/api';
import { optionLabel } from './ageGuards';

type L = Record<Language, string>;

const DOC_NAMES: Record<DocType, L> = {
  aadhaar: { en: 'Aadhaar card', hi: 'आधार कार्ड', pa: 'ਆਧਾਰ ਕਾਰਡ', gu: 'આધાર કાર્ડ' },
  pan: { en: 'PAN card', hi: 'पैन कार्ड', pa: 'ਪੈਨ ਕਾਰਡ', gu: 'પાન કાર્ડ' },
  income: { en: 'Income certificate', hi: 'आय प्रमाण पत्र', pa: 'ਆਮਦਨ ਸਰਟੀਫਿਕੇਟ', gu: 'આવકનો દાખલો' },
  caste: { en: 'Caste certificate', hi: 'जाति प्रमाण पत्र', pa: 'ਜਾਤੀ ਸਰਟੀਫਿਕੇਟ', gu: 'જાતિનો દાખલો' },
  ration: { en: 'Ration card', hi: 'राशन कार्ड', pa: 'ਰਾਸ਼ਨ ਕਾਰਡ', gu: 'રેશન કાર્ડ' },
  land: { en: 'Land record', hi: 'भूमि अभिलेख', pa: 'ਜ਼ਮੀਨ ਦਾ ਰਿਕਾਰਡ', gu: 'જમીનનો રેકર્ડ' },
  bank: { en: 'Bank passbook', hi: 'बैंक पासबुक', pa: 'ਬੈਂਕ ਪਾਸਬੁੱਕ', gu: 'બેંક પાસબુક' },
  birth: { en: 'Birth certificate', hi: 'जन्म प्रमाण पत्र', pa: 'ਜਨਮ ਸਰਟੀਫਿਕੇਟ', gu: 'જન્મ પ્રમાણપત્ર' },
  marksheet: { en: 'Marksheet', hi: 'अंक पत्र', pa: 'ਅੰਕ ਪੱਤਰ', gu: 'માર્કશીટ' },
  unknown: { en: 'Unrecognised document', hi: 'अपहचाना दस्तावेज़', pa: 'ਅਣਪਛਾਤਾ ਦਸਤਾਵੇਜ਼', gu: 'અજાણ્યો દસ્તાવેજ' },
};

export const DOC_ICONS: Record<DocType, string> = {
  aadhaar: '🪪', pan: '💳', income: '💰', caste: '📜', ration: '🍚', land: '🌾', bank: '🏦',
  birth: '👶', marksheet: '🎓', unknown: '📄',
};

export const docName = (d: DocType, lang: Language) => (DOC_NAMES[d] ?? DOC_NAMES.unknown)[lang];

/** The name as used inside a sentence ("a bank passbook", but "an Aadhaar card"). */
export function docNameInSentence(d: DocType, lang: Language, article = false): string {
  const name = docName(d, lang);
  if (lang !== 'en') return name;
  const word = /^(Aadhaar|PAN)/.test(name) ? name : name.charAt(0).toLowerCase() + name.slice(1);
  return article ? `${/^[aeiou]/i.test(word) ? 'an' : 'a'} ${word}` : word;
}

const fill = (s: string, vars: Record<string, string>) => s.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');

const VERDICT_TEXT: Record<DocCheck['verdict'] | 'attention' | 'aadhaarBack', L> = {
  aadhaarBack: {
    en: 'This looks like the back of the Aadhaar card. Please upload the front (with the photo), or both sides in one PDF.',
    hi: 'यह आधार कार्ड का पिछला हिस्सा लगता है। कृपया सामने का हिस्सा (फ़ोटो वाला) या दोनों तरफ़ एक PDF में अपलोड करें।',
    pa: 'ਇਹ ਆਧਾਰ ਕਾਰਡ ਦਾ ਪਿਛਲਾ ਪਾਸਾ ਲੱਗਦਾ ਹੈ। ਕਿਰਪਾ ਕਰਕੇ ਅਗਲਾ ਪਾਸਾ (ਫ਼ੋਟੋ ਵਾਲਾ) ਜਾਂ ਦੋਵੇਂ ਪਾਸੇ ਇੱਕ PDF ਵਿੱਚ ਅਪਲੋਡ ਕਰੋ।',
    gu: 'આ આધાર કાર્ડની પાછળની બાજુ લાગે છે. કૃપા કરીને આગળની બાજુ (ફોટાવાળી) અથવા બંને બાજુ એક PDF માં અપલોડ કરો.',
  },
  ok: { en: '{doc} is verified.', hi: '{doc} सही है।', pa: '{doc} ਸਹੀ ਹੈ।', gu: '{doc} સાચો છે.' },
  attention: {
    en: 'This is the right document, but please check the details below.',
    hi: 'यह सही दस्तावेज़ है, पर कृपया नीचे की जानकारी जाँच लें।',
    pa: 'ਇਹ ਸਹੀ ਦਸਤਾਵੇਜ਼ ਹੈ, ਪਰ ਕਿਰਪਾ ਕਰਕੇ ਹੇਠਾਂ ਦੀ ਜਾਣਕਾਰੀ ਜਾਂਚ ਲਓ।',
    gu: 'આ સાચો દસ્તાવેજ છે, પણ કૃપા કરીને નીચેની વિગતો તપાસો.',
  },
  blurry: {
    en: 'This photo is too blurry to read. Hold the phone still, tap the screen on the document to focus, and take it again.',
    hi: 'यह फ़ोटो बहुत धुंधली है। फ़ोन स्थिर रखें, स्क्रीन पर दस्तावेज़ को छूकर फ़ोकस करें और फिर से फ़ोटो लें।',
    pa: 'ਇਹ ਫ਼ੋਟੋ ਬਹੁਤ ਧੁੰਦਲੀ ਹੈ। ਫ਼ੋਨ ਸਥਿਰ ਰੱਖੋ, ਸਕਰੀਨ ’ਤੇ ਦਸਤਾਵੇਜ਼ ਨੂੰ ਛੂਹ ਕੇ ਫ਼ੋਕਸ ਕਰੋ ਅਤੇ ਮੁੜ ਫ਼ੋਟੋ ਲਓ।',
    gu: 'આ ફોટો બહુ ઝાંખો છે. ફોન સ્થિર રાખો, સ્ક્રીન પર દસ્તાવેજને અડીને ફોકસ કરો અને ફરી ફોટો લો.',
  },
  dark: {
    en: 'This photo is too dark to read. Take it in daylight or near a bright light, without your shadow on it.',
    hi: 'यह फ़ोटो बहुत अंधेरी है। दिन की रोशनी में या तेज़ रोशनी के पास फ़ोटो लें, दस्तावेज़ पर अपनी परछाई न पड़ने दें।',
    pa: 'ਇਹ ਫ਼ੋਟੋ ਬਹੁਤ ਹਨੇਰੀ ਹੈ। ਦਿਨ ਦੀ ਰੋਸ਼ਨੀ ਵਿੱਚ ਜਾਂ ਤੇਜ਼ ਰੋਸ਼ਨੀ ਨੇੜੇ ਫ਼ੋਟੋ ਲਓ, ਦਸਤਾਵੇਜ਼ ’ਤੇ ਆਪਣਾ ਪਰਛਾਵਾਂ ਨਾ ਪੈਣ ਦਿਓ।',
    gu: 'આ ફોટો બહુ અંધારો છે. દિવસના પ્રકાશમાં કે તેજ પ્રકાશ પાસે ફોટો લો, દસ્તાવેજ પર તમારો પડછાયો ન પડે.',
  },
  locked_pdf: {
    en: 'This PDF is locked. Enter its password. For e-Aadhaar it is the first 4 letters of your name in CAPITALS and your year of birth, e.g. RAVI1990.',
    hi: 'यह PDF लॉक है। इसका पासवर्ड डालें। ई-आधार के लिए यह आपके नाम के पहले 4 अक्षर अंग्रेज़ी के बड़े अक्षरों में और जन्म का वर्ष है, जैसे RAVI1990।',
    pa: 'ਇਹ PDF ਲਾਕ ਹੈ। ਇਸ ਦਾ ਪਾਸਵਰਡ ਪਾਓ। ਈ-ਆਧਾਰ ਲਈ ਇਹ ਤੁਹਾਡੇ ਨਾਮ ਦੇ ਪਹਿਲੇ 4 ਅੱਖਰ ਅੰਗਰੇਜ਼ੀ ਦੇ ਵੱਡੇ ਅੱਖਰਾਂ ਵਿੱਚ ਅਤੇ ਜਨਮ ਦਾ ਸਾਲ ਹੈ, ਜਿਵੇਂ RAVI1990।',
    gu: 'આ PDF લૉક છે. તેનો પાસવર્ડ નાખો. ઈ-આધાર માટે તે તમારા નામના પહેલા 4 અક્ષર અંગ્રેજી કેપિટલમાં અને જન્મ વર્ષ છે, જેમ કે RAVI1990.',
  },
  incomplete: {
    en: 'Some details on this {doc} could not be read. Take a clear photo of the whole document.',
    hi: 'इस {doc} की कुछ जानकारी पढ़ी नहीं जा सकी। पूरे दस्तावेज़ की साफ़ फ़ोटो लें।',
    pa: 'ਇਸ {doc} ਦੀ ਕੁਝ ਜਾਣਕਾਰੀ ਪੜ੍ਹੀ ਨਹੀਂ ਜਾ ਸਕੀ। ਪੂਰੇ ਦਸਤਾਵੇਜ਼ ਦੀ ਸਾਫ਼ ਫ਼ੋਟੋ ਲਓ।',
    gu: 'આ {doc} ની કેટલીક વિગતો વાંચી શકાઈ નહીં. આખા દસ્તાવેજનો સ્પષ્ટ ફોટો લો.',
  },
  wrong_document: {
    en: 'This looks like {aFound}, not {aDoc}. Please upload the {doc}.',
    hi: 'यह {found} लगता है, {doc} नहीं। कृपया {doc} अपलोड करें।',
    pa: 'ਇਹ {found} ਲੱਗਦਾ ਹੈ, {doc} ਨਹੀਂ। ਕਿਰਪਾ ਕਰਕੇ {doc} ਅਪਲੋਡ ਕਰੋ।',
    gu: 'આ {found} લાગે છે, {doc} નહીં. કૃપા કરીને {doc} અપલોડ કરો.',
  },
  not_needed: {
    en: '{found} is not needed for this scheme.', hi: 'इस योजना के लिए {found} की ज़रूरत नहीं है।',
    pa: 'ਇਸ ਯੋਜਨਾ ਲਈ {found} ਦੀ ਲੋੜ ਨਹੀਂ ਹੈ।', gu: 'આ યોજના માટે {found} ની જરૂર નથી.',
  },
  unreadable: {
    en: 'I could not read this {doc}. Please take a clear, straight photo in good light, or upload the PDF.',
    hi: 'यह {doc} पढ़ा नहीं जा सका। अच्छी रोशनी में साफ़, सीधी फ़ोटो लें या PDF अपलोड करें।',
    pa: 'ਇਹ {doc} ਪੜ੍ਹਿਆ ਨਹੀਂ ਜਾ ਸਕਿਆ। ਚੰਗੀ ਰੋਸ਼ਨੀ ਵਿੱਚ ਸਾਫ਼, ਸਿੱਧੀ ਫ਼ੋਟੋ ਲਓ ਜਾਂ PDF ਅਪਲੋਡ ਕਰੋ।',
    gu: 'આ {doc} વાંચી શકાયો નહીં. સારા પ્રકાશમાં સ્પષ્ટ, સીધો ફોટો લો અથવા PDF અપલોડ કરો.',
  },
  invalid_aadhaar: {
    en: 'The 12-digit number on this card is not a valid Aadhaar number. Please check the card.',
    hi: 'इस कार्ड पर 12 अंकों की संख्या मान्य आधार संख्या नहीं है। कृपया कार्ड जाँचें।',
    pa: 'ਇਸ ਕਾਰਡ ’ਤੇ 12 ਅੰਕਾਂ ਵਾਲਾ ਨੰਬਰ ਸਹੀ ਆਧਾਰ ਨੰਬਰ ਨਹੀਂ ਹੈ। ਕਿਰਪਾ ਕਰਕੇ ਕਾਰਡ ਜਾਂਚੋ।',
    gu: 'આ કાર્ડ પરનો 12 અંકનો નંબર માન્ય આધાર નંબર નથી. કૃપા કરીને કાર્ડ તપાસો.',
  },
};

/** One sentence explaining a check result, used on screen and spoken by the avatar. */
export function verdictMessage(res: DocCheck, expected: DocType, lang: Language): string {
  const backOnly = res.verdict === 'incomplete' && res.doc_type === 'aadhaar' && res.template?.missing.includes('name')
    && Boolean(res.fields?.father || res.fields?.state);  // address side read, photo side missing
  const key = backOnly ? 'aadhaarBack' : res.verdict === 'ok' && res.status === 'attention' ? 'attention' : res.verdict;
  const text = fill(VERDICT_TEXT[key][lang], {
    doc: docNameInSentence(expected, lang), found: docNameInSentence(res.doc_type, lang),
    aDoc: docNameInSentence(expected, lang, true), aFound: docNameInSentence(res.doc_type, lang, true),
  });
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const DETAIL_NAMES: Record<string, L> = {
  name: { en: 'name', hi: 'नाम', pa: 'ਨਾਮ', gu: 'નામ' },
  father: { en: "father's or husband's name", hi: 'पिता या पति का नाम', pa: 'ਪਿਤਾ ਜਾਂ ਪਤੀ ਦਾ ਨਾਮ', gu: 'પિતા કે પતિનું નામ' },
  birth: { en: 'date of birth', hi: 'जन्म तिथि', pa: 'ਜਨਮ ਮਿਤੀ', gu: 'જન્મ તારીખ' },
  age: { en: 'age', hi: 'उम्र', pa: 'ਉਮਰ', gu: 'ઉંમર' },
  gender: { en: 'gender', hi: 'लिंग', pa: 'ਲਿੰਗ', gu: 'લિંગ' },
  state: { en: 'state', hi: 'राज्य', pa: 'ਰਾਜ', gu: 'રાજ્ય' },
  aadhaar: { en: 'Aadhaar number', hi: 'आधार संख्या', pa: 'ਆਧਾਰ ਨੰਬਰ', gu: 'આધાર નંબર' },
  pan: { en: 'PAN number', hi: 'पैन संख्या', pa: 'ਪੈਨ ਨੰਬਰ', gu: 'પાન નંબર' },
  account: { en: 'account number', hi: 'खाता संख्या', pa: 'ਖਾਤਾ ਨੰਬਰ', gu: 'ખાતા નંબર' },
  ifsc: { en: 'IFSC code', hi: 'IFSC कोड', pa: 'IFSC ਕੋਡ', gu: 'IFSC કોડ' },
  address: { en: 'address', hi: 'पता', pa: 'ਪਤਾ', gu: 'સરનામું' },
  income: { en: 'income amount', hi: 'आय की राशि', pa: 'ਆਮਦਨ ਦੀ ਰਕਮ', gu: 'આવકની રકમ' },
  caste: { en: 'caste category', hi: 'जाति वर्ग', pa: 'ਜਾਤੀ ਵਰਗ', gu: 'જાતિ વર્ગ' },
  card_number: { en: 'card number', hi: 'कार्ड संख्या', pa: 'ਕਾਰਡ ਨੰਬਰ', gu: 'કાર્ડ નંબર' },
  plot: { en: 'khasra / plot number', hi: 'खसरा / प्लॉट संख्या', pa: 'ਖਸਰਾ / ਪਲਾਟ ਨੰਬਰ', gu: 'ખસરા / પ્લોટ નંબર' },
  roll: { en: 'roll number', hi: 'रोल नंबर', pa: 'ਰੋਲ ਨੰਬਰ', gu: 'રોલ નંબર' },
};

const CHECK_TEXT = {
  templateOk: { en: 'Matches the usual {doc} format.', hi: 'सामान्य {doc} के प्रारूप से मेल खाता है।', pa: 'ਆਮ {doc} ਦੇ ਰੂਪ ਨਾਲ ਮੇਲ ਖਾਂਦਾ ਹੈ।', gu: 'સામાન્ય {doc} ના સ્વરૂપ સાથે મેળ ખાય છે.' },
  templateMissing: { en: 'Not found on this {doc}: {fields}.', hi: 'इस {doc} पर नहीं मिला: {fields}।', pa: 'ਇਸ {doc} ’ਤੇ ਨਹੀਂ ਮਿਲਿਆ: {fields}।', gu: 'આ {doc} પર મળ્યું નહીં: {fields}.' },
  matchProfile: { en: '{field} matches your profile.', hi: '{field} आपकी प्रोफ़ाइल से मेल खाता है।', pa: '{field} ਤੁਹਾਡੀ ਪ੍ਰੋਫਾਈਲ ਨਾਲ ਮੇਲ ਖਾਂਦਾ ਹੈ।', gu: '{field} તમારી પ્રોફાઇલ સાથે મેળ ખાય છે.' },
  mismatchProfile: {
    en: '{field} differs from your profile: “{value}” here, “{other}” in your profile.',
    hi: '{field} आपकी प्रोफ़ाइल से अलग है: यहाँ “{value}”, प्रोफ़ाइल में “{other}”।',
    pa: '{field} ਤੁਹਾਡੀ ਪ੍ਰੋਫਾਈਲ ਤੋਂ ਵੱਖਰਾ ਹੈ: ਇੱਥੇ “{value}”, ਪ੍ਰੋਫਾਈਲ ਵਿੱਚ “{other}”।',
    gu: '{field} તમારી પ્રોફાઇલથી અલગ છે: અહીં “{value}”, પ્રોફાઇલમાં “{other}”.',
  },
  matchDoc: { en: '{field} matches your {doc}.', hi: '{field} आपके {doc} से मेल खाता है।', pa: '{field} ਤੁਹਾਡੇ {doc} ਨਾਲ ਮੇਲ ਖਾਂਦਾ ਹੈ।', gu: '{field} તમારા {doc} સાથે મેળ ખાય છે.' },
  mismatchDoc: {
    en: '{field} differs from your {doc}: “{value}” here, “{other}” there.',
    hi: '{field} आपके {doc} से अलग है: यहाँ “{value}”, वहाँ “{other}”।',
    pa: '{field} ਤੁਹਾਡੇ {doc} ਤੋਂ ਵੱਖਰਾ ਹੈ: ਇੱਥੇ “{value}”, ਉੱਥੇ “{other}”।',
    gu: '{field} તમારા {doc} થી અલગ છે: અહીં “{value}”, ત્યાં “{other}”.',
  },
  partial: {
    en: '{field} partly matches: “{value}” / “{other}”.', hi: '{field} आंशिक रूप से मेल खाता है: “{value}” / “{other}”।',
    pa: '{field} ਅੰਸ਼ਕ ਤੌਰ ’ਤੇ ਮੇਲ ਖਾਂਦਾ ਹੈ: “{value}” / “{other}”।', gu: '{field} આંશિક રીતે મેળ ખાય છે: “{value}” / “{other}”.',
  },
} satisfies Record<string, L>;

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const shown = (field: string, v: string | number, lang: Language) =>
  field === 'birth' && /^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? String(v).split('-').reverse().join('/')
    : field === 'gender' ? optionLabel(String(v), lang) : String(v);

/** "Matches the usual Aadhaar card format." / "Not found on this PAN card: date of birth." */
export function templateMessage(res: DocCheck, lang: Language): string | null {
  if (res.doc_type === 'unknown' || !res.template) return null;
  const doc = docNameInSentence(res.doc_type, lang);
  if (res.template.matched) return fill(CHECK_TEXT.templateOk[lang], { doc });
  const fields = res.template.missing.map(f => (DETAIL_NAMES[f] ?? { en: f, hi: f, pa: f, gu: f })[lang]).join(', ');
  return fill(CHECK_TEXT.templateMissing[lang], { doc, fields });
}

/** One line per comparison with the profile or another document. */
export function checkMessage(c: DocMatch, lang: Language): string {
  const field = capital(DETAIL_NAMES[c.field]?.[lang] ?? c.field);
  const vars = { field, value: shown(c.field, c.value, lang), other: shown(c.field, c.other, lang), doc: c.other_doc ? docNameInSentence(c.other_doc, lang) : '' };
  if (c.status === 'partial') return fill(CHECK_TEXT.partial[lang], vars);
  const key = c.kind === 'profile' ? (c.status === 'match' ? 'matchProfile' : 'mismatchProfile') : (c.status === 'match' ? 'matchDoc' : 'mismatchDoc');
  return fill(CHECK_TEXT[key][lang], vars);
}
