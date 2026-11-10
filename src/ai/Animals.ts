import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GameContext } from '../core/GameContext';
import { blockAt } from '../world/CityGen';
import { animalBudget, animalStep, createAnimal, knockDown, SPECIES, SPECIES_DEF, type Animal, type AnimalEvent, type Senses, type Species } from './animalLogic';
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
const VIEW = 95;
const CAPS: Record<Species, number> = { dog: 24, cat: 10, rat: 14, cow: 6 };
const COLORS: Record<Species, number[]> = {
  dog: [0xb08850, 0x8a6a3a, 0x3a2a1a, 0xd8c8a8, 0x6b4a2a, 0xc9a070],
  cat: [0x9a7a5a, 0x2a2a2a, 0xd8a060, 0xe8e0d0, 0x6a6a6a],
  rat: [0x5a5048, 0x4a4038, 0x6a5e52],
  cow: [0xece8e0, 0xd8d0c4, 0xa89a88, 0x8a6a4a],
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

function bodyDefs(kind: Species): PartDef[] {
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
    case 'cow': return [
      // zebu-like: hump over the shoulders, a dewlap, horns
      { geo: mergeGeometries([box(0.6, 0.62, 1.6), box(0.34, 0.26, 0.36, 0, 0.36, 0.5), box(0.12, 0.3, 0.4, 0, -0.38, 0.6)])!, x: 0, y: 1.05, z: 0 },
      { geo: mergeGeometries([box(0.3, 0.32, 0.46), box(0.24, 0.2, 0.16, 0, -0.08, 0.28), box(0.04, 0.2, 0.04, 0.12, 0.24, -0.1), box(0.04, 0.2, 0.04, -0.12, 0.24, -0.1)])!, x: 0, y: 1.2, z: 0.98 },
      ...[[0.2, 0.6], [-0.2, 0.6], [0.2, -0.6], [-0.2, -0.6]].map(([x, z]) => ({ geo: leg(0.13, 0.78), x, y: 0.8, z, leg: true })),
      { geo: box(0.05, 0.6, 0.05, 0, -0.3, 0), x: 0, y: 1.3, z: -0.8, tail: true },
    ];
  }
}

export class Animals {
  readonly list: Stray[] = [];
  private bodies = {} as Record<Species, Body>;
  private material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 });
  private budget: Record<Species, number>;
  private senses: Senses = { playerX: 0, playerZ: 0, playerSpeed: 0, carDist: Infinity, carX: 0, carZ: 0, noiseX: 0, noiseZ: 0, noiseAge: 99, leaderX: 0, leaderZ: 0 };
  private noiseT = -99;
  private spawnTimer = 0;
  private offs: (() => void)[] = [];
  private time = 0;
  /** debug: spawned on request, kept until far away even over the budget */
  enabled = true;

  constructor(private ctx: GameContext) {
    const th = ctx.theme;
    this.budget = animalBudget(th?.animals ?? { dog: 2, cat: 1, rat: 1, cow: 0 }, ctx.layout.size);
    for (const k of SPECIES) {
      const parts = bodyDefs(k);
      const meshes = parts.map((p) => {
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
    if (this.spawnTimer <= 0 && this.enabled && !ctx.interiors.inside) {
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
      if (dpl > 160 || (a.kind === 'rat' && night < 0.2 && dpl > 40)) {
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
      a.y = this.groundAt(a.x, a.z);
      a.phase += dt * (a.speed > 0.05 ? 3 + a.speed * 2.2 : 0);
    }
    this.carHits();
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
        _e.set(a.tumble, a.pyaw + dyaw * alpha, down * Math.PI / 2, 'YXZ');
        _q.setFromEuler(_e);
        _base.compose(_p.set(x, y + down * 0.15, z), _q, _one);
        const swing = Math.sin(a.phase) * Math.min(0.7, a.speed * 0.25 + (a.speed > 0 ? 0.25 : 0));
        let legIdx = 0;
        for (let pi = 0; pi < body.parts.length; pi++) {
          const p = body.parts[pi];
          let rx = 0;
          if (p.leg) {
            // diagonal pairs move together (trot)
            rx = (legIdx === 0 || legIdx === 3 ? 1 : -1) * swing;
            legIdx++;
          } else if (p.tail) {
            rx = k === 'cow' ? Math.sin(this.time * 2 + a.phase) * 0.2 : -0.6 + Math.sin(this.time * (a.mode === 'chase' ? 14 : 4) + a.phase) * 0.25;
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
