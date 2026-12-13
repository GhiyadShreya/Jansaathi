import { useState, useEffect, useRef } from 'react';
import { Language, UserProfile } from '../types';
import { getChatReply } from '../services/api';
import { speak, speakSegments, stopSpeaking, replayLast, registerSpeakingCallback, initSpeechRecognition } from '../services/tts';
import { storage } from '../services/storage';
import { isFlowAvailable, startFlowRecording, FlowRecording, Transcription } from '../services/stt';
import { tr } from '../utils/i18n';

export interface ChatMessage {
  role: 'user' | 'ai';
  text: string;
}

export function useChat(profile: UserProfile, language: Language) {
  const [chatHistory, setChatHistory] = useState<ChatMessage[]>(storage.getChatHistory());
  const [inputText, setInputText] = useState('');
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isThinking, setIsThinking] = useState(false);
  const [isRecording, setIsRecording] = useState(false);

  const chatEndRef = useRef<HTMLDivElement>(null);
  const stopRecordingRef = useRef<(() => void) | null>(null);
  const flowRecordingRef = useRef<FlowRecording | null>(null);
  const startingRef = useRef(false);
  /** Shown as a small "Transcribed by Wispr Flow" badge for the last voice message. */
  const [lastTranscription, setLastTranscription] = useState<Transcription | null>(null);

  useEffect(() => { registerSpeakingCallback(setIsSpeaking); }, []);
  useEffect(() => { chatEndRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [chatHistory]);
  useEffect(() => { storage.saveChatHistory(chatHistory); }, [chatHistory]);
  // Voice messages are sent from callbacks created earlier: read the conversation from here.
  const historyRef = useRef(chatHistory);
  historyRef.current = chatHistory;

  const sendMessage = async (overrideText?: string) => {
    const text = overrideText || inputText;
    if (!text.trim()) return;
    if (!overrideText) setLastTranscription(null); // typed, not spoken
    stopSpeaking();
    const earlier = historyRef.current; // the conversation before this message
    setChatHistory(prev => [...prev, { role: 'user', text }]);
    setInputText('');
    setIsThinking(true);
    const { reply, segments } = await getChatReply(text, profile, language, earlier);
    setIsThinking(false);
    setChatHistory(prev => [...prev, { role: 'ai', text: reply }]);
    if (segments) speakSegments(segments, language);
    else speak(reply, language);
  };

  const sendTranscript = (transcript: string) => {
    setIsRecording(false);
    setInputText(transcript);
    setTimeout(() => sendMessage(transcript), 300);
  };

  const startBrowserRecognition = () => {
    const stop = initSpeechRecognition(language, sendTranscript, () => setIsRecording(false));
    if (stop) {
      stopRecordingRef.current = stop;
      setIsRecording(true);
    } else {
      setIsRecording(false);
      speak(
        tr(language, { en: 'Voice not supported in this browser.', hi: 'यह ब्राउज़र वॉइस का समर्थन नहीं करता।', pa: 'ਇਹ ਬ੍ਰਾਊਜ਼ਰ ਆਵਾਜ਼ ਨੂੰ ਸਪੋਰਟ ਨਹੀਂ ਕਰਦਾ।', gu: 'આ બ્રાઉઝર અવાજને સપોર્ટ કરતું નથી.' }),
        language
      );
    }
  };

  const toggleRecording = async () => {
    if (isRecording || startingRef.current) {
      // Second click: transcribe what was said so far (or stop the browser recogniser).
      startingRef.current = false;
      const flow = flowRecordingRef.current;
      flowRecordingRef.current = null;
      if (flow) flow.stop();
      else stopRecordingRef.current?.();
      if (!flow) setIsRecording(false);
      return;
    }

    stopSpeaking(); // don't record the assistant's own voice
    setIsRecording(true);
    startingRef.current = true;
    const useFlow = await isFlowAvailable();
    if (!startingRef.current) {
      setIsRecording(false);
      return; // clicked again while checking
    }
    if (!useFlow) {
      startingRef.current = false;
      startBrowserRecognition();
      return;
    }

    try {
      const recording = await startFlowRecording(language, chatHistory, {
        onResult: (t) => {
          flowRecordingRef.current = null;
          setLastTranscription(t);
          sendTranscript(t.text);
        },
        onError: (err) => {
          flowRecordingRef.current = null;
          console.warn('[STT] Wispr Flow failed, using browser speech recognition:', err);
          startBrowserRecognition();
        },
        onNoSpeech: () => {
          flowRecordingRef.current = null;
          setIsRecording(false);
        },
      });
      if (!startingRef.current) {
        recording.cancel(); // clicked again while the mic was opening
        setIsRecording(false);
      } else {
        flowRecordingRef.current = recording;
      }
    } catch (err) {
      console.warn('[STT] Microphone unavailable for Wispr Flow, using browser speech recognition:', err);
      startBrowserRecognition();
    } finally {
      startingRef.current = false;
    }
  };

  const clearHistory = () => {
    stopSpeaking();
    setChatHistory([]);
    storage.saveChatHistory([]);
  };

  return {
    chatHistory,
    inputText, setInputText,
    isSpeaking,
    isThinking,
    isRecording,
    lastTranscription,
    chatEndRef,
    sendMessage,
    toggleRecording,
    clearHistory,
    replayLast,
    stopSpeaking,
  };
}