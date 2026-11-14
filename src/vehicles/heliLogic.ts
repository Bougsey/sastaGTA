/**
 * Pure arcade helicopter flight math (unit tested). No real aerodynamics: the stick sets
 * a target velocity and the airframe eases toward it, while pitch and roll are cosmetic
 * tilts that sell the motion.
 * Player ("mouse flight", like modern games): the nose turns toward `yawTarget` (the camera
 * direction), W/S = forward/back, A/D = strafe (bank) left/right, Space/Shift = up/down.
 * Autopilot (police): no yawTarget, `steer` turns the nose directly.
 */
import type { HeliConfig } from './configs';

export interface HeliState {
  yaw: number;
  /** + = nose down (flying forward) */
  pitch: number;
  /** + = banking right */
  roll: number;
}

export interface HeliInput {
  throttle: number; // 0..1 (W)
  brake: number; // 0..1 (S)
  steer: number; // -1..1, + = right
  lift: number; // -1..1, + = up
  /** sideways flight (-1..1, + = right); player only */
  strafe?: number;
  /** heading to turn toward (rad, the camera's), or NaN/undefined to steer with `steer` */
  yawTarget?: number;
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Turns and tilts the airframe for one step. `fwdSpeed` = current forward speed (m/s). */
export function heliStep(s: HeliState, i: HeliInput, dt: number, cfg: HeliConfig, fwdSpeed: number): void {
  // yaw increases toward local +X (left), so a right turn (steer > 0) lowers it
  let turn = clamp(i.steer, -1, 1);
  if (i.yawTarget !== undefined && Number.isFinite(i.yawTarget)) {
    // mouse flight: swing the nose toward the camera heading, easing in near it
    const diff = wrap(i.yawTarget - s.yaw);
    turn = clamp(-diff * 2.2, -1, 1);
  }
  s.yaw = wrap(s.yaw - turn * cfg.yawRate * dt);
  const strafe = clamp(i.strafe ?? 0, -1, 1);
  const tp = 0.22 * (clamp(i.throttle, 0, 1) - clamp(i.brake, 0, 1));
  // bank into turns at speed, and into sideways flight
  const tr = 0.3 * turn * Math.min(1, Math.abs(fwdSpeed) / 15 + 0.25) * (i.yawTarget !== undefined ? 0.5 : 1) + 0.26 * strafe;
  const k = 1 - Math.exp(-4 * dt);
  s.pitch += (tp - s.pitch) * k;
  s.roll += (tr - s.roll) * k;
}

/** Velocity the stick asks for (world space). Backwards flight is slower than forward. */
export function heliTargetVelocity(yaw: number, i: HeliInput, cfg: HeliConfig, out: { x: number; y: number; z: number }): void {
  const f = clamp(clamp(i.throttle, 0, 1) - clamp(i.brake, 0, 1) * 0.7, -0.35, 1) * cfg.maxSpeed;
  // right = forward rotated -90° about Y: (-cos yaw, sin yaw)
  const side = clamp(i.strafe ?? 0, -1, 1) * cfg.maxSpeed * 0.55;
  out.x = Math.sin(yaw) * f - Math.cos(yaw) * side;
  out.z = Math.cos(yaw) * f + Math.sin(yaw) * side;
  out.y = clamp(i.lift, -1, 1) * cfg.climb;
}

/** Blend factor for easing velocity toward the target (frame-rate independent). */
export function heliBlend(response: number, dt: number): number {
  return 1 - Math.exp(-response * dt);
}

/**
 * Autopilot (police helicopter): fly toward (tx, tz) and hold altitude ty. Turns first, then
 * speeds up once roughly facing the target, slowing down close in so it hovers over it.
 */
export function heliAutopilot(px: number, py: number, pz: number, yaw: number, tx: number, ty: number, tz: number, out: HeliInput): void {
  const dx = tx - px, dz = tz - pz;
  const dist = Math.hypot(dx, dz);
  const diff = wrap(Math.atan2(dx, dz) - yaw);
  out.steer = dist < 4 ? 0 : clamp(-diff * 1.6, -1, 1);
  const facing = Math.abs(diff) < 0.7;
  out.throttle = dist < 6 ? 0 : facing ? clamp((dist - 6) / 35, 0, 1) : 0.1;
  // well below the target altitude (e.g. a tower ahead): climb first, crawl forward
  if (ty - py > 8) out.throttle *= 0.15;
  out.brake = dist < 5 ? 0.4 : 0;
  out.lift = clamp((ty - py) / 4, -1, 1);
}

// ------------------------------------------------------------------ landing assist

/** below this height above the ground (m) the descent is cushioned */
export const LAND_ASSIST_HEIGHT = 10;

/**
 * Vertical speed the helicopter is allowed to have given its height above the ground (AGL):
 * descending is cushioned close to the ground so you touch down gently instead of slamming
 * in, and auto-land (L, or the pilot bailing out) brings it straight down on its own.
 */
export function landingVy(wantVy: number, agl: number, autoLand: boolean): number {
  if (autoLand) return -Math.max(1.2, Math.min(6, agl * 0.45));
  if (wantVy >= 0 || agl >= LAND_ASSIST_HEIGHT) return wantVy;
  // the closer to the ground, the gentler (about 1.5 m/s at touchdown)
  const max = 1.5 + (agl / LAND_ASSIST_HEIGHT) * 5;
  return Math.max(wantVy, -max);
}

/** On the ground (or as good as)? Auto-land ends here and an empty helicopter spools down. */
export function touchedDown(agl: number): boolean {
  return agl < 0.4;
}

// ------------------------------------------------------------------ rotor spin-up
/** rotor spin-up per second (0..1): lift-off speed (ROTOR_LIFT) after ~4 s, full a second later */
export const ROTOR_SPINUP = 0.2;
export const ROTOR_SPINDOWN = 0.22;
export const ROTOR_LIFT = 0.8;

export function rotorStep(rotor: number, powered: boolean, dt: number): number {
  return Math.min(1, Math.max(0, rotor + (powered ? ROTOR_SPINUP : -ROTOR_SPINDOWN) * dt));
}

/** How much of the climb rate the rotor allows: light on the skids at lift-off, full at speed. */
export function liftFactor(rotor: number): number {
  return Math.min(1, Math.max(0, (rotor - ROTOR_LIFT) / (1 - ROTOR_LIFT)));
}

// ------------------------------------------------------------------ momentum
/**
 * Horizontal acceleration limit (m/s²): a helicopter tilts its rotor to speed up, so it takes
 * several seconds to reach top speed and keeps drifting when you let go (inertia).
 */
export const HELI_ACCEL = 5;
export const HELI_DECEL = 4;

/**
 * Ease horizontal velocity (vx, vz) toward the target, but never change it faster than the
 * airframe can accelerate (speeding up) or shed speed (slowing down). Writes into `out`.
 */
export function heliApproach(vx: number, vz: number, tx: number, tz: number, k: number, dt: number, out: { x: number; z: number }): void {
  let dx = (tx - vx) * k, dz = (tz - vz) * k;
  const speeding = tx * tx + tz * tz > vx * vx + vz * vz;
  const max = (speeding ? HELI_ACCEL : HELI_DECEL) * dt;
  const m = Math.hypot(dx, dz);
  if (m > max) {
    dx *= max / m;
    dz *= max / m;
  }
  out.x = vx + dx;
  out.z = vz + dz;
}

/** Just off the skids the helicopter can't fly sideways yet: it climbs out first. */
export function groundEffect(agl: number): number {
  return Math.min(1, Math.max(0, (agl - 0.3) / 2.5));
}
