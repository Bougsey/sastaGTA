/**
 * "Game feel" helpers (pure, unit tested in tests/feel.test.ts).
 *
 * Hit-stop: a few frames of near-freeze on a moment that matters (a headshot, a kill, a big
 * crash) sells its weight. Kept short (≤ ~110 ms) so it reads as punch, not lag, and it
 * never stacks into a long stall.
 *
 * Drift cam: in a slide the chase camera swings partway toward where the car is actually
 * travelling, so you see the corner you're sliding into instead of the kerb the nose points at.
 */

export interface HitStop {
  /** real seconds left */
  t: number;
  /** time scale while it lasts */
  scale: number;
  /** real seconds before another hit-stop may start (stops machine-gun freezes) */
  cool: number;
}

export const HITSTOP_MAX = 0.11;

export function createHitStop(): HitStop {
  return { t: 0, scale: 1, cool: 0 };
}

/** Ask for a hit-stop of `seconds` at time scale `scale` (0.05 = almost frozen). */
export function triggerHitStop(h: HitStop, seconds: number, scale = 0.06): void {
  if (h.cool > 0 && h.t <= 0) return;
  const s = Math.min(HITSTOP_MAX, Math.max(0, seconds));
  if (s <= h.t) return;
  h.t = s;
  h.scale = Math.min(h.t > 0 ? h.scale : 1, scale);
  h.cool = s + 0.18;
}

/** Advance by real time; returns the time scale to use this frame. */
export function stepHitStop(h: HitStop, realDt: number): number {
  if (h.cool > 0) h.cool = Math.max(0, h.cool - realDt);
  if (h.t <= 0) return 1;
  h.t = Math.max(0, h.t - realDt);
  const sc = h.scale;
  if (h.t <= 0) h.scale = 1;
  return sc;
}

/** How long a crash freezes, from the change in speed (m/s) in the impact. 0 = none. */
export function crashHitStop(dv: number): number {
  if (dv < 14) return 0;
  return Math.min(HITSTOP_MAX, 0.04 + (dv - 14) * 0.004);
}

/**
 * Drift cam yaw offset (rad): how far to swing the chase camera from the car's heading toward
 * its velocity. `slip` = velocity direction minus heading (rad, wrapped), `speed` in m/s.
 * Nothing below a walking slide, at most ~0.35 rad (20°), and never past the slip itself.
 */
export function driftCamOffset(slip: number, speed: number): number {
  if (speed < 6) return 0;
  const a = Math.abs(slip);
  if (a < 0.08 || a > 2.2) return 0; // straight, or spinning / reversing: leave the camera alone
  const k = Math.min(1, (speed - 6) / 10) * 0.45;
  const off = Math.min(0.35, a * k);
  return Math.sign(slip) * off;
}

/**
 * Damage direction arc: where on screen (radians clockwise from straight up) to point at a
 * shooter at (sx, sz), for a camera at yaw `camYaw` (forward = (sin yaw, cos yaw)) and the
 * player at (px, pz). 0 = in front, +π/2 = to the right, ±π = behind.
 */
export function hitIndicatorAngle(camYaw: number, px: number, pz: number, sx: number, sz: number): number {
  const a = Math.atan2(sx - px, sz - pz);
  const rel = -(a - camYaw);
  return Math.atan2(Math.sin(rel), Math.cos(rel));
}

/**
 * How close a shot from (ox,oy,oz) along the unit direction (dx,dy,dz) passes to point
 * (px,py,pz): perpendicular distance, or Infinity if the point is behind the muzzle or
 * beyond `reach` metres down the line (the round hit something first).
 */
export function bulletPassDistance(
  ox: number, oy: number, oz: number, dx: number, dy: number, dz: number,
  px: number, py: number, pz: number, reach: number,
): number {
  const vx = px - ox, vy = py - oy, vz = pz - oz;
  const along = vx * dx + vy * dy + vz * dz;
  if (along <= 0 || along > reach) return Infinity;
  const cx = vx - dx * along, cy = vy - dy * along, cz = vz - dz * along;
  return Math.hypot(cx, cy, cz);
}

/** Camera roll (rad) from sideways acceleration (m/s²): a little lean into a hard corner. */
export function cornerRoll(lateralAccel: number): number {
  const r = -lateralAccel * 0.0045;
  return Math.max(-0.045, Math.min(0.045, r));
}
