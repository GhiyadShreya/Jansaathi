import React, { forwardRef, lazy, Suspense } from 'react';
import { UserRound } from 'lucide-react';
import { useLowDataMode } from '../utils/lowData';
import type { AvatarSpeakOptions } from '../services/tts';

// Source avatar.glb with 1024 px WebP textures and the outfit repainted (tools/avatar/): 9.2 MB -> 3.2 MB.
export const AVATAR_GLB_URL = '/avatar-saathi.glb';
export const AVATAR_ANIMATIONS_URL = '/avatar-animations.glb';

type AvatarMood = 'neutral' | 'happy' | 'thinking' | 'listening';
type AvatarLanguage = 'en' | 'hi' | 'gu' | 'pa';
export type CameraView = 'upper' | 'full' | 'head';

export interface GLBAvatarHandle {
  /** Play an AudioBuffer and lip-sync to it. Returns false if the avatar can't play it now. */
  speakAudio: (audioBuffer: AudioBuffer, text: string, lang?: AvatarLanguage, opts?: AvatarSpeakOptions) => boolean;
  stopSpeech: () => void;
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

/** In low-data mode the 3D model is never downloaded; a static badge is shown and tts.ts plays plain audio. */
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
