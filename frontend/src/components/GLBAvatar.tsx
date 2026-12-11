/**
 * GLBAvatar.tsx
 * The avatar component used across the app. The 3D part (AvatarCanvas.tsx, with
 * Three.js) is loaded on demand; in low-data mode it is never loaded and a static
 * badge is shown instead.
 */

import React, { forwardRef, lazy, Suspense } from 'react';
import { UserRound } from 'lucide-react';
import { useLowDataMode } from '../utils/lowData';
import type { AvatarSpeakOptions } from '../services/tts';

/**
 * avatar.glb (the source) with textures resized to 1024 px WebP and the outfit repainted
 * as a kurti, churidar and juttis (tools/avatar/). 9.2 MB → 3.2 MB.
 */
export const AVATAR_GLB_URL = '/avatar-saathi.glb';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type AvatarMood = 'neutral' | 'happy' | 'thinking' | 'listening';
type AvatarLanguage = 'en' | 'hi' | 'gu' | 'pa';
export type CameraView = 'upper' | 'full' | 'head';

export interface GLBAvatarHandle {
  /** Play an AudioBuffer and lip-sync to it. Returns false if the avatar can't play it now. */
  speakAudio: (audioBuffer: AudioBuffer, text: string, lang?: AvatarLanguage, opts?: AvatarSpeakOptions) => boolean;
  /** Stop all speech immediately */
  stopSpeech: () => void;
  /** Resume the shared audio context after a user gesture */
  resumeAudio: () => void;
}

export interface GLBAvatarProps {
  glbUrl?: string;
  isSpeaking?: boolean;
  mood?: AvatarMood;
  gesture?: 'namaste' | 'wave' | 'nod' | null;
  speakText?: string;
  cameraView?: CameraView;
  language?: AvatarLanguage;
  className?: string;
  style?: React.CSSProperties;
  onReady?: () => void;
}

const AvatarCanvas = lazy(() => import('./AvatarCanvas'));

const Spinner: React.FC<{ className?: string; style?: React.CSSProperties }> = ({ className = '', style }) => (
  <div className={`relative ${className}`} style={{ background: 'transparent', ...style }}>
    <div className="absolute inset-0 flex items-center justify-center">
      <div className="flex flex-col items-center gap-2">
        <div className="w-8 h-8 rounded-full border-2 border-orange-400 border-t-transparent animate-spin" />
        <span className="text-xs text-orange-400 font-medium">Loading avatar…</span>
      </div>
    </div>
  </div>
);

/**
 * In low-data mode the 3D model is never downloaded: a static badge is shown instead,
 * the ref stays null, and tts.ts plays the voice as plain audio.
 */
export const GLBAvatar = forwardRef<GLBAvatarHandle, GLBAvatarProps>((props, ref) => {
  const lowData = useLowDataMode();
  if (!lowData) {
    return (
      <Suspense fallback={<Spinner className={props.className} style={props.style} />}>
        <AvatarCanvas ref={ref} {...props} />
      </Suspense>
    );
  }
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
