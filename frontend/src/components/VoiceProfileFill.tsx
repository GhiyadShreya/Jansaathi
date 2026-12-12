import React, { useEffect, useRef, useState } from 'react';
import { Mic, Loader2, Check } from 'lucide-react';
import { Language } from '../types';
import { API_BASE_URL } from '../config/api';
import { speak, stopSpeaking, initSpeechRecognition } from '../services/tts';
import { isFlowAvailable, startFlowRecording, FlowRecording } from '../services/stt';
import { optionLabel } from '../utils/ageGuards';
import { tr } from '../utils/i18n';

type Fields = Record<string, string>;
type Phase = 'speaking' | 'idle' | 'listening' | 'thinking' | 'done';

const T = {
  listening: { en: 'Listening…', hi: 'सुन रही हूँ…', pa: 'ਸੁਣ ਰਹੀ ਹਾਂ…', gu: 'સાંભળી રહી છું…' },
  thinking: { en: 'Filling in…', hi: 'भर रही हूँ…', pa: 'ਭਰ ਰਹੀ ਹਾਂ…', gu: 'ભરી રહી છું…' },
  tap: { en: 'Tap the mic and answer', hi: 'माइक दबाकर जवाब दें', pa: 'ਮਾਈਕ ਦਬਾ ਕੇ ਜਵਾਬ ਦਿਓ', gu: 'માઇક દબાવીને જવાબ આપો' },
  confirm: { en: 'Looks right, find my schemes', hi: 'सही है, मेरी योजनाएँ खोजें', pa: 'ਸਹੀ ਹੈ, ਮੇਰੀਆਂ ਯੋਜਨਾਵਾਂ ਲੱਭੋ', gu: 'બરાબર છે, મારી યોજનાઓ શોધો' },
  typeInstead: { en: 'Fill the form instead', hi: 'फ़ॉर्म खुद भरें', pa: 'ਫ਼ਾਰਮ ਖੁਦ ਭਰੋ', gu: 'ફોર્મ જાતે ભરો' },
};
const FIELDS: Record<string, Record<Language, string>> = {
  name: { en: 'Name', hi: 'नाम', pa: 'ਨਾਮ', gu: 'નામ' }, age: { en: 'Age', hi: 'उम्र', pa: 'ਉਮਰ', gu: 'ઉંમર' },
  gender: { en: 'Gender', hi: 'लिंग', pa: 'ਲਿੰਗ', gu: 'લિંગ' }, state: { en: 'State', hi: 'राज्य', pa: 'ਰਾਜ', gu: 'રાજ્ય' },
  residence: { en: 'Area', hi: 'क्षेत्र', pa: 'ਖੇਤਰ', gu: 'વિસ્તાર' }, occupation: { en: 'Work', hi: 'काम', pa: 'ਕੰਮ', gu: 'કામ' },
  income: { en: 'Own income', hi: 'अपनी आय', pa: 'ਆਪਣੀ ਆਮਦਨ', gu: 'પોતાની આવક' },
  family_income: { en: 'Family income', hi: 'परिवार की आय', pa: 'ਪਰਿਵਾਰ ਦੀ ਆਮਦਨ', gu: 'પરિવારની આવક' },
  category: { en: 'Category', hi: 'वर्ग', pa: 'ਵਰਗ', gu: 'વર્ગ' },
};

interface Props { language: Language; onComplete: (d: Record<string, string>) => void; onCancel: () => void; }

export const VoiceProfileFill: React.FC<Props> = ({ language, onComplete, onCancel }) => {
  const [fields, setFields] = useState<Fields>({});
  const [question, setQuestion] = useState('');
  const [asked, setAsked] = useState('');
  const [phase, setPhase] = useState<Phase>('speaking');
  const [heard, setHeard] = useState('');
  const skipped = useRef<string[]>([]);
  const rec = useRef<FlowRecording | null>(null);
  const latest = useRef({ fields, asked });
  latest.current = { fields, asked };
  const L = (k: keyof typeof T) => tr(language, T[k]);

  const ask = (key: string, text: string) => {
    setAsked(key); setQuestion(text);
    latest.current = { ...latest.current, asked: key };
    if (key === 'done') { setPhase('done'); speak(text, language); return; }
    setPhase('speaking');
    speak(text, language, () => listen());
  };

  useEffect(() => {
    fetch(`${API_BASE_URL}/profile/voice/start?language=${language}`)
      .then(r => r.json()).then(d => ask(d.next, d.question)).catch(onCancel);
    return () => { stopSpeaking(); rec.current?.cancel(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const send = async (text: string, cur: Fields, askedKey: string) => {
    setHeard(text); setPhase('thinking');
    try {
      const res = await fetch(`${API_BASE_URL}/profile/voice`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, language, asked: askedKey, profile: { ...cur, _skipped: skipped.current } }),
      });
      if (!res.ok) throw new Error(String(res.status));
      const d = await res.json();
      skipped.current = [...new Set([...skipped.current, ...d.skipped])];
      const next = { ...cur, ...d.updates };
      setFields(next);
      latest.current = { ...latest.current, fields: next };
      ask(d.next, d.question);
    } catch { setPhase('idle'); }
  };

  const browserListen = (cur: Fields, askedKey: string) => {
    let got = false;
    const stop = initSpeechRecognition(language, t => { got = true; send(t, cur, askedKey); }, () => { if (!got) setPhase('idle'); });
    if (!stop) setPhase('idle');
  };

  const listen = async () => {
    stopSpeaking(); setPhase('listening');
    const { fields: cur, asked: askedKey } = latest.current;
    if (await isFlowAvailable()) {
      try {
        rec.current = await startFlowRecording(language, [], {
          onResult: t => send(t.text, cur, askedKey),
          onError: () => browserListen(cur, askedKey),
          onNoSpeech: () => setPhase('idle'),
        });
        return;
      } catch { /* fall through */ }
    }
    browserListen(cur, askedKey);
  };

  const finish = () => {
    const f = latest.current.fields;
    onComplete({
      name: f.name || '', age: f.age || '', gender: f.gender || '', state: f.state || '', residence: f.residence || '',
      occupation: f.occupation || (f.student === 'Yes' ? 'Student' : ''), income: f.income || '',
      annualIncome: f.income || '', familyIncome: f.family_income || '', category: f.category || '',
      maritalStatus: f.marital_status || '', isStudent: f.student || '', isDisability: f.disability || '',
      isGovtEmployee: f.govt_employee || '', employmentStatus: '',
    });
  };

  const show = (k: string, v: string) => ['gender', 'residence', 'category'].includes(k) ? optionLabel(v, language)
    : k.includes('income') ? `₹${Number(v).toLocaleString('en-IN')}` : v;

  return (
    <div className="flex-1 flex flex-col gap-4">
      <p className="text-lg font-bold text-gray-800 leading-snug">{question}</p>
      {heard && <p className="text-sm italic text-gray-500">“{heard}”</p>}
      <div className="grid grid-cols-2 gap-2">
        {Object.keys(FIELDS).filter(k => fields[k]).map(k => (
          <div key={k} className="rounded-xl bg-green-50 border border-green-200 px-3 py-2">
            <div className="text-[11px] font-bold uppercase tracking-wider text-green-700">{FIELDS[k][language]}</div>
            <div className="font-semibold text-gray-900 truncate">{show(k, fields[k])}</div>
          </div>
        ))}
      </div>
      <div className="mt-auto flex flex-col items-center gap-3 pt-4">
        {phase === 'done' ? (
          <button onClick={finish} className="w-full py-4 rounded-2xl font-black text-white text-lg flex items-center justify-center gap-2"
            style={{ background: 'linear-gradient(135deg, #10B981, #059669)' }}><Check size={22} /> {L('confirm')}</button>
        ) : (<>
          <button onClick={() => (phase === 'listening' ? rec.current?.stop() : listen())} disabled={phase === 'thinking'}
            className={`w-20 h-20 rounded-full flex items-center justify-center text-white shadow-lg ${phase === 'listening' ? 'animate-pulse' : ''}`}
            style={{ background: phase === 'listening' ? '#DC2626' : '#059669' }}>
            {phase === 'thinking' ? <Loader2 className="animate-spin" size={32} /> : <Mic size={32} />}
          </button>
          <span className="text-sm font-semibold text-gray-500">
            {phase === 'listening' ? L('listening') : phase === 'thinking' ? L('thinking') : L('tap')}
          </span>
        </>)}
        <button onClick={onCancel} className="text-sm font-semibold text-gray-400 hover:text-gray-600">{L('typeInstead')}</button>
      </div>
    </div>
  );
};
