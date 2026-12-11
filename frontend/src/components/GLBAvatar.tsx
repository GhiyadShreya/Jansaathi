/**
 * GLBAvatar.tsx
 * Wraps the TalkingHead library to render a .glb avatar with
 * audio-driven lipsync (speakAudio), eye blink, gestures, and moods.
 *
 * LIPSYNC STRATEGY (Option 3 — audio-driven):
 *   Instead of using TalkingHead's internal TTS (speakText), we receive
 *   an AudioBuffer from our own tts.ts and call head.speakAudio().
 *   The mouth motion is derived from the audio envelope itself so it works
 *   the same way across English, Hindi, Punjabi, and Gujarati.
 */

import React, { useEffect, useRef, useState, useImperativeHandle, forwardRef } from 'react';
import { UserRound } from 'lucide-react';
import { buildVisemesFromAudio } from '../utils/visemes';
import type { AvatarSpeakOptions } from '../services/tts';
import { useLowDataMode } from '../utils/lowData';

/** Textures resized to 1024 px and converted to WebP (9.2 MB → 3.3 MB). The original avatar.glb is kept as the source. */
export const AVATAR_GLB_URL = '/avatar.min.glb';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type AvatarMood = 'neutral' | 'happy' | 'thinking' | 'listening';
type AvatarLanguage = 'en' | 'hi' | 'gu' | 'pa';

export interface GLBAvatarHandle {
  /** Feed an AudioBuffer + spoken text → avatar plays it and lip-syncs. Returns false if the avatar can't play it now. */
  speakAudio: (audioBuffer: AudioBuffer, text: string, lang?: AvatarLanguage, opts?: AvatarSpeakOptions) => boolean;
  /** Stop all speech immediately */
  stopSpeech: () => void;
  /** Resume TalkingHead's internal audio context after a user gesture */
  resumeAudio: () => void;
}

interface GLBAvatarProps {
  glbUrl?: string;
  isSpeaking?: boolean;
  mood?: AvatarMood;
  gesture?: 'namaste' | 'wave' | 'nod' | null;
  speakText?: string;
  cameraView?: 'upper' | 'full' | 'head';
  language?: AvatarLanguage;
  className?: string;
  style?: React.CSSProperties;
  onReady?: () => void;
}

// ---------------------------------------------------------------------------
// TalkingHead lazy loader
// ---------------------------------------------------------------------------

let TalkingHeadClass: any = null;
let loadPromise: Promise<any> | null = null;

function loadTalkingHead(): Promise<any> {
  if (TalkingHeadClass) return Promise.resolve(TalkingHeadClass);
  if (loadPromise) return loadPromise;
  loadPromise = import(
    /* @vite-ignore */
    'https://cdn.jsdelivr.net/gh/met4citizen/TalkingHead@1.1/modules/talkinghead.mjs'
  ).then((mod) => {
    TalkingHeadClass = mod.TalkingHead;
    return TalkingHeadClass;
  }).catch((err) => {
    loadPromise = null;
    throw err;
  });
  return loadPromise;
}

function normalizeLipSyncLanguage(lang?: AvatarLanguage): AvatarLanguage {
  if (lang === 'hi' || lang === 'gu' || lang === 'pa') return lang;
  return 'en';
}

/** App moods → TalkingHead 1.1 moods (neutral, happy, angry, sad, fear, disgust, love, sleep). */
function toTalkingHeadMood(mood: AvatarMood): string {
  if (mood === 'thinking') return 'sad';
  if (mood === 'listening' || mood === 'happy') return 'happy';
  return 'neutral';
}

/**
 * TalkingHead's setMood() restarts every idle animation (head, eyes, breathing, pose)
 * even for the same mood, which looks like a twitch: only call it on a real change.
 */
function applyMood(head: any, mood: string) {
  if (!head || typeof head.setMood !== 'function' || head.moodName === mood) return;
  head.setMood(mood);
}

/**
 * Speech is played in short chunks, and TalkingHead snaps the head to the camera and
 * picks a random arm pose at the start of every clip. Limit both so a reply of many
 * chunks moves calmly.
 */
function calmBetweenClips(head: any) {
  const throttle = (name: string, gapMs: number) => {
    const original = head[name]?.bind(head);
    if (!original) return;
    let last = -Infinity;
    head[name] = (...args: unknown[]) => {
      const now = performance.now();
      if (now - last < gapMs) return;
      last = now;
      return original(...args);
    };
  };
  throttle('speakWithHands', 6000);
  throttle('lookAtCamera', 4000);
}

function buildSpeechCue(text: string, durationMs: number) {
  const compact = text.replace(/\s+/g, ' ').trim();
  return {
    words: [compact || 'speech'],
    wtimes: [0],
    wdurations: [Math.max(1, Math.round(durationMs))],
  };
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

const GLBAvatarInner = forwardRef<GLBAvatarHandle, GLBAvatarProps>(({
  glbUrl       = AVATAR_GLB_URL,
  isSpeaking   = false,
  mood         = 'neutral',
  gesture      = null,
  speakText: _speakText = undefined,
  cameraView   = 'upper',
  language     = 'hi',
  className    = '',
  style        = {},
  onReady,
}, ref) => {
  const containerRef  = useRef<HTMLDivElement>(null);
  const headRef       = useRef<any>(null);
  const loadedRef     = useRef(false);
  const prevGesture   = useRef<string | null>(null);
  const pendingSpeechRef = useRef<{ audioBuffer: AudioBuffer; text: string } | null>(null);
  const moodTimerRef  = useRef<number | null>(null);

  const languageRef   = useRef(language);
  const glbUrlRef     = useRef(glbUrl);
  const cameraViewRef = useRef(cameraView);
  const moodRef       = useRef(mood);
  const onReadyRef    = useRef(onReady);

  languageRef.current   = language;
  glbUrlRef.current     = glbUrl;
  cameraViewRef.current = cameraView;
  moodRef.current       = mood;
  onReadyRef.current    = onReady;

  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  /** Puts the mood the app asked for back after a segment spoken in its own mood. */
  const restoreMood = () => {
    if (moodTimerRef.current !== null) {
      window.clearTimeout(moodTimerRef.current);
      moodTimerRef.current = null;
    }
    try { applyMood(headRef.current, toTalkingHeadMood(moodRef.current)); } catch (_) {}
  };

  const playSpeech = (audioBuffer: AudioBuffer, text: string, lang?: AvatarLanguage, opts?: AvatarSpeakOptions) => {
    const head = headRef.current;
    if (!head) return false;

    const durationMs = audioBuffer.duration * 1000;
    const cue = buildSpeechCue(text, durationMs);
    // Rhubarb mouth shapes from the backend when they arrived in time, else built from the audio.
    const track = opts?.track ?? buildVisemesFromAudio(audioBuffer);
    const lipsyncLang = normalizeLipSyncLanguage(lang ?? languageRef.current);

    try {
      head.stopSpeaking?.();
      if (opts?.mood) {
        if (moodTimerRef.current !== null) window.clearTimeout(moodTimerRef.current);
        applyMood(head, opts.mood);
        moodTimerRef.current = window.setTimeout(restoreMood, durationMs + 300);
      }
      head.speakAudio({
        audio: audioBuffer,
        words: cue.words,
        wtimes: cue.wtimes,
        wdurations: cue.wdurations,
        visemes: track.visemes,
        vtimes: track.vtimes,
        vdurations: track.vdurations,
      }, { lipsyncLang });
      return true;
    } catch (err) {
      console.warn('[GLBAvatar] speakAudio failed:', err);
      return false;
    }
  };

  // ---------------------------------------------------------------------------
  // Expose imperative handle so Avatar.tsx can call speakAudio / stopSpeech
  // ---------------------------------------------------------------------------

  useImperativeHandle(ref, () => ({
    speakAudio(audioBuffer: AudioBuffer, text: string, lang?: AvatarLanguage, opts?: AvatarSpeakOptions) {
      // Not ready (still loading or failed): let tts.ts play the audio normally instead.
      if (!headRef.current || isLoading || loadError) return false;
      pendingSpeechRef.current = null;
      return playSpeech(audioBuffer, text, lang, opts);
    },

    stopSpeech() {
      try { headRef.current?.stopSpeaking?.(); } catch (_) {}
      if (moodTimerRef.current !== null) restoreMood();
    },

    resumeAudio() {
      try {
        const ctx = headRef.current?.audioCtx as AudioContext | undefined;
        if (ctx && ctx.state === 'suspended') {
          ctx.resume().catch(() => {});
        }
      } catch (_) {}
    },
  }));

  // ---------------------------------------------------------------------------
  // Resume TalkingHead's internal AudioContext on first user gesture
  // Chrome blocks AudioContext.start() until a user gesture has occurred.
  // TalkingHead stores its context at head.audioCtx — we resume it on click.
  // ---------------------------------------------------------------------------

  useEffect(() => {
    const resume = () => {
      const head = headRef.current;
      if (!head) return;
      try {
        // TalkingHead exposes its AudioContext as head.audioCtx
        const ctx = head.audioCtx as AudioContext | undefined;
        if (ctx && ctx.state === 'suspended') {
          ctx.resume().catch(() => {});
        }
      } catch (_) {}
    };

    document.addEventListener('click', resume, { once: true });
    document.addEventListener('touchend', resume, { once: true });
    return () => {
      document.removeEventListener('click', resume);
      document.removeEventListener('touchend', resume);
    };
  }, []);

  // ---------------------------------------------------------------------------
  // Init — runs once on mount
  // ---------------------------------------------------------------------------

  useEffect(() => {
    let cancelled = false;

    async function initHead() {
      if (loadedRef.current || !containerRef.current) return;
      loadedRef.current = true;

      try {
        const THClass = await loadTalkingHead();
        if (cancelled) return;

        const node = containerRef.current!;

        // Dummy Google TTS endpoint — satisfies constructor check, never called
        // since we use speakAudio() exclusively
        const head = new THClass(node, {
          ttsEndpoint : 'https://texttospeech.googleapis.com/v1beta1/text:synthesize',
          ttsApikey   : '',
          ttsLang     : 'en-IN',
          ttsVoice    : 'en-IN-Standard-A',
          ttsRate     : 1.0,
          cameraView  : cameraViewRef.current,
          cameraRotateEnable: false,
          avatarMood  : moodRef.current,
          lipsyncLang : normalizeLipSyncLanguage(languageRef.current),
        });

        calmBetweenClips(head);
        headRef.current = head;

        try {
          await head.showAvatar(
            {
              url        : glbUrlRef.current,
              body       : 'F',
              lipsyncLang: normalizeLipSyncLanguage(languageRef.current),
            },
            (_ev: ProgressEvent) => {}
          );
        } catch (avatarErr: any) {
          console.warn('[GLBAvatar] showAvatar partial error:', avatarErr);
        }

        if (cancelled) return;
        setIsLoading(false);
        if (pendingSpeechRef.current) {
          const pending = pendingSpeechRef.current;
          pendingSpeechRef.current = null;
          playSpeech(pending.audioBuffer, pending.text, languageRef.current);
        }
        onReadyRef.current?.();

      } catch (err: any) {
        if (cancelled) return;
        console.error('[GLBAvatar] Fatal load error:', err);
        setLoadError(err?.message || 'Failed to load avatar');
        setIsLoading(false);
      }
    }

    initHead();

    return () => {
      cancelled = true;
      if (moodTimerRef.current !== null) window.clearTimeout(moodTimerRef.current);
      try { headRef.current?.dispose?.(); } catch (_) {}
      headRef.current   = null;
      loadedRef.current = false;
      pendingSpeechRef.current = null;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------------------------------------------------------------------------
  // Mood changes
  // ---------------------------------------------------------------------------

  useEffect(() => {
    const head = headRef.current;
    if (!head || isLoading) return;
    try {
      // A segment with its own mood is playing; restoreMood() applies this when it ends.
      if (moodTimerRef.current !== null) return;
      applyMood(head, toTalkingHeadMood(mood));
    } catch (_) {}
  }, [mood, isLoading]);

  // ---------------------------------------------------------------------------
  // Gestures — use speakAudio with a silent buffer so mouth stays closed
  // ---------------------------------------------------------------------------

  useEffect(() => {
    const head = headRef.current;
    if (!head || isLoading) return;
    if (!gesture || gesture === prevGesture.current) return;
    prevGesture.current = gesture;
    try {
      // Gestures just trigger an animation/mood — no TTS needed
      if (gesture === 'namaste')   applyMood(head, 'happy');
      else if (gesture === 'wave') applyMood(head, 'happy');
      else if (gesture === 'nod')  applyMood(head, 'neutral');
    } catch (_) {}
  }, [gesture, isLoading]);

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  return (
    <div
      className={`relative ${className}`}
      style={{ background: 'transparent', overflow: 'hidden', ...style }}
    >
      <div ref={containerRef} style={{ width: '100%', height: '100%' }} />

      {isLoading && !loadError && (
        <div className="absolute inset-0 flex items-center justify-center">
          <div className="flex flex-col items-center gap-2">
            <div className="w-8 h-8 rounded-full border-2 border-orange-400 border-t-transparent animate-spin" />
            <span className="text-xs text-orange-400 font-medium">Loading avatar…</span>
          </div>
        </div>
      )}

      {loadError && (
        <div className="absolute inset-0 flex items-center justify-center text-xs text-gray-400 p-4 text-center">
          <span>⚠️ Avatar unavailable</span>
        </div>
      )}
    </div>
  );
});

GLBAvatarInner.displayName = 'GLBAvatarInner';

/**
 * In low-data mode the 3D model is never downloaded: a static badge is shown instead,
 * the ref stays null, and tts.ts plays the voice as plain audio.
 */
export const GLBAvatar = forwardRef<GLBAvatarHandle, GLBAvatarProps>((props, ref) => {
  const lowData = useLowDataMode();
  if (!lowData) return <GLBAvatarInner ref={ref} {...props} />;
  return (
    <div
      className={`relative flex items-center justify-center ${props.className ?? ''}`}
      style={{ background: 'transparent', ...props.style }}
    >
      <div
        className="rounded-full flex items-center justify-center"
        style={{
          width: '60%', aspectRatio: '1', maxWidth: 160,
          background: 'linear-gradient(135deg, #FF6B35, #F59E0B)',
        }}
      >
        <UserRound color="white" style={{ width: '50%', height: '50%' }} />
      </div>
    </div>
  );
});

GLBAvatar.displayName = 'GLBAvatar';
