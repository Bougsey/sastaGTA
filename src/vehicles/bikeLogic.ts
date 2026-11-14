/**
 * Pure motorbike braking / grip model (unit tested).
 *
 * Based on the "friction circle": a tyre has one grip budget (≈ μ·g of acceleration) shared
 * between cornering and braking, so √(a_brake² + a_lat²) ≤ μ·g. Hard braking leaves less grip
 * for turning and vice versa. On a bike most braking comes from the front (weight shifts
 * forward); asking the front for more than the grip left over while leaned over locks it
 * and the bike tucks under: a "lowside" crash. The rear brake alone manages ~0.4 g and
 * locks easily, which lets the rear step out (a controllable slide).
 *
 * Brake inputs are keys (on/off), so pressure ramps like a rider squeezing the lever.
 */

export const G = 9.81;
/** tyre-road friction coefficient (dry asphalt, sport tyres) */
export const BIKE_MU = 1.1;
/**
 * Bike geometry for the limits below (wheelbase p, CG height h, CG distance b from the rear
 * contact patch), from the classic braking analysis (Cossalter, dynamotion.it):
 * - front only: a = μ·g·b / (p − μ·h), capped by pitching over the front at a = g·b/h = 1 g
 * - rear only:  a = μ·g·b / (p + μ·h)   (the rear unloads as weight transfers forward)
 */
export const BIKE_P = 1.4, BIKE_H = 0.7, BIKE_B = 0.7;
export function frontOnlyLimitG(mu = BIKE_MU): number {
  return Math.min(BIKE_B / BIKE_H, (mu * BIKE_B) / Math.max(0.05, BIKE_P - mu * BIKE_H));
}
export function rearOnlyLimitG(mu = BIKE_MU): number {
  return (mu * BIKE_B) / (BIKE_P + mu * BIKE_H);
}
/** decelerations each brake can produce at full pressure (fraction of g) */
export const FRONT_BRAKE_G = frontOnlyLimitG();
export const REAR_BRAKE_G = rearOnlyLimitG();
/** front braking while leaned yaws the bike into the turn (rad/s per g of front braking) */
export const FRONT_BRAKE_TUCK_YAW = 0.35;
/** off-throttle engine braking (fraction of g) */
export const ENGINE_BRAKE_G = 0.1;
/** seconds of front overload (lock) before the bike goes down */
export const LOWSIDE_TIME = 0.2;

export interface BikeBrakeState {
  /** lever pressures 0..1 */
  front: number;
  rear: number;
  /** seconds the front has been asked for more grip than it has */
  overload: number;
}

export function createBikeBrakes(): BikeBrakeState {
  return { front: 0, rear: 0, overload: 0 };
}

/** Ramps the lever pressures toward the inputs (squeeze in ~0.35 s, release fast). */
export function bikeBrakeStep(s: BikeBrakeState, frontIn: number, rearIn: number, dt: number): void {
  const ramp = (p: number, target: number, up: number) => (target > p ? Math.min(target, p + up * dt) : Math.max(target, p - 8 * dt));
  s.front = ramp(s.front, Math.max(0, Math.min(1, frontIn)), 2.9);
  s.rear = ramp(s.rear, Math.max(0, Math.min(1, rearIn)), 6);
}

/** Longitudinal grip (m/s²) left over while cornering at `aLat` m/s² (friction circle). */
export function gripLeft(aLat: number, mu = BIKE_MU): number {
  const max = mu * G;
  return Math.sqrt(Math.max(0, max * max - aLat * aLat));
}

/**
 * Deceleration (m/s², ≥ 0) the brakes produce right now, and whether the front is being
 * asked for more than its share of the remaining grip (it's locking).
 */
export function bikeDecel(s: BikeBrakeState, aLat: number, throttle: number): { decel: number; frontOver: boolean; rearLocked: boolean } {
  const left = gripLeft(aLat);
  const front = s.front * FRONT_BRAKE_G * G;
  const rear = s.rear * REAR_BRAKE_G * G;
  const engine = throttle < 0.05 ? ENGINE_BRAKE_G * G : 0;
  const demand = front + rear + engine;
  // a locked tyre slides at a bit less than peak grip
  const decel = Math.min(demand, left * 0.95);
  return { decel, frontOver: front > left * 0.92, rearLocked: s.rear > 0.6 };
}

/**
 * Tracks front overload; true when the front has been locked long enough to tuck while the
 * bike is leaned over and moving (a straight-line stop at full brake is fine).
 */
export function lowside(s: BikeBrakeState, frontOver: boolean, dt: number, speed: number, lean: number): boolean {
  s.overload = frontOver ? s.overload + dt : Math.max(0, s.overload - dt * 2);
  return s.overload > LOWSIDE_TIME && Math.abs(speed) > 7 && Math.abs(lean) > 0.2;
}

/**
 * Visual pitch (rad, + = nose up): the nose dives under braking, the rear lifts into a
 * stoppie at the limit, and full throttle at low speed brings the front up (wheelie).
 */
export function bikePitch(decel: number, frontPressure: number, throttle: number, speed: number): number {
  const dive = -Math.min(0.07, (decel / G) * 0.07);
  const stoppie = frontPressure > 0.95 && decel > 0.9 * G && speed > 4 ? -0.16 * Math.min(1, (decel / G - 0.9) * 10) : 0;
  const wheelie = throttle > 0.9 && speed > 1 && speed < 14 ? 0.22 * (1 - speed / 14) : 0;
  return dive + stoppie + wheelie;
}

// ------------------------------------------------------------------ wheelies & air tricks

/**
 * Wheelie balance: the front rises when drive torque (more in the low gears) plus leaning
 * back beats the bike's weight trying to drop it; the brake brings it down. Past ~66° the
 * bike loops out. `lean` = 1 while the player holds the wheelie key.
 */
export interface WheelieState {
  /** front-wheel angle (rad, 0 = both wheels down) and its rate */
  angle: number;
  rate: number;
  /** metres covered on the back wheel this wheelie */
  dist: number;
}
export const WHEELIE_LOOP_OUT = 1.15;
export const WHEELIE_MIN_SCORE = 12;

export function createWheelie(): WheelieState {
  return { angle: 0, rate: 0, dist: 0 };
}

/**
 * Advances the wheelie. Returns 'loop' when it went over backwards, 'ended' when the front
 * came down after a scoring wheelie (read `dist` first, it resets next step), else null.
 */
export function wheelieStep(s: WheelieState, lean: number, throttle: number, brake: number, speed: number, dt: number): 'loop' | 'ended' | null {
  const sp = Math.abs(speed);
  const gearTorque = Math.max(0.25, Math.min(1, 1 - sp / 45)); // low gears lift harder
  const lift = throttle * (lean > 0 ? 13 : 1.5) * gearTorque + (lean > 0 && sp > 2 ? 2.4 : 0);
  const weight = 7.2 * Math.cos(s.angle);
  const down = brake * 14 + (lean > 0 ? 0 : 3);
  let acc = lift - weight - down;
  if (s.angle <= 0 && acc < 0) acc = 0; // front wheel resting on the road
  s.rate = (s.rate + acc * dt) * Math.exp(-1.1 * dt);
  s.angle += s.rate * dt;
  if (s.angle > WHEELIE_LOOP_OUT) {
    s.angle = s.rate = s.dist = 0;
    return 'loop';
  }
  if (s.angle > 0.15) s.dist += sp * dt;
  if (s.angle <= 0) {
    s.angle = 0;
    s.rate = Math.max(0, s.rate);
    if (s.dist > 0) {
      const scored = s.dist >= WHEELIE_MIN_SCORE;
      if (!scored) s.dist = 0;
      return scored ? 'ended' : null;
    }
  }
  return null;
}

/** Air tricks: rotation accumulated while airborne (rad, signed). */
export interface AirTrick {
  pitch: number;
  yaw: number;
}

/** What a landing scores: whole flips (+ = front flip) and half-spins of yaw. */
export function trickResult(t: AirTrick): { flips: number; spins: number; name: string } {
  const flips = Math.round(t.pitch / (2 * Math.PI));
  const spins = Math.floor(Math.abs(t.yaw) / (2 * Math.PI) + 0.15);
  const parts: string[] = [];
  if (flips) parts.push(`${flips > 0 ? 'FRONTFLIP' : 'BACKFLIP'}${Math.abs(flips) > 1 ? ` x${Math.abs(flips)}` : ''}`);
  if (spins) parts.push(`${spins * 360}`);
  return { flips, spins, name: parts.join(' + ') };
}

/** Landed on the wheels? (bike's up vector y, 1 = upright) */
export function cleanLanding(upY: number): boolean {
  return upY > 0.4; // within ~66° of upright
}

/** wheels off for this long before it counts as a jump (air tricks + landing check) */
export const AIR_TRICK_DELAY = 0.3;
export function isRealJump(airTime: number): boolean {
  return airTime >= AIR_TRICK_DELAY;
}

// ------------------------------------------------------------------ rear-brake slides

/** a locked rear (Space) slid past this angle (rad) at speed for SLIDE_CRASH_TIME s goes down */
export const SLIDE_CRASH_ANGLE = 1.0;
export const SLIDE_CRASH_TIME = 0.45;
export const SLIDE_CRASH_SPEED = 9;

/** Builds up while the slide is out of control; true when the rider loses it. */
export function slideCrash(state: { slideOver: number }, rearLocked: boolean, slip: number, speed: number, dt: number): boolean {
  const over = rearLocked && Math.abs(slip) > SLIDE_CRASH_ANGLE && Math.abs(speed) > SLIDE_CRASH_SPEED;
  state.slideOver = over ? state.slideOver + dt : Math.max(0, state.slideOver - dt * 2);
  return state.slideOver > SLIDE_CRASH_TIME;
}

/** How loud the tyre squeal is (0..1) with the rear locked: skids from walking pace up. */
export function rearSkidLevel(rearBrake: number, speed: number): number {
  if (rearBrake < 0.6) return 0;
  return Math.min(1, Math.max(0, (Math.abs(speed) - 2) / 12)) * 0.8;
}

export interface RiderPose {
  /** extra roll into the turn (rad, same sign as lean) */
  roll: number;
  /** sideways shift of the hips off the seat (m, same sign as lean) */
  hang: number;
  /** forward pitch of the rider relative to the bike (rad, + = chest down) */
  pitch: number;
  /** rider height offset (m): crouched tuck at speed, sitting up when slow */
  rise: number;
}

/**
 * Rider body language (visual only): hang off into corners, counter-lean in a rear slide,
 * lean forward to hold a wheelie, get thrown forward under hard braking, tuck at speed and
 * sit up when slow.
 */
export function riderPose(lean: number, pitch: number, speed: number, decelG: number, slip: number, rearLocked: boolean): RiderPose {
  const s = Math.abs(speed);
  const tuck = Math.min(1, Math.max(0, (s - 14) / 20));
  const slow = Math.max(0, 1 - s / 4);
  const counter = rearLocked ? -Math.max(-0.5, Math.min(0.5, slip)) * 0.6 : 0;
  return {
    roll: lean * 0.45 + counter,
    hang: Math.max(-0.16, Math.min(0.16, lean * 0.25)),
    pitch: Math.max(0, pitch) * 0.7 + Math.min(0.35, decelG * 0.3) + tuck * 0.18 - slow * 0.35,
    rise: -tuck * 0.06 + slow * 0.04,
  };
}
