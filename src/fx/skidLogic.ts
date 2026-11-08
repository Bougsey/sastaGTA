/**
 * Pure skid-mark rules (unit tested): when does a tyre leave rubber on the road, and how
 * dark is the mark. Tyres mark when they slide: sideways (slip angle) in a drift or a
 * slide, or locked under braking (rear brake on a bike, the handbrake on a car).
 */

export interface SkidInput {
  /** forward speed (m/s) */
  speed: number;
  /** slip angle (rad) between heading and travel */
  slip: number;
  drifting: boolean;
  /** rear wheel locked (handbrake / bike rear brake) */
  rearLocked: boolean;
  /** hard braking deceleration (m/s²) */
  decel: number;
}

/** 0..1: how hard the tyres are scrubbing (0 = no mark). */
export function skidIntensity(i: SkidInput): number {
  const sp = Math.abs(i.speed);
  if (sp < 3) return 0;
  const side = Math.max(0, Math.abs(i.slip) - 0.14) / 0.35;
  let k = Math.min(1, side);
  if (i.drifting) k = Math.max(k, 0.6);
  if (i.rearLocked && sp > 5) k = Math.max(k, 0.75);
  // braking at the grip limit (≥ 0.9 g) leaves faint ABS-style marks
  if (i.decel > 8.8 && sp > 8) k = Math.max(k, 0.35);
  return Math.min(1, k) * Math.min(1, (sp - 3) / 6);
}

/** Minimum spacing (m) between mark segments, and the gap at which a trail restarts. */
export const SKID_STEP = 0.4;
export const SKID_BREAK = 3;

/** Should a new segment be laid from `last` to the current contact point? */
export function nextSegment(lastX: number, lastZ: number, x: number, z: number): 'skip' | 'lay' | 'restart' {
  const d = Math.hypot(x - lastX, z - lastZ);
  if (d > SKID_BREAK) return 'restart';
  return d >= SKID_STEP ? 'lay' : 'skip';
}
