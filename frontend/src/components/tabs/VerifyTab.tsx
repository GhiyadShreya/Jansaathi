import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Camera, CheckCircle2, Loader2, Lock, Upload, XCircle } from 'lucide-react';
import { Language, Scheme, UserProfile } from '../../types';
import { checkDocumentPhoto, DocCheck, DocFields, DocType, getVerifySchemes, VerifyScheme } from '../../services/api';
import { Tab } from '../../hooks/useAppState';
import { tr } from '../../utils/i18n';
import { checkMessage, DOC_ICONS, docName, templateMessage, verdictMessage } from '../../utils/documents';
import { useGuide, GuideStep } from '../../hooks/useGuide';
import { verifyDocsGuide, verifyNextText } from '../../utils/guideScripts';
import { Highlight } from '../ui/Highlight';
import { DocumentScanner } from '../DocumentScanner';
import { useFormFill } from '../FormFillModal';
import { isFillable } from '../../utils/officialForms';
import { isOnline, OFFLINE_TEXT } from '../../utils/online';

const T = {
  title: { en: 'Document Check', hi: 'दस्तावेज़ जाँच', pa: 'ਦਸਤਾਵੇਜ਼ ਜਾਂਚ', gu: 'દસ્તાવેજ ચકાસણી' },
  scheme: { en: 'Choose a scheme', hi: 'योजना चुनें', pa: 'ਯੋਜਨਾ ਚੁਣੋ', gu: 'યોજના પસંદ કરો' },
  pick: { en: '— Choose a scheme —', hi: '— योजना चुनें —', pa: '— ਯੋਜਨਾ ਚੁਣੋ —', gu: '— યોજના પસંદ કરો —' },
  yours: { en: 'Schemes you may be eligible for', hi: 'आपके लिए योजनाएँ', pa: 'ਤੁਹਾਡੇ ਲਈ ਯੋਜਨਾਵਾਂ', gu: 'તમારા માટે યોજનાઓ' },
  others: { en: 'Other schemes', hi: 'अन्य योजनाएँ', pa: 'ਹੋਰ ਯੋਜਨਾਵਾਂ', gu: 'અન્ય યોજનાઓ' },
  scan: { en: 'Scan with camera', hi: 'कैमरे से स्कैन करें', pa: 'ਕੈਮਰੇ ਨਾਲ ਸਕੈਨ ਕਰੋ', gu: 'કેમેરાથી સ્કેન કરો' },
  upload: { en: 'Upload photo or PDF', hi: 'फ़ोटो या PDF अपलोड करें', pa: 'ਫ਼ੋਟੋ ਜਾਂ PDF ਅਪਲੋਡ ਕਰੋ', gu: 'ફોટો અથવા PDF અપલોડ કરો' },
  checking: { en: 'Checking…', hi: 'जाँच हो रही है…', pa: 'ਜਾਂਚ ਹੋ ਰਹੀ ਹੈ…', gu: 'ચકાસણી થઈ રહી છે…' },
  waiting: { en: 'Not uploaded yet', hi: 'अभी अपलोड नहीं हुआ', pa: 'ਅਜੇ ਅਪਲੋਡ ਨਹੀਂ ਹੋਇਆ', gu: 'હજુ અપલોડ થયું નથી' },
  progress: { en: '{n} of {m} documents verified', hi: '{m} में से {n} दस्तावेज़ सही', pa: '{m} ਵਿੱਚੋਂ {n} ਦਸਤਾਵੇਜ਼ ਸਹੀ', gu: '{m} માંથી {n} દસ્તાવેજ સાચા' },
  allDone: {
    en: 'All documents for {scheme} are verified. You are ready to apply.',
    hi: '{scheme} के सभी दस्तावेज़ सही हैं। आप आवेदन के लिए तैयार हैं।',
    pa: '{scheme} ਦੇ ਸਾਰੇ ਦਸਤਾਵੇਜ਼ ਸਹੀ ਹਨ। ਤੁਸੀਂ ਅਰਜ਼ੀ ਲਈ ਤਿਆਰ ਹੋ।',
    gu: '{scheme} માટેના બધા દસ્તાવેજ સાચા છે. તમે અરજી માટે તૈયાર છો.',
  },
  wrongPassword: { en: "That password didn't open it. Please try again.", hi: 'इस पासवर्ड से नहीं खुला। कृपया फिर कोशिश करें।', pa: 'ਇਸ ਪਾਸਵਰਡ ਨਾਲ ਨਹੀਂ ਖੁੱਲ੍ਹਿਆ। ਕਿਰਪਾ ਕਰਕੇ ਮੁੜ ਕੋਸ਼ਿਸ਼ ਕਰੋ।', gu: 'આ પાસવર્ડથી ખૂલ્યું નહીં. કૃપા કરીને ફરી પ્રયાસ કરો.' },
  password: { en: 'PDF password', hi: 'PDF पासवर्ड', pa: 'PDF ਪਾਸਵਰਡ', gu: 'PDF પાસવર્ડ' },
  open: { en: 'Open', hi: 'खोलें', pa: 'ਖੋਲ੍ਹੋ', gu: 'ખોલો' },
  failed: { en: 'Could not check the document right now. Please try again.', hi: 'अभी दस्तावेज़ की जाँच नहीं हो सकी। कृपया दोबारा कोशिश करें।', pa: 'ਹੁਣੇ ਦਸਤਾਵੇਜ਼ ਦੀ ਜਾਂਚ ਨਹੀਂ ਹੋ ਸਕੀ। ਕਿਰਪਾ ਕਰਕੇ ਦੁਬਾਰਾ ਕੋਸ਼ਿਸ਼ ਕਰੋ।', gu: 'અત્યારે દસ્તાવેજ ચકાસી શકાયો નહીં. કૃપા કરીને ફરી પ્રયાસ કરો.' },
  privacy: { en: 'Your files are not stored or sent to any cloud AI. ID numbers are masked.', hi: 'आपकी फ़ाइलें न सेव होती हैं, न किसी क्लाउड AI को भेजी जाती हैं। पहचान संख्याएँ छिपाई जाती हैं।', pa: 'ਤੁਹਾਡੀਆਂ ਫ਼ਾਈਲਾਂ ਨਾ ਸੇਵ ਹੁੰਦੀਆਂ ਹਨ, ਨਾ ਕਿਸੇ ਕਲਾਊਡ AI ਨੂੰ ਭੇਜੀਆਂ ਜਾਂਦੀਆਂ ਹਨ। ਪਛਾਣ ਨੰਬਰ ਲੁਕਾਏ ਜਾਂਦੇ ਹਨ।', gu: 'તમારી ફાઇલો સેવ થતી નથી કે કોઈ ક્લાઉડ AI ને મોકલાતી નથી. ઓળખ નંબર છુપાવવામાં આવે છે.' },
  noDocs: { en: 'No standard document list for this scheme. Check its official website.', hi: 'इस योजना के लिए दस्तावेज़ सूची उपलब्ध नहीं है। आधिकारिक वेबसाइट देखें।', pa: 'ਇਸ ਯੋਜਨਾ ਲਈ ਦਸਤਾਵੇਜ਼ ਸੂਚੀ ਉਪਲਬਧ ਨਹੀਂ ਹੈ। ਸਰਕਾਰੀ ਵੈੱਬਸਾਈਟ ਵੇਖੋ।', gu: 'આ યોજના માટે દસ્તાવેજ યાદી ઉપલબ્ધ નથી. સત્તાવાર વેબસાઇટ જુઓ.' },
};

type Slot = {
  status: 'idle' | 'checking' | 'ok' | 'attention' | 'bad' | 'error'; result?: DocCheck; file?: string; offline?: boolean;
  /** A locked PDF waiting for its password. */
  locked?: File;
};

/**
 * Details read from each document this session (by type), so every new upload is checked against
 * the others, across schemes too. Memory only: never saved on the device or the server.
 */
const readThisSession = new Map<DocType, DocFields>();

interface Props {
  language: Language;
  profile: UserProfile;
  setProfile: (p: UserProfile) => void;
  schemes: Scheme[];
  setActiveTab: (t: Tab) => void;
  isThinking: boolean;
}

const fill = (s: string, vars: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));

export const VerifyTab: React.FC<Props> = ({ language, schemes, profile, setProfile }) => {
  const [catalog, setCatalog] = useState<VerifyScheme[]>([]);
  const [code, setCode] = useState('');
  const [slots, setSlots] = useState<Record<string, Slot>>({});
  const inputs = useRef<Record<string, HTMLInputElement | null>>({});
  const slotsRef = useRef(slots);
  slotsRef.current = slots;
  const L = (k: keyof typeof T) => tr(language, T[k]);
  const guide = useGuide();
  const openForm = useFormFill();

  useEffect(() => { getVerifySchemes().then(setCatalog); }, []);

  const matched = useMemo(
    () => schemes.filter(s => s.code && s.doc_types?.length).map(s => ({ code: s.code!, name: s.title, doc_types: s.doc_types as DocType[] })),
    [schemes],
  );
  const others = catalog.filter(c => !matched.some(m => m.code === c.code));
  const options = [...matched, ...others];
  const selected = options.find(o => o.code === code);
  const docs = selected?.doc_types ?? [];

  useEffect(() => { setSlots({}); }, [selected?.code]);

  const verified = docs.filter(d => slots[d]?.status === 'ok').length;
  const allDone = docs.length > 0 && verified === docs.length;

  const [passwords, setPasswords] = useState<Record<string, string>>({});
  const [scanning, setScanning] = useState<DocType | null>(null);

  const onFile = async (doc: DocType, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) await checkFile(doc, file);
  };

  const checkFile = async (doc: DocType, file: File, password = '') => {
    if (!selected) return;
    if (!isOnline()) {
      setSlots(s => ({ ...s, [doc]: { status: 'error', file: file.name, offline: true } }));
      guide.run([{ text: OFFLINE_TEXT.docCheck[language], highlight: `doc:${doc}` }]);
      return;
    }
    setSlots(s => ({ ...s, [doc]: { status: 'checking', file: file.name } }));
    const others = [...readThisSession].filter(([type]) => type !== doc).map(([doc_type, fields]) => ({ doc_type, fields }));
    const res = await checkDocumentPhoto(file, selected.name, doc, profile, others, password);
    if (!res) {
      setSlots(s => ({ ...s, [doc]: { status: 'error', file: file.name } }));
      guide.run([{ text: L('failed'), highlight: `doc:${doc}` }]);
      return;
    }
    if (res.verdict === 'locked_pdf') {
      setSlots(s => ({ ...s, [doc]: { status: 'bad', result: res, file: file.name, locked: file } }));
      guide.run([{ text: res.wrong_password ? L('wrongPassword') : verdictMessage(res, doc, language), highlight: `doc:${doc}` }]);
      return;
    }
    const status: Slot['status'] = res.status === 'verified' ? 'ok' : res.status === 'attention' ? 'attention' : 'bad';
    if (res.status !== 'rejected') readThisSession.set(doc, res.fields);
    const next = { ...slotsRef.current, [doc]: { status, result: res, file: file.name } as Slot };
    slotsRef.current = next;
    setSlots(next);
    if (res.valid && !(profile.verified_docs ?? []).includes(doc)) {
      setProfile({ ...profile, verified_docs: [...(profile.verified_docs ?? []), doc] });
    }
    const steps: GuideStep[] = [{ text: verdictMessage(res, doc, language), highlight: `doc:${doc}`, mood: res.valid ? 'happy' : 'sad' }];
    for (const c of res.checks.filter(c => c.status === 'mismatch').slice(0, 2)) {
      steps.push({ text: checkMessage(c, language), highlight: `doc:${doc}`, mood: 'sad' });
    }
    const pending = docs.find(d => next[d]?.status !== 'ok');
    if (!pending) steps.push({ text: fill(L('allDone'), { scheme: selected.name }), mood: 'happy' });
    else if (res.valid) steps.push({ text: verifyNextText(pending, language), highlight: `doc:${pending}` });
    guide.run(steps);
  };

  const chooseScheme = (next: string) => {
    setCode(next);
    const scheme = options.find(o => o.code === next);
    if (scheme) guide.run(verifyDocsGuide(scheme.name, scheme.doc_types, language));
  };

  return (
    <div className="max-w-4xl mx-auto space-y-5">
      <div className="rounded-3xl p-6 bg-green-100 border border-green-300">
        <h2 className="text-xl font-black text-green-900">🛡️ {L('title')}</h2>
      </div>

      <div className="rounded-3xl p-6 space-y-5 bg-white border border-[#F0EDE8]">
        <label className="block text-xs font-black uppercase tracking-wider text-gray-400">🏛️ {L('scheme')}</label>
        <Highlight id="verify-scheme">
        <select value={selected?.code ?? ''} onChange={e => chooseScheme(e.target.value)}
          className="w-full px-4 py-3 rounded-2xl text-sm font-medium bg-[#FBF8F4] border-2 border-[#F0EDE8]">
          <option value="" disabled>{L('pick')}</option>
          {matched.length > 0 && (
            <optgroup label={L('yours')}>
              {matched.map(o => <option key={o.code} value={o.code}>{o.name}</option>)}
            </optgroup>
          )}
          <optgroup label={L('others')}>
            {others.map(o => <option key={o.code} value={o.code}>{o.name}</option>)}
          </optgroup>
        </select>
        </Highlight>

        {docs.length > 0 ? (
          <>
            <div>
              <div className="flex justify-between text-sm font-bold text-gray-600 mb-2">
                <span>{fill(L('progress'), { n: verified, m: docs.length })}</span>
              </div>
              <div className="h-2.5 rounded-full bg-gray-100 overflow-hidden">
                <div className="h-full rounded-full bg-green-500 transition-all" style={{ width: `${(verified / docs.length) * 100}%` }} />
              </div>
            </div>

            {allDone && (
              <div className="flex items-center gap-3 p-4 rounded-2xl bg-green-50 border-2 border-green-300">
                <CheckCircle2 className="text-green-600 shrink-0" size={28} />
                <p className="font-bold text-green-900 flex-1">{fill(L('allDone'), { scheme: selected!.name })}</p>
                {isFillable(selected!.code) && (
                  <button onClick={() => openForm(selected!.code as 'PMJJBY' | 'PMSBY')}
                    className="shrink-0 px-4 py-2 rounded-xl font-black text-white text-sm" style={{ background: 'linear-gradient(135deg, #059669, #10B981)' }}>
                    📝 {tr(language, { en: 'Fill form', hi: 'फ़ॉर्म भरें', pa: 'ਫ਼ਾਰਮ ਭਰੋ', gu: 'ફોર્મ ભરો' })}
                  </button>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {docs.map(doc => {
                const slot = slots[doc] ?? { status: 'idle' };
                const tone = slot.status === 'ok' ? 'border-green-400 bg-green-50'
                  : slot.status === 'attention' ? 'border-amber-400 bg-amber-50'
                  : slot.status === 'bad' || slot.status === 'error' ? 'border-red-300 bg-red-50' : 'border-[#F0EDE8] bg-[#FBF8F4]';
                const template = slot.result ? templateMessage(slot.result, language) : null;
                return (
                  <Highlight key={doc} id={`doc:${doc}`} className="h-full">
                  <div className={`h-full rounded-2xl border-2 p-4 flex flex-col gap-3 transition-colors ${tone}`}>
                    <div className="flex items-center gap-3">
                      <span className="text-2xl">{DOC_ICONS[doc]}</span>
                      <span className="font-black text-gray-900 flex-1">{docName(doc, language)}</span>
                      {slot.status === 'ok' && <CheckCircle2 className="text-green-600" size={26} />}
                      {slot.status === 'attention' && <AlertTriangle className="text-amber-600" size={26} />}
                      {(slot.status === 'bad' || slot.status === 'error') && <XCircle className="text-red-600" size={26} />}
                      {slot.status === 'checking' && <Loader2 className="text-gray-400 animate-spin" size={24} />}
                    </div>

                    <div className="text-sm min-h-[2.5rem]">
                      {slot.status === 'idle' && <span className="text-gray-400">{L('waiting')}</span>}
                      {slot.status === 'checking' && <span className="text-gray-500">{L('checking')}</span>}
                      {slot.status === 'error' && <span className="font-semibold text-red-700">{slot.offline ? OFFLINE_TEXT.docCheck[language] : L('failed')}</span>}
                      {slot.result && (
                        <span className={`font-semibold ${slot.status === 'ok' ? 'text-green-800' : slot.status === 'attention' ? 'text-amber-900' : 'text-red-700'}`}>
                          {verdictMessage(slot.result, doc, language)}
                          {slot.result.masked_id && <span className="block font-mono text-gray-600">{slot.result.masked_id}</span>}
                        </span>
                      )}
                      {slot.locked && (
                        <form className="mt-2 flex gap-2" onSubmit={e => { e.preventDefault(); void checkFile(doc, slot.locked!, passwords[doc] ?? ''); }}>
                          <input type="password" autoComplete="off" aria-label={L('password')} placeholder={L('password')}
                            value={passwords[doc] ?? ''} onChange={e => setPasswords(p => ({ ...p, [doc]: e.target.value }))}
                            className="flex-1 min-w-0 px-3 py-2 rounded-xl border-2 border-gray-200 bg-white text-sm" />
                          <button type="submit" className="px-4 py-2 rounded-xl text-sm font-bold text-white bg-green-600">{L('open')}</button>
                        </form>
                      )}
                      {slot.locked && slot.result?.wrong_password && <span className="block mt-1 text-red-700">{L('wrongPassword')}</span>}
                      {slot.result && slot.result.status !== 'rejected' && (
                        <ul className="mt-2 space-y-1 text-[13px]">
                          {template && (
                            <li className={slot.result.template.matched ? 'text-green-800' : 'text-amber-900'}>
                              {slot.result.template.matched ? '✓' : '⚠'} {template}
                            </li>
                          )}
                          {slot.result.checks.map((c, k) => (
                            <li key={k} className={c.status === 'match' ? 'text-green-800' : c.status === 'partial' ? 'text-gray-700' : 'font-semibold text-amber-900'}>
                              {c.status === 'match' ? '✓' : c.status === 'partial' ? '≈' : '⚠'} {checkMessage(c, language)}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    <input ref={el => { inputs.current[doc] = el; }} type="file" accept="image/*,application/pdf"
                      className="hidden" onChange={e => onFile(doc, e)} />
                    <div className="mt-auto flex flex-col gap-2">
                      <button onClick={() => setScanning(doc)} disabled={slot.status === 'checking'}
                        className="w-full py-3 rounded-xl font-black text-base flex items-center justify-center gap-2 disabled:opacity-60 text-white"
                        style={{ background: 'linear-gradient(135deg, #059669, #10B981)' }}>
                        <Camera size={20} /> {L('scan')}
                      </button>
                      <button onClick={() => inputs.current[doc]?.click()} disabled={slot.status === 'checking'}
                        className="w-full py-2.5 rounded-xl font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-60 text-green-800 bg-white border-2 border-green-200">
                        <Upload size={16} /> {L('upload')}
                      </button>
                    </div>
                  </div>
                  </Highlight>
                );
              })}
            </div>
          </>
        ) : (
          selected && <p className="text-sm text-gray-500">{L('noDocs')}</p>
        )}

        <p className="flex items-start gap-2 text-xs text-gray-500"><Lock size={14} className="shrink-0 mt-0.5" /> {L('privacy')}</p>
        {scanning && (
          <DocumentScanner doc={scanning} language={language} onCancel={() => setScanning(null)}
            onCapture={file => { const doc = scanning; setScanning(null); void checkFile(doc, file); }} />
        )}
      </div>
    </div>
  );
};
