import { Language, Scheme, UserProfile } from '../types';
import type { DocType } from '../services/api';
import type { GuideStep } from '../hooks/useGuide';
import { docNameInSentence } from './documents';

type L = Record<Language, string>;

const fill = (s: string, vars: Record<string, string | number>) =>
  s.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? '')).replace(/^,\s*/, '');

const AND: L = { en: 'and', hi: 'और', pa: 'ਅਤੇ', gu: 'અને' };

export function joinList(items: string[], lang: Language): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} ${AND[lang]} ${items[items.length - 1]}`;
}

/** "Pradhan Mantri Kisan Samman Nidhi (PM-KISAN)" -> "Pradhan Mantri Kisan Samman Nidhi" */
const spokenTitle = (title: string) => title.replace(/\s*\([^)]*\)\s*$/, '').trim();

const firstSentence = (text: string) => (text.match(/^.*?[.!?।](\s|$)/)?.[0] ?? text).trim();

function schemeDocs(schemes: Scheme[]): DocType[] {
  return [...new Set(schemes.flatMap(s => (s.doc_types ?? []) as DocType[]))];
}

const T = {
  homeIntro: {
    en: '{name}, I found {n} schemes that may suit you. Here they are, one line each.',
    hi: '{name}, मुझे आपके लिए {n} योजनाएँ मिली हैं। हर एक के बारे में एक पंक्ति में बताती हूँ।',
    pa: '{name}, ਮੈਨੂੰ ਤੁਹਾਡੇ ਲਈ {n} ਯੋਜਨਾਵਾਂ ਮਿਲੀਆਂ ਹਨ। ਹਰ ਇੱਕ ਬਾਰੇ ਇੱਕ ਲਾਈਨ ਵਿੱਚ ਦੱਸਦੀ ਹਾਂ।',
    gu: '{name}, મને તમારા માટે {n} યોજનાઓ મળી છે. દરેક વિશે એક લીટીમાં કહું છું.',
  },
  homeNone: {
    en: "I couldn't find schemes for you yet. Fill in your profile and I will look again.",
    hi: 'अभी आपके लिए योजनाएँ नहीं मिलीं। अपनी प्रोफ़ाइल भरिए, मैं फिर से खोजूँगी।',
    pa: 'ਅਜੇ ਤੁਹਾਡੇ ਲਈ ਯੋਜਨਾਵਾਂ ਨਹੀਂ ਮਿਲੀਆਂ। ਆਪਣੀ ਪ੍ਰੋਫਾਈਲ ਭਰੋ, ਮੈਂ ਫਿਰ ਲੱਭਾਂਗੀ।',
    gu: 'હજુ તમારા માટે યોજનાઓ મળી નથી. તમારી પ્રોફાઇલ ભરો, હું ફરી શોધીશ.',
  },
  homeOutro: {
    en: 'To hear more about any scheme, tap its Explain button. You can also ask me anything in the Ask tab.',
    hi: 'किसी योजना के बारे में और सुनने के लिए उसका समझाएँ बटन दबाइए। आप पूछें टैब में मुझसे कुछ भी पूछ सकते हैं।',
    pa: 'ਕਿਸੇ ਯੋਜਨਾ ਬਾਰੇ ਹੋਰ ਸੁਣਨ ਲਈ ਉਸ ਦਾ ਸਮਝਾਓ ਬਟਨ ਦਬਾਓ। ਤੁਸੀਂ ਪੁੱਛੋ ਟੈਬ ਵਿੱਚ ਮੈਨੂੰ ਕੁਝ ਵੀ ਪੁੱਛ ਸਕਦੇ ਹੋ।',
    gu: 'કોઈ યોજના વિશે વધુ સાંભળવા તેનું સમજાવો બટન દબાવો. તમે પૂછો ટેબમાં મને કંઈ પણ પૂછી શકો છો.',
  },
  homeMoney: {
    en: 'You may be missing {amount} a year. The money card below shows how to get it.',
    hi: 'आपको शायद हर साल {amount} नहीं मिल रहे। नीचे पैसे वाला कार्ड बताता है कि इन्हें कैसे पाएँ।',
    pa: 'ਸ਼ਾਇਦ ਤੁਹਾਨੂੰ ਹਰ ਸਾਲ {amount} ਨਹੀਂ ਮਿਲ ਰਹੇ। ਹੇਠਾਂ ਪੈਸੇ ਵਾਲਾ ਕਾਰਡ ਦੱਸਦਾ ਹੈ ਕਿ ਇਹ ਕਿਵੇਂ ਲੈਣੇ ਹਨ।',
    gu: 'કદાચ તમને દર વર્ષે {amount} મળતા નથી. નીચે પૈસાનું કાર્ડ બતાવે છે કે તે કેવી રીતે મેળવવા.',
  },
  profileDocs: {
    en: 'For your schemes, keep these documents ready: {docs}. Add the ones you have in the Documents section below, then check them in the Verify tab.',
    hi: 'आपकी योजनाओं के लिए ये दस्तावेज़ तैयार रखें: {docs}। जो आपके पास हैं, उन्हें नीचे दस्तावेज़ वाले हिस्से में जोड़ें, फिर सत्यापित टैब में उनकी जाँच करें।',
    pa: 'ਤੁਹਾਡੀਆਂ ਯੋਜਨਾਵਾਂ ਲਈ ਇਹ ਦਸਤਾਵੇਜ਼ ਤਿਆਰ ਰੱਖੋ: {docs}। ਜੋ ਤੁਹਾਡੇ ਕੋਲ ਹਨ, ਉਹ ਹੇਠਾਂ ਦਸਤਾਵੇਜ਼ ਵਾਲੇ ਹਿੱਸੇ ਵਿੱਚ ਜੋੜੋ, ਫਿਰ ਤਸਦੀਕ ਟੈਬ ਵਿੱਚ ਉਹਨਾਂ ਦੀ ਜਾਂਚ ਕਰੋ।',
    gu: 'તમારી યોજનાઓ માટે આ દસ્તાવેજો તૈયાર રાખો: {docs}. જે તમારી પાસે છે તે નીચે દસ્તાવેજ વિભાગમાં ઉમેરો, પછી ચકાસો ટેબમાં તેની ચકાસણી કરો.',
  },
  profileNone: {
    en: 'Here you can check and change your details. Add your documents in the Documents section below.',
    hi: 'यहाँ आप अपनी जानकारी देख और बदल सकते हैं। नीचे दस्तावेज़ वाले हिस्से में अपने दस्तावेज़ जोड़ें।',
    pa: 'ਇੱਥੇ ਤੁਸੀਂ ਆਪਣੀ ਜਾਣਕਾਰੀ ਵੇਖ ਅਤੇ ਬਦਲ ਸਕਦੇ ਹੋ। ਹੇਠਾਂ ਦਸਤਾਵੇਜ਼ ਵਾਲੇ ਹਿੱਸੇ ਵਿੱਚ ਆਪਣੇ ਦਸਤਾਵੇਜ਼ ਜੋੜੋ।',
    gu: 'અહીં તમે તમારી માહિતી જોઈ અને બદલી શકો છો. નીચે દસ્તાવેજ વિભાગમાં તમારા દસ્તાવેજો ઉમેરો.',
  },
  chatType: {
    en: 'You can type your question in this box.', hi: 'आप इस बॉक्स में अपना सवाल लिख सकते हैं।',
    pa: 'ਤੁਸੀਂ ਇਸ ਬਾਕਸ ਵਿੱਚ ਆਪਣਾ ਸਵਾਲ ਲਿਖ ਸਕਦੇ ਹੋ।', gu: 'તમે આ બોક્સમાં તમારો પ્રશ્ન લખી શકો છો.',
  },
  chatMic: {
    en: 'Or press this highlighted microphone button and ask me by voice.',
    hi: 'या इस चमकते माइक बटन को दबाकर बोलकर पूछिए।',
    pa: 'ਜਾਂ ਇਸ ਚਮਕਦੇ ਮਾਈਕ ਬਟਨ ਨੂੰ ਦਬਾ ਕੇ ਬੋਲ ਕੇ ਪੁੱਛੋ।',
    gu: 'અથવા આ ચમકતું માઇક બટન દબાવીને બોલીને પૂછો.',
  },
  chatAnswer: {
    en: 'I will answer in your language.', hi: 'मैं आपकी भाषा में जवाब दूँगी।',
    pa: 'ਮੈਂ ਤੁਹਾਡੀ ਭਾਸ਼ਾ ਵਿੱਚ ਜਵਾਬ ਦਿਆਂਗੀ।', gu: 'હું તમારી ભાષામાં જવાબ આપીશ.',
  },
  verifyIntro: {
    en: "Let's check your documents. These schemes may suit you: {list}.",
    hi: 'चलिए आपके दस्तावेज़ जाँचते हैं। ये योजनाएँ आपके लिए हो सकती हैं: {list}।',
    pa: 'ਚਲੋ ਤੁਹਾਡੇ ਦਸਤਾਵੇਜ਼ ਜਾਂਚੀਏ। ਇਹ ਯੋਜਨਾਵਾਂ ਤੁਹਾਡੇ ਲਈ ਹੋ ਸਕਦੀਆਂ ਹਨ: {list}।',
    gu: 'ચાલો તમારા દસ્તાવેજો ચકાસીએ. આ યોજનાઓ તમારા માટે હોઈ શકે: {list}.',
  },
  verifyIntroPlain: {
    en: "Let's check your documents.", hi: 'चलिए आपके दस्तावेज़ जाँचते हैं।',
    pa: 'ਚਲੋ ਤੁਹਾਡੇ ਦਸਤਾਵੇਜ਼ ਜਾਂਚੀਏ।', gu: 'ચાલો તમારા દસ્તાવેજો ચકાસીએ.',
  },
  verifyChoose: {
    en: 'Choose a scheme here, and I will tell you which documents to upload.',
    hi: 'यहाँ एक योजना चुनिए, फिर मैं बताऊँगी कि कौन से दस्तावेज़ अपलोड करने हैं।',
    pa: 'ਇੱਥੇ ਇੱਕ ਯੋਜਨਾ ਚੁਣੋ, ਫਿਰ ਮੈਂ ਦੱਸਾਂਗੀ ਕਿ ਕਿਹੜੇ ਦਸਤਾਵੇਜ਼ ਅਪਲੋਡ ਕਰਨੇ ਹਨ।',
    gu: 'અહીં એક યોજના પસંદ કરો, પછી હું કહીશ કે કયા દસ્તાવેજ અપલોડ કરવાના છે.',
  },
  verifyNeeds: {
    en: 'For {scheme} you need {n} documents: {docs}.', hi: '{scheme} के लिए {n} दस्तावेज़ चाहिए: {docs}।',
    pa: '{scheme} ਲਈ {n} ਦਸਤਾਵੇਜ਼ ਚਾਹੀਦੇ ਹਨ: {docs}।', gu: '{scheme} માટે {n} દસ્તાવેજ જોઈએ: {docs}.',
  },
  verifyNeedsOne: {
    en: 'For {scheme} you need one document: {docs}.', hi: '{scheme} के लिए एक दस्तावेज़ चाहिए: {docs}।',
    pa: '{scheme} ਲਈ ਇੱਕ ਦਸਤਾਵੇਜ਼ ਚਾਹੀਦਾ ਹੈ: {docs}।', gu: '{scheme} માટે એક દસ્તાવેજ જોઈએ: {docs}.',
  },
  verifyFirst: {
    en: "Let's start with the {doc}. Press the green Scan button to take its photo with the camera, I will guide you. If you already have a photo or PDF, press Upload.",
    hi: 'पहले {doc} से शुरू करते हैं। कैमरे से फ़ोटो लेने के लिए हरा स्कैन बटन दबाएँ, मैं बताती जाऊँगी। अगर पहले से फ़ोटो या PDF है, तो अपलोड दबाएँ।',
    pa: 'ਪਹਿਲਾਂ {doc} ਨਾਲ ਸ਼ੁਰੂ ਕਰਦੇ ਹਾਂ। ਕੈਮਰੇ ਨਾਲ ਫ਼ੋਟੋ ਲੈਣ ਲਈ ਹਰਾ ਸਕੈਨ ਬਟਨ ਦਬਾਓ, ਮੈਂ ਦੱਸਦੀ ਜਾਵਾਂਗੀ। ਜੇ ਪਹਿਲਾਂ ਤੋਂ ਫ਼ੋਟੋ ਜਾਂ PDF ਹੈ, ਤਾਂ ਅਪਲੋਡ ਦਬਾਓ।',
    gu: 'પહેલા {doc} થી શરૂ કરીએ. કેમેરાથી ફોટો લેવા લીલું સ્કેન બટન દબાવો, હું સમજાવતી જઈશ. જો પહેલેથી ફોટો કે PDF હોય, તો અપલોડ દબાવો.',
  },
  verifyNext: {
    en: 'Next, upload the {doc}.', hi: 'अब {doc} अपलोड करें।', pa: 'ਹੁਣ {doc} ਅਪਲੋਡ ਕਰੋ।', gu: 'હવે {doc} અપલોડ કરો.',
  },
  who: { en: 'Who can apply', hi: 'कौन आवेदन कर सकता है', pa: 'ਕੌਣ ਅਰਜ਼ੀ ਦੇ ਸਕਦਾ ਹੈ', gu: 'કોણ અરજી કરી શકે' },
  gets: { en: 'What you get', hi: 'क्या मिलेगा', pa: 'ਕੀ ਮਿਲੇਗਾ', gu: 'શું મળશે' },
  docs: { en: 'Documents needed', hi: 'ज़रूरी दस्तावेज़', pa: 'ਲੋੜੀਂਦੇ ਦਸਤਾਵੇਜ਼', gu: 'જરૂરી દસ્તાવેજ' },
} satisfies Record<string, L>;

export const EXPLAIN_LABEL: L = { en: 'Explain', hi: 'समझाएँ', pa: 'ਸਮਝਾਓ', gu: 'સમજાવો' };

/** `missingYearly`: rupees a year from schemes the user qualifies for but hasn't claimed (formatted). */
export function homeGuide(schemes: Scheme[], profile: UserProfile, lang: Language, missingYearly?: string): GuideStep[] {
  if (schemes.length === 0) return [{ text: T.homeNone[lang] }];
  return [
    { text: fill(T.homeIntro[lang], { name: profile.name, n: schemes.length }), mood: 'happy' },
    ...schemes.map(s => ({ text: `${spokenTitle(s.title)}. ${firstSentence(s.description)}`, highlight: `scheme:${s.id}` })),
    ...(missingYearly ? [{ text: fill(T.homeMoney[lang], { amount: missingYearly }), highlight: 'insights' }] : []),
    { text: T.homeOutro[lang], highlight: 'explain' },
  ];
}

export function profileGuide(schemes: Scheme[], lang: Language): GuideStep[] {
  const docs = schemeDocs(schemes);
  if (docs.length === 0) return [{ text: T.profileNone[lang], highlight: 'profile-docs' }];
  return [{ text: fill(T.profileDocs[lang], { docs: joinList(docs.map(d => docNameInSentence(d, lang)), lang) }), highlight: 'profile-docs' }];
}

export function chatGuide(lang: Language): GuideStep[] {
  return [
    { text: T.chatType[lang], highlight: 'chat-input' },
    { text: T.chatMic[lang], highlight: 'chat-mic' },
    { text: T.chatAnswer[lang] },
  ];
}

export function verifyGuide(schemes: Scheme[], lang: Language): GuideStep[] {
  const names = schemes.filter(s => s.doc_types?.length).map(s => spokenTitle(s.title));
  return [
    { text: names.length ? fill(T.verifyIntro[lang], { list: joinList(names, lang) }) : T.verifyIntroPlain[lang] },
    { text: T.verifyChoose[lang], highlight: 'verify-scheme' },
  ];
}

export function verifyDocsGuide(schemeName: string, docs: DocType[], lang: Language): GuideStep[] {
  if (docs.length === 0) return [];
  return [
    { text: fill((docs.length === 1 ? T.verifyNeedsOne : T.verifyNeeds)[lang], { scheme: spokenTitle(schemeName), n: docs.length, docs: joinList(docs.map(d => docNameInSentence(d, lang)), lang) }) },
    { text: fill(T.verifyFirst[lang], { doc: docNameInSentence(docs[0], lang) }), highlight: `doc:${docs[0]}` },
  ];
}

export const verifyNextText = (doc: DocType, lang: Language) => fill(T.verifyNext[lang], { doc: docNameInSentence(doc, lang) });

/** The full spoken explanation behind a scheme's Explain button. */
export function explainScheme(s: Scheme, lang: Language): string {
  const stop = lang === 'hi' || lang === 'pa' ? '।' : '.';
  const end = (t: string) => (/[.!?।]$/.test(t.trim()) ? t.trim() : `${t.trim()}${stop}`);
  const parts = [end(spokenTitle(s.title)), end(s.description)];
  if (s.eligibility) parts.push(end(`${T.who[lang]}: ${s.eligibility}`));
  if (s.benefits) parts.push(end(`${T.gets[lang]}: ${s.benefits}`));
  const docs = (s.doc_types ?? []) as DocType[];
  if (docs.length) parts.push(end(`${T.docs[lang]}: ${joinList(docs.map(d => docNameInSentence(d, lang)), lang)}`));
  return parts.join(' ');
}
