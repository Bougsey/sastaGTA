import * as THREE from 'three';
import type { GameContext } from '../core/GameContext';
import type { Vehicle } from '../vehicles/Vehicle';
import { nextSegment, skidIntensity } from './skidLogic';

const CAPACITY = 1600;
/** only vehicles this close to the camera leave marks (m) */
const RANGE = 90;
const Y = 0.014;
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _w = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _c = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0);
const _zero = new THREE.Matrix4().makeScale(0, 0, 0);

interface Trail {
  /** last contact point per tracked wheel (NaN = no trail yet) */
  pts: Float32Array;
}

/**
 * Rubber left on the road: thin dark strips laid behind sliding tyres (drifts, slides,
 * locked rears, limit braking). One instanced mesh used as a ring buffer, so old marks are
 * recycled and the cost is fixed. Darkness follows how hard the tyre was scrubbing.
 */
export class SkidMarks {
  private mesh: THREE.InstancedMesh;
  private next = 0;
  private trails = new Map<Vehicle, Trail>();
  private sweep = 0;
  laid = 0;

  constructor(private ctx: GameContext) {
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.mesh = new THREE.InstancedMesh(geo, mat, CAPACITY);
    for (let i = 0; i < CAPACITY; i++) {
      this.mesh.setMatrixAt(i, _zero);
      this.mesh.setColorAt(i, _c.setRGB(0.05, 0.05, 0.05));
    }
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    ctx.scene.add(this.mesh);
  }

  /** Fixed step, after physics. */
  update(): void {
    const ctx = this.ctx;
    const cam = ctx.camera.position;
    let dirty = false;
    for (const v of ctx.vehicles.list) {
      if (v.cfg.heli || v.cfg.boat || v.exploded || v.flooded) continue;
      if (v.position.distanceToSquared(cam) > RANGE * RANGE) {
        this.trails.delete(v);
        continue;
      }
      const k = v.fallen ? 0.9 : v.wheelsInContact >= 2 ? skidIntensity({
        speed: v.speed, slip: v.slip, drifting: v.drifting,
        rearLocked: (v.cfg.bike ? v.bikeBrakes.rear > 0.6 : v.controls.handbrake) && v.driver !== 'none',
        decel: v.cfg.bike ? v.bikeDecelV : 0,
      }) : 0;
      let tr = this.trails.get(v);
      if (k <= 0) {
        if (tr) tr.pts.fill(NaN);
        continue;
      }
      if (!tr) {
        tr = { pts: new Float32Array(8).fill(NaN) };
        this.trails.set(v, tr);
      }
      // contact patches: the two rear tyres (bikes: one line down the middle; a fallen bike scrapes its side)
      const cfg = v.cfg;
      const n = cfg.bike ? 1 : 2;
      for (let w = 0; w < n; w++) {
        // where the rear tyre really touches (road, sidewalk, ramp...); bikes: between the
        // two rear raycasts; a fallen bike scrapes along under its middle
        let y = Y;
        if (v.fallen) {
          _w.set(0, 0, 0).applyQuaternion(v.currQuat).add(v.currPos);
          y = Math.max(Y, v.currPos.y - 0.25);
        } else if (cfg.bike) {
          if (!v.wheelContact(2, _w) || !v.wheelContact(3, _v2)) continue;
          _w.add(_v2).multiplyScalar(0.5);
          y = _w.y + Y;
        } else {
          if (!v.wheelContact(2 + w, _w)) continue;
          y = _w.y + Y;
        }
        const o = w * 2;
        const lxp = tr.pts[o], lzp = tr.pts[o + 1];
        if (Number.isNaN(lxp)) {
          tr.pts[o] = _w.x;
          tr.pts[o + 1] = _w.z;
          continue;
        }
        const step = nextSegment(lxp, lzp, _w.x, _w.z);
        if (step === 'skip') continue;
        if (step === 'lay') {
          const dx = _w.x - lxp, dz = _w.z - lzp;
          const len = Math.hypot(dx, dz);
          _q.setFromAxisAngle(UP, Math.atan2(dx, dz));
          _p.set((lxp + _w.x) / 2, y, (lzp + _w.z) / 2);
          _s.set(cfg.bike ? 0.16 : Math.max(0.18, cfg.wheelWidth * 0.9), 1, len + 0.05);
          this.mesh.setMatrixAt(this.next, _m.compose(_p, _q, _s));
          const shade = 0.16 - 0.12 * k; // darker for harder scrubbing
          this.mesh.setColorAt(this.next, _c.setRGB(shade, shade, shade));
          this.next = (this.next + 1) % CAPACITY;
          this.laid++;
          dirty = true;
        }
        tr.pts[o] = _w.x;
        tr.pts[o + 1] = _w.z;
      }
    }
    if (dirty) {
      this.mesh.instanceMatrix.needsUpdate = true;
      if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    }
    // forget vehicles that were removed
    if (++this.sweep > 120) {
      this.sweep = 0;
      for (const v of this.trails.keys()) if (!this.ctx.vehicles.list.includes(v)) this.trails.delete(v);
    }
  }

  /** Debug: wipe the road clean. */
  clear(): void {
    for (let i = 0; i < CAPACITY; i++) this.mesh.setMatrixAt(i, _zero);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.trails.clear();
  }

  dispose(): void {
    this.ctx.scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}
