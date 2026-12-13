import React, { useMemo } from 'react';
import { ArrowRight, Clock, FileCheck2, Sparkles, Volume2 } from 'lucide-react';
import { Language, UserProfile } from '../types';
import { ReferenceScheme, useReference } from '../services/reference';
import { speak } from '../services/tts';
import { computeInsights, Insights, WhatIf } from '../utils/insights';
import { docNameInSentence } from '../utils/documents';
import { joinList } from '../utils/guideScripts';
import { Highlight } from './ui/Highlight';
import { useFormFill } from './FormFillModal';
import { isFillable } from '../utils/officialForms';
import type { Tab } from '../hooks/useAppState';

type L = Record<Language, string>;

const T = {
  title: { en: 'Money you could be getting', hi: 'आपको मिल सकने वाला पैसा', pa: 'ਤੁਹਾਨੂੰ ਮਿਲ ਸਕਣ ਵਾਲਾ ਪੈਸਾ', gu: 'તમને મળી શકે તેવા પૈસા' },
  yearly: { en: '{amount} a year you are not getting yet', hi: '{amount} हर साल, जो आपको अभी नहीं मिल रहे', pa: '{amount} ਹਰ ਸਾਲ, ਜੋ ਤੁਹਾਨੂੰ ਅਜੇ ਨਹੀਂ ਮਿਲ ਰਹੇ', gu: '{amount} દર વર્ષે, જે તમને હજુ મળતા નથી' },
  oneTime: { en: 'plus {amount} as a one-time payment', hi: 'साथ में {amount} एक बार में', pa: 'ਨਾਲ ਹੀ {amount} ਇੱਕ ਵਾਰ ਵਿੱਚ', gu: 'સાથે {amount} એક વખતમાં' },
  from: { en: 'from {schemes}', hi: '{schemes} से', pa: '{schemes} ਤੋਂ', gu: '{schemes} માંથી' },
  allClaimed: { en: 'You already get the cash benefits you qualify for. These can still help you:', hi: 'जिन नकद लाभों के आप पात्र हैं, वे आपको पहले से मिल रहे हैं। ये योजनाएँ फिर भी मदद कर सकती हैं:', pa: 'ਜਿਨ੍ਹਾਂ ਨਕਦ ਲਾਭਾਂ ਦੇ ਤੁਸੀਂ ਯੋਗ ਹੋ, ਉਹ ਤੁਹਾਨੂੰ ਪਹਿਲਾਂ ਹੀ ਮਿਲ ਰਹੇ ਹਨ। ਇਹ ਯੋਜਨਾਵਾਂ ਫਿਰ ਵੀ ਮਦਦ ਕਰ ਸਕਦੀਆਂ ਹਨ:', gu: 'જે રોકડ લાભો માટે તમે પાત્ર છો તે તમને પહેલેથી મળે છે. આ યોજનાઓ હજુ મદદ કરી શકે છે:' },
  noCash: { en: 'No cash benefit found for your profile, but these can still help you:', hi: 'आपकी प्रोफ़ाइल के लिए नकद लाभ नहीं मिला, पर ये योजनाएँ फिर भी मदद कर सकती हैं:', pa: 'ਤੁਹਾਡੀ ਪ੍ਰੋਫਾਈਲ ਲਈ ਨਕਦ ਲਾਭ ਨਹੀਂ ਮਿਲਿਆ, ਪਰ ਇਹ ਯੋਜਨਾਵਾਂ ਫਿਰ ਵੀ ਮਦਦ ਕਰ ਸਕਦੀਆਂ ਹਨ:', gu: 'તમારી પ્રોફાઇલ માટે રોકડ લાભ મળ્યો નથી, પણ આ યોજનાઓ મદદ કરી શકે છે:' },
  cover: { en: 'Insurance cover', hi: 'बीमा कवर', pa: 'ਬੀਮਾ ਕਵਰ', gu: 'વીમા કવર' },
  pension: { en: 'Pension after 60', hi: '60 के बाद पेंशन', pa: '60 ਤੋਂ ਬਾਅਦ ਪੈਨਸ਼ਨ', gu: '60 પછી પેન્શન' },
  perMonth: { en: '/month', hi: '/माह', pa: '/ਮਹੀਨਾ', gu: '/મહિને' },
  premium: { en: 'premium {amount}/year', hi: 'प्रीमियम {amount}/साल', pa: 'ਪ੍ਰੀਮੀਅਮ {amount}/ਸਾਲ', gu: 'પ્રીમિયમ {amount}/વર્ષ' },
  claimedHint: { en: 'Already getting one of these? Tap it to leave it out.', hi: 'इनमें से कोई पहले से मिल रही है? उस पर टैप करें।', pa: 'ਇਹਨਾਂ ਵਿੱਚੋਂ ਕੋਈ ਪਹਿਲਾਂ ਹੀ ਮਿਲ ਰਹੀ ਹੈ? ਉਸ ’ਤੇ ਟੈਪ ਕਰੋ।', gu: 'આમાંથી કોઈ પહેલેથી મળે છે? તેના પર ટેપ કરો.' },
  almost: { en: 'Almost there', hi: 'बस थोड़ा और', pa: 'ਬੱਸ ਥੋੜ੍ਹਾ ਹੋਰ', gu: 'બસ થોડું વધુ' },
  closing: {
    en: 'You are {age}. Join before you turn {next}, after that you cannot:',
    hi: 'आपकी उम्र {age} है। {next} साल के होने से पहले जुड़ें, उसके बाद नहीं जुड़ सकते:',
    pa: 'ਤੁਹਾਡੀ ਉਮਰ {age} ਹੈ। {next} ਸਾਲ ਦੇ ਹੋਣ ਤੋਂ ਪਹਿਲਾਂ ਸ਼ਾਮਲ ਹੋਵੋ, ਉਸ ਤੋਂ ਬਾਅਦ ਨਹੀਂ ਹੋ ਸਕਦੇ:',
    gu: 'તમારી ઉંમર {age} છે. {next} વર્ષના થાઓ તે પહેલાં જોડાઓ, પછી જોડાઈ શકશો નહીં:',
  },
  documents: {
    en: 'Verify your {docs} and you can apply for:', hi: '{docs} सत्यापित करें, फिर आप इनके लिए आवेदन कर सकते हैं:',
    pa: '{docs} ਤਸਦੀਕ ਕਰੋ, ਫਿਰ ਤੁਸੀਂ ਇਹਨਾਂ ਲਈ ਅਰਜ਼ੀ ਦੇ ਸਕਦੇ ਹੋ:', gu: '{docs} ચકાસો, પછી તમે આ માટે અરજી કરી શકો છો:',
  },
  worth: { en: "That's {amount} a year.", hi: 'यानी {amount} हर साल।', pa: 'ਯਾਨੀ {amount} ਹਰ ਸਾਲ।', gu: 'એટલે કે {amount} દર વર્ષે.' },
  ageSoon: {
    en: 'You turn {age} within a year. Then you can join:', hi: 'एक साल के अंदर आप {age} साल के होंगे। तब आप इनमें जुड़ सकते हैं:',
    pa: 'ਇੱਕ ਸਾਲ ਦੇ ਅੰਦਰ ਤੁਸੀਂ {age} ਸਾਲ ਦੇ ਹੋ ਜਾਓਗੇ। ਫਿਰ ਤੁਸੀਂ ਇਹਨਾਂ ਵਿੱਚ ਸ਼ਾਮਲ ਹੋ ਸਕਦੇ ਹੋ:', gu: 'એક વર્ષની અંદર તમે {age} વર્ષના થશો. પછી તમે આમાં જોડાઈ શકશો:',
  },
  verifyNow: { en: 'Verify now', hi: 'अभी सत्यापित करें', pa: 'ਹੁਣੇ ਤਸਦੀਕ ਕਰੋ', gu: 'હમણાં ચકાસો' },
  fillForm: { en: 'Fill form', hi: 'फ़ॉर्म भरें', pa: 'ਫ਼ਾਰਮ ਭਰੋ', gu: 'ફોર્મ ભરો' },
  listen: { en: 'Listen', hi: 'सुनें', pa: 'ਸੁਣੋ', gu: 'સાંભળો' },
  source: { en: 'Amounts are from official scheme facts only.', hi: 'राशियाँ केवल आधिकारिक योजना जानकारी से ली गई हैं।', pa: 'ਰਕਮਾਂ ਸਿਰਫ਼ ਸਰਕਾਰੀ ਯੋਜਨਾ ਜਾਣਕਾਰੀ ਤੋਂ ਲਈਆਂ ਗਈਆਂ ਹਨ।', gu: 'રકમો ફક્ત સત્તાવાર યોજના માહિતીમાંથી લેવામાં આવી છે.' },
} satisfies Record<string, L>;

const LAKH: L = { en: 'lakh', hi: 'लाख', pa: 'ਲੱਖ', gu: 'લાખ' };
const fill = (s: string, v: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? ''));

export function rupees(n: number, lang: Language): string {
  return n >= 100000 && n % 100000 === 0 ? `₹${n / 100000} ${LAKH[lang]}` : `₹${n.toLocaleString('en-IN')}`;
}

const schemeName = (s: ReferenceScheme, lang: Language) => (lang === 'hi' ? s.hindi_name : s.name);
const yearlyOf = (schemes: ReferenceScheme[]) =>
  schemes.reduce((t, s) => t + (s.benefit?.kind === 'yearly' ? s.benefit.amount : 0), 0);

function whatIfText(w: WhatIf, age: string, lang: Language): string {
  if (w.kind === 'closing') return fill(T.closing[lang], { age, next: w.maxAge + 1 });
  if (w.kind === 'age_soon') return fill(T.ageSoon[lang], { age: w.atAge });
  return fill(T.documents[lang], { docs: joinList(w.docs.map(d => docNameInSentence(d, lang)), lang) });
}

function whatIfWorth(w: WhatIf, lang: Language): string | null {
  const value = yearlyOf(w.schemes);
  return value ? fill(T.worth[lang], { amount: rupees(value, lang) }) : null;
}

/** Everything in the panel as one spoken summary. */
export function insightsSpeech(ins: Insights, age: string, lang: Language): string {
  const stop = lang === 'hi' || lang === 'pa' ? '।' : '.';
  const parts: string[] = [];
  const cash = ins.unclaimed.filter(s => s.benefit?.kind === 'yearly' || s.benefit?.kind === 'one_time');
  if (ins.yearly) {
    parts.push(`${fill(T.yearly[lang], { amount: rupees(ins.yearly, lang) })}, ${fill(T.from[lang], { schemes: joinList(cash.map(s => schemeName(s, lang)), lang) })}${stop}`);
  }
  if (ins.oneTime) parts.push(`${fill(T.oneTime[lang], { amount: rupees(ins.oneTime, lang) })}${stop}`);
  for (const w of ins.whatIfs.slice(0, 3)) {
    parts.push(`${whatIfText(w, age, lang)} ${joinList(w.schemes.map(s => schemeName(s, lang)), lang)}${stop}`);
    const worth = whatIfWorth(w, lang);
    if (worth) parts.push(worth);
  }
  return parts.join(' ');
}

interface Props {
  language: Language;
  profile: UserProfile;
  setProfile: (p: UserProfile) => void;
  setActiveTab: (t: Tab) => void;
}

export const InsightsPanel: React.FC<Props> = ({ language: lang, profile, setProfile, setActiveTab }) => {
  const reference = useReference();
  const openForm = useFormFill();
  const ins = useMemo(() => computeInsights(reference, profile), [reference, profile]);
  if (!reference.length || !ins.eligible.length) return null;

  const claimed = new Set(profile.claimed ?? []);
  const toggleClaimed = (code: string) => {
    const next = new Set(claimed);
    if (next.has(code)) next.delete(code); else next.add(code);
    setProfile({ ...profile, claimed: [...next] });
  };
  const withBenefit = ins.eligible.filter(s => s.benefit);
  const cashSchemes = ins.unclaimed.filter(s => s.benefit?.kind === 'yearly' || s.benefit?.kind === 'one_time');

  return (
    <Highlight id="insights">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-3xl p-5 bg-white border border-[#F0EDE8] space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-black text-gray-800">💰 {T.title[lang]}</h3>
            <button onClick={() => speak(insightsSpeech(ins, profile.age, lang), lang)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold text-orange-700 bg-orange-50 border border-orange-200 hover:bg-orange-100">
              <Volume2 size={13} /> {T.listen[lang]}
            </button>
          </div>

          {ins.yearly > 0 ? (
            <div className="rounded-2xl p-4 bg-gradient-to-br from-green-50 to-emerald-100 border border-green-200">
              <p className="text-3xl font-black text-green-800">{rupees(ins.yearly, lang)}</p>
              <p className="text-sm font-semibold text-green-900">{fill(T.yearly[lang], { amount: '' }).trim()}</p>
              <p className="text-xs text-green-800 mt-1">{fill(T.from[lang], { schemes: cashSchemes.map(s => s.code).join(', ') })}</p>
              {ins.oneTime > 0 && <p className="text-sm font-bold text-green-800 mt-2">{fill(T.oneTime[lang], { amount: rupees(ins.oneTime, lang) })}</p>}
            </div>
          ) : (
            <p className="text-sm text-gray-600">
              {ins.eligible.some(s => claimed.has(s.code) && (s.benefit?.kind === 'yearly' || s.benefit?.kind === 'one_time'))
                ? T.allClaimed[lang] : T.noCash[lang]}
            </p>
          )}

          {ins.covers.length > 0 && (
            <p className="text-sm text-gray-700"><b>🛡️ {T.cover[lang]}:</b>{' '}
              {ins.covers.map(s => `${s.code} ${rupees(s.benefit!.amount, lang)}${s.benefit!.premium ? ` (${fill(T.premium[lang], { amount: rupees(s.benefit!.premium, lang) })})` : ''}`).join(' · ')}
            </p>
          )}
          {ins.covers.some(s => isFillable(s.code)) && (
            <div className="flex flex-wrap gap-1.5 -mt-1">
              {ins.covers.filter(s => isFillable(s.code)).map(s => (
                <button key={s.code} onClick={() => openForm(s.code as 'PMJJBY' | 'PMSBY')}
                  className="px-2.5 py-1 rounded-full text-xs font-bold text-green-700 bg-green-50 border border-green-200 hover:bg-green-100">
                  📝 {T.fillForm[lang]}: {s.code}
                </button>
              ))}
            </div>
          )}
          {ins.pensions.length > 0 && (
            <p className="text-sm text-gray-700"><b>👴 {T.pension[lang]}:</b>{' '}
              {ins.pensions.map(s => `${s.code} ${rupees(s.benefit!.amount, lang)}${s.benefit!.max_amount ? `–${rupees(s.benefit!.max_amount, lang)}` : ''}${T.perMonth[lang]}`).join(' · ')}
            </p>
          )}

          {withBenefit.length > 0 && (
            <div>
              <p className="text-xs text-gray-500 mb-1.5">{T.claimedHint[lang]}</p>
              <div className="flex flex-wrap gap-1.5">
                {withBenefit.map(s => (
                  <button key={s.code} onClick={() => toggleClaimed(s.code)} title={s.name}
                    className={`px-2.5 py-1 rounded-full text-xs font-bold border transition-colors ${claimed.has(s.code) ? 'bg-gray-100 text-gray-400 line-through border-gray-200' : 'bg-white text-gray-700 border-gray-300 hover:border-orange-300'}`}>
                    {s.code}
                  </button>
                ))}
              </div>
            </div>
          )}
          <p className="text-[11px] text-gray-400">{T.source[lang]}</p>
        </div>

        {ins.whatIfs.length > 0 && (
          <div className="rounded-3xl p-5 bg-white border border-[#F0EDE8] space-y-3">
            <h3 className="font-black text-gray-800 flex items-center gap-2"><Sparkles size={18} className="text-orange-500" /> {T.almost[lang]}</h3>
            {ins.whatIfs.slice(0, 4).map((w, i) => (
              <div key={i} className="rounded-2xl p-3 bg-[#FBF8F4] border border-[#F0EDE8]">
                <p className="text-sm font-semibold text-gray-800 flex gap-2">
                  {w.kind === 'closing' ? <Clock size={16} className="text-red-500 shrink-0 mt-0.5" />
                    : w.kind === 'documents' ? <FileCheck2 size={16} className="text-green-600 shrink-0 mt-0.5" />
                    : <Sparkles size={16} className="text-orange-500 shrink-0 mt-0.5" />}
                  <span>{whatIfText(w, profile.age, lang)}</span>
                </p>
                <div className="flex flex-wrap items-center gap-1.5 mt-2 pl-6">
                  {w.schemes.map(s => <span key={s.code} title={s.name} className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-white border border-gray-200 text-gray-700">{s.code}</span>)}
                  {w.kind === 'documents' && (
                    <button onClick={() => setActiveTab('verify')}
                      className="ml-auto flex items-center gap-1 text-xs font-bold text-green-700 hover:text-green-900">
                      {T.verifyNow[lang]} <ArrowRight size={13} />
                    </button>
                  )}
                </div>
                {whatIfWorth(w, lang) && <p className="text-sm font-black text-green-700 pl-6 mt-1">{whatIfWorth(w, lang)}</p>}
              </div>
            ))}
          </div>
        )}
      </div>
    </Highlight>
  );
};
