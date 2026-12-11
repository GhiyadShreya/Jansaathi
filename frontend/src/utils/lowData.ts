/**
 * lowData.ts
 * "Low-data mode": hides the 3D avatar (a multi-MB download) and keeps the voice.
 * On by default when the browser reports Data Saver; the user's own choice is remembered.
 */
import { useEffect, useState } from 'react';

const STORAGE_KEY = 'jansaathi:lowData';
const EVENT = 'jansaathi:lowData';

export function isLowDataMode(): boolean {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved !== null) return saved === '1';
  } catch { /* storage blocked */ }
  return Boolean((navigator as any).connection?.saveData);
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
