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

  const browser = (onText: (t: string) => void) => {
    stopBrowser.current = initSpeechRecognition(language, t => onText(t), () => setListening(false));
    if (!stopBrowser.current) setListening(false);
  };

  const start = async (onText: (text: string) => void) => {
    stopSpeaking();
    setListening(true);
    const done = (t: string) => { setListening(false); if (t.trim()) onText(t); };
    if (await isFlowAvailable()) {
      try {
        recording.current = await startFlowRecording(language, [], {
          onResult: t => done(t.text),
          onError: () => browser(done),
          onNoSpeech: () => setListening(false),
        });
        return;
      } catch { /* microphone or Flow failed: fall back */ }
    }
    browser(done);
  };

  const stop = () => {
    if (recording.current) { recording.current.stop(); recording.current = null; }
    else { stopBrowser.current?.(); setListening(false); }
  };

  return { listening, start, stop };
}
