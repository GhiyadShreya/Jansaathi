/**
 * AvatarCanvas.tsx
 * The 3D avatar (React Three Fiber), loaded on demand by GLBAvatar.tsx so Three.js is
 * only downloaded when an avatar is actually shown (not at all in low-data mode).
 *
 * Built the way wass08's r3f-virtual-girlfriend does it (same Ready Player Me rig and
 * animation clips, public/avatar-animations.glb, taken from that project):
 *
 * LIP-SYNC: every frame the avatar reads the playing audio's clock (AudioContext
 * currentTime), finds the mouth cue active at that moment, lerps that viseme morph
 * towards 1 (speed 0.2) and every other viseme towards 0 (speed 0.1). The overlap
 * between the rising and falling shapes is what makes it read as speech rather than
 * a mouth snapping between poses. Cues come from Rhubarb on the backend when
 * available, otherwise from the audio in the browser (utils/visemes.ts).
 *
 * BODY: an AnimationMixer plays "Idle", and one of the "Talking_*" clips while she
 * speaks (a different one each loop). FACE: expression presets per mood + blinking.
 */

import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { buildVisemesFromAudio, calmTrack, VisemeTrack } from '../utils/visemes';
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

/** Idle + talking body animations (Mixamo clips on the Ready Player Me rig). */
export const AVATAR_ANIMATIONS_URL = '/avatar-animations.glb';
// Only Talking_0: Talking_1 and Talking_2 swing the hands behind the back (measured: up to
// 14 and 20 cm behind the chest), which looked strange. Variety comes from random start points.
const TALKING_CLIPS = ['Talking_0'];

// ---------------------------------------------------------------------------
// Loading (one download each, a skinned clone per avatar on screen)
// ---------------------------------------------------------------------------

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const sceneCache = new Map<string, Promise<THREE.Object3D>>();
let clipsPromise: Promise<THREE.AnimationClip[]> | null = null;

function loadModel(url: string): Promise<THREE.Object3D> {
  let p = sceneCache.get(url);
  if (!p) {
    p = loader.loadAsync(url).then(gltf => gltf.scene);
    p.catch(() => sceneCache.delete(url));
    sceneCache.set(url, p);
  }
  return p.then(scene => cloneSkinned(scene));
}

const HIPS_MOTION = 0.4;

/** Scales a rotation track's movement around its first pose by `amount` (0 = still, 1 = as is). */
function dampQuaternionTrack(track: THREE.KeyframeTrack, amount: number) {
  const v = track.values;
  const base = new THREE.Quaternion(v[0], v[1], v[2], v[3]);
  const q = new THREE.Quaternion();
  for (let i = 0; i < v.length; i += 4) {
    q.set(v[i], v[i + 1], v[i + 2], v[i + 3]);
    q.copy(base.clone().slerp(q, amount));
    v[i] = q.x; v[i + 1] = q.y; v[i + 2] = q.z; v[i + 3] = q.w;
  }
}

/** Animations are optional: without them she stands still with lowered arms. */
function loadClips(): Promise<THREE.AnimationClip[]> {
  clipsPromise ??= loader.loadAsync(AVATAR_ANIMATIONS_URL)
    .then(gltf => gltf.animations.map(clip => {
      // Hips: no travelling (position), and only 40% of the sway/turn, so she shifts her
      // weight like a person standing and talking instead of dancing.
      clip.tracks = clip.tracks.filter(t => t.name !== 'Hips.position');
      const hips = clip.tracks.find(t => t.name === 'Hips.quaternion');
      if (hips) dampQuaternionTrack(hips, HIPS_MOTION);
      return clip;
    }))
    .catch(err => {
      console.warn('[GLBAvatar] Animations unavailable, using a static pose:', err);
      clipsPromise = null;
      return [];
    });
  return clipsPromise;
}

// ---------------------------------------------------------------------------
// Face: visemes, expressions, blinking
// ---------------------------------------------------------------------------

const VISEMES = ['sil', 'PP', 'FF', 'TH', 'DD', 'kk', 'CH', 'SS', 'nn', 'RR', 'aa', 'E', 'I', 'O', 'U'];
/**
 * How far each mouth shape goes. This model's visemes at full strength open the jaw wide
 * and show all the teeth, which looks exaggerated in normal speech, so they stay partial.
 */
const VISEME_WEIGHT: Record<string, number> = {
  PP: 0.8, FF: 0.65, TH: 0.5, DD: 0.5, kk: 0.45, CH: 0.55, SS: 0.45, nn: 0.45, RR: 0.5,
  aa: 0.75, E: 0.62, I: 0.55, O: 0.7, U: 0.62, sil: 0,
};

/** Morph-target weights per mood (smile/sad from the reference's tuned presets). Others relax to 0. */
const EXPRESSIONS: Record<string, Record<string, number>> = {
  neutral: { mouthSmileLeft: 0.12, mouthSmileRight: 0.12 },
  happy: {
    browInnerUp: 0.17, eyeSquintLeft: 0.4, eyeSquintRight: 0.44, noseSneerLeft: 0.17, noseSneerRight: 0.14,
    mouthPressLeft: 0.61, mouthPressRight: 0.41, mouthSmileLeft: 0.3, mouthSmileRight: 0.3,
  },
  sad: {
    mouthFrownLeft: 0.6, mouthFrownRight: 0.6, mouthShrugLower: 0.4, browInnerUp: 0.45,
    eyeSquintLeft: 0.5, eyeSquintRight: 0.5, eyeLookDownLeft: 0.3, eyeLookDownRight: 0.3,
  },
  thinking: {
    browInnerUp: 0.25, browDownLeft: 0.15, eyeLookUpLeft: 0.3, eyeLookUpRight: 0.3,
    mouthPressLeft: 0.25, mouthPressRight: 0.25, mouthLeft: 0.12,
  },
  listening: {
    browInnerUp: 0.2, mouthSmileLeft: 0.2, mouthSmileRight: 0.2, eyeWideLeft: 0.12, eyeWideRight: 0.12,
  },
};
const EXPRESSION_KEYS = Array.from(new Set(Object.values(EXPRESSIONS).flatMap(Object.keys)));

/** The reference's per-frame lerp speeds (tuned at 60 fps), made frame-rate independent. */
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

function lerpMorph(m: Morphs, name: string, target: number, k: number) {
  const list = m.targets.get(name);
  if (!list) return;
  for (const { influences, index } of list) {
    influences[index] += (target - influences[index]) * k;
  }
}

// ---------------------------------------------------------------------------
// Fallback pose when the animation file can't load: arms down from the T-pose
// ---------------------------------------------------------------------------

function lowerArms(model: THREE.Object3D) {
  const a = new THREE.Vector3(), b = new THREE.Vector3();
  const q = new THREE.Quaternion(), qw = new THREE.Quaternion(), qp = new THREE.Quaternion();
  const aim = (bone: THREE.Object3D, child: THREE.Object3D, dir: THREE.Vector3) => {
    bone.updateWorldMatrix(true, true);
    bone.getWorldPosition(a); child.getWorldPosition(b);
    q.setFromUnitVectors(b.sub(a).normalize(), dir.normalize());
    bone.getWorldQuaternion(qw); bone.parent!.getWorldQuaternion(qp);
    bone.quaternion.copy(qp.invert().multiply(q.multiply(qw)));
    bone.updateWorldMatrix(false, true);
  };
  for (const side of ['Left', 'Right']) {
    const arm = model.getObjectByName(`${side}Arm`), fore = model.getObjectByName(`${side}ForeArm`);
    const hand = model.getObjectByName(`${side}Hand`);
    if (!arm || !fore || !hand) continue;
    const out = Math.sign(arm.getWorldPosition(new THREE.Vector3()).x) || (side === 'Left' ? 1 : -1);
    aim(arm, fore, new THREE.Vector3(0.2 * out, -1, 0.02));
    aim(fore, hand, new THREE.Vector3(0.08 * out, -1, 0.3));
  }
}

// ---------------------------------------------------------------------------
// Indian styling added in code: a bindi and a dupatta, fitted to the body by raycasting
// (the outfit textures themselves are repainted as a kurti in the GLB, see tools/avatar/)
// ---------------------------------------------------------------------------

/** Point on the front surface of `meshes` at (x, y), or null. Works in the bind pose. */
function frontSurface(meshes: THREE.Object3D[], x: number, y: number, z0: number): THREE.Vector3 | null {
  const ray = new THREE.Raycaster(new THREE.Vector3(x, y, z0 + 1), new THREE.Vector3(0, 0, -1));
  return ray.intersectObjects(meshes, false)[0]?.point ?? null;
}

function dupattaTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f6a21a'; g.fillRect(0, 0, 64, 256);              // saffron chiffon
  g.fillStyle = '#d4a017'; g.fillRect(0, 0, 8, 256); g.fillRect(56, 0, 8, 256); // gold borders
  g.fillStyle = '#8b1538'; g.fillRect(8, 0, 3, 256); g.fillRect(53, 0, 3, 256);
  g.fillStyle = '#ffe08a';
  for (let y = 10; y < 256; y += 22) for (const x of [22, 42]) { g.beginPath(); g.arc(x, y + (x === 42 ? 11 : 0), 2.2, 0, 7); g.fill(); }
  const t = new THREE.CanvasTexture(c);
  t.wrapT = THREE.RepeatWrapping; t.repeat.set(1, 3); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** A flat ribbon following `path` (world space), `width` wide, facing roughly +z. */
function ribbon(path: THREE.Vector3[], width: number): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(path);
  const n = 40, pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const side = new THREE.Vector3();
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const p = curve.getPoint(t), tan = curve.getTangent(t);
    side.set(0, 0, 1).cross(tan);                       // across the ribbon
    if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
    side.normalize().multiplyScalar(width / 2);
    pos.push(p.x - side.x, p.y - side.y, p.z - side.z, p.x + side.x, p.y + side.y, p.z + side.z);
    uv.push(0, t, 1, t);
    if (i < n) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Makes `geo` (built in world space, bind pose) a skinned mesh that moves exactly like the
 * nearest parts of `like` (the kurti), so it stays on the fabric as the body animates.
 */
function skinLike(geo: THREE.BufferGeometry, like: THREE.SkinnedMesh, mat: THREE.Material): THREE.SkinnedMesh {
  like.updateWorldMatrix(true, false);
  geo.applyMatrix4(like.matrixWorld.clone().invert());   // into the kurti's own space
  geo.computeVertexNormals();
  const src = like.geometry.attributes;
  const srcPos = src.position, srcIdx = src.skinIndex, srcW = src.skinWeight;
  const pos = geo.attributes.position;
  const idx = new Uint16Array(pos.count * 4), wts = new Float32Array(pos.count * 4);
  const v = new THREE.Vector3(), w = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    let best = 0, bestD = Infinity;
    for (let j = 0; j < srcPos.count; j++) {
      const d = w.fromBufferAttribute(srcPos, j).distanceToSquared(v);
      if (d < bestD) { bestD = d; best = j; }
    }
    for (let k = 0; k < 4; k++) {
      idx[i * 4 + k] = srcIdx.getComponent(best, k);
      wts[i * 4 + k] = srcW.getComponent(best, k);
    }
  }
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(idx, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(wts, 4));
  const mesh = new THREE.SkinnedMesh(geo, mat);
  mesh.position.copy(like.position); mesh.quaternion.copy(like.quaternion); mesh.scale.copy(like.scale);
  mesh.frustumCulled = false;
  like.parent!.add(mesh);
  mesh.bind(like.skeleton, like.bindMatrix);
  return mesh;
}

/** Adds `obj` (built in world space) as a child of `bone`, keeping its world placement. */
function attach(bone: THREE.Object3D, obj: THREE.Object3D) {
  bone.updateWorldMatrix(true, false);
  obj.applyMatrix4(bone.matrixWorld.clone().invert());
  bone.add(obj);
}

function addIndianStyling(model: THREE.Object3D) {
  model.updateWorldMatrix(true, true);
  const get = (n: string) => model.getObjectByName(n);
  const head = get('Head'), eye = get('LeftEye'), spine = get('Spine2'), neck = get('Neck');
  const meshes = (names: string[]) => names.map(get).filter(Boolean) as THREE.Object3D[];
  const wp = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());

  // Bindi: small red dot between the brows.
  const face = meshes(['Wolf3D_Head']);
  if (head && eye && face.length) {
    const h = wp(head), e = wp(eye);
    const p = frontSurface(face, h.x, e.y + 0.028, h.z);
    if (p) {
      const bindi = new THREE.Mesh(new THREE.CircleGeometry(0.0042, 20), new THREE.MeshStandardMaterial({ color: '#b3001b', roughness: 0.4 }));
      bindi.position.copy(p).add(new THREE.Vector3(0, 0, 0.0012));
      bindi.name = 'Saathi_Bindi';
      attach(head, bindi);
    }
  }

  // Dupatta: around the back of the neck, over both shoulders, hanging down the front.
  const torso = meshes(['Wolf3D_Outfit_Top', 'Wolf3D_Body']);
  const ls = get('LeftShoulder'), rs = get('RightShoulder'), hips = get('Hips');
  if (spine && neck && ls && rs && hips && torso.length) {
    const n = wp(neck), l = wp(ls), r = wp(rs), hp = wp(hips);
    const strand = (sx: number) => {
      const xs = [0.075, 0.09, 0.1, 0.105].map(v => n.x + sx * v);
      const ys = [n.y - 0.07, n.y - 0.2, n.y - 0.36, hp.y - 0.02];
      const front = xs.map((x, i) => {
        const p = frontSurface(torso, x, ys[i], n.z);
        return p ? p.add(new THREE.Vector3(0, 0, 0.024)) : new THREE.Vector3(x, ys[i], n.z + 0.12);
      });
      const shoulderX = sx > 0 ? Math.max(l.x, r.x) : Math.min(l.x, r.x);
      return [
        new THREE.Vector3(n.x + sx * 0.04, n.y - 0.03, n.z - 0.075),            // behind the neck
        new THREE.Vector3(n.x + sx * 0.08, n.y - 0.005, n.z - 0.035),
        new THREE.Vector3((n.x + shoulderX) / 2, n.y - 0.01, n.z + 0.03),      // over the shoulder
        ...front,
      ];
    };
    const mat = new THREE.MeshStandardMaterial({
      map: dupattaTexture(), side: THREE.DoubleSide, roughness: 0.8,
      // Drawn slightly in front of the kurti where they touch, so it never flickers under it.
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    });
    const top = get('Wolf3D_Outfit_Top') as THREE.SkinnedMesh | undefined;
    for (const sx of [1, -1]) {
      const geo = ribbon(strand(sx), 0.065);
      const m = top?.isSkinnedMesh ? skinLike(geo, top, mat) : new THREE.Mesh(geo, mat);
      m.name = 'Saathi_Dupatta';
      if (!top?.isSkinnedMesh) attach(spine, m);
    }
  }
}

// ---------------------------------------------------------------------------
// Body animation: Idle, and Talking_* while speaking
// ---------------------------------------------------------------------------

class Body {
  private mixer: THREE.AnimationMixer;
  private idle: THREE.AnimationAction | null = null;
  private talks: THREE.AnimationAction[] = [];
  private weights: number[] = [];
  private current = -1;
  private talking = false;
  private quietFor = 0;
  /** 0–1: how much the talking gestures are held back (during namaste). */
  suppress = 0;

  constructor(model: THREE.Object3D, clips: THREE.AnimationClip[]) {
    this.mixer = new THREE.AnimationMixer(model);
    const idleClip = clips.find(c => c.name === 'Idle');
    if (idleClip) { this.idle = this.mixer.clipAction(idleClip); this.idle.play(); }
    for (const name of TALKING_CLIPS) {
      const clip = clips.find(c => c.name === name);
      if (!clip) continue;
      const a = this.mixer.clipAction(clip);
      a.timeScale = 0.8;            // a bit slower: relaxed, not hurried
      a.setEffectiveWeight(0).play();
      this.talks.push(a); this.weights.push(0);
    }
  }

  get hasClips() { return !!this.idle; }

  update(dt: number, speaking: boolean) {
    if (speaking) {
      this.quietFor = 0;
      if (!this.talking && this.talks.length) {
        // A different gesture set for each new sentence/answer.
        this.talking = true;
        let next = Math.floor(Math.random() * this.talks.length);
        if (next === this.current && this.talks.length > 1) next = (next + 1) % this.talks.length;
        this.current = next;
        this.talks[next].time = Math.random() * this.talks[next].getClip().duration;
      }
    } else if (this.talking) {
      // Speech arrives in chunks with short gaps: only go back to Idle after a real pause.
      this.quietFor += dt;
      if (this.quietFor > 0.35) this.talking = false;
    }
    // Talking gestures are mixed over the calm idle pose (weights always add up to 1).
    // They ease in, and settle back to idle within about a second once she stops talking.
    let sum = 0;
    this.weights = this.weights.map((w, i) => {
      const target = this.talking && i === this.current ? TALK_WEIGHT * (1 - this.suppress) : 0;
      const nw = w + (target - w) * ease(target > w ? 0.04 : 0.07, dt);
      this.talks[i].setEffectiveWeight(nw);
      sum += nw;
      return nw;
    });
    this.idle?.setEffectiveWeight(1 - sum);
    this.mixer.update(dt);
  }

  dispose() { this.mixer.stopAllAction(); }
}

/** How much of the Talking clips shows over Idle while speaking (the rest is the calm idle pose). */
const TALK_WEIGHT = 0.8;

// ---------------------------------------------------------------------------
// Namaste: palms joined in front of the chest (two-bone IK), blended over the animation
// ---------------------------------------------------------------------------

const NAMASTE_IN = 0.55, NAMASTE_HOLD = 1.8, NAMASTE_OUT = 0.7;
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3();
const _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _qc = new THREE.Quaternion();

/** Rotates `bone` (world space) so the direction to `childPos` points along `dir`. */
function aimAt(bone: THREE.Object3D, childPos: THREE.Vector3, dir: THREE.Vector3) {
  bone.updateWorldMatrix(true, false);
  bone.getWorldPosition(_v1);
  _qa.setFromUnitVectors(_v2.copy(childPos).sub(_v1).normalize(), _v3.copy(dir).normalize());
  bone.getWorldQuaternion(_qb);
  bone.parent!.getWorldQuaternion(_qc);
  bone.quaternion.copy(_qc.invert().multiply(_qa.multiply(_qb)));
  bone.updateWorldMatrix(false, true);
}

class Namaste {
  private sides: {
    arm: THREE.Object3D; fore: THREE.Object3D; hand: THREE.Object3D; finger: THREE.Object3D; thumb: THREE.Object3D;
    sign: number; upper: number; lower: number;
  }[] = [];
  private spine: THREE.Object3D | undefined;
  private t = -1;   // seconds since the gesture started; -1 = not active
  private saved: THREE.Quaternion[] = [];

  constructor(model: THREE.Object3D) {
    model.updateWorldMatrix(true, true);
    this.spine = model.getObjectByName('Spine2');
    for (const side of ['Left', 'Right']) {
      const g = (n: string) => model.getObjectByName(`${side}${n}`);
      const arm = g('Arm'), fore = g('ForeArm'), hand = g('Hand'), finger = g('HandMiddle1'), thumb = g('HandThumb1');
      if (!arm || !fore || !hand || !finger || !thumb) continue;
      const wp = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());
      this.sides.push({
        arm, fore, hand, finger, thumb, sign: Math.sign(wp(arm).x) || 1,
        upper: wp(arm).distanceTo(wp(fore)), lower: wp(fore).distanceTo(wp(hand)),
      });
    }
  }

  start() { if (this.sides.length === 2 && this.spine) this.t = 0; }

  /** Current blend weight (0–1), smooth in and out. */
  private weight(): number {
    const t = this.t;
    if (t < 0) return 0;
    const s = (x: number) => x * x * (3 - 2 * x);
    if (t < NAMASTE_IN) return s(t / NAMASTE_IN);
    if (t < NAMASTE_IN + NAMASTE_HOLD) return 1;
    const out = (t - NAMASTE_IN - NAMASTE_HOLD) / NAMASTE_OUT;
    return out >= 1 ? 0 : s(1 - out);
  }

  /** Call after the mixer: returns the weight, so talking gestures can step aside. */
  update(dt: number): number {
    if (this.t < 0) return 0;
    this.t += dt;
    const w = this.weight();
    if (w <= 0) { this.t = -1; return 0; }
    const spine = this.spine!;
    spine.updateWorldMatrix(true, false);
    const chest = spine.getWorldPosition(new THREE.Vector3());
    // Where the palms meet: in front of the chest, a little below it (in the body's frame).
    const bodyQ = spine.getWorldQuaternion(new THREE.Quaternion());
    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(bodyQ);
    const up = new THREE.Vector3(0, 1, 0);
    const side = new THREE.Vector3().crossVectors(up, fwd).normalize();
    const meet = chest.clone().addScaledVector(fwd, 0.26).addScaledVector(up, -0.02);

    for (const s of this.sides) {
      const bones = [s.arm, s.fore, s.hand];
      this.saved = bones.map(b => b.quaternion.clone());   // the animated pose
      const shoulder = s.arm.getWorldPosition(new THREE.Vector3());
      // Each wrist sits a little to its own side of the meeting point (palm thickness).
      const wrist = meet.clone().addScaledVector(side, s.sign * 0.03).addScaledVector(up, -0.06);
      // Two-bone IK: elbow bent down and out to the side.
      const toW = wrist.clone().sub(shoulder);
      const d = Math.min(toW.length(), s.upper + s.lower - 1e-3);
      const dir = toW.normalize();
      const cosA = (s.upper * s.upper + d * d - s.lower * s.lower) / (2 * s.upper * d);
      const a = Math.acos(THREE.MathUtils.clamp(cosA, -1, 1));
      const pole = new THREE.Vector3().addScaledVector(up, -1).addScaledVector(side, s.sign * 0.6)
        .addScaledVector(dir, -new THREE.Vector3().addScaledVector(up, -1).addScaledVector(side, s.sign * 0.6).dot(dir))
        .normalize();
      const elbow = shoulder.clone().addScaledVector(dir, Math.cos(a) * s.upper).addScaledVector(pole, Math.sin(a) * s.upper);
      aimAt(s.arm, s.fore.getWorldPosition(new THREE.Vector3()), elbow.clone().sub(shoulder));
      aimAt(s.fore, s.hand.getWorldPosition(new THREE.Vector3()), wrist.clone().sub(elbow));
      // Hand: fingers up (tilted slightly forward), then roll so the thumb points to the chest.
      aimAt(s.hand, s.finger.getWorldPosition(new THREE.Vector3()), up.clone().addScaledVector(fwd, 0.25));
      const handPos = s.hand.getWorldPosition(new THREE.Vector3());
      const axis = s.finger.getWorldPosition(new THREE.Vector3()).sub(handPos).normalize();
      const thumbDir = s.thumb.getWorldPosition(new THREE.Vector3()).sub(handPos);
      const want = fwd.clone().negate();
      thumbDir.addScaledVector(axis, -thumbDir.dot(axis)).normalize();
      want.addScaledVector(axis, -want.dot(axis)).normalize();
      const roll = new THREE.Quaternion().setFromUnitVectors(thumbDir, want);
      const hq = s.hand.getWorldQuaternion(new THREE.Quaternion());
      const pq = s.hand.parent!.getWorldQuaternion(new THREE.Quaternion());
      s.hand.quaternion.copy(pq.invert().multiply(roll.multiply(hq)));
      // Blend from the animated pose to the namaste pose.
      bones.forEach((b, i) => b.quaternion.copy(this.saved[i].clone().slerp(b.quaternion, w)));
    }
    return w;
  }
}

// ---------------------------------------------------------------------------
// Gaze: neck, head and eyes turned towards the camera (the user), on top of the animation
// ---------------------------------------------------------------------------

class Gaze {
  private parts: { bone: THREE.Object3D; fwd: THREE.Vector3; rest: THREE.Quaternion; weight: number; max: number }[] = [];
  private q = new THREE.Quaternion();
  private wq = new THREE.Quaternion();
  private pq = new THREE.Quaternion();
  private p = new THREE.Vector3();
  private f = new THREE.Vector3();
  private want = new THREE.Vector3();

  constructor(model: THREE.Object3D, private animated: boolean) {
    model.updateWorldMatrix(true, true);
    for (const [name, weight, maxDeg] of [['Neck', 0.35, 20], ['Head', 0.7, 30], ['LeftEye', 1, 25], ['RightEye', 1, 25]] as const) {
      const bone = model.getObjectByName(name);
      if (!bone) continue;
      // The model faces +Z in its bind pose: remember that direction in the bone's own space.
      const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(bone.getWorldQuaternion(new THREE.Quaternion()).invert());
      this.parts.push({ bone, fwd, rest: bone.quaternion.clone(), weight, max: THREE.MathUtils.degToRad(maxDeg) });
    }
  }

  update(target: THREE.Vector3) {
    for (const part of this.parts) {
      const { bone } = part;
      // Eyes (and everything, without animations) aren't reset by the mixer: start from rest.
      if (!this.animated || bone.name.endsWith('Eye')) bone.quaternion.copy(part.rest);
      bone.updateWorldMatrix(true, false);
      bone.getWorldQuaternion(this.wq);
      bone.getWorldPosition(this.p);
      this.f.copy(part.fwd).applyQuaternion(this.wq);
      this.want.copy(target).sub(this.p).normalize();
      this.q.setFromUnitVectors(this.f, this.want);
      const angle = 2 * Math.acos(Math.min(1, Math.abs(this.q.w)));
      const t = part.weight * (angle > part.max ? part.max / angle : 1);
      this.q.slerp(IDENTITY, 1 - t);
      bone.parent!.getWorldQuaternion(this.pq);
      bone.quaternion.copy(this.pq.invert().multiply(this.q.multiply(this.wq)));
    }
  }
}
const IDENTITY = new THREE.Quaternion();

// ---------------------------------------------------------------------------
// Camera framing: fit the wanted part of the body to the canvas, follow the head
// ---------------------------------------------------------------------------

/** Vertical extent (relative to the head bone) and width to keep in view, in metres. */
const FRAMES: Record<CameraView, { top: number; bottom: number; width: number; fov: number }> = {
  head: { top: 0.24, bottom: -0.2, width: 0.36, fov: 22 },
  upper: { top: 0.26, bottom: -0.78, width: 0.62, fov: 28 },
  full: { top: 0.28, bottom: -1.62, width: 1.05, fov: 30 },
};
const MARGIN = 1.08;
const _eyePos = new THREE.Vector3();

// ---------------------------------------------------------------------------
// Scene contents (inside <Canvas>)
// ---------------------------------------------------------------------------

/** Lines that open with a greeting get a namaste. */
const GREETING = /^(नमस्ते|नमस्कार|નમસ્તે|નમસ્કાર|ਸਤ ਸ੍ਰੀ ਅਕਾਲ|ਨਮਸਤੇ|namaste|namaskar)/i;

interface SceneProps {
  model: THREE.Object3D;
  morphs: Morphs;
  body: Body;
  gaze: Gaze;
  namaste: Namaste;
  cameraView: CameraView;
  speechRef: React.MutableRefObject<Speech | null>;
  moodRef: React.MutableRefObject<string>;
}

function AvatarScene({ model, morphs, body, gaze, namaste, cameraView, speechRef, moodRef }: SceneProps) {
  const { camera, size } = useThree();
  const head = useRef(model.getObjectByName('Head'));
  const eye = useRef(model.getObjectByName('LeftEye'));
  const eyeLevel = useRef(0);
  const headPos = useRef(new THREE.Vector3());
  const look = useRef<THREE.Vector3 | null>(null);
  const blink = useRef({ next: 1 + Math.random() * 4, until: 0 });

  useEffect(() => { look.current = null; }, [cameraView, size.width, size.height]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.1);
    const t = state.clock.elapsedTime;
    const speech = speechRef.current;

    // --- Lip-sync: the cue active at the audio's current time ---
    let active: string | null = null;
    let speaking = false;
    if (speech) {
      const ms = (getAudioContext().currentTime - speech.startAt) * 1000;
      if (ms > speech.duration * 1000 + 150) {
        speechRef.current = null;
      } else if (ms >= 0) {
        speaking = true;
        const { visemes, vtimes, vdurations } = speech.track;
        while (speech.cue < visemes.length && vtimes[speech.cue] + vdurations[speech.cue] < ms) speech.cue++;
        if (speech.cue < visemes.length && vtimes[speech.cue] <= ms) active = visemes[speech.cue];
      }
    }
    const kOn = ease(0.16, dt);
    const kOff = ease(0.12, dt);
    for (const v of VISEMES) {
      lerpMorph(morphs, `viseme_${v}`, v === active ? (VISEME_WEIGHT[v] ?? 0.4) : 0, v === active ? kOn : kOff);
    }

    // --- Expression for the current mood ---
    const mood = (speaking && speech?.mood) || moodRef.current;
    const expression = EXPRESSIONS[mood] ?? EXPRESSIONS.neutral;
    const kExpr = ease(0.1, dt);
    for (const key of EXPRESSION_KEYS) lerpMorph(morphs, key, expression[key] ?? 0, kExpr);

    // --- Blink: 200 ms, every 1–5 s ---
    const b = blink.current;
    if (t > b.next) { b.until = t + 0.2; b.next = t + 1 + Math.random() * 4; }
    const kBlink = ease(0.5, dt);
    lerpMorph(morphs, 'eyeBlinkLeft', t < b.until ? 1 : 0, kBlink);
    lerpMorph(morphs, 'eyeBlinkRight', t < b.until ? 1 : 0, kBlink);

    // --- Body, then look at the user ---
    body.update(dt, speaking);
    body.suppress = namaste.update(dt);
    gaze.update(camera.position);

    // --- Camera: fit the frame, gently following the head as the body moves ---
    if (head.current) {
      head.current.getWorldPosition(headPos.current);
      const f = FRAMES[cameraView];
      const cam = camera as THREE.PerspectiveCamera;
      const aspect = size.width / Math.max(size.height, 1);
      const tanHalf = Math.tan(THREE.MathUtils.degToRad(f.fov / 2));
      const height = f.top - f.bottom;
      const distance = MARGIN * Math.max(height / 2 / tanHalf, f.width / 2 / (tanHalf * aspect));
      const goal = new THREE.Vector3(
        cameraView === 'full' ? 0 : headPos.current.x,
        headPos.current.y + (f.top + f.bottom) / 2,
        cameraView === 'full' ? 0 : headPos.current.z,
      );
      // Camera at her eye level (like a person facing her), tilted down just enough to frame.
      const eyeY = eye.current ? eye.current.getWorldPosition(_eyePos).y : headPos.current.y + 0.07;
      if (!look.current) { look.current = goal.clone(); eyeLevel.current = eyeY; }
      else { look.current.lerp(goal, ease(0.04, dt)); eyeLevel.current += (eyeY - eyeLevel.current) * ease(0.04, dt); }
      cam.fov = f.fov;
      cam.position.set(look.current.x, eyeLevel.current, look.current.z + distance);
      cam.lookAt(look.current);
      cam.updateProjectionMatrix();
    }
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
  const [loaded, setLoaded] = useState<{ model: THREE.Object3D; morphs: Morphs; body: Body; gaze: Gaze; namaste: Namaste } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const speechRef = useRef<Speech | null>(null);
  const moodRef = useRef<string>(mood);
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;

  // A greeting gesture shows as a happy face; otherwise the mood the app asks for.
  moodRef.current = gesture === 'namaste' || gesture === 'wave' ? 'happy' : mood;

  // The app asks for a namaste (greeting screens): fold hands once.
  useEffect(() => {
    if (gesture === 'namaste' && loaded) loaded.namaste.start();
  }, [gesture, loaded]);

  useEffect(() => {
    let cancelled = false;
    let body: Body | null = null;
    Promise.all([loadModel(glbUrl), loadClips()]).then(([model, clips]) => {
      if (cancelled) return;
      const morphs = collectMorphs(model);
      try { addIndianStyling(model); } catch (err) { console.warn('[GLBAvatar] Styling skipped:', err); }
      body = new Body(model, clips);
      if (!body.hasClips) lowerArms(model);
      const gaze = new Gaze(model, body.hasClips);
      const namaste = new Namaste(model);
      setLoaded({ model, morphs, body, gaze, namaste });
      if (import.meta.env.DEV) {
        // Dev-only hook for automated avatar checks (stripped from production builds).
        ((window as any).__avatars ??= []).push({ morphs, speechRef, body, model, clips });
      }
      onReadyRef.current?.();
    }).catch(err => {
      if (cancelled) return;
      console.error('[GLBAvatar] Could not load avatar:', err);
      setLoadError(err?.message || 'Failed to load avatar');
    });
    return () => { cancelled = true; body?.dispose(); };
  }, [glbUrl]);

  const stop = () => {
    const s = speechRef.current;
    speechRef.current = null;
    if (s) { try { s.source.stop(); } catch { /* already stopped */ } }
  };

  useEffect(() => stop, []);

  useImperativeHandle(ref, () => ({
    speakAudio(audioBuffer, text, _lang, opts) {
      // Not ready (still loading or failed): let tts.ts play the audio normally instead.
      if (!loaded || loadError) return false;
      stop();
      // Greets with folded hands when the line starts with a greeting.
      if (GREETING.test(text.trim())) loaded.namaste.start();
      const ctx = getAudioContext();
      void resumeAudio();
      const source = ctx.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(ctx.destination);
      const startAt = ctx.currentTime + 0.03;
      source.start(startAt);
      const speech: Speech = {
        source, startAt, duration: audioBuffer.duration, cue: 0, mood: opts?.mood,
        track: calmTrack(opts?.track ?? buildVisemesFromAudio(audioBuffer)),
      };
      source.onended = () => { if (speechRef.current === speech) speechRef.current = null; };
      speechRef.current = speech;
      // Rhubarb's mouth shapes arrived after the audio started: switch to them mid-clip.
      opts?.trackLater?.then(track => {
        if (track && speechRef.current === speech) { speech.track = calmTrack(track); speech.cue = 0; }
      });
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
            morphs={loaded.morphs}
            body={loaded.body}
            gaze={loaded.gaze}
            namaste={loaded.namaste}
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
