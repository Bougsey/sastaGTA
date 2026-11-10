/** Pure helpers for IndiaAmbience (unit tested). */
import type { Pothole } from './landmarks';

/**
 * Chance that one car honks during a step of `dt` s, for a theme rate of `perMinute` honks per
 * car per minute; three times as often when it's stuck behind something.
 */
export function honkChance(perMinute: number, blocked: boolean, dt: number): number {
  return Math.min(1, (perMinute / 60) * dt * (blocked ? 3 : 1));
}

/**
 * The pothole under a vehicle's wheels (centre x/z, forward fx/fz, half width / length), or
 * null. Wheels sit near the four corners of the footprint.
 */
export function potholeHit(holes: readonly Pothole[], x: number, z: number, fx: number, fz: number, hx: number, hz: number): Pothole | null {
  const fl = Math.hypot(fx, fz) || 1;
  fx /= fl; fz /= fl;
  const reach = (hz + 1.5) ** 2;
  for (const h of holes) {
    const dx = h.x - x, dz = h.z - z;
    if (dx * dx + dz * dz > reach) continue;
    const along = dx * fx + dz * fz;
    const side = dx * fz - dz * fx;
    // a wheel track runs at ±0.8 hx along the car
    if (Math.abs(along) <= hz * 0.85 + h.r && Math.abs(Math.abs(side) - hx * 0.8) <= h.r * 0.8) return h;
  }
  return null;
}
