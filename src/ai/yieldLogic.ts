/**
 * Pure "pull over for sirens" rule (unit tested). A car yields when an emergency vehicle
 * with its siren on is coming up behind it in roughly the same direction: it eases toward
 * the kerb and slows right down until the siren has gone past.
 */

/** how far back (m) a siren is noticed, and how far to the side it can be */
export const YIELD_RANGE = 45;
export const YIELD_LATERAL = 7;
/** extra lane offset toward the kerb (m) and speed factor while yielding */
export const YIELD_SHIFT = 1.6;
export const YIELD_SPEED = 0.25;

/**
 * Should a car at (x, z) heading (fx, fz) (unit) pull over for a siren at (sx, sz) heading
 * (sfx, sfz) (unit)? Only for sirens behind it, in its lane area, travelling the same way.
 */
export function shouldYield(x: number, z: number, fx: number, fz: number, sx: number, sz: number, sfx: number, sfz: number): boolean {
  const rx = sx - x, rz = sz - z;
  const behind = -(rx * fx + rz * fz); // + = siren is behind us
  if (behind < 2 || behind > YIELD_RANGE) return false;
  const lateral = Math.abs(rx * fz - rz * fx);
  if (lateral > YIELD_LATERAL) return false;
  return fx * sfx + fz * sfz > 0.5; // same direction of travel
}
