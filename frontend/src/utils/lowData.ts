/**
 * "Low-data mode": hides the 3D avatar (a multi-MB download) and keeps the voice.
 * On by default when the browser reports Data Saver; the user's own choice is remembered.
 */
import { useEffect, useState } from 'react';

const STORAGE_KEY = 'jansaathi:lowData';
const EVENT = 'jansaathi:lowData';

let webglOk: boolean | null = null;
function hasWebGL() {
  if (webglOk === null) {
    try { const c = document.createElement('canvas'); webglOk = !!(c.getContext('webgl2') || c.getContext('webgl')); }
    catch { webglOk = false; }
  }
  return webglOk;
}
export function isLowEndDevice(): boolean {
  const n = navigator as any, mem = n.deviceMemory, cores = n.hardwareConcurrency, net = n.connection?.effectiveType;
  return (mem !== undefined && mem <= 2) || (mem !== undefined && mem <= 3 && cores !== undefined && cores <= 4)
    || net === 'slow-2g' || net === '2g' || net === '3g' || !hasWebGL();
}
export function isLowDataMode(): boolean {
  try { const s = localStorage.getItem(STORAGE_KEY); if (s !== null) return s === '1'; } catch { /* blocked */ }
  return Boolean((navigator as any).connection?.saveData) || isLowEndDevice();
}
export function usePageVisible() {
  const [v, setV] = useState(() => !document.hidden);
  useEffect(() => { const u = () => setV(!document.hidden); document.addEventListener('visibilitychange', u);
    return () => document.removeEventListener('visibilitychange', u); }, []);
  return v;
}
export function useMediaQuery(q: string) {
  const [m, setM] = useState(() => window.matchMedia(q).matches);
  useEffect(() => { const mq = window.matchMedia(q); const u = () => setM(mq.matches);
    mq.addEventListener('change', u); return () => mq.removeEventListener('change', u); }, [q]);
  return m;
}

export function setLowDataMode(on: boolean): void {
  try { localStorage.setItem(STORAGE_KEY, on ? '1' : '0'); } catch { /* storage blocked */ }
  window.dispatchEvent(new Event(EVENT));
}

export function useLowDataMode(): boolean {
  const [on, setOn] = useState(isLowDataMode);
  useEffect(() => {
    const update = () => setOn(isLowDataMode());
    window.addEventListener(EVENT, update);
    window.addEventListener('storage', update);
    return () => {
      window.removeEventListener(EVENT, update);
      window.removeEventListener('storage', update);
    };
  }, []);
  return on;
}
