import React, { useState } from 'react';
import { motion } from 'motion/react';
import { Scheme, Language, UserProfile } from '../types';
import { ExternalLink, CheckCircle2, ChevronDown, Volume2 } from 'lucide-react';
import { DocumentChecklist } from './DocumentChecklist';
import { tr } from '../utils/i18n';
import { speak } from '../services/tts';
import { EXPLAIN_LABEL, explainScheme } from '../utils/guideScripts';
import { Highlight } from './ui/Highlight';
import { useFormFill } from './FormFillModal';
import { isFillable } from '../utils/officialForms';
import { docName } from '../utils/documents';
import { DocType } from '../services/api';

interface SchemeListProps {
  schemes: Scheme[];
  isLoading: boolean;
  language: Language;
  profile: UserProfile;
}

const L = {
  why: { en: 'Why it fits you', hi: 'आपके लिए क्यों', pa: 'ਤੁਹਾਡੇ ਲਈ ਕਿਉਂ', gu: 'તમારા માટે કેમ' },
  confirm: { en: 'Please confirm', hi: 'कृपया पुष्टि करें', pa: 'ਕਿਰਪਾ ਕਰਕੇ ਪੁਸ਼ਟੀ ਕਰੋ', gu: 'કૃપા કરીને ખાતરી કરો' },
  verified: { en: 'Verified', hi: 'जाँचा हुआ', pa: 'ਜਾਂਚਿਆ', gu: 'ચકાસાયેલ' },
  unverified: { en: 'Check official site', hi: 'आधिकारिक साइट देखें', pa: 'ਸਰਕਾਰੀ ਸਾਈਟ ਵੇਖੋ', gu: 'સત્તાવાર સાઇટ જુઓ' },
  unverifiedNote: {
    en: 'From a copy of myScheme (the government scheme portal). Details may have changed: confirm on the official page before applying.',
    hi: 'myScheme (सरकारी योजना पोर्टल) की एक कॉपी से। जानकारी बदल चुकी हो सकती है: आवेदन से पहले आधिकारिक पेज पर पुष्टि करें।',
    pa: 'myScheme (ਸਰਕਾਰੀ ਯੋਜਨਾ ਪੋਰਟਲ) ਦੀ ਇੱਕ ਕਾਪੀ ਤੋਂ। ਜਾਣਕਾਰੀ ਬਦਲ ਚੁੱਕੀ ਹੋ ਸਕਦੀ ਹੈ: ਅਰਜ਼ੀ ਤੋਂ ਪਹਿਲਾਂ ਸਰਕਾਰੀ ਪੰਨੇ ’ਤੇ ਪੁਸ਼ਟੀ ਕਰੋ।',
    gu: 'myScheme (સરકારી યોજના પોર્ટલ) ની એક નકલમાંથી. વિગતો બદલાઈ ગઈ હોઈ શકે: અરજી પહેલાં સત્તાવાર પાના પર ખાતરી કરો.',
  },
};

const CATEGORY_COLORS: Record<string, { bg: string; text: string; icon: string }> = {
  Agriculture: { bg: '#D1FAE5', text: '#065F46', icon: '🌾' },
  Health: { bg: '#FCE7F3', text: '#9D174D', icon: '🏥' },
  Education: { bg: '#DBEAFE', text: '#1E40AF', icon: '📚' },
  Energy: { bg: '#FEF3C7', text: '#92400E', icon: '⚡' },
  Business: { bg: '#EDE9FE', text: '#4C1D95', icon: '💼' },
  Housing: { bg: '#FEE2E2', text: '#991B1B', icon: '🏠' },
  Women: { bg: '#FCE7F3', text: '#831843', icon: '👩' },
  Default: { bg: '#F3F4F6', text: '#374151', icon: '📋' },
};

const HINDI_CATEGORY_TO_ENGLISH: Record<string, keyof typeof CATEGORY_COLORS> = {
  कृषि: 'Agriculture',
  स्वास्थ्य: 'Health',
  शिक्षा: 'Education',
  ऊर्जा: 'Energy',
  व्यवसाय: 'Business',
  आवास: 'Housing',
  महिला: 'Women',
};

const CATEGORY_LABELS: Record<string, string> = {
  Agriculture: 'कृषि',
  Health: 'स्वास्थ्य',
  Education: 'शिक्षा',
  Energy: 'ऊर्जा',
  Business: 'व्यवसाय',
  Housing: 'आवास',
  Women: 'महिला',
  Default: 'योजना',
};

const HINDI_SCHEME_COPY: Record<string, Partial<Scheme>> = {
  pmkisan: {
    title: 'पीएम-किसान सम्मान निधि',
    description: 'छोटे और सीमांत किसानों को प्रतिवर्ष ₹6,000 की प्रत्यक्ष आय सहायता।',
    eligibility: '2 हेक्टेयर से कम भूमि वाले किसान',
    benefits: '3 किस्तों में ₹6,000 प्रति वर्ष',
    category: 'कृषि',
  },
  ayushman: {
    title: 'आयुष्मान भारत पीएम-जय',
    description: 'प्रति परिवार प्रति वर्ष ₹5 लाख तक का स्वास्थ्य बीमा कवर।',
    eligibility: 'SECC डेटा के अनुसार बीपीएल परिवार',
    benefits: '₹5 लाख तक स्वास्थ्य कवर',
    category: 'स्वास्थ्य',
  },
  scholarship: {
    title: 'पोस्ट-मैट्रिक छात्रवृत्ति',
    description: 'आरक्षित वर्गों के छात्रों के लिए उच्च कक्षाओं की पढ़ाई हेतु वित्तीय सहायता।',
    eligibility: 'SC/ST/OBC छात्र, आय ₹2.5 लाख से कम',
    benefits: 'ट्यूशन फीस और रखरखाव भत्ता',
    category: 'शिक्षा',
  },
  ujjwala: {
    title: 'पीएम उज्ज्वला योजना',
    description: 'बीपीएल परिवारों की महिलाओं को निःशुल्क एलपीजी कनेक्शन।',
    eligibility: 'बीपीएल महिला, पहले से एलपीजी कनेक्शन न हो',
    benefits: 'मुफ्त एलपीजी कनेक्शन और सिलेंडर सहायता',
    category: 'ऊर्जा',
  },
  mudra: {
    title: 'पीएम मुद्रा योजना',
    description: 'सूक्ष्म और छोटे उद्यमों के लिए ₹10 लाख तक बिना गारंटी ऋण।',
    eligibility: 'छोटे व्यवसायी और उद्यमी',
    benefits: '₹50 हजार से ₹10 लाख तक ऋण',
    category: 'व्यवसाय',
  },
};

function getDisplayScheme(scheme: Scheme, language: Language): Scheme {
  if (language !== 'hi') return scheme;

  const localized = HINDI_SCHEME_COPY[scheme.id];
  const category = localized?.category || CATEGORY_LABELS[scheme.category] || scheme.category;

  return {
    ...scheme,
    ...localized,
    category,
  };
}

function getColorKey(category: string): keyof typeof CATEGORY_COLORS {
  return HINDI_CATEGORY_TO_ENGLISH[category] || (CATEGORY_COLORS[category] ? category as keyof typeof CATEGORY_COLORS : 'Default');
}

export const SchemeList: React.FC<SchemeListProps> = ({ schemes, isLoading, language, profile }) => {
  const [expanded, setExpanded] = useState<string | null>(null);
  const openForm = useFormFill();

  if (isLoading) {
    return (
      <div className="space-y-3">
        {[1, 2, 3].map((i) => (
          <div key={i} className="rounded-2xl overflow-hidden">
            <div className="h-4 bg-gray-200 rounded animate-pulse mb-2 w-3/4" />
            <div className="h-3 bg-gray-100 rounded animate-pulse w-full" />
            <div className="h-3 bg-gray-100 rounded animate-pulse w-2/3 mt-1" />
          </div>
        ))}
      </div>
    );
  }

  if (schemes.length === 0) {
    return (
      <div className="text-center py-12 rounded-3xl border-2 border-dashed border-orange-200 bg-orange-50/30">
        <div className="text-4xl mb-3">🔍</div>
        <p className="font-bold text-gray-500 text-sm">
          {language === 'hi'
            ? 'प्रोफ़ाइल पूरा करें - योजनाएं मिलेंगी!'
            : language === 'pa'
            ? 'ਪ੍ਰੋਫਾਈਲ ਭਰੋ - ਯੋਜਨਾਵਾਂ ਮਿਲਣਗੀਆਂ!'
            : language === 'gu'
            ? 'પ્રોફાઇલ ભરો - યોજનાઓ મળશે!'
            : 'Complete your profile to see matching schemes!'}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {schemes.map((scheme, i) => {
        const displayScheme = getDisplayScheme(scheme, language);
        const colors = CATEGORY_COLORS[getColorKey(displayScheme.category)];
        const isOpen = expanded === scheme.id;

        return (
          <Highlight key={scheme.id} id={`scheme:${scheme.id}`}>
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.1 }}
            className="rounded-2xl overflow-hidden border transition-all"
            style={{ borderColor: isOpen ? '#F59E0B' : '#F3F4F6', background: 'white' }}
          >
            <button
              className="w-full p-4 text-left flex items-start gap-3"
              onClick={() => setExpanded(isOpen ? null : scheme.id)}
            >
              <span className="text-2xl mt-0.5">{colors.icon}</span>
              <div className="flex-1 min-w-0">
                <div className="flex items-start justify-between gap-2">
                  <h3 className="font-bold text-gray-900 text-sm leading-tight">{displayScheme.title}</h3>
                  <div className="flex items-center gap-2 shrink-0">
                    {scheme.verified !== undefined && (
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${scheme.verified ? 'bg-green-50 text-green-700' : 'bg-amber-50 text-amber-700'}`}>
                        {tr(language, scheme.verified ? L.verified : L.unverified)}
                      </span>
                    )}
                    <span
                      className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full"
                      style={{ background: colors.bg, color: colors.text }}
                    >
                      {displayScheme.category}
                    </span>
                    <motion.div animate={{ rotate: isOpen ? 180 : 0 }} transition={{ duration: 0.2 }}>
                      <ChevronDown size={14} className="text-gray-400" />
                    </motion.div>
                  </div>
                </div>
                <p className="text-xs text-gray-500 mt-1 line-clamp-2">{displayScheme.description}</p>
              </div>
            </button>

            <div className="px-4 pb-3 -mt-1 flex flex-wrap gap-2">
              <Highlight id="explain" scroll={i === 0} className="inline-block">
                <button
                  onClick={() => speak(explainScheme(displayScheme, language), language)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold text-orange-700 bg-orange-50 border border-orange-200 hover:bg-orange-100 transition-colors"
                >
                  <Volume2 size={13} /> {EXPLAIN_LABEL[language]}
                </button>
              </Highlight>
              {isFillable(scheme.code) && (
                <button onClick={() => openForm(scheme.code as 'PMJJBY' | 'PMSBY')}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold text-green-700 bg-green-50 border border-green-200 hover:bg-green-100 transition-colors">
                  📝 {tr(language, { en: 'Fill form', hi: 'फ़ॉर्म भरें', pa: 'ਫ਼ਾਰਮ ਭਰੋ', gu: 'ફોર્મ ભરો' })}
                </button>
              )}
            </div>

            <motion.div
              initial={false}
              animate={{ height: isOpen ? 'auto' : 0, opacity: isOpen ? 1 : 0 }}
              transition={{ duration: 0.25 }}
              className="overflow-hidden"
            >
              <div className="px-4 pb-4 space-y-3 border-t border-gray-50">
                {!!scheme.reasons?.length && (
                  <div className="pt-3">
                    <p className="text-[10px] font-black uppercase tracking-wider text-gray-400">{tr(language, L.why)}</p>
                    <ul className="text-sm text-gray-700 list-disc pl-5">{scheme.reasons.map(r => <li key={r}>{r}</li>)}</ul>
                  </div>
                )}
                {!!scheme.to_confirm?.length && (
                  <div className="rounded-xl bg-amber-50 border border-amber-100 px-3 py-2">
                    <p className="text-[10px] font-black uppercase tracking-wider text-amber-700">{tr(language, L.confirm)}</p>
                    <ul className="text-sm text-amber-900 list-disc pl-5">{scheme.to_confirm.map(c => <li key={c}>{c}</li>)}</ul>
                  </div>
                )}
                <div className="flex items-start gap-2 pt-3">
                  <CheckCircle2 size={14} className="text-green-500 mt-0.5 shrink-0" />
                  <div>
                    <p className="text-[10px] font-black uppercase tracking-wider text-gray-400">
                      {tr(language, { en: 'Benefits', hi: 'लाभ', pa: 'ਲਾਭ', gu: 'લાભ' })}
                    </p>
                    <p className="text-sm font-semibold text-gray-700">{displayScheme.benefits}</p>
                  </div>
                </div>
                <div className="flex items-start gap-2">
                  <span className="text-sm mt-0.5">✅</span>
                  <div>
                    <p className="text-[10px] font-black uppercase tracking-wider text-gray-400">
                      {tr(language, { en: 'Eligibility', hi: 'पात्रता', pa: 'ਯੋਗਤਾ', gu: 'પાત્રતા' })}
                    </p>
                    <p className="text-sm text-gray-600">{displayScheme.eligibility}</p>
                  </div>
                </div>

                <div className="border-t border-gray-100 pt-3">
                  <DocumentChecklist
                    requiredDocs={scheme.required_documents?.length ? scheme.required_documents
                      : (scheme.doc_types || []).map(d => docName(d as DocType, language))}
                    userDocs={profile?.documents || []}
                    language={language}
                  />
                </div>

                {scheme.verified === false && (
                  <p className="text-xs text-amber-800 bg-amber-50 rounded-lg px-3 py-2">{tr(language, L.unverifiedNote)}</p>
                )}
                <a
                  href={scheme.url || 'https://www.myscheme.gov.in'}
                  target="_blank" rel="noopener noreferrer"
                  className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl text-xs font-bold transition-all"
                  style={{ background: '#FFF7ED', color: '#D97706' }}
                >
                  <ExternalLink size={12} />
                  {tr(language, { en: 'View Details & Apply', hi: 'विवरण देखें और आवेदन करें', pa: 'ਵੇਰਵੇ ਵੇਖੋ ਅਤੇ ਅਰਜ਼ੀ ਦਿਓ', gu: 'વિગતો જુઓ અને અરજી કરો' })}
                </a>
              </div>
            </motion.div>
          </motion.div>
          </Highlight>
        );
      })}
    </div>
  );
};
