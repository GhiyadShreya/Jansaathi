/**
 * AvatarCanvas.tsx
 * The 3D avatar (React Three Fiber), loaded on demand by GLBAvatar.tsx so Three.js is
 * only downloaded when an avatar is actually shown (not at all in low-data mode).
 *
 * LIP-SYNC: every frame the avatar reads the playing audio's clock (AudioContext
 * currentTime), finds the mouth shape (viseme) active at that moment and eases the
 * matching morph target towards it while the others relax. The mouth therefore
 * follows the audio actually coming out of the speakers, in any language.
 * Mouth shapes come from Rhubarb on the backend when available, otherwise they
 * are built from the audio in the browser (utils/visemes.ts).
 *
 * The model has no animation clips, so the body is posed in code: arms lowered from
 * the T-pose, breathing, a slow head sway and small nods while speaking. Expressions
 * (per mood) and blinking are morph targets.
 */

import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { buildVisemesFromAudio, VisemeTrack } from '../utils/visemes';
import { getAudioContext, resumeAudio } from '../utils/audioContext';
import type { SpeechMood } from '../services/tts';
import { AVATAR_GLB_URL, type CameraView, type GLBAvatarHandle, type GLBAvatarProps } from './GLBAvatar';

interface Speech {
  source: AudioBufferSourceNode;
  startAt: number;   // AudioContext time when the audio starts
  duration: number;  // seconds
  track: VisemeTrack;
  cue: number;       // index of the current viseme (advances as audio plays)
  mood?: SpeechMood;
}

// ---------------------------------------------------------------------------
// Model loading (one download, a skinned clone per avatar on screen)
// ---------------------------------------------------------------------------

const gltfCache = new Map<string, Promise<THREE.Object3D>>();

function loadModel(url: string): Promise<THREE.Object3D> {
  let p = gltfCache.get(url);
  if (!p) {
    p = new GLTFLoader().loadAsync(url).then(gltf => gltf.scene);
    p.catch(() => gltfCache.delete(url));
    gltfCache.set(url, p);
  }
  return p.then(scene => cloneSkinned(scene));
}

// ---------------------------------------------------------------------------
// Face: visemes, expressions, blinking
// ---------------------------------------------------------------------------

const VISEMES = ['sil', 'PP', 'FF', 'TH', 'DD', 'kk', 'CH', 'SS', 'nn', 'RR', 'aa', 'E', 'I', 'O', 'U'];
// Lips closed or teeth on lip need the full shape; open vowels look natural a bit lower.
const VISEME_WEIGHT: Record<string, number> = { PP: 1, FF: 0.9, TH: 0.8 };
const DEFAULT_VISEME_WEIGHT = 0.75;

/** Morph-target weights per mood. Everything not listed relaxes to 0. */
const EXPRESSIONS: Record<string, Record<string, number>> = {
  neutral: { mouthSmileLeft: 0.08, mouthSmileRight: 0.08 },
  happy: {
    mouthSmileLeft: 0.45, mouthSmileRight: 0.45, cheekSquintLeft: 0.25, cheekSquintRight: 0.25,
    eyeSquintLeft: 0.12, eyeSquintRight: 0.12, browOuterUpLeft: 0.1, browOuterUpRight: 0.1,
  },
  sad: {
    browInnerUp: 0.55, mouthFrownLeft: 0.3, mouthFrownRight: 0.3,
    eyeSquintLeft: 0.1, eyeSquintRight: 0.1, mouthPressLeft: 0.15, mouthPressRight: 0.15,
  },
  thinking: {
    browInnerUp: 0.25, browDownLeft: 0.15, eyesLookUp: 0.25, mouthPressLeft: 0.25, mouthPressRight: 0.25,
    mouthLeft: 0.12,
  },
  listening: {
    browInnerUp: 0.2, mouthSmileLeft: 0.2, mouthSmileRight: 0.2, eyeWideLeft: 0.12, eyeWideRight: 0.12,
  },
};
const EXPRESSION_KEYS = Array.from(new Set(Object.values(EXPRESSIONS).flatMap(Object.keys)));

/** Frame-rate independent easing: `rate` is the fraction covered per 1/60 s. */
const ease = (rate: number, dt: number) => 1 - Math.pow(1 - rate, dt * 60);

interface Morphs {
  /** For each morph name, every (mesh, index) that has it (head, teeth, eyes…). */
  targets: Map<string, { influences: number[]; index: number }[]>;
}

function collectMorphs(model: THREE.Object3D): Morphs {
  const targets: Morphs['targets'] = new Map();
  model.traverse(obj => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.morphTargetDictionary || !mesh.morphTargetInfluences) return;
    for (const [name, index] of Object.entries(mesh.morphTargetDictionary)) {
      if (!targets.has(name)) targets.set(name, []);
      targets.get(name)!.push({ influences: mesh.morphTargetInfluences, index });
    }
  });
  return { targets };
}

function easeMorph(m: Morphs, name: string, target: number, k: number) {
  const list = m.targets.get(name);
  if (!list) return;
  for (const { influences, index } of list) {
    influences[index] += (target - influences[index]) * k;
  }
}

// ---------------------------------------------------------------------------
// Body: lower the arms from the T-pose, then idle motion on top
// ---------------------------------------------------------------------------

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _qw = new THREE.Quaternion();
const _qp = new THREE.Quaternion();

/** Rotates `bone` so the direction to `child` points along `worldDir` (world space). */
function aimBone(bone: THREE.Object3D, child: THREE.Object3D, worldDir: THREE.Vector3) {
  bone.updateWorldMatrix(true, true);
  bone.getWorldPosition(_a);
  child.getWorldPosition(_b);
  const current = _b.sub(_a).normalize();
  _q.setFromUnitVectors(current, worldDir.clone().normalize());
  bone.getWorldQuaternion(_qw);
  bone.parent!.getWorldQuaternion(_qp);
  bone.quaternion.copy(_qp.invert().multiply(_q.multiply(_qw)));
  bone.updateWorldMatrix(false, true);
}

interface Rig {
  bones: Record<string, THREE.Object3D | undefined>;
  base: Record<string, THREE.Quaternion>;
  headPos: THREE.Vector3;
}

function buildRig(model: THREE.Object3D): Rig {
  const get = (name: string) => model.getObjectByName(name) ?? undefined;
  const bones: Rig['bones'] = {};
  for (const n of ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head', 'LeftArm', 'LeftForeArm', 'LeftHand',
    'RightArm', 'RightForeArm', 'RightHand']) bones[n] = get(n);

  model.updateWorldMatrix(true, true);
  // Arms down beside the body, elbows slightly bent. Works whichever axis the bones use.
  for (const side of ['Left', 'Right'] as const) {
    const arm = bones[`${side}Arm`], fore = bones[`${side}ForeArm`], hand = bones[`${side}Hand`];
    if (!arm || !fore || !hand) continue;
    const outward = Math.sign(arm.getWorldPosition(new THREE.Vector3()).x) || (side === 'Left' ? 1 : -1);
    aimBone(arm, fore, new THREE.Vector3(0.2 * outward, -1, 0.02));
    aimBone(fore, hand, new THREE.Vector3(0.08 * outward, -1, 0.3));
  }

  const base: Rig['base'] = {};
  for (const [n, b] of Object.entries(bones)) if (b) base[n] = b.quaternion.clone();
  const headPos = new THREE.Vector3();
  bones.Head?.getWorldPosition(headPos);
  return { bones, base, headPos };
}

const _e = new THREE.Euler();
const _off = new THREE.Quaternion();

function poseBone(rig: Rig, name: string, x: number, y: number, z: number) {
  const bone = rig.bones[name];
  const base = rig.base[name];
  if (!bone || !base) return;
  _off.setFromEuler(_e.set(x, y, z));
  bone.quaternion.copy(base).multiply(_off);
}

// ---------------------------------------------------------------------------
// Scene contents (inside <Canvas>)
// ---------------------------------------------------------------------------

interface SceneProps {
  model: THREE.Object3D;
  rig: Rig;
  morphs: Morphs;
  cameraView: CameraView;
  speechRef: React.MutableRefObject<Speech | null>;
  moodRef: React.MutableRefObject<string>;
}

function AvatarScene({ model, rig, morphs, cameraView, speechRef, moodRef }: SceneProps) {
  const { camera } = useThree();
  const blink = useRef({ next: 1 + Math.random() * 3, until: 0 });

  // Frame the camera on the head / upper body / full body.
  useEffect(() => {
    const h = rig.headPos;
    const cam = camera as THREE.PerspectiveCamera;
    let target: THREE.Vector3, distance: number;
    if (cameraView === 'head') { target = new THREE.Vector3(h.x, h.y + 0.04, h.z); distance = 0.62; cam.fov = 24; }
    else if (cameraView === 'full') { target = new THREE.Vector3(h.x, h.y * 0.55, h.z); distance = 3.6; cam.fov = 30; }
    else { target = new THREE.Vector3(h.x, h.y - 0.2, h.z); distance = 1.35; cam.fov = 30; }
    cam.position.set(target.x, target.y + 0.02, target.z + distance);
    cam.lookAt(target);
    cam.updateProjectionMatrix();
  }, [camera, cameraView, rig]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.1);
    const t = state.clock.elapsedTime;
    const speech = speechRef.current;

    // --- Lip-sync: the viseme active at the audio's current time ---
    let active: string | null = null;
    let speaking = false;
    if (speech) {
      const ms = (getAudioContext().currentTime - speech.startAt) * 1000;
      if (ms > speech.duration * 1000 + 200) {
        speechRef.current = null;
      } else if (ms >= 0) {
        speaking = true;
        const { visemes, vtimes, vdurations } = speech.track;
        while (speech.cue < visemes.length && vtimes[speech.cue] + vdurations[speech.cue] <= ms) speech.cue++;
        if (speech.cue < visemes.length && vtimes[speech.cue] <= ms) active = visemes[speech.cue];
      }
    }
    const attack = ease(0.45, dt);
    const release = ease(0.25, dt);
    for (const v of VISEMES) {
      const on = v === active;
      easeMorph(morphs, `viseme_${v}`, on ? (VISEME_WEIGHT[v] ?? DEFAULT_VISEME_WEIGHT) : 0, on ? attack : release);
    }

    // --- Expression for the current mood ---
    const mood = (speaking && speech?.mood) || moodRef.current;
    const expression = EXPRESSIONS[mood] ?? EXPRESSIONS.neutral;
    const kExpr = ease(0.08, dt);
    for (const key of EXPRESSION_KEYS) easeMorph(morphs, key, expression[key] ?? 0, kExpr);

    // --- Blinking every 1.5–5 s ---
    const b = blink.current;
    if (t > b.next) { b.until = t + 0.13; b.next = t + 1.5 + Math.random() * 3.5; }
    const eyesShut = t < b.until ? 1 : 0;
    const kBlink = ease(0.6, dt);
    easeMorph(morphs, 'eyeBlinkLeft', eyesShut, kBlink);
    easeMorph(morphs, 'eyeBlinkRight', eyesShut, kBlink);

    // --- Body: breathing, slow sway, small nods while speaking ---
    const breath = Math.sin(t * 1.6) * 0.012;
    const talk = speaking ? 1 : 0;
    poseBone(rig, 'Spine1', breath, 0, 0);
    poseBone(rig, 'Spine2', breath * 0.8, Math.sin(t * 0.37) * 0.015, 0);
    poseBone(rig, 'Neck', 0, Math.sin(t * 0.29 + 1) * 0.03, 0);
    poseBone(rig, 'Head',
      Math.sin(t * 0.43) * 0.02 + talk * Math.sin(t * 3.1) * 0.025,
      Math.sin(t * 0.31) * 0.05 + talk * Math.sin(t * 1.7) * 0.03,
      Math.sin(t * 0.23 + 2) * 0.02);
    poseBone(rig, 'LeftArm', 0, 0, Math.sin(t * 1.6 + 0.5) * 0.01);
    poseBone(rig, 'RightArm', 0, 0, Math.sin(t * 1.6 + 0.5) * -0.01);
  });

  return (
    <>
      <ambientLight intensity={1.1} />
      <hemisphereLight args={['#fff7ed', '#c7b9a8', 0.8]} />
      <directionalLight position={[1.2, 2.2, 2.5]} intensity={2.2} />
      <directionalLight position={[-1.5, 1.2, 1]} intensity={0.6} color="#ffe4cc" />
      <primitive object={model} />
    </>
  );
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

const AvatarCanvas = forwardRef<GLBAvatarHandle, GLBAvatarProps>(({
  glbUrl     = AVATAR_GLB_URL,
  mood       = 'neutral',
  gesture    = null,
  cameraView = 'upper',
  className  = '',
  style      = {},
  onReady,
}, ref) => {
  const [loaded, setLoaded] = useState<{ model: THREE.Object3D; rig: Rig; morphs: Morphs } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const speechRef = useRef<Speech | null>(null);
  const moodRef = useRef<string>(mood);
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;

  // A greeting gesture shows as a happy face; otherwise the mood the app asks for.
  moodRef.current = gesture === 'namaste' || gesture === 'wave' ? 'happy' : mood;

  useEffect(() => {
    let cancelled = false;
    loadModel(glbUrl).then(model => {
      if (cancelled) return;
      const morphs = collectMorphs(model);
      setLoaded({ model, rig: buildRig(model), morphs });
      if (import.meta.env.DEV) {
        // Dev-only hook for automated lip-sync checks (stripped from production builds).
        ((window as any).__avatars ??= []).push({ morphs, speechRef });
      }
      onReadyRef.current?.();
    }).catch(err => {
      if (cancelled) return;
      console.error('[GLBAvatar] Could not load avatar:', err);
      setLoadError(err?.message || 'Failed to load avatar');
    });
    return () => { cancelled = true; };
  }, [glbUrl]);

  const stop = () => {
    const s = speechRef.current;
    speechRef.current = null;
    if (s) { try { s.source.stop(); } catch { /* already stopped */ } }
  };

  useEffect(() => stop, []);

  useImperativeHandle(ref, () => ({
    speakAudio(audioBuffer, _text, _lang, opts) {
      // Not ready (still loading or failed): let tts.ts play the audio normally instead.
      if (!loaded || loadError) return false;
      stop();
      const ctx = getAudioContext();
      void resumeAudio();
      const source = ctx.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(ctx.destination);
      const startAt = ctx.currentTime + 0.03;
      source.start(startAt);
      const speech: Speech = {
        source, startAt, duration: audioBuffer.duration, cue: 0, mood: opts?.mood,
        track: opts?.track ?? buildVisemesFromAudio(audioBuffer),
      };
      source.onended = () => { if (speechRef.current === speech) speechRef.current = null; };
      speechRef.current = speech;
      return true;
    },
    stopSpeech: stop,
    resumeAudio() { void resumeAudio(); },
  }), [loaded, loadError]);

  return (
    <div className={`relative ${className}`} style={{ background: 'transparent', overflow: 'hidden', ...style }}>
      {loaded && (
        <Canvas
          dpr={[1, 1.75]}
          gl={{ alpha: true, antialias: true, powerPreference: 'low-power' }}
          camera={{ fov: 30, near: 0.05, far: 50 }}
          style={{ width: '100%', height: '100%' }}
        >
          <AvatarScene
            model={loaded.model}
            rig={loaded.rig}
            morphs={loaded.morphs}
            cameraView={cameraView}
            speechRef={speechRef}
            moodRef={moodRef}
          />
        </Canvas>
      )}

      {!loaded && !loadError && (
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

AvatarCanvas.displayName = 'AvatarCanvas';

export default AvatarCanvas;
