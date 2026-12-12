/**
 * Builds a viseme (mouth shape) timeline directly from TTS audio: the fallback when
 * the backend's Rhubarb data isn't available or doesn't arrive in time.
 * It works from the audio (loudness + zero-crossing rate), so it is
 * language-independent: Hindi, Gujarati and Punjabi work the same as English.
 */

export interface VisemeTrack {
  visemes: string[];
  vtimes: number[];     // ms
  vdurations: number[]; // ms
  /** 'alignment': timed from the text by the voice service, already clean; otherwise guessed. */
  source?: string;
}

const FRAME_MS = 50;
const MAX_SEGMENT_MS = 220;
// Shorter shapes read as twitching, especially in the small head-only view.
const MIN_SPEECH_FRAMES = 3; // 150 ms
const MIN_SILENCE_FRAMES = 2; // 100 ms

/** Removes one-frame blips, then folds runs that are too short into the run before them. */
export function smoothFrames(raw: string[]): string[] {
  const despiked = raw.map((v, i) => {
    const prev = raw[i - 1];
    return prev !== undefined && prev === raw[i + 1] && prev !== v ? prev : v;
  });
  const runs: { v: string; n: number }[] = [];
  for (const v of despiked) {
    const last = runs[runs.length - 1];
    if (last && last.v === v) last.n++;
    else runs.push({ v, n: 1 });
  }
  const merged: { v: string; n: number }[] = [];
  for (const run of runs) {
    const last = merged[merged.length - 1];
    const min = run.v === 'sil' ? MIN_SILENCE_FRAMES : MIN_SPEECH_FRAMES;
    if (last && (run.n < min || last.v === run.v)) last.n += run.n;
    else merged.push({ ...run });
  }
  return merged.flatMap(r => Array<string>(r.n).fill(r.v));
}

export function mixToMono(channels: Float32Array[]): Float32Array {
  if (channels.length === 1) return channels[0];
  const out = new Float32Array(channels[0].length);
  for (const ch of channels) {
    for (let i = 0; i < out.length; i++) out[i] += ch[i] / channels.length;
  }
  return out;
}

export function buildVisemesFromSamples(samples: Float32Array, sampleRate: number): VisemeTrack {
  const frameSize = Math.max(1, Math.floor((sampleRate * FRAME_MS) / 1000));
  const frameCount = Math.ceil(samples.length / frameSize);
  const rms: number[] = [];
  const zcr: number[] = [];

  for (let f = 0; f < frameCount; f++) {
    const start = f * frameSize;
    const end = Math.min(samples.length, start + frameSize);
    let sum = 0;
    let crossings = 0;
    for (let i = start; i < end; i++) {
      sum += samples[i] * samples[i];
      if (i > start && (samples[i] >= 0) !== (samples[i - 1] >= 0)) crossings++;
    }
    const n = Math.max(1, end - start);
    rms.push(Math.sqrt(sum / n));
    zcr.push(crossings / n);
  }

  // Normalise loudness against the 90th percentile so quiet and loud TTS voices behave the same.
  const sorted = [...rms].sort((a, b) => a - b);
  const ref = sorted[Math.floor(sorted.length * 0.9)] || 1e-6;

  const raw: string[] = smoothFrames(rms.map((r, i) => {
    const level = r / ref;
    if (level < 0.15) return 'sil';
    const z = zcr[i];
    if (z > 0.22) return 'SS';
    if (z < 0.05) return level > 0.6 ? 'O' : 'U';
    if (z < 0.1) return level > 0.55 ? 'aa' : 'E';
    return 'I';
  }));

  const track: VisemeTrack = { visemes: [], vtimes: [], vdurations: [] };
  let i = 0;
  let prevWasSilence = true;
  while (i < raw.length) {
    let end = i;
    while (end + 1 < raw.length && raw[end + 1] === raw[i]) end++;
    const v = raw[i];
    const frames = end - i + 1;
    if (v !== 'sil') {
      const t0 = i * FRAME_MS;
      // Brief lip closure when speech starts after a pause looks more natural.
      if (prevWasSilence && t0 >= 40) {
        track.visemes.push('PP');
        track.vtimes.push(t0 - 40);
        track.vdurations.push(40);
      }
      // Long runs are re-triggered in even pieces of at most MAX_SEGMENT_MS.
      const pieces = Math.ceil((frames * FRAME_MS) / MAX_SEGMENT_MS);
      const pieceMs = (frames * FRAME_MS) / pieces;
      for (let p = 0; p < pieces; p++) {
        track.visemes.push(v);
        track.vtimes.push(Math.round(t0 + p * pieceMs));
        track.vdurations.push(Math.round(pieceMs));
      }
    }
    prevWasSilence = v === 'sil';
    i = end + 1;
  }
  return track;
}

export function buildVisemesFromAudio(buffer: AudioBuffer): VisemeTrack {
  const channels: Float32Array[] = [];
  for (let c = 0; c < buffer.numberOfChannels; c++) channels.push(buffer.getChannelData(c));
  return buildVisemesFromSamples(mixToMono(channels), buffer.sampleRate);
}

export const ENVELOPE_STEP_MS = 10;

/** Loudness per 10 ms, 0..1 (normalised to the clip's 95th percentile); drives the jaw. */
export function loudnessEnvelope(buffer: AudioBuffer): Float32Array {
  const channels: Float32Array[] = [];
  for (let c = 0; c < buffer.numberOfChannels; c++) channels.push(buffer.getChannelData(c));
  const samples = mixToMono(channels);
  const step = Math.max(1, Math.floor((buffer.sampleRate * ENVELOPE_STEP_MS) / 1000));
  const env = new Float32Array(Math.ceil(samples.length / step));
  for (let f = 0; f < env.length; f++) {
    let sum = 0;
    const end = Math.min(samples.length, (f + 1) * step);
    for (let i = f * step; i < end; i++) sum += samples[i] * samples[i];
    env[f] = Math.sqrt(sum / Math.max(1, end - f * step));
  }
  const ref = Array.from(env).sort((a, b) => a - b)[Math.floor(env.length * 0.95)] || 1e-6;
  for (let f = 0; f < env.length; f++) env[f] = Math.min(1, env[f] / ref);
  return env;
}

/** Cues shorter than this are merged into the previous one: no fluttering on tiny sounds. */
const MIN_CUE_MS = 90;

export function calmTrack(track: VisemeTrack): VisemeTrack {
  const out: VisemeTrack = { visemes: [], vtimes: [], vdurations: [] };
  for (let i = 0; i < track.visemes.length; i++) {
    const v = track.visemes[i], t = track.vtimes[i], d = track.vdurations[i];
    const last = out.visemes.length - 1;
    const touching = last >= 0 && t - (out.vtimes[last] + out.vdurations[last]) < 40;
    if (last >= 0 && touching && (out.visemes[last] === v || d < MIN_CUE_MS)) {
      out.vdurations[last] = t + d - out.vtimes[last];
      continue;
    }
    if (last >= 0 && touching && out.vdurations[last] < MIN_CUE_MS) {
      out.visemes[last] = v;                              // previous was a blip: this shape wins
      out.vdurations[last] = t + d - out.vtimes[last];
      continue;
    }
    out.visemes.push(v); out.vtimes.push(t); out.vdurations.push(d);
  }
  return out;
}
