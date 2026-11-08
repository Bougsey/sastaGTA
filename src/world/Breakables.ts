import * as THREE from 'three';
import type { GameContext } from '../core/GameContext';
import type { Breakable } from './City';
import { propHit } from './breakLogic';

const CELL = 16;
const RESPAWN = 45;
const DEBRIS = 10;
const _zero = new THREE.Matrix4().makeScale(0, 0, 0);
const _fwd = new THREE.Vector3();
const _axis = new THREE.Vector3();
const _p = new THREE.Vector3();

interface Debris {
  group: THREE.Group;
  b: Breakable | null;
  t: number;
  axis: THREE.Vector3;
  angle: number;
  vel: number;
}

/**
 * Knock-over props. Streetlights don't collide with cars physically (see City); instead every
 * moving car is tested against nearby poles here. A hit snaps the pole over in the direction
 * of travel, scrubs a little speed and dents the car slightly. Poles return after a while.
 */
export class Breakables {
  private grid = new Map<number, number[]>();
  private indexed = 0;
  private debris: Debris[] = [];
  private poleGeo = new THREE.BoxGeometry(0.16, 6.5, 0.16).translate(0, 3.25, 0);
  private armGeo = new THREE.BoxGeometry(1, 0.12, 1);
  private lampGeo = new THREE.BoxGeometry(0.7, 0.18, 0.4);
  /** props knocked over (for stats/debug) */
  broken = 0;

  constructor(private ctx: GameContext) {
    for (let i = 0; i < DEBRIS; i++) {
      const g = new THREE.Group();
      const pole = new THREE.Mesh(this.poleGeo, ctx.city.poleMat);
      pole.castShadow = true;
      const arm = new THREE.Mesh(this.armGeo, ctx.city.poleMat);
      const lamp = new THREE.Mesh(this.lampGeo, ctx.city.lampMat);
      g.add(pole, arm, lamp);
      g.visible = false;
      ctx.scene.add(g);
      this.debris.push({ group: g, b: null, t: 0, axis: new THREE.Vector3(), angle: 0, vel: 0 });
    }
  }

  private key(cx: number, cz: number): number {
    return (cx + 512) * 1024 + (cz + 512);
  }

  /** Districts build lazily, so index any breakables added since last time. */
  private reindex(): void {
    const list = this.ctx.city.breakables;
    for (; this.indexed < list.length; this.indexed++) {
      const b = list[this.indexed];
      const k = this.key(Math.floor(b.x / CELL), Math.floor(b.z / CELL));
      let cell = this.grid.get(k);
      if (!cell) this.grid.set(k, (cell = []));
      cell.push(this.indexed);
    }
  }

  /** Fixed step (before physics, so the car's speed loss applies this step). */
  update(dt: number): void {
    const ctx = this.ctx;
    this.reindex();
    const list = ctx.city.breakables;
    for (const v of ctx.vehicles.list) {
      if (v.exploded || Math.abs(v.speed) < 2.5) continue;
      if (v.currPos.y - v.cfg.halfExtents[1] > 4) continue; // passing over the top of the pole
      const p = v.position;
      v.forward(_fwd);
      const fl = Math.hypot(_fwd.x, _fwd.z) || 1;
      const fx = _fwd.x / fl, fz = _fwd.z / fl;
      const [hx, , hz] = v.cfg.halfExtents;
      const cx = Math.floor(p.x / CELL), cz = Math.floor(p.z / CELL);
      for (let ox = -1; ox <= 1; ox++)
        for (let oz = -1; oz <= 1; oz++) {
          const cell = this.grid.get(this.key(cx + ox, cz + oz));
          if (!cell) continue;
          for (const i of cell) {
            const b = list[i];
            if (b.broken) continue;
            if (propHit(b.x - p.x, b.z - p.z, fx, fz, hx, hz, 0.25)) this.knock(b, v);
          }
        }
    }

    // respawn when nobody is looking closely
    const pl = ctx.player.position;
    for (const d of this.debris) {
      const b = d.b;
      if (!b) continue;
      b.timer += dt;
      if (b.timer > RESPAWN && Math.hypot(b.x - pl.x, b.z - pl.z) > 60) {
        b.broken = false;
        for (const part of b.parts) {
          part.mesh.setMatrixAt(part.index, part.matrix);
          part.mesh.instanceMatrix.needsUpdate = true;
        }
        d.b = null;
        d.group.visible = false;
      }
    }
  }

  private knock(b: Breakable, v: import('../vehicles/Vehicle').Vehicle): void {
    const ctx = this.ctx;
    b.broken = true;
    b.timer = 0;
    this.broken++;
    for (const part of b.parts) {
      part.mesh.setMatrixAt(part.index, _zero);
      part.mesh.instanceMatrix.needsUpdate = true;
    }
    // falling debris: reuse the oldest slot if all are busy (that pole respawns early)
    let d = this.debris.find((x) => !x.b);
    if (!d) {
      d = this.debris.reduce((a, c) => (c.b!.timer > a.b!.timer ? c : a));
      const old = d.b!;
      old.broken = false;
      for (const part of old.parts) {
        part.mesh.setMatrixAt(part.index, part.matrix);
        part.mesh.instanceMatrix.needsUpdate = true;
      }
    }
    const lv = v.body.linvel();
    const sp = Math.hypot(lv.x, lv.z) || 1;
    d.b = b;
    d.t = 0;
    d.angle = 0;
    d.vel = Math.min(4, sp * 0.18); // initial tip rate (rad/s) from the impact
    // topple in the direction the car is moving: axis = up × travel
    d.axis.set(lv.z / sp, 0, -lv.x / sp);
    const g = d.group;
    g.position.set(b.x, 0.15, b.z);
    g.quaternion.identity();
    const [arm, lamp] = [g.children[1], g.children[2]];
    arm.position.set(b.nx * 1.2, 6.4, b.nz * 1.2);
    arm.scale.set(Math.abs(b.nx) * 2.4 + 0.12, 1, Math.abs(b.nz) * 2.4 + 0.12);
    lamp.position.set(b.nx * 2.3, 6.25, b.nz * 2.3);
    g.visible = true;

    // the car: lose some speed, a small dent, sparks and a clang
    const scrub = 0.18;
    v.body.applyImpulse({ x: -lv.x * v.cfg.mass * scrub, y: 0, z: -lv.z * v.cfg.mass * scrub }, true);
    v.applyDamage(Math.min(8, 2 + sp * 0.12), v.driver === 'player');
    _p.set(b.x, 0.8, b.z);
    ctx.effects.sparks(_p, 14);
    ctx.audio.impact(_p, 0.55);
    ctx.audio.ricochet(_p, true);
    if (v.driver === 'player') ctx.cameraRig.shake(0.18);
  }

  /** Debug: put every knocked-over prop back. */
  restoreAll(): void {
    for (const d of this.debris) {
      const b = d.b;
      if (!b) continue;
      b.broken = false;
      for (const part of b.parts) {
        part.mesh.setMatrixAt(part.index, part.matrix);
        part.mesh.instanceMatrix.needsUpdate = true;
      }
      d.b = null;
      d.group.visible = false;
    }
  }

  /** Render: animate falling poles (simple hinge at the base with gravity + one bounce). */
  render(dt: number): void {
    for (const d of this.debris) {
      if (!d.b || d.angle >= Math.PI / 2 - 0.02 && d.vel === 0) continue;
      d.t += dt;
      d.vel += 9 * Math.sin(Math.max(0.05, d.angle)) * dt * 1.4 + 0.6 * dt;
      d.angle += d.vel * dt;
      const flat = Math.PI / 2 - 0.04;
      if (d.angle >= flat) {
        d.angle = flat;
        d.vel = d.vel > 1.2 ? -d.vel * 0.25 : 0; // small bounce, then rest
      }
      d.group.quaternion.setFromAxisAngle(_axis.copy(d.axis), d.angle);
    }
  }

  dispose(): void {
    for (const d of this.debris) this.ctx.scene.remove(d.group);
    this.poleGeo.dispose();
    this.armGeo.dispose();
    this.lampGeo.dispose();
  }
}
