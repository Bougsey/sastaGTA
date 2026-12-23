import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GameContext } from '../core/GameContext';
import { G, groups } from '../core/Physics';
import { FOUNTAIN_REACH, fountainLift, propHit } from './breakLogic';
import { PROP_RADIUS, streetPropLayout, type PropKind, type PropSpot } from './propLayout';
import { ChunkedInstances } from './chunks';

/** props are drawn out to this distance (m); they're tiny further away */
const PROP_VIEW = 230;

const CURB = 0.18;
const CELL = 16;
const RESPAWN = 60;
const FOUNTAIN_TIME = 8;
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3(1, 1, 1);
const _zero = new THREE.Matrix4().makeScale(0, 0, 0);
const _fwd = new THREE.Vector3();
const _v = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

/** A box/cylinder with a flat vertex colour (for merging into one multi-coloured prop). */
function part(g: THREE.BufferGeometry, color: number, x = 0, y = 0, z = 0): THREE.BufferGeometry {
  const ng = (g.index ? g.toNonIndexed() : g).translate(x, y, z);
  ng.deleteAttribute('uv');
  const c = new THREE.Color(color);
  const n = ng.attributes.position.count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
  ng.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return ng;
}
const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const cyl = (r: number, h: number, seg = 12) => new THREE.CylinderGeometry(r, r, h, seg);

function hydrantGeo(): THREE.BufferGeometry {
  const red = 0xc4231b, dark = 0x7d1611;
  return mergeGeometries([
    part(cyl(0.19, 0.06, 10), dark, 0, 0.03, 0),
    part(cyl(0.14, 0.55, 10), red, 0, 0.32, 0),
    part(new THREE.SphereGeometry(0.15, 10, 4, 0, Math.PI * 2, 0, Math.PI / 2), red, 0, 0.6, 0),
    part(cyl(0.04, 0.08, 8), dark, 0, 0.78, 0),
    part(cyl(0.055, 0.34, 10).rotateZ(Math.PI / 2), dark, 0, 0.44, 0),
    part(cyl(0.07, 0.12, 10).rotateX(Math.PI / 2), dark, 0, 0.44, 0.13),
  ])!;
}

/** India has no kerbside hydrants: a municipal water tap on its concrete post, with the pots queuing. */
function tapGeo(): THREE.BufferGeometry {
  const post = 0xa9a294, brass = 0xb0893a;
  const pot = (x: number, z: number, c: number, s = 1) => [
    part(new THREE.SphereGeometry(0.17 * s, 10, 7).scale(1, 0.95, 1), c, x, 0.17 * s, z),
    part(new THREE.CylinderGeometry(0.1 * s, 0.075 * s, 0.09, 10), c, x, 0.36 * s, z),
  ];
  return mergeGeometries([
    part(box(0.9, 0.09, 0.8), 0x8d877b, 0, 0.045, 0.1),
    part(box(0.24, 1.05, 0.2), post, 0, 0.52, -0.12),
    part(box(0.3, 0.07, 0.26), 0x2f6fb0, 0, 1.07, -0.12),
    part(cyl(0.028, 0.26, 8).rotateX(Math.PI / 2), brass, 0, 0.8, 0.08),
    part(cyl(0.03, 0.1, 8), brass, 0, 0.74, 0.2),
    part(box(0.15, 0.025, 0.03), brass, 0, 0.88, 0.1),
    ...pot(0, 0.24, 0xe2711d), ...pot(0.33, 0.34, 0x1f7fc4, 0.9), ...pot(-0.32, 0.3, 0x2f9e58, 0.95), ...pot(0.62, 0.16, 0xd9c22e, 0.85),
  ])!;
}

function benchGeo(): THREE.BufferGeometry {
  const wood = 0x8a5a35, metal = 0x2a2d31;
  const parts: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 3; k++) parts.push(part(box(1.8, 0.04, 0.13), wood, 0, 0.45, 0.14 - k * 0.15));
  for (let k = 0; k < 2; k++) parts.push(part(box(1.8, 0.12, 0.035).rotateX(-0.18), wood, 0, 0.66 + k * 0.16, -0.24 - k * 0.03));
  for (const x of [-0.78, 0.78]) {
    parts.push(part(box(0.06, 0.45, 0.06), metal, x, 0.225, 0.12));
    parts.push(part(box(0.06, 0.9, 0.06).rotateX(-0.18), metal, x, 0.45, -0.2));
    parts.push(part(box(0.05, 0.05, 0.5), metal, x, 0.42, -0.02));
  }
  return mergeGeometries(parts)!;
}

function binGeo(): THREE.BufferGeometry {
  return mergeGeometries([
    part(cyl(0.27, 0.86, 14), 0x2f4a36, 0, 0.43, 0),
    part(cyl(0.29, 0.06, 14), 0x1d2d22, 0, 0.88, 0),
    part(cyl(0.12, 0.04, 10), 0x111111, 0, 0.92, 0),
  ])!;
}

function busStopGeo(): THREE.BufferGeometry {
  const metal = 0x5b636c, glass = 0x9fc3d4, ad = 0x2f6fd6, seat = 0x3a3f46;
  const parts: THREE.BufferGeometry[] = [
    part(box(3.6, 0.08, 1.7), metal, 0, 2.55, -0.05), // roof
    part(box(3.4, 1.9, 0.04), glass, 0, 1.35, -0.78), // back glass
    part(box(0.04, 1.9, 1.2), glass, -1.75, 1.35, -0.2), // side glass
    part(box(0.05, 1.8, 1.15), ad, 1.75, 1.3, -0.2), // advert panel
    part(box(2.4, 0.05, 0.38), seat, 0, 0.48, -0.55), // seat
    part(box(3.4, 0.12, 0.05), metal, 0, 2.45, 0.78), // front fascia
  ];
  for (const x of [-1.75, 1.75]) for (const z of [-0.78, 0.75]) parts.push(part(box(0.07, 2.5, 0.07), metal, x, 1.25, z));
  return mergeGeometries(parts)!;
}

interface Prop extends PropSpot {
  index: number;
  broken: boolean;
  timer: number;
  matrix: THREE.Matrix4;
}

/**
 * Street furniture: hydrants, benches, bins (all knock-over-able) and bus shelters (solid).
 * One InstancedMesh per kind with vertex-coloured procedural models. A car clipping a
 * hydrant shears it off and a fountain of water gushes for a while; benches and bins go
 * flying as debris. Everything returns after a minute once you've left.
 */
export class StreetProps {
  readonly props: Prop[] = [];
  private chunks = {} as Record<PropKind, ChunkedInstances>;
  private geos: THREE.BufferGeometry[] = [];
  private mat: THREE.MeshStandardMaterial;
  private grid = new Map<number, number[]>();
  private colliders: import('@dimforge/rapier3d-compat').Collider[] = [];
  /** active hydrant fountains */
  private fountains: { x: number; z: number; t: number }[] = [];
  broken = 0;

  constructor(private ctx: GameContext) {
    this.mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.15 });
    const spots = streetPropLayout(ctx.layout);
    const builders: Record<PropKind, () => THREE.BufferGeometry> = { hydrant: ctx.theme.country === 'india' ? tapGeo : hydrantGeo, bench: benchGeo, bin: binGeo, busStop: busStopGeo };
    const counts: Record<PropKind, number> = { hydrant: 0, bench: 0, bin: 0, busStop: 0 };
    const matrices: Record<PropKind, THREE.Matrix4[]> = { hydrant: [], bench: [], bin: [], busStop: [] };
    const { R, world } = ctx.physics;
    const sg = groups(G.STATIC, G.ALL);
    for (const s of spots) {
      const index = counts[s.kind]++;
      _q.setFromAxisAngle(UP, s.yaw);
      const matrix = new THREE.Matrix4().compose(_p.set(s.x, CURB, s.z), _q, _s);
      matrices[s.kind].push(matrix);
      const prop: Prop = { ...s, index, broken: false, timer: 0, matrix };
      const id = this.props.push(prop) - 1;
      if (s.kind === 'busStop') {
        // shelters are solid (back wall + roof volume)
        _p.set(0, 1.3, -0.4).applyQuaternion(_q);
        this.colliders.push(world.createCollider(R.ColliderDesc.cuboid(1.8, 1.3, 0.45).setTranslation(s.x + _p.x, CURB + _p.y, s.z + _p.z).setRotation({ x: _q.x, y: _q.y, z: _q.z, w: _q.w }).setCollisionGroups(sg)));
        continue;
      }
      const key = this.key(Math.floor(s.x / CELL), Math.floor(s.z / CELL));
      let cell = this.grid.get(key);
      if (!cell) this.grid.set(key, (cell = []));
      cell.push(id);
    }
    // one instanced mesh per kind per 120 m cell: culled by frustum, shadow camera and distance
    for (const k of Object.keys(builders) as PropKind[]) {
      const g = builders[k]();
      this.geos.push(g);
      const ch = new ChunkedInstances(g, this.mat, matrices[k], { cell: 180, maxDist: PROP_VIEW, castShadow: k !== 'hydrant', receiveShadow: true });
      this.chunks[k] = ch;
      ctx.scene.add(ch.group);
    }
  }

  private key(cx: number, cz: number): number {
    return (cx + 512) * 1024 + (cz + 512);
  }

  /** Fixed step: cars vs. props, fountains and respawns. */
  update(dt: number): void {
    const ctx = this.ctx;
    for (const v of ctx.vehicles.list) {
      if (v.exploded || Math.abs(v.speed) < 3 || v.cfg.heli) continue;
      if (v.currPos.y - v.cfg.halfExtents[1] > 1.5) continue; // airborne over it
      const p = v.position;
      v.forward(_fwd);
      const fl = Math.hypot(_fwd.x, _fwd.z) || 1;
      const fx = _fwd.x / fl, fz = _fwd.z / fl;
      const [hx, , hz] = v.cfg.halfExtents;
      const cx = Math.floor(p.x / CELL), cz = Math.floor(p.z / CELL);
      for (let ox = -1; ox <= 1; ox++) for (let oz = -1; oz <= 1; oz++) {
        const cell = this.grid.get(this.key(cx + ox, cz + oz));
        if (!cell) continue;
        for (const id of cell) {
          const pr = this.props[id];
          if (pr.broken) continue;
          if (propHit(pr.x - p.x, pr.z - p.z, fx, fz, hx, hz, PROP_RADIUS[pr.kind] * 0.6)) this.knock(pr, v);
        }
      }
    }
    // fountains run down, broken props come back when you're away
    const pl = ctx.player.position;
    for (let i = this.fountains.length - 1; i >= 0; i--) {
      const f = this.fountains[i];
      f.t -= dt;
      if (f.t <= 0) { this.fountains.splice(i, 1); continue; }
      const strength = Math.min(1, f.t / 6 + 0.35);
      for (const v of ctx.vehicles.list) {
        const d = Math.hypot(v.currPos.x - f.x, v.currPos.z - f.z);
        if (d > FOUNTAIN_REACH) continue;
        // the jet puts out a burning car (health 0, not yet blown) parked over it
        if (!v.exploded && v.health <= 0 && v.extinguish() && v.driver === 'player') ctx.hud.toast('The hydrant put the fire out!', 'info');
        // and lifts whatever sits on it (straight up through the middle: no flip)
        if (!v.cfg.heli && v.currPos.y < 4) {
          const lift = fountainLift(d, strength) * v.cfg.mass * dt;
          if (lift > 0) v.body.applyImpulse({ x: 0, y: lift, z: 0 }, true);
        }
      }
      // on foot: the spray shoves you back a little
      const pp = ctx.player.position;
      if (ctx.player.mode === 'onFoot') {
        const dx = pp.x - f.x, dz = pp.z - f.z, d = Math.hypot(dx, dz);
        if (d < 1.1 && d > 0.01) ctx.player.push.set((dx / d) * 4 * strength, 0, (dz / d) * 4 * strength);
      }
    }
    for (const pr of this.props) {
      if (!pr.broken) continue;
      pr.timer += dt;
      if (pr.timer > RESPAWN && Math.hypot(pr.x - pl.x, pr.z - pl.z) > 60) {
        pr.broken = false;
        this.chunks[pr.kind].setMatrixAt(pr.index, pr.matrix);
      }
    }
  }

  private knock(pr: Prop, v: import('../vehicles/Vehicle').Vehicle): void {
    const ctx = this.ctx;
    pr.broken = true;
    pr.timer = 0;
    this.broken++;
    this.chunks[pr.kind].setMatrixAt(pr.index, _zero);
    const lv = v.body.linvel();
    const sp = Math.hypot(lv.x, lv.z);
    _p.set(pr.x, CURB + 0.4, pr.z);
    if (pr.kind === 'hydrant') {
      this.fountains.push({ x: pr.x, z: pr.z, t: FOUNTAIN_TIME });
      ctx.audio.splash(_p);
      ctx.audio.impact(_p, 0.5);
      ctx.effects.sparks(_p, 8);
      ctx.bus.emit('stat', { id: 'hydrants' });
    } else {
      // benches and bins go flying (cosmetic debris using the same model)
      const tmp = new THREE.Mesh(this.geos[['hydrant', 'bench', 'bin', 'busStop'].indexOf(pr.kind)], this.mat);
      tmp.matrixAutoUpdate = false;
      tmp.matrix.copy(pr.matrix);
      _v.set(lv.x * 0.8, 2 + sp * 0.12, lv.z * 0.8);
      ctx.debris.spawn(tmp, _v, null);
      ctx.effects.dust(_p);
      ctx.audio.impact(_p, pr.kind === 'bench' ? 0.6 : 0.35);
    }
    // the car: a little speed scrub and a scratch
    const scrub = pr.kind === 'bench' ? 0.12 : 0.06;
    v.body.applyImpulse({ x: -lv.x * v.cfg.mass * scrub, y: 0, z: -lv.z * v.cfg.mass * scrub }, true);
    v.applyDamage(pr.kind === 'bench' ? 3 : 1.5, v.driver === 'player');
    if (v.driver === 'player') ctx.cameraRig.shake(0.1);
  }

  /** Render: water from broken hydrants. */
  render(dt: number): void {
    const cam = this.ctx.camera.position;
    for (const ch of Object.values(this.chunks)) ch.cull(cam.x, cam.z);
    if (dt <= 0) return;
    for (const f of this.fountains) {
      if (Math.hypot(f.x - cam.x, f.z - cam.z) > 90) continue;
      _p.set(f.x, CURB + 0.5, f.z);
      this.ctx.effects.water(_p, Math.min(1, f.t / 6 + 0.35));
    }
  }

  /** Debug: put everything back and stop the fountains. */
  restoreAll(): void {
    for (const pr of this.props) {
      if (!pr.broken) continue;
      pr.broken = false;
      this.chunks[pr.kind].setMatrixAt(pr.index, pr.matrix);
    }
    this.fountains.length = 0;
  }

  dispose(): void {
    for (const ch of Object.values(this.chunks)) ch.dispose();
    for (const c of this.colliders) this.ctx.physics.world.removeCollider(c, false);
    for (const g of this.geos) g.dispose();
    this.mat.dispose();
  }
}
