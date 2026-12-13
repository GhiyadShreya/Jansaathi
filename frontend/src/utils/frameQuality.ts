/**
 * Live checks on camera frames for the document scanner: is there a document in the frame,
 * is it sharp, bright enough and held still. Works on a small greyscale copy of the frame.
 */

export interface FrameStats {
  brightness: number;  // 0-255 mean
  sharpness: number;   // variance of the Laplacian: high for crisp text, low when blurred
  detail: number;      // share of pixels on strong edges: text and borders of a document
  motion: number;      // change from the previous frame, on 4x4-pixel blocks (small hand tremble barely counts)
}

export type FrameAdvice = 'empty' | 'closer' | 'dark' | 'blurry' | 'still' | 'ready';

/**
 * Thresholds, calibrated on simulated camera frames of real-size cards. "moving" only stops large
 * movement (moving fast, turning the card: 23+); a trembling hand scores 5-11. Blur from movement is
 * caught by the sharpness check instead.
 */
export const LIMITS = { dark: 60, blurry: 120, emptyDetail: 0.02, closerDetail: 0.05, moving: 18 };

function blockMeans(gray: Float32Array, width: number, height: number, k = 4): Float32Array {
  const bw = Math.floor(width / k), bh = Math.floor(height / k);
  const out = new Float32Array(bw * bh);
  for (let y = 0; y < bh * k; y++) {
    for (let x = 0; x < bw * k; x++) out[Math.floor(y / k) * bw + Math.floor(x / k)] += gray[y * width + x];
  }
  for (let i = 0; i < out.length; i++) out[i] /= k * k;
  return out;
}

export function toGray(rgba: Uint8ClampedArray, width: number, height: number): Float32Array {
  const g = new Float32Array(width * height);
  for (let i = 0, p = 0; i < g.length; i++, p += 4) g[i] = 0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2];
  return g;
}

export function frameStats(gray: Float32Array, width: number, height: number, previous?: Float32Array | null): FrameStats {
  let sum = 0, lapSum = 0, lapSq = 0, edges = 0, n = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const c = gray[i];
      const lap = 4 * c - gray[i - 1] - gray[i + 1] - gray[i - width] - gray[i + width];
      lapSum += lap; lapSq += lap * lap;
      const gx = gray[i + 1] - gray[i - 1], gy = gray[i + width] - gray[i - width];
      if (gx * gx + gy * gy > 40 * 40) edges++;
      sum += c; n++;
    }
  }
  let motion = 0;
  if (previous) {
    const now = blockMeans(gray, width, height), before = blockMeans(previous, width, height);
    for (let i = 0; i < now.length; i++) motion += Math.abs(now[i] - before[i]);
    motion /= now.length;
  }
  const mean = lapSum / n;
  return {
    brightness: sum / n,
    sharpness: lapSq / n - mean * mean,
    detail: edges / n,
    motion,
  };
}

/** The single most useful thing to tell the user, in order of what to fix first. */
export function advise(s: FrameStats): FrameAdvice {
  if (s.brightness < LIMITS.dark) return 'dark';
  if (s.detail < LIMITS.emptyDetail) return 'empty';
  if (s.detail < LIMITS.closerDetail) return 'closer';
  if (s.motion > LIMITS.moving) return 'still';
  if (s.sharpness < LIMITS.blurry) return 'blurry';
  return 'ready';
}
