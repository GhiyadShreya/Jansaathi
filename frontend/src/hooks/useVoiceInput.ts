import { useEffect, useRef, useState } from 'react';
import { Language } from '../types';
import { initSpeechRecognition, stopSpeaking } from '../services/tts';
import { FlowRecording, isFlowAvailable, startFlowRecording } from '../services/stt';

/** One spoken answer: Wispr Flow when configured, otherwise the browser's speech recognition. */
export function useVoiceInput(language: Language) {
  const [listening, setListening] = useState(false);
  const recording = useRef<FlowRecording | null>(null);
  const stopBrowser = useRef<(() => void) | null>(null);

  useEffect(() => () => { recording.current?.cancel(); stopBrowser.current?.(); }, []);

  const browser = (onText: (t: string) => void, silenceMs?: number) => {
    stopBrowser.current = initSpeechRecognition(language, t => onText(t),
      () => { stopBrowser.current = null; setListening(false); }, { silenceMs });
    if (!stopBrowser.current) setListening(false);
  };

  /** silenceMs: how long a pause ends the answer; longer when several things are asked at once.
   *  question: what was just asked, so speech-to-text knows what kind of answer to expect. */
  const start = async (onText: (text: string) => void,
    { silenceMs, question }: { silenceMs?: number; question?: string } = {}) => {
    stopSpeaking();
    setListening(true);
    const done = (t: string) => { setListening(false); if (t.trim()) onText(t); };
    if (await isFlowAvailable()) {
      try {
        recording.current = await startFlowRecording(language, question ? [{ role: 'ai', text: question }] : [], {
          onResult: t => { recording.current = null; done(t.text); },
          onError: () => { recording.current = null; browser(done, silenceMs); },
          onNoSpeech: () => { recording.current = null; setListening(false); },
          silenceMs,
        });
        return;
      } catch { /* microphone or Flow failed: fall back */ }
    }
    browser(done, silenceMs);
  };

  const stop = () => {
    // Stopping hands over what was said so far; listening ends when that arrives.
    if (recording.current) { recording.current.stop(); recording.current = null; }
    else stopBrowser.current?.();
  };

  return { listening, start, stop };
}
