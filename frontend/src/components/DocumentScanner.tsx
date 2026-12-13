import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, Check, Flashlight, RotateCcw, X } from 'lucide-react';
import { Language } from '../types';
import type { DocType } from '../services/api';
import { speak } from '../services/tts';
import { docName, docNameInSentence } from '../utils/documents';
import { advise, FrameAdvice, frameStats, toGray } from '../utils/frameQuality';
import { markGuided } from '../hooks/useGuide';

type L = Record<Language, string>;
const t = (en: string, hi: string, pa: string, gu: string): L => ({ en, hi, pa, gu });

const T = {
  intro: t('Put your {doc} on a flat surface in good light. Hold the phone above it so the {doc} fills the box, then press the green button.',
    'अपना {doc} रोशनी में किसी समतल जगह पर रखें। फ़ोन ऊपर से ऐसे पकड़ें कि {doc} पूरे डिब्बे में आ जाए, फिर हरा बटन दबाएँ।',
    'ਆਪਣਾ {doc} ਰੋਸ਼ਨੀ ਵਿੱਚ ਕਿਸੇ ਪੱਧਰੀ ਥਾਂ ’ਤੇ ਰੱਖੋ। ਫ਼ੋਨ ਉੱਪਰੋਂ ਇਸ ਤਰ੍ਹਾਂ ਫੜੋ ਕਿ {doc} ਪੂਰੇ ਡੱਬੇ ਵਿੱਚ ਆ ਜਾਵੇ, ਫਿਰ ਹਰਾ ਬਟਨ ਦਬਾਓ।',
    'તમારું {doc} પ્રકાશમાં કોઈ સપાટ જગ્યાએ મૂકો. ફોન ઉપરથી એવી રીતે પકડો કે {doc} આખા ખાનામાં આવી જાય, પછી લીલું બટન દબાવો.'),
  turnOver: t('Front side done. Now turn the card over. When the back is facing up, press the green button.',
    'सामने का हिस्सा हो गया। अब कार्ड पलट दें। जब पीछे का हिस्सा ऊपर हो, तो हरा बटन दबाएँ।',
    'ਅਗਲਾ ਪਾਸਾ ਹੋ ਗਿਆ। ਹੁਣ ਕਾਰਡ ਪਲਟ ਦਿਓ। ਜਦੋਂ ਪਿਛਲਾ ਪਾਸਾ ਉੱਪਰ ਹੋਵੇ, ਤਾਂ ਹਰਾ ਬਟਨ ਦਬਾਓ।',
    'આગળની બાજુ થઈ ગઈ. હવે કાર્ડ ફેરવો. જ્યારે પાછળની બાજુ ઉપર હોય, ત્યારે લીલું બટન દબાવો.'),
  frontDone: t('Front side done', 'सामने का हिस्सा हो गया', 'ਅਗਲਾ ਪਾਸਾ ਹੋ ਗਿਆ', 'આગળની બાજુ થઈ ગઈ'),
  scanBack: t('Scan back side', 'पीछे का हिस्सा स्कैन करें', 'ਪਿਛਲਾ ਪਾਸਾ ਸਕੈਨ ਕਰੋ', 'પાછળની બાજુ સ્કેન કરો'),
  showBack: t('Put the back of the card inside the box, then press the green button.', 'कार्ड का पिछला हिस्सा डिब्बे के अंदर रखें, फिर हरा बटन दबाएँ।',
    'ਕਾਰਡ ਦਾ ਪਿਛਲਾ ਪਾਸਾ ਡੱਬੇ ਦੇ ਅੰਦਰ ਰੱਖੋ, ਫਿਰ ਹਰਾ ਬਟਨ ਦਬਾਓ।', 'કાર્ડની પાછળની બાજુ ખાનાની અંદર રાખો, પછી લીલું બટન દબાવો.'),
  front: t('Step 1 of 2: front side (with your photo)', 'चरण 1/2: सामने का हिस्सा (आपकी फ़ोटो वाला)',
    'ਕਦਮ 1/2: ਅਗਲਾ ਪਾਸਾ (ਤੁਹਾਡੀ ਫ਼ੋਟੋ ਵਾਲਾ)', 'પગલું 1/2: આગળની બાજુ (તમારા ફોટાવાળી)'),
  back: t('Step 2 of 2: back side (with your address)', 'चरण 2/2: पीछे का हिस्सा (पते वाला)',
    'ਕਦਮ 2/2: ਪਿਛਲਾ ਪਾਸਾ (ਪਤੇ ਵਾਲਾ)', 'પગલું 2/2: પાછળની બાજુ (સરનામાવાળી)'),
  backPhone: t('Now take a photo of the back of the card (with your address).', 'अब कार्ड के पीछे के हिस्से (पते वाले) की फ़ोटो लें।',
    'ਹੁਣ ਕਾਰਡ ਦੇ ਪਿਛਲੇ ਪਾਸੇ (ਪਤੇ ਵਾਲੇ) ਦੀ ਫ਼ੋਟੋ ਲਓ।', 'હવે કાર્ડની પાછળની બાજુ (સરનામાવાળી) નો ફોટો લો.'),
  review: t('Is the writing clear? Use this photo, or take it again.', 'क्या लिखावट साफ़ है? यही फ़ोटो भेजें, या फिर से लें।',
    'ਕੀ ਲਿਖਤ ਸਾਫ਼ ਹੈ? ਇਹੀ ਫ਼ੋਟੋ ਭੇਜੋ, ਜਾਂ ਮੁੜ ਲਓ।', 'શું લખાણ સ્પષ્ટ છે? આ જ ફોટો મોકલો, અથવા ફરી લો.'),
  use: t('Use this photo', 'यही फ़ोटो भेजें', 'ਇਹੀ ਫ਼ੋਟੋ ਭੇਜੋ', 'આ જ ફોટો મોકલો'),
  retake: t('Take again', 'फिर से लें', 'ਮੁੜ ਲਓ', 'ફરી લો'),
  skipBack: t('Skip back side', 'पीछे का हिस्सा छोड़ें', 'ਪਿਛਲਾ ਪਾਸਾ ਛੱਡੋ', 'પાછળની બાજુ છોડો'),
  shutter: t('Take photo', 'फ़ोटो लें', 'ਫ਼ੋਟੋ ਲਓ', 'ફોટો લો'),
  light: t('Light', 'रोशनी', 'ਰੋਸ਼ਨੀ', 'લાઇટ'),
  close: t('Close', 'बंद करें', 'ਬੰਦ ਕਰੋ', 'બંધ કરો'),
  starting: t('Opening the camera…', 'कैमरा खुल रहा है…', 'ਕੈਮਰਾ ਖੁੱਲ੍ਹ ਰਿਹਾ ਹੈ…', 'કેમેરા ખૂલી રહ્યો છે…'),
  noCamera: t("The camera could not be opened here. Use your phone's camera app instead.", 'यहाँ कैमरा नहीं खुल सका। फ़ोन का कैमरा ऐप इस्तेमाल करें।',
    'ਇੱਥੇ ਕੈਮਰਾ ਨਹੀਂ ਖੁੱਲ੍ਹ ਸਕਿਆ। ਫ਼ੋਨ ਦੀ ਕੈਮਰਾ ਐਪ ਵਰਤੋ।', 'અહીં કેમેરા ખૂલી શક્યો નહીં. ફોનની કેમેરા એપ વાપરો.'),
  phoneCamera: t('Open phone camera', 'फ़ोन का कैमरा खोलें', 'ਫ਼ੋਨ ਦਾ ਕੈਮਰਾ ਖੋਲ੍ਹੋ', 'ફોનનો કેમેરા ખોલો'),
};

const TIPS: Record<FrameAdvice, L> = {
  empty: t('Put the {doc} inside the box.', '{doc} को डिब्बे के अंदर रखें।', '{doc} ਨੂੰ ਡੱਬੇ ਦੇ ਅੰਦਰ ਰੱਖੋ।', '{doc} ને ખાનાની અંદર રાખો.'),
  closer: t('Move the phone closer.', 'फ़ोन थोड़ा पास लाएँ।', 'ਫ਼ੋਨ ਥੋੜ੍ਹਾ ਨੇੜੇ ਲਿਆਓ।', 'ફોન થોડો નજીક લાવો.'),
  dark: t('It is too dark. Move to a brighter place.', 'बहुत अंधेरा है। रोशनी वाली जगह पर जाएँ।', 'ਬਹੁਤ ਹਨੇਰਾ ਹੈ। ਰੋਸ਼ਨੀ ਵਾਲੀ ਥਾਂ ’ਤੇ ਜਾਓ।', 'બહુ અંધારું છે. પ્રકાશવાળી જગ્યાએ જાઓ.'),
  blurry: t('Hold the phone steady so the writing is clear.', 'फ़ोन स्थिर रखें ताकि लिखावट साफ़ दिखे।', 'ਫ਼ੋਨ ਸਥਿਰ ਰੱਖੋ ਤਾਂ ਜੋ ਲਿਖਤ ਸਾਫ਼ ਦਿਸੇ।', 'ફોન સ્થિર રાખો જેથી લખાણ સ્પષ્ટ દેખાય.'),
  still: t('Hold still.', 'हिलाएँ नहीं, स्थिर रखें।', 'ਹਿਲਾਓ ਨਾ, ਸਥਿਰ ਰੱਖੋ।', 'હલાવશો નહીં, સ્થિર રાખો.'),
  ready: t('Looks good. Press the green button.', 'ठीक है। हरा बटन दबाएँ।', 'ਠੀਕ ਹੈ। ਹਰਾ ਬਟਨ ਦਬਾਓ।', 'બરાબર છે. લીલું બટન દબાવો.'),
};

/** Cards (Aadhaar, PAN) are 85.6 x 54 mm; everything else is framed as a portrait page. */
const CARD_DOCS: DocType[] = ['aadhaar', 'pan'];
const ANALYSIS_WIDTH = 320;
const TIP_GAP_MS = 3500;     // spoken tips no more often than this

const fill = (s: string, v: Record<string, string>) => s.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '');

interface Props {
  doc: DocType;
  language: Language;
  onCapture: (file: File) => void;
  onCancel: () => void;
}

type Box = { x: number; y: number; w: number; h: number };

/**
 * Full-screen document scanner: live camera, a frame shaped like the document and spoken tips. The photo
 * is only taken when the user presses the button. Aadhaar asks for both sides and sends them as one image. Falls back to the phone's camera app if the camera can't open.
 */
export const DocumentScanner: React.FC<Props> = ({ doc, language: lang, onCapture, onCancel }) => {
  const twoSided = doc === 'aadhaar';
  const aspect = CARD_DOCS.includes(doc) ? 85.6 / 54 : 0.72;
  const docText = docNameInSentence(doc, lang);

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const prevGray = useRef<Float32Array | null>(null);
  /** A photo is being saved: ignore further presses until it is done. */
  const saving = useRef(false);
  const lastTip = useRef<{ key: string; at: number }>({ key: '', at: 0 });
  const shots = useRef<Blob[]>([]);
  const fallbackInput = useRef<HTMLInputElement>(null);

  // 'turn': front taken, waiting for the user to turn the card over and press "scan back side".
  const [phase, setPhase] = useState<'starting' | 'live' | 'turn' | 'review' | 'error'>('starting');
  const [frontUrl, setFrontUrl] = useState<string | null>(null);
  const [side, setSide] = useState<'front' | 'back'>('front');
  const [advice, setAdvice] = useState<FrameAdvice>('empty');
  const [preview, setPreview] = useState<{ url: string; blob: Blob } | null>(null);
  const [torch, setTorch] = useState<boolean | null>(null);  // null: the camera has no light
  const [flash, setFlash] = useState(false);

  const say = useCallback((text: string, holdTipsMs = 0) => {
    speak(text, lang);
    lastTip.current = { key: text, at: Date.now() + holdTipsMs };
  }, [lang]);

  // Open the back camera; tell the user what to do.
  useEffect(() => {
    markGuided('verify');  // the user is past the tab's tour: it must not talk over the scanner
    let cancelled = false;
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('no camera API');
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false,
        });
        if (cancelled) { stream.getTracks().forEach(tr => tr.stop()); return; }
        streamRef.current = stream;
        const video = videoRef.current!;
        video.srcObject = stream;
        await video.play();
        const caps = (stream.getVideoTracks()[0].getCapabilities?.() ?? {}) as { torch?: boolean };
        setTorch(caps.torch ? false : null);
        setPhase('live');
        say(fill(T.intro[lang], { doc: docText }), 6000);
      } catch (err) {
        console.warn('[Scanner] camera unavailable', err);
        if (!cancelled) setPhase('error');
      }
    })();
    return () => {
      cancelled = true;
      streamRef.current?.getTracks().forEach(tr => tr.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Where the on-screen frame lies in the video's own pixels (the video is shown with object-fit: cover). */
  const frameInVideo = useCallback((): Box | null => {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return null;
    const cw = v.clientWidth, ch = v.clientHeight;
    const scale = Math.max(cw / v.videoWidth, ch / v.videoHeight);
    const ox = (cw - v.videoWidth * scale) / 2, oy = (ch - v.videoHeight * scale) / 2;
    const box = frameOnScreen(cw, ch, aspect);
    return { x: (box.x - ox) / scale, y: (box.y - oy) / scale, w: box.w / scale, h: box.h / scale };
  }, [aspect]);

  const grab = useCallback((box: Box, width: number, margin = 0): HTMLCanvasElement => {
    const v = videoRef.current!;
    const mx = box.w * margin, my = box.h * margin;
    const sx = Math.max(0, box.x - mx), sy = Math.max(0, box.y - my);
    const sw = Math.min(v.videoWidth - sx, box.w + 2 * mx), sh = Math.min(v.videoHeight - sy, box.h + 2 * my);
    const c = document.createElement('canvas');
    c.width = Math.round(width);
    c.height = Math.round(width * sh / sw);
    c.getContext('2d')!.drawImage(v, sx, sy, sw, sh, 0, 0, c.width, c.height);
    return c;
  }, []);

  const finish = useCallback(async (parts: Blob[]) => {
    const blob = parts.length === 1 ? parts[0] : await stitch(parts);
    setPreview({ url: URL.createObjectURL(blob), blob });
    setPhase('review');
    say(T.review[lang]);
  }, [lang, say]);

  const capture = useCallback(() => {
    const box = frameInVideo();
    if (!box || saving.current || shots.current.length >= (twoSided ? 2 : 1)) return;
    saving.current = true;
    // Full resolution, cropped to the frame plus a margin: people rarely fit the card exactly, and a cut-off edge loses letters.
    grab(box, box.w * 1.2, 0.1).toBlob(blob => {
      saving.current = false;
      if (!blob) return;
      navigator.vibrate?.(80);
      setFlash(true); window.setTimeout(() => setFlash(false), 180);
      prevGray.current = null;
      shots.current = [...shots.current, blob];
      if (twoSided && shots.current.length === 1) {
        // Stop here and ask: the back is only scanned after the user says the card is turned over.
        setFrontUrl(URL.createObjectURL(blob));
        setPhase('turn');
        say(T.turnOver[lang]);
      } else {
        void finish(shots.current);
      }
    }, 'image/jpeg', 0.92);
  }, [finish, frameInVideo, grab, lang, say, twoSided]);

  // Watch the frame a few times a second to give one tip at a time. It never takes the photo itself.
  useEffect(() => {
    if (phase !== 'live') return;
    const timer = window.setInterval(() => {
      const box = frameInVideo();
      if (!box) return;
      const small = grab(box, ANALYSIS_WIDTH);
      const data = small.getContext('2d')!.getImageData(0, 0, small.width, small.height);
      const gray = toGray(data.data, small.width, small.height);
      const now = Date.now();
      const next = advise(frameStats(gray, small.width, small.height, prevGray.current));
      prevGray.current = gray;
      setAdvice(next);
      if (next === 'ready') return;
      const tip = fill(TIPS[next][lang], { doc: docText });
      const last = lastTip.current;
      if (now - last.at > TIP_GAP_MS && (tip !== last.key || now - last.at > 2 * TIP_GAP_MS)) say(tip);
    }, 250);
    return () => window.clearInterval(timer);
  }, [docText, frameInVideo, grab, lang, phase, say]);

  const scanBack = () => {
    setSide('back');
    prevGray.current = null;
    setPhase('live');
    say(T.showBack[lang], 2500);
  };

  const retake = () => {
    if (preview) URL.revokeObjectURL(preview.url);
    shots.current = []; setPreview(null); setSide('front');
    if (frontUrl) URL.revokeObjectURL(frontUrl);
    setFrontUrl(null);
    setPhase(streamRef.current ? 'live' : 'error');  // without a live camera, back to the phone's camera app
  };

  const use = () => {
    if (!preview) return;
    onCapture(new File([preview.blob], `${doc}-scan.jpg`, { type: 'image/jpeg' }));
  };

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || torch === null) return;
    try {
      await track.applyConstraints({ advanced: [{ torch: !torch } as MediaTrackConstraintSet] });
      setTorch(!torch);
    } catch { setTorch(null); }
  };

  const ring = advice === 'ready' ? '#22C55E' : advice === 'empty' ? '#FFFFFF' : '#F59E0B';

  return (
    <div className="fixed inset-0 z-[130] bg-black text-white flex flex-col" role="dialog" aria-modal="true" aria-label={docText}>
      <div className="flex items-center justify-between px-4 py-3 bg-black/70 z-10">
        <div>
          <p className="font-black text-lg">{docName(doc, lang)}</p>
          {twoSided && phase !== 'review' && <p className="text-sm text-white/80">{side === 'front' ? T.front[lang] : T.back[lang]}</p>}
        </div>
        <button onClick={onCancel} aria-label={T.close[lang]} className="p-2 rounded-full bg-white/15"><X size={24} /></button>
      </div>

      <div className="relative flex-1 overflow-hidden">
        <video ref={videoRef} playsInline muted autoPlay className="absolute inset-0 w-full h-full object-cover" />

        {phase === 'live' && <FrameOverlay aspect={aspect} color={ring} />}
        {flash && <div className="absolute inset-0 bg-white/70" />}

        {phase === 'starting' && <p className="absolute inset-0 flex items-center justify-center text-lg">{T.starting[lang]}</p>}

        {phase === 'live' && (
          <p aria-live="polite" className="absolute left-4 right-4 bottom-4 text-center text-lg font-bold px-4 py-3 rounded-2xl"
            style={{ background: 'rgba(0,0,0,0.65)', color: ring }}>
            {fill(TIPS[advice][lang], { doc: docText })}
          </p>
        )}

        {phase === 'turn' && frontUrl && (
          <div className="absolute inset-0 bg-black flex flex-col items-center justify-center gap-4 p-5 text-center">
            <p className="flex items-center gap-2 text-xl font-black text-green-400"><Check size={26} /> {T.frontDone[lang]}</p>
            <img src={frontUrl} alt="" className="max-w-[80%] max-h-[40%] object-contain rounded-xl border-2 border-green-500" />
            <p className="text-lg font-bold leading-snug">{T.turnOver[lang]}</p>
          </div>
        )}

        {phase === 'review' && preview && (
          <div className="absolute inset-0 bg-black flex items-center justify-center p-4">
            <img src={preview.url} alt="" className="max-w-full max-h-full object-contain rounded-xl" />
          </div>
        )}

        {phase === 'error' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-5 p-6 text-center">
            <Camera size={48} />
            <p className="text-lg">{T.noCamera[lang]}</p>
            {twoSided && <p className="text-base font-bold text-amber-300">{side === 'front' ? T.front[lang] : T.back[lang]}</p>}
            <input ref={fallbackInput} type="file" accept="image/*" capture="environment" className="hidden"
              onChange={e => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (!f) return;
                shots.current = [...shots.current, f];
                if (twoSided && shots.current.length === 1) { setSide('back'); say(T.backPhone[lang]); }
                else void finish(shots.current);
              }} />
            <button onClick={() => fallbackInput.current?.click()} className="px-6 py-4 rounded-2xl font-black text-lg bg-green-600">
              {T.phoneCamera[lang]}
            </button>
            {twoSided && side === 'back' && (
              <button onClick={() => void finish(shots.current)} className="text-sm font-bold underline">{T.skipBack[lang]}</button>
            )}
          </div>
        )}
      </div>

      <div className="flex items-center justify-around gap-3 px-4 py-5 bg-black/80">
        {phase === 'live' && (
          <>
            <button onClick={toggleTorch} disabled={torch === null} aria-pressed={!!torch}
              className={`flex flex-col items-center text-xs gap-1 ${torch === null ? 'invisible' : ''}`}>
              <span className={`p-3 rounded-full ${torch ? 'bg-yellow-400 text-black' : 'bg-white/15'}`}><Flashlight size={22} /></span>{T.light[lang]}
            </button>
            <button onClick={capture} className="flex flex-col items-center gap-1 text-sm font-bold active:scale-95">
              <span className="w-20 h-20 rounded-full border-[6px] border-white bg-green-600 flex items-center justify-center"><Camera size={32} /></span>
              {T.shutter[lang]}
            </button>
            {twoSided && side === 'back'
              ? <button onClick={() => void finish(shots.current)} className="text-sm font-bold underline">{T.skipBack[lang]}</button>
              : <span className="w-16" />}
          </>
        )}
        {phase === 'turn' && (
          <div className="flex-1 flex flex-col items-center gap-3">
            <button onClick={scanBack} className="w-full flex items-center justify-center gap-2 py-5 rounded-2xl font-black text-xl bg-green-600 animate-pulse">
              <Camera size={26} /> {T.scanBack[lang]}
            </button>
            <button onClick={() => void finish(shots.current)} className="text-sm font-bold underline text-white/80">{T.skipBack[lang]}</button>
          </div>
        )}
        {phase === 'review' && (
          <>
            <button onClick={retake} className="flex-1 flex items-center justify-center gap-2 py-4 rounded-2xl font-bold text-lg bg-white/15">
              <RotateCcw size={22} /> {T.retake[lang]}
            </button>
            <button onClick={use} className="flex-1 flex items-center justify-center gap-2 py-4 rounded-2xl font-black text-lg bg-green-600">
              <Check size={22} /> {T.use[lang]}
            </button>
          </>
        )}
      </div>
    </div>
  );
};

/** The frame's position on screen: as large as fits, a little above centre. */
function frameOnScreen(cw: number, ch: number, aspect: number): Box {
  let w = cw * 0.88, h = w / aspect;
  if (h > ch * 0.78) { h = ch * 0.78; w = h * aspect; }
  return { x: (cw - w) / 2, y: (ch - h) / 2 - ch * 0.04, w, h };
}

const FrameOverlay: React.FC<{ aspect: number; color: string }> = ({ aspect, color }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<Box | null>(null);
  useEffect(() => {
    const update = () => { const el = ref.current; if (el) setBox(frameOnScreen(el.clientWidth, el.clientHeight, aspect)); };
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [aspect]);
  return (
    <div ref={ref} className="absolute inset-0 pointer-events-none">
      {box && (
        <div className="absolute rounded-2xl transition-colors" style={{
          left: box.x, top: box.y, width: box.w, height: box.h, border: `4px solid ${color}`,
          boxShadow: '0 0 0 9999px rgba(0,0,0,0.55)',
        }} />
      )}
    </div>
  );
};

/** Front above back, on white, as one image: the server reads each side separately. */
async function stitch(parts: Blob[]): Promise<Blob> {
  const images = await Promise.all(parts.map(b => createImageBitmap(b)));
  // Phone-camera photos can be 12 MP each; 2400 px wide keeps the text sharp and the check quick.
  const width = Math.min(2400, Math.max(...images.map(i => i.width)));
  const heights = images.map(i => Math.round(i.height * width / i.width));
  const gap = Math.round(width * 0.06);
  const c = document.createElement('canvas');
  c.width = width;
  c.height = heights.reduce((a, b) => a + b, 0) + gap * (images.length - 1);
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, c.width, c.height);
  let y = 0;
  images.forEach((img, k) => { g.drawImage(img, 0, y, width, heights[k]); y += heights[k] + gap; });
  return new Promise(resolve => c.toBlob(b => resolve(b!), 'image/jpeg', 0.92));
}
