/**
 * 3D avatar (React Three Fiber), lazy-loaded by GLBAvatar so Three.js is only fetched when shown.
 * Rig and animation clips follow wass08's r3f-virtual-girlfriend. Lip-sync is driven by the
 * AudioContext clock; mouth cues come from Rhubarb (backend) or utils/visemes.ts.
 */
import React, { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { isLowEndDevice, usePageVisible } from '../utils/lowData';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { buildVisemesFromAudio, calmTrack, ENVELOPE_STEP_MS, loudnessEnvelope, VisemeTrack } from '../utils/visemes';
import { getAudioContext, resumeAudio } from '../utils/audioContext';
import type { SpeechMood } from '../services/tts';
import { AVATAR_ANIMATIONS_URL, AVATAR_GLB_URL, type CameraView, type GLBAvatarHandle, type GLBAvatarProps } from './GLBAvatar';

interface Speech {
  source: AudioBufferSourceNode;
  startAt: number;   // AudioContext time when the audio starts
  duration: number;  // seconds
  track: VisemeTrack;
  envelope: Float32Array;
  cue: number;       // index of the current viseme (advances as audio plays)
  mood?: SpeechMood;
}

// Only Talking_0: Talking_1 and Talking_2 swing the hands behind the back (measured: up to
// 14 and 20 cm behind the chest), which looked strange. Variety comes from random start points.
const TALKING_CLIPS = ['Talking_0'];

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

const VISEMES = ['sil', 'PP', 'FF', 'TH', 'DD', 'kk', 'CH', 'SS', 'nn', 'RR', 'aa', 'E', 'I', 'O', 'U'];
/**
 * Lip shapes stay light: how far the mouth opens comes from the audio's loudness (jawOpen),
 * which is always in sync, while the viseme only adds the lip form (rounded, wide, closed).
 */
const VISEME_WEIGHT: Record<string, number> = {
  PP: 0.6, FF: 0.4, TH: 0.3, DD: 0.3, kk: 0.25, CH: 0.35, SS: 0.3, nn: 0.25, RR: 0.3,
  aa: 0.35, E: 0.35, I: 0.3, O: 0.45, U: 0.45, sil: 0,
};
const JAW_MAX = 0.3;
/** The mouth moves slightly before the sound, as in real speech. */
const MOUTH_LEAD_MS = 40;
/** Tracks timed from the text are already clean; smoothing would merge real short sounds. */
const prepareTrack = (track: VisemeTrack) => (track.source === 'alignment' ? track : calmTrack(track));
const SILENCE_LEVEL = 0.1;
/** Lips can only close if the jaw does: m/p/b almost shut it, f/v half. */
const JAW_FOR_SHAPE: Record<string, number> = { PP: 0.15, FF: 0.5 };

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

/** Point on the front surface of `meshes` at (x, y), or null. Works in the bind pose. */
function frontSurface(meshes: THREE.Object3D[], x: number, y: number, z0: number): THREE.Vector3 | null {
  const ray = new THREE.Raycaster(new THREE.Vector3(x, y, z0 + 1), new THREE.Vector3(0, 0, -1));
  return ray.intersectObjects(meshes, false)[0]?.point ?? null;
}

function backSurface(meshes: THREE.Object3D[], x: number, y: number, z0: number): THREE.Vector3 | null {
  const ray = new THREE.Raycaster(new THREE.Vector3(x, y, z0 - 1), new THREE.Vector3(0, 0, 1));
  return ray.intersectObjects(meshes, false)[0]?.point ?? null;
}

function topSurface(meshes: THREE.Object3D[], x: number, z: number, y0: number): THREE.Vector3 | null {
  const ray = new THREE.Raycaster(new THREE.Vector3(x, y0 + 1, z), new THREE.Vector3(0, -1, 0));
  return ray.intersectObjects(meshes, false)[0]?.point ?? null;
}

/** Saree colours: red silk printed with gold paisleys, gold zari border with a green line. */
const SAREE = { base: '#a3122a', motif: '#d9a441', motifLight: '#f2d27e', border: '#d6a848', line: '#1f6f4a' };

function paisley(g: CanvasRenderingContext2D, x: number, y: number, s: number, turn: number) {
  g.save();
  g.translate(x, y); g.rotate(turn);
  g.fillStyle = SAREE.motif;
  g.beginPath();
  g.moveTo(0, -1.5 * s);
  g.bezierCurveTo(0.95 * s, -0.7 * s, 0.85 * s, 0.9 * s, 0, 0.9 * s);
  g.bezierCurveTo(-0.85 * s, 0.9 * s, -0.75 * s, -0.2 * s, 0, -1.5 * s);
  g.fill();
  g.fillStyle = SAREE.base;
  g.beginPath(); g.arc(0, 0.15 * s, 0.42 * s, 0, 7); g.fill();
  g.fillStyle = SAREE.motifLight;
  g.beginPath(); g.arc(0, 0.15 * s, 0.2 * s, 0, 7); g.fill();
  g.restore();
}

/** All-over print: staggered paisleys with small three-dot florets between them. */
function paintPrint(g: CanvasRenderingContext2D, w: number, h: number) {
  g.fillStyle = SAREE.base; g.fillRect(0, 0, w, h);
  const cell = 64;
  for (let row = 0, y = 0; y < h + cell; row++, y += cell) {
    for (let x = row % 2 ? cell / 2 : 0; x < w + cell; x += cell) {
      paisley(g, x, y, 11, row % 2 ? 0.7 : -0.7);
      g.fillStyle = SAREE.motifLight;
      for (const [dx, dy] of [[0, -3], [-3, 2], [3, 2]]) { g.beginPath(); g.arc(x + cell / 2 + dx, y + cell / 2 + dy, 1.8, 0, 7); g.fill(); }
    }
  }
}

function zari(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, lineAtStart: boolean, vertical: boolean) {
  g.fillStyle = SAREE.border; g.fillRect(x, y, w, h);
  g.fillStyle = SAREE.line;
  const t = Math.max(3, (vertical ? w : h) * 0.12);
  if (vertical) g.fillRect(lineAtStart ? x : x + w - t, y, t, h);
  else g.fillRect(x, lineAtStart ? y : y + h - t, w, t);
  g.fillStyle = SAREE.base;
  const step = 14;
  for (let k = step / 2; k < (vertical ? h : w); k += step) {
    g.beginPath();
    if (vertical) g.arc(x + w / 2 + (lineAtStart ? t / 2 : -t / 2), y + k, 2.2, 0, 7);
    else g.arc(x + k, y + h / 2 + (lineAtStart ? t / 2 : -t / 2), 2.2, 0, 7);
    g.fill();
  }
}

function canvasTexture(c: HTMLCanvasElement, repeatU: number, repeatV: number): THREE.Texture {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeatU, repeatV); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

/** Pallu fabric: the print with a zari border down both long edges. */
function palluTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 512;
  const g = c.getContext('2d')!;
  paintPrint(g, 256, 512);
  zari(g, 0, 0, 40, 512, false, true);
  zari(g, 216, 0, 40, 512, true, true);
  return canvasTexture(c, 1, 2);
}

/**
 * Skirt fabric (u around the body, repeated 3 times; v from waist to hem, once). Twice as tall as
 * wide, so the print keeps its shape on a skirt about as long as a third of its girth x 2.
 */
function skirtTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 1024;
  const g = c.getContext('2d')!;
  paintPrint(g, 512, 1024);
  zari(g, 0, 960, 512, 64, true, false);
  return canvasTexture(c, 3, 1);
}

function ribbon(path: THREE.Vector3[], width: number): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(path);
  const n = 40, pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const side = new THREE.Vector3();
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const p = curve.getPoint(t), tan = curve.getTangent(t);
    side.set(0, 0, 1).cross(tan);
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
  geo.applyMatrix4(like.matrixWorld.clone().invert());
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

function attach(bone: THREE.Object3D, obj: THREE.Object3D) {
  bone.updateWorldMatrix(true, false);
  obj.applyMatrix4(bone.matrixWorld.clone().invert());
  bone.add(obj);
}

/**
 * The saree's lower drape: a skirt from the waist to just above the ankles, fitted around the
 * legs at every height, hanging straight from the widest point, flaring a little and pleated at
 * the front. It moves with the hips.
 */
function addSareeSkirt(get: (n: string) => THREE.Object3D | undefined, wp: (o: THREE.Object3D) => THREE.Vector3) {
  const hips = get('Hips'), lf = get('LeftFoot'), rf = get('RightFoot'), lu = get('LeftUpLeg'), ru = get('RightUpLeg');
  const trousers = get('Wolf3D_Outfit_Bottom') as THREE.SkinnedMesh | undefined;
  const blouse = get('Wolf3D_Outfit_Top');
  if (!hips || !lf || !rf || !lu || !ru || !trousers?.isSkinnedMesh) return;
  const hp = wp(hips);
  // Starts just under the blouse's hem, so the blouse overlaps it like a tucked-in saree.
  const blouseHem = blouse ? new THREE.Box3().setFromObject(blouse).min.y : hp.y;
  const waistY = blouseHem + 0.03, hemY = Math.min(wp(lf).y, wp(rf).y) - 0.03;  // falls over the shoes
  const RINGS = 30, SEG = 96, MARGIN = 0.012, P = 2.6;

  // Widest extent of the trousers at each ring's height, from their vertices (one pass; casting
  // rays at a skinned mesh re-skins it per ray and froze slower devices for seconds).
  const span = waistY - hemY;
  const lo = Array<number>(RINGS + 1).fill(Infinity), hi = Array<number>(RINGS + 1).fill(-Infinity);
  const back = Array<number>(RINGS + 1).fill(Infinity), front = Array<number>(RINGS + 1).fill(-Infinity);
  const v = new THREE.Vector3();
  trousers.updateWorldMatrix(true, false);
  const trouserVerts = trousers.geometry.attributes.position.count;
  for (let k = 0; k < trouserVerts; k++) {
    trousers.getVertexPosition(k, v).applyMatrix4(trousers.matrixWorld);
    const i = Math.round(((waistY - v.y) / span) * RINGS);
    if (i < 0 || i > RINGS || Math.abs(v.x - hp.x) > 0.3) continue;
    lo[i] = Math.min(lo[i], v.x); hi[i] = Math.max(hi[i], v.x);
    back[i] = Math.min(back[i], v.z); front[i] = Math.max(front[i], v.z);
  }
  const rx: number[] = [], rz: number[] = [], cz: number[] = [];
  for (let i = 0; i <= RINGS; i++) {
    if (!Number.isFinite(lo[i])) {
      rx.push(rx[i - 1] ?? 0.16); rz.push(rz[i - 1] ?? 0.12); cz.push(cz[i - 1] ?? hp.z);
      continue;
    }
    rx.push(Math.max(hi[i] - hp.x, hp.x - lo[i]) + MARGIN);
    rz.push((front[i] - back[i]) / 2 + MARGIN);
    cz.push((front[i] + back[i]) / 2);
  }
  for (let i = 0; i <= RINGS; i++) {
    rz[i] = Math.max(rz[i], rx[i] * 0.6);  // a waist is round, never a flat slit
    if (i > 0) { rx[i] = Math.max(rx[i], rx[i - 1]); rz[i] = Math.max(rz[i], rz[i - 1]); }
  }

  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let i = 0; i <= RINGS; i++) {
    const t = i / RINGS, y = waistY + (hemY - waistY) * t;
    const flare = 0.025 * t * t;
    for (let j = 0; j <= SEG; j++) {
      const th = (j / SEG) * Math.PI * 2;
      const s = Math.sin(th), c = Math.cos(th);
      const r = 1 / Math.pow(Math.pow(Math.abs(s) / (rx[i] + flare), P) + Math.pow(Math.abs(c) / (rz[i] + flare), P), 1 / P);
      const fromFront = Math.min(th, Math.PI * 2 - th);
      const pleat = fromFront < 0.55 ? 0.008 * (0.35 + 0.65 * t) * (1 - fromFront / 0.55) * (0.5 + 0.5 * Math.cos(th * 57)) : 0;
      pos.push(hp.x + s * (r + pleat), y, cz[i] + c * (r + pleat));
      uv.push(j / SEG, 1 - t);
      if (i < RINGS && j < SEG) {
        const a = i * (SEG + 1) + j, b = a + SEG + 1;
        idx.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  trousers.updateWorldMatrix(true, false);
  geo.applyMatrix4(trousers.matrixWorld.clone().invert());
  geo.computeVertexNormals();
  // Hips at the waist; towards the hem each side follows its own thigh, so a leg that steps
  // forward moves the fabric instead of coming through it.
  const bones = trousers.skeleton.bones;
  const [bHips, bLeft, bRight] = [hips, lu, ru].map(b => bones.indexOf(b as THREE.Bone));
  const leftSign = Math.sign(wp(lu).x - hp.x) || 1;
  const count = pos.length / 3;
  const skinIndex = new Uint16Array(count * 4), skinWeight = new Float32Array(count * 4);
  for (let i = 0; i <= RINGS; i++) {
    const t = i / RINGS;
    const legPart = 0.85 * THREE.MathUtils.smoothstep(t, 0.05, 0.6);
    for (let j = 0; j <= SEG; j++) {
      const k = (i * (SEG + 1) + j) * 4;
      const toLeft = THREE.MathUtils.clamp(0.5 + 0.75 * leftSign * Math.sin((j / SEG) * Math.PI * 2), 0, 1);
      skinIndex.set([bHips, bLeft, bRight, 0], k);
      skinWeight.set([1 - legPart, legPart * toLeft, legPart * (1 - toLeft), 0], k);
    }
  }
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeight, 4));
  const skirt = new THREE.SkinnedMesh(geo, new THREE.MeshStandardMaterial({ map: skirtTexture(), side: THREE.DoubleSide, roughness: 0.55, metalness: 0.05 }));
  skirt.position.copy(trousers.position); skirt.quaternion.copy(trousers.quaternion); skirt.scale.copy(trousers.scale);
  skirt.frustumCulled = false;
  skirt.name = 'Saathi_SareeSkirt';
  trousers.parent!.add(skirt);
  skirt.bind(trousers.skeleton, trousers.bindMatrix);
  // Under a saree there are no trousers; left visible, a leg stepping forward shows through.
  trousers.visible = false;
}

/** Bindi and the saree (pallu and skirt); the blouse itself is repainted in the GLB (tools/avatar/). */
function addUniform(model: THREE.Object3D) {
  model.updateWorldMatrix(true, true);
  const get = (n: string) => model.getObjectByName(n);
  const head = get('Head'), eye = get('LeftEye'), spine = get('Spine2'), neck = get('Neck');
  const meshes = (names: string[]) => names.map(get).filter(Boolean) as THREE.Object3D[];
  const wp = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());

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

  // Pallu: from the right hip across the chest, over the left shoulder and down the back.
  addSareeSkirt(get, wp);
  const torso = meshes(['Wolf3D_Outfit_Top', 'Wolf3D_Body']);
  const ls = get('LeftShoulder'), rs = get('RightShoulder'), hips = get('Hips');
  if (spine && neck && ls && rs && hips && torso.length) {
    const n = wp(neck), l = wp(ls), r = wp(rs), hp = wp(hips);
    const toL = l.x - n.x, toR = r.x - n.x;
    const out = (p: THREE.Vector3 | null, x: number, y: number, z: number, dz: number) =>
      p ? p.add(new THREE.Vector3(0, 0, dz)) : new THREE.Vector3(x, y, z);
    const front = (x: number, y: number) => out(frontSurface(torso, x, y, n.z), x, y, n.z + 0.12, 0.022);
    const back = (x: number, y: number) => out(backSurface(torso, x, y, n.z), x, y, n.z - 0.12, -0.022);
    const sx = n.x + toL * 0.95;
    const shoulderTop = topSurface(torso, sx, n.z - 0.01, n.y);
    const path = [
      front(n.x + toR * 1.15, hp.y + 0.04),
      front(n.x + toR * 0.45, n.y - 0.3),
      front(n.x + toL * 0.55, n.y - 0.12),
      shoulderTop ? shoulderTop.add(new THREE.Vector3(0, 0.02, 0)) : new THREE.Vector3(sx, n.y - 0.01, n.z - 0.01),
      back(n.x + toL * 0.75, n.y - 0.16),
      back(n.x + toL * 0.55, hp.y + 0.02),
      back(n.x + toL * 0.45, hp.y - 0.22),
    ];
    const mat = new THREE.MeshStandardMaterial({
      map: palluTexture(), side: THREE.DoubleSide, roughness: 0.55, metalness: 0.05,
      // Drawn slightly in front of the blouse where they touch, so it never flickers under it.
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    });
    const top = get('Wolf3D_Outfit_Top') as THREE.SkinnedMesh | undefined;
    const geo = ribbon(path, 0.17);
    const pallu = top?.isSkinnedMesh ? skinLike(geo, top, mat) : new THREE.Mesh(geo, mat);
    pallu.name = 'Saathi_Pallu';
    if (!top?.isSkinnedMesh) attach(spine, pallu);
  }
}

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
      a.timeScale = 0.8;
      a.setEffectiveWeight(0).play();
      this.talks.push(a); this.weights.push(0);
    }
  }

  get hasClips() { return !!this.idle; }

  update(dt: number, speaking: boolean) {
    if (speaking) {
      this.quietFor = 0;
      if (!this.talking && this.talks.length) {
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

const TALK_WEIGHT = 0.8;

const NAMASTE_IN = 0.55, NAMASTE_HOLD = 1.8, NAMASTE_OUT = 0.7;
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3();
const _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _qc = new THREE.Quaternion();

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
    const bodyQ = spine.getWorldQuaternion(new THREE.Quaternion());
    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(bodyQ);
    const up = new THREE.Vector3(0, 1, 0);
    const side = new THREE.Vector3().crossVectors(up, fwd).normalize();
    const meet = chest.clone().addScaledVector(fwd, 0.26).addScaledVector(up, -0.02);

    for (const s of this.sides) {
      const bones = [s.arm, s.fore, s.hand];
      this.saved = bones.map(b => b.quaternion.clone());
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
      bones.forEach((b, i) => b.quaternion.copy(this.saved[i].clone().slerp(b.quaternion, w)));
    }
    return w;
  }
}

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

/** Vertical extent (relative to the head bone) and width to keep in view, in metres. */
const FRAMES: Record<CameraView, { top: number; bottom: number; width: number; fov: number }> = {
  head: { top: 0.24, bottom: -0.2, width: 0.36, fov: 22 },
  upper: { top: 0.26, bottom: -0.78, width: 0.62, fov: 28 },
  full: { top: 0.28, bottom: -1.62, width: 1.05, fov: 30 },
};
const MARGIN = 1.08;
const _eyePos = new THREE.Vector3();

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

    let active: string | null = null;
    let speaking = false;
    let level = 0;
    if (speech) {
      const ms = (getAudioContext().currentTime - speech.startAt) * 1000;
      if (ms > speech.duration * 1000 + 150) {
        speechRef.current = null;
      } else if (ms >= 0) {
        speaking = true;
        const ahead = ms + MOUTH_LEAD_MS;
        level = speech.envelope[Math.floor(ahead / ENVELOPE_STEP_MS)] ?? 0;
        const { visemes, vtimes, vdurations } = speech.track;
        while (speech.cue < visemes.length && vtimes[speech.cue] + vdurations[speech.cue] < ahead) speech.cue++;
        if (speech.cue < visemes.length && vtimes[speech.cue] <= ahead) active = visemes[speech.cue];
      }
    }
    if (level < SILENCE_LEVEL) active = null;
    const open = level < SILENCE_LEVEL ? 0 : Math.pow((level - SILENCE_LEVEL) / (1 - SILENCE_LEVEL), 0.7);
    const jawTarget = open * JAW_MAX * (active ? JAW_FOR_SHAPE[active] ?? 1 : 1);
    const jawNow = morphs.targets.get('jawOpen')?.[0];
    const jawRising = jawNow ? jawTarget > jawNow.influences[jawNow.index] : true;
    lerpMorph(morphs, 'jawOpen', jawTarget, ease(jawRising ? 0.5 : 0.3, dt));
    const kOn = ease(0.35, dt);
    const kOff = ease(0.25, dt);
    for (const v of VISEMES) {
      lerpMorph(morphs, `viseme_${v}`, v === active ? (VISEME_WEIGHT[v] ?? 0.3) : 0, v === active ? kOn : kOff);
    }

    const mood = (speaking && speech?.mood) || moodRef.current;
    const expression = EXPRESSIONS[mood] ?? EXPRESSIONS.neutral;
    const kExpr = ease(0.1, dt);
    for (const key of EXPRESSION_KEYS) lerpMorph(morphs, key, expression[key] ?? 0, kExpr);

    const b = blink.current;
    if (t > b.next) { b.until = t + 0.2; b.next = t + 1 + Math.random() * 4; }
    const kBlink = ease(0.5, dt);
    lerpMorph(morphs, 'eyeBlinkLeft', t < b.until ? 1 : 0, kBlink);
    lerpMorph(morphs, 'eyeBlinkRight', t < b.until ? 1 : 0, kBlink);

    body.update(dt, speaking);
    body.suppress = namaste.update(dt);
    gaze.update(camera.position);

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
  const pageVisible = usePageVisible();
  const lowEnd = useMemo(isLowEndDevice, []);

  moodRef.current = gesture === 'namaste' || gesture === 'wave' ? 'happy' : mood;

  useEffect(() => {
    if (gesture === 'namaste' && loaded) loaded.namaste.start();
  }, [gesture, loaded]);

  useEffect(() => {
    let cancelled = false;
    let body: Body | null = null;
    Promise.all([loadModel(glbUrl), loadClips()]).then(([model, clips]) => {
      if (cancelled) return;
      const morphs = collectMorphs(model);
      try { addUniform(model); } catch (err) { console.warn('[GLBAvatar] Styling skipped:', err); }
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
        track: prepareTrack(opts?.track ?? buildVisemesFromAudio(audioBuffer)),
        envelope: loudnessEnvelope(audioBuffer),
      };
      source.onended = () => { if (speechRef.current === speech) speechRef.current = null; };
      speechRef.current = speech;
      // Rhubarb's mouth shapes arrived after the audio started: switch to them mid-clip.
      opts?.trackLater?.then(track => {
        if (track && speechRef.current === speech) { speech.track = prepareTrack(track); speech.cue = 0; }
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
          dpr={lowEnd ? 1 : [1, 1.5]}
          frameloop={pageVisible ? 'always' : 'never'}
          gl={{ alpha: true, antialias: !lowEnd, powerPreference: 'low-power' }}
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
