import { Language } from '../types';
import { API_ORIGIN } from '../config/api';
import type { VisemeTrack } from '../utils/visemes';
import { getAudioContext } from '../utils/audioContext';

const TTS_LANG_MAP: Record<Language, string> = {
  en: 'en-IN',
  hi: 'hi-IN',
  pa: 'pa-IN',
  gu: 'gu-IN',
};

const API_BASE = API_ORIGIN;

type TtsCategory = 'choose_language' | 'welcome' | 'chat_response' | 'generic';
type PresetKey = 'choose_language' | 'welcome';

interface SpeakOptions {
  category?: TtsCategory;
  cacheKey?: string;
}

const PRESET_LIPSYNC_TEXT: Record<PresetKey, Record<Language, string>> = {
  choose_language: {
    en: 'Namaste! Please choose your language. Hindi, English, Punjabi, or Gujarati.',
    hi: 'Please select your language. Hindi, English, Punjabi, or Gujarati.',
    pa: 'Please select your language. Hindi, English, Punjabi, or Gujarati.',
    gu: 'Please select your language. Hindi, English, Punjabi, or Gujarati.',
  },
  welcome: {
    en: 'Hello! How can I help you today?',
    hi: 'नमस्ते! मैं आपकी कैसे मदद कर सकती हूँ?',
    pa: 'ਸਤ ਸ੍ਰੀ ਅਕਾਲ! ਮੈਂ ਤੁਹਾਡੀ ਕਿਵੇਂ ਮਦਦ ਕਰ ਸਕਦੀ ਹਾਂ?',
    gu: 'નમસ્તે! હું આજે તમારી કેવી રીતે મદદ કરી શકું?',
  },
};

let isSpeakingCallback: ((val: boolean) => void) | null = null;
let isCancelled = false;
let lastText = '';
let lastLang: Language = 'en';
let lastOptions: SpeakOptions | undefined;
let activeAudio: HTMLAudioElement | null = null;
let activeSpeechTimeout: number | null = null;
let lastSegments: SpeechSegment[] | null = null;
// Bumped by stopSpeaking(): async steps of an older request check it and give up.
let speechGeneration = 0;

export type SpeechMood = 'neutral' | 'happy' | 'sad';
export interface SpeechSegment {
  text: string;
  /** What is said aloud: a shorter, spoken version (no links or symbols). Falls back to `text`. */
  say?: string;
  mood?: SpeechMood;
}
export interface AvatarSpeakOptions {
  /** Rhubarb mouth shapes from the backend; absent → built from the audio. */
  track?: VisemeTrack | null;
  /** Rhubarb shapes still on their way: the avatar starts with audio-based shapes and switches when they arrive. */
  trackLater?: Promise<VisemeTrack | null>;
  mood?: SpeechMood;
}
interface PlayExtras {
  visemes?: () => Promise<VisemeTrack | null>;
  mood?: SpeechMood;
  /** More segments follow: don't report "stopped speaking" at the end of this one. */
  continues?: boolean;
}

export function registerSpeakingCallback(cb: (val: boolean) => void) {
  isSpeakingCallback = cb;
}

type AvatarSpeaker = {
  speak: (buf: AudioBuffer, text: string, lang: Language, opts?: AvatarSpeakOptions) => boolean | void;
  stop?: () => void;
  element?: () => HTMLElement | null;
};

const avatarSpeakers: AvatarSpeaker[] = [];

function visibleArea(el: HTMLElement | null | undefined): number {
  if (!el || !el.isConnected) return 0;
  const r = el.getBoundingClientRect(); // 0×0 when hidden (e.g. the sidebar on phones)
  return r.width * r.height;
}

/** Avatars to try, best first: the largest visible one, then ones without a box (newest first). */
function avatarCandidates(): AvatarSpeaker[] {
  const withBox = avatarSpeakers
    .filter(a => a.element)
    .map(a => ({ a, area: visibleArea(a.element!()) }))
    .filter(x => x.area > 0)
    .sort((x, y) => y.area - x.area)
    .map(x => x.a);
  const withoutBox = avatarSpeakers.filter(a => !a.element).reverse();
  return [...withBox, ...withoutBox];
}

export function registerAudioBufferCallback(
  speak: AvatarSpeaker['speak'],
  stop?: () => void,
  element?: () => HTMLElement | null,
) {
  const entry: AvatarSpeaker = { speak, stop, element };
  avatarSpeakers.push(entry);
  return () => {
    const i = avatarSpeakers.indexOf(entry);
    if (i >= 0) avatarSpeakers.splice(i, 1);
  };
}

function finishSpeech(onEnd?: () => void, continues = false) {
  if (!isCancelled) {
    if (!continues) isSpeakingCallback?.(false);
    onEnd?.();
  }
}

// Rhubarb gets this long before the audio starts; after that the audio starts with
// mouth shapes built in the browser and Rhubarb's replace them when they arrive.
const VISEME_GRACE_MS = 250;
const VISEME_TIMEOUT_MS = 4000;

function isVisemeTrack(t: any): t is VisemeTrack {
  return t && Array.isArray(t.visemes) && Array.isArray(t.vtimes) && Array.isArray(t.vdurations)
    && t.visemes.length > 0 && t.visemes.length === t.vtimes.length && t.vtimes.length === t.vdurations.length;
}

/** Never blocks audio for long: gives up after VISEME_TIMEOUT_MS and returns null. */
async function fetchVisemes(path: string, init?: RequestInit): Promise<VisemeTrack | null> {
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), VISEME_TIMEOUT_MS);
  try {
    const res = await fetch(`${API_BASE}${path}`, { ...init, signal: ctrl.signal });
    // No timings for this clip and no Rhubarb on the server: the avatar uses the audio instead.
    if (!res.ok) return null;
    const track = await res.json();
    return isVisemeTrack(track) ? track : null;
  } catch {
    return null; // timed out or offline: the avatar builds mouth shapes from the audio
  } finally {
    window.clearTimeout(timer);
  }
}

async function playThroughAvatar(
  blob: Blob, text: string, lang: Language, onEnd: (() => void) | undefined, extras: PlayExtras, gen: number,
): Promise<boolean> {
  const candidates = avatarCandidates();
  if (candidates.length === 0) return false;
  try {
    const trackLater = extras.visemes ? extras.visemes() : Promise.resolve(null);
    const buf = await blob.arrayBuffer().then((data) => getAudioContext().decodeAudioData(data));
    const pending = Symbol('pending');
    const track = await Promise.race([
      trackLater,
      new Promise<typeof pending>(resolve => window.setTimeout(() => resolve(pending), VISEME_GRACE_MS)),
    ]);
    if (isCancelled || gen !== speechGeneration) return true;
    const opts: AvatarSpeakOptions = track === pending
      ? { track: null, trackLater, mood: extras.mood }
      : { track, mood: extras.mood };
    // The first avatar that is ready plays it; if none is (still loading), play plain audio.
    if (!candidates.some(a => a.speak(buf, text, lang, opts) !== false)) return false;
    activeSpeechTimeout = window.setTimeout(() => {
      activeSpeechTimeout = null;
      finishSpeech(onEnd, extras.continues);
    }, buf.duration * 1000 + 300);
    return true;
  } catch (err) {
    console.warn('[TTS] Avatar playback failed, using plain audio:', err);
    return false;
  }
}

function stripMarkdown(text: string): string {
  return text
    // Tables: drop separator rows (|---|:--:|), turn cell borders into pauses
    .replace(/^[ \t]*\|?[ \t:|-]*-{2,}[ \t:|-]*\|?[ \t]*$/gm, '')
    .replace(/^[ \t]*\|[ \t]*/gm, '')
    .replace(/[ \t]*\|[ \t]*$/gm, '.')
    .replace(/[ \t]*\|[ \t]*/g, ', ')
    .replace(/#{1,6}\s*/g, '')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/\*(.*?)\*/g, '$1')
    .replace(/`{1,3}[\s\S]*?`{1,3}/g, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/^\s*\d+\.\s+/gm, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/_{1,2}(.*?)_{1,2}/g, '$1')
    .replace(/>\s*/g, '')
    .replace(/\n{2,}/g, '. ')
    .replace(/\n/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .replace(/\.(\s*\.)+/g, '.')
    .trim();
}

function splitIntoSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?।])\s+/)
    .map(sentence => sentence.trim())
    .filter(sentence => sentence.length > 1);
}

/**
 * Splits speech into pieces of at most ~maxChars at sentence ends (then commas), so the
 * first piece's audio arrives quickly and later pieces are made while earlier ones play.
 */
function chunkForSpeech(text: string, maxChars = 220): string[] {
  const sentences = text.split(/(?<=[.!?।])\s+/).map(s => s.trim()).filter(Boolean);
  const pieces: string[] = [];
  for (const sentence of sentences) {
    if (sentence.length <= maxChars) {
      pieces.push(sentence);
      continue;
    }
    let current = '';
    for (const part of sentence.split(/(?<=[,;:])\s+/)) {
      if (current && current.length + part.length + 1 > maxChars) {
        pieces.push(current);
        current = part;
      } else {
        current = current ? `${current} ${part}` : part;
      }
    }
    if (current) pieces.push(current);
  }
  const chunks: string[] = [];
  for (const piece of pieces) {
    const last = chunks[chunks.length - 1];
    // The first chunk stays short so speech starts as soon as possible.
    const limit = chunks.length === 1 ? maxChars / 2 : maxChars;
    if (last !== undefined && last.length + piece.length + 1 <= limit) chunks[chunks.length - 1] = `${last} ${piece}`;
    else chunks.push(piece);
  }
  return chunks;
}

function getVoice(lang: Language): SpeechSynthesisVoice | null {
  const voices = window.speechSynthesis.getVoices();
  const langCode = TTS_LANG_MAP[lang];
  const prefix = langCode.split('-')[0];

  return (
    voices.find(voice => voice.lang === langCode) ||
    voices.find(voice => voice.lang.startsWith(prefix)) ||
    voices[0] ||
    null
  );
}

async function playBlob(blob: Blob, text: string, lang: Language, onEnd?: () => void, extras: PlayExtras = {}): Promise<void> {
  if (isCancelled) return;
  const gen = speechGeneration;
  if (await playThroughAvatar(blob, text, lang, onEnd, extras, gen)) return;
  if (isCancelled || gen !== speechGeneration) return;

  const url = URL.createObjectURL(blob);
  const audio = new Audio(url);
  activeAudio = audio;

  audio.onended = () => {
    URL.revokeObjectURL(url);
    if (activeAudio === audio) activeAudio = null;
    finishSpeech(onEnd, extras.continues);
  };

  audio.onerror = () => {
    URL.revokeObjectURL(url);
    if (activeAudio === audio) activeAudio = null;
    finishSpeech(onEnd, extras.continues);
  };

  try {
    await audio.play();
  } catch (err) {
    console.warn('[TTS] Audio autoplay blocked:', err);
  }
}

interface FetchedSpeech {
  blob: Blob;
  visemes: () => Promise<VisemeTrack | null>;
}

/** Fetches TTS audio; `context` is the neighbouring text so intonation carries across chunks. */
async function fetchSpeech(
  text: string, lang: Language, options?: SpeakOptions, context?: { previous?: string; next?: string },
): Promise<FetchedSpeech> {
  const body = JSON.stringify({
    text,
    lang,
    category: options?.category || 'generic',
    cache_key: options?.cacheKey || null,
    previous_text: context?.previous || null,
    next_text: context?.next || null,
  });
  const response = await fetch(`${API_BASE}/api/tts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
  });

  if (!response.ok) {
    const responseText = await response.text();
    let detail = responseText;
    try {
      const json = JSON.parse(responseText);
      detail = json.detail || json.message || responseText;
    } catch {
      /* not JSON */
    }
    throw new Error(detail || `TTS request failed with ${response.status}`);
  }

  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('audio')) {
    throw new Error('Backend TTS did not return audio.');
  }

  return {
    blob: await response.blob(),
    visemes: () => fetchVisemes('/api/tts/visemes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    }),
  };
}

async function speakWithBackend(text: string, lang: Language, onEnd?: () => void, options?: SpeakOptions): Promise<void> {
  const gen = speechGeneration;
  const speech = await fetchSpeech(text, lang, options);
  if (gen !== speechGeneration) return;
  await playBlob(speech.blob, text, lang, onEnd, { visemes: speech.visemes });
}

async function speakPreset(presetKey: PresetKey, lang: Language, onEnd?: () => void): Promise<void> {
  stopSpeaking();
  isCancelled = false;

  lastText = PRESET_LIPSYNC_TEXT[presetKey]?.[lang] || PRESET_LIPSYNC_TEXT[presetKey]?.['en'] || '';
  lastLang = lang;
  lastOptions = { category: presetKey };
  lastSegments = null;
  isSpeakingCallback?.(true);
  const gen = speechGeneration;

  try {
    const response = await fetch(`${API_BASE}/api/tts/preset/${presetKey}/${lang}`);
    if (!response.ok) {
      throw new Error(await response.text());
    }

    const blob = await response.blob();
    if (gen !== speechGeneration) return;
    await playBlob(blob, lastText, lang, onEnd, {
      visemes: () => fetchVisemes(`/api/tts/preset/${presetKey}/${lang}/visemes`),
    });
  } catch (err) {
    if (gen !== speechGeneration) return;
    const message = err instanceof Error ? err.message : String(err);
    console.warn(`[TTS] Preset '${presetKey}' failed, using browser fallback:`, message);
    if (presetKey === 'choose_language') {
      speakWithBrowserTTS(PRESET_LIPSYNC_TEXT['choose_language']['en'], 'en', onEnd);
    } else if (presetKey === 'welcome') {
      speakWithBrowserTTS(PRESET_LIPSYNC_TEXT['welcome'][lang] || PRESET_LIPSYNC_TEXT['welcome']['en'], lang, onEnd);
    } else {
      isSpeakingCallback?.(false);
      onEnd?.();
    }
  }
}

function speakSentences(sentences: string[], lang: Language, index: number, onEnd?: () => void) {
  if (isCancelled || index >= sentences.length) {
    if (!isCancelled) {
      isSpeakingCallback?.(false);
      onEnd?.();
    }
    return;
  }

  const utterance = new SpeechSynthesisUtterance(sentences[index]);
  const voice = getVoice(lang);
  if (voice) {
    utterance.voice = voice;
    utterance.lang = voice.lang;
  } else {
    utterance.lang = TTS_LANG_MAP[lang];
  }

  utterance.rate = lang === 'en' ? 0.9 : 0.82;
  utterance.pitch = 1.05;
  utterance.onend = () => {
    if (!isCancelled) {
      speakSentences(sentences, lang, index + 1, onEnd);
    }
  };
  utterance.onerror = () => {
    if (!isCancelled) {
      speakSentences(sentences, lang, index + 1, onEnd);
    }
  };

  window.speechSynthesis.speak(utterance);
}

function speakWithBrowserTTS(text: string, lang: Language, onEnd?: () => void): void {
  if (!window.speechSynthesis) {
    isSpeakingCallback?.(false);
    onEnd?.();
    return;
  }

  const sentences = splitIntoSentences(text);
  if (sentences.length === 0) {
    isSpeakingCallback?.(false);
    onEnd?.();
    return;
  }

  const start = () => speakSentences(sentences, lang, 0, onEnd);
  const voices = window.speechSynthesis.getVoices();

  if (voices.length > 0) {
    start();
    return;
  }

  window.speechSynthesis.onvoiceschanged = () => {
    window.speechSynthesis.onvoiceschanged = null;
    if (!isCancelled) start();
  };

  setTimeout(() => {
    if (!isCancelled && window.speechSynthesis.getVoices().length > 0) {
      start();
    }
  }, 300);
}

export async function speakWelcome(lang: Language, onEnd?: () => void): Promise<void> {
  await speakPreset('welcome', lang, onEnd);
}

export async function speakChooseLanguage(onEnd?: () => void): Promise<void> {
  await speakPreset('choose_language', 'en', onEnd);
}

export function replayLast(): void {
  if (lastSegments) {
    speakSegments(lastSegments, lastLang, undefined, lastOptions);
  } else if (lastText) {
    speak(lastText, lastLang, undefined, lastOptions);
  }
}

/**
 * Speaks an AI reply segment by segment, each with its own avatar mood. The next
 * segment's audio is fetched while the current one plays, so speech starts sooner.
 */
export function speakSegments(segments: SpeechSegment[], lang: Language, onEnd?: () => void, options?: SpeakOptions,
  onSegmentStart?: (index: number) => void): void {
  stopSpeaking();
  isCancelled = false;
  const gen = speechGeneration;
  lastText = segments.map(s => s.text).join('\n\n');
  lastLang = lang;
  lastOptions = options;
  lastSegments = segments;

  const parts = segments.flatMap((s, seg) =>
    chunkForSpeech(stripMarkdown(s.say?.trim() || s.text)).map(text => ({ text, mood: s.mood, seg })),
  );
  if (parts.length === 0) {
    onEnd?.();
    return;
  }
  isSpeakingCallback?.(true);

  const fetches: Promise<FetchedSpeech>[] = [];
  const fetchPart = (i: number) => (fetches[i] ??= fetchSpeech(parts[i].text, lang, options, {
    previous: parts[i - 1]?.text,
    next: parts[i + 1]?.text,
  }));

  const playPart = async (i: number): Promise<void> => {
    if (gen !== speechGeneration) return;
    if (i >= parts.length) {
      finishSpeech(onEnd);
      return;
    }
    try {
      const speech = await fetchPart(i);
      if (i + 1 < parts.length) fetchPart(i + 1).catch(() => { /* handled when its turn comes */ });
      if (gen !== speechGeneration) return;
      if (parts[i].seg !== parts[i - 1]?.seg) onSegmentStart?.(parts[i].seg);
      await playBlob(speech.blob, parts[i].text, lang, () => { void playPart(i + 1); }, {
        visemes: speech.visemes,
        mood: parts[i].mood,
        continues: true,
      });
    } catch (err) {
      if (gen !== speechGeneration) return;
      const message = err instanceof Error ? err.message : String(err);
      console.warn('[TTS] Backend speech failed, using browser fallback:', message);
      onSegmentStart?.(parts[i].seg);
      speakWithBrowserTTS(parts.slice(i).map(p => p.text).join(' '), lang, onEnd);
    }
  };
  void playPart(0);
}

export function speak(text: string, lang: Language, onEnd?: () => void, options?: SpeakOptions): void {
  stopSpeaking();
  isCancelled = false;
  lastText = text;
  lastLang = lang;
  lastOptions = options;
  lastSegments = null;
  isSpeakingCallback?.(true);

  const clean = stripMarkdown(text);
  if (!clean) {
    isSpeakingCallback?.(false);
    onEnd?.();
    return;
  }

  const gen = speechGeneration;
  speakWithBackend(clean, lang, onEnd, options).catch((err) => {
    const message = err instanceof Error ? err.message : String(err);
    console.warn('[TTS] Backend speech failed, using browser fallback:', message);
    if (!isCancelled && gen === speechGeneration) {
      speakWithBrowserTTS(clean, lang, onEnd);
    }
  });
}

export function stopSpeaking(): void {
  isCancelled = true;
  speechGeneration++;
  avatarSpeakers.forEach((a) => {
    try { a.stop?.(); } catch { /* avatar may be unmounting */ }
  });
  window.speechSynthesis?.cancel();
  if (activeSpeechTimeout !== null) {
    window.clearTimeout(activeSpeechTimeout);
    activeSpeechTimeout = null;
  }
  if (activeAudio) {
    activeAudio.pause();
    activeAudio.src = '';
    activeAudio = null;
  }
  isSpeakingCallback?.(false);
}

export interface ListenOptions {
  /** Quiet this long after speech ends the answer. Longer for questions that ask several things. */
  silenceMs?: number;
}

/** Joins one recognition session's results. Some Android builds repeat the earlier words in
 *  each new result ("my", "my name", "my name is…"): a result that repeats the text so far replaces it. */
function sessionText(results: any): string {
  let text = '';
  for (let i = 0; i < results.length; i++) {
    const piece = String(results[i][0]?.transcript ?? '').trim();
    if (!piece) continue;
    if (text && piece.toLowerCase().startsWith(text.toLowerCase())) text = piece;
    else if (!text.toLowerCase().endsWith(piece.toLowerCase())) text = text ? `${text} ${piece}` : piece;
  }
  return text;
}

/**
 * One spoken answer through the browser's own recognition. It keeps listening through pauses
 * (restarting the recogniser when the browser ends it early, as Chrome on Android does at every
 * pause) and ends after `silenceMs` of quiet, on stop(), or at 60 s; then hands back everything said.
 */
export function initSpeechRecognition(
  lang: Language,
  onResult: (text: string) => void,
  onEnd: () => void,
  { silenceMs = 2500 }: ListenOptions = {},
): (() => void) | null {
  const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
  if (!SR) return null;

  const NO_SPEECH_STOP_MS = 10000;
  const MAX_MS = 60000;
  const startedAt = performance.now();
  const earlier: string[] = []; // text of sessions the browser already ended
  let current = '';
  let wantStop = false;
  let finished = false;
  let fatal = false;
  let recognition: any = null;
  let timer = 0;

  const stopSoon = (ms: number) => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => { wantStop = true; recognition?.stop(); }, ms);
  };
  const heard = () => (earlier.join(' ') + ' ' + current).replace(/\s+/g, ' ').trim();

  const finish = () => {
    if (finished) return;
    finished = true;
    window.clearTimeout(timer);
    const text = heard();
    if (text) onResult(text);
    onEnd();
  };

  const begin = () => {
    recognition = new SR();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = TTS_LANG_MAP[lang];
    recognition.onresult = (event: any) => {
      current = sessionText(event.results);
      stopSoon(silenceMs);
    };
    recognition.onerror = (event: any) => {
      // no-speech and aborted just end this session; anything else (no mic, no permission) ends the answer.
      if (!['no-speech', 'aborted', 'network'].includes(event?.error)) fatal = true;
    };
    recognition.onend = () => {
      if (current) earlier.push(current);
      current = '';
      const elapsed = performance.now() - startedAt;
      const done = wantStop || fatal || elapsed > MAX_MS || (!heard() && elapsed > NO_SPEECH_STOP_MS);
      if (done) { finish(); return; }
      try { begin(); } catch { finish(); } // the browser stopped at a pause: keep listening
    };
    recognition.start();
  };

  stopSoon(NO_SPEECH_STOP_MS);
  try { begin(); } catch { return null; }

  return () => { wantStop = true; recognition?.stop(); };
}
