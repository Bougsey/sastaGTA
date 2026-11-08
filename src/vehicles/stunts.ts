/**
 * Pure stunt scoring + nitro (unit tested). Fed once per fixed step with the player's car state.
 *  - Drift: sliding sideways at speed builds points; a combo multiplier grows the longer you hold it.
 *    Points are banked as cash once the drift ends cleanly, and lost if you crash mid-drift.
 *  - Air: time with all wheels off the ground; paid on landing.
 *  - Nitro: charged by stunts, burned while boosting.
 */

export const DRIFT_MIN_SPEED = 8;
export const DRIFT_MIN_SLIP = 0.3; // rad
export const DRIFT_MAX_SLIP = 1.45; // beyond this you're spinning, not drifting
export const DRIFT_GRACE = 0.7; // s of not-sliding before a drift is banked
export const DRIFT_MIN_POINTS = 150;
export const AIR_MIN_TIME = 0.7;
export const NITRO_BURN_TIME = 3; // s for a full tank
export const NITRO_REGEN = 0.015; // tank per second, passive

export interface StuntState {
  drifting: boolean;
  driftPoints: number;
  driftTime: number;
  combo: number;
  grace: number;
  airTime: number;
  airX: number;
  airZ: number;
  nitro: number;
  boosting: boolean;
  /** lifetime totals */
  bestDrift: number;
  bestAir: number;
}

export interface StuntInput {
  /** world velocity (m/s) */
  vx: number;
  vz: number;
  /** unit forward vector (horizontal) */
  fx: number;
  fz: number;
  x: number;
  z: number;
  wheels: number;
  /** took collision damage this step */
  crashed: boolean;
  wantBoost: boolean;
  /** car can drive (not destroyed) */
  alive: boolean;
}

export type StuntEvent =
  | { kind: 'drift'; points: number; cash: number }
  | { kind: 'driftLost'; points: number }
  | { kind: 'air'; time: number; dist: number; cash: number };

export function createStunts(): StuntState {
  return { drifting: false, driftPoints: 0, driftTime: 0, combo: 1, grace: 0, airTime: 0, airX: 0, airZ: 0, nitro: 0.5, boosting: false, bestDrift: 0, bestAir: 0 };
}

/** Slip angle (rad) between heading and travel direction, 0 when barely moving. */
export function slipAngle(vx: number, vz: number, fx: number, fz: number): number {
  const v = Math.hypot(vx, vz);
  if (v < 0.5) return 0;
  const c = Math.max(-1, Math.min(1, (vx * fx + vz * fz) / v));
  return Math.acos(c);
}

export const driftCash = (points: number) => (points >= DRIFT_MIN_POINTS ? Math.floor(points / 10) : 0);
export const airCash = (time: number, dist: number) => Math.round(time * time * 60 + dist * 2);

function resetDrift(s: StuntState): void {
  s.drifting = false;
  s.driftPoints = 0;
  s.driftTime = 0;
  s.combo = 1;
  s.grace = 0;
}

export function tickStunts(s: StuntState, dt: number, i: StuntInput): StuntEvent | null {
  let ev: StuntEvent | null = null;
  const speed = Math.hypot(i.vx, i.vz);
  const grounded = i.wheels >= 2;

  // ---- nitro
  // starting a boost needs some charge (otherwise an empty tank flickers on regen)
  s.boosting = i.alive && i.wantBoost && (s.boosting ? s.nitro > 0 : s.nitro >= 0.1);
  if (s.boosting) s.nitro = Math.max(0, s.nitro - dt / NITRO_BURN_TIME);
  else s.nitro = Math.min(1, s.nitro + NITRO_REGEN * dt);

  // ---- drift
  if (i.crashed && s.drifting) {
    ev = { kind: 'driftLost', points: Math.round(s.driftPoints) };
    resetDrift(s);
  }
  const slip = slipAngle(i.vx, i.vz, i.fx, i.fz);
  const sliding = i.alive && grounded && speed > DRIFT_MIN_SPEED && slip > DRIFT_MIN_SLIP && slip < DRIFT_MAX_SLIP;
  if (sliding) {
    s.drifting = true;
    s.grace = 0;
    s.driftTime += dt;
    s.combo = Math.min(5, 1 + Math.floor(s.driftTime / 2));
    s.driftPoints += speed * slip * 10 * s.combo * dt;
  } else if (s.drifting && grounded) {
    s.grace += dt;
    if (s.grace >= DRIFT_GRACE) {
      const pts = Math.round(s.driftPoints);
      const cash = driftCash(pts);
      if (cash > 0) {
        ev = { kind: 'drift', points: pts, cash };
        s.nitro = Math.min(1, s.nitro + pts / 2500);
        s.bestDrift = Math.max(s.bestDrift, pts);
      }
      resetDrift(s);
    }
  }

  // ---- air
  if (i.wheels === 0 && i.alive) {
    if (s.airTime === 0) {
      s.airX = i.x;
      s.airZ = i.z;
    }
    s.airTime += dt;
  } else if (grounded && s.airTime > 0) {
    const t = s.airTime;
    s.airTime = 0;
    if (t >= AIR_MIN_TIME && !i.crashed) {
      const dist = Math.hypot(i.x - s.airX, i.z - s.airZ);
      const cash = airCash(t, dist);
      s.nitro = Math.min(1, s.nitro + 0.25);
      s.bestAir = Math.max(s.bestAir, t);
      ev = { kind: 'air', time: t, dist, cash };
    }
  }
  return ev;
}
