import * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { makeGun, type Appearance, type CharacterVisual, type CharPose } from './CharacterRig';
import { WEAPONS, WEAPON_ORDER, type WeaponId } from '../combat/weapons/configs';
import { strafeHips } from './locomotionLogic';
import { GUN_HOLD, elbowPosition } from './armIkLogic';
import { makeHeadwear, makeShades } from './accessories';
import { Tailor, tidyClothes, releaseOutfit } from './tailor';
import { dressPlan, isWoman, type DressPlan } from './tailorLogic';
import type { MeleeAnim } from '../combat/meleeLogic';
import type { Look } from '../progress/lookLogic';

/**
 * Optional realistic character: drop a rigged, animated glTF binary at
 * `public/models/character.glb` and it replaces the procedural humans.
 *
 * Animation clips are matched by name (case-insensitive):
 *   idle  -> /idle|stand|breath/
 *   walk  -> /walk/
 *   run   -> /run|jog|sprint/
 *   aim   -> /aim|pistol|rifle|shoot|gun/
 *   death -> /death|dying|die|dead/
 * Any missing clip falls back to the closest one (aim -> idle, run -> walk, ...).
 * Mixamo exports work as-is once converted to .glb (see README).
 */
export const CHARACTER_URL = 'models/character.glb';
const TARGET_HEIGHT = 1.78;

let SkeletonClone: ((o: THREE.Object3D) => THREE.Object3D) | null = null;

interface Template {
  gltf: GLTF;
  scale: number;
  yOffset: number;
  /** long-haired / female body (picked for NPCs with long hair) */
  female: boolean;
  /** cuts clothes for this body (null = a model it can't read) */
  tailor: Tailor | null;
}
/** every NPC outfit: one shared material, a colour per garment */
let clothMat: THREE.MeshStandardMaterial | null = null;
const templates: Template[] = [];
/** animation clips shared by every model on the same skeleton (taken from the first file that has any) */
let sharedClips: THREE.AnimationClip[] = [];

/**
 * Loads the character models listed in `models/manifest.json`:
 * `{ "characters": ["models/characters/man.glb", ...] }` (or the single legacy
 * `"character": true` + `models/character.glb`). Resolves to true when at least one loaded.
 * `enabled = false` (low quality) keeps the cheap instanced humans.
 */
let npcSkinned = true;

/**
 * `npcs = false` (medium quality): only the player uses the skinned model; the crowds stay
 * cheap instanced humans.
 */
export async function preloadCharacterModel(enabled = true, npcs = true): Promise<boolean> {
  npcSkinned = npcs;
  if (templates.length) return true;
  if (!enabled) return false;
  let urls: string[] = [];
  try {
    const man = await fetch('models/manifest.json', { cache: 'no-cache' });
    const list = man.ok ? ((await man.json()) as { character?: boolean; characters?: string[] }) : {};
    if (Array.isArray(list.characters)) urls = list.characters.filter((u) => typeof u === 'string');
    else if (list.character) urls = [CHARACTER_URL];
  } catch {
    return false;
  }
  if (!urls.length) return false;
  try {
    const [{ GLTFLoader }, SkeletonUtils] = await Promise.all([
      import('three/examples/jsm/loaders/GLTFLoader.js'),
      import('three/examples/jsm/utils/SkeletonUtils.js'),
    ]);
    SkeletonClone = SkeletonUtils.clone;
    const loader = new GLTFLoader();
    const loaded = await Promise.all(urls.map((u) => loader.loadAsync(u).catch(() => null)));
    loaded.forEach((gltf, i) => {
      if (!gltf) return;
      gltf.scene.updateMatrixWorld(true);
      tidyClothes(gltf.scene);
      const box = new THREE.Box3().setFromObject(gltf.scene);
      const h = Math.max(0.01, box.max.y - box.min.y);
      const scale = TARGET_HEIGHT / h;
      const tailor = Tailor.measure(gltf.scene);
      tailor?.prepare();
      templates.push({ gltf, scale, yOffset: -box.min.y * scale, female: /woman|female/i.test(urls[i]), tailor });
      if (!sharedClips.length && gltf.animations.length) sharedClips = gltf.animations;
    });
    if (templates.length) console.info(`[character] ${templates.length} model(s), ${sharedClips.length} clips (${sharedClips.map((c) => c.name).join(', ')})`);
    return templates.length > 0;
  } catch (err) {
    console.warn('[character] failed to load models, using procedural humans', err);
    return false;
  }
}

/** skinned pedestrians (high quality) */
export function hasCharacterModel(): boolean {
  return templates.length > 0 && npcSkinned;
}

/** the player's skinned model, dressed per the character creator's look */
export function createPlayerVisual(look?: Look): CharacterVisual | null {
  return templates.length ? new SkinnedCharacter(null, look) : null;
}

export function createNpcVisual(app: Appearance): SkinnedCharacter | null {
  return templates.length ? new SkinnedCharacter(app) : null;
}

/** A pooled NPC visual (near-camera skinned people on Low / Medium): re-dress with `retint`. */
export function createPooledNpcVisual(app: Appearance): SkinnedCharacter | null {
  return templates.length ? new SkinnedCharacter(app) : null;
}

/** is there a model with this body? */
export const hasBody = (female: boolean): boolean => templates.some((t) => t.female === female);

/** are the skinned character models loaded at all (any quality)? */
export function characterModelsLoaded(): boolean {
  return templates.length > 0;
}

type ClipKey = 'idle' | 'walk' | 'run' | 'sprint' | 'aim' | 'death' | 'punch' | 'swim' | 'dance' | 'talk' | 'sit';
// order matters: 'sprint' is matched before 'run' grabs it
const PATTERNS: Record<ClipKey, RegExp> = {
  idle: /idle|stand|breath/i,
  walk: /walk/i,
  sprint: /sprint/i,
  run: /^(?!.*sprint).*(run|jog)/i,
  aim: /aim|pistol|rifle|shoot|gun/i,
  death: /death|dying|die|dead/i,
  punch: /punch|attack|melee|hit/i,
  swim: /swim/i,
  dance: /dance/i,
  talk: /talk|chat|wave/i,
  sit: /sit|drive/i,
};
const FALLBACK: Record<ClipKey, ClipKey[]> = {
  idle: ['walk'],
  walk: ['run', 'idle'],
  run: ['walk', 'idle'],
  sprint: ['run', 'walk'],
  aim: ['idle'],
  death: ['idle'],
  punch: ['aim', 'idle'],
  swim: ['walk', 'idle'],
  dance: ['idle'],
  talk: ['idle'],
  sit: ['idle'],
};
/** one-shot clips (play once and hold / return) */
const ONCE: ReadonlySet<ClipKey> = new Set<ClipKey>(['death']);

const _v = new THREE.Vector3();
const _white = new THREE.Color(0xffffff);
const _tc = new THREE.Color();
const _qa = new THREE.Quaternion();
const _qp = new THREE.Quaternion();
const _qpi = new THREE.Quaternion();
const _qt = new THREE.Quaternion();
const _axis = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const ORIGIN = new THREE.Vector3();
const _f = new THREE.Vector3();
const _r = new THREE.Vector3();
const _g = new THREE.Vector3();
const _t = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _e = new THREE.Vector3();
const _d1 = new THREE.Vector3();
const _d2 = new THREE.Vector3();
const _pole = new THREE.Vector3();
const _ws = new THREE.Vector3();
const _m4 = new THREE.Matrix4();
const _qg = new THREE.Quaternion();
const _qh = new THREE.Quaternion();
const _qw = new THREE.Quaternion();

/** Turn a bone by a world-space rotation about its own origin. */
function rotateBoneWorld(b: THREE.Object3D, rot: THREE.Quaternion): void {
  if (!b.parent) return;
  b.parent.getWorldQuaternion(_qp);
  _qa.copy(rot).premultiply(_qpi.copy(_qp).invert()).multiply(_qp);
  b.quaternion.premultiply(_qa);
  b.updateMatrixWorld(true);
}

interface Arm {
  up: THREE.Object3D;
  low: THREE.Object3D;
  hand: THREE.Object3D;
}
/** lower-body bones: left to the walk / run clip when the upper body aims */
const LOWER_BODY = /pelvis|thigh|calf|foot|ball|root|ik_/i;

export class SkinnedCharacter implements CharacterVisual {
  readonly root = new THREE.Group();
  private model: THREE.Object3D;
  private mixer: THREE.AnimationMixer;
  private actions: Partial<Record<ClipKey, THREE.AnimationAction>> = {};
  private current: ClipKey | null = null;
  private guns: Record<WeaponId, THREE.Mesh>;
  private gunKind: WeaponId = 'pistol';
  private hand: THREE.Object3D | null = null;
  /** [right, left] arm chains for holding long guns (two-bone IK) */
  private arms: Arm[] = [];
  private armSave = Array.from({ length: 6 }, () => new THREE.Quaternion());
  private headAnchor: THREE.Object3D | null = null;
  private accMats: THREE.Material[] = [];
  private ikW = 0;
  /** 0 = low ready (carried), 1 = shouldered and aimed */
  private aimMix = 0;
  private ikOn = false;
  private materials: THREE.Material[] = [];
  private pose: CharPose = 'none';
  private lastSwing = -1;
  gunVisible = true;

  setPose(pose: CharPose): void {
    this.pose = pose;
  }

  recolor(slot: 'skin' | 'shirt' | 'sleeve' | 'pants' | 'shoes' | 'hair' | 'eyes', color: number): void {
    for (const m of this.slots.get(slot) ?? []) {
      m.color.set(color);
      if (slot === 'skin') m.color.lerp(_white, 0.35);
    }
  }

  /** NPC clothing materials and their untinted colours (so a pooled visual can be re-dressed) */
  private tints: { mat: THREE.MeshStandardMaterial; exact: string; name: string; base: THREE.Color }[] = [];
  private baseScale = 1;
  /** which body this visual uses (pools match it to the ped) */
  get female(): boolean {
    return this.isFemale;
  }
  private isFemale = false;

  /** Re-dress this NPC visual for another person (pooled near-camera visuals). */
  retint(app: Appearance): void {
    const plan = dressPlan(app);
    for (const t of this.tints) {
      const c = t.mat.color.copy(t.base);
      if (t.exact === 'shirt') c.setHex(plan.shirt);
      else if (t.exact === 'pants') c.setHex(app.pants);
      else if (t.exact === 'shoes') c.setHex(app.shoes);
      else if (t.exact === 'hair') c.setHex(app.hair);
      else if (t.exact === 'skin') c.setHex(app.skin).lerp(_white, 0.35);
      else if (/shirt|top|jacket|torso|body|cloth|hoodie/.test(t.name)) c.lerp(_tc.setHex(plan.shirt), 0.55);
      else if (/pant|trouser|jean|leg|bottom/.test(t.name)) c.lerp(_tc.setHex(app.pants), 0.55);
      else if (/hair/.test(t.name)) c.lerp(_tc.setHex(app.hair), 0.6);
    }
    this.model.scale.setScalar(this.baseScale * app.height);
    this.wear(plan);
    // masks and bandanas (street crooks); the next person in this body gets a bare head again
    if (app.hat || this.hatOn) this.setAccessories({ hat: app.hat ?? 0, hatColor: app.hatColor ?? 0x111111, shades: false });
    this.hatOn = !!app.hat;
  }
  private hatOn = false;

  /** saree, kurta, lungi, turban, sleeves...: one extra mesh on the same bones */
  private cloth: THREE.SkinnedMesh | null = null;
  private body: THREE.SkinnedMesh | null = null;
  private legMeshes: THREE.Object3D[] = [];
  private hairMeshes: THREE.Object3D[] = [];
  private tailor: Tailor | null = null;
  private wear(plan: DressPlan): void {
    const geo = this.tailor?.dress(plan) ?? null;
    const old = this.cloth?.geometry;
    if (geo && !this.cloth) {
      clothMat ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide });
      this.cloth = new THREE.SkinnedMesh(geo, clothMat);
      this.cloth.castShadow = true;
      this.cloth.frustumCulled = false;
      this.body!.parent!.add(this.cloth);
      this.cloth.bind(this.body!.skeleton, this.body!.bindMatrix);
    } else if (this.cloth && geo) this.cloth.geometry = geo;
    if (this.cloth) this.cloth.visible = !!geo;
    if (old && geo) releaseOutfit(old);
    for (const m of this.legMeshes) m.visible = !(geo && plan.hideLegs);
    for (const m of this.hairMeshes) m.visible = !plan.hideHair;
  }

  /** the player's own material copies, by slot name (character creator / shop outfits) */
  private slots = new Map<string, THREE.MeshStandardMaterial[]>();

  constructor(app: Appearance | null, look?: Look) {
    // the player picks a body in the character creator; women get a female body when there is one
    const wantFemale = app ? isWoman(app) : look?.body === 'woman';
    const pool = templates.filter((x) => x.female === wantFemale);
    const t = !app ? (pool[0] ?? templates[0]) : pool.length ? pool[(app.shirt + app.pants) % pool.length] : templates[(app.shirt + app.pants) % templates.length];
    this.isFemale = t.female;
    this.model = SkeletonClone!(t.gltf.scene);
    this.model.scale.setScalar(t.scale * (app ? app.height : 1));
    this.model.position.y = t.yOffset;
    this.root.add(this.model);
    this.model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.castShadow = true;
        m.frustumCulled = false; // skinned bounds are unreliable once animated
        if (app && (m as THREE.SkinnedMesh).isSkinnedMesh) this.body ??= m as THREE.SkinnedMesh;
        if (app) {
          // NPC variety: clone materials and tint clothing-like materials
          const tint = (mat: THREE.Material) => {
            const c = mat.clone() as THREE.MeshStandardMaterial;
            const name = `${mat.name} ${m.name}`.toLowerCase();
            const exact = mat.name.toLowerCase().replace(/\.?\d+$/, ''); // "skin.001" is skin too
            if (exact === 'pants') this.legMeshes.push(m);
            else if (exact === 'hair' && !/brow/i.test(m.name)) this.hairMeshes.push(m);
            if (c.color) this.tints.push({ mat: c, exact, name, base: c.color.clone() });
            this.materials.push(c);
            return c;
          };
          m.material = Array.isArray(m.material) ? m.material.map(tint) : tint(m.material);
        } else {
          // the player: own material copies per slot, coloured from the character creator
          const dress = (mat: THREE.Material) => {
            const slot = mat.name.toLowerCase().replace(/\.\d+$/, '');
            if (!['shirt', 'pants', 'shoes', 'skin', 'hair'].includes(slot)) return mat;
            const c = mat.clone() as THREE.MeshStandardMaterial;
            const col = look ? { shirt: look.shirt, pants: look.pants, shoes: look.shoes, skin: look.skin, hair: look.hair }[slot]! : slot === 'shirt' ? 0x1d2026 : slot === 'pants' ? 0x26406a : -1;
            if (col >= 0) {
              c.color.set(col);
              if (slot === 'skin') c.color.lerp(_white, 0.35); // the skin texture is already toned
            }
            this.materials.push(c);
            const l = this.slots.get(slot) ?? [];
            l.push(c);
            this.slots.set(slot, l);
            return c;
          };
          m.material = Array.isArray(m.material) ? m.material.map(dress) : dress(m.material);
        }
      }
      if (!this.hand && /right.?hand$|hand.?r$|hand_r$|righthand/i.test(o.name)) this.hand = o;
      if (/^spine_0[1-3]$|^spine\d?$/i.test(o.name)) this.spines.push(o);
    });
    this.spines.sort((a, b) => a.name.localeCompare(b.name));
    const bone = (re: RegExp) => {
      let f: THREE.Object3D | null = null;
      this.model.traverse((o) => {
        if (!f && re.test(o.name)) f = o;
      });
      return f as THREE.Object3D | null;
    };
    for (const side of ['r', 'l'] as const) {
      const full = side === 'r' ? 'Right' : 'Left';
      const up = bone(new RegExp(`^upperarm_${side}$|${full}Arm$`));
      const low = bone(new RegExp(`^lowerarm_${side}$|${full}ForeArm$`));
      const hand = bone(new RegExp(`^hand_${side}$|${full}Hand$`));
      if (up && low && hand) this.arms.push({ up, low, hand });
    }
    if (this.arms.length < 2) this.arms = [];
    // head anchor for hats / shades: made in the rest pose, upright and facing +z, at the top of the head
    const head = bone(/^head$|Head$/i);
    if (head) {
      this.model.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(this.model);
      head.getWorldPosition(_v);
      const anchor = new THREE.Object3D();
      anchor.position.set(_v.x, box.max.y - 0.015, _v.z + 0.01);
      this.root.add(anchor);
      anchor.updateMatrixWorld(true);
      head.attach(anchor);
      this.headAnchor = anchor;
    }
    if (look) this.setAccessories(look);
    this.spineOff = this.spines.map(() => new THREE.Quaternion());
    this.baseScale = t.scale;
    if (app) {
      this.tailor = this.body ? t.tailor : null;
      this.retint(app);
    }

    this.mixer = new THREE.AnimationMixer(this.model);
    const clips = t.gltf.animations.length ? t.gltf.animations : sharedClips;
    for (const key of Object.keys(PATTERNS) as ClipKey[]) {
      const clip = clips.find((c) => PATTERNS[key].test(c.name));
      if (clip) this.actions[key] = this.mixer.clipAction(clip);
    }
    if (!Object.keys(this.actions).length && clips[0]) this.actions.idle = this.mixer.clipAction(clips[0]);
    // aiming on the move: the Aim clip's upper body layered over the walk / run (legs keep walking)
    const aimClip = this.actions.aim?.getClip();
    if (aimClip) {
      const upper = aimClip.clone();
      upper.name = 'aimUpper';
      upper.tracks = upper.tracks.filter((t) => !LOWER_BODY.test(t.name));
      this.aimUpper = this.mixer.clipAction(upper);
      this.aimUpper.play();
      this.aimUpper.setEffectiveWeight(0);
    }
    for (const k of ONCE) {
      const a = this.actions[k];
      if (!a) continue;
      a.setLoop(THREE.LoopOnce, 1);
      a.clampWhenFinished = true;
    }
    // all characters don't dance in lock-step
    if (app) for (const a of Object.values(this.actions)) a!.time = ((app.shirt * 7 + app.pants) % 997) / 997 * a!.getClip().duration;

    const gunMat = new THREE.MeshStandardMaterial({ color: 0x1c1c1e, metalness: 0.75, roughness: 0.35 });
    this.materials.push(gunMat);
    this.guns = Object.fromEntries(WEAPON_ORDER.map((w) => [w, makeGun(w, gunMat)])) as Record<WeaponId, THREE.Mesh>;
    for (const g of Object.values(this.guns)) {
      if (this.hand) {
        // compensate the model scale so the gun keeps its real size
        g.scale.setScalar(1 / t.scale);
        g.rotation.set(-Math.PI / 2, 0, 0);
        g.position.set(0, 0.08 / t.scale, 0.02 / t.scale);
        this.hand.add(g);
      } else this.root.add(g);
    }
  }

  private resolve(key: ClipKey): ClipKey | null {
    if (this.actions[key]) return key;
    for (const f of FALLBACK[key]) if (this.actions[f]) return f;
    return (Object.keys(this.actions)[0] as ClipKey) ?? null;
  }

  private play(key: ClipKey): void {
    const k = this.resolve(key);
    if (!k || k === this.current) return;
    const next = this.actions[k]!;
    const prev = this.current ? this.actions[this.current] : null;
    next.reset().setEffectiveWeight(1).play();
    if (prev) prev.crossFadeTo(next, k === 'death' ? 0.15 : 0.25, false);
    this.current = k;
  }

  /** whole-body lean (gaitLogic) */
  leanX = 0;
  bankZ = 0;
  /** movement direction relative to facing (rad): strafing / backpedalling while aiming */
  moveRel = 0;
  reload = -1;
  private spines: THREE.Object3D[] = [];
  /** the offset bendSpine left on each spine bone last frame (undone before the clips run:
   * a clip that doesn't animate the spine would otherwise let it pile up frame after frame) */
  private spineOff: THREE.Quaternion[] = [];
  private aimUpper: THREE.AnimationAction | null = null;
  private aimW = 0;
  private hipYaw = 0;
  private pitchNow = 0;

  setWeapon(kind: WeaponId): void {
    this.gunKind = kind;
  }

  /** (the skinned model has no melee clips: it just puts the gun away) */
  private melee: MeleeAnim | null = null;
  setMelee(anim: MeleeAnim | null): void {
    this.melee = anim;
  }

  update(x: number, y: number, z: number, yaw: number, _phase: number, speed: number, aiming: boolean, aimPitch: number, lying: number, dt: number): void {
    // aiming on the move: hips turn toward the movement, chest twists back onto the target
    const strafing = aiming && speed > 0.4 && lying <= 0 && this.pose === 'none';
    const sh = strafing ? strafeHips(this.moveRel) : null;
    const k = Math.min(1, dt * 10);
    this.hipYaw += ((sh ? sh.hips : 0) - this.hipYaw) * k;
    this.root.position.set(x, y, z);
    this.root.rotation.order = 'YXZ';
    this.root.rotation.set(lying > 0 ? 0 : this.leanX, yaw + this.hipYaw, lying > 0 ? 0 : this.bankZ);
    let key: ClipKey = 'idle';
    const swinging = !!this.melee && this.melee.t >= 0;
    if (lying > 0) key = 'death';
    else if (this.pose === 'swim') key = 'swim';
    else if (swinging || this.pose === 'punch') key = 'punch';
    else if (this.pose === 'handsUp') key = 'idle';
    else if (this.pose !== 'none' && speed < 0.5) key = this.pose;
    else if (aiming && (speed < 0.4 || !this.aimUpper)) key = 'aim';
    else if (speed > 6.2) key = 'sprint';
    else if (speed > 3.2) key = 'run';
    else if (speed > 0.2) key = 'walk';
    this.play(key);
    // each new melee swing restarts the punch
    if (swinging && this.current === 'punch' && this.melee!.t < this.lastSwing) this.actions.punch?.reset().play();
    this.lastSwing = swinging ? this.melee!.t : -1;
    const a = this.current ? this.actions[this.current] : null;
    if (a && (this.current === 'walk' || this.current === 'run' || this.current === 'sprint')) {
      const ref = this.current === 'sprint' ? 7.5 : this.current === 'run' ? 5.2 : 2.6;
      a.timeScale = THREE.MathUtils.clamp(speed / ref, 0.6, 1.6) * (sh?.back ? -1 : 1);
    } else if (a && this.current === 'swim') a.timeScale = THREE.MathUtils.clamp(0.6 + speed / 3, 0.6, 1.5);
    else if (a) a.timeScale = 1;
    // upper-body aim layer (heavily weighted so it wins over the walk's arm swing)
    const wantAim = aiming && lying <= 0 && this.pose === 'none' && !swinging && (this.current === 'walk' || this.current === 'run' || this.current === 'sprint');
    this.aimW += ((wantAim ? 8 : 0) - this.aimW) * Math.min(1, dt * 12);
    this.aimUpper?.setEffectiveWeight(this.aimW < 0.01 ? 0 : this.aimW);
    if (this.ikOn) this.restoreArms();
    for (let i = 0; i < this.spines.length; i++) {
      this.spines[i].quaternion.premultiply(_qpi.copy(this.spineOff[i]).invert());
      this.spineOff[i].identity();
    }
    this.mixer.update(dt);
    this.bendSpine(aiming && lying <= 0 ? aimPitch : 0, yaw, dt);
    const armsFree = lying <= 0 && this.pose === 'none' && !swinging && this.gunVisible && !this.melee?.kind;
    this.holdLongGun(armsFree, armsFree && aiming, yaw, dt);
    if (this.pose === 'handsUp' && lying <= 0) this.raiseHands(yaw);
    for (const k of WEAPON_ORDER) this.guns[k].visible = this.gunVisible && !this.melee?.kind && k === this.gunKind;
  }

  /**
   * After the clips: twist the spine back by the hip turn (so the chest and gun stay on the
   * aim) and bend it toward the aim pitch, spread over the spine bones. Rotations are built
   * about world axes, so it doesn't matter how the rig's bones are oriented.
   */
  private bendSpine(pitch: number, yaw: number, dt: number): void {
    const n = this.spines.length;
    this.pitchNow += (THREE.MathUtils.clamp(pitch, -1.0, 1.0) - this.pitchNow) * Math.min(1, dt * 14);
    if (!n || (Math.abs(this.hipYaw) < 1e-3 && Math.abs(this.pitchNow) < 1e-3)) return;
    this.root.updateMatrixWorld(true);
    // character forward (sin yaw, 0, cos yaw); tilting it up = rotating about forward × up
    _axis.set(-Math.cos(yaw), 0, Math.sin(yaw));
    for (let i = 0; i < n; i++) {
      const b = this.spines[i];
      const parent = b.parent;
      if (!parent) continue;
      parent.getWorldQuaternion(_qp);
      _qa.setFromAxisAngle(UP, -this.hipYaw / n);
      _qa.multiply(_qt.setFromAxisAngle(_axis, this.pitchNow / n));
      // world rotation -> the bone's parent space: q' = P⁻¹ · R · P
      _qa.premultiply(_qpi.copy(_qp).invert()).multiply(_qp);
      b.quaternion.premultiply(_qa);
      this.spineOff[i].copy(_qa);
      b.updateMatrixWorld(true);
    }
  }

  /** Hat and sunglasses from the character creator (replaces whatever was on). */
  setAccessories(look: Pick<Look, 'hat' | 'hatColor' | 'shades'>): void {
    const a = this.headAnchor;
    if (!a) return;
    for (const c of [...a.children]) a.remove(c);
    for (const m of this.accMats) m.dispose();
    this.accMats = [];
    const hat = makeHeadwear(look.hat, look.hatColor, this.accMats);
    if (hat) a.add(hat);
    if (look.shades) a.add(makeShades(this.accMats));
  }

  private restoreArms(): void {
    for (let i = 0; i < this.arms.length; i++) {
      const a = this.arms[i];
      a.up.quaternion.copy(this.armSave[i * 3]);
      a.low.quaternion.copy(this.armSave[i * 3 + 1]);
      a.hand.quaternion.copy(this.armSave[i * 3 + 2]);
    }
    this.ikOn = false;
  }

  /**
   * Long guns aimed: stock tucked into the right shoulder (the bazooka rests on top of it),
   * barrel along the aim, right hand on the grip and left hand on the foregrip (two-bone IK on
   * each arm). The clip's arm pose is put back before the next mixer update.
   */
  private holdLongGun(want: boolean, aimed: boolean, yaw: number, dt: number): void {
    const hold = GUN_HOLD[this.gunKind];
    const on = want && !!hold && this.arms.length === 2;
    this.ikW += ((on ? 1 : 0) - this.ikW) * Math.min(1, dt * 12);
    const reloading = this.reload >= 0 && this.reload <= 1;
    // a reload lowers the gun (the bazooka stays up on the shoulder)
    this.aimMix += (((aimed && !reloading) || hold?.onShoulder ? 1 : 0) - this.aimMix) * Math.min(1, dt * 14);
    if (!hold || this.ikW < 0.01 || this.arms.length !== 2) return;
    for (let i = 0; i < 2; i++) {
      const a = this.arms[i];
      this.armSave[i * 3].copy(a.up.quaternion);
      this.armSave[i * 3 + 1].copy(a.low.quaternion);
      this.armSave[i * 3 + 2].copy(a.hand.quaternion);
    }
    this.ikOn = true;
    const w = this.ikW;
    const [R, L] = this.arms;
    const gun = this.guns[this.gunKind];
    this.root.updateMatrixWorld(true);
    const k = this.aimMix;
    // aimed: along the aim; carried: muzzle down and across the body to the left
    const cp = Math.cos(this.pitchNow);
    _f.set(Math.sin(yaw) * cp, Math.sin(this.pitchNow), Math.cos(yaw) * cp);
    _d1.set(Math.sin(yaw + 0.75) * 0.91, -0.41, Math.cos(yaw + 0.75) * 0.91);
    _f.lerpVectors(_d1, _f, k).normalize();
    _r.set(-Math.cos(yaw), 0, Math.sin(yaw));
    _qg.setFromRotationMatrix(_m4.lookAt(_f, ORIGIN, UP));
    // where the grip (gun origin) goes
    R.up.getWorldPosition(_g);
    if (hold.onShoulder) _g.addScaledVector(UP, 0.13).addScaledVector(_r, -0.02).addScaledVector(_f, 0.1);
    else {
      _d2.set(Math.sin(yaw), 0, Math.cos(yaw));
      _g.addScaledVector(_r, -0.06 - 0.02 * (1 - k)).addScaledVector(UP, -0.03 - 0.2 * (1 - k));
      _g.addScaledVector(_f, (0.02 - hold.butt) * k).addScaledVector(_d2, 0.24 * (1 - k));
    }
    // right hand: the orientation that lines the gun up, and the wrist spot that puts its grip there
    _qh.copy(_qg).multiply(_qw.copy(gun.quaternion).invert());
    R.hand.getWorldScale(_ws);
    _t.copy(gun.position).multiplyScalar(_ws.x).applyQuaternion(_qh);
    _t.subVectors(_g, _t);
    R.hand.getWorldPosition(_c);
    _t.lerpVectors(_c, _t, w);
    _pole.copy(_r).multiplyScalar(0.9).addScaledVector(UP, -0.7);
    this.reach(R, _t, _pole);
    R.hand.getWorldQuaternion(_qw);
    _qw.slerp(_qh, w);
    R.low.getWorldQuaternion(_qp);
    R.hand.quaternion.copy(_qp.invert().multiply(_qw));
    R.hand.updateMatrixWorld(true);
    // left hand under the foregrip (mid-reload: to the magazine, down to the belt for a fresh one, back)
    _t.set(0, -0.05, hold.fore).applyQuaternion(_qg).add(_g).addScaledVector(_f, -0.05);
    if (reloading) {
      const r = this.reload;
      _a.set(0, -0.12, hold.onShoulder ? hold.butt + 0.06 : 0.04).applyQuaternion(_qg).add(_g);
      R.up.getWorldPosition(_b).addScaledVector(UP, -0.5).addScaledVector(_r, -0.28).addScaledVector(_d2.set(Math.sin(yaw), 0, Math.cos(yaw)), 0.08);
      const ss = (u: number) => u * u * (3 - 2 * u);
      if (r < 0.25) _t.lerp(_a, ss(r / 0.25));
      else if (r < 0.5) _t.lerpVectors(_a, _b, ss((r - 0.25) / 0.25));
      else if (r < 0.78) _t.lerpVectors(_b, _a, ss((r - 0.5) / 0.28));
      else _t.lerpVectors(_a, _t, ss((r - 0.78) / 0.22));
    }
    L.hand.getWorldPosition(_c);
    _t.lerpVectors(_c, _t, w);
    _pole.copy(_r).multiplyScalar(-0.5).addScaledVector(UP, -1);
    this.reach(L, _t, _pole);
  }

  /** Hands up: both hands beside and above the head (put back before the next mixer update). */
  private raiseHands(yaw: number): void {
    if (this.arms.length !== 2) return;
    this.root.updateMatrixWorld(true);
    const c = Math.cos(yaw), s = Math.sin(yaw);
    for (let i = 0; i < 2; i++) {
      const a = this.arms[i];
      this.armSave[i * 3].copy(a.up.quaternion);
      this.armSave[i * 3 + 1].copy(a.low.quaternion);
      this.armSave[i * 3 + 2].copy(a.hand.quaternion);
      a.up.getWorldPosition(_a);
      // outward = whichever side of the body this shoulder is on
      const side = Math.sign((_a.x - this.root.position.x) * c - (_a.z - this.root.position.z) * s) || 1;
      _t.set(_a.x + side * c * 0.16 + s * 0.12, _a.y + 0.42, _a.z - side * s * 0.16 + c * 0.12);
      _pole.set(side * c, -0.2, -side * s);
      this.reach(a, _t, _pole);
    }
    this.ikOn = true;
  }

  /** Two-bone IK: swing the upper arm so the elbow lands on the solved spot, then the forearm onto the target. */
  private reach(arm: Arm, target: THREE.Vector3, pole: THREE.Vector3): void {
    arm.up.getWorldPosition(_a);
    arm.low.getWorldPosition(_b);
    arm.hand.getWorldPosition(_c);
    const lab = _a.distanceTo(_b);
    const lcb = _b.distanceTo(_c);
    if (lab < 1e-4 || lcb < 1e-4) return;
    elbowPosition(_a, target, lab, lcb, pole, _e);
    rotateBoneWorld(arm.up, _qt.setFromUnitVectors(_d1.subVectors(_b, _a).normalize(), _d2.subVectors(_e, _a).normalize()));
    arm.low.getWorldPosition(_b);
    arm.hand.getWorldPosition(_c);
    rotateBoneWorld(arm.low, _qt.setFromUnitVectors(_d1.subVectors(_c, _b).normalize(), _d2.subVectors(target, _b).normalize()));
  }

  muzzle(out: THREE.Vector3): THREE.Vector3 {
    const g = this.guns[this.gunKind];
    g.updateWorldMatrix(true, false);
    return out.copy(_v.set(0, 0.02, WEAPONS[this.gunKind].muzzleZ)).applyMatrix4(g.matrixWorld);
  }

  dispose(): void {
    this.mixer.stopAllAction();
    for (const m of this.materials) m.dispose();
    for (const m of this.accMats) m.dispose();
    if (this.cloth) releaseOutfit(this.cloth.geometry);
    for (const g of Object.values(this.guns)) g.geometry.dispose();
  }
}
