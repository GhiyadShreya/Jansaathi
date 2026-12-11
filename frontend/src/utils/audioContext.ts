/**
 * audioContext.ts
 * One AudioContext for the whole app: TTS audio is decoded and played on it, and its
 * clock (currentTime) is what the avatar's lip-sync follows.
 * Browsers start it suspended until the user interacts with the page; the first
 * click, tap or key press resumes it.
 */

let ctx: AudioContext | null = null;

export function getAudioContext(): AudioContext {
  ctx ??= new AudioContext();
  return ctx;
}

export function resumeAudio(): Promise<void> {
  const c = getAudioContext();
  return c.state === 'suspended' ? c.resume().catch(() => {}) : Promise.resolve();
}

if (typeof window !== 'undefined') {
  const unlock = () => { void resumeAudio(); };
  for (const type of ['pointerdown', 'touchend', 'keydown'] as const) {
    window.addEventListener(type, unlock, { capture: true, passive: true });
  }
}
