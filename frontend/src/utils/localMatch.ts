import { Language, Scheme, UserProfile } from '../types';
import { loadReference, ReferenceScheme } from '../services/reference';
import { computeInsights } from './insights';
import { docName } from './documents';

const MATCHED_ON_DEVICE: Record<Language, string> = {
  en: 'Matches your age and work (checked on this device). Confirm on the official website.',
  hi: 'आपकी उम्र और काम के अनुसार (इसी फ़ोन पर जाँचा गया)। आधिकारिक वेबसाइट पर पुष्टि करें।',
  pa: 'ਤੁਹਾਡੀ ਉਮਰ ਅਤੇ ਕੰਮ ਅਨੁਸਾਰ (ਇਸੇ ਫ਼ੋਨ ’ਤੇ ਜਾਂਚਿਆ)। ਸਰਕਾਰੀ ਵੈੱਬਸਾਈਟ ’ਤੇ ਪੁਸ਼ਟੀ ਕਰੋ।',
  gu: 'તમારી ઉંમર અને કામ મુજબ (આ જ ફોન પર ચકાસ્યું). સત્તાવાર વેબસાઇટ પર પુષ્ટિ કરો.',
};

const CATEGORY: Record<string, string> = {
  'PM-KISAN': 'Agriculture', PMFBY: 'Agriculture', KCC: 'Agriculture', PMKSY: 'Agriculture', 'PM-KMY': 'Agriculture',
  'AB PM-JAY': 'Health', PMMY: 'Business', 'PM SVANidhi': 'Business', 'PM Vishwakarma': 'Business',
  PMUY: 'Energy', PMMVY: 'Women', SSY: 'Women', 'PMAY-G': 'Housing', 'PMAY-U': 'Housing', NSP: 'Education',
};

function toScheme(s: ReferenceScheme, lang: Language): Scheme {
  return {
    id: s.code,
    code: s.code,
    title: `${lang === 'hi' ? s.hindi_name : s.name} (${s.code})`,
    description: s.facts,
    eligibility: MATCHED_ON_DEVICE[lang],
    benefits: s.facts,
    category: CATEGORY[s.code] ?? 'Default',
    required_documents: s.doc_types.map(d => docName(d, lang)),
    doc_types: s.doc_types,
  };
}

/** Schemes the profile clearly qualifies for, from the cached verified rules: no server needed. */
export async function matchOnDevice(profile: UserProfile, lang: Language): Promise<Scheme[]> {
  const reference = await loadReference();
  const { eligible } = computeInsights(reference, profile);
  const value = (s: ReferenceScheme) => (s.benefit?.kind === 'cover' ? 0 : s.benefit?.amount ?? 0);
  return [...eligible].sort((a, b) => value(b) - value(a)).slice(0, 6).map(s => toScheme(s, lang));
}
