/**
 * stt.ts
 * Push-to-talk speech-to-text through Wispr Flow (via the backend, which holds the key).
 * Recording stops on the second mic click, after ~1.5 s of silence, or at 30 s.
 * Callers fall back to the browser's own speech recognition on any error.
 */
import { Language } from '../types';
import { API_ORIGIN } from '../config/api';
import { recordingToWav16, toBase64 } from '../utils/wav';

export interface Transcription {
  text: string;
  provider: 'wispr-flow';
  /** Upload → transcript, measured in the browser. */
  ms: number;
}

export interface ChatTurnForStt {
  role: 'user' | 'ai';
  text: string;
}

const SILENCE_RMS = 0.015;
const SILENCE_STOP_MS = 1500;
const NO_SPEECH_STOP_MS = 8000;
const MAX_RECORDING_MS = 30000;

let flowStatus: Promise<boolean> | null = null;

/** Asks the backend once per session whether Wispr Flow is configured. */
export function isFlowAvailable(): Promise<boolean> {
  flowStatus ??= fetch(`${API_ORIGIN}/api/stt/status`)
    .then(res => (res.ok ? res.json() : { available: false }))
    .then(data => Boolean(data?.available))
    .catch(() => false);
  return flowStatus;
}

async function transcribe(wav: Uint8Array, language: Language, history: ChatTurnForStt[]): Promise<Transcription> {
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
  return { text, provider: 'wispr-flow', ms: Math.round(performance.now() - started) };
}

export interface FlowRecording {
  /** Stop and transcribe what was recorded. */
  stop: () => void;
  /** Stop and throw the recording away. */
  cancel: () => void;
}

export interface FlowCallbacks {
  onResult: (t: Transcription) => void;
  /** Transcription failed: the caller falls back to browser speech recognition. */
  onError: (err: unknown) => void;
  /** Nothing was said: recording just ends. */
  onNoSpeech: () => void;
}

/**
 * Starts recording. Rejects if the microphone can't be opened. Exactly one callback
 * is called later, unless the recording is cancelled.
 */
export async function startFlowRecording(
  language: Language,
  history: ChatTurnForStt[],
  { onResult, onError, onNoSpeech }: FlowCallbacks,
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
  let lastSoundAt = startedAt;

  const meter = window.setInterval(() => {
    analyser.getFloatTimeDomainData(frame);
    let sum = 0;
    for (let i = 0; i < frame.length; i++) sum += frame[i] * frame[i];
    const now = performance.now();
    if (Math.sqrt(sum / frame.length) > SILENCE_RMS) {
      heardSpeech = true;
      lastSoundAt = now;
    }
    if ((heardSpeech && now - lastSoundAt > SILENCE_STOP_MS)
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
