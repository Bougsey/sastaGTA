import { animalModel } from '../vehicles/vehicleModels';
import { loadProfile } from '../progress/profileStore';
import { safeStorage } from '../core/Settings';
import { fleeFrom, honkReaches } from './animalLogic';
import { BITE_COOLDOWN, BITE_DAMAGE, BITE_REACH, LOST_DIST, PET_REACH, petMove, petName, THREAT_RADIUS } from './petLogic';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GameContext } from '../core/GameContext';
import { blockAt } from '../world/CityGen';
import { animalBudget, animalStep, createAnimal, knockDown, loungeChance, preferredHaunt, SPECIES, SPECIES_DEF, type Animal, type AnimalEvent, type Senses, type Species } from './animalLogic';
import type { SpotKind, StreetSpot } from '../world/india/streetLife';
import { bark, meow, moo, squeak } from '../audio/ambientSounds';

/**
 * Stray animals (dogs in packs, cats, rats at night, cows): spawning around the player,
 * car hits (knocked away, not a crime; a cow stops the car), reactions to gunshots, and
 * instanced procedural meshes with a cheap walk cycle. Behaviour is in animalLogic.ts.
 * Counts come from theme.animals (the US-like city keeps a few dogs, cats and rats).
 */

interface Stray extends Animal {
  active: boolean;
  y: number;
  px: number; pz: number; py: number; pyaw: number;
  vx: number; vy: number; vz: number;
  tumble: number;
  phase: number;
  color: number;
  hitCd: number;
}

interface PartDef { geo: THREE.BufferGeometry; x: number; y: number; z: number; leg?: boolean; tail?: boolean }
interface Body { parts: PartDef[]; meshes: THREE.InstancedMesh[]; colors: number[]; cap: number }

const CURB_Y = 0.18;
/** how far the body drops when an animal lies down */
const LIE_DROP: Record<Species, number> = { dog: 0.3, cat: 0.14, rat: 0, cow: 0.55 };
const VIEW = 95;
const CAPS: Record<Species, number> = { dog: 36, cat: 18, rat: 18, cow: 10 };
const COLORS: Record<Species, number[]> = {
  dog: [0xb08850, 0x8a6a3a, 0x3a2a1a, 0xd8c8a8, 0x6b4a2a, 0xc9a070, 0xe8dcc0, 0x1e1a16, 0xa0703a],
  cat: [0x9a7a5a, 0x2a2a2a, 0xd8a060, 0xe8e0d0, 0x6a6a6a],
  rat: [0x5a5048, 0x4a4038, 0x6a5e52],
  // instance tint over the baked black patches: mostly black-and-white, a few brown or cream
  cow: [0xffffff, 0xffffff, 0xffffff, 0xf4f0ea, 0xffffff, 0x9a6a44, 0xc89a6a, 0xe8e0d0],
};

const _m = new THREE.Matrix4();
const _base = new THREE.Matrix4();
const _local = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _v = new THREE.Vector3();
const _f = new THREE.Vector3();
const _one = new THREE.Vector3(1, 1, 1);
const _c = new THREE.Color();
const _zero = new THREE.Matrix4().makeScale(0, 0, 0);
const _frustum = new THREE.Frustum();
const _pm = new THREE.Matrix4();
const _sphere = new THREE.Sphere();

const box = (w: number, h: number, l: number, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, l).translate(x, y, z).toNonIndexed();
const leg = (w: number, len: number) => new THREE.BoxGeometry(w, len, w).translate(0, -len / 2, 0);
/** a subdivided box (so painted vertex colours have enough vertices to form patches) */
const segBox = (w: number, h: number, l: number, sx: number, sy: number, sz: number, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, l, sx, sy, sz).translate(x, y, z).toNonIndexed();
/** Bakes a grey level per vertex into a colour attribute (multiplied by the instance colour). */
function paint(geo: THREE.BufferGeometry, f: (x: number, y: number, z: number) => number): THREE.BufferGeometry {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const v = f(pos.getX(i), pos.getY(i), pos.getZ(i));
    col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = v;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

/** body / head / leg / tail from a Blender-made .glb (assets3d/animals/<kind>.glb), when loaded */
function modelParts(kind: Species, head: [number, number, number], legs: [number, number][], legY: number, bodyY: number, tail: [number, number, number]): PartDef[] | null {
  const m = animalModel(kind);
  if (!m || !m.get('body') || !m.get('head') || !m.get('leg') || !m.get('tail')) return null;
  return [
    { geo: m.get('body')!, x: 0, y: bodyY, z: 0 },
    { geo: m.get('head')!, x: head[0], y: head[1], z: head[2] },
    ...legs.map(([x, z]) => ({ geo: m.get('leg')!, x, y: legY, z, leg: true })),
    { geo: m.get('tail')!, x: tail[0], y: tail[1], z: tail[2], tail: true },
  ];
}

function bodyDefs(kind: Species): PartDef[] {
  if (kind === 'dog') {
    const d = modelParts('dog', [0, 0.66, 0.38], [[0.09, 0.22], [-0.09, 0.22], [0.09, -0.22], [-0.09, -0.22]], 0.43, 0.5, [0, 0.6, -0.32]);
    if (d) return d;
  } else if (kind === 'rat') {
    const m = animalModel('rat');
    if (m?.get('body') && m.get('tail')) return [
      { geo: m.get('body')!, x: 0, y: 0.05, z: 0 },
      { geo: m.get('tail')!, x: 0, y: 0.04, z: -0.08, tail: true },
    ];
  } else if (kind === 'cat') {
    const c = modelParts('cat', [0, 0.35, 0.25], [[0.05, 0.13], [-0.05, 0.13], [0.05, -0.13], [-0.05, -0.13]], 0.22, 0.27, [0, 0.3, -0.19]);
    if (c) return c;
  }
  switch (kind) {
    case 'dog': return [
      { geo: mergeGeometries([box(0.26, 0.26, 0.62), box(0.22, 0.12, 0.2, 0, 0.12, 0.3)])!, x: 0, y: 0.5, z: 0 },
      { geo: mergeGeometries([box(0.2, 0.2, 0.22), box(0.12, 0.1, 0.14, 0, -0.04, 0.16), box(0.05, 0.08, 0.04, 0.07, 0.13, -0.04), box(0.05, 0.08, 0.04, -0.07, 0.13, -0.04)])!, x: 0, y: 0.66, z: 0.38 },
      ...[[0.09, 0.22], [-0.09, 0.22], [0.09, -0.22], [-0.09, -0.22]].map(([x, z]) => ({ geo: leg(0.07, 0.42), x, y: 0.43, z, leg: true })),
      { geo: box(0.04, 0.04, 0.3, 0, 0, -0.15), x: 0, y: 0.58, z: -0.3, tail: true },
    ];
    case 'cat': return [
      { geo: box(0.14, 0.14, 0.38), x: 0, y: 0.27, z: 0 },
      { geo: mergeGeometries([box(0.13, 0.12, 0.12), box(0.035, 0.05, 0.02, 0.04, 0.08, -0.02), box(0.035, 0.05, 0.02, -0.04, 0.08, -0.02)])!, x: 0, y: 0.35, z: 0.24 },
      ...[[0.05, 0.13], [-0.05, 0.13], [0.05, -0.13], [-0.05, -0.13]].map(([x, z]) => ({ geo: leg(0.04, 0.22), x, y: 0.22, z, leg: true })),
      { geo: box(0.03, 0.03, 0.32, 0, 0, -0.16), x: 0, y: 0.32, z: -0.18, tail: true },
    ];
    case 'rat': return [
      { geo: mergeGeometries([box(0.08, 0.07, 0.18), new THREE.ConeGeometry(0.035, 0.09, 6).rotateX(Math.PI / 2).translate(0, 0, 0.13).toNonIndexed()])!, x: 0, y: 0.06, z: 0 },
      { geo: box(0.012, 0.012, 0.22, 0, 0, -0.11), x: 0, y: 0.05, z: -0.09, tail: true },
    ];
    case 'cow': {
      // the Blender-made cow (public/assets3d/animals/cow.glb), when it has loaded
      const cm = animalModel('cow');
      if (cm && cm.get('body') && cm.get('head') && cm.get('leg') && cm.get('tail')) {
        return [
          { geo: cm.get('body')!, x: 0, y: 1.12, z: 0 },
          { geo: cm.get('head')!, x: 0, y: 1.46, z: 0.96 },
          ...[[0.2, 0.6], [-0.2, 0.6], [0.2, -0.64], [-0.2, -0.64]].map(([x, z]) => ({ geo: cm.get('leg')!, x, y: 0.86, z, leg: true })),
          { geo: cm.get('tail')!, x: 0, y: 1.42, z: -0.86, tail: true },
        ];
      }
      // An Indian street cow (zebu): deep body with black-and-white patches (vertex colours,
      // tinted by the instance colour), a hump over the shoulders, a dewlap, a long narrow face
      // with a pale muzzle, horns curving up and out, floppy ears, thin legs with dark hooves,
      // a long tail with a dark tuft.
      const patches = (x: number, y: number, z: number): number => {
        const s = Math.sin(x * 7.3 + 1.1) * Math.sin(y * 6.1 + z * 4.7) + Math.sin(z * 5.3 - x * 2.9 + 0.6) * 0.8;
        return s > 0.35 ? 0.09 : 1;
      };
      const body = paint(mergeGeometries([
        segBox(0.64, 0.74, 1.7, 4, 4, 10),
        segBox(0.36, 0.3, 0.36, 2, 2, 2, 0, 0.47, 0.55), // hump
        segBox(0.14, 0.34, 0.46, 1, 2, 2, 0, -0.42, 0.62), // dewlap
      ])!, (x, y, z) => (y > 0.3 && z > 0.35 ? 0.92 : patches(x, y, z)));
      const head = paint(mergeGeometries([
        segBox(0.22, 0.24, 0.28, 2, 2, 2, 0, 0, 0.05), // neck end / poll
        segBox(0.2, 0.22, 0.42, 2, 2, 3, 0, -0.1, 0.32).rotateX(0.55), // long face, angled down
        segBox(0.17, 0.14, 0.12, 1, 1, 1, 0, -0.33, 0.5), // muzzle
        new THREE.ConeGeometry(0.04, 0.32, 5).rotateZ(-0.7).translate(0.15, 0.2, -0.02).toNonIndexed(), // horns
        new THREE.ConeGeometry(0.04, 0.32, 5).rotateZ(0.7).translate(-0.15, 0.2, -0.02).toNonIndexed(),
        segBox(0.18, 0.05, 0.09, 1, 1, 1, 0.19, 0.02, 0.06).rotateZ(-0.3), // ears
        segBox(0.18, 0.05, 0.09, 1, 1, 1, -0.19, 0.02, 0.06).rotateZ(0.3),
      ].map((g) => g.index ? g.toNonIndexed() : g))!, (x, y, z) => (y > 0.1 && Math.abs(x) > 0.08 && z < 0.1 ? 0.75 : z > 0.42 && y < -0.24 ? 0.6 : Math.abs(x) < 0.05 && z > 0.2 && y > -0.2 ? 1 : patches(x * 2, y, z + 3) < 0.5 ? 0.12 : 1));
      const cowLeg = paint(leg(0.1, 0.86).toNonIndexed(), (_x, y) => (y < -0.74 ? 0.1 : 1));
      const tail = paint(mergeGeometries([box(0.035, 0.72, 0.035, 0, -0.36, 0), box(0.08, 0.16, 0.08, 0, -0.76, 0)])!, (_x, y) => (y < -0.66 ? 0.1 : 1));
      return [
        { geo: body, x: 0, y: 1.12, z: 0 },
        { geo: head, x: 0, y: 1.42, z: 0.9 },
        ...[[0.2, 0.62], [-0.2, 0.62], [0.2, -0.64], [-0.2, -0.64]].map(([x, z]) => ({ geo: cowLeg, x, y: 0.86, z, leg: true })),
        { geo: tail, x: 0, y: 1.4, z: -0.85, tail: true },
      ];
    }
  }
}

export class Animals {
  /** the adopted dog's index in `list` (-1 = none) */
  pet = -1;
  petLabel = '';
  /** HUD prompt (pet a dog) */
  prompt = '';
  private biteCd = 0;
  private barkCd = 0;
  readonly list: Stray[] = [];
  private bodies = {} as Record<Species, Body>;
  private material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, vertexColors: true });
  private budget: Record<Species, number>;
  private senses: Senses = { playerX: 0, playerZ: 0, playerSpeed: 0, carDist: Infinity, carX: 0, carZ: 0, noiseX: 0, noiseZ: 0, noiseAge: 99, leaderX: 0, leaderZ: 0 };
  private noiseT = -99;
  private spawnTimer = 0;
  private offs: (() => void)[] = [];
  private time = 0;
  /** debug: spawned on request, kept until far away even over the budget */
  enabled = true;
  /** Indian cities: strays spawn where they live (ledges, stalls, garbage, under cars) and some doze */
  private indian: boolean;
  private seeded = false;
  private spotCache = new Map<SpotKind, StreetSpot[]>();
  private spotsOf(kind: SpotKind): StreetSpot[] {
    let l = this.spotCache.get(kind);
    if (!l) {
      l = (this.ctx.city.india?.spots ?? []).filter((s) => s.kind === kind);
      this.spotCache.set(kind, l);
    }
    return l;
  }

  constructor(private ctx: GameContext) {
    const th = ctx.theme;
    this.budget = animalBudget(th?.animals ?? { dog: 2, cat: 1, rat: 1, cow: 0 }, ctx.layout.size);
    this.indian = th?.country === 'india';
    for (const k of SPECIES) {
      const parts = bodyDefs(k);
      const meshes = parts.map((p) => {
        if (!p.geo.attributes.color) paint(p.geo, () => 1);
        p.geo.computeVertexNormals();
        const mesh = new THREE.InstancedMesh(p.geo, this.material, CAPS[k]);
        mesh.castShadow = k === 'cow' || k === 'dog';
        mesh.frustumCulled = false;
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        for (let i = 0; i < mesh.count; i++) {
          mesh.setMatrixAt(i, _zero);
          mesh.setColorAt(i, _c.setHex(0xffffff));
        }
        mesh.count = 0;
        ctx.scene.add(mesh);
        return mesh;
      });
      this.bodies[k] = { parts, meshes, colors: COLORS[k], cap: CAPS[k] };
    }
    const total = SPECIES.reduce((a, k) => a + CAPS[k], 0);
    for (let i = 0; i < total; i++) this.list.push(this.blank());
    this.offs.push(
      ctx.bus.on('shot', (e) => this.onNoise(e.origin.x, e.origin.z)),
      ctx.bus.on('explosion', (e) => this.onNoise(e.position.x, e.position.z)),
    );
  }

  private blank(): Stray {
    return { ...createAnimal('dog', 0, 0), active: false, y: 0, px: 0, pz: 0, py: 0, pyaw: 0, vx: 0, vy: 0, vz: 0, tumble: 0, phase: 0, color: 0xffffff, hitCd: 0 };
  }

  private onNoise(x: number, z: number): void {
    this.senses.noiseX = x;
    this.senses.noiseZ = z;
    this.noiseT = this.ctx.time;
  }

  private groundAt(x: number, z: number): number {
    return blockAt(this.ctx.layout, x, z) ? CURB_Y : 0;
  }

  private countOf(k: Species): number {
    let n = 0;
    for (const a of this.list) if (a.active && a.kind === k) n++;
    return n;
  }

  /** Spawn one animal (returns its index, or -1 when the species is full). */
  spawn(kind: Species, x: number, z: number, leader = -1): number {
    if (this.countOf(kind) >= CAPS[kind]) return -1;
    const i = this.list.findIndex((a) => !a.active);
    if (i < 0) return -1;
    const a = this.list[i];
    Object.assign(a, createAnimal(kind, x, z, leader));
    a.active = true;
    a.y = a.py = this.groundAt(x, z);
    a.px = x; a.pz = z;
    a.yaw = a.pyaw = Math.random() * Math.PI * 2;
    a.vx = a.vy = a.vz = 0;
    a.tumble = 0;
    a.phase = Math.random() * 6;
    a.hitCd = 0;
    const cols = COLORS[kind];
    a.color = cols[Math.floor(Math.random() * cols.length)];
    a.timer = Math.random() * 2;
    return i;
  }

  /** a dog pack of 2-4 around (x, z) */
  spawnPack(x: number, z: number, n = 2 + Math.floor(Math.random() * 3)): void {
    const lead = this.spawn('dog', x, z);
    if (lead < 0) return;
    for (let k = 1; k < n; k++) this.spawn('dog', x + (Math.random() - 0.5) * 3, z + (Math.random() - 0.5) * 3, lead);
  }

  /** Debug: a pack of dogs, a cat, a rat and a cow right around the player. */
  debugSpawnAround(): void {
    const p = this.ctx.player.position;
    const yaw = this.ctx.cameraRig.yaw;
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    this.spawnPack(p.x + fx * 7 - fz * 2, p.z + fz * 7 + fx * 2, 3);
    this.spawn('cat', p.x + fx * 4 + fz * 2, p.z + fz * 4 - fx * 2);
    this.spawn('rat', p.x + fx * 3 - fz, p.z + fz * 3 + fx);
    this.spawn('cow', p.x + fx * 10 + fz * 3, p.z + fz * 10 - fx * 3);
  }

  /** a random sidewalk point at a distance band from (px, pz), or null */
  private sidewalkPoint(px: number, pz: number, min: number, max: number): { x: number; z: number } | null {
    const L = this.ctx.layout;
    for (let t = 0; t < 8; t++) {
      const b = L.blocks[Math.floor(Math.random() * L.blocks.length)];
      const inset = L.sidewalk / 2;
      const side = Math.floor(Math.random() * 4);
      const u = Math.random();
      const x = side < 2 ? b.minX + (b.maxX - b.minX) * u : side === 2 ? b.minX + inset : b.maxX - inset;
      const z = side >= 2 ? b.minZ + (b.maxZ - b.minZ) * u : side === 0 ? b.minZ + inset : b.maxZ - inset;
      const d = Math.hypot(x - px, z - pz);
      if (d >= min && d <= max) return { x, z };
    }
    return null;
  }

  /** Spawn one animal lying about (optionally up on a ledge). */
  spawnLounging(kind: Species, x: number, z: number, perchY = 0, leader = -1): number {
    const i = this.spawn(kind, x, z, leader);
    if (i < 0) return i;
    const a = this.list[i];
    a.lounge = true;
    a.perchY = perchY;
    if (perchY > 0) a.y = a.py = perchY;
    return i;
  }

  /** a random element of `pts` within [min, max] m of (px, pz), or null */
  private near<T extends { x: number; z: number }>(pts: readonly T[], px: number, pz: number, min: number, max: number): T | null {
    if (!pts.length) return null;
    for (let t = 0; t < 14; t++) {
      const p = pts[Math.floor(Math.random() * pts.length)];
      const d = Math.hypot(p.x - px, p.z - pz);
      if (d >= min && d <= max) return p;
    }
    // fall back to a scan (cheap enough a few times a second)
    for (const p of pts) {
      const d = Math.hypot(p.x - px, p.z - pz);
      if (d >= min && d <= max && Math.random() < 0.3) return p;
    }
    return null;
  }

  /** parked, empty cars near the player (dogs sleep under them) */
  private parkedNear(px: number, pz: number, min: number, max: number): { x: number; z: number; yaw: number } | null {
    for (const v of this.ctx.vehicles.list) {
      if (v.driver !== 'none' || Math.abs(v.speed) > 0.1 || v.cfg.bike || v.cfg.heli || v.cfg.boat) continue;
      const d = Math.hypot(v.position.x - px, v.position.z - pz);
      if (d >= min && d <= max && Math.random() < 0.5) return { x: v.position.x, z: v.position.z, yaw: 0 };
    }
    return null;
  }

  /**
   * Indian cities: make the strays obvious right away. A pack dozing on the footpath ahead, dogs
   * under a parked car, a cat up on an awning, a cow standing in the road, all within ~25 m.
   */
  private seedAround(px: number, pz: number): void {
    const india = this.ctx.city.india;
    const yaw = this.ctx.cameraRig?.yaw ?? 0;
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const fp = this.sidewalkPoint(px + fx * 12, pz + fz * 12, 0, 14) ?? { x: px + fx * 9, z: pz + fz * 9 };
    const lead = this.spawnLounging('dog', fp.x, fp.z);
    for (let k = 0; k < 2; k++) this.spawnLounging('dog', fp.x + (Math.random() - 0.5) * 2.5, fp.z + (Math.random() - 0.5) * 2.5, 0, lead);
    const car = this.parkedNear(px, pz, 4, 30);
    if (car) this.spawnLounging('dog', car.x, car.z);
    const perch = india ? this.near(india.perches, px, pz, 5, 28) : null;
    if (perch) this.spawnLounging('cat', perch.x, perch.z, perch.y + 0.02);
    else this.spawn('cat', px - fx * 5 + fz * 3, pz - fz * 5 - fx * 3);
    const road = this.roadPoint(px, pz, 12, 30);
    if (road) this.spawn('cow', road.x, road.z);
    const stall = india ? this.near(this.spotsOf('stall'), px, pz, 10, 45) : null;
    if (stall) this.spawn('cow', stall.x + 1.5, stall.z + 1.5);
  }

  /** one spawn per tick, at the kind of place each species likes (see animalLogic.preferredHaunt) */
  private spawnIndian(px: number, pz: number, night: number): void {
    const india = this.ctx.city.india;
    for (const k of SPECIES) {
      const want = k === 'rat' && night < 0.4 ? 0 : this.budget[k];
      if (this.countOf(k) >= want) continue;
      const haunt = preferredHaunt(k, Math.random(), night);
      const lounge = Math.random() < loungeChance(k, night);
      let pt: { x: number; z: number; y?: number } | null = null;
      if (haunt === 'perch' && india) pt = this.near(india.perches, px, pz, 8, 45);
      else if (haunt === 'garbage' && india) pt = this.near(this.spotsOf('garbage'), px, pz, 8, 50);
      else if (haunt === 'stall' && india) pt = this.near(this.spotsOf('stall'), px, pz, 12, 60);
      else if (haunt === 'parkedCar') pt = this.parkedNear(px, pz, 10, 60);
      else if (haunt === 'road') pt = this.roadPoint(px, pz, 15, 70);
      if (!pt) pt = this.sidewalkPoint(px, pz, 10, 60);
      if (!pt) continue;
      const ox = haunt === 'stall' || haunt === 'garbage' ? (Math.random() - 0.5) * 2.5 : 0;
      const oz = haunt === 'stall' || haunt === 'garbage' ? (Math.random() - 0.5) * 2.5 : 0;
      if (k === 'dog' && haunt !== 'parkedCar') {
        const n = Math.min(1 + Math.floor(Math.random() * 3), this.budget.dog - this.countOf('dog'));
        const lead = lounge ? this.spawnLounging('dog', pt.x, pt.z) : this.spawn('dog', pt.x, pt.z);
        for (let j = 1; j < n && lead >= 0; j++) {
          const x = pt.x + (Math.random() - 0.5) * 3, z = pt.z + (Math.random() - 0.5) * 3;
          if (lounge) this.spawnLounging('dog', x, z, 0, lead);
          else this.spawn('dog', x, z, lead);
        }
      } else if (haunt === 'perch' && pt.y !== undefined) this.spawnLounging(k, pt.x, pt.z, pt.y + 0.02);
      else if (lounge) this.spawnLounging(k, pt.x + ox, pt.z + oz);
      else this.spawn(k, pt.x + ox, pt.z + oz);
      return;
    }
  }

  /** a point near the edge of a road (cows like the road) */
  private roadPoint(px: number, pz: number, min: number, max: number): { x: number; z: number } | null {
    const L = this.ctx.layout;
    for (let t = 0; t < 8; t++) {
      const road = L.roadCenters[Math.floor(Math.random() * L.roadCenters.length)];
      const seg = Math.floor(Math.random() * L.n);
      const along = L.roadCenters[seg] + L.roadWidth + Math.random() * (L.blockSize - L.roadWidth);
      const across = road + (Math.random() < 0.5 ? -1 : 1) * (L.roadWidth / 2 - 1.2) * Math.random();
      const alongX = Math.random() < 0.5;
      const x = alongX ? along : across, z = alongX ? across : along;
      const d = Math.hypot(x - px, z - pz);
      if (d >= min && d <= max) return { x, z };
    }
    return null;
  }

  /** fixed step */
  update(dt: number): void {
    const ctx = this.ctx;
    this.time += dt;
    const pl = ctx.player;
    const pp = pl.position;
    const night = ctx.env?.night ?? 0;
    // population
    this.spawnTimer -= dt;
    if (this.indian && this.enabled && !this.seeded && !ctx.interiors.inside) {
      this.seeded = true;
      this.seedAround(pp.x, pp.z);
    }
    if (this.spawnTimer <= 0 && this.enabled && !ctx.interiors.inside && this.indian) {
      this.spawnTimer = 0.35;
      this.spawnIndian(pp.x, pp.z, night);
    } else if (this.spawnTimer <= 0 && this.enabled && !ctx.interiors.inside) {
      this.spawnTimer = 1.2;
      const want = (k: Species) => (k === 'rat' && night < 0.4 ? 0 : this.budget[k]);
      for (const k of SPECIES) {
        if (this.countOf(k) >= want(k)) continue;
        const pt = k === 'cow' ? this.roadPoint(pp.x, pp.z, 35, 110) : this.sidewalkPoint(pp.x, pp.z, k === 'rat' ? 20 : 35, k === 'rat' ? 70 : 105);
        if (!pt) continue;
        if (k === 'dog') this.spawnPack(pt.x, pt.z, Math.min(1 + Math.floor(Math.random() * 3), this.budget.dog - this.countOf('dog')));
        else this.spawn(k, pt.x, pt.z);
        break;
      }
    }
    // shared senses
    const s = this.senses;
    s.playerX = pp.x;
    s.playerZ = pp.z;
    s.playerSpeed = pl.inVehicle ? -1 : pl.moveSpeed;
    s.noiseAge = ctx.time - this.noiseT;
    const r = Math.random;
    for (let i = 0; i < this.list.length; i++) {
      const a = this.list[i];
      if (!a.active) continue;
      a.px = a.x; a.pz = a.z; a.py = a.y; a.pyaw = a.yaw;
      const dpl = Math.hypot(a.x - pp.x, a.z - pp.z);
      if (i === this.pet) {
        if (a.dead) {
          ctx.hud.toast(`${this.petLabel}... no!`, 'warn');
          this.pet = -1;
        } else if (a.vy === 0 && a.vx === 0 && a.vz === 0) {
          this.updatePet(a, dpl, dt);
          continue;
        }
      }
      if (dpl > 160 || (a.dead && a.timer <= 0) || (a.kind === 'rat' && night < 0.2 && dpl > 40)) {
        a.active = false;
        continue;
      }
      a.hitCd = Math.max(0, a.hitCd - dt);
      // airborne after a car hit
      if (a.vy !== 0 || a.vx !== 0 || a.vz !== 0) {
        a.x += a.vx * dt;
        a.z += a.vz * dt;
        a.y += a.vy * dt;
        a.vy -= 20 * dt;
        a.tumble += dt * 9;
        const g = this.groundAt(a.x, a.z);
        if (a.y <= g) {
          a.y = g;
          a.vy = 0;
          a.vx *= 0.5;
          a.vz *= 0.5;
          if (Math.abs(a.vx) + Math.abs(a.vz) < 0.4) { a.vx = a.vz = 0; a.tumble = 0; }
        }
        continue;
      }
      // nearest moving car
      s.carDist = Infinity;
      for (const v of ctx.vehicles.list) {
        if (Math.abs(v.speed) < 3) continue;
        const d = Math.hypot(v.currPos.x - a.x, v.currPos.z - a.z) - v.cfg.halfExtents[2];
        if (d < s.carDist) { s.carDist = d; s.carX = v.currPos.x; s.carZ = v.currPos.z; }
      }
      if (a.leader >= 0) {
        const ld = this.list[a.leader];
        if (!ld.active || ld.kind !== 'dog') a.leader = -1;
        else { s.leaderX = ld.x; s.leaderZ = ld.z; }
      }
      const ev = animalStep(a, s, dt, r);
      if (ev) this.voice(ev, a);
      // stay out of buildings: undo a step into a footprint
      if (this.inside(a.x, a.z)) {
        a.x = a.px; a.z = a.pz;
        a.tx = a.homeX; a.tz = a.homeZ;
      }
      a.y = a.perchY > 0 ? a.perchY : this.groundAt(a.x, a.z);
      a.phase += dt * (a.speed > 0.05 ? 3 + a.speed * 2.2 : 0);
    }
    this.carHits();
  }

  /**
   * A horn from the car at (cx, cz) heading (fx, fz): strays scatter, a cow lying in the road
   * gets up and ambles to the side (slowly: they're not in a hurry), cats bolt.
   */
  honk(cx: number, cz: number, fx: number, fz: number): number {
    let n = 0;
    for (let i = 0; i < this.list.length; i++) {
      const a = this.list[i];
      if (!a.active || a.dead || i === this.pet || a.vy !== 0 || !honkReaches(a.x, a.z, cx, cz, fx, fz)) continue;
      a.lounge = false;
      a.perchY = 0;
      if (a.kind === 'cow') {
        // step off the carriageway, sideways to the car's path
        const side = (a.x - cx) * -fz + (a.z - cz) * fx >= 0 ? 1 : -1;
        a.mode = 'wander';
        a.tx = a.x - fz * side * 6;
        a.tz = a.z + fx * side * 6;
        a.speed = SPECIES_DEF.cow.walk * 1.6;
        a.timer = 6;
        if (a.voiceCd <= 0) { moo(this.ctx.audio, _p.set(a.x, a.y + 1, a.z)); a.voiceCd = 6; }
      } else fleeFrom(a, cx, cz, 2.5, Math.random);
      n++;
    }
    return n;
  }

  /** Loading a save where a dog was following you: a dog trots up beside you. */
  restorePet(): void {
    if (this.pet >= 0) return;
    const pp = this.ctx.player.position;
    const i = this.spawn('dog', pp.x + 1.5, pp.z - 1.5);
    if (i < 0) return;
    this.pet = i;
    this.petLabel = loadProfile(safeStorage()).petName || petName(this.ctx.theme.country);
  }

  /** F next to a dog (on foot): it's yours now. Runs before the player in the fixed step. */
  interact(): void {
    const ctx = this.ctx;
    this.prompt = '';
    // a car door / building door right here wins over the dog (F is "get in" first)
    if (ctx.player.mode !== 'onFoot' || ctx.interiors.inside || ctx.player.interaction) return;
    const pp = ctx.player.position;
    let best = -1, bd = PET_REACH;
    for (let i = 0; i < this.list.length; i++) {
      const a = this.list[i];
      if (!a.active || a.dead || a.kind !== 'dog' || i === this.pet || a.mode === 'chase') continue;
      const d = Math.hypot(a.x - pp.x, a.z - pp.z);
      if (d < bd) { bd = d; best = i; }
    }
    if (best < 0) return;
    this.prompt = this.pet >= 0 ? `<kbd>F</kbd> Pet the dog (${this.petLabel} gets jealous)` : '<kbd>F</kbd> Pet the dog';
    if (!ctx.input.consume('interact')) return;
    const a = this.list[best];
    bark(ctx.audio, _p.set(a.x, a.y + 0.5, a.z));
    if (this.pet >= 0) {
      ctx.hud.toast('Good dog. (You already have one following you.)', 'info');
      return;
    }
    this.pet = best;
    this.petLabel = loadProfile(safeStorage()).petName || petName(ctx.theme.country);
    a.leader = -1;
    a.lounge = false;
    a.perchY = 0;
    ctx.hud.toast(`The dog wags its tail and follows you. Meet ${this.petLabel}!`, 'info');
    ctx.bus.emit('stat', { id: 'dogsAdopted' });
  }

  /** the adopted dog: heel, sit, find you after a drive, go for whoever starts on you */
  private updatePet(a: Stray, dpl: number, dt: number): void {
    const ctx = this.ctx;
    const pl = ctx.player;
    const pp = pl.position;
    this.biteCd = Math.max(0, this.biteCd - dt);
    this.barkCd = Math.max(0, this.barkCd - dt);
    a.lounge = false;
    a.mode = 'wander';
    if (pl.inVehicle || ctx.interiors.inside) {
      a.speed = 0; // waits where it is
      return;
    }
    // lost you (you drove off, or teleported): it comes running from just behind you
    if (dpl > LOST_DIST) {
      const back = pl.yaw + Math.PI;
      a.x = a.px = pp.x + Math.sin(back) * 6;
      a.z = a.pz = pp.z + Math.cos(back) * 6;
      a.y = this.groundAt(a.x, a.z);
      return;
    }
    // someone squaring up to you
    let threat: { x: number; z: number } | null = null;
    let ti = -1, td = THREAT_RADIUS;
    const peds = ctx.peds.peds;
    for (let i = 0; i < peds.length; i++) {
      const p = peds[i];
      if (!p.active || p.state !== 'fight' || p.role === 'soldier') continue;
      const d = Math.hypot(p.x - pp.x, p.z - pp.z);
      if (d < td) { td = d; ti = i; }
    }
    if (ti >= 0) {
      const p = peds[ti];
      if (p.role === 'cop') {
        // barks at the police, but stays with you
        if (this.barkCd <= 0) { bark(ctx.audio, _p.set(a.x, a.y + 0.5, a.z)); this.barkCd = 2.5; }
      } else {
        threat = { x: p.x, z: p.z };
        if (Math.hypot(p.x - a.x, p.z - a.z) < BITE_REACH && this.biteCd <= 0) {
          this.biteCd = BITE_COOLDOWN;
          bark(ctx.audio, _p.set(a.x, a.y + 0.5, a.z));
          _p.set(p.x - a.x, 0, p.z - a.z).normalize();
          ctx.peds.damage(ti, BITE_DAMAGE, _p, false);
        }
      }
    }
    const m = petMove(pp.x - a.x, pp.z - a.z, pl.moveSpeed, threat, pp.x, pp.z);
    a.speed = m.speed;
    if (m.speed > 0) {
      const dx = m.tx - a.x, dz = m.tz - a.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.05) {
        const step = Math.min(d, m.speed * dt);
        a.x += (dx / d) * step;
        a.z += (dz / d) * step;
        a.yaw = Math.atan2(dx, dz);
      }
    } else {
      // turn to look where you're looking
      a.yaw += Math.atan2(Math.sin(pl.yaw - a.yaw), Math.cos(pl.yaw - a.yaw)) * Math.min(1, dt * 3);
    }
    if (this.inside(a.x, a.z)) { a.x = a.px; a.z = a.pz; }
    a.y = this.groundAt(a.x, a.z);
    a.phase += dt * (a.speed > 0.05 ? 3 + a.speed * 2.2 : 0);
  }

  private inside(x: number, z: number): boolean {
    const b = blockAt(this.ctx.layout, x, z);
    if (!b) return false;
    for (const l of b.lots) if (l.kind !== 'park' && Math.abs(x - l.x) < l.w / 2 && Math.abs(z - l.z) < l.d / 2) return true;
    return false;
  }

  private voice(ev: AnimalEvent, a: Stray): void {
    const au = this.ctx.audio;
    _p.set(a.x, a.y + 0.5, a.z);
    if (ev === 'bark') bark(au, _p);
    else if (ev === 'meow') meow(au, _p);
    else if (ev === 'moo') moo(au, _p);
    else if (ev === 'squeak') squeak(au, _p);
  }

  /** Nearest animal a shot along (o, d) hits within maxDist, or -1 (sets `hitDist`). */
  hitDist = 0;
  raycast(o: THREE.Vector3, d: THREE.Vector3, maxDist: number): number {
    let best = -1, bd = maxDist;
    for (let i = 0; i < this.list.length; i++) {
      const a = this.list[i];
      if (!a.active || a.dead) continue;
      const big = a.kind === 'cow';
      const cy = a.y + (big ? 0.85 : a.kind === 'dog' ? 0.35 : 0.15);
      const rad = big ? 0.8 : a.kind === 'dog' ? 0.4 : 0.25;
      const t = (a.x - o.x) * d.x + (cy - o.y) * d.y + (a.z - o.z) * d.z;
      if (t < 0 || t > bd) continue;
      const ex = o.x + d.x * t - a.x, ey = o.y + d.y * t - cy, ez = o.z + d.z * t - a.z;
      if (ex * ex + ey * ey + ez * ez > rad * rad) continue;
      best = i; bd = t;
    }
    this.hitDist = bd;
    return best;
  }

  /** Shot or run down: it falls over and stays down, then is cleared away. Returns the species. */
  kill(i: number): Species {
    const a = this.list[i];
    knockDown(a);
    a.dead = true;
    a.timer = 14;
    a.vx = a.vz = 0;
    return a.kind;
  }

  private carHits(): void {
    const ctx = this.ctx;
    for (const v of ctx.vehicles.list) {
      const sp = Math.abs(v.speed);
      if (sp < 3 || v.currPos.y - v.cfg.halfExtents[1] > 1.5) continue;
      const [hx, , hz] = v.cfg.halfExtents;
      const reach = (hz + 2.2) ** 2;
      _q.copy(v.currQuat).invert();
      for (const a of this.list) {
        if (!a.active || a.hitCd > 0 || a.mode === 'down' || a.vy !== 0) continue;
        const dx = a.x - v.currPos.x, dz = a.z - v.currPos.z;
        if (dx * dx + dz * dz > reach) continue;
        _v.set(dx, 0, dz).applyQuaternion(_q);
        const half = SPECIES_DEF[a.kind].length / 2;
        if (Math.abs(_v.x) > hx + half * 0.6 || Math.abs(_v.z) > hz + half) continue;
        a.hitCd = 1;
        knockDown(a);
        // a hard hit kills small animals (a cow just gets knocked over)
        if (sp > 9 && !SPECIES_DEF[a.kind].heavy) { a.dead = true; a.timer = 14; }
        v.forward(_f);
        const byPlayer = v.driver === 'player';
        if (SPECIES_DEF[a.kind].heavy) {
          // a cow doesn't budge much: the car stops dead (and takes a dent)
          const lv = v.body.linvel();
          const m = v.cfg.mass * 0.75;
          v.body.applyImpulse({ x: -lv.x * m, y: 0, z: -lv.z * m }, true);
          v.applyDamage(Math.min(25, sp * 1.2), byPlayer);
          a.x += _f.x * 0.4;
          a.z += _f.z * 0.4;
          ctx.audio.impact(_p.set(a.x, 1, a.z), Math.min(1, sp / 15));
          moo(ctx.audio, _p);
          if (byPlayer) {
            ctx.cameraRig.shake(0.3);
            ctx.bus.emit('toast', { text: 'You hit a cow! She is fine, your car is not. Drive around them.', kind: 'warn' });
          }
        } else {
          a.vx = _f.x * sp * 0.7 + (dx / 3);
          a.vz = _f.z * sp * 0.7 + (dz / 3);
          a.vy = 2.5 + Math.min(6, sp * 0.2);
          ctx.audio.impact(_p.set(a.x, 0.5, a.z), Math.min(0.6, sp / 30));
          if (a.kind === 'dog') squeak(ctx.audio, _p);
        }
      }
    }
  }

  /** Is a cow standing in front of this point within `range` along (fx, fz)? Used by traffic. */
  cowAhead(x: number, z: number, fx: number, fz: number, range: number, halfWidth = 1.6): number {
    let best = Infinity;
    for (const a of this.list) {
      if (!a.active || a.kind !== 'cow') continue;
      const dx = a.x - x, dz = a.z - z;
      const along = dx * fx + dz * fz;
      if (along < 0 || along > range) continue;
      if (Math.abs(dx * fz - dz * fx) < halfWidth + 0.5) best = Math.min(best, along);
    }
    return best;
  }

  render(alpha: number): void {
    const cam = this.ctx.camera;
    cam.updateMatrixWorld();
    _pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_pm);
    for (const k of SPECIES) {
      const body = this.bodies[k];
      let n = 0;
      for (const a of this.list) {
        if (!a.active || a.kind !== k) continue;
        const x = a.px + (a.x - a.px) * alpha, z = a.pz + (a.z - a.pz) * alpha, y = a.py + (a.y - a.py) * alpha;
        if ((x - cam.position.x) ** 2 + (z - cam.position.z) ** 2 > VIEW * VIEW) continue;
        if (!_frustum.intersectsSphere(_sphere.set(_p.set(x, y + 0.5, z), k === 'cow' ? 1.6 : 0.8))) continue;
        let dyaw = a.yaw - a.pyaw;
        dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
        const down = a.mode === 'down' && a.vy === 0 ? 1 : 0;
        // your dog sits when you stop: nose up, hind legs folded under, tail going
        const isPet = this.pet >= 0 && a === this.list[this.pet];
        const sit = isPet && a.speed === 0 && !down ? 1 : 0;
        _e.set(a.tumble - sit * 0.5, a.pyaw + dyaw * alpha, down * Math.PI / 2, 'YXZ');
        _q.setFromEuler(_e);
        const lie = a.lounge && !down ? LIE_DROP[k] : 0;
        _base.compose(_p.set(x, y + down * 0.15 - lie - sit * 0.06, z), _q, _one);
        const swing = Math.sin(a.phase) * Math.min(0.7, a.speed * 0.25 + (a.speed > 0 ? 0.25 : 0));
        let legIdx = 0;
        for (let pi = 0; pi < body.parts.length; pi++) {
          const p = body.parts[pi];
          let rx = 0;
          if (p.leg) {
            // diagonal pairs move together (trot)
            rx = sit ? (legIdx < 2 ? 0.5 : -0.85) // sitting: front legs straight (undo the tilt), hind legs tucked forward
              : lie ? (legIdx < 2 ? -1.35 : 1.35) : (legIdx === 0 || legIdx === 3 ? 1 : -1) * swing; // lying: legs folded fore and aft
            legIdx++;
          } else if (p.tail) {
            rx = k === 'cow' ? Math.sin(this.time * 2 + a.phase) * 0.2 : -0.6 + Math.sin(this.time * (a.mode === 'chase' || isPet ? 14 : 4) + a.phase) * 0.25;
          } else if (pi === 1 && a.speed === 0) {
            rx = Math.sin(this.time * 0.7 + a.phase) * 0.12; // head bobs while standing
          }
          _e.set(rx, 0, 0, 'YXZ');
          _q.setFromEuler(_e);
          _local.compose(_v.set(p.x, p.y, p.z), _q, _one);
          _m.multiplyMatrices(_base, _local);
          const mesh = body.meshes[pi];
          mesh.setMatrixAt(n, _m);
          mesh.setColorAt(n, _c.setHex(a.color));
        }
        n++;
      }
      for (const mesh of body.meshes) {
        mesh.count = n;
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
    }
  }

  get activeCount(): number {
    let n = 0;
    for (const a of this.list) if (a.active) n++;
    return n;
  }

  dispose(): void {
    for (const o of this.offs) o();
    for (const k of SPECIES) for (const m of this.bodies[k].meshes) {
      this.ctx.scene.remove(m);
      m.dispose();
      m.geometry.dispose();
    }
    this.material.dispose();
  }
}
