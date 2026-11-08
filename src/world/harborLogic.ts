/**
 * Pure harbor + boat math (unit tested). The sea lies south of the seawall: two piers stick
 * out into it (cars can drive onto them, and off the end), boats are moored beside them,
 * and a small lighthouse island sits offshore. Boats use an arcade model like the
 * helicopter: the hull keeps its world velocity, thrust pushes along the bow, sideways slip
 * bleeds off with "grip" (less with the handbrake, so you can power-slide), and pitch/roll
 * are cosmetic (bow rise when planing, banking into turns).
 */

/** sea surface height (matches the water mesh) */
export const WATER_Y = -0.6;
/** feet height while swimming (head and shoulders above the surface) */
export const SWIM_Y = WATER_Y - 1.25;
/** sea floor (sunk cars come to rest here) */
export const SEA_FLOOR_Y = -8;

export interface Pier { x: number; z0: number; z1: number; halfW: number }
export interface Mooring { x: number; z: number; yaw: number }
export interface Island { x: number; z: number; r: number; top: number }

export interface Harbor {
  /** seawall line (z); the sea is south of it (z bigger) */
  wallZ: number;
  /** sea limits (boats are walled in) */
  minX: number;
  maxX: number;
  maxZ: number;
  piers: Pier[];
  moorings: Mooring[];
  island: Island;
}

export interface HarborCity {
  half: number;
  roadCenters: number[];
}

/** City margin used by City.ts for the ground and walls. */
export const CITY_MARGIN = 60;

export function harborLayout(L: HarborCity): Harbor {
  const wallZ = L.half + 10;
  const rc = L.roadCenters;
  // piers line up with two north–south roads so you can drive straight onto them
  const px = [rc[Math.max(1, Math.floor(rc.length * 0.25))], rc[Math.min(rc.length - 2, Math.floor(rc.length * 0.7))]];
  const piers: Pier[] = px.map((x) => ({ x, z0: wallZ, z1: wallZ + 42, halfW: 3.5 }));
  const moorings: Mooring[] = [];
  for (const p of piers) {
    // one boat each side, bow out to sea (yaw 0 = facing +z)
    moorings.push({ x: p.x + p.halfW + 2.2, z: p.z0 + 14, yaw: 0 });
    moorings.push({ x: p.x - p.halfW - 2.2, z: p.z0 + 30, yaw: 0 });
  }
  const island: Island = { x: (px[0] + px[1]) / 2 + 30, z: wallZ + 165, r: 26, top: 1.1 };
  const edge = L.half + CITY_MARGIN + 150;
  return { wallZ, minX: -edge, maxX: edge, maxZ: wallZ + 270, piers, moorings, island };
}

export function onPier(h: Harbor, x: number, z: number, pad = 0): Pier | null {
  for (const p of h.piers) if (Math.abs(x - p.x) < p.halfW + pad && z > p.z0 - 1 && z < p.z1 + pad) return p;
  return null;
}

export function onIsland(h: Harbor, x: number, z: number, pad = 0): boolean {
  return Math.hypot(x - h.island.x, z - h.island.z) < h.island.r + pad;
}

/** Open water at (x, z): south of the seawall, not on a pier or the island. */
export function inSea(h: Harbor, x: number, z: number): boolean {
  return z > h.wallZ + 0.4 && !onPier(h, x, z) && !onIsland(h, x, z);
}

/** Distance (m) from (x, z) to the nearest land you can stand on: quay, pier or island. */
export function distToLand(h: Harbor, x: number, z: number): number {
  let d = Math.max(0, z - h.wallZ);
  for (const p of h.piers) {
    const dx = Math.max(0, Math.abs(x - p.x) - p.halfW);
    const dz = Math.max(0, z - p.z1, p.z0 - z);
    d = Math.min(d, Math.hypot(dx, dz));
  }
  d = Math.min(d, Math.max(0, Math.hypot(x - h.island.x, z - h.island.z) - h.island.r));
  return d;
}

/**
 * Nearest dry spot to stand on within `maxDist` (climbing out of the water, getting off a
 * boat), or null. y = the surface height there.
 */
export function dryPoint(h: Harbor, x: number, z: number, maxDist: number): { x: number; z: number; y: number } | null {
  // reach is measured to the land's edge; the spot returned is a little way in from it
  let best: { x: number; z: number; y: number } | null = null;
  let bd = maxDist;
  const consider = (edge: number, cx: number, cz: number, cy: number) => {
    if (edge <= bd) {
      bd = edge;
      best = { x: cx, z: cz, y: cy };
    }
  };
  // quay (just north of the seawall top)
  consider(Math.max(0, z - h.wallZ), x, h.wallZ - 1.2, 0);
  for (const p of h.piers) {
    const ex = Math.max(0, Math.abs(x - p.x) - p.halfW), ez = Math.max(0, z - p.z1);
    const cx = Math.max(p.x - p.halfW + 0.7, Math.min(p.x + p.halfW - 0.7, x));
    const cz = Math.max(p.z0 + 0.7, Math.min(p.z1 - 0.7, z));
    consider(Math.hypot(ex, ez), cx, cz, 0);
  }
  const is = h.island;
  const d = Math.hypot(x - is.x, z - is.z);
  const a = Math.atan2(z - is.z, x - is.x);
  const ir = Math.min(d, is.r - 1.5);
  consider(Math.max(0, d - is.r), is.x + Math.cos(a) * ir, is.z + Math.sin(a) * ir, is.top);
  return best;
}

/** Gentle swell height at (x, z) and time t (s). */
export function waveHeight(x: number, z: number, t: number): number {
  return 0.07 * Math.sin(x * 0.11 + t * 1.3) + 0.05 * Math.sin(z * 0.17 - t * 0.9) + 0.03 * Math.sin((x + z) * 0.31 + t * 2.1);
}

// ------------------------------------------------------------------ boats
export interface BoatConfig {
  /** top speed (m/s) */
  maxSpeed: number;
  /** thrust acceleration (m/s²) */
  accel: number;
  /** turn rate at speed (rad/s) */
  turnRate: number;
  /** how fast sideways slip bleeds off (1/s) */
  grip: number;
  /** hull centre height above the water line (m) */
  draft: number;
  /** police boat: light bar */
  police?: boolean;
}

export interface BoatState {
  yaw: number;
  /** + = nose down (heli convention); planing lifts the bow (negative) */
  pitch: number;
  /** + = banking right */
  roll: number;
}

export interface BoatInput {
  throttle: number;
  brake: number;
  steer: number; // + = right
  handbrake: boolean;
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * One step of the boat model. `vel` is the hull's current world velocity (x/z), updated in
 * place to the new target velocity. Returns the new forward speed (m/s).
 */
export function boatStep(s: BoatState, i: BoatInput, dt: number, cfg: BoatConfig, vel: { x: number; z: number }): number {
  const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw);
  const fwd0 = vel.x * fx + vel.z * fz;
  const th = clamp(i.throttle, 0, 1), br = clamp(i.brake, 0, 1);
  // rudder needs water flowing past it: little turning at a standstill, reversed going backwards
  const flow = clamp(Math.abs(fwd0) / 7, 0.18, 1) * (fwd0 < -0.5 ? -1 : 1);
  const turn = clamp(i.steer, -1, 1) * cfg.turnRate * flow * (i.handbrake ? 1.45 : 1);
  s.yaw = wrap(s.yaw - turn * dt);
  // the hull turns but its momentum doesn't: split the world velocity along the new heading
  const nx = Math.sin(s.yaw), nz = Math.cos(s.yaw);
  let fwd = vel.x * nx + vel.z * nz;
  let side = vel.x * nz - vel.z * nx;
  // thrust / reverse / drag
  if (th > 0.01) fwd += Math.min(cfg.accel * th * dt, Math.max(0, cfg.maxSpeed * th - fwd));
  else if (br > 0.01) {
    const target = -cfg.maxSpeed * 0.3 * br;
    fwd += Math.max(-cfg.accel * 1.3 * dt, Math.min(0, target - fwd));
  }
  fwd *= Math.exp(-(th > 0.01 ? 0.05 : 0.45) * dt);
  // sideways slip bleeds off; the handbrake lets the stern swing out (power slide)
  side *= Math.exp(-(i.handbrake ? cfg.grip * 0.22 : cfg.grip) * dt);
  vel.x = nx * fwd + nz * side;
  vel.z = nz * fwd - nx * side;
  // cosmetics: bow rises over the planing hump, then settles; banks into turns
  const r = clamp(fwd / cfg.maxSpeed, -1, 1);
  const hump = Math.sin(Math.PI * clamp(r * 1.8, 0, 1));
  const tp = -(0.02 + 0.07 * hump * th + 0.03 * Math.max(0, r));
  const tr = 0.16 * clamp(i.steer, -1, 1) * clamp(Math.abs(fwd) / 14, 0, 1);
  const k = 1 - Math.exp(-3 * dt);
  s.pitch += (tp - s.pitch) * k;
  s.roll += (tr - s.roll) * k;
  return fwd;
}

/** Vertical velocity that keeps the hull floating at `targetY` (a damped spring). */
export function buoyancyVy(y: number, vy: number, targetY: number, dt: number): number {
  const want = clamp((targetY - y) * 5, -6, 4);
  return vy + (want - vy) * Math.min(1, dt * 6);
}

/** Police boat autopilot: head for (tx, tz), slowing down when close. */
export function boatAutopilot(px: number, pz: number, yaw: number, tx: number, tz: number, out: BoatInput): void {
  const dx = tx - px, dz = tz - pz;
  const dist = Math.hypot(dx, dz);
  const diff = wrap(Math.atan2(dx, dz) - yaw);
  out.steer = clamp(-diff * 1.8, -1, 1);
  out.throttle = dist < 8 ? 0 : Math.abs(diff) < 1.2 ? clamp((dist - 8) / 30, 0.25, 1) : 0.3;
  out.brake = dist < 6 ? 0.5 : 0;
  out.handbrake = Math.abs(diff) > 1.4 && dist > 15;
}
