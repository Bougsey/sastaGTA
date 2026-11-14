/**
 * Pure "GTA-style grip" tuning (unit tested), from the handling research in
 * docs/research/vehicle-physics.md:
 * - the rear tyres get more grip than the front (understeer bias: the car pushes wide
 *   instead of spinning); rear-drive cars need the most help, AWD the least;
 * - brakes are biased to the front (65/35), like real cars, so braking doesn't swing the tail;
 * - the handbrake is the only way to break traction in "Grip" style, and grip returns
 *   smoothly (not with a snap) when it's released;
 * - a slide that does start without the handbrake is gently straightened out.
 * "Drift" style keeps the old loose handling for players who want it.
 */

export type DrivingStyle = 'grip' | 'drift';
export type Drive = 'rear' | 'front' | 'all';

/** rear-axle friction-slip multiplier over the front */
export function rearGripBias(drive: Drive, style: DrivingStyle): number {
  if (style === 'drift') return 1;
  return drive === 'rear' ? 1.35 : drive === 'all' ? 1.15 : 1.25;
}

/** share of the braking force on each axle (per wheel multiplier around 1) */
export const BRAKE_FRONT = 1.3; // 65% of the total
export const BRAKE_REAR = 0.7; // 35%

/** seconds for rear grip to come back after the handbrake is released */
export const HANDBRAKE_RECOVERY = 0.3;

/**
 * Rear side-friction factor `t` seconds after the handbrake was let go (from the locked
 * value back to 1, smoothstep, no snap).
 */
export function handbrakeRecovery(t: number, locked: number): number {
  const x = Math.max(0, Math.min(1, t / HANDBRAKE_RECOVERY));
  const s = x * x * (3 - 2 * x);
  return locked + (1 - locked) * s;
}

/**
 * Lateral velocity damping for unintended slides (fraction of sideways speed removed this
 * step): nothing for normal cornering, more the further past ~15° the car is sliding.
 */
export function slideDamping(slipRad: number, handbrake: boolean, style: DrivingStyle, dt: number): number {
  if (handbrake || style === 'drift') return 0;
  const over = Math.abs(slipRad) - 15 * Math.PI / 180;
  if (over <= 0) return 0;
  return Math.min(0.5, (1.8 + over * 6) * dt);
}

/**
 * Drift momentum (arcade): when a sliding car's tyres bite again (handbrake released, drift
 * ending), real grip would scrub a lot of speed in a fraction of a second. Hand most of that
 * scrubbed speed back so the car carries its momentum out of the drift in the new direction.
 * Returns the horizontal speed to keep (m/s). Real braking and crashes are left alone: only
 * small per-step losses while sliding count.
 */
export function driftCarry(before: number, after: number, slipAbs: number, braking: boolean): number {
  if (braking || after >= before || slipAbs < 0.08) return after;
  const lost = before - after;
  if (lost > 1.2) return after; // a hit, not tyre scrub
  const keep = 0.8 * Math.min(1, slipAbs / 0.45);
  return after + lost * keep;
}
