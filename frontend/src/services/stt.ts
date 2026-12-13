/**
 * Push-to-talk speech-to-text through Wispr Flow (via the backend, which holds the key).
 * Recording stops on the second mic click, after ~2.5 s of silence once the person has
 * really started talking, or at 60 s.
 * Callers fall back to the browser's own speech recognition on any error.
 */
import { Language } from '../types';
import { API_ORIGIN } from '../config/api';
import { recordingToWav16, toBase64 } from '../utils/wav';

export interface Transcription {
  text: string;
  provider: 'wispr-flow' | 'groq-whisper';
  ms: number;
}

export interface ChatTurnForStt {
  role: 'user' | 'ai';
  text: string;
}

const SILENCE_RMS = 0.015;
/** Quiet this long after speech ends the turn: long enough for a pause between fields.
 *  Callers asking several things at once pass a longer one. */
const SILENCE_STOP_MS = 2500;
/** The learned background level never goes above this, so an echo of the avatar while the
 *  mic opens can't make a soft voice count as silence (which cut people off mid-answer). */
const MAX_NOISE_FLOOR = 0.03;
/** Speech must last this long in total before it counts, so a cough, a click or
 *  the tail of the avatar's own voice doesn't start the silence countdown. */
const MIN_SPEECH_MS = 400;
/** The first moments after the mic opens often carry the avatar's echo: ignore them. */
const WARMUP_MS = 350;
const NO_SPEECH_STOP_MS = 10000;
const MAX_RECORDING_MS = 60000;

let flowStatus: Promise<boolean> | null = null;

export function isFlowAvailable(): Promise<boolean> {
  flowStatus ??= fetch(`${API_ORIGIN}/api/stt/status`)
    .then(res => (res.ok ? res.json() : { available: false }))
    .then(data => Boolean(data?.available))
    .catch(() => false);
  return flowStatus;
}

/** One retry, so a brief network or server hiccup doesn't throw away what the person said. */
async function transcribe(wav: Uint8Array, language: Language, history: ChatTurnForStt[]): Promise<Transcription> {
  try {
    return await transcribeOnce(wav, language, history);
  } catch {
    return transcribeOnce(wav, language, history);
  }
}

async function transcribeOnce(wav: Uint8Array, language: Language, history: ChatTurnForStt[]): Promise<Transcription> {
  const started = performance.now();
  const res = await fetch(`${API_ORIGIN}/api/stt`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      audio: toBase64(wav),
      language,
      messages: history.slice(-6).map(m => ({ role: m.role, content: m.text })),
    }),
  });
  if (!res.ok) throw new Error(`STT failed (${res.status}): ${await res.text()}`);
  const data = await res.json();
  const text = typeof data?.text === 'string' ? data.text.trim() : '';
  if (!text) throw new Error('STT returned no text');
  return { text, provider: data?.provider === 'groq-whisper' ? 'groq-whisper' : 'wispr-flow', ms: Math.round(performance.now() - started) };
}

export interface FlowRecording {
  stop: () => void;
  cancel: () => void;
}

export interface FlowCallbacks {
  onResult: (t: Transcription) => void;
  /** Transcription failed: the caller falls back to browser speech recognition. */
  onError: (err: unknown) => void;
  /** Nothing was said: recording just ends. */
  onNoSpeech: () => void;
  /** Quiet this long after speech ends the turn (default 2.5 s). */
  silenceMs?: number;
}

/**
 * Starts recording. Rejects if the microphone can't be opened. Exactly one callback
 * is called later, unless the recording is cancelled.
 */
export async function startFlowRecording(
  language: Language,
  history: ChatTurnForStt[],
  { onResult, onError, onNoSpeech, silenceMs = SILENCE_STOP_MS }: FlowCallbacks,
): Promise<FlowRecording> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
  });
  const recorder = new MediaRecorder(stream);
  const chunks: Blob[] = [];
  let discard = false;

  // Silence detection, so it feels like the browser's recognition (which stops by itself).
  const meterCtx = new AudioContext();
  const analyser = meterCtx.createAnalyser();
  analyser.fftSize = 2048;
  meterCtx.createMediaStreamSource(stream).connect(analyser);
  const frame = new Float32Array(analyser.fftSize);
  const startedAt = performance.now();
  let heardSpeech = false;
  let speechMs = 0;
  let lastSoundAt = startedAt;
  let noiseFloor = SILENCE_RMS;

  const meter = window.setInterval(() => {
    analyser.getFloatTimeDomainData(frame);
    let sum = 0;
    for (let i = 0; i < frame.length; i++) sum += frame[i] * frame[i];
    const now = performance.now();
    const rms = Math.sqrt(sum / frame.length);
    if (now - startedAt < WARMUP_MS) {
      // Learn the room's background level instead of treating it as speech.
      noiseFloor = Math.max(noiseFloor, Math.min(rms * 1.5, MAX_NOISE_FLOOR));
      return;
    }
    if (rms > noiseFloor) {
      speechMs += 100;
      if (speechMs >= MIN_SPEECH_MS) heardSpeech = true;
      lastSoundAt = now;
    }
    if ((heardSpeech && now - lastSoundAt > silenceMs)
      || (!heardSpeech && now - startedAt > NO_SPEECH_STOP_MS)
      || now - startedAt > MAX_RECORDING_MS) {
      stop();
    }
  }, 100);

  const cleanUp = () => {
    window.clearInterval(meter);
    stream.getTracks().forEach(t => t.stop());
    void meterCtx.close();
  };

  recorder.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };
  recorder.onstop = async () => {
    cleanUp();
    if (discard) return;
    if (!heardSpeech) {
      onNoSpeech();
      return;
    }
    try {
      const wav = await recordingToWav16(new Blob(chunks, { type: recorder.mimeType }));
      onResult(await transcribe(wav, language, history));
    } catch (err) {
      onError(err);
    }
  };

  function stop() {
    if (recorder.state !== 'inactive') recorder.stop();
    else cleanUp();
  }

  recorder.start();
  return {
    stop,
    cancel: () => { discard = true; stop(); },
  };
}
