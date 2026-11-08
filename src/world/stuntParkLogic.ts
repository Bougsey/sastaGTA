/**
 * Pure stunt-park + unique-stunt-jump logic (unit tested in tests/stuntPark.test.ts).
 *
 * The park fills the north half of the west grass strip (between the outer ring road and the
 * west boundary wall, north of the helipad and the Spray & Go). Two lanes run north–south:
 *  - lane A (next to the road) heading north: three kickers, then the mega ramp gap jump;
 *  - a banked 180° turn at the north end swings you into lane B;
 *  - lane B heading south: a half-pipe, a canyon gap jump, a table-top and a quarter-pipe.
 *
 * Every piece is described as surface patches (quads); the system builds the meshes from the
 * visual patches and one convex-hull collider per solid patch (the quad plus its projection
 * onto the ground, so nothing can be driven under).
 *
 * Unique stunt jumps (GTA style): a launch zone on the upper part of a ramp with a minimum speed
 * along the ramp, then a landing zone. Taking off armed and landing inside the zone completes it.
 */
import type { RampDef } from './Ramps';
import { STUNT_JUMP_COUNT } from '../progress/progressLogic';

export { STUNT_JUMP_COUNT };

interface LayoutLike {
  half: number;
}

export const GRAV = 9.81;
/** z of the park's south end (keeps clear of the west helipad at z -20 and the Spray & Go at z -60) */
export const PARK_SOUTH_Z = -100;

// ------------------------------------------------------------------ pieces
export interface WedgePiece {
  kind: 'wedge';
  name: string;
  /** low edge centre */
  x: number;
  z: number;
  /** rises along yaw (0 = +Z) */
  yaw: number;
  length: number;
  width: number;
  height: number;
  /** main paint colour (hex) */
  paint: number;
}

/** Flat box top (table-top deck) from along 0..length at `height`. */
export interface DeckPiece {
  kind: 'deck';
  name: string;
  x: number;
  z: number;
  yaw: number;
  length: number;
  width: number;
  height: number;
  paint: number;
}

/** Quarter pipe: a circular transition starting tangent to the ground at (x, z), curving up along yaw. */
export interface QuarterPiece {
  kind: 'quarter';
  name: string;
  x: number;
  z: number;
  yaw: number;
  radius: number;
  width: number;
  /** angle at the coping (rad, < PI/2) */
  maxAngle: number;
  paint: number;
}

/** Half pipe: U channel starting at (x, z) (centre of the open end), running `length` along yaw. */
export interface HalfPipePiece {
  kind: 'halfpipe';
  name: string;
  x: number;
  z: number;
  yaw: number;
  length: number;
  /** flat bottom width */
  flat: number;
  radius: number;
  maxAngle: number;
  paint: number;
}

/**
 * Banked 180° turn north of (cx, cz): enters heading north at x = cx + rMid, exits heading
 * south at x = cx - rMid. Straight transitions of length `trans` (south of cz) twist the
 * surface from flat to the full bank angle and back.
 */
export interface BankPiece {
  kind: 'bank';
  name: string;
  cx: number;
  cz: number;
  rIn: number;
  rOut: number;
  /** bank angle (rad): the outside edge is higher */
  bank: number;
  trans: number;
  paint: number;
}

export type ParkPiece = WedgePiece | DeckPiece | QuarterPiece | HalfPipePiece | BankPiece;

export interface StuntParkLayout {
  pieces: ParkPiece[];
  /** park area (the asphalt pad, trees kept out) */
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** map blip / label position */
  blipX: number;
  blipZ: number;
  /** entrance (south end of lane A, facing north): debug teleport + sign */
  entryX: number;
  entryZ: number;
  entryYaw: number;
  laneA: number;
  laneB: number;
}

export const PAINT = {
  concrete: 0xb9b5ac,
  yellow: 0xe8b81c,
  orange: 0xf07a1a,
  red: 0xd23a2a,
  blue: 0x3d7fc4,
  teal: 0x2bb3a3,
  white: 0xf2f0ea,
  dark: 0x2a2b2e,
  pad: 0x4d5054,
} as const;

/** Park pieces, deterministic from the city size. */
export function stuntParkLayout(L: LayoutLike): StuntParkLayout {
  const h = L.half;
  const laneA = -(h + 13); // next to the ring road
  const laneB = -(h + 47); // next to the west wall
  const cx = (laneA + laneB) / 2;
  const rMid = (laneA - laneB) / 2; // 17
  const cz = -(h + 35);
  const trans = 14;
  const n0 = cz + trans; // where both lanes meet the bank transitions
  const S = Math.PI; // yaw PI = rising toward -z (heading north); yaw 0 = rising toward +z

  const pieces: ParkPiece[] = [];
  // ---- lane A (heading north, so ramps rise toward -z: yaw PI). South to north:
  const megaLandLow = n0 + 40; // flat outrun before the bank
  const megaLandLen = 40, megaGap = 22, megaLen = 24;
  const megaLip = megaLandLow + megaLandLen + megaGap;
  const megaLow = megaLip + megaLen;
  const bigLow = megaLow + 87;
  const midLow = bigLow + 60;
  const smallLow = midLow + 45;
  pieces.push(
    { kind: 'wedge', name: 'kicker-s', x: laneA, z: smallLow, yaw: S, length: 6, width: 6, height: 1.2, paint: PAINT.yellow },
    { kind: 'wedge', name: 'kicker-m', x: laneA, z: midLow, yaw: S, length: 9, width: 7, height: 2.2, paint: PAINT.yellow },
    { kind: 'wedge', name: 'kicker-l', x: laneA, z: bigLow, yaw: S, length: 12, width: 8, height: 3.4, paint: PAINT.orange },
    { kind: 'wedge', name: 'mega-launch', x: laneA, z: megaLow, yaw: S, length: megaLen, width: 9, height: 6.5, paint: PAINT.red },
    // landing ramp: its low end is north, rising south toward the gap (yaw 0)
    { kind: 'wedge', name: 'mega-landing', x: laneA, z: megaLandLow, yaw: 0, length: megaLandLen, width: 12, height: 6, paint: PAINT.red },
  );
  // ---- the banked turn
  pieces.push({ kind: 'bank', name: 'bank', cx, cz, rIn: rMid - 5, rOut: rMid + 5, bank: (32 * Math.PI) / 180, trans, paint: PAINT.concrete });
  // ---- lane B (heading south: ramps rise toward +z, yaw 0). North to south:
  const hpStart = n0 + 8, hpLen = 60;
  const gapLow = hpStart + hpLen + 20, gapLen = 14, gapGap = 18, gapLandLen = 26;
  const gapLandLow = gapLow + gapLen + gapGap + gapLandLen;
  const tableLow = gapLandLow + 42;
  pieces.push(
    { kind: 'halfpipe', name: 'halfpipe', x: laneB, z: hpStart, yaw: 0, length: hpLen, flat: 8, radius: 4.5, maxAngle: (80 * Math.PI) / 180, paint: PAINT.blue },
    { kind: 'wedge', name: 'canyon-launch', x: laneB, z: gapLow, yaw: 0, length: gapLen, width: 8, height: 3.5, paint: PAINT.teal },
    { kind: 'wedge', name: 'canyon-landing', x: laneB, z: gapLandLow, yaw: S, length: gapLandLen, width: 11, height: 3, paint: PAINT.teal },
    { kind: 'wedge', name: 'table-up', x: laneB, z: tableLow, yaw: 0, length: 8, width: 8, height: 2, paint: PAINT.yellow },
    { kind: 'deck', name: 'table-deck', x: laneB, z: tableLow + 8, yaw: 0, length: 10, width: 8, height: 2, paint: PAINT.concrete },
    { kind: 'wedge', name: 'table-down', x: laneB, z: tableLow + 28, yaw: S, length: 10, width: 8, height: 2, paint: PAINT.yellow },
    { kind: 'quarter', name: 'quarter', x: laneB, z: PARK_SOUTH_Z - 50, yaw: 0, radius: 6, width: 14, maxAngle: (78 * Math.PI) / 180, paint: PAINT.blue },
  );
  return {
    pieces,
    minX: -(h + 58), maxX: -(h + 2), minZ: -(h + 58), maxZ: PARK_SOUTH_Z,
    blipX: cx, blipZ: (cz + PARK_SOUTH_Z) / 2,
    entryX: laneA, entryZ: PARK_SOUTH_Z + 2, entryYaw: Math.PI,
    laneA, laneB,
  };
}

/** True if (x, z) is in the park area (+ pad): keeps trees and props out. */
export function inStuntPark(P: StuntParkLayout, x: number, z: number, pad = 2): boolean {
  return x > P.minX - pad && x < P.maxX + pad && z > P.minZ - pad && z < P.maxZ + pad;
}

// ------------------------------------------------------------------ surfaces
/** A surface quad: 4 corners (x, y, z) × 4 = 12 numbers, in order a0, b0, b1, a1. */
export interface Patch {
  pts: number[];
  color: number;
}

export interface PieceSurfaces {
  /** one convex-hull collider each (quad + its ground projection) */
  solids: Patch[];
  /** render quads (may be split finer than the solids, for paint stripes) */
  visuals: Patch[];
}

/** local (across, y, along) → world, for a piece at (x, z) facing yaw */
function toWorld(out: number[], x: number, z: number, yaw: number, across: number, y: number, along: number): void {
  const s = Math.sin(yaw), c = Math.cos(yaw);
  out.push(x + across * c + along * s, y, z - across * s + along * c);
}

/** quad from two cross-sections (each: across0, y0, across1, y1 at `along`) */
function localQuad(x: number, z: number, yaw: number, a0: number, ya0: number, b0: number, yb0: number, al0: number, a1: number, ya1: number, b1: number, yb1: number, al1: number, color: number): Patch {
  const pts: number[] = [];
  toWorld(pts, x, z, yaw, a0, ya0, al0);
  toWorld(pts, x, z, yaw, b0, yb0, al0);
  toWorld(pts, x, z, yaw, b1, yb1, al1);
  toWorld(pts, x, z, yaw, a1, ya1, al1);
  return { pts, color };
}

const smooth = (t: number) => t * t * (3 - 2 * t);

export function pieceSurfaces(p: ParkPiece): PieceSurfaces {
  const solids: Patch[] = [];
  const visuals: Patch[] = [];
  if (p.kind === 'wedge' || p.kind === 'deck') {
    const w = p.width / 2, H = p.height, Lg = p.length;
    const y0 = p.kind === 'wedge' ? 0 : H;
    solids.push(localQuad(p.x, p.z, p.yaw, -w, y0, w, y0, 0, -w, H, w, H, Lg, p.paint));
    // painted bands across the ramp, a white lip at the top
    const bands = p.kind === 'wedge' ? Math.max(3, Math.round(Lg / 1.6)) : 1;
    for (let i = 0; i < bands; i++) {
      const t0 = i / bands, t1 = (i + 1) / bands;
      const color = p.kind === 'deck' ? p.paint : i === bands - 1 ? PAINT.white : i % 2 ? PAINT.dark : p.paint;
      visuals.push(localQuad(p.x, p.z, p.yaw, -w, y0 + (H - y0) * t0, w, y0 + (H - y0) * t0, Lg * t0, -w, y0 + (H - y0) * t1, w, y0 + (H - y0) * t1, Lg * t1, color));
    }
  } else if (p.kind === 'quarter') {
    const w = p.width / 2, R = p.radius, n = 10;
    for (let i = 0; i < n; i++) {
      const f0 = (p.maxAngle * i) / n, f1 = (p.maxAngle * (i + 1)) / n;
      const q = localQuad(p.x, p.z, p.yaw, -w, R * (1 - Math.cos(f0)), w, R * (1 - Math.cos(f0)), R * Math.sin(f0), -w, R * (1 - Math.cos(f1)), w, R * (1 - Math.cos(f1)), R * Math.sin(f1), i === n - 1 ? PAINT.red : i % 3 === 2 ? PAINT.white : p.paint);
      solids.push(q);
      visuals.push(q);
    }
    // coping deck on top
    const top = R * (1 - Math.cos(p.maxAngle)), back = R * Math.sin(p.maxAngle);
    const deck = localQuad(p.x, p.z, p.yaw, -w, top, w, top, back, -w, top, w, top, back + 2.5, PAINT.concrete);
    solids.push(deck);
    visuals.push(deck);
  } else if (p.kind === 'halfpipe') {
    const R = p.radius, n = 9, Lg = p.length, f = p.flat / 2;
    for (const side of [-1, 1]) {
      for (let i = 0; i < n; i++) {
        const f0 = (p.maxAngle * i) / n, f1 = (p.maxAngle * (i + 1)) / n;
        const a0 = side * (f + R * Math.sin(f0)), a1 = side * (f + R * Math.sin(f1));
        const y0 = R * (1 - Math.cos(f0)), y1 = R * (1 - Math.cos(f1));
        // cross-section is across; the quad runs along the whole length
        const q = localQuad(p.x, p.z, p.yaw, a0, y0, a1, y1, 0, a0, y0, a1, y1, Lg, i === n - 1 ? PAINT.white : i % 2 ? PAINT.concrete : p.paint);
        solids.push(q);
        visuals.push(q);
      }
      const top = R * (1 - Math.cos(p.maxAngle)), edge = side * (f + R * Math.sin(p.maxAngle));
      const deck = localQuad(p.x, p.z, p.yaw, edge, top, edge + side * 1.8, top, 0, edge, top, edge + side * 1.8, top, Lg, PAINT.concrete);
      solids.push(deck);
      visuals.push(deck);
    }
  } else {
    // bank: one strip of cross-sections (inner point at ground, outer point raised)
    const secs: number[][] = [];
    const nt = 8, na = 24;
    const span = p.rOut - p.rIn;
    for (let j = 0; j <= nt; j++) {
      const t = j / nt;
      const hgt = span * Math.tan(p.bank * smooth(t));
      const z = p.cz + p.trans * (1 - t);
      secs.push([p.cx + p.rIn, 0, z, p.cx + p.rOut, hgt, z]);
    }
    const H = span * Math.tan(p.bank);
    for (let i = 1; i <= na; i++) {
      const th = (Math.PI * i) / na;
      const c = Math.cos(th), s = Math.sin(th);
      secs.push([p.cx + p.rIn * c, 0, p.cz - p.rIn * s, p.cx + p.rOut * c, H, p.cz - p.rOut * s]);
    }
    for (let j = 1; j <= nt; j++) {
      const t = j / nt;
      const hgt = span * Math.tan(p.bank * smooth(1 - t));
      const z = p.cz + p.trans * t;
      secs.push([p.cx - p.rIn, 0, z, p.cx - p.rOut, hgt, z]);
    }
    for (let k = 0; k + 1 < secs.length; k++) {
      const s0 = secs[k], s1 = secs[k + 1];
      solids.push({ pts: [s0[0], s0[1], s0[2], s0[3], s0[4], s0[5], s1[3], s1[4], s1[5], s1[0], s1[1], s1[2]], color: p.paint });
      // visual: concrete with a red/white kerb along the top edge
      const lerp = (a: number[], t: number) => [a[0] + (a[3] - a[0]) * t, a[1] + (a[4] - a[1]) * t, a[2] + (a[5] - a[2]) * t];
      const m0 = lerp(s0, 0.86), m1 = lerp(s1, 0.86);
      visuals.push({ pts: [s0[0], s0[1], s0[2], ...m0, ...m1, s1[0], s1[1], s1[2]], color: p.paint });
      visuals.push({ pts: [...m0, s0[3], s0[4], s0[5], s1[3], s1[4], s1[5], ...m1], color: k % 2 ? PAINT.red : PAINT.white });
    }
  }
  return { solids, visuals };
}

/** Convex hull points for a solid patch: the quad plus its projection just below the ground. */
export function hullPoints(p: Patch, floor = -0.3): Float32Array {
  const out = new Float32Array(24);
  for (let i = 0; i < 4; i++) {
    out[i * 3] = p.pts[i * 3];
    out[i * 3 + 1] = p.pts[i * 3 + 1];
    out[i * 3 + 2] = p.pts[i * 3 + 2];
    out[12 + i * 3] = p.pts[i * 3];
    out[12 + i * 3 + 1] = floor;
    out[12 + i * 3 + 2] = p.pts[i * 3 + 2];
  }
  return out;
}

export interface Bounds { minX: number; maxX: number; minZ: number; maxZ: number; maxY: number }

/** Axis-aligned footprint of a piece (from its solid patches). */
export function pieceBounds(p: ParkPiece): Bounds {
  const b: Bounds = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity, maxY: 0 };
  for (const s of pieceSurfaces(p).solids) {
    for (let i = 0; i < 4; i++) {
      const x = s.pts[i * 3], y = s.pts[i * 3 + 1], z = s.pts[i * 3 + 2];
      b.minX = Math.min(b.minX, x); b.maxX = Math.max(b.maxX, x);
      b.minZ = Math.min(b.minZ, z); b.maxZ = Math.max(b.maxZ, z);
      b.maxY = Math.max(b.maxY, y);
    }
  }
  return b;
}

export function boundsOverlap(a: Bounds, b: Bounds, eps = 0.01): boolean {
  return a.minX < b.maxX - eps && b.minX < a.maxX - eps && a.minZ < b.maxZ - eps && b.minZ < a.maxZ - eps;
}

// ------------------------------------------------------------------ unique stunt jumps
/** Oriented rectangle on the ground: centre, heading (0 = +Z), half sizes along/across. */
export interface Zone {
  x: number;
  z: number;
  yaw: number;
  halfLen: number;
  halfW: number;
}

export interface StuntJumpDef {
  /** save id (index; never reorder) */
  id: number;
  name: string;
  launch: Zone;
  landing: Zone;
  /** horizontal speed along the ramp needed in the launch zone (m/s) */
  minSpeed: number;
  /** the ramp: for the debug teleport and the launch flags */
  ramp: { x: number; z: number; yaw: number; length: number; width: number; height: number };
  /** distance of the gap to clear (m past the lip, 0 = plain kicker) */
  gap: number;
  /** height of the landing surface at the end of the gap (m) */
  landHeight: number;
}

export const STUNT_JUMP_CASH = 500;
export const STUNT_JUMP_XP = 150;
/** shortest flight that counts (filters bumps at the lip) */
export const MIN_AIR = 0.35;
/** leaving the launch zone on the ground for longer than this disarms the jump */
export const ARM_GRACE = 0.6;
/** a flight longer than this is something else (fell off a roof?) */
export const MAX_AIR = 12;

type RampLike = { x: number; z: number; yaw: number; length: number; width: number; height: number };

function zoneAlong(r: RampLike, a0: number, a1: number, halfW: number): Zone {
  const mid = (a0 + a1) / 2;
  return { x: r.x + Math.sin(r.yaw) * mid, z: r.z + Math.cos(r.yaw) * mid, yaw: r.yaw, halfLen: (a1 - a0) / 2, halfW };
}

/** Launch zone: the upper 60% of the ramp plus a little past the lip. */
function launchZone(r: RampLike): Zone {
  return zoneAlong(r, r.length * 0.4, r.length + 1.5, r.width / 2 + 0.5);
}

function kickerJump(id: number, name: string, r: RampLike, minSpeed: number, a0 = 12, a1 = 70): StuntJumpDef {
  return { id, name, launch: launchZone(r), landing: zoneAlong(r, r.length + a0, r.length + a1, r.width / 2 + 6), minSpeed, ramp: r, gap: 0, landHeight: 0 };
}

/** Gap jump: land on (or past) `land`, whose high end faces the launch ramp. */
function gapJump(id: number, name: string, r: RampLike, land: RampLike, minSpeed: number): StuntJumpDef {
  const dx = land.x - r.x, dz = land.z - r.z;
  const landLow = dx * Math.sin(r.yaw) + dz * Math.cos(r.yaw); // along of the landing ramp's low end
  const gapEnd = landLow - land.length;
  return {
    id, name, launch: launchZone(r), minSpeed, ramp: r,
    landing: zoneAlong(r, gapEnd - 1, landLow + 25, land.width / 2 + 3),
    gap: gapEnd - r.length, landHeight: land.height,
  };
}

/**
 * The unique stunt jumps: three in the park and four on the older outer-strip ramps
 * (`ramps` = rampLayout(L)). Ids are save indices: append only.
 */
export function stuntJumpDefs(P: StuntParkLayout, ramps: RampDef[]): StuntJumpDef[] {
  const w = (name: string) => P.pieces.find((p) => p.name === name) as WedgePiece;
  const out = [
    kickerJump(0, 'Park big kicker', w('kicker-l'), 20, 12, 62),
    gapJump(1, 'Mega ramp', w('mega-launch'), w('mega-landing'), 26),
    gapJump(2, 'Canyon gap', w('canyon-launch'), w('canyon-landing'), 22),
    kickerJump(3, 'North strip send', ramps[1], 20),
    kickerJump(4, 'North strip return', ramps[3], 18),
    gapJump(5, 'East gap', ramps[4], ramps[5], 32),
    kickerJump(6, 'West launch', ramps[6], 22),
  ];
  return out.slice(0, STUNT_JUMP_COUNT);
}

/** True if (x, z) is inside zone z. */
export function inZone(zn: Zone, x: number, z: number): boolean {
  const s = Math.sin(zn.yaw), c = Math.cos(zn.yaw);
  const dx = x - zn.x, dz = z - zn.z;
  return Math.abs(dx * s + dz * c) <= zn.halfLen && Math.abs(dx * c - dz * s) <= zn.halfW;
}

/** Speed at the lip after climbing `height` (energy loss only, no engine). */
export function lipSpeed(v: number, height: number): number {
  return Math.sqrt(Math.max(0, v * v - 2 * GRAV * height));
}

/** Horizontal flight distance off a ramp lip at speed v and angle `ang`, from height h0 down to h1. */
export function flightDistance(v: number, ang: number, h0: number, h1: number): number {
  const vh = v * Math.cos(ang), vy = v * Math.sin(ang);
  const disc = vy * vy + 2 * GRAV * (h0 - h1);
  if (disc < 0) return 0;
  return vh * ((vy + Math.sqrt(disc)) / GRAV);
}

/** Where a jump taken at `speed` comes down (along the ramp axis, from its low end). */
export function predictedLanding(d: StuntJumpDef, speed: number): number {
  const r = d.ramp;
  return r.length + flightDistance(lipSpeed(speed, r.height), Math.atan2(r.height, r.length), r.height, d.landHeight);
}

// ------------------------------------------------------------------ tracker
export interface JumpTracker {
  /** 0 idle, 1 armed (launch zone at speed), 2 airborne */
  phase: 0 | 1 | 2;
  jump: number;
  /** armed: seconds on the ground outside the launch zone */
  outside: number;
  air: number;
  /** jump index whose "too slow" hint was last shown (-1 = none) */
  warned: number;
}

export interface JumpSample {
  x: number;
  z: number;
  vx: number;
  vz: number;
  wheels: number;
  /** player driving a car or bike that's still in one piece */
  ok: boolean;
}

export type JumpEvent = { kind: 'done' | 'miss' | 'slow'; jump: number };

export function createTracker(): JumpTracker {
  return { phase: 0, jump: -1, outside: 0, air: 0, warned: -1 };
}

function reset(t: JumpTracker): void {
  t.phase = 0;
  t.jump = -1;
  t.outside = 0;
  t.air = 0;
}

/** One fixed step. Returns an event when a jump completes / is missed, or a "too slow" hint. */
export function stepJumps(t: JumpTracker, s: JumpSample, defs: readonly StuntJumpDef[], dt: number): JumpEvent | null {
  if (!s.ok) {
    reset(t);
    t.warned = -1;
    return null;
  }
  if (t.phase === 0) {
    let inAny = -1;
    for (let i = 0; i < defs.length; i++) {
      const d = defs[i];
      if (!inZone(d.launch, s.x, s.z)) continue;
      inAny = i;
      const sp = s.vx * Math.sin(d.launch.yaw) + s.vz * Math.cos(d.launch.yaw);
      if (sp >= d.minSpeed && s.wheels > 0) {
        t.phase = 1;
        t.jump = i;
        t.outside = 0;
        return null;
      }
      // heading up the ramp, but too slow: hint once per visit
      if (sp > 4 && t.warned !== i) {
        t.warned = i;
        return { kind: 'slow', jump: i };
      }
    }
    if (inAny < 0) t.warned = -1;
    return null;
  }
  const d = defs[t.jump];
  if (t.phase === 1) {
    if (s.wheels === 0) {
      t.phase = 2;
      t.air = 0;
      return null;
    }
    if (inZone(d.launch, s.x, s.z)) t.outside = 0;
    else if ((t.outside += dt) > ARM_GRACE) reset(t);
    return null;
  }
  // airborne
  if (s.wheels === 0) {
    t.air += dt;
    if (t.air > MAX_AIR) reset(t);
    return null;
  }
  if (t.air < MIN_AIR) {
    // a hop at the lip: still armed
    t.phase = 1;
    t.outside = 0;
    return null;
  }
  const jump = t.jump;
  const hit = inZone(d.landing, s.x, s.z);
  reset(t);
  return { kind: hit ? 'done' : 'miss', jump };
}

// ------------------------------------------------------------------ bookkeeping
/** Marks jump `id` completed. Returns false if it was already done (or out of range). */
export function completeJump(done: number[], id: number): boolean {
  if (!Number.isInteger(id) || id < 0 || id >= STUNT_JUMP_COUNT || done.includes(id)) return false;
  done.push(id);
  return true;
}

/** Sanitises the saved list of completed jumps (old saves have none). */
export function validateStuntJumps(o: unknown): number[] {
  if (!Array.isArray(o)) return [];
  const out: number[] = [];
  for (const v of o) if (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < STUNT_JUMP_COUNT && !out.includes(v)) out.push(v);
  return out;
}
