import * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { makeGun, type Appearance, type CharacterVisual } from './CharacterRig';
import { WEAPONS, WEAPON_ORDER, type WeaponId } from '../combat/weapons/configs';
import type { MeleeAnim } from '../combat/meleeLogic';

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
export async function preloadCharacterModel(enabled = true): Promise<boolean> {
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

export function hasCharacterModel(): boolean {
  return templates.length > 0;
}

export function createPlayerVisual(): CharacterVisual | null {
  return templates.length ? new SkinnedCharacter(null) : null;
}

export function createNpcVisual(app: Appearance): CharacterVisual | null {
  return templates.length ? new SkinnedCharacter(app) : null;
}

type ClipKey = 'idle' | 'walk' | 'run' | 'aim' | 'death';
const PATTERNS: Record<ClipKey, RegExp> = {
  idle: /idle|stand|breath/i,
  walk: /walk/i,
  run: /run|jog|sprint/i,
  aim: /aim|pistol|rifle|shoot|gun/i,
  death: /death|dying|die|dead/i,
};
const FALLBACK: Record<ClipKey, ClipKey[]> = {
  idle: ['walk'],
  walk: ['run', 'idle'],
  run: ['walk', 'idle'],
  aim: ['idle'],
  death: ['idle'],
};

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
  gunVisible = true;

  constructor(app: Appearance | null) {
    // the player is the first model; NPCs with long hair get a female body when there is one
    const wantFemale = !!app && app.hairStyle === 1;
    const pool = templates.filter((x) => x.female === wantFemale);
    const t = !app ? templates[0] : pool.length ? pool[(app.shirt + app.pants) % pool.length] : templates[(app.shirt + app.pants) % templates.length];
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
          // the player: dark top and jeans (as before), on their own material copies
          const dress = (mat: THREE.Material) => {
            const n = mat.name.toLowerCase();
            if (n !== 'shirt' && n !== 'pants') return mat;
            const c = mat.clone() as THREE.MeshStandardMaterial;
            c.color.set(n === 'shirt' ? 0x1d2026 : 0x26406a);
            this.materials.push(c);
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
    const death = this.actions.death;
    if (death) {
      death.setLoop(THREE.LoopOnce, 1);
      death.clampWhenFinished = true;
    }

    const gunMat = new THREE.MeshStandardMaterial({ color: 0x1c1c1e, metalness: 0.75, roughness: 0.35 });
    this.materials.push(gunMat);
    this.guns = { pistol: makeGun('pistol', gunMat), rifle: makeGun('rifle', gunMat), shotgun: makeGun('shotgun', gunMat), smg: makeGun('smg', gunMat) };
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
    this.root.rotation.set(0, yaw, 0);
    let key: ClipKey = 'idle';
    if (lying > 0) key = 'death';
    else if (aiming && speed < 2.5) key = 'aim';
    else if (speed > 4.5) key = 'run';
    else if (speed > 0.2) key = 'walk';
    this.play(key);
    const a = this.current ? this.actions[this.current] : null;
    if (a && (this.current === 'walk' || this.current === 'run')) a.timeScale = THREE.MathUtils.clamp(speed / (this.current === 'run' ? 6.5 : 2.6), 0.5, 1.8);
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
