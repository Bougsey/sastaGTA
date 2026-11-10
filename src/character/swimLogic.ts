/**
 * Pure swimming / diving rules (unit tested). Hold Ctrl (or X) in the water to dive; you
 * have a lungful of air that runs down underwater and comes back quickly at the surface.
 * Out of air you start drowning.
 */

/** seconds of air with full lungs */
export const BREATH_MAX = 15;
/** how deep a dive goes (m below the surface) */
export const DIVE_DEPTH = 3.5;
/** health lost per second with no air left */
export const DROWN_DPS = 12;

export function breathStep(breath: number, underwater: boolean, dt: number): number {
  if (underwater) return Math.max(0, breath - dt);
  return Math.min(BREATH_MAX, breath + dt * 5); // a few big gulps refill you
}

export function drownDamage(breath: number, underwater: boolean, dt: number): number {
  return underwater && breath <= 0 ? DROWN_DPS * dt : 0;
}

/**
 * Height to use for the parachute check: over water the "ground" is the surface, not the
 * seabed (no opening a canopy a metre above the waves).
 */
export function chuteClearance(heightToGround: number, overWater: boolean, feetY: number, waterY: number): number {
  return overWater ? Math.min(heightToGround, feetY - waterY) : heightToGround;
}
