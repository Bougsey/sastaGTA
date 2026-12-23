import * as THREE from 'three';
import { aimedAt, carThreat, dodgeMove, inView, noticesCar, vaultDamage } from './awarenessLogic';
import { AUDIENCE_RADIUS, MAX_TIPS, tipAmount, tipChancePerSec } from '../world/buskLogic';
import { formatMoney } from '../world/travelLogic';
import type { GameContext } from '../core/GameContext';
import { G, groups } from '../core/Physics';
import { insideBuilding, type Block } from '../world/CityGen';
import { applyFlinch, applyMeleePose, baseMatrix, computePose, copAppearance, newPartMatrices, newPose, PART_COLOR, PARTS, partGeometry, PLAYER_APPEARANCE, RigEvaluator, type Appearance, type CharacterVisual, type PartName } from '../character/CharacterRig';
import { characterModelsLoaded, createNpcVisual, createPooledNpcVisual, hasBody, hasCharacterModel, type SkinnedCharacter } from '../character/CharacterAssets';
import { openingSpots, walkAlong } from './crowdLogic';
import { NEAR_HOLD, NEAR_RANGE, NEAR_SKINNED, pickNear, pickBody } from './pedLodLogic';
import { applyActPose, applyDancePose } from '../character/CharacterRig';
import { explosionDamage } from '../vehicles/damage';
import { pushOutOfBox } from '../world/breakLogic';
import { policeBudget } from './wanted';
import { blockedDamage, NPC_PUNCH } from '../combat/meleeLogic';
import { copLook, generateAppearance, type PeoplePool } from '../character/appearance';
import { EXTRA_KINDS, EXTRA_PART, type ExtraKind } from '../character/extraKinds';
import { extraGeometry } from '../character/extras';
import { isWoman } from '../character/tailorLogic';
import { peakFactor, pedLane } from './indiaTraffic';
import { DRAG_OUT_DELAY, DRAG_SPEED, dragStep, type JackReaction } from './jackLogic';
import type { Vehicle } from '../vehicles/Vehicle';

type PedState = 'wander' | 'idle' | 'flee' | 'fight' | 'dead';
const _fwdC = new THREE.Vector3();
const CURB_Y = 0.18;

/** One pedestrian slot (index = the ped's id for combat, dialogue, ...). */
/** directed poses: aiming a gun, hands up, trading punches, sitting / standing with a hand out */
export type PedAct = 'aim' | 'handsUp' | 'punch' | 'sit' | 'ask';

export interface Ped {
  active: boolean;
  /** 'soldier': army guard (world/MilitaryBase): holds a post, tougher, rifle */
  role: 'civ' | 'cop' | 'soldier';
  state: PedState;
  x: number; z: number; y: number;
  px: number; pz: number; py: number;
  yaw: number;
  speed: number;
  health: number;
  armed: boolean;
  brave: boolean;
  block: number;
  corner: number;
  dir: 1 | -1;
  tx: number; tz: number;
  crossing: boolean;
  timer: number;
  fireCd: number;
  threatX: number; threatZ: number;
  phase: number;
  deadTime: number;
  vx: number; vz: number; vy: number;
  /** airborne flip (rad) + rate, and sideways roll, after being hit */
  tumble: number; tumbleVel: number; roll: number;
  /** seconds since a car last hit this ped (stops one car re-hitting every step) */
  hitCd: number;
  reportTimer: number;
  losTimer: number;
  hasLos: boolean;
  /** unarmed civilian who fights back with fists when punched */
  fists: boolean;
  /** quick on their feet: vaults a bonnet instead of diving aside */
  agile: boolean;
  /** car-dodge: 0 none, 1 decided to vault (waiting for the car), 2 done; and its cooldown */
  dodge: number;
  dodgeT: number;
  /** hit-reaction timer (s), and a punch in progress (s since it started, 0 = none) */
  flinch: number;
  punchT: number;
  /** watching the player's street dance (faces them, may dance along) */
  watching: boolean;
  /** a bag snatcher on the run (ai/Thief.ts): hitting them is no crime */
  thief: boolean;
  punchHit: boolean;
  punchMove: number;
  app: Appearance;
  visual: SkinnedCharacter | null;
  /** random per spawn: picks this ped's voice and lines (ai/dialogue) */
  seed: number;
  /** soldiers: guard post */
  postX: number; postZ: number; postYaw: number;
  /** told what to do by ai/StreetLife.ts (null = ordinary crowd AI); faces (actX, actZ) */
  act: PedAct | null;
  actX: number; actZ: number;
  /** the player landed the last blow */
  byPlayer: boolean;
  /** walking line, m in from the block edge (India: some at the kerb or out on the road, < 0) */
  lane: number;
}


const _zero = new THREE.Matrix4().makeScale(0, 0, 0);
const _pm = new THREE.Matrix4();
const _frustum = new THREE.Frustum();
const _sphere = new THREE.Sphere();
const _hk = [0, 0];
/** procedural peds are drawn out to this distance (m) */
const PED_VIEW = 170;
const _c = new THREE.Color();
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _hitDir = new THREE.Vector3();
const _sep = { x: 0, z: 0 };
const _q = new THREE.Quaternion();
const _muzzle = new THREE.Vector3();
const FLINCH = 0.35;
/** the sitting clip is made for a seat: this far down it is the ground */
const SIT_DROP = 0.42;

/** Olive fatigues and a helmet (the short-hair cap, in olive drab). */
function soldierAppearance(): Appearance {
  const a = copAppearance();
  return { ...a, shirt: 0x4b5a32, sleeve: 0x4b5a32, pants: 0x3e4a2a, shoes: 0x2a2418, hair: 0x3f4a28, width: 1.1, hairStyle: 0 };
}
const PUNCH_TOTAL = NPC_PUNCH.windup + 0.35;
const _ek = {} as Record<ExtraKind, number>;

export class Pedestrians {
  readonly peds: Ped[] = [];
  /** instanced body parts (procedural humans); hair has one mesh per style */
  private meshes = {} as Record<PartName, THREE.InstancedMesh>;
  private hairMeshes: THREE.InstancedMesh[] = [];
  /** optional garments / details (India kit), one instanced mesh per kind; empty in the US-like city */
  private extraMeshes = {} as Partial<Record<ExtraKind, THREE.InstancedMesh>>;
  private extraMat: THREE.MeshStandardMaterial | null = null;
  /** which look pool this city's people come from (world/theme.ts) */
  private pool: PeoplePool;
  private mats = newPartMatrices();
  private base = new THREE.Matrix4();
  private pose = newPose();
  private rig = new RigEvaluator();
  private time = 0;
  /** true when a rigged .glb replaces the procedural humans */
  private skinned = hasCharacterModel();
  /** Low / Medium: the nearest few people borrow a pooled skinned model (see pedLodLogic) */
  private nearPool: { v: SkinnedCharacter; owner: number; app: Appearance | null }[] = [];
  private nearSlot: Int16Array = new Int16Array(0);
  private nearDist: Float64Array = new Float64Array(0);
  private nearHolding: boolean[] = [];
  private nearOut: number[] = [];
  private nearChosen: Uint8Array = new Uint8Array(0);
  private material: THREE.MeshStandardMaterial;
  private capacity: number;
  private offs: (() => void)[] = [];
  private spawnTimer = 0;
  private lastShotsReport = -99;
  copsSeePlayer = false;
  /** Indian cities: denser, bolder pedestrians who also walk along the road edge */
  private indian: boolean;
  /** how many civilians to keep around now */
  private civTarget(): number {
    const n = this.ctx.quality.pedCount;
    if (!this.indian) return n;
    return Math.min(this.capacity - 14, Math.round(n * 1.15 * peakFactor(this.ctx.env?.timeOfDay ?? 12)));
  }
  /** extra footprints peds are kept out of (e.g. military base buildings), x/z centre + size */
  readonly obstacles: { x: number; z: number; w: number; d: number }[] = [];
  /** ped the player is talking to (frozen, faces the player); -1 = none */
  talkIndex = -1;
  /** player street-dancing here (see perform()) */
  private show = { x: 0, z: 0, t: 0, watchers: 0, tips: 0, peak: 0 };

  // ------------------------------------------------------------ bag snatchers (ai/Thief.ts)
  /** a calm civilian between `minD` and `maxD` from (x, z) to play the thief, or -1 */
  pickThief(x: number, z: number, minD: number, maxD: number): number {
    for (let i = 0; i < this.peds.length; i++) {
      const p = this.peds[i];
      if (!p.active || p.role !== 'civ' || p.armed || (p.state !== 'wander' && p.state !== 'idle') || i === this.talkIndex) continue;
      const d = Math.hypot(p.x - x, p.z - z);
      if (d >= minD && d <= maxD) return i;
    }
    return -1;
  }

  /** A horn from a car at (cx, cz) heading (fx, fz): anyone standing in the road ahead hops onto the pavement. */
  honk(cx: number, cz: number, fx: number, fz: number): void {
    for (const p of this.peds) {
      if (!p.active || p.role !== 'civ' || (p.state !== 'wander' && p.state !== 'idle') || p.vy !== 0) continue;
      const dx = p.x - cx, dz = p.z - cz;
      const d = Math.hypot(dx, dz);
      if (d > 14 || (d > 3 && (dx * fx + dz * fz) / d < 0.3)) continue;
      if (this.groundAt(p.x, p.z) !== 0) continue; // already on the pavement
      this.flee(p, cx, cz, 2.5);
    }
  }

  /** spawn a civilian on the pavement edge of the block nearest (x, z); -1 if the pool is full */
  spawnOnPavement(x: number, z: number): number {
    const bi = this.nearestBlock(x, z);
    const i = this.spawnCivilian(bi, 0);
    if (i < 0) return -1;
    const b = this.ctx.layout.blocks[bi];
    let px = Math.max(b.minX + 0.8, Math.min(b.maxX - 0.8, x));
    let pz = Math.max(b.minZ + 0.8, Math.min(b.maxZ - 0.8, z));
    // onto the nearest pavement strip (the block edge), not inside a building
    const dl = px - b.minX, dr = b.maxX - px, dn = pz - b.minZ, dfar = b.maxZ - pz;
    const m = Math.min(dl, dr, dn, dfar);
    if (m === dl) px = b.minX + 0.8; else if (m === dr) px = b.maxX - 0.8; else if (m === dn) pz = b.minZ + 0.8; else pz = b.maxZ - 0.8;
    const p = this.peds[i];
    p.x = p.px = px;
    p.z = p.pz = pz;
    p.y = p.py = this.groundAt(px, pz);
    p.armed = false;
    return i;
  }

  /** People already out on the pavements when the game opens, along the way the player looks. */
  openingCrowd(yaw: number): void {
    const { player, layout } = this.ctx, fx = Math.sin(yaw), fz = Math.cos(yaw);
    for (const s of openingSpots(Math.min(this.indian ? 12 : 7, this.civTarget()), Math.random)) {
      const x = player.position.x + fx * s.ahead + fz * s.side, z = player.position.z + fz * s.ahead - fx * s.side;
      const bi = this.nearestBlock(x, z), b = layout.blocks[bi], way = walkAlong(b, x, z, Math.random() < 0.5);
      const i = this.spawnCivilian(bi, way.corner);
      if (i < 0) return;
      const p = this.peds[i], inset = this.indian ? Math.max(0.6, p.lane) : layout.sidewalk / 2;
      p.x = way.side === 'minX' ? b.minX + inset : way.side === 'maxX' ? b.maxX - inset : THREE.MathUtils.clamp(x, b.minX + 1, b.maxX - 1);
      p.z = way.side === 'minZ' ? b.minZ + inset : way.side === 'maxZ' ? b.maxZ - inset : THREE.MathUtils.clamp(z, b.minZ + 1, b.maxZ - 1);
      p.px = p.x;
      p.pz = p.z;
      p.y = p.py = this.groundAt(p.x, p.z);
      p.corner = way.corner;
      p.dir = way.dir;
      this.cornerOf(b, way.corner, _v, p.lane);
      p.tx = _v.x;
      p.tz = _v.z;
      p.yaw = Math.atan2(p.tx - p.x, p.tz - p.z);
    }
  }

  /** turn ped `i` into a fleeing thief (or keep them running), away from (x, z) */
  runThief(i: number, x: number, z: number, speed: number): void {
    const p = this.peds[i];
    if (!p?.active || p.state === 'dead') return;
    p.thief = true;
    if (p.state !== 'flee') this.flee(p, x, z, 999);
    p.threatX = x;
    p.threatZ = z;
    p.timer = 999;
    if (p.flinch <= 0 && p.vy === 0) p.speed = speed;
  }

  /** the chase is over: back to an ordinary (scared) person */
  releaseThief(i: number, x: number, z: number): void {
    const p = this.peds[i];
    if (!p) return;
    p.thief = false;
    if (p.active && p.state !== 'dead') this.flee(p, x, z, 6);
  }

  /** a different person in slot `i` (casting for street scenes) */
  redress(i: number): void {
    this.dress(i, generateAppearance(this.pool, Math.random));
  }

  /** new clothes for ped `i` (same person: skin, hair and build come with `app`) */
  dress(i: number, app: Appearance): void {
    const p = this.peds[i];
    p.app = app;
    this.setAppearance(i, p, p);
  }

  /** armed criminals are at it here: shooting back isn't reported as a crime (ai/StreetLife.ts) */
  lawless: { x: number; z: number; r: number } | null = null;

  /** gunfire that isn't the player's: everyone near (x, z) who isn't part of it runs */
  scare(x: number, z: number, radius: number): void {
    for (const p of this.peds) {
      if (!p.active || p.role !== 'civ' || p.act || p.thief || (p.state !== 'wander' && p.state !== 'idle')) continue;
      if ((p.x - x) ** 2 + (p.z - z) ** 2 < radius * radius) this.flee(p, x, z, 7);
    }
  }

  killedByPlayer(i: number): boolean {
    return this.peds[i]?.byPlayer ?? false;
  }

  private updateActor(p: Ped, dt: number): void {
    p.speed = 0;
    const want = Math.atan2(p.actX - p.x, p.actZ - p.z);
    const dy = Math.atan2(Math.sin(want - p.yaw), Math.cos(want - p.yaw));
    p.yaw += dy * Math.min(1, dt * 8);
    if (p.act !== 'punch') return;
    if (p.punchT > 0) {
      p.punchT += dt;
      if (!p.punchHit && p.punchT >= NPC_PUNCH.windup) {
        p.punchHit = true;
        this.ctx.audio.punch(_v2.set(p.actX, p.y + 1.4, p.actZ), false);
        for (const o of this.peds) if (o !== p && o.active && o.act === 'punch' && Math.hypot(o.x - p.x, o.z - p.z) < 1.8) o.flinch = FLINCH;
      }
      if (p.punchT >= PUNCH_TOTAL) p.punchT = 0;
    } else if (p.fireCd <= 0) {
      p.punchT = 1e-4;
      p.punchHit = false;
      p.punchMove = p.punchMove === 0 ? 1 : 0;
      p.fireCd = 0.9 + Math.random() * 1.2;
    }
  }

  pedAt(i: number): Ped | null {
    return this.peds[i] ?? null;
  }

  /** Called every tick while the player dances; returns how many people are watching. */
  perform(x: number, z: number): number {
    const sh = this.show;
    if (sh.t <= 0) {
      sh.tips = 0;
      sh.peak = 0;
    }
    sh.x = x;
    sh.z = z;
    sh.t = 0.25;
    return sh.watchers;
  }

  /** the dance ended: XP by the biggest crowd */
  endPerformance(): number {
    const peak = this.show.peak;
    this.show.peak = 0;
    return peak;
  }
  /** peds drawn last frame (debug overlay) */
  drawn = 0;

  constructor(private ctx: GameContext) {
    this.indian = ctx.theme?.country === 'india';
    // Indian streets: more people on foot (scaled by the clock at spawn time, see civTarget)
    this.capacity = Math.round(ctx.quality.pedCount * (this.indian ? 1.6 : 1)) + 14;
    this.pool = ctx.theme?.people ?? 'us';
    this.material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 });
    const makeMesh = (geo: THREE.BufferGeometry, mat: THREE.Material = this.material) => {
      const mesh = new THREE.InstancedMesh(geo, mat, this.capacity);
      mesh.castShadow = true;
      mesh.frustumCulled = false; // instances span the whole city
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      for (let i = 0; i < this.capacity; i++) {
        mesh.setMatrixAt(i, _zero);
        mesh.setColorAt(i, _c.setHex(0xffffff));
      }
      ctx.scene.add(mesh);
      return mesh;
    };
    if (!this.skinned) {
      for (const p of PARTS) if (p !== 'hair') this.meshes[p] = makeMesh(partGeometry(p));
      for (const style of [0, 1]) this.hairMeshes.push(makeMesh(partGeometry('hair', style)));
      {
        this.extraMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, side: THREE.DoubleSide });
        for (const k of EXTRA_KINDS) this.extraMeshes[k] = makeMesh(extraGeometry(k), this.extraMat);
      }
    }
    for (let i = 0; i < this.capacity; i++) this.peds.push(this.blank());
    const nearK = !this.skinned && characterModelsLoaded() ? NEAR_SKINNED[ctx.settings.quality] ?? 0 : 0;
    if (nearK > 0) {
      for (let j = 0; j < nearK; j++) {
        const v = createPooledNpcVisual({ ...PLAYER_APPEARANCE, hairStyle: j % 2 ? 1 : 0 });
        if (!v) break;
        v.root.visible = false;
        ctx.scene.add(v.root);
        this.nearPool.push({ v, owner: -1, app: null });
      }
      this.nearSlot = new Int16Array(this.capacity).fill(-1);
      this.nearDist = new Float64Array(this.capacity);
      this.nearHolding = new Array<boolean>(this.capacity).fill(false);
      this.nearChosen = new Uint8Array(this.capacity);
    }
    this.offs.push(
      ctx.bus.on('noise', (e) => this.onNoise(e.position, e.radius, e.byPlayer)),
      ctx.bus.on('explosion', (e) => this.onExplosion(e.position, e.radius, e.damage, e.byPlayer)),
    );
  }

  private blank(): Ped {
    return {
      active: false, role: 'civ', state: 'wander', x: 0, z: 0, y: CURB_Y, px: 0, pz: 0, py: CURB_Y, yaw: 0, speed: 0, health: 40,
      armed: false, brave: false, block: 0, corner: 0, dir: 1, tx: 0, tz: 0, crossing: false, timer: 0, fireCd: 0,
      threatX: 0, threatZ: 0, phase: 0, deadTime: 0, vx: 0, vz: 0, vy: 0, tumble: 0, tumbleVel: 0, roll: 0, hitCd: 0, reportTimer: -1, losTimer: 0, hasLos: false,
      fists: false, agile: false, dodge: 0, dodgeT: 0, flinch: 0, punchT: 0, watching: false, thief: false, punchHit: false, punchMove: 0,
      app: PLAYER_APPEARANCE, visual: null, seed: (Math.random() * 0x7fffffff) | 0, postX: 0, postZ: 0, postYaw: 0, lane: 1.75, act: null, actX: 0, actZ: 0, byPlayer: false,
    };
  }

  // ------------------------------------------------------------ helpers
  private cornerOf(b: Block, corner: number, out: THREE.Vector3, laneInset = this.ctx.layout.sidewalk / 2): THREE.Vector3 {
    const inset = laneInset; // India: some walk at the kerb or out on the road edge (negative)
    const xs = corner === 0 || corner === 3 ? b.minX + inset : b.maxX - inset;
    const zs = corner === 0 || corner === 1 ? b.minZ + inset : b.maxZ - inset;
    return out.set(xs, CURB_Y, zs);
  }

  /** Applies a ped's appearance (instanced colors, or a skinned visual in .glb mode). */
  /** High: 3D bodies nobody is using (making one takes several ms) */
  private spares: SkinnedCharacter[] = [];
  private setAppearance(i: number, p: Ped, prev: Ped): void {
    if (this.skinned) {
      // one skinned body per slot, reused across spawns: always re-dressed for whoever it is now
      const woman = isWoman(p.app);
      const src = pickBody(i, this.peds, hasBody(woman) ? woman : !woman);
      p.visual = prev.visual;
      if (src >= 0 && src !== i) {
        // an unused slot has the right body: swap
        const q = this.peds[src];
        p.visual = q.visual;
        q.visual = prev.visual;
        if (q.visual) q.visual.root.visible = false;
      } else if (src < 0) {
        // nobody can lend one: take a spare, or make one, and keep the old body as a spare
        const k = this.spares.findIndex((v) => v.female === (hasBody(woman) ? woman : !woman));
        if (prev.visual) {
          prev.visual.root.visible = false;
          this.spares.push(prev.visual);
        }
        if (k >= 0) p.visual = this.spares.splice(k, 1)[0];
        else {
          p.visual = createNpcVisual(p.app);
          if (p.visual) this.ctx.scene.add(p.visual.root);
        }
      }
      p.visual?.retint(p.app);
      return;
    }
    for (const part of PARTS) {
      if (part === 'hair') continue;
      const m = this.meshes[part];
      m.setColorAt(i, _c.setHex(p.app[PART_COLOR[part]]));
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
    for (const hm of this.hairMeshes) {
      hm.setColorAt(i, _c.setHex(p.app.hair));
      if (hm.instanceColor) hm.instanceColor.needsUpdate = true;
    }
  }

  private freeSlot(): number {
    for (let i = 0; i < this.peds.length; i++) if (!this.peds[i].active) return i;
    return -1;
  }

  spawnCivilian(blockIdx: number, corner: number): number {
    const i = this.freeSlot();
    if (i < 0) return -1;
    const b = this.ctx.layout.blocks[blockIdx];
    const p = this.blank();
    p.active = true;
    p.role = 'civ';
    p.block = blockIdx;
    p.corner = corner;
    p.dir = Math.random() < 0.5 ? 1 : -1;
    if (this.indian) p.lane = pedLane(Math.random(), this.ctx.layout.sidewalk);
    this.cornerOf(b, corner, _v, p.lane);
    const next = this.cornerOf(b, (corner + p.dir + 4) % 4, _v2, p.lane);
    const t = Math.random();
    p.x = _v.x + (next.x - _v.x) * t;
    p.z = _v.z + (next.z - _v.z) * t;
    p.corner = (corner + p.dir + 4) % 4;
    p.tx = next.x;
    p.tz = next.z;
    p.px = p.x; p.pz = p.z;
    p.health = 40;
    p.armed = Math.random() < 0.12;
    p.brave = p.armed || Math.random() < 0.05;
    p.fists = !p.armed && Math.random() < 0.35;
    p.agile = Math.random() < 0.18;
    p.dodge = 0;
    p.dodgeT = 0;
    p.app = generateAppearance(this.pool, Math.random);
    p.speed = 1.2 + Math.random() * 0.5;
    p.phase = Math.random() * 6;
    this.setAppearance(i, p, this.peds[i]);
    this.peds[i] = p;
    return i;
  }

  spawnCop(x: number, z: number): number {
    const i = this.freeSlot();
    if (i < 0) return -1;
    const p = this.blank();
    p.active = true;
    p.role = 'cop';
    p.state = 'fight';
    p.x = p.px = x;
    p.z = p.pz = z;
    p.y = p.py = 0;
    p.health = 70;
    p.armed = true;
    p.brave = true;
    p.app = this.pool === 'us' ? copAppearance() : copLook(this.pool, Math.random);
    p.fireCd = 1 + Math.random();
    this.setAppearance(i, p, this.peds[i]);
    this.peds[i] = p;
    return i;
  }

  /** Army guard standing at a post (see world/MilitaryBase). Engages when alerted. */
  spawnSoldier(x: number, z: number, yaw: number): number {
    const i = this.freeSlot();
    if (i < 0) return -1;
    const p = this.blank();
    p.active = true;
    p.role = 'soldier';
    p.state = 'idle';
    p.x = p.px = p.postX = x;
    p.z = p.pz = p.postZ = z;
    p.y = p.py = 0;
    p.yaw = p.postYaw = yaw;
    p.health = 140;
    p.armed = true;
    p.brave = true;
    p.app = soldierAppearance();
    p.fireCd = 0.8 + Math.random();
    this.setAppearance(i, p, this.peds[i]);
    this.peds[i] = p;
    return i;
  }

  /** Soldiers within `radius` of (x, z) stop guarding and engage the player. */
  alertSoldiers(x: number, z: number, radius: number): void {
    for (const p of this.peds) {
      if (!p.active || p.role !== 'soldier' || p.state === 'dead' || p.state === 'fight') continue;
      if ((p.x - x) ** 2 + (p.z - z) ** 2 > radius * radius) continue;
      p.state = 'fight';
      p.fireCd = Math.min(p.fireCd, 0.4 + Math.random() * 0.6);
    }
  }

  get soldierCount(): number {
    let n = 0;
    for (const p of this.peds) if (p.active && p.role === 'soldier' && p.state !== 'dead') n++;
    return n;
  }

  private dragT = 0;
  private dragNear = false;
  private aimT = 0;
  private dragBy: Ped | null = null;

  /** Driver's door of a car (outside, on its +X side) into `out`. */
  private driverDoor(v: Vehicle, out: THREE.Vector3): THREE.Vector3 {
    return out.set(v.cfg.halfExtents[0] + 0.6, 0, v.cfg.body.cabinOffsetZ + 0.2).applyQuaternion(v.currQuat).add(v.currPos);
  }

  /**
   * Hostile ped near the player's stopped car: walk to the driver's door; at the door, count
   * toward dragging the player out. Returns true if it handled the ped's movement.
   */
  private approachCar(p: Ped, dt: number): boolean {
    const v = this.ctx.player.vehicle;
    if (!v || v.cfg.heli || v.cfg.boat || v.cfg.plane || Math.abs(v.speed) >= DRAG_SPEED) return false;
    this.driverDoor(v, _v);
    _v.y = 0;
    const d = Math.hypot(_v.x - p.x, _v.z - p.z);
    if (d > 24) return false;
    if (d > 0.5) {
      p.speed = d > 4 ? 5 : 2.2;
      this.moveToward(p, _v.x, _v.z, p.speed, dt);
      this.pushOut(p);
    } else p.speed = 0;
    if (d < 1.2) {
      p.yaw = Math.atan2(v.currPos.x - p.x, v.currPos.z - p.z);
      this.dragNear = true;
      this.dragBy = p;
    }
    return true;
  }

  /**
   * Carjacked: the driver is yanked out of the seat of `v` (thrown out of the door onto the
   * ground), then runs, or gets up and fights (fists, or a pistol: jackLogic.jackReaction).
   */
  spawnJacked(v: Vehicle, reaction: JackReaction, killDir?: THREE.Vector3): void {
    const i = this.spawnCivilian(this.nearestBlock(v.currPos.x, v.currPos.z), 0);
    if (i < 0) return;
    const p = this.peds[i];
    // out direction: the car's +X side (the driver's door)
    _v2.set(1, 0, 0).applyQuaternion(v.currQuat).setY(0).normalize();
    _v.set(v.cfg.halfExtents[0] * 0.3, 0, v.cfg.body.cabinOffsetZ).applyQuaternion(v.currQuat).add(v.currPos);
    p.x = p.px = _v.x;
    p.z = p.pz = _v.z;
    p.y = p.py = Math.max(0.2, v.currPos.y - 0.1);
    p.vx = _v2.x * 3.4;
    p.vz = _v2.z * 3.4;
    p.vy = 2.2;
    p.roll = 1.2;
    p.hitCd = 1.5;
    p.flinch = 1.3;
    p.yaw = Math.atan2(-_v2.x, -_v2.z);
    p.armed = false;
    if (killDir) {
      // already dead (shot through the window): the body slumps out
      p.vx *= 0.4;
      p.vz *= 0.4;
      p.vy = 0.6;
      this.damage(i, 999, killDir, false);
      return;
    }
    const pl = this.ctx.player.position;
    if (reaction === 'flee') this.flee(p, pl.x, pl.z, 8);
    else {
      p.fists = reaction === 'fight';
      p.armed = reaction === 'gun';
      p.brave = true;
      p.state = 'fight';
      p.timer = 30;
      p.fireCd = 1.8;
    }
  }

  /**
   * A rider knocked off their bike: launched with the bike's new momentum plus the hit,
   * cartwheeling, landing hard (a big hit kills); survivors get up and run off.
   */
  spawnThrownRider(v: Vehicle, vx: number, vz: number, dv: number): void {
    const i = this.spawnCivilian(this.nearestBlock(v.currPos.x, v.currPos.z), 0);
    if (i < 0) return;
    const p = this.peds[i];
    const dvx = vx - v.prevVel.x, dvz = vz - v.prevVel.z;
    p.x = p.px = v.currPos.x;
    p.z = p.pz = v.currPos.z;
    p.y = p.py = v.currPos.y + 0.5;
    // keeps the bike's old momentum (over the bars) plus the shove from the hit
    p.vx = v.prevVel.x * 0.7 + dvx * 0.6;
    p.vz = v.prevVel.z * 0.7 + dvz * 0.6;
    p.vy = Math.min(9, 2.5 + dv * 0.25);
    p.tumbleVel = (Math.random() < 0.5 ? -1 : 1) * Math.min(12, 4 + dv * 0.4);
    p.roll = (Math.random() - 0.5) * 2;
    p.hitCd = 1.2;
    p.armed = false;
    _v.set(p.vx, 0, p.vz).normalize();
    this.damage(i, dv * 4.5, _v, false);
    if (p.state !== 'dead') this.flee(p, v.currPos.x, v.currPos.z, 6);
  }

  /** Carjacked driver: pops out at the door and runs. */
  spawnFleeing(x: number, z: number, fromX: number, fromZ: number): void {
    const L = this.ctx.layout;
    const idx = this.nearestBlock(x, z);
    const i = this.spawnCivilian(idx, 0);
    if (i < 0) return;
    const p = this.peds[i];
    p.x = p.px = x;
    p.z = p.pz = z;
    p.y = p.py = 0;
    p.armed = false;
    this.flee(p, fromX, fromZ, 8);
    void L;
  }

  /** The street turns on the player: nearby civilians come at them with their fists for a while. */
  enrage(x: number, z: number, radius: number, max = 8): number {
    let n = 0;
    for (const p of this.peds) {
      if (n >= max) break;
      if (!p.active || p.role !== 'civ' || p.state === 'dead') continue;
      if ((p.x - x) ** 2 + (p.z - z) ** 2 > radius * radius) continue;
      p.armed = false;
      p.fists = true;
      p.state = 'fight';
      p.timer = 25;
      p.fireCd = 0.6 + Math.random();
      n++;
    }
    return n;
  }

  /** A civilian standing at (x, z) (a bystander from the ambient crowd becoming a real person). */
  spawnAt(x: number, z: number): number {
    const i = this.spawnCivilian(this.nearestBlock(x, z), 0);
    if (i < 0) return -1;
    const p = this.peds[i];
    p.x = p.px = x;
    p.z = p.pz = z;
    p.y = p.py = 0;
    p.armed = false;
    return i;
  }

  /** Nearest calm civilian within `radius` m (for T to talk), or -1. */
  nearestTalkable(x: number, z: number, radius: number): number {
    let best = -1;
    let bd = radius * radius;
    for (let i = 0; i < this.peds.length; i++) {
      const p = this.peds[i];
      if (!p.active || p.role !== 'civ' || (p.state !== 'wander' && p.state !== 'idle') || p.vy !== 0) continue;
      const d = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }

  /** Still someone you can talk to (not fleeing, fighting, dead or despawned)? */
  canTalk(i: number): boolean {
    const p = this.peds[i];
    return !!p && p.active && p.role === 'civ' && (p.state === 'wander' || p.state === 'idle');
  }

  /** Stable per-spawn seed for a persona (derived from the ped's look). */
  talkSeed(i: number): number {
    const a = this.peds[i]?.app;
    if (!a) return i;
    return ((a.skin * 31 + a.shirt) * 17 + a.pants * 7 + a.hair * 3 + Math.round(a.height * 1000) + i) >>> 0;
  }

  /** Distance (m) from a ped to a point; Infinity if the slot is inactive. */
  distTo(i: number, x: number, z: number): number {
    const p = this.peds[i];
    return p && p.active ? Math.hypot(p.x - x, p.z - z) : Infinity;
  }

  get activeCount(): number {
    let n = 0;
    for (const p of this.peds) if (p.active) n++;
    return n;
  }

  get copCount(): number {
    let n = 0;
    for (const p of this.peds) if (p.active && p.role === 'cop' && p.state !== 'dead') n++;
    return n;
  }

  private nearestBlock(x: number, z: number): number {
    let best = 0, bd = Infinity;
    this.ctx.layout.blocks.forEach((b, k) => {
      const cx = Math.max(b.minX, Math.min(b.maxX, x));
      const cz = Math.max(b.minZ, Math.min(b.maxZ, z));
      const d = (cx - x) ** 2 + (cz - z) ** 2;
      if (d < bd) { bd = d; best = k; }
    });
    return best;
  }

  private flee(p: Ped, fromX: number, fromZ: number, time: number): void {
    if (p.state === 'dead') return;
    p.state = 'flee';
    p.threatX = fromX;
    p.threatZ = fromZ;
    p.timer = time + Math.random() * 3;
    p.speed = 5.5 + Math.random() * 1.5;
    p.crossing = false;
  }

  // ------------------------------------------------------------ events
  private onNoise(pos: THREE.Vector3, radius: number, byPlayer: boolean): void {
    if (!byPlayer) return;
    let witnesses = 0;
    for (const p of this.peds) {
      if (!p.active || p.state === 'dead') continue;
      const d = Math.hypot(p.x - pos.x, p.z - pos.z);
      if (d > radius || (p.act && p.thief)) continue;
      witnesses++;
      this.react(p, pos.x, pos.z);
    }
    // A burst of gunfire counts as one incident (at most one report per 1.5 s)
    const lw = this.lawless;
    if (lw && (pos.x - lw.x) ** 2 + (pos.z - lw.z) ** 2 < lw.r * lw.r) return;
    if (witnesses > 0 && this.ctx.time - this.lastShotsReport > 1.5) {
      this.lastShotsReport = this.ctx.time;
      this.ctx.bus.emit('crime', { type: 'shotsFired', position: pos });
    }
  }

  private react(p: Ped, fromX: number, fromZ: number): void {
    if (p.role !== 'civ') {
      p.state = 'fight';
      return;
    }
    if (p.armed && p.brave && Math.random() < 0.7) {
      p.state = 'fight';
      p.timer = 12;
      p.fireCd = 0.6 + Math.random();
    } else if (p.state !== 'flee') {
      this.flee(p, fromX, fromZ, 7);
      if (p.reportTimer < 0 && Math.random() < 0.2) p.reportTimer = 3 + Math.random() * 3;
    }
  }

  private onExplosion(pos: THREE.Vector3, radius: number, dmg: number, byPlayer: boolean): void {
    for (let i = 0; i < this.peds.length; i++) {
      const p = this.peds[i];
      if (!p.active) continue;
      const d = Math.hypot(p.x - pos.x, p.z - pos.z);
      const hurt = explosionDamage(d, radius, dmg);
      if (hurt > 0 && p.state !== 'dead') {
        _v.set(p.x - pos.x, 0, p.z - pos.z).normalize();
        this.damage(i, hurt, _v, byPlayer);
        p.vx = _v.x * 9;
        p.vz = _v.z * 9;
        p.vy = 6;
        p.tumbleVel = (Math.random() < 0.5 ? -1 : 1) * (5 + Math.random() * 4);
        p.roll = (Math.random() - 0.5) * 1.2;
      } else if (d < radius * 4 && p.state !== 'dead') this.react(p, pos.x, pos.z);
    }
  }

  /**
   * Medics: a downed ped within `radius` of (x, z) gets back up (one per call). Returns the
   * revived ped's position, or null if nobody needed help.
   */
  reviveNear(x: number, z: number, radius: number): { x: number; z: number } | null {
    for (const p of this.peds) {
      if (!p.active || p.state !== 'dead' || p.deadTime < 2) continue;
      if ((p.x - x) ** 2 + (p.z - z) ** 2 > radius * radius) continue;
      p.state = 'wander';
      p.health = 50;
      p.deadTime = 0;
      p.tumble = p.tumbleVel = p.roll = 0;
      p.vx = p.vz = p.vy = 0;
      p.speed = 1.2;
      p.block = this.nearestBlock(p.x, p.z);
      return { x: p.x, z: p.z };
    }
    return null;
  }

  /**
   * A punch / knife hit: damage plus a flinch and knockback (`lift` > 0 pops them off their
   * feet, falling backward). Unarmed civilians with some fight in them punch back; bystanders
   * close by run.
   */
  meleeHit(i: number, amount: number, dir: THREE.Vector3, knock: number, lift: number, byPlayer: boolean): void {
    const p = this.peds[i];
    if (!p.active || p.state === 'dead') return;
    this.damage(i, amount, dir, byPlayer);
    p.vx += dir.x * knock;
    p.vz += dir.z * knock;
    if (lift > 0) {
      p.vy = Math.max(p.vy, lift);
      p.tumbleVel = 3 + Math.random() * 1.5; // falls onto their back
      p.punchT = 0;
    }
    if ((p.state as PedState) === 'dead') return; // (damage() may have killed them)
    if (p.role === 'civ' && !p.armed && (p.fists || p.brave)) {
      p.state = 'fight';
      p.timer = 10;
      if (p.fireCd < 0.4) p.fireCd = 0.4 + Math.random() * 0.4;
    }
    for (const o of this.peds) {
      if (o === p || !o.active || (o.state !== 'wander' && o.state !== 'idle') || o.role !== 'civ') continue;
      if ((o.x - p.x) ** 2 + (o.z - p.z) ** 2 < 64) this.flee(o, p.x, p.z, 5);
    }
  }

  /** Debug: an unarmed civilian 3 m in front of the player, already squaring up for a fist fight. */
  debugSpawnBrawler(x: number, z: number): void {
    const i = this.spawnCivilian(this.nearestBlock(x, z), 0);
    if (i < 0) return;
    const p = this.peds[i];
    p.x = p.px = x;
    p.z = p.pz = z;
    p.y = p.py = this.groundAt(x, z);
    p.armed = false;
    p.fists = true;
    p.state = 'fight';
    p.timer = 30;
    p.fireCd = 1;
  }

  /** Apply damage; handles death, crime attribution and reactions. */
  damage(i: number, amount: number, dir: THREE.Vector3, byPlayer: boolean): void {
    const p = this.peds[i];
    if (!p.active || p.state === 'dead') return;
    p.health -= amount;
    p.flinch = FLINCH;
    p.byPlayer = byPlayer;
    const pos = _v2.set(p.x, p.y + 1, p.z);
    if (p.health <= 0) {
      p.state = 'dead';
      p.deadTime = 0;
      p.yaw = Math.atan2(-dir.x, -dir.z);
      p.vx += dir.x * 2;
      p.vz += dir.z * 2;
      this.ctx.bus.emit('pedKilled', { position: pos, cop: p.role === 'cop', byPlayer, armed: p.armed });
      if (byPlayer && !p.thief) {
        this.ctx.bus.emit('crime', { type: p.role !== 'civ' ? 'copKilled' : 'pedKilled', position: pos });
        // loot is dropped as a pickup (world/Pickups listens to pedKilled)
      }
      // nearby peds panic
      for (const o of this.peds) {
        if (o !== p && o.active && o.state !== 'dead' && !o.act && Math.hypot(o.x - p.x, o.z - p.z) < 25) this.react(o, p.x, p.z);
      }
      this.ctx.audio.grunt(pos, true);
    } else {
      if (byPlayer && !p.thief) this.ctx.bus.emit('crime', { type: p.role !== 'civ' ? 'copAssault' : 'pedAssault', position: pos });
      const pl = this.ctx.player.position;
      // shot by someone else in a street gunfight: they stay in it
      if (byPlayer || !p.act) this.react(p, pl.x, pl.z);
      this.ctx.audio.grunt(pos, false);
    }
  }

  /** Ray vs pedestrian capsules. Returns the nearest hit within maxDist. */
  raycast(o: THREE.Vector3, d: THREE.Vector3, maxDist: number, _exclude = -1): { index: number; dist: number; headshot: boolean } | null {
    let best: { index: number; dist: number; headshot: boolean } | null = null;
    const r = 0.32;
    const a = d.x * d.x + d.z * d.z;
    if (a < 1e-6) return null;
    for (let i = 0; i < this.peds.length; i++) {
      const p = this.peds[i];
      if (!p.active || p.state === 'dead') continue;
      const ox = o.x - p.x, oz = o.z - p.z;
      const b = 2 * (ox * d.x + oz * d.z);
      const c = ox * ox + oz * oz - r * r;
      const disc = b * b - 4 * a * c;
      if (disc < 0) continue;
      const sq = Math.sqrt(disc);
      for (const t of [(-b - sq) / (2 * a), (-b + sq) / (2 * a)]) {
        if (t < 0 || t > maxDist || (best && t >= best.dist)) continue;
        const y = o.y + d.y * t - p.y;
        if (y < 0 || y > 1.82) continue;
        best = { index: i, dist: t, headshot: y > 1.5 };
        break;
      }
    }
    return best;
  }

  // ------------------------------------------------------------ update
  update(dt: number): void {
    const ctx = this.ctx;
    const L = ctx.layout;
    const pl = ctx.player.position;
    const wanted = ctx.wanted.stars;
    const budget = policeBudget(wanted);
    this.copsSeePlayer = false;

    // someone (a cop while you're wanted, or the driver you robbed) at your door while you're
    // stopped: after a moment they drag you out
    const pv = ctx.player.vehicle;
    if (pv && ctx.player.mode === 'driving' && !pv.cfg.heli && !pv.cfg.boat && !pv.cfg.plane) {
      this.dragT = dragStep(this.dragT, pv.speed, this.dragNear ? 0 : 99, dt);
      if (this.dragT >= DRAG_OUT_DELAY && this.dragBy) {
        this.dragT = 0;
        const car = pv;
        ctx.player.dragOut(this.dragBy.x, this.dragBy.z);
        if (this.dragBy.role === 'cop') ctx.hud.toast('Dragged out of the car by the cops!', 'warn');
        else {
          // the owner takes their car back and drives off
          this.dragBy.active = false;
          ctx.traffic.reclaim(car);
          ctx.hud.toast('The owner took their car back!', 'warn');
        }
      }
    } else this.dragT = 0;
    this.dragNear = false;
    this.dragBy = null;
    this.carDodges(dt);
    this.aimFear(dt);

    // Population management
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this.spawnTimer = this.indian ? 0.25 : 0.5;
      let civs = 0;
      for (const p of this.peds) if (p.active && p.role === 'civ') civs++;
      if (civs < this.civTarget() && !ctx.interiors.inside) {
        // choose a block 35..110 m away, preferably behind the camera
        for (let tries = 0; tries < 8; tries++) {
          const bi = Math.floor(Math.random() * L.blocks.length);
          const b = L.blocks[bi];
          const corner = Math.floor(Math.random() * 4);
          this.cornerOf(b, corner, _v);
          const d = Math.hypot(_v.x - pl.x, _v.z - pl.z);
          if (d < (this.indian ? 18 : 30) || d > (this.indian ? 85 : 110)) continue;
          this.spawnCivilian(bi, corner);
          break;
        }
      }
    }

    // Vehicles hitting pedestrians
    for (const v of ctx.vehicles.list) {
      const sp = Math.abs(v.speed);
      if (sp < 3) continue;
      _q.copy(v.currQuat).invert();
      const [hx, hy, hz] = v.cfg.halfExtents;
      const roof = v.currPos.y + hy + 0.15;
      if (v.currPos.y - hy > 1.9) continue; // flying overhead (helicopters, airborne cars)
      const reach = (hz + 1) * (hz + 1); // long vehicles (trucks) need a bigger broad-phase radius
      for (let i = 0; i < this.peds.length; i++) {
        const p = this.peds[i];
        if (!p.active || p.vy > 0 || p.hitCd > 0 || p.y > roof) continue; // above the roof = flying over it
        const dx = p.x - v.currPos.x, dz = p.z - v.currPos.z;
        if (dx * dx + dz * dz > reach) continue;
        _v.set(dx, 0, dz).applyQuaternion(_q);
        if (Math.abs(_v.x) < hx + 0.35 && Math.abs(_v.z) < hz + 0.35) {
          v.forward(_hitDir);
          const byPlayer = v.driver === 'player';
          p.hitCd = 0.6;
          if (p.state === 'dead' && p.vy === 0) {
            // running over a body: a bump for the car and more blood, no relaunch
            v.body.applyImpulse({ x: 0, y: v.cfg.mass * 0.9, z: 0 }, true);
            ctx.effects.bloodBurst(_v.set(p.x, 0.3, p.z), _hitDir, 0.4);
            ctx.effects.bloodPool(p.x, p.y, p.z, 1.2);
            if (byPlayer) ctx.cameraRig.shake(0.12);
            ctx.audio.impact(_v.set(p.x, 0.3, p.z), 0.25);
            continue;
          }
          if (p.state !== 'dead') {
            if (byPlayer && sp > 6 && !p.thief) ctx.bus.emit('crime', { type: 'hitPedWithCar', position: v.currPos });
            this.damage(i, sp * 9, _hitDir, byPlayer);
          }
          // thrown: forward with the car, up over the bonnet at speed, flipping end over end
          const side = _v.x >= 0 ? 1 : -1;
          p.vx = _hitDir.x * sp * 0.8 + (dx / 4) * 2;
          p.vz = _hitDir.z * sp * 0.8 + (dz / 4) * 2;
          p.vy = Math.min(10, 2.5 + sp * 0.28);
          p.tumbleVel = Math.min(14, 2 + sp * 0.45) * (Math.random() < 0.8 ? 1 : -1);
          p.roll = side * (0.2 + Math.random() * 0.5);
          // the car feels it a little
          v.body.applyImpulse({ x: -_hitDir.x * 70 * Math.min(sp, 20), y: 0, z: -_hitDir.z * 70 * Math.min(sp, 20) }, true);
          ctx.effects.bloodBurst(_v.set(p.x, 1.1, p.z), _hitDir, Math.min(1, sp / 20));
          if (byPlayer) ctx.cameraRig.shake(Math.min(0.35, sp * 0.015));
          ctx.audio.impact(_v.set(p.x, 1, p.z), Math.min(1, sp / 25));
        }
      }
    }

    // Keep living peds out of parked/slow cars (fast cars are handled as hits above)
    for (const v of ctx.vehicles.list) {
      if (Math.abs(v.speed) >= 3 && !v.exploded) continue;
      v.forward(_hitDir);
      const fl = Math.hypot(_hitDir.x, _hitDir.z) || 1;
      const fx = _hitDir.x / fl, fz = _hitDir.z / fl;
      const [hx, hy, hz] = v.cfg.halfExtents;
      const reach = (hz + 1) * (hz + 1);
      for (let i = 0; i < this.peds.length; i++) {
        const p = this.peds[i];
        if (!p.active || p.state === 'dead' || p.vy !== 0 || p.y > v.currPos.y + hy) continue;
        const dx = p.x - v.currPos.x, dz = p.z - v.currPos.z;
        if (dx * dx + dz * dz > reach) continue;
        if (pushOutOfBox(p.x, p.z, v.currPos.x, v.currPos.z, fx, fz, hx, hz, 0.35, _sep)) {
          p.x = _sep.x;
          p.z = _sep.z;
        }
      }
    }

    let watchers = 0;
    for (let i = 0; i < this.peds.length; i++) {
      const p = this.peds[i];
      if (!p.active) continue;
      p.px = p.x; p.pz = p.z; p.py = p.y;
      const dpl = Math.hypot(p.x - pl.x, p.z - pl.z);

      if (p.hitCd > 0) p.hitCd -= dt;
      if (p.flinch > 0) p.flinch = Math.max(0, p.flinch - dt);
      // Physics-ish knockback (airborne after hits/explosions)
      if (p.vy !== 0 || p.vx !== 0 || p.vz !== 0) {
        p.x += p.vx * dt;
        p.z += p.vz * dt;
        p.y += p.vy * dt;
        p.vy -= 20 * dt;
        if (p.y > this.groundAt(p.x, p.z) + 0.05) p.tumble += p.tumbleVel * dt;
        const groundY = this.groundAt(p.x, p.z);
        if (p.y <= groundY) {
          const hard = p.vy < -6;
          p.y = groundY;
          p.vy = 0;
          p.vx *= 0.6;
          p.vz *= 0.6;
          if (p.tumbleVel !== 0) {
            // landing: settle the flip on the nearest full turn, blood where the body lands
            p.tumbleVel = 0;
            p.tumble = p.tumble - Math.round(p.tumble / (Math.PI * 2)) * Math.PI * 2;
            if (p.state === 'dead') this.ctx.effects.bloodPool(p.x, groundY, p.z, hard ? 2.2 : 1.6);
          }
          if (Math.abs(p.vx) + Math.abs(p.vz) < 0.3) { p.vx = 0; p.vz = 0; }
        }
        this.pushOut(p);
      }
      if (p.tumbleVel === 0 && (p.tumble !== 0 || p.roll !== 0)) {
        const k = Math.min(1, dt * 8);
        p.tumble -= p.tumble * k;
        if (p.state !== 'dead') p.roll -= p.roll * k;
        if (Math.abs(p.tumble) < 0.01) p.tumble = 0;
        if (Math.abs(p.roll) < 0.01 && p.state !== 'dead') p.roll = 0;
      }

      if (p.state === 'dead') {
        p.deadTime += dt;
        if ((p.deadTime > 25 && dpl > 30) || p.deadTime > 60) p.active = false;
        continue;
      }

      // Despawn far away (cops linger while wanted)
      if (p.role === 'soldier' ? dpl > 320 : dpl > 150 && !(p.role === 'cop' && wanted > 0)) {
        p.active = false;
        continue;
      }
      if (p.role === 'soldier' && wanted === 0 && p.state === 'fight') p.state = 'idle';
      if (p.role === 'cop' && wanted === 0 && p.state === 'fight') {
        p.state = 'wander';
        p.block = this.nearestBlock(p.x, p.z);
        p.speed = 1.4;
      }

      // Witness phone call
      if (p.reportTimer > 0) {
        p.reportTimer -= dt;
        if (p.reportTimer <= 0 && ctx.wanted.stars === 0) {
          ctx.bus.emit('crime', { type: 'witnessReport', position: _v.set(p.x, 0, p.z) });
          ctx.bus.emit('toast', { text: 'A witness called the police', kind: 'warn' });
        }
      }

      p.fireCd -= dt;
      // in a conversation (T): stand still and face the player
      if (i === this.talkIndex && p.role === 'civ' && (p.state === 'wander' || p.state === 'idle')) {
        p.speed = 0;
        p.yaw = Math.atan2(pl.x - p.x, pl.z - p.z);
        if (p.vy === 0) p.y = this.groundAt(p.x, p.z);
        continue;
      }
      // directed by StreetLife: hold the pose, face the target
      if (p.act && (p.state === 'wander' || p.state === 'idle')) {
        this.updateActor(p, dt);
        if (p.vy === 0) p.y = this.groundAt(p.x, p.z);
        continue;
      }
      // street dance audience: stop, face the dancer, some dance along, the odd tip
      p.watching = false;
      if (this.show.t > 0 && p.role === 'civ' && (p.state === 'wander' || p.state === 'idle') && (p.x - this.show.x) ** 2 + (p.z - this.show.z) ** 2 < AUDIENCE_RADIUS ** 2) {
        p.watching = true;
        watchers++;
        p.speed = 0;
        p.yaw = Math.atan2(this.show.x - p.x, this.show.z - p.z);
        if (p.vy === 0) p.y = this.groundAt(p.x, p.z);
        continue;
      }
      switch (p.state) {
        case 'wander':
        case 'idle':
          if (p.role === 'soldier') this.updateGuard(p, dt);
          else this.updateWander(p, dt);
          break;
        case 'flee':
          this.updateFlee(p, dt);
          break;
        case 'fight':
          this.updateFight(p, dt, dpl, budget.accuracy, budget.lethal || p.role !== 'cop');
          break;
      }
      p.phase += dt * (p.speed > 0.1 ? 2 + p.speed * 1.1 : 0);
      if (p.vy === 0) p.y = this.groundAt(p.x, p.z);
    }
    this.updateShow(watchers, dt);
  }

  private updateShow(watchers: number, dt: number): void {
    const sh = this.show;
    if (sh.t <= 0) {
      sh.watchers = 0;
      return;
    }
    sh.t -= dt;
    sh.watchers = watchers;
    sh.peak = Math.max(sh.peak, watchers);
    if (sh.tips < MAX_TIPS && Math.random() < tipChancePerSec(watchers, this.ctx.wanted.stars) * dt) {
      sh.tips++;
      const amt = tipAmount(Math.random());
      this.ctx.player.money += amt;
      this.ctx.bus.emit('stat', { id: 'tips' });
      this.ctx.bus.emit('toast', { text: `Someone tossed you a tip: +${formatMoney(amt, this.ctx.theme.country)}`, kind: 'info' });
      this.ctx.audio.pickup('cash');
    }
  }

  private groundAt(x: number, z: number): number {
    return this.ctx.layout.blocks.some((b) => x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ) ? CURB_Y : 0;
  }

  private moveToward(p: Ped, tx: number, tz: number, speed: number, dt: number): number {
    const dx = tx - p.x, dz = tz - p.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.01) return 0;
    const step = Math.min(d, speed * dt);
    p.x += (dx / d) * step;
    p.z += (dz / d) * step;
    const target = Math.atan2(dx, dz);
    let dy = target - p.yaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    p.yaw += dy * Math.min(1, dt * 8);
    return d;
  }

  private updateWander(p: Ped, dt: number): void {
    const L = this.ctx.layout;
    if (p.state === 'idle') {
      p.speed = 0;
      p.timer -= dt;
      if (p.timer <= 0) { p.state = 'wander'; p.speed = 1.2 + Math.random() * 0.5; }
      return;
    }
    if (p.speed < 0.5) p.speed = 1.3;
    // Stop at the curb if the crossing light is red / cars nearby (simple: avoid crossing in front of fast cars)
    if (p.crossing && this.carApproaching(p, this.indian ? 7 : 20)) {
      return;
    }
    const d = this.moveToward(p, p.tx, p.tz, p.speed, dt);
    if (d < 0.3) {
      const b = L.blocks[p.block];
      if (p.crossing) {
        p.crossing = false;
      } else if (Math.random() < (this.indian ? 0.5 : 0.25)) {
        // cross to the neighbouring block at this corner
        const c = p.corner;
        const horizontal = Math.random() < 0.5;
        const nix = b.ix + (horizontal ? (c === 1 || c === 2 ? 1 : -1) : 0);
        const niz = b.iz + (!horizontal ? (c === 2 || c === 3 ? 1 : -1) : 0);
        const nb = L.blocks.findIndex((o) => o.ix === nix && o.iz === niz);
        if (nb >= 0) {
          const map = horizontal ? [1, 0, 3, 2] : [3, 2, 1, 0];
          p.block = nb;
          p.corner = map[c];
          this.cornerOf(L.blocks[nb], p.corner, _v, p.lane);
          p.tx = _v.x;
          p.tz = _v.z;
          p.crossing = true;
          return;
        }
      }
      if (Math.random() < 0.15) {
        p.state = 'idle';
        p.timer = 1 + Math.random() * 4;
      }
      p.corner = (p.corner + p.dir + 4) % 4;
      this.cornerOf(L.blocks[p.block], p.corner, _v, p.lane);
      p.tx = _v.x;
      p.tz = _v.z;
    }
  }

  /**
   * People in the player's path see (or hear) the car coming and dive left or right out of
   * the way; agile ones vault the bonnet, smash into the windscreen and roll off hurt.
   */
  private carDodges(dt: number): void {
    const ctx = this.ctx;
    const v = ctx.player.mode === 'driving' ? ctx.player.vehicle : null;
    for (const p of this.peds) if (p.dodgeT > 0) p.dodgeT -= dt;
    if (!v || v.cfg.heli || v.cfg.plane || v.cfg.boat || v.exploded) return;
    const sp = Math.abs(v.speed);
    if (sp < 4 || v.currPos.y - v.cfg.halfExtents[1] > 1.9) return;
    v.forward(_fwdC);
    const fl = Math.hypot(_fwdC.x, _fwdC.z) || 1;
    const fx = (_fwdC.x / fl) * Math.sign(v.speed), fz = (_fwdC.z / fl) * Math.sign(v.speed);
    const hw = v.cfg.halfExtents[0], hz = v.cfg.halfExtents[2];
    for (let i = 0; i < this.peds.length; i++) {
      const p = this.peds[i];
      if (!p.active || p.state === 'dead' || p.role !== 'civ' || p.vy !== 0 || p.thief) continue;
      const dx = p.x - v.currPos.x, dz = p.z - v.currPos.z;
      if (dx * dx + dz * dz > 40 * 40) continue;
      // measured from the front bumper
      const t = carThreat(v.currPos.x + fx * hz, v.currPos.z + fz * hz, fx, fz, sp, hw, p.x, p.z);
      if (t.tti === Infinity) {
        if (p.dodge === 1) p.dodge = 0;
        continue;
      }
      if (p.dodge === 0 && p.dodgeT <= 0 && t.tti < 1.1) {
        p.dodgeT = 4;
        const sees = inView(p.x, p.z, p.yaw, v.currPos.x, v.currPos.z);
        if (!noticesCar(sees, sp, Math.random())) continue;
        const move = dodgeMove(p.agile, sp, Math.random());
        if (move === 'freeze') {
          p.speed = 0;
          p.flinch = 1.2;
          continue;
        }
        if (move === 'vault') {
          p.dodge = 1;
          p.yaw = Math.atan2(v.currPos.x - p.x, v.currPos.z - p.z);
          continue;
        }
        // dive sideways, away from the car's centre line
        const ox = fz * t.side, oz = -fx * t.side;
        p.vx = ox * 6.5 + fx * 0.8;
        p.vz = oz * 6.5 + fz * 0.8;
        p.vy = 2.6;
        p.roll = t.side * 1.1;
        p.hitCd = 0.25;
        p.yaw = Math.atan2(ox, oz);
        ctx.audio.grunt(_v.set(p.x, 1, p.z), false);
        this.flee(p, v.currPos.x, v.currPos.z, 6);
        p.dodge = 2;
      } else if (p.dodge === 1 && t.tti < 0.28) {
        // up onto the bonnet, over the windscreen and off the roof, carried along by the car
        p.dodge = 2;
        const lv = v.body.linvel();
        p.vx = lv.x * 0.85;
        p.vz = lv.z * 0.85;
        p.vy = 6.8;
        p.tumbleVel = 7 * (Math.random() < 0.5 ? 1 : -1);
        p.roll = (Math.random() - 0.5) * 0.6;
        p.hitCd = 1.4;
        const byPlayer = v.driver === 'player';
        // the windscreen takes it
        if (!v.cfg.bike && v.glassBroken < 4) {
          v.glassBroken++;
          _v.set(p.x, v.currPos.y + v.cfg.halfExtents[1], p.z);
          ctx.effects.glass(_v, _fwdC);
          ctx.audio.glass(_v);
        }
        ctx.audio.impact(_v.set(p.x, 1, p.z), Math.min(1, sp / 25));
        ctx.cameraRig.shake(0.18);
        v.body.applyImpulse({ x: -fx * 40 * sp, y: 0, z: -fz * 40 * sp }, true);
        this.damage(i, vaultDamage(sp), _fwdC, byPlayer);
        if (byPlayer && (p.state as string) !== 'dead') ctx.bus.emit('crime', { type: 'hitPedWithCar', position: v.currPos });
      }
    }
  }

  /**
   * Pointing a gun at people: those who can see you (facing you, close enough) panic; armed
   * tough guys pull their own; cops who see it come for you. Backs turned: nobody notices.
   */
  private aimFear(dt: number): void {
    const ctx = this.ctx;
    this.aimT -= dt;
    if (this.aimT > 0) return;
    this.aimT = 0.15;
    const pl = ctx.player;
    if (pl.mode !== 'onFoot' || !pl.aiming || ctx.combat.melee || ctx.paused) return;
    const yaw = ctx.cameraRig.yaw;
    const ax = Math.sin(yaw), az = Math.cos(yaw);
    const sx = pl.position.x, sz = pl.position.z;
    for (const p of this.peds) {
      if (!p.active || p.state === 'dead' || p.state === 'fight') continue;
      if (!aimedAt(sx, sz, ax, az, p.x, p.z)) continue;
      if (!inView(p.x, p.z, p.yaw, sx, sz)) continue;
      if (p.role === 'cop') {
        p.state = 'fight';
        p.timer = 15;
        ctx.bus.emit('crime', { type: 'pedAssault', position: pl.position });
        continue;
      }
      if (p.role !== 'civ' || p.state === 'flee') continue;
      if (p.armed && p.brave && Math.random() < 0.6) {
        p.state = 'fight';
        p.timer = 12;
        p.fireCd = 0.5 + Math.random() * 0.6;
        continue;
      }
      p.flinch = 0.8;
      ctx.audio.grunt(_v.set(p.x, 1.4, p.z), false);
      this.flee(p, sx, sz, 8);
      if (p.reportTimer < 0 && Math.random() < 0.35) p.reportTimer = 4 + Math.random() * 4;
    }
  }

  private carApproaching(p: Ped, range = 20): boolean {
    for (const v of this.ctx.vehicles.list) {
      if (Math.abs(v.speed) < 3) continue;
      const dx = p.x - v.currPos.x, dz = p.z - v.currPos.z;
      if (dx * dx + dz * dz > range * range) continue;
      v.forward(_v);
      if (dx * _v.x + dz * _v.z > 0) return true; // car is heading toward us
    }
    return false;
  }

  private updateFlee(p: Ped, dt: number): void {
    p.timer -= dt;
    if (p.timer <= 0) {
      p.state = 'wander';
      p.speed = 1.4;
      p.block = this.nearestBlock(p.x, p.z);
      p.corner = Math.floor(Math.random() * 4);
      this.cornerOf(this.ctx.layout.blocks[p.block], p.corner, _v, p.lane);
      p.tx = _v.x;
      p.tz = _v.z;
      return;
    }
    let ax = p.x - p.threatX, az = p.z - p.threatZ;
    const len = Math.hypot(ax, az) || 1;
    ax /= len; az /= len;
    // out in the road: head for the nearest pavement first (people run for the kerb, not
    // down the middle of the traffic lane)
    if (this.groundAt(p.x, p.z) === 0) {
      const b = this.ctx.layout.blocks[this.nearestBlock(p.x, p.z)];
      const cx = Math.max(b.minX + 0.6, Math.min(b.maxX - 0.6, p.x)) - p.x;
      const cz = Math.max(b.minZ + 0.6, Math.min(b.maxZ - 0.6, p.z)) - p.z;
      const cl = Math.hypot(cx, cz);
      if (cl > 0.05) {
        ax = ax * 0.35 + (cx / cl) * 0.65;
        az = az * 0.35 + (cz / cl) * 0.65;
        const n = Math.hypot(ax, az) || 1;
        ax /= n; az /= n;
      }
    }
    // steer around buildings by trying rotated directions
    const L = this.ctx.layout;
    const look = 1.2;
    let ok = false;
    for (const ang of [0, 0.7, -0.7, 1.4, -1.4, 2.2, -2.2]) {
      const cx = ax * Math.cos(ang) - az * Math.sin(ang);
      const cz = ax * Math.sin(ang) + az * Math.cos(ang);
      const nx = p.x + cx * look, nz = p.z + cz * look;
      if (Math.abs(nx) > L.half + 40 || Math.abs(nz) > L.half + 8 || insideBuilding(L, nx, nz, 0.4)) continue;
      this.moveToward(p, p.x + cx, p.z + cz, p.speed, dt);
      ok = true;
      break;
    }
    if (!ok) p.speed = 0;
    this.pushOut(p);
  }

  private updateFight(p: Ped, dt: number, dpl: number, accuracy: number, lethal: boolean): void {
    const ctx = this.ctx;
    const pl = ctx.player;
    if (pl.mode === 'dead' || ctx.interiors.inside) {
      p.speed = 0;
      if (p.role === 'civ') p.state = 'wander';
      return;
    }
    if (p.role === 'civ') {
      p.timer -= dt;
      if (p.timer <= 0 || dpl > 50) {
        p.state = 'wander';
        p.punchT = 0;
        return;
      }
    }
    if (!p.armed) {
      this.updateBrawl(p, dt, dpl);
      return;
    }
    // line of sight check, throttled
    p.losTimer -= dt;
    if (p.losTimer <= 0) {
      p.losTimer = 0.35 + Math.random() * 0.2;
      const pp = pl.position;
      _v.set(pp.x - p.x, pp.y + 1.2 - (p.y + 1.5), pp.z - p.z);
      const dist = _v.length();
      _v.divideScalar(dist);
      const hit = ctx.physics.castRay(p.x, p.y + 1.5, p.z, _v.x, _v.y, _v.z, dist, groups(G.ALL, G.STATIC), undefined);
      p.hasLos = hit < 0 && dist < 70;
    }
    if (p.role !== 'civ' && p.hasLos && dpl < 50) this.copsSeePlayer = true;
    // cops close in on a stopped car to pull you out (instead of shooting it up)
    if (p.role === 'cop' && pl.inVehicle && dpl < 24 && this.approachCar(p, dt)) return;
    const pp = pl.position;
    const target = Math.atan2(pp.x - p.x, pp.z - p.z);
    const range = p.role === 'soldier' ? 26 : p.role === 'cop' ? 18 : 12;
    if (dpl > range || !p.hasLos) {
      p.speed = p.role === 'civ' ? 4 : 5.2;
      this.moveToward(p, pp.x, pp.z, p.speed, dt);
      this.pushOut(p);
    } else {
      p.speed = 0;
      let dy = target - p.yaw;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      p.yaw += dy * Math.min(1, dt * 10);
    }
    const canShoot = p.hasLos && dpl < 45 && (lethal || dpl < 8) && Math.abs(Math.atan2(Math.sin(target - p.yaw), Math.cos(target - p.yaw))) < 0.5;
    if (canShoot && p.fireCd <= 0) {
      const soldier = p.role === 'soldier';
      p.fireCd = (soldier ? 0.45 : p.role === 'cop' ? 0.9 : 1.3) + Math.random() * (soldier ? 0.35 : 0.8);
      _muzzle.set(p.x + Math.sin(p.yaw) * 0.55 - Math.cos(p.yaw) * 0.3, p.y + 1.38, p.z + Math.cos(p.yaw) * 0.55 + Math.sin(p.yaw) * 0.3);
      const acc = soldier ? Math.max(0.22, accuracy + 0.06) : p.role === 'cop' ? Math.max(0.12, accuracy) : 0.15;
      ctx.combat.npcShoot(_muzzle, acc, soldier ? 10 : p.role === 'cop' ? 9 : 7, soldier ? 'rifle' : 'pistol');
    }
  }

  /** Unarmed fighter: walk up to the player and throw punches (blocking takes most of the sting out). */
  private updateBrawl(p: Ped, dt: number, dpl: number): void {
    const ctx = this.ctx;
    const pl = ctx.player;
    const pp = pl.position;
    const target = Math.atan2(pp.x - p.x, pp.z - p.z);
    let dy = Math.atan2(Math.sin(target - p.yaw), Math.cos(target - p.yaw));
    if (p.punchT > 0) {
      p.speed = 0;
      p.yaw += dy * Math.min(1, dt * 8);
      p.punchT += dt;
      if (!p.punchHit && p.punchT >= NPC_PUNCH.windup) {
        p.punchHit = true;
        dy = Math.atan2(Math.sin(target - p.yaw), Math.cos(target - p.yaw));
        if (!pl.inVehicle && dpl < NPC_PUNCH.range + 0.2 && Math.abs(dy) < 0.9 && Math.abs(pp.y - p.y) < 1.2) {
          const blocking = ctx.combat.blocking;
          pl.damage(blockedDamage(NPC_PUNCH.damage, blocking), false, p);
          _v.set(pp.x - p.x, 0, pp.z - p.z).normalize();
          if (!blocking) pl.knockback(_v, NPC_PUNCH.knockback);
          ctx.audio.punch(_v2.set(pp.x, pp.y + 1.5, pp.z), false);
          ctx.cameraRig.shake(blocking ? 0.05 : 0.18);
          ctx.bus.emit('hit', { point: _v2, target: 'player', damage: NPC_PUNCH.damage, byPlayer: false });
        }
      }
      if (p.punchT >= PUNCH_TOTAL) p.punchT = 0;
      return;
    }
    if (pl.inVehicle) {
      if (p.flinch <= 0 && this.approachCar(p, dt)) return;
      p.speed = 0;
      p.yaw += dy * Math.min(1, dt * 6);
      return;
    }
    if (dpl > 1.15 && p.flinch <= 0) {
      p.speed = dpl > 4 ? 4.4 : 2;
      this.moveToward(p, pp.x, pp.z, p.speed, dt);
      this.pushOut(p);
    } else {
      p.speed = 0;
      p.yaw += dy * Math.min(1, dt * 8);
    }
    if (dpl < NPC_PUNCH.range && p.fireCd <= 0 && p.flinch <= 0 && p.vy === 0 && Math.abs(dy) < 0.6) {
      p.punchT = 1e-4;
      p.punchHit = false;
      p.punchMove = p.punchMove === 0 ? 1 : 0;
      p.fireCd = NPC_PUNCH.cooldown + Math.random() * 0.6;
      ctx.audio.whoosh(_v.set(p.x, p.y + 1.4, p.z), false);
    }
  }

  /** Soldier on guard: walk back to the post, then stand facing out (and glance around). */
  private updateGuard(p: Ped, dt: number): void {
    const d = Math.hypot(p.postX - p.x, p.postZ - p.z);
    if (d > 0.4) {
      p.speed = 1.6;
      this.moveToward(p, p.postX, p.postZ, p.speed, dt);
      this.pushOut(p);
      return;
    }
    p.speed = 0;
    const look = p.postYaw + Math.sin(this.time * 0.3 + p.seed) * 0.6;
    const dy = Math.atan2(Math.sin(look - p.yaw), Math.cos(look - p.yaw));
    p.yaw += dy * Math.min(1, dt * 2);
  }

  /** Keep peds out of building footprints. */
  private pushOut(p: Ped): void {
    for (const o of this.obstacles) {
      const ox = o.w / 2 + 0.31 - Math.abs(p.x - o.x);
      const oz = o.d / 2 + 0.31 - Math.abs(p.z - o.z);
      if (ox <= 0 || oz <= 0) continue;
      if (ox < oz) p.x += Math.sign(p.x - o.x || 1) * ox;
      else p.z += Math.sign(p.z - o.z || 1) * oz;
    }
    const lot = insideBuilding(this.ctx.layout, p.x, p.z, 0.3);
    if (!lot) return;
    const dxl = p.x - lot.x, dzl = p.z - lot.z;
    const ox = lot.w / 2 + 0.31 - Math.abs(dxl);
    const oz = lot.d / 2 + 0.31 - Math.abs(dzl);
    if (ox < oz) p.x += Math.sign(dxl) * ox;
    else p.z += Math.sign(dzl) * oz;
  }

  // ------------------------------------------------------------ render
  render(alpha: number, dt = 1 / 60): void {
    const cam = this.ctx.camera;
    const camPos = cam.position;
    this.time += dt;
    const viewDist = this.skinned ? 90 : PED_VIEW;
    // only peds that are near AND on screen are drawn: they're packed into the first slots of
    // each instanced part (with their colours), and the meshes draw just that many
    cam.updateMatrixWorld();
    _pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_pm);
    if (this.nearPool.length) this.assignNear(camPos);
    let k = 0;
    _hk[0] = _hk[1] = 0;
    for (const ek of EXTRA_KINDS) _ek[ek] = 0;
    for (let i = 0; i < this.peds.length; i++) {
      const p = this.peds[i];
      let show = p.active && (p.x - camPos.x) ** 2 + (p.z - camPos.z) ** 2 <= viewDist * viewDist;
      // (High: a little wider, so a shadow doesn't vanish before its owner is out of the picture)
      if (show) show = _frustum.intersectsSphere(_sphere.set(_v.set(p.x, p.y + 0.9, p.z), this.skinned ? 4 : 1.4));
      if (this.skinned && p.visual) p.visual.root.visible = show;
      if (!show) continue;
      const x = p.px + (p.x - p.px) * alpha;
      const z = p.pz + (p.z - p.pz) * alpha;
      const y = p.py + (p.y - p.py) * alpha;
      const lying = p.state === 'dead' ? Math.min(1, p.deadTime * 4) : 0;
      const act = p.act && (p.state === 'wander' || p.state === 'idle') ? p.act : null;
      const aiming = (p.state === 'fight' && p.speed === 0 && p.armed) || act === 'aim';
      const brawl = ((p.state === 'fight' && !p.armed) || act === 'punch') && !lying;
      const panic = p.state === 'flee' && p.role === 'civ' && Math.sin(p.phase * 0.1) > 0.3;
      const vis: CharacterVisual | null = this.skinned ? p.visual : this.nearPool.length && this.nearSlot[i] >= 0 ? this.nearPool[this.nearSlot[i]].v : null;
      if (vis) {
        vis.gunVisible = (p.armed && p.state === 'fight') || act === 'aim';
        // full-body clips: punches in a brawl, talking with you, the odd chat while standing about
        vis.setPose?.(brawl && p.punchT > 0 ? 'punch' : act === 'handsUp' ? 'handsUp' : act === 'sit' ? 'sit' : act === 'ask' ? 'talk' : p.watching ? (i % 2 ? 'dance' : 'talk') : i === this.talkIndex ? 'talk' : p.state === 'idle' && p.role === 'civ' && i % 3 === 0 ? 'talk' : 'none');
        vis.update(x, act === 'sit' ? y - SIT_DROP : y, z, p.yaw, p.phase, lying ? 0 : p.speed, aiming, 0, lying, dt);
        continue;
      }
      baseMatrix(this.base, x, y, z, p.yaw, lying, p.tumble, p.roll);
      computePose(this.pose, { phase: p.phase, speed: lying ? 0 : p.speed, aiming: aiming && !lying, aimPitch: 0, time: this.time + i * 1.7, panic, rifle: p.role === 'soldier' });
      if (act === 'handsUp' || act === 'sit' || act === 'ask') applyActPose(this.pose, act, this.time + i);
      if (p.watching && i % 2 && !lying) applyDancePose(this.pose, this.time + i * 0.37, i >> 1);
      if (brawl) applyMeleePose(this.pose, 'fists', p.punchMove, p.punchT > 0 ? Math.min(1, p.punchT / PUNCH_TOTAL) : -1, NPC_PUNCH.windup / PUNCH_TOTAL, false, p.speed > 0.2);
      if (p.flinch > 0 && !lying) applyFlinch(this.pose, p.flinch / FLINCH);
      this.rig.evaluate(this.base, this.pose, p.app, this.mats);
      for (const part of PARTS) {
        if (part === 'hair') continue;
        const m = this.meshes[part];
        m.setMatrixAt(k, this.mats[part]);
        m.setColorAt(k, _c.setHex(p.app[PART_COLOR[part]]));
      }
      const hs = p.app.hairStyle;
      if (hs !== 2) {
        const hm = this.hairMeshes[hs];
        hm.setMatrixAt(_hk[hs], this.mats.hair);
        hm.setColorAt(_hk[hs], _c.setHex(p.app.hair));
        _hk[hs]++;
      }
      const extras = p.app.extras;
      if (extras && this.extraMat) {
        for (let e = 0; e < extras.length; e++) {
          const ex = extras[e];
          const em = this.extraMeshes[ex.kind]!;
          const n = _ek[ex.kind]++;
          em.setMatrixAt(n, this.mats[EXTRA_PART[ex.kind]]);
          em.setColorAt(n, _c.setHex(ex.color));
        }
      }
      k++;
    }
    if (!this.skinned) {
      for (const part of PARTS) {
        if (part === 'hair') continue;
        const m = this.meshes[part];
        m.count = k;
        m.visible = k > 0; // an empty batch still costs a draw call
        m.instanceMatrix.needsUpdate = true;
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
      }
      for (let h = 0; h < this.hairMeshes.length; h++) {
        const hm = this.hairMeshes[h];
        hm.count = _hk[h];
        hm.visible = hm.count > 0;
        hm.instanceMatrix.needsUpdate = true;
        if (hm.instanceColor) hm.instanceColor.needsUpdate = true;
      }
      for (const ek of EXTRA_KINDS) {
        const em = this.extraMeshes[ek];
        if (!em) continue;
        em.count = _ek[ek];
        em.visible = em.count > 0;
        em.instanceMatrix.needsUpdate = true;
        if (em.instanceColor) em.instanceColor.needsUpdate = true;
      }
    }
    this.drawn = k;
  }

  /**
   * Low / Medium: hand the pooled skinned models to the nearest on-screen people (matching
   * body), take them back from anyone who drifted out of range. Render only.
   */
  private assignNear(camPos: THREE.Vector3): void {
    const n = this.peds.length;
    const lim = (NEAR_RANGE + NEAR_HOLD) ** 2;
    for (let i = 0; i < n; i++) {
      const p = this.peds[i];
      this.nearHolding[i] = this.nearSlot[i] >= 0;
      this.nearChosen[i] = 0;
      const d2 = (p.x - camPos.x) ** 2 + (p.z - camPos.z) ** 2;
      this.nearDist[i] = p.active && d2 <= lim && _frustum.intersectsSphere(_sphere.set(_v.set(p.x, p.y + 0.9, p.z), 1.4)) ? Math.sqrt(d2) : Infinity;
    }
    const m = pickNear(this.nearDist, this.nearHolding, n, this.nearPool.length, this.nearOut);
    for (let j = 0; j < m; j++) this.nearChosen[this.nearOut[j]] = 1;
    // release
    for (let s = 0; s < this.nearPool.length; s++) {
      const e = this.nearPool[s];
      if (e.owner >= 0 && (!this.nearChosen[e.owner] || this.peds[e.owner].app !== e.app)) {
        this.nearSlot[e.owner] = -1;
        e.owner = -1;
        e.v.root.visible = false;
      }
    }
    // assign
    for (let j = 0; j < m; j++) {
      const i = this.nearOut[j];
      if (this.nearSlot[i] >= 0) continue;
      const p = this.peds[i];
      const female = isWoman(p.app);
      let slot = -1;
      for (let s = 0; s < this.nearPool.length; s++) {
        const e = this.nearPool[s];
        if (e.owner < 0 && e.v.female === female) { slot = s; break; }
      }
      if (slot < 0) continue; // no free body of the right kind: stays an instanced human
      const e = this.nearPool[slot];
      e.owner = i;
      e.app = p.app;
      e.v.retint(p.app);
      e.v.root.visible = true;
      this.nearSlot[i] = slot;
    }
  }

  dispose(): void {
    for (const o of this.offs) o();
    for (const e of this.nearPool) {
      this.ctx.scene.remove(e.v.root);
      e.v.dispose();
    }
    this.nearPool.length = 0;
    for (const part of PARTS) if (this.meshes[part]) this.ctx.scene.remove(this.meshes[part]);
    for (const hm of this.hairMeshes) this.ctx.scene.remove(hm);
    for (const em of Object.values(this.extraMeshes)) if (em) this.ctx.scene.remove(em);
    this.extraMat?.dispose();
    for (const p of this.peds) {
      if (!p.visual) continue;
      this.ctx.scene.remove(p.visual.root);
      p.visual.dispose();
    }
    for (const v of this.spares) {
      this.ctx.scene.remove(v.root);
      v.dispose();
    }
    this.spares.length = 0;
    this.material.dispose();
  }
}
