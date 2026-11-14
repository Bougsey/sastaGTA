import * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { makeGun, type Appearance, type CharacterVisual, type CharPose } from './CharacterRig';
import { WEAPONS, WEAPON_ORDER, type WeaponId } from '../combat/weapons/configs';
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
}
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
      const box = new THREE.Box3().setFromObject(gltf.scene);
      const h = Math.max(0.01, box.max.y - box.min.y);
      const scale = TARGET_HEIGHT / h;
      templates.push({ gltf, scale, yOffset: -box.min.y * scale, female: /woman|female/i.test(urls[i]) });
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

export function createNpcVisual(app: Appearance): CharacterVisual | null {
  return templates.length ? new SkinnedCharacter(app) : null;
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

class SkinnedCharacter implements CharacterVisual {
  readonly root = new THREE.Group();
  private model: THREE.Object3D;
  private mixer: THREE.AnimationMixer;
  private actions: Partial<Record<ClipKey, THREE.AnimationAction>> = {};
  private current: ClipKey | null = null;
  private guns: Record<WeaponId, THREE.Mesh>;
  private gunKind: WeaponId = 'pistol';
  private hand: THREE.Object3D | null = null;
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

  /** the player's own material copies, by slot name (character creator / shop outfits) */
  private slots = new Map<string, THREE.MeshStandardMaterial[]>();

  constructor(app: Appearance | null, look?: Look) {
    // the player picks a body in the character creator; NPCs with long hair get a female body when there is one
    const wantFemale = app ? app.hairStyle === 1 : look?.body === 'woman';
    const pool = templates.filter((x) => x.female === wantFemale);
    const t = !app ? (pool[0] ?? templates[0]) : pool.length ? pool[(app.shirt + app.pants) % pool.length] : templates[(app.shirt + app.pants) % templates.length];
    this.model = SkeletonClone!(t.gltf.scene);
    this.model.scale.setScalar(t.scale * (app ? app.height : 1));
    this.model.position.y = t.yOffset;
    this.root.add(this.model);
    this.model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.castShadow = true;
        m.frustumCulled = false; // skinned bounds are unreliable once animated
        if (app) {
          // NPC variety: clone materials and tint clothing-like materials
          const tint = (mat: THREE.Material) => {
            const c = mat.clone() as THREE.MeshStandardMaterial;
            const name = `${mat.name} ${m.name}`.toLowerCase();
            const exact = mat.name.toLowerCase();
            if (c.color && exact === 'shirt') c.color.set(app.shirt);
            else if (c.color && exact === 'pants') c.color.set(app.pants);
            else if (c.color && exact === 'shoes') c.color.set(app.shoes);
            else if (c.color && exact === 'hair') c.color.set(app.hair);
            else if (c.color && exact === 'skin') c.color.set(app.skin).lerp(_white, 0.35);
            else if (c.color) {
              if (/shirt|top|jacket|torso|body|cloth|hoodie/.test(name)) c.color.lerp(new THREE.Color(app.shirt), 0.55);
              else if (/pant|trouser|jean|leg|bottom/.test(name)) c.color.lerp(new THREE.Color(app.pants), 0.55);
              else if (/hair/.test(name)) c.color.lerp(new THREE.Color(app.hair), 0.6);
            }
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
    });

    this.mixer = new THREE.AnimationMixer(this.model);
    const clips = t.gltf.animations.length ? t.gltf.animations : sharedClips;
    for (const key of Object.keys(PATTERNS) as ClipKey[]) {
      const clip = clips.find((c) => PATTERNS[key].test(c.name));
      if (clip) this.actions[key] = this.mixer.clipAction(clip);
    }
    if (!Object.keys(this.actions).length && clips[0]) this.actions.idle = this.mixer.clipAction(clips[0]);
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

  setWeapon(kind: WeaponId): void {
    this.gunKind = kind;
  }

  /** (the skinned model has no melee clips: it just puts the gun away) */
  private melee: MeleeAnim | null = null;
  setMelee(anim: MeleeAnim | null): void {
    this.melee = anim;
  }

  update(x: number, y: number, z: number, yaw: number, _phase: number, speed: number, aiming: boolean, _aimPitch: number, lying: number, dt: number): void {
    this.root.position.set(x, y, z);
    this.root.rotation.order = 'YXZ';
    this.root.rotation.set(lying > 0 ? 0 : this.leanX, yaw, lying > 0 ? 0 : this.bankZ);
    let key: ClipKey = 'idle';
    const swinging = !!this.melee && this.melee.t >= 0;
    if (lying > 0) key = 'death';
    else if (this.pose === 'swim') key = 'swim';
    else if (swinging || this.pose === 'punch') key = 'punch';
    else if (this.pose !== 'none' && speed < 0.5) key = this.pose;
    else if (aiming && speed < 2.5) key = 'aim';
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
      a.timeScale = THREE.MathUtils.clamp(speed / ref, 0.6, 1.6);
    } else if (a && this.current === 'swim') a.timeScale = THREE.MathUtils.clamp(0.6 + speed / 3, 0.6, 1.5);
    else if (a) a.timeScale = 1;
    this.mixer.update(dt);
    for (const k of WEAPON_ORDER) this.guns[k].visible = this.gunVisible && !this.melee?.kind && k === this.gunKind;
  }

  muzzle(out: THREE.Vector3): THREE.Vector3 {
    const g = this.guns[this.gunKind];
    g.updateWorldMatrix(true, false);
    return out.copy(_v.set(0, 0.02, WEAPONS[this.gunKind].muzzleZ)).applyMatrix4(g.matrixWorld);
  }

  dispose(): void {
    this.mixer.stopAllAction();
    for (const m of this.materials) m.dispose();
    for (const g of Object.values(this.guns)) g.geometry.dispose();
  }
}
