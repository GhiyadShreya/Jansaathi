import { Language } from '../types';

export function questionsFor(age: number | '') {
  const band = age === '' ? 'unknown' : age < 6 ? 'young' : age < 18 ? 'minor' : 'adult';
  const adult = band === 'adult';
  return { marital: adult, student: band !== 'young', employment: adult, govtEmployee: adult,
           ownIncome: adult, guardianNote: band === 'young' || band === 'minor' };
}

export function incomeError(own: string, family: string, askOwn: boolean): 'range' | 'familyBelowOwn' | null {
  const ok = (v: string) => /^\d+$/.test(v) && Number(v) <= 100_000_000;
  if ((askOwn && own !== '' && !ok(own)) || (family !== '' && !ok(family))) return 'range';
  if (askOwn && own !== '' && family !== '' && Number(family) < Number(own)) return 'familyBelowOwn';
  return null;
}

type L = Record<Language, string>;
const t = (en: string, hi: string, pa: string, gu: string): L => ({ en, hi, pa, gu });

export const OPTION_LABELS: Record<string, L> = {
  Male: t('Male', 'पुरुष', 'ਮਰਦ', 'પુરુષ'), Female: t('Female', 'महिला', 'ਔਰਤ', 'સ્ત્રી'),
  Transgender: t('Transgender', 'ट्रांसजेंडर', 'ਟ੍ਰਾਂਸਜੈਂਡਰ', 'ટ્રાન્સજેન્ડર'),
  Single: t('Single', 'अविवाहित', 'ਅਣਵਿਆਹੇ', 'અપરિણીત'), Married: t('Married', 'विवाहित', 'ਵਿਆਹੇ ਹੋਏ', 'પરિણીત'),
  Widowed: t('Widowed', 'विधवा / विधुर', 'ਵਿਧਵਾ / ਰੰਡੇ', 'વિધવા / વિધુર'),
  Divorced: t('Divorced', 'तलाकशुदा', 'ਤਲਾਕਸ਼ੁਦਾ', 'છૂટાછેડા લીધેલ'),
  Urban: t('Urban', 'शहरी', 'ਸ਼ਹਿਰੀ', 'શહેરી'), Rural: t('Rural', 'ग्रामीण', 'ਪੇਂਡੂ', 'ગ્રામીણ'),
  Yes: t('Yes', 'हाँ', 'ਹਾਂ', 'હા'), No: t('No', 'नहीं', 'ਨਹੀਂ', 'ના'),
  Farmer: t('Farmer', 'किसान', 'ਕਿਸਾਨ', 'ખેડૂત'),
  'Daily wage worker': t('Daily wage worker', 'दिहाड़ी मज़दूर', 'ਦਿਹਾੜੀਦਾਰ ਮਜ਼ਦੂਰ', 'રોજમદાર મજૂર'),
  Employed: t('Employed', 'नौकरीपेशा', 'ਨੌਕਰੀਪੇਸ਼ਾ', 'નોકરિયાત'),
  Unemployed: t('Unemployed', 'बेरोज़गार', 'ਬੇਰੁਜ਼ਗਾਰ', 'બેરોજગાર'),
  'Self-Employed/Entrepreneur': t('Self-Employed / Entrepreneur', 'स्वरोज़गार / उद्यमी', 'ਸਵੈ-ਰੁਜ਼ਗਾਰ / ਉੱਦਮੀ', 'સ્વરોજગાર / ઉદ્યોગસાહસિક'),
  General: t('General', 'सामान्य', 'ਜਨਰਲ', 'સામાન્ય'),
  OBC: t('Other Backward Class (OBC)', 'अन्य पिछड़ा वर्ग (OBC)', 'ਹੋਰ ਪਛੜੀਆਂ ਸ਼੍ਰੇਣੀਆਂ (OBC)', 'અન્ય પછાત વર્ગ (OBC)'),
  SC: t('Scheduled Caste (SC)', 'अनुसूचित जाति (SC)', 'ਅਨੁਸੂਚਿਤ ਜਾਤੀ (SC)', 'અનુસૂચિત જાતિ (SC)'),
  ST: t('Scheduled Tribe (ST)', 'अनुसूचित जनजाति (ST)', 'ਅਨੁਸੂਚਿਤ ਜਨਜਾਤੀ (ST)', 'અનુસૂચિત જનજાતિ (ST)'),
  PVTG: t('Particularly Vulnerable Tribal Group (PVTG)', 'विशेष रूप से कमज़ोर जनजातीय समूह (PVTG)', 'ਵਿਸ਼ੇਸ਼ ਤੌਰ ’ਤੇ ਕਮਜ਼ੋਰ ਕਬਾਇਲੀ ਸਮੂਹ (PVTG)', 'ખાસ કરીને નબળા આદિજાતિ જૂથ (PVTG)'),
  DNT: t('De-notified, Nomadic and Semi-Nomadic Tribes (DNT)', 'विमुक्त, घुमंतू और अर्ध-घुमंतू जनजातियाँ (DNT)', 'ਵਿਮੁਕਤ, ਘੁਮੰਤੂ ਅਤੇ ਅਰਧ-ਘੁਮੰਤੂ ਜਨਜਾਤੀਆਂ (DNT)', 'વિમુક્ત, વિચરતી અને અર્ધ-વિચરતી જાતિઓ (DNT)'),
  EWS: t('Economically Weaker Section (EWS)', 'आर्थिक रूप से कमज़ोर वर्ग (EWS)', 'ਆਰਥਿਕ ਤੌਰ ’ਤੇ ਕਮਜ਼ੋਰ ਵਰਗ (EWS)', 'આર્થિક રીતે નબળો વર્ગ (EWS)'),
};

export const GUARD_TEXT = {
  voice: t('🎤 Fill by talking to Saathi', '🎤 साथी से बात करके भरें', '🎤 ਸਾਥੀ ਨਾਲ ਗੱਲ ਕਰਕੇ ਭਰੋ', '🎤 સાથી સાથે વાત કરીને ભરો'),
  years: t('years', 'वर्ष', 'ਸਾਲ', 'વર્ષ'),
  enterHere: t('Enter amount', 'राशि लिखें', 'ਰਕਮ ਲਿਖੋ', 'રકમ લખો'),
  guardian: t('For a child, a parent or guardian should fill this in.', 'बच्चे के लिए यह फ़ॉर्म माता-पिता या अभिभावक भरें।',
              'ਬੱਚੇ ਲਈ ਇਹ ਫ਼ਾਰਮ ਮਾਤਾ-ਪਿਤਾ ਜਾਂ ਸਰਪ੍ਰਸਤ ਭਰਨ।', 'બાળક માટે આ ફોર્મ માતા-પિતા અથવા વાલી ભરે.'),
  range: t('Please enter a yearly amount in rupees, numbers only.', 'कृपया साल भर की राशि रुपयों में, केवल अंकों में लिखें।',
           'ਕਿਰਪਾ ਕਰਕੇ ਸਾਲ ਦੀ ਰਕਮ ਰੁਪਏ ਵਿੱਚ, ਸਿਰਫ਼ ਅੰਕਾਂ ਵਿੱਚ ਲਿਖੋ।', 'કૃપા કરીને વર્ષની રકમ રૂપિયામાં, ફક્ત આંકડામાં લખો.'),
  familyBelowOwn: t("Family income can't be less than your own income.", 'परिवार की आय आपकी अपनी आय से कम नहीं हो सकती।',
                    'ਪਰਿਵਾਰ ਦੀ ਆਮਦਨ ਤੁਹਾਡੀ ਆਪਣੀ ਆਮਦਨ ਤੋਂ ਘੱਟ ਨਹੀਂ ਹੋ ਸਕਦੀ।', 'પરિવારની આવક તમારી પોતાની આવકથી ઓછી ન હોઈ શકે.'),
};

export const optionLabel = (id: string, lang: Language) => OPTION_LABELS[id]?.[lang] ?? id;
