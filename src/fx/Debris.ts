import * as THREE from 'three';
import type { GameContext } from '../core/GameContext';

/**
 * Car parts that broke off (bumpers, hoods, trunk lids, doors). Cosmetic only: simple
 * ballistic motion with ground bounces, no physics bodies. Pieces settle, lie there
 * for a while, then sink away. The pool is capped, so a long chase can't pile up meshes.
 */
const MAX = 32;
const LIFE = 30;
const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();

interface Piece {
  obj: THREE.Object3D;
  /** materials we cloned for this piece (disposed with it) */
  mats: THREE.Material[];
  vel: THREE.Vector3;
  spin: THREE.Vector3;
  age: number;
  /** half thickness to rest on the ground */
  rest: number;
  settled: boolean;
}

export class Debris {
  private pieces: Piece[] = [];

  constructor(private ctx: GameContext) {}

  get count(): number {
    return this.pieces.length;
  }

  /**
   * Detaches `part` from its car: re-parents a copy into the scene at its current world
   * transform and throws it with `vel` (+ some random spin). The original is hidden.
   * `cloneMat` gives the copy its own material (body-coloured panels, since the car's
   * own material is disposed with the car).
   */
  spawn(part: THREE.Object3D, vel: THREE.Vector3, cloneMat: THREE.Material | null): void {
    part.updateWorldMatrix(true, true);
    const copy = part.clone(true);
    copy.matrixAutoUpdate = true; // the source may be a fixed-matrix helper
    const mats: THREE.Material[] = [];
    if (cloneMat) {
      const m = cloneMat.clone();
      mats.push(m);
      copy.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh && mesh.material === cloneMat) mesh.material = m;
      });
    }
    part.matrixWorld.decompose(copy.position, copy.quaternion, copy.scale);
    part.visible = false;
    this.ctx.scene.add(copy);
    if (this.pieces.length >= MAX) this.remove(0);
    this.pieces.push({
      obj: copy, mats,
      vel: vel.clone().add(_v.set((Math.random() - 0.5) * 2, 2 + Math.random() * 2.5, (Math.random() - 0.5) * 2)),
      spin: new THREE.Vector3((Math.random() - 0.5) * 10, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 10),
      age: 0,
      rest: 0.06,
      settled: false,
    });
  }

  /** Visual only (render step). */
  render(dt: number): void {
    if (dt <= 0) return;
    const step = Math.min(dt, 1 / 30);
    for (let i = this.pieces.length - 1; i >= 0; i--) {
      const p = this.pieces[i];
      p.age += dt;
      if (p.age > LIFE) {
        this.remove(i);
        continue;
      }
      const o = p.obj;
      if (!p.settled) {
        p.vel.y -= 9.81 * step;
        o.position.addScaledVector(p.vel, step);
        _q.setFromEuler(_e.set(p.spin.x * step, p.spin.y * step, p.spin.z * step));
        o.quaternion.multiply(_q);
        if (o.position.y < p.rest) {
          o.position.y = p.rest;
          if (Math.abs(p.vel.y) < 1.2 && p.vel.x * p.vel.x + p.vel.z * p.vel.z < 0.6) {
            p.settled = true;
            // lie flat-ish: keep the heading, drop the tumble
            _e.setFromQuaternion(o.quaternion, 'YXZ');
            o.quaternion.setFromEuler(_e.set(Math.round(_e.x / Math.PI) * Math.PI, _e.y, 0, 'YXZ'));
          } else {
            p.vel.y = -p.vel.y * 0.3;
            p.vel.x *= 0.6;
            p.vel.z *= 0.6;
            p.spin.multiplyScalar(0.55);
          }
        }
      } else if (p.age > LIFE - 3) {
        o.position.y -= dt * 0.08; // sink away at the end
      }
    }
  }

  private remove(i: number): void {
    const p = this.pieces[i];
    this.ctx.scene.remove(p.obj);
    for (const m of p.mats) m.dispose();
    this.pieces.splice(i, 1);
  }

  dispose(): void {
    while (this.pieces.length) this.remove(this.pieces.length - 1);
  }
}
