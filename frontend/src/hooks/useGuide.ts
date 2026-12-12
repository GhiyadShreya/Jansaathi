import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Language } from '../types';
import { speakSegments, SpeechMood } from '../services/tts';

export interface GuideStep {
  text: string;
  /** Id of the <Highlight> to light up while this step is spoken. */
  highlight?: string;
  mood?: SpeechMood;
}

export interface Guide {
  highlight: string | null;
  run: (steps: GuideStep[], onDone?: () => void) => void;
}

const STORAGE_KEY = 'jansaathi:guided';

export function wasGuided(tab: string): boolean {
  try { return (JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]') as string[]).includes(tab); } catch { return false; }
}

export function markGuided(tab: string): void {
  try {
    const seen = new Set<string>(JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'));
    seen.add(tab);
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...seen]));
  } catch { /* storage blocked */ }
}

export function resetGuides(): void {
  try { localStorage.removeItem(STORAGE_KEY); } catch { /* storage blocked */ }
}

/** Speaks guide steps and highlights the matching element while each one is spoken. */
export function useGuideState(language: Language, isSpeaking: boolean): Guide {
  const [highlight, setHighlight] = useState<string | null>(null);
  const runId = useRef(0);

  // Any other speech (or stopSpeaking) ends the guide, so its highlight must not linger.
  useEffect(() => { if (!isSpeaking) setHighlight(null); }, [isSpeaking]);

  const run = useCallback((steps: GuideStep[], onDone?: () => void) => {
    const id = ++runId.current;
    setHighlight(null);
    speakSegments(
      steps.map(s => ({ text: s.text, mood: s.mood })),
      language,
      () => { if (id === runId.current) { setHighlight(null); onDone?.(); } },
      undefined,
      i => { if (id === runId.current) setHighlight(steps[i]?.highlight ?? null); },
    );
  }, [language]);

  return { highlight, run };
}

export const GuideContext = createContext<Guide>({ highlight: null, run: () => {} });

export const useGuide = () => useContext(GuideContext);
