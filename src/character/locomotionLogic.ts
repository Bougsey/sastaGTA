/**
 * On-foot momentum (pure, unit tested in tests/locomotion.test.ts).
 *
 * The old controller set the velocity straight to the target every frame: starts, stops and
 * turns snapped, the run cycle popped in and out, and a jump went wherever the keys pointed
 * mid-air. Now the ground velocity eases toward the target: quick (a jog in ~0.25 s, a stop in
 * ~0.2 s) so it never feels floaty, but with weight; reversing brakes first; in the air you
 * keep your momentum with only a little steering.
 */

/** m/s² speeding up on the ground */
export const ACCEL = 18;
/** m/s² slowing down on the ground (letting go, or pushing the other way) */
export const DECEL = 26;
/** m/s² of steering in the air */
export const AIR_ACCEL = 4;

/** Walk / jog / sprint speeds (m/s). Walk is the toggle (C / Caps Lock). */
export const WALK_SPEED = 2.0;

export interface Vel2 {
  x: number;
  z: number;
}

/**
 * Move the horizontal velocity `v` toward the target (tx, tz) for one step. Mutates and
 * returns `v`.
 */
export function approachVelocity(v: Vel2, tx: number, tz: number, grounded: boolean, dt: number): Vel2 {
  const dx = tx - v.x, dz = tz - v.z;
  const gap = Math.hypot(dx, dz);
  if (gap < 1e-6) return v;
  let a: number;
  if (!grounded) a = AIR_ACCEL;
  else {
    const tl = Math.hypot(tx, tz), vl = Math.hypot(v.x, v.z);
    // slowing down, or the target points away from where we're going: brake harder
    const opposing = vl > 0.1 && tl > 0.1 && (v.x * tx + v.z * tz) / (vl * tl) < 0.2;
    a = tl < vl - 0.05 || opposing ? DECEL : ACCEL;
  }
  const step = Math.min(gap, a * dt);
  v.x += (dx / gap) * step;
  v.z += (dz / gap) * step;
  return v;
}

/** Highest ledge (m above the feet) the player walks straight up onto, like a kerb or a step. */
export const STEP_MAX = 0.45;

/**
 * Step-up check. A ray cast straight down from `probeTop` m above the feet, just ahead of the
 * body, hit something `downHit` m below its start (< 0 = nothing). Returns how far to lift the
 * player (m) to stand on it, or 0 if it's not a step: flat ground, a hole, or too high to step.
 */
export function stepUpHeight(downHit: number, probeTop: number): number {
  if (downHit < 0) return 0;
  const h = probeTop - downHit;
  return h > 0.04 && h <= STEP_MAX ? h : 0;
}
