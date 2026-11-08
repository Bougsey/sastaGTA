/**
 * Pure body motion on the suspension (unit tested). Real cars' bodies pitch and roll on
 * their springs: the nose dives under braking, squats under acceleration and the body leans
 * out of a corner. Each axis is a damped spring (natural frequency ~1.5–2 Hz, damping ratio
 * ~0.4–0.6 for road cars) driven by the acceleration the chassis feels. Visual only.
 */

export interface BodyMotion {
  /** + = nose up (squat), − = nose down (dive) */
  pitch: number;
  pitchVel: number;
  /** + = rolled toward +X (the left side down) */
  roll: number;
  rollVel: number;
}

export interface Suspension {
  /** body pitch per g of longitudinal acceleration (rad) */
  pitchPerG: number;
  /** body roll per g of lateral acceleration (rad) */
  rollPerG: number;
  /** natural frequency (Hz) and damping ratio */
  freq: number;
  damping: number;
}

export const ROAD_CAR: Suspension = { pitchPerG: 0.045, rollPerG: 0.06, freq: 1.7, damping: 0.45 };
export const SPORTS_CAR: Suspension = { pitchPerG: 0.025, rollPerG: 0.032, freq: 2.4, damping: 0.6 };
export const TALL_VAN: Suspension = { pitchPerG: 0.06, rollPerG: 0.09, freq: 1.3, damping: 0.4 };

export function createBodyMotion(): BodyMotion {
  return { pitch: 0, pitchVel: 0, roll: 0, rollVel: 0 };
}

const G = 9.81;
const MAX = 0.14;

/** One step of a damped spring toward `target` (semi-implicit Euler, stable at 60 Hz). */
function spring(x: number, v: number, target: number, s: Suspension, dt: number): [number, number] {
  const w = 2 * Math.PI * s.freq;
  const a = -w * w * (x - target) - 2 * s.damping * w * v;
  const nv = v + a * dt;
  return [Math.max(-MAX, Math.min(MAX, x + nv * dt)), nv];
}

/**
 * Advance the body. `aLong` = forward acceleration (m/s², − when braking), `aLat` =
 * sideways acceleration toward +X (m/s²). Braking dives the nose, accelerating squats it,
 * cornering rolls the body away from the turn.
 */
export function bodyStep(b: BodyMotion, aLong: number, aLat: number, s: Suspension, dt: number): void {
  const pt = Math.max(-MAX, Math.min(MAX, (aLong / G) * s.pitchPerG));
  // the body leans away from the direction it's being pushed (a push toward +X rolls it −X down)
  const rt = Math.max(-MAX, Math.min(MAX, (-aLat / G) * s.rollPerG));
  [b.pitch, b.pitchVel] = spring(b.pitch, b.pitchVel, pt, s, dt);
  [b.roll, b.rollVel] = spring(b.roll, b.rollVel, rt, s, dt);
}
