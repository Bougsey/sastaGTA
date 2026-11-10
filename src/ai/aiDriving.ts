import * as THREE from 'three';
import type { GameContext } from '../core/GameContext';
import { G, groups } from '../core/Physics';
import type { Vehicle } from '../vehicles/Vehicle';

const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _f = new THREE.Vector3();

/** Sets steering toward a world-space point. Returns the heading error (radians, + = left). */
export function steerTo(v: Vehicle, tx: number, tz: number, gain = 2.2): number {
  _q.copy(v.currQuat).invert();
  _v.set(tx - v.currPos.x, 0, tz - v.currPos.z).applyQuaternion(_q);
  const ang = Math.atan2(_v.x, _v.z);
  // reversing flips the steering sense
  const s = v.speed < -0.5 ? -1 : 1;
  v.controls.steer = THREE.MathUtils.clamp(-ang * gain * s, -1, 1);
  return ang;
}

/** Simple P-controller for speed. */
export function speedTo(v: Vehicle, desired: number): void {
  const err = desired - v.speed;
  if (desired <= 0.1 && Math.abs(v.speed) < 0.6) {
    v.controls.throttle = 0;
    v.controls.brake = 0;
    v.controls.handbrake = true;
    return;
  }
  v.controls.handbrake = false;
  if (err > 0) {
    v.controls.throttle = THREE.MathUtils.clamp(err * 0.35, 0.15, 1);
    v.controls.brake = 0;
  } else {
    v.controls.throttle = 0;
    v.controls.brake = err < -1.2 ? THREE.MathUtils.clamp(-err * 0.25, 0.2, 1) : 0;
  }
}

/** Distance to the nearest obstacle ahead (vehicles/walls/player/peds), or Infinity. */
export function obstacleAhead(ctx: GameContext, v: Vehicle, range: number, halfWidth = 0.6): number {
  v.forward(_f);
  const [, , hz] = v.cfg.halfExtents;
  const ox = v.currPos.x + _f.x * (hz + 0.2), oz = v.currPos.z + _f.z * (hz + 0.2);
  let best = Infinity;
  for (const side of [-halfWidth, halfWidth]) {
    const sx = ox + _f.z * side, sz = oz - _f.x * side;
    const d = ctx.physics.castRay(sx, v.currPos.y, sz, _f.x, 0, _f.z, range, groups(G.ALL, G.STATIC | G.VEHICLE), undefined, v.body);
    if (d >= 0 && d < best) best = d;
  }
  // people in front
  _q.copy(v.currQuat).invert();
  const check = (x: number, z: number) => {
    _v.set(x - v.currPos.x, 0, z - v.currPos.z).applyQuaternion(_q);
    if (_v.z > hz && _v.z < hz + range && Math.abs(_v.x) < halfWidth + 1.0) best = Math.min(best, _v.z - hz);
  };
  const p = ctx.player;
  if (!p.inVehicle && p.mode !== 'dead') check(p.position.x, p.position.z);
  for (const ped of ctx.peds.peds) if (ped.active && ped.state !== 'dead') check(ped.x, ped.z);
  // cows standing in the road: traffic waits for them
  if (ctx.animals) best = Math.min(best, ctx.animals.cowAhead(ox, oz, _f.x, _f.z, range));
  return best;
}
