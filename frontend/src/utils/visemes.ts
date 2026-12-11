/**
 * visemes.ts
 * Builds a TalkingHead viseme timeline directly from TTS audio.
 *
 * TalkingHead 1.1 can only derive visemes from text for fi/en/lt, so Hindi,
 * Gujarati and Punjabi text produced no mouth movement. This works from the
 * audio instead (loudness + zero-crossing rate), so it is language-independent.
 */

export interface VisemeTrack {
  visemes: string[];
  vtimes: number[];     // ms
  vdurations: number[]; // ms
}

const FRAME_MS = 50;
const MAX_SEGMENT_MS = 220;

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

  const raw: string[] = rms.map((r, i) => {
    const level = r / ref;
    if (level < 0.15) return 'sil';
    const z = zcr[i];
    if (z > 0.22) return 'SS';
    if (z < 0.05) return level > 0.6 ? 'O' : 'U';
    if (z < 0.1) return level > 0.55 ? 'aa' : 'E';
    return 'I';
  });

  const track: VisemeTrack = { visemes: [], vtimes: [], vdurations: [] };
  let i = 0;
  let prevWasSilence = true;
  while (i < raw.length) {
    let j = i;
    while (j + 1 < raw.length && raw[j + 1] === raw[i] && (j + 1 - i + 1) * FRAME_MS <= MAX_SEGMENT_MS) j++;
    const v = raw[i];
    const t = i * FRAME_MS;
    const d = (j - i + 1) * FRAME_MS;
    if (v !== 'sil') {
      // Brief lip closure when speech starts after a pause looks more natural.
      if (prevWasSilence && t >= 40) {
        track.visemes.push('PP');
        track.vtimes.push(t - 40);
        track.vdurations.push(40);
      }
      track.visemes.push(v);
      track.vtimes.push(t);
      track.vdurations.push(d);
    }
    prevWasSilence = v === 'sil';
    i = j + 1;
  }
  return track;
}

export function buildVisemesFromAudio(buffer: AudioBuffer): VisemeTrack {
  const channels: Float32Array[] = [];
  for (let c = 0; c < buffer.numberOfChannels; c++) channels.push(buffer.getChannelData(c));
  return buildVisemesFromSamples(mixToMono(channels), buffer.sampleRate);
}
