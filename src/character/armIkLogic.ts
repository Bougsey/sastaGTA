import * as THREE from 'three';
import type { WeaponId } from '../combat/weapons/configs';

/**
 * How a two-handed gun sits when aimed: `butt` is where the stock ends (gun-local z, the grip is
 * the origin), so it can be tucked into the shoulder; `fore` is where the support hand holds it.
 * `onShoulder` guns (the bazooka) rest on top of the shoulder instead.
 */
export interface GunHold {
  butt: number;
  fore: number;
  onShoulder?: boolean;
}
export const GUN_HOLD: Partial<Record<WeaponId, GunHold>> = {
  rifle: { butt: -0.28, fore: 0.24 },
  shotgun: { butt: -0.33, fore: 0.3 },
  smg: { butt: -0.17, fore: 0.14 },
  sniper: { butt: -0.33, fore: 0.34 },
  rpg: { butt: -0.32, fore: 0.22, onShoulder: true },
};

const _u = new THREE.Vector3();
const _p = new THREE.Vector3();

/**
 * Two-bone IK: where the elbow goes so a shoulder at `a` reaches `t` with an upper arm of `lab`
 * and a forearm of `lcb`, bending toward `pole`. Out-of-reach targets get a straight arm.
 */
export function elbowPosition(a: THREE.Vector3, t: THREE.Vector3, lab: number, lcb: number, pole: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  _u.subVectors(t, a);
  const lat = THREE.MathUtils.clamp(_u.length(), 1e-4, (lab + lcb) * 0.999);
  _u.normalize();
  // pole direction with the part along the reach removed
  _p.copy(pole).addScaledVector(_u, -pole.dot(_u));
  if (_p.lengthSq() < 1e-8) {
    // pole lies along the reach: any direction square to it will do
    if (Math.abs(_u.y) < 0.9) _p.set(0, -1, 0).addScaledVector(_u, _u.y);
    else _p.set(0, 0, 1).addScaledVector(_u, -_u.z);
  }
  _p.normalize();
  const cosA = THREE.MathUtils.clamp((lab * lab + lat * lat - lcb * lcb) / (2 * lab * lat), -1, 1);
  const sinA = Math.sqrt(1 - cosA * cosA);
  return out.copy(a).addScaledVector(_u, cosA * lab).addScaledVector(_p, sinA * lab);
}
