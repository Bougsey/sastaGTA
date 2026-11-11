/**
 * Pure arcade aeroplane flight math (unit tested in tests/plane.test.ts). Fun, not a sim:
 * - W / S: throttle / brake (airbrake in the air). Speed is the only "engine" state.
 * - Space / Shift: nose up / nose down. Hands off = level flight.
 * - A / D: bank and turn (taxi steering on the ground).
 * - Below the stall speed in the air the nose drops and the plane sinks until it speeds up.
 * - It lifts off when rolling faster than the take-off speed with the nose up.
 * - Touching down gently, wings level, gear down is a landing; too hard or crooked is a crash.
 * Yaw convention matches the cars and helicopters: forward = (sin yaw, cos yaw); a right
 * turn lowers yaw. pitch + = nose up, roll + = banking right.
 */
import type { PlaneConfig } from './configs';

export interface PlaneState {
  yaw: number;
  pitch: number;
  roll: number;
  /** airspeed / ground roll speed along the nose (m/s) */
  speed: number;
  airborne: boolean;
  stalled: boolean;
  gearDown: boolean;
  /** visual gear position (0 up .. 1 down) */
  gear: number;
}

export interface PlaneInput {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1..1, + = right
  lift: number; // -1..1, + = nose up
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

export const MAX_PITCH_UP = 0.5;
export const MAX_PITCH_DOWN = 0.45;
export const MAX_BANK = 0.8;
export const STALL_PITCH = -0.5;

export function createPlaneState(yaw = 0): PlaneState {
  return { yaw, pitch: 0, roll: 0, speed: 0, airborne: false, stalled: false, gearDown: true, gear: 1 };
}

/**
 * One fixed step. `powered` = someone is flying it and the engine works (`power` 0..1
 * scales thrust for a damaged engine).
 */
export function planeStep(s: PlaneState, i: PlaneInput, dt: number, cfg: PlaneConfig, powered: boolean, power = 1): void {
  const thr = powered ? clamp(i.throttle, 0, 1) * power : 0;
  const brk = powered ? clamp(i.brake, 0, 1) : 0;
  const steer = powered ? clamp(i.steer, -1, 1) : 0;
  const lift = powered ? clamp(i.lift, -1, 1) : 0;
  const top = cfg.maxSpeed * (s.gearDown ? 0.88 : 1);
  s.gear += ((s.gearDown ? 1 : 0) - s.gear) * ease(3, dt);

  if (!s.airborne) {
    // ground roll: thrust, wheel brakes, rolling drag; steer like a (slow) car
    s.speed += (thr * cfg.accel - brk * cfg.brake - (thr > 0 ? 0 : 1.2)) * dt;
    s.speed = clamp(s.speed, 0, top);
    s.yaw = wrap(s.yaw - steer * cfg.taxiTurn * Math.min(1, s.speed / 6) * dt);
    s.roll += (0 - s.roll) * ease(6, dt);
    // rotate: the nose only comes up once there's enough air over the wing
    const canRotate = s.speed >= cfg.takeoffSpeed * 0.92;
    const tp = canRotate && lift > 0 ? lift * 0.22 : 0;
    s.pitch += (tp - s.pitch) * ease(3, dt);
    s.stalled = false;
    if (s.speed >= cfg.takeoffSpeed && s.pitch > 0.06) s.airborne = true;
    return;
  }

  // in the air
  if (s.stalled) {
    if (s.speed > cfg.stallSpeed * 1.2) s.stalled = false;
  } else if (s.speed < cfg.stallSpeed) s.stalled = true;
  const tp = s.stalled ? STALL_PITCH : lift >= 0 ? lift * MAX_PITCH_UP : lift * MAX_PITCH_DOWN;
  s.pitch += (tp - s.pitch) * ease(s.stalled ? 1.6 : cfg.pitchRate, dt);
  s.roll += (steer * MAX_BANK - s.roll) * ease(cfg.rollRate, dt);
  // banked turn: the more bank, the faster the turn
  s.yaw = wrap(s.yaw - (s.roll / MAX_BANK) * cfg.turnRate * dt);
  // thrust and airbrake; climbing bleeds speed, diving builds it; a little drag when gliding
  s.speed += (thr * cfg.accel - brk * cfg.brake * 0.6 - (thr > 0 ? 0 : 1.6) - Math.sin(s.pitch) * 9) * dt;
  s.speed = clamp(s.speed, 0, top * (s.pitch < -0.1 ? 1.15 : 1));
}

/** World-space velocity for the current state (y only meaningful in the air). */
export function planeVelocity(s: PlaneState, cfg: PlaneConfig, out: { x: number; y: number; z: number }): void {
  const h = Math.cos(s.pitch) * s.speed;
  out.x = Math.sin(s.yaw) * h;
  out.z = Math.cos(s.yaw) * h;
  // lift fades below the take-off speed (mushing), and a stall drops like a stone
  const mush = Math.max(0, cfg.takeoffSpeed - s.speed) * 0.45;
  out.y = s.airborne ? Math.sin(s.pitch) * s.speed - mush - (s.stalled ? 8 : 0) : 0;
}

export type Touchdown = 'landed' | 'hard' | 'belly' | 'crash';

/** descent rates (m/s, positive down) */
export const HARD_LANDING = 6;
export const CRASH_LANDING = 12;

/**
 * Wheels (or belly) meet the ground at descent rate `sink` (m/s, + = down).
 * Too fast, nose-first or on a wingtip is a crash; firm is a hard landing (damage);
 * gear up is a belly landing (damage, but you walk away).
 */
export function touchdown(s: PlaneState, sink: number): Touchdown {
  if (sink > CRASH_LANDING || s.pitch < -0.32 || Math.abs(s.roll) > 0.6) return 'crash';
  if (!s.gearDown) return 'belly';
  return sink > HARD_LANDING ? 'hard' : 'landed';
}

/** Damage for each touchdown kind (vehicle health is 0..100). */
export const TOUCHDOWN_DAMAGE: Record<Touchdown, number> = { landed: 0, hard: 22, belly: 38, crash: 999 };

/** Settle onto the wheels after a survivable touchdown. */
export function settle(s: PlaneState): void {
  s.airborne = false;
  s.stalled = false;
  s.pitch = 0;
  s.roll = 0;
}

/** Flying into something: the airframe lost this much forward speed in one step → wreck. */
export function isAirCrash(expectedSpeed: number, actualSpeed: number): boolean {
  return expectedSpeed > 18 && expectedSpeed - actualSpeed > 14;
}

/** Past the edge of the map (leaving the city's airspace)? */
export function leftAirspace(x: number, z: number, half: number, margin: number, southLimit: number, beyond = 220): boolean {
  const lim = half + margin + beyond;
  return Math.abs(x) > lim + 150 || z < -lim || z > southLimit + beyond;
}
