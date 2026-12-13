import { Language } from '../types';
import type { DocCheck, DocType } from '../services/api';

type L = Record<Language, string>;

export const DOC_NAMES: Record<DocType, L> = {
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

const VERDICT_TEXT: Record<'ok' | 'wrong_document' | 'not_needed' | 'unreadable' | 'invalid_aadhaar', L> = {
  ok: { en: '{doc} is verified.', hi: '{doc} सही है।', pa: '{doc} ਸਹੀ ਹੈ।', gu: '{doc} સાચો છે.' },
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
  const text = fill(VERDICT_TEXT[res.verdict][lang], {
    doc: docNameInSentence(expected, lang), found: docNameInSentence(res.doc_type, lang),
    aDoc: docNameInSentence(expected, lang, true), aFound: docNameInSentence(res.doc_type, lang, true),
  });
  return text.charAt(0).toUpperCase() + text.slice(1);
}
