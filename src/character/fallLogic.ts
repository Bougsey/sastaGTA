/**
 * Pure fall damage (unit tested). The on-foot controller uses a game gravity of 20 m/s²
 * (snappier jumps than real 9.8), so impact speed is first converted back to the height
 * of the drop, then real-world numbers apply: a ~3 m drop (≈7.7 m/s in real gravity) is
 * where injuries start, ~9–10 m (≈13 m/s) breaks bones, and around 15–16 m is lethal for
 * an unprotected landing. Arcade softening: small hops and stair drops are free.
 */

/** drops shorter than this (m) cost nothing */
export const FALL_SAFE_HEIGHT = 3.5;
/** drops this high (m) or more are fatal */
export const FALL_LETHAL_HEIGHT = 16;
/** from this height (m) you're knocked down for a moment on landing */
export const FALL_STAGGER_HEIGHT = 5.5;

/** Height (m) of a free fall that ends at `impactSpeed` (m/s) under `gravity` (m/s²). */
export function dropHeight(impactSpeed: number, gravity: number): number {
  const v = Math.max(0, impactSpeed);
  return (v * v) / (2 * Math.max(0.1, gravity));
}

/** Damage (0..maxHealth) for landing after a drop of `height` m. */
export function fallDamage(height: number, maxHealth = 100): number {
  if (height <= FALL_SAFE_HEIGHT) return 0;
  const t = Math.min(1, (height - FALL_SAFE_HEIGHT) / (FALL_LETHAL_HEIGHT - FALL_SAFE_HEIGHT));
  return Math.round(maxHealth * Math.pow(t, 1.3));
}

// ------------------------------------------------------------------ parachute

/** a canopy's steady descent rate (m/s) and glide speed (m/s) */
export const CHUTE_SINK = 3.2;
export const CHUTE_GLIDE = 8;
/** you need this much air under you (m) and to be falling to pull the cord */
export const CHUTE_MIN_HEIGHT = 6;

export function canOpenChute(heightAboveGround: number, velY: number): boolean {
  return heightAboveGround >= CHUTE_MIN_HEIGHT && velY < -2;
}

/** Vertical speed under an open canopy: drag pulls the fall toward the sink rate. */
export function chuteVelY(velY: number, dt: number): number {
  return velY + (-CHUTE_SINK - velY) * Math.min(1, dt * 2.5);
}

// ------------------------------------------------------------------ slow-motion jumps

/** A jump earns the slow-motion moment when it's fast, high and properly airborne. */
export function bigJump(speed: number, heightAboveGround: number, airTime: number): boolean {
  return Math.abs(speed) > 22 && heightAboveGround > 3 && airTime > 0.3;
}
export const SLOWMO_SCALE = 0.3;
export const SLOWMO_TIME = 1.4; // real seconds
