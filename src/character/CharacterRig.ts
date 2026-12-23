import type { Look } from '../progress/lookLogic';
import { WEAPONS, WEAPON_ORDER, type WeaponId } from '../combat/weapons/configs';
import type { MeleeAnim, MeleeId } from '../combat/meleeLogic';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Extra } from './extraKinds';

/**
 * Procedural articulated human, used by the player (regular meshes) and by pedestrians
 * (one InstancedMesh per body part). Real proportions (~1.78 m), jointed limbs
 * (shoulder/elbow/wrist, hip/knee/ankle), a face, hair, and a procedural
 * walk/run/aim/idle cycle. Origin is at the feet, +Z forward, +X = character's left.
 *
 * If a rigged .glb is supplied (see CharacterAssets.ts), it replaces this rig.
 */
export type PartName =
  | 'pelvis' | 'chest' | 'neck' | 'head' | 'eyes' | 'hair'
  | 'upperArmL' | 'upperArmR' | 'forearmL' | 'forearmR' | 'handL' | 'handR'
  | 'thighL' | 'thighR' | 'shinL' | 'shinR' | 'footL' | 'footR';

export const PARTS: PartName[] = [
  'pelvis', 'chest', 'neck', 'head', 'eyes', 'hair',
  'upperArmL', 'upperArmR', 'forearmL', 'forearmR', 'handL', 'handR',
  'thighL', 'thighR', 'shinL', 'shinR', 'footL', 'footR',
];

/** Which appearance color each part uses. */
export type ColorSlot = 'skin' | 'shirt' | 'sleeve' | 'pants' | 'shoes' | 'hair' | 'eyes';
export const PART_COLOR: Record<PartName, ColorSlot> = {
  pelvis: 'pants', chest: 'shirt', neck: 'skin', head: 'skin', eyes: 'eyes', hair: 'hair',
  upperArmL: 'shirt', upperArmR: 'shirt', forearmL: 'sleeve', forearmR: 'sleeve', handL: 'skin', handR: 'skin',
  thighL: 'pants', thighR: 'pants', shinL: 'pants', shinR: 'pants', footL: 'shoes', footR: 'shoes',
};

export interface Appearance {
  skin: number;
  shirt: number;
  /** forearm color: skin for short sleeves, shirt color for long sleeves */
  sleeve: number;
  pants: number;
  shoes: number;
  hair: number;
  eyes: number;
  /** body build multipliers */
  height: number;
  width: number;
  hairStyle: 0 | 1 | 2; // short, long, bald
  /** which body on the 3D models (left out: long hair means a woman's) */
  female?: boolean;
  /** headwear on the skinned model (accessories.ts); the box rig uses `extras` */
  hat?: number;
  hatColor?: number;
  /** optional garments / details drawn on top (saree, turban, bindi...; see extraKinds.ts) */
  extras?: Extra[];
}

const SKINS = [0xf1c8a5, 0xe0ac85, 0xc68a62, 0xa06a45, 0x7a4b2e, 0x5a3520];
const HAIRS = [0x1a1410, 0x2e2018, 0x4a3020, 0x7a5a3a, 0xb08850, 0x9a9a9a, 0x101010];
const SHIRTS = [0xd94f4f, 0x4f7fd9, 0xe8c547, 0x55b06a, 0xe8e8e8, 0x2d2d2d, 0xa25fd0, 0xf08a3c, 0x3fb7c9, 0x8b5a3c, 0xf2f2f2, 0x274060];
const PANTS = [0x2b3a55, 0x3a3a3a, 0x5a4a3a, 0x1f2a3a, 0x6b6b6b, 0x2e4a2e, 0xc8b89a, 0x111111];
const SHOES = [0x1a1a1a, 0x3a2a1a, 0xe8e8e8, 0x5a1a1a];
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];

export function randomAppearance(): Appearance {
  const skin = pick(SKINS);
  const shirt = pick(SHIRTS);
  return {
    skin, shirt, sleeve: Math.random() < 0.55 ? skin : shirt, pants: pick(PANTS), shoes: pick(SHOES),
    hair: pick(HAIRS), eyes: 0x1a1a1a,
    height: 0.92 + Math.random() * 0.14, width: 0.9 + Math.random() * 0.2,
    hairStyle: Math.random() < 0.12 ? 2 : Math.random() < 0.3 ? 1 : 0,
  };
}

export function copAppearance(): Appearance {
  const skin = pick(SKINS);
  return { skin, shirt: 0x1f3a6b, sleeve: 0x1f3a6b, pants: 0x111a2a, shoes: 0x0a0a0a, hair: pick(HAIRS), eyes: 0x1a1a1a, height: 1, width: 1.05, hairStyle: 0 };
}

export const PLAYER_APPEARANCE: Appearance = {
  skin: 0xc68a62, shirt: 0x2a2f38, sleeve: 0x2a2f38, pants: 0x34465e, shoes: 0x1a1a1a, hair: 0x1a1410, eyes: 0x1a1a1a,
  height: 1.0, width: 1.0, hairStyle: 0,
};

// ------------------------------------------------------------------ joints
type JointName =
  | 'pelvis' | 'spine' | 'neck' | 'head'
  | 'shoulderL' | 'shoulderR' | 'elbowL' | 'elbowR' | 'wristL' | 'wristR'
  | 'hipL' | 'hipR' | 'kneeL' | 'kneeR' | 'ankleL' | 'ankleR';

interface JointDef {
  parent: JointName | null;
  offset: [number, number, number];
}

const J: Record<JointName, JointDef> = {
  pelvis: { parent: null, offset: [0, 0.95, 0] },
  spine: { parent: 'pelvis', offset: [0, 0.07, 0] },
  neck: { parent: 'spine', offset: [0, 0.47, 0.0] },
  head: { parent: 'neck', offset: [0, 0.09, 0.01] },
  shoulderL: { parent: 'spine', offset: [0.215, 0.42, -0.01] },
  shoulderR: { parent: 'spine', offset: [-0.215, 0.42, -0.01] },
  elbowL: { parent: 'shoulderL', offset: [0, -0.29, 0] },
  elbowR: { parent: 'shoulderR', offset: [0, -0.29, 0] },
  wristL: { parent: 'elbowL', offset: [0, -0.26, 0] },
  wristR: { parent: 'elbowR', offset: [0, -0.26, 0] },
  hipL: { parent: 'pelvis', offset: [0.095, -0.03, 0] },
  hipR: { parent: 'pelvis', offset: [-0.095, -0.03, 0] },
  kneeL: { parent: 'hipL', offset: [0, -0.43, 0] },
  kneeR: { parent: 'hipR', offset: [0, -0.43, 0] },
  ankleL: { parent: 'kneeL', offset: [0, -0.42, 0] },
  ankleR: { parent: 'kneeR', offset: [0, -0.42, 0] },
};
const JOINT_ORDER: JointName[] = ['pelvis', 'spine', 'neck', 'head', 'shoulderL', 'shoulderR', 'elbowL', 'elbowR', 'wristL', 'wristR', 'hipL', 'hipR', 'kneeL', 'kneeR', 'ankleL', 'ankleR'];

const PART_JOINT: Record<PartName, JointName> = {
  pelvis: 'pelvis', chest: 'spine', neck: 'neck', head: 'head', eyes: 'head', hair: 'head',
  upperArmL: 'shoulderL', upperArmR: 'shoulderR', forearmL: 'elbowL', forearmR: 'elbowR', handL: 'wristL', handR: 'wristR',
  thighL: 'hipL', thighR: 'hipR', shinL: 'kneeL', shinR: 'kneeR', footL: 'ankleL', footR: 'ankleR',
};

// ------------------------------------------------------------------ geometry
function limb(rTop: number, rBottom: number, length: number): THREE.BufferGeometry {
  // tapered capsule hanging down from the joint
  const g = new THREE.CylinderGeometry(rTop, rBottom, length, 10, 1, true).translate(0, -length / 2, 0);
  const top = new THREE.SphereGeometry(rTop, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2);
  const bottom = new THREE.SphereGeometry(rBottom, 10, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).translate(0, -length, 0);
  return mergeGeometries([g.toNonIndexed(), top.toNonIndexed(), bottom.toNonIndexed()])!;
}

function torso(): THREE.BufferGeometry {
  // Lathe profile (radius, height) from waist to shoulders, flattened front-to-back
  const pts = [
    [0.0, -0.02], [0.135, 0.0], [0.14, 0.08], [0.15, 0.18], [0.172, 0.3], [0.185, 0.38], [0.18, 0.43], [0.13, 0.48], [0.06, 0.5], [0.0, 0.505],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const g = new THREE.LatheGeometry(pts, 16);
  g.scale(1.25, 1, 0.64);
  return g;
}

function headGeo(): THREE.BufferGeometry {
  const skull = new THREE.SphereGeometry(0.1, 16, 12).scale(0.95, 1.18, 1.05).translate(0, 0.12, 0);
  const jaw = new THREE.SphereGeometry(0.075, 12, 8).scale(1.05, 0.8, 1.05).translate(0, 0.06, 0.025);
  const nose = new THREE.ConeGeometry(0.016, 0.045, 6).rotateX(Math.PI / 2).translate(0, 0.11, 0.108);
  const earL = new THREE.SphereGeometry(0.025, 8, 6).scale(0.4, 1, 0.8).translate(0.093, 0.12, 0);
  const earR = earL.clone().translate(-0.186, 0, 0);
  return mergeGeometries([skull, jaw, nose, earL, earR].map((x) => x.toNonIndexed()))!;
}

function eyesGeo(): THREE.BufferGeometry {
  const e = new THREE.SphereGeometry(0.014, 8, 6).scale(1, 0.8, 0.6);
  const brow = new THREE.BoxGeometry(0.035, 0.007, 0.01);
  return mergeGeometries([
    e.clone().translate(0.036, 0.135, 0.096), e.clone().translate(-0.036, 0.135, 0.096),
    brow.clone().translate(0.036, 0.158, 0.1), brow.clone().translate(-0.036, 0.158, 0.1),
    new THREE.BoxGeometry(0.04, 0.006, 0.01).translate(0, 0.068, 0.098), // mouth
  ].map((x) => x.toNonIndexed()))!;
}

function hairGeo(style: number): THREE.BufferGeometry {
  if (style === 2) return new THREE.SphereGeometry(0.001, 3, 2); // bald
  const cap = new THREE.SphereGeometry(0.108, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55).scale(0.98, 1.15, 1.08).translate(0, 0.135, -0.008);
  if (style === 1) {
    const back = new THREE.CylinderGeometry(0.1, 0.085, 0.2, 12, 1, true, Math.PI * 0.6, Math.PI * 0.8).translate(0, 0.06, -0.01);
    return mergeGeometries([cap.toNonIndexed(), back.toNonIndexed()])!;
  }
  return cap;
}

function handGeo(): THREE.BufferGeometry {
  const palm = new THREE.BoxGeometry(0.075, 0.09, 0.03).translate(0, -0.05, 0);
  const thumb = new THREE.CapsuleGeometry(0.012, 0.03, 2, 6).rotateZ(0.5).translate(0.04, -0.04, 0.012);
  const fingers = new THREE.BoxGeometry(0.07, 0.06, 0.024).translate(0, -0.12, 0.004);
  return mergeGeometries([palm, thumb, fingers].map((x) => x.toNonIndexed()))!;
}

function footGeo(): THREE.BufferGeometry {
  const shoe = new THREE.BoxGeometry(0.095, 0.075, 0.25).translate(0, -0.045, 0.055);
  const toe = new THREE.SphereGeometry(0.048, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.8, 1.2).translate(0, -0.082, 0.17);
  return mergeGeometries([shoe.toNonIndexed(), toe.toNonIndexed()])!;
}

const geoCache = new Map<string, THREE.BufferGeometry>();
export function partGeometry(p: PartName, hairStyle = 0): THREE.BufferGeometry {
  const key = p === 'hair' ? `hair${hairStyle}` : p;
  let g = geoCache.get(key);
  if (g) return g;
  switch (p) {
    case 'pelvis': g = new THREE.SphereGeometry(0.16, 14, 10).scale(1.05, 0.62, 0.72).translate(0, 0.03, 0); break;
    case 'chest': g = torso(); break;
    case 'neck': g = new THREE.CylinderGeometry(0.048, 0.055, 0.12, 10).translate(0, 0.03, 0); break;
    case 'head': g = headGeo(); break;
    case 'eyes': g = eyesGeo(); break;
    case 'hair': g = hairGeo(hairStyle); break;
    case 'upperArmL': case 'upperArmR': g = limb(0.056, 0.045, 0.27); break;
    case 'forearmL': case 'forearmR': g = limb(0.044, 0.034, 0.24); break;
    case 'handL': case 'handR': g = handGeo(); break;
    case 'thighL': case 'thighR': g = limb(0.083, 0.058, 0.41); break;
    case 'shinL': case 'shinR': g = limb(0.056, 0.04, 0.4); break;
    case 'footL': case 'footR': g = footGeo(); break;
  }
  g.computeVertexNormals();
  geoCache.set(key, g);
  return g;
}

// ------------------------------------------------------------------ pose
export interface Pose {
  /** joint rotations (x pitch, y yaw, z roll), Euler order YXZ */
  rot: Record<JointName, THREE.Vector3>;
  bob: number;
}

export function newPose(): Pose {
  const rot = {} as Record<JointName, THREE.Vector3>;
  for (const j of JOINT_ORDER) rot[j] = new THREE.Vector3();
  return { rot, bob: 0 };
}

export interface PoseParams {
  phase: number;
  speed: number;
  aiming: boolean;
  aimPitch: number;
  time: number;
  panic?: boolean;
  /** rifle = two-handed long gun */
  rifle?: boolean;
  /** hip sway when walking (1 = default) */
  sway?: number;
}

/** Directed street poses for the box rig: hands up, sitting cross-legged or standing with a hand out. */
export function applyActPose(out: Pose, act: 'handsUp' | 'sit' | 'ask', t: number): void {
  const r = out.rot;
  const s = Math.sin(t * 2.2);
  if (act === 'handsUp') {
    r.shoulderL.x = r.shoulderR.x = -2.55 + Math.sin(t * 11) * 0.04; // shaking a little
    r.shoulderL.z = 0.35;
    r.shoulderR.z = -0.35;
    r.elbowL.x = r.elbowR.x = -0.75;
    r.neck.x = 0.12;
    return;
  }
  // one hand held out, palm up
  r.shoulderR.x = -0.95 + s * 0.05;
  r.elbowR.x = -0.55;
  r.neck.x = act === 'sit' ? -0.18 : 0.05;
  if (act === 'sit') {
    r.hipL.x = r.hipR.x = -1.5;
    r.hipL.z = 0.55;
    r.hipR.z = -0.55;
    r.kneeL.x = r.kneeR.x = 2.0;
    r.shoulderL.x = -0.5;
    r.elbowL.x = -0.6;
    r.spine.x = 0.12;
    out.bob = -0.72;
  }
}

/** Procedural dance (for the box-rig humans): bouncing knees, hip sway, arms pumping overhead. */
export function applyDancePose(out: Pose, t: number, style = 0): void {
  const r = out.rot;
  const beat = t * Math.PI * 4.2; // ~126 bpm
  const s = Math.sin(beat), c = Math.cos(beat * 0.5);
  r.kneeL.x = 0.25 + Math.max(0, s) * 0.35;
  r.kneeR.x = 0.25 + Math.max(0, -s) * 0.35;
  r.hipL.x = -0.15 - Math.max(0, s) * 0.2;
  r.hipR.x = -0.15 - Math.max(0, -s) * 0.2;
  r.ankleL.x = r.ankleR.x = 0.1;
  r.pelvis.y = c * 0.35;
  r.pelvis.z = s * 0.06;
  r.spine.y = -c * 0.25;
  r.spine.z = -s * 0.08;
  r.neck.x = Math.abs(s) * 0.15;
  if (style % 2 === 0) {
    // hands in the air
    r.shoulderL.x = -2.7 + s * 0.35;
    r.shoulderR.x = -2.7 - s * 0.35;
    r.shoulderL.z = 0.35;
    r.shoulderR.z = -0.35;
    r.elbowL.x = r.elbowR.x = -0.35 - Math.abs(c) * 0.3;
  } else {
    // elbows out, fists pumping
    r.shoulderL.x = -0.9 + s * 0.6;
    r.shoulderR.x = -0.9 - s * 0.6;
    r.shoulderL.z = 0.6;
    r.shoulderR.z = -0.6;
    r.elbowL.x = r.elbowR.x = -1.6;
  }
  out.bob = -Math.abs(s) * 0.06;
}

/**
 * Procedural locomotion. Positive X rotation swings a hanging limb backward.
 * Legs: hip swing, knee flexes during the swing phase, ankle keeps the foot flat.
 * Arms swing opposite the legs, elbows bend more when running.
 */
export function computePose(out: Pose, p: PoseParams): Pose {
  const r = out.rot;
  for (const j of JOINT_ORDER) r[j].set(0, 0, 0);
  const run = THREE.MathUtils.clamp((p.speed - 3) / 3.5, 0, 1);
  const amp = Math.min(1, p.speed / 2.2) * (0.42 + run * 0.38);
  const s = Math.sin(p.phase), c = Math.cos(p.phase);

  // sprint: a proper athletic stride (high knees, strong arm drive, chest forward)
  const sprint = THREE.MathUtils.clamp((p.speed - 6) / 2.2, 0, 1);
  // legs (the leg swinging forward lifts its knee; the stance leg pushes back)
  r.hipL.x = -s * amp - sprint * 0.38 * Math.max(0, s);
  r.hipR.x = s * amp - sprint * 0.38 * Math.max(0, -s);
  r.kneeL.x = amp * (0.15 + 1.25 * Math.max(0, c)) + run * 0.25 * Math.max(0, c) + sprint * 0.45 * Math.max(0, s);
  r.kneeR.x = amp * (0.15 + 1.25 * Math.max(0, -c)) + run * 0.25 * Math.max(0, -c) + sprint * 0.45 * Math.max(0, -s);
  // heel strike on the leading foot, toe-off on the trailing one
  r.ankleL.x = -(r.hipL.x + r.kneeL.x) * 0.55 + 0.05 - Math.max(0, s) * amp * 0.25 * (1 - run);
  r.ankleR.x = -(r.hipR.x + r.kneeR.x) * 0.55 + 0.05 - Math.max(0, -s) * amp * 0.25 * (1 - run);
  // pelvis: twist with the stride and a side-to-side hip drop; torso counter-twists
  const sway = p.sway ?? 1;
  r.pelvis.y = s * amp * 0.12;
  r.pelvis.z = c * amp * 0.07 * sway * (1 - run * 0.6);
  r.spine.y = -s * amp * (0.22 + sprint * 0.08);
  r.spine.z = -r.pelvis.z * 0.6;
  r.spine.x = 0.04 + run * 0.16 + sprint * 0.12;
  // eyes stay on the road: the head cancels most of the twist and the lean
  r.neck.x = -run * 0.12 - sprint * 0.1;
  r.neck.y = -(r.spine.y + r.pelvis.y) * 0.7;
  out.bob = -Math.abs(c) * amp * (0.045 + sprint * 0.02) + amp * 0.02;
  // arms: relaxed swing walking, bent and driving when running, pumping hard sprinting
  const armAmp = amp * (0.75 + run * 0.3 + sprint * 0.35);
  r.shoulderL.x = s * armAmp;
  r.shoulderR.x = -s * armAmp;
  r.shoulderL.z = 0.07;
  r.shoulderR.z = -0.07;
  r.shoulderL.y = -run * 0.15;
  r.shoulderR.y = run * 0.15;
  r.elbowL.x = -(0.18 + run * 1.15 + sprint * 0.2 + Math.max(0, -s) * amp * 0.4);
  r.elbowR.x = -(0.18 + run * 1.15 + sprint * 0.2 + Math.max(0, s) * amp * 0.4);

  // idle breathing
  if (p.speed < 0.2) {
    const b = Math.sin(p.time * 1.8);
    r.spine.x = 0.02 + b * 0.012;
    r.shoulderL.z = 0.09 + b * 0.01;
    r.shoulderR.z = -0.09 - b * 0.01;
    r.elbowL.x = r.elbowR.x = -0.12;
    // weight shifts from foot to foot, and a look around now and then
    const w = Math.sin(p.time * 0.45);
    r.pelvis.z = w * 0.035;
    r.spine.z = -w * 0.025;
    r.kneeL.x = Math.max(0, w) * 0.12;
    r.kneeR.x = Math.max(0, -w) * 0.12;
    r.ankleL.x = -r.kneeL.x * 0.5;
    r.ankleR.x = -r.kneeR.x * 0.5;
    const look = Math.sin(p.time * 0.23) * Math.sin(p.time * 0.61);
    r.head.y = look * 0.45;
  }

  if (p.panic && run > 0.3) {
    // hands up while fleeing
    r.shoulderL.x = -2.6 + s * 0.2;
    r.shoulderR.x = -2.6 - s * 0.2;
    r.elbowL.x = r.elbowR.x = -0.6;
  }

  if (p.aiming) {
    const pitch = THREE.MathUtils.clamp(p.aimPitch, -1.1, 1.1);
    // right arm straight at the target; left hand supports
    r.shoulderR.x = -Math.PI / 2 - pitch;
    r.shoulderR.y = p.rifle ? 0.05 : 0.12;
    r.shoulderR.z = 0;
    r.elbowR.x = p.rifle ? -0.25 : -0.02;
    r.shoulderL.x = -Math.PI / 2 - pitch + (p.rifle ? 0.25 : 0.12);
    r.shoulderL.y = p.rifle ? -0.75 : -0.55;
    r.shoulderL.z = 0;
    r.elbowL.x = p.rifle ? -0.55 : -0.45;
    r.spine.y = 0.15;
    r.neck.x = -pitch * 0.4;
    r.head.y = -0.12;
  }
  return out;
}

// ------------------------------------------------------------------ melee overlays
const smooth = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
function towards(v: THREE.Vector3, x: number, y: number, z: number, w: number): void {
  v.x += (x - v.x) * w;
  v.y += (y - v.y) * w;
  v.z += (z - v.z) * w;
}

/**
 * Melee overlay applied after `computePose`: fists/knife guard stance, the punch combo
 * (0 jab: left, 1 cross: right, 2 hook: left, big torso swing), knife slashes (0 forehand,
 * 1 backhand), and a block (forearms up). `t` = 0..1 through the move (-1 = just the guard),
 * `strikeAt` = where in `t` the blow lands. Legs keep walking when `moving`.
 */
export function applyMeleePose(out: Pose, kind: MeleeId, move: number, t: number, strikeAt: number, blocking: boolean, moving: boolean): Pose {
  const r = out.rot;
  // guard stance
  if (kind === 'fists') {
    r.shoulderL.set(-1.05, -0.35, 0.12);
    r.elbowL.set(-2.1, 0, 0);
    r.shoulderR.set(-0.95, 0.3, -0.12);
    r.elbowR.set(-2.15, 0, 0);
    r.spine.y = -0.12;
  } else {
    r.shoulderL.set(-0.85, -0.3, 0.1);
    r.elbowL.set(-1.75, 0, 0);
    r.shoulderR.set(-0.75, 0.15, -0.05);
    r.elbowR.set(-1.0, 0, 0);
    r.spine.y = -0.05;
  }
  r.spine.x = Math.max(r.spine.x, 0.1);
  if (!moving) {
    // fighting stance: left foot forward, knees soft
    r.hipL.x = -0.22; r.hipR.x = 0.2;
    r.kneeL.x = 0.22; r.kneeR.x = 0.32;
    r.ankleL.x = -(r.hipL.x + r.kneeL.x);
    r.ankleR.x = -(r.hipR.x + r.kneeR.x);
  }
  if (blocking && t < 0) {
    r.shoulderL.set(-1.4, -0.6, 0.05);
    r.elbowL.set(-2.35, 0, 0);
    r.shoulderR.set(-1.4, 0.6, -0.05);
    r.elbowR.set(-2.35, 0, 0);
    r.neck.x = 0.2;
    r.spine.y = 0;
    return out;
  }
  if (t < 0) return out;
  const s = Math.max(0.05, Math.min(0.95, strikeAt));
  // extension: out by the strike, back to the guard over the recovery
  const e = t < s ? smooth(t / s) : 1 - smooth((t - s) / (1 - s));
  if (kind === 'fists') {
    if (move === 0) {
      towards(r.shoulderL, -1.62, -0.12, 0.05, e);
      r.elbowL.x += (-0.08 - r.elbowL.x) * e;
      r.spine.y += (-0.42 - r.spine.y) * e;
    } else if (move === 1) {
      towards(r.shoulderR, -1.62, 0.18, -0.05, e);
      r.elbowR.x += (-0.06 - r.elbowR.x) * e;
      r.spine.y += (0.5 - r.spine.y) * e;
      r.pelvis.y += 0.2 * e;
      if (!moving) r.hipL.x -= 0.12 * e;
    } else {
      // hook: coil the torso back during the windup, then whip the bent left arm across
      const coil = t < s ? Math.sin((t / s) * Math.PI) * 0.45 : 0;
      towards(r.shoulderL, -1.5, -0.45, 1.0, e);
      r.elbowL.x += (-1.6 - r.elbowL.x) * e;
      r.spine.y += coil - 0.6 * e;
      r.pelvis.y -= 0.25 * e;
      if (!moving) {
        r.hipL.x -= 0.15 * e;
        r.kneeR.x += 0.15 * e;
      }
    }
  } else {
    // slash: the arm sweeps across in front of the chest, landing mid-sweep
    const sw = smooth((t - s * 0.2) / (s * 1.6));
    const back = t > s ? smooth((t - s) / (1 - s)) : 0;
    const w = smooth(t / (s * 0.5)) * (1 - back);
    const from = move === 0 ? -0.8 : 0.95, to = move === 0 ? 0.95 : -0.8;
    const yaw = from + (to - from) * sw;
    towards(r.shoulderR, -1.45 - 0.25 * Math.sin(sw * Math.PI), yaw, -0.05, w);
    r.elbowR.x += (-0.3 - r.elbowR.x) * w;
    r.spine.y += (yaw * 0.4 - r.spine.y) * w;
    if (!moving) r.hipL.x -= 0.1 * w;
  }
  return out;
}

/** Hit reaction: head snaps back, torso leans away; `a` = 1 at the moment of the hit, fading to 0. */
export function applyFlinch(out: Pose, a: number): Pose {
  if (a <= 0) return out;
  const r = out.rot;
  const k = Math.sin(Math.min(1, a) * Math.PI * 0.5);
  r.spine.x -= 0.35 * k;
  r.neck.x -= 0.45 * k;
  r.head.y += 0.25 * k;
  r.shoulderL.x += 0.25 * k;
  r.shoulderR.x += 0.25 * k;
  r.shoulderL.z += 0.3 * k;
  r.shoulderR.z -= 0.3 * k;
  return out;
}

// ------------------------------------------------------------------ evaluation
const _e = new THREE.Euler(0, 0, 0, 'YXZ');
const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3();
const _lm = new THREE.Matrix4();
const ONE = new THREE.Vector3(1, 1, 1);

export class RigEvaluator {
  readonly joints = {} as Record<JointName, THREE.Matrix4>;
  constructor() {
    for (const j of JOINT_ORDER) this.joints[j] = new THREE.Matrix4();
  }

  /** Computes world matrices for every body part into `out`. */
  evaluate(base: THREE.Matrix4, pose: Pose, app: Pick<Appearance, 'height' | 'width'>, out: Record<PartName, THREE.Matrix4>): void {
    // global build scale applied at the root
    _s.set(app.width, app.height, (app.width + 1) / 2);
    for (const j of JOINT_ORDER) {
      const d = J[j];
      const rot = pose.rot[j];
      _e.set(rot.x, rot.y, rot.z, 'YXZ');
      _q.setFromEuler(_e);
      if (j === 'pelvis') _v.set(d.offset[0], (d.offset[1] + pose.bob) * app.height, d.offset[2]);
      else _v.set(d.offset[0], d.offset[1], d.offset[2]);
      if (d.parent === null) {
        _lm.compose(_v, _q, _s);
        this.joints[j].multiplyMatrices(base, _lm);
      } else {
        _lm.compose(_v, _q, ONE);
        this.joints[j].multiplyMatrices(this.joints[d.parent], _lm);
      }
    }
    for (const p of PARTS) out[p].copy(this.joints[PART_JOINT[p]]);
  }
}

export function newPartMatrices(): Record<PartName, THREE.Matrix4> {
  const r = {} as Record<PartName, THREE.Matrix4>;
  for (const p of PARTS) r[p] = new THREE.Matrix4();
  return r;
}

/** Base transform for a character at (x,y,z) facing yaw; lying = 0..1 rotates onto the back. */
export function baseMatrix(out: THREE.Matrix4, x: number, y: number, z: number, yaw: number, lying = 0, tumble = 0, roll = 0): THREE.Matrix4 {
  _e.set(-lying * Math.PI / 2 - tumble, yaw, roll, 'YXZ');
  _q.setFromEuler(_e);
  _v.set(x, y + lying * 0.12, z);
  return out.compose(_v, _q, ONE);
}

/** Common interface for the player's visual (procedural rig or skinned glTF model). */
/** full-body actions a skinned model can play over the movement clips */
export type CharPose = 'none' | 'swim' | 'dance' | 'talk' | 'sit' | 'punch' | 'handsUp';

export interface CharacterVisual {
  readonly root: THREE.Object3D;
  /** optional: an action clip (dance, swim, talk, ...); procedural humans ignore it */
  setPose?(pose: CharPose): void;
  gunVisible: boolean;
  setWeapon(kind: WeaponId): void;
  /** optional: melee weapon + animation state (kind null = guns). The gun is hidden while melee is out. */
  setMelee?(anim: MeleeAnim | null): void;
  /** optional: recolour a clothing/skin slot (shop outfits). Skinned .glb models may ignore it. */
  recolor?(slot: ColorSlot, color: number): void;
  /** optional whole-body lean (rad): forward pitch / roll, from gaitLogic */
  leanX?: number;
  bankZ?: number;
  /** optional: movement direction relative to facing (rad), for strafing while aiming */
  moveRel?: number;
  /** optional: put on the creator's hat / sunglasses (skinned models) */
  setAccessories?(look: Look): void;
  /** optional: reload progress 0..1 (-1 = not reloading), for the support hand's mag change */
  reload?: number;
  /** `tumble` (rad): head-over-heels rotation while flying through the air (thrown off a bike) */
  update(x: number, y: number, z: number, yaw: number, phase: number, speed: number, aiming: boolean, aimPitch: number, lying: number, dt: number, tumble?: number): void;
  muzzle(out: THREE.Vector3): THREE.Vector3;
  dispose(): void;
}

/** Gun meshes shared by visuals. */
export function makeGun(kind: WeaponId, mat: THREE.Material): THREE.Mesh {
  const parts: THREE.BufferGeometry[] = [];
  if (kind === 'pistol') {
    parts.push(new THREE.BoxGeometry(0.035, 0.05, 0.19).translate(0, 0.02, 0.06));
    parts.push(new THREE.BoxGeometry(0.03, 0.1, 0.045).rotateX(0.25).translate(0, -0.03, 0));
  } else if (kind === 'sniper') {
    parts.push(new THREE.BoxGeometry(0.045, 0.07, 0.5).translate(0, 0.02, 0.1)); // stock + receiver
    parts.push(new THREE.CylinderGeometry(0.012, 0.014, 0.6, 8).rotateX(Math.PI / 2).translate(0, 0.04, 0.62)); // long barrel
    parts.push(new THREE.CylinderGeometry(0.022, 0.022, 0.26, 10).rotateX(Math.PI / 2).translate(0, 0.1, 0.16)); // scope
    parts.push(new THREE.BoxGeometry(0.035, 0.11, 0.05).rotateX(0.3).translate(0, -0.05, 0.02));
    parts.push(new THREE.BoxGeometry(0.05, 0.09, 0.22).translate(0, 0.0, -0.22)); // butt
  } else if (kind === 'rpg') {
    parts.push(new THREE.CylinderGeometry(0.055, 0.055, 1.05, 12).rotateX(Math.PI / 2).translate(0, 0.07, 0.2)); // launch tube
    parts.push(new THREE.CylinderGeometry(0.075, 0.055, 0.14, 12).rotateX(Math.PI / 2).translate(0, 0.07, 0.75)); // flared muzzle
    parts.push(new THREE.BoxGeometry(0.03, 0.12, 0.05).rotateX(0.25).translate(0, -0.04, 0.0)); // grip
    parts.push(new THREE.BoxGeometry(0.03, 0.1, 0.04).translate(0, -0.03, 0.3)); // fore grip
    parts.push(new THREE.BoxGeometry(0.04, 0.06, 0.08).translate(-0.07, 0.11, 0.12)); // sight
  } else if (kind === 'smg') {
    parts.push(new THREE.BoxGeometry(0.04, 0.065, 0.3).translate(0, 0.02, 0.1)); // receiver
    parts.push(new THREE.CylinderGeometry(0.012, 0.012, 0.1, 8).rotateX(Math.PI / 2).translate(0, 0.03, 0.29)); // barrel
    parts.push(new THREE.BoxGeometry(0.03, 0.11, 0.045).rotateX(0.25).translate(0, -0.05, 0.0)); // grip
    parts.push(new THREE.BoxGeometry(0.026, 0.16, 0.035).translate(0, -0.07, 0.12)); // long magazine
    parts.push(new THREE.BoxGeometry(0.03, 0.03, 0.14).translate(0, 0.0, -0.1)); // folded stock
  } else if (kind === 'shotgun') {
    parts.push(new THREE.CylinderGeometry(0.018, 0.018, 0.62, 8).rotateX(Math.PI / 2).translate(0, 0.035, 0.28)); // barrel
    parts.push(new THREE.CylinderGeometry(0.016, 0.016, 0.5, 8).rotateX(Math.PI / 2).translate(0, 0.0, 0.22)); // tube magazine
    parts.push(new THREE.BoxGeometry(0.05, 0.06, 0.16).translate(0, 0.0, 0.3)); // pump
    parts.push(new THREE.BoxGeometry(0.05, 0.07, 0.16).translate(0, 0.02, 0.02)); // receiver
    parts.push(new THREE.BoxGeometry(0.035, 0.11, 0.05).rotateX(0.3).translate(0, -0.05, 0.0));
    parts.push(new THREE.BoxGeometry(0.045, 0.08, 0.26).rotateX(-0.12).translate(0, -0.01, -0.2)); // stock
  } else {
    parts.push(new THREE.BoxGeometry(0.045, 0.07, 0.62).translate(0, 0.02, 0.2));
    parts.push(new THREE.BoxGeometry(0.035, 0.12, 0.05).rotateX(0.3).translate(0, -0.05, 0.02));
    parts.push(new THREE.BoxGeometry(0.03, 0.12, 0.04).translate(0, -0.05, 0.18)); // magazine
    parts.push(new THREE.BoxGeometry(0.04, 0.07, 0.2).translate(0, 0.0, -0.18)); // stock
  }
  const g = mergeGeometries(parts.map((x) => x.toNonIndexed()))!;
  const m = new THREE.Mesh(g, mat);
  m.castShadow = true;
  return m;
}

/** A small fixed-blade knife (blade along +Z from the grip): steel + dark handle material groups. */
export function makeKnife(steel: THREE.Material, handle: THREE.Material): THREE.Mesh {
  const blade = mergeGeometries([
    new THREE.BoxGeometry(0.006, 0.026, 0.16).translate(0, 0.004, 0.13),
    new THREE.ConeGeometry(0.013, 0.04, 4).rotateX(Math.PI / 2).scale(0.45, 1, 1).translate(0, 0.004, 0.23),
  ].map((x) => x.toNonIndexed()))!;
  const grip = mergeGeometries([
    new THREE.BoxGeometry(0.022, 0.03, 0.1),
    new THREE.BoxGeometry(0.03, 0.045, 0.012).translate(0, 0.004, 0.05), // guard
  ].map((x) => x.toNonIndexed()))!;
  const g = mergeGeometries([blade, grip], true)!;
  const m = new THREE.Mesh(g, [steel, handle]);
  m.castShadow = true;
  return m;
}

const _gm = new THREE.Matrix4();
const _gq = new THREE.Quaternion();
const _gp = new THREE.Vector3();
const _leanM = new THREE.Matrix4();
const _le = new THREE.Euler();
const GUN_ROT = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0));

/** The procedural player model (non-instanced). */
export class CharacterModel implements CharacterVisual {
  readonly root = new THREE.Group();
  readonly parts = {} as Record<PartName, THREE.Mesh>;
  private guns: Record<WeaponId, THREE.Mesh>;
  private gunKind: WeaponId = 'pistol';
  private knife: THREE.Mesh;
  private melee: MeleeAnim | null = null;
  gunVisible = true;
  private mats = newPartMatrices();
  private base = new THREE.Matrix4();
  private pose = newPose();
  private rig = new RigEvaluator();
  private materials: THREE.Material[] = [];
  private time = 0;
  private charPose: CharPose = 'none';
  /** whole-body lean (gaitLogic): forward pitch and bank roll, rad */
  leanX = 0;
  bankZ = 0;

  setPose(pose: CharPose): void {
    this.charPose = pose;
  }

  private matFor = new Map<number, THREE.MeshStandardMaterial>();
  private matOf(color: number, slot: ColorSlot): THREE.MeshStandardMaterial {
    const key = color * 10 + (slot === 'skin' ? 1 : slot === 'eyes' ? 2 : 0);
    let m = this.matFor.get(key);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color, roughness: slot === 'skin' ? 0.6 : slot === 'hair' ? 0.9 : 0.85, metalness: 0 });
      this.matFor.set(key, m);
      this.materials.push(m);
    }
    return m;
  }

  recolor(slot: ColorSlot, color: number): void {
    const m = this.matOf(color, slot);
    for (const p of PARTS) if (PART_COLOR[p] === slot) this.parts[p].material = m;
  }

  constructor(private app: Appearance = PLAYER_APPEARANCE) {
    for (const p of PARTS) {
      const slot = PART_COLOR[p];
      const mesh = new THREE.Mesh(partGeometry(p, app.hairStyle), this.matOf(app[slot], slot));
      mesh.castShadow = true;
      mesh.matrixAutoUpdate = false;
      this.parts[p] = mesh;
      this.root.add(mesh);
    }
    const gunMat = new THREE.MeshStandardMaterial({ color: 0x1c1c1e, metalness: 0.75, roughness: 0.35 });
    this.materials.push(gunMat);
    this.guns = Object.fromEntries(WEAPON_ORDER.map((w) => [w, makeGun(w, gunMat)])) as Record<WeaponId, THREE.Mesh>;
    for (const g of Object.values(this.guns)) {
      g.matrixAutoUpdate = false;
      this.root.add(g);
    }
    const steel = new THREE.MeshStandardMaterial({ color: 0xc8ccd2, metalness: 0.9, roughness: 0.25 });
    const grip = new THREE.MeshStandardMaterial({ color: 0x15110e, roughness: 0.7 });
    this.materials.push(steel, grip);
    this.knife = makeKnife(steel, grip);
    this.knife.matrixAutoUpdate = false;
    this.root.add(this.knife);
    this.root.matrixAutoUpdate = false;
  }

  setWeapon(kind: WeaponId): void {
    this.gunKind = kind;
  }

  setMelee(anim: MeleeAnim | null): void {
    this.melee = anim;
  }

  update(x: number, y: number, z: number, yaw: number, phase: number, speed: number, aiming: boolean, aimPitch: number, lying: number, dt: number, tumble = 0): void {
    this.time += dt;
    baseMatrix(this.base, x, y, z, yaw, lying, tumble);
    if (lying === 0 && tumble === 0 && (this.leanX !== 0 || this.bankZ !== 0)) this.base.multiply(_leanM.makeRotationFromEuler(_le.set(this.leanX, 0, this.bankZ)));
    const mk = this.melee?.kind ?? null;
    computePose(this.pose, { phase, speed: lying > 0 ? 0 : speed, aiming: aiming && lying === 0 && !mk, aimPitch, time: this.time, rifle: WEAPONS[this.gunKind].longGun });
    // melee: guard / punches / slashes while fighting (attacking or blocking)
    const m = this.melee;
    if (m && mk && lying === 0 && tumble === 0 && (aiming || m.t >= 0)) applyMeleePose(this.pose, mk, m.move, m.t, m.strikeAt, m.blocking, speed > 0.2);
    else if (this.charPose === 'dance' && lying === 0 && speed < 0.5) applyDancePose(this.pose, this.time, 0);
    this.rig.evaluate(this.base, this.pose, this.app, this.mats);
    for (const p of PARTS) this.parts[p].matrix.copy(this.mats[p]);
    // Gun (or knife) in the right hand, pointing along the hand
    _gp.set(0, -0.085, 0.02);
    _gm.compose(_gp, _gq.copy(GUN_ROT), ONE);
    for (const k of WEAPON_ORDER) {
      const g = this.guns[k];
      g.visible = this.gunVisible && !mk && k === this.gunKind;
      if (!g.visible) continue;
      g.matrix.multiplyMatrices(this.mats.handR, _gm);
    }
    this.knife.visible = this.gunVisible && mk === 'knife';
    if (this.knife.visible) this.knife.matrix.multiplyMatrices(this.mats.handR, _gm);
    this.root.matrixWorldNeedsUpdate = true;
    this.root.updateMatrixWorld(true);
  }

  muzzle(out: THREE.Vector3): THREE.Vector3 {
    const g = this.guns[this.gunKind];
    return out.set(0, 0.02, WEAPONS[this.gunKind].muzzleZ).applyMatrix4(g.matrix);
  }

  dispose(): void {
    for (const m of this.materials) m.dispose();
    for (const g of Object.values(this.guns)) g.geometry.dispose();
    this.knife.geometry.dispose();
  }
}
