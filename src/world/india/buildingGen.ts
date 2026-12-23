/**
 * Pure building generators for the Indian district styles (unit tested, no three.js).
 *
 * Each generator turns one city lot into a list of `Piece`s: simple shapes with a material
 * slot and a colour. The three.js side (IndiaCity.ts) groups pieces by shape + material into
 * chunked InstancedMeshes and gives every `solid` piece a cuboid collider. `foot` marks the
 * main massing boxes: they never overlap each other and stay inside their lot (tested).
 *
 * Original, generic designs: "-like" places, no replicas of real buildings.
 */
import type { DistrictStyle } from '../theme';
import { splitFrontage, type Plot } from './density';

export type Shape =
  | 'box' // unit cube, base at y = 0
  | 'cyl' // unit cylinder (radius 0.5), base at 0
  | 'cone4' // four-sided pyramid (temple shikhara / spires), base at 0
  | 'dome' // hemisphere, base at 0
  | 'prism' // gable roof prism (ridge along z), base at 0
  | 'flag' // triangular pennant in the x-y plane, attached at x = 0
  | 'tetrapod' // breakwater block
  | 'canopy' // flat umbrella tree crown (rain tree)
  | 'frond' // palm crown
  | 'rock' // rough boulder
  | 'sign'; // painted shop board (texture atlas cell)

export type Mat =
  | 'chawl' | 'deco' | 'glass' | 'office' | 'shop' | 'plaster' // walls (window shaders for the first five)
  | 'tarp' | 'metal' | 'trim' | 'cloth' | 'stone' | 'gold' | 'leaf' | 'trunk' | 'lawn' | 'concrete' | 'sign'
  | 'goods' // stocked shelves seen through an open shopfront
  | 'wire'; // overhead cables (thin, dark, unshadowed)

/** debug-toggleable layers (Debug panel: clutter / wires) */
export type PieceLayer = 'clutter' | 'wires';
/** draw-distance class: 'near' small street clutter, 'mid' facade dressing, default = buildings */
export type PieceLod = 'near' | 'mid';

export interface Piece {
  shape: Shape;
  mat: Mat;
  /** centre x/z, base y */
  x: number; y: number; z: number;
  sx: number; sy: number; sz: number;
  yaw: number;
  color: number;
  /** gets a box collider */
  solid?: boolean;
  /** main massing box: non-overlapping, inside the lot */
  foot?: boolean;
  /** sign atlas cell */
  sign?: number;
  /** rotation about the local x axis after the yaw (rad); + tips the local +z end down */
  pitch?: number;
  /** its top is a ledge a cat can sit on */
  perch?: boolean;
  layer?: PieceLayer;
  lod?: PieceLod;
}

export interface LotLike {
  x: number; z: number; w: number; d: number; h: number; seed: number;
  door: { nx: number; nz: number } | null;
}

export type WorshipKind = 'temple' | 'mosque' | 'church' | 'gurdwara';

export const SIGN_CELLS = 16;

// palettes (research doc §6)
const CHAWL = [0xd8c58a, 0x9db4c8, 0xc9b8a0, 0xd9b3a3, 0xb9c9a8, 0xe0d6c0];
const DECO = [0xede3c8, 0xe8b9a8, 0xbfd8c2, 0xe6dccb, 0xd9cfb0];
const SLUM_WALL = [0x9c5a3c, 0xa9a49a, 0x8f8a80, 0xb26b4a, 0x6f8fa8, 0xc9a56a, 0x7aa38a, 0xd0c4b0];
const TARP = [0x2f6db5, 0x2a62a8, 0x3a7cc4, 0x2f6db5];
const SHEET = [0x9ea3a6, 0x8a4b2a, 0x7d8286, 0xa45a30];
/** flats: cream, peach, pale green, salmon, sky — never the US blue glass */
const FLATS = [0xf1e4c6, 0xeec9ab, 0xd3e0c4, 0xe9b7a4, 0xc9dbe4, 0xf4e9d6, 0xe8d59a, 0xdcc9dc];
const GLASS = [0x3d6c6a, 0x2f5a78, 0x4a7888, 0x355f66];
const SHOP = [0xe8d7b0, 0xd9c09a, 0xf0e2c4, 0xc9b18f, 0xe6c79a, 0xbcd0c4, 0xe7b8a0];
const AWNING = [0xd2232a, 0x2a6fb0, 0x1e7b3a, 0xf59e0b, 0x7a2430, 0x00838f, 0xff9933];
const BUNGALOW = [0xf2ecdc, 0xe9dfc6, 0xd8e2d0, 0xf0d9c8, 0xe0e4e8];
const CLOTHES = [0xd2232a, 0xffffff, 0x2a6fb0, 0xf59e0b, 0x1e7b3a, 0xe91e63, 0x6a1b9a, 0xffeb3b];
const TANK = 0x1b1b1b;

type Rand = () => number;
const pick = <T,>(r: Rand, a: readonly T[]): T => a[Math.min(a.length - 1, Math.floor(r() * a.length))];

const P = (shape: Shape, mat: Mat, x: number, y: number, z: number, sx: number, sy: number, sz: number, color: number, extra: Partial<Piece> = {}): Piece => ({ shape, mat, x, y, z, sx, sy, sz, yaw: 0, color, ...extra });

/** front direction of a lot (toward its door, else +z) */
function front(lot: LotLike): { nx: number; nz: number } {
  return lot.door ? { nx: lot.door.nx, nz: lot.door.nz } : { nx: 0, nz: 1 };
}

/** a strip along the front face at height y, sticking out by `out` (m), `depth` deep */
function frontStrip(lot: LotLike, w: number, d: number, y: number, out: number, depth: number, height: number, shape: Shape, mat: Mat, color: number): Piece {
  const { nx, nz } = front(lot);
  if (nz !== 0) return P(shape, mat, lot.x, y, lot.z + nz * (d / 2 + out), w, height, depth, color);
  return P(shape, mat, lot.x + nx * (w / 2 + out), y, lot.z, depth, height, d, color);
}

/** signboards over the front face: `n` boards side by side */
function signs(out: Piece[], lot: LotLike, w: number, d: number, y: number, n: number, r: Rand): void {
  const { nx, nz } = front(lot);
  const span = (nz !== 0 ? w : d) * 0.9;
  const bw = Math.min(5, span / n - 0.3);
  if (bw < 1.2) return;
  for (let i = 0; i < n; i++) {
    const t = -span / 2 + (i + 0.5) * (span / n);
    const yaw = Math.atan2(nx, nz);
    const x = nz !== 0 ? lot.x + t : lot.x + nx * (w / 2 + 0.06);
    const z = nz !== 0 ? lot.z + nz * (d / 2 + 0.06) : lot.z + t;
    out.push({ ...P('sign', 'sign', x, y, z, bw, bw / 3, 1, 0xffffff), yaw, sign: Math.floor(r() * SIGN_CELLS) });
  }
}

function waterTank(out: Piece[], x: number, y: number, z: number): void {
  out.push(P('cyl', 'trim', x, y, z, 1.3, 1.2, 1.3, TANK));
}

// ------------------------------------------------------------------ dense street fabric
/** faded, sun-bleached and pastel wall paints (mixed freely on one street) */
const FADED = [0xd8c58a, 0x9db4c8, 0xc9b8a0, 0xd9b3a3, 0xb9c9a8, 0xe0d6c0, 0xc7d3d6, 0xe6c9a8, 0xa9c4b0, 0xd7a9a0, 0xcfc4e0, 0xeedc9a, 0x9fc6c0, 0xe8d0c0, 0xbfb6a8, 0xf0e8d8, 0xd9a07a, 0xb7a2c4];
const LIT_SHOP = [0xffffff, 0xfff0d8, 0xe8f2ff, 0xfff6e8];
const SHUTTER = [0x6e7276, 0x5d6a74, 0x7a7f84, 0x4f6a5a, 0x5a6478, 0x8a8f94, 0x3f5a78];
const AC = 0xdcdcd4;
/** shopfront heights above the kerb: awning, board (bottom), board max height, ground floor */
export const AWNING_Y = 2.65;
export const BOARD_Y = 2.85;
export const BOARD_H = 1.1;
export const GROUND_SHOP = 4.3;

/** A rectangle with a street side, for the front-relative helpers below. */
interface Front { x: number; z: number; w: number; d: number; nx: number; nz: number }

const frontOf = (x: number, z: number, w: number, d: number, f: { nx: number; nz: number }): Front => ({ x, z, w, d, nx: f.nx, nz: f.nz });
/** frontage width / depth of a front rect */
const spanOf = (f: Front) => (f.nz !== 0 ? f.w : f.d);
const depthOf = (f: Front) => (f.nz !== 0 ? f.d : f.w);

/**
 * A piece placed relative to a facade: `along` the frontage (m from its centre), `out` from the
 * front face (m, + toward the street), base at `y`; width runs along the frontage, depth outward.
 * Uses the piece's yaw so local +z points at the street.
 */
function onFront(f: Front, shape: Shape, mat: Mat, along: number, out: number, y: number, width: number, height: number, depth: number, color: number, extra: Partial<Piece> = {}): Piece {
  const half = depthOf(f) / 2;
  // local frame: +z = front normal, +x = along (right-handed: x = (nz, -nx) when facing (nx, nz))
  const ax = f.nz, az = -f.nx;
  const x = f.x + f.nx * (half + out) + ax * along;
  const z = f.z + f.nz * (half + out) + az * along;
  return { shape, mat, x, y, z, sx: width, sy: height, sz: depth, yaw: Math.atan2(f.nx, f.nz), color, ...extra };
}

/** A shop sign board flat on the facade. */
function boardOn(f: Front, along: number, y: number, w: number, r: Rand, out = 0.06): Piece {
  return { ...onFront(f, 'sign', 'sign', along, out, y, w, Math.min(BOARD_H, w / 3), 1, 0xffffff), sign: Math.floor(r() * SIGN_CELLS) };
}

/** a parabolic cable approximated by two straight segments (pieces), from a to b with sag */
export function cable(out: Piece[], ax: number, ay: number, az: number, bx: number, by: number, bz: number, sag: number, color = 0x1a1a1a, thick = 0.035): void {
  const mx = (ax + bx) / 2, mz = (az + bz) / 2, my = (ay + by) / 2 - sag;
  seg(out, ax, ay, az, mx, my, mz, color, thick);
  seg(out, mx, my, mz, bx, by, bz, color, thick);
}
function seg(out: Piece[], ax: number, ay: number, az: number, bx: number, by: number, bz: number, color: number, thick: number): void {
  const dx = bx - ax, dz = bz - az, dy = by - ay;
  const hz = Math.hypot(dx, dz);
  const len = Math.hypot(hz, dy);
  if (len < 0.05) return;
  out.push({
    shape: 'box', mat: 'wire', x: (ax + bx) / 2, y: (ay + by) / 2 - thick / 2, z: (az + bz) / 2, sx: thick, sy: thick, sz: len,
    yaw: Math.atan2(dx, dz), pitch: Math.atan2(-dy, hz), color, layer: 'wires', lod: 'mid',
  });
}

/** a wheel (cylinder with its axle across `yaw`'s right-hand side), centre at (x, y, z) */
export function wheel(out: Piece[], x: number, y: number, z: number, yaw: number, radius: number, width: number, color = 0x1c1c1c, extra: Partial<Piece> = {}): void {
  // a cylinder pitched by 90° lies along local +z; turn it a quarter so the axle is across `yaw`
  const ay = yaw + Math.PI / 2;
  const dx = Math.sin(ay), dz = Math.cos(ay);
  out.push({ shape: 'cyl', mat: 'trim', x: x - dx * width / 2, y, z: z - dz * width / 2, sx: radius * 2, sy: width, sz: radius * 2, yaw: ay, pitch: Math.PI / 2, color, lod: 'near', ...extra });
}

export interface TownOpts {
  minF: number;
  maxF: number;
  /** ground-floor shops with shutters, awnings and boards */
  shops: number;
  mat: Mat;
  palette: readonly number[];
  /** chance of a tin / tarp lean-to on the front */
  leanTo: number;
  /** chance of an unfinished top floor (columns + rebar) */
  halfBuilt: number;
  /** chance of a hoarding on the roof */
  hoarding: number;
  /** old-city carved balconies */
  jharokha?: boolean;
  /** open corridor + railing along the front on every floor (chawl) */
  corridor?: boolean;
}

/**
 * One building on a packed plot, dressed the way Indian street buildings are: a shop shutter,
 * awning and board on the ground floor, balconies with laundry, AC boxes, black water tanks
 * and a dish on the roof, sometimes a lean-to, an unfinished floor with rebar, a hoarding.
 */
export function townBuilding(out: Piece[], p: Plot, front: { nx: number; nz: number }, baseY: number, r: Rand, o: TownOpts): void {
  const floors = o.minF + Math.floor(r() * (o.maxF - o.minF + 1));
  const fh = 2.9 + r() * 0.4;
  const shop = r() < o.shops;
  // a shop's ground floor is taller: shutter (2.6 m), awning, then the board, all clear of the
  // first-floor balconies (they used to sit right on top of the boards: "floating flaps")
  const gf = shop || o.shops >= 0.5 ? GROUND_SHOP : fh; // ground floors line up along a shopping street
  const floorY = (fl: number) => baseY + (fl === 0 ? 0 : gf + (fl - 1) * fh);
  const h = gf + (floors - 1) * fh;
  const color = pick(r, o.palette);
  const corridor = o.corridor && floors > 1;
  // the chawl's open corridor sits inside the plot: the block steps back by 1.4 m
  const step = corridor ? Math.min(1.4, depthOf(frontOf(p.x, p.z, p.w, p.d, front)) * 0.2) : 0;
  const bx = p.x - front.nx * step / 2, bz = p.z - front.nz * step / 2;
  const bw = front.nz !== 0 ? p.w : p.w - step, bd = front.nz !== 0 ? p.d - step : p.d;
  out.push(P('box', o.mat, bx, baseY, bz, bw, h, bd, color, { solid: true, foot: true }));
  const f = frontOf(bx, bz, bw, bd, front);
  const span = spanOf(f);
  if (shop) {
    // rolling shutters (one or two shops), a cloth / tin awning just above them, the board above
    // the awning (every frontage), all inside the ground floor
    const n = span > 6.5 && r() < 0.6 ? 2 : 1;
    const sw = span / n;
    for (let k = 0; k < n; k++) {
      const a = -span / 2 + (k + 0.5) * sw;
      const open = r() < 0.65;
      out.push(onFront(f, 'box', open ? 'goods' : 'metal', a, 0.02, baseY + 0.02, sw * 0.86, open ? 2.4 : 2.6, 0.05, open ? pick(r, LIT_SHOP) : pick(r, SHUTTER)));
      out.push(boardOn(f, a, baseY + BOARD_Y, Math.min(sw * 0.92, 5.5), r));
    }
    if (r() < 0.8) {
      const tin = r() < 0.35;
      out.push({ ...onFront(f, 'box', tin ? 'metal' : 'cloth', 0, 0.55, baseY + AWNING_Y, span * 0.96, 0.08, 1.1, tin ? pick(r, SHEET) : pick(r, AWNING)), pitch: 0.18, perch: true, lod: 'mid' });
    }
    // goods stacked outside the open shop, a tube light over the board
    if (r() < 0.5) out.push(onFront(f, 'box', 'cloth', (r() - 0.5) * span * 0.6, 0.35, baseY, 0.9 + r(), 0.5 + r() * 0.6, 0.6, pick(r, CLOTHES), { lod: 'near', layer: 'clutter' }));
  } else {
    // a doorway and a nameplate
    out.push(onFront(f, 'box', 'trim', (r() - 0.5) * span * 0.5, 0.02, baseY, 1.1, 2.2, 0.05, 0x3a2a1e));
  }
  // corridor slabs + railings (chawl), or balconies
  for (let fl = 1; fl < floors; fl++) {
    const y = floorY(fl);
    if (corridor) {
      out.push(onFront(f, 'box', 'concrete', 0, step / 2 - 0.05, y - 0.15, span, 0.15, step + 0.1, 0xb8b0a0, { perch: true }));
      out.push(onFront(f, 'box', 'trim', 0, step - 0.03, y, span, 0.95, 0.06, 0x3a3530, { lod: 'mid' }));
      const nl = Math.floor(r() * 4);
      for (let k = 0; k < nl; k++) out.push(onFront(f, 'box', 'cloth', (r() - 0.5) * span * 0.8, step + 0.02, y + 0.3, 0.5 + r() * 0.4, 0.75, 0.02, pick(r, CLOTHES), { lod: 'mid' }));
      continue;
    }
    const nb = span > 7 ? 2 : 1;
    for (let k = 0; k < nb; k++) {
      if (r() > 0.55) continue;
      const a = -span / 2 + (k + 0.5) * (span / nb) + (r() - 0.5) * 0.6;
      const bwid = Math.min(span / nb - 0.6, 2 + r() * 1.6);
      if (bwid < 1.2) continue;
      const deep = o.jharokha ? 0.8 : 0.9 + r() * 0.3;
      if (o.jharokha) {
        // a closed, carved balcony box with a little roof
        out.push(onFront(f, 'box', 'plaster', a, deep / 2, y + 0.5, bwid, 1.7, deep, 0xc9b18f, { lod: 'mid' }));
        out.push(onFront(f, 'box', 'trim', a, deep / 2, y + 2.2, bwid + 0.3, 0.12, deep + 0.3, 0x6a4a30, { perch: true, lod: 'mid' }));
        continue;
      }
      out.push(onFront(f, 'box', 'concrete', a, deep / 2, y - 0.12, bwid, 0.14, deep, 0xb0a898, { perch: true, lod: 'mid' }));
      out.push(onFront(f, 'box', 'trim', a, deep - 0.03, y, bwid, 0.9, 0.05, r() < 0.5 ? 0x2a3a3a : 0x5a4030, { lod: 'mid' }));
      // laundry on a line across the balcony / a plant pot
      if (r() < 0.6) for (let c = 0; c < 2 + Math.floor(r() * 3); c++) out.push(onFront(f, 'box', 'cloth', a + (r() - 0.5) * bwid * 0.8, deep, y + 0.35 + r() * 0.3, 0.35 + r() * 0.3, 0.55 + r() * 0.3, 0.02, pick(r, CLOTHES), { lod: 'mid' }));
      else out.push(onFront(f, 'cyl', 'leaf', a + bwid * 0.35, deep * 0.6, y + 0.02, 0.4, 0.6, 0.4, 0x3f7a35, { lod: 'mid' }));
    }
    // split AC outdoor units hung on the facade
    const nac = r() < 0.65 ? 1 + Math.floor(r() * 2) : 0;
    for (let k = 0; k < nac; k++) out.push(onFront(f, 'box', 'plaster', (r() - 0.5) * (span - 1), 0.2, y + 1.6 + r() * 0.4, 0.8, 0.55, 0.32, AC, { lod: 'mid' }));
  }
  // monsoon grime under the parapet, the parapet
  out.push(onFront(f, 'box', 'plaster', 0, 0.01, baseY + h - 0.9, span, 0.9, 0.03, 0x4f4a42, { lod: 'mid' }));
  out.push(P('box', 'plaster', bx, baseY + h, bz, bw, 0.6, bd, darken(color, 0.82)));
  // roof: water tanks (black), a dish, sometimes a hoarding or an unfinished floor
  const roofY = baseY + h;
  const nt = 1 + (r() < 0.4 ? 1 : 0);
  for (let k = 0; k < nt; k++) out.push(P('cyl', 'trim', bx + (r() - 0.5) * (bw - 1.6), roofY, bz + (r() - 0.5) * (bd - 1.6), 1.1 + r() * 0.4, 1.0 + r() * 0.5, 1.1 + r() * 0.4, TANK, { lod: 'mid' }));
  if (r() < 0.4) {
    const dx = bx + (r() - 0.5) * (bw - 1), dz = bz + (r() - 0.5) * (bd - 1);
    out.push(P('cyl', 'plaster', dx, roofY + 0.6, dz, 0.08, 0.9, 0.08, 0x777777, { lod: 'mid' }));
    out.push({ ...P('cyl', 'plaster', dx, roofY + 1.1, dz, 0.75, 0.06, 0.75, 0xd8d8d0, { lod: 'mid' }), yaw: r() * 6, pitch: 1.0 });
  }
  if (r() < o.halfBuilt && bw > 3 && bd > 3) {
    // an unfinished floor: four columns with rebar sticking out, a slab edge
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const cx = bx + sx * (bw / 2 - 0.25), cz = bz + sz * (bd / 2 - 0.25);
      out.push(P('box', 'concrete', cx, roofY + 0.6, cz, 0.35, 1.4 + r() * 0.8, 0.35, 0x9c968c));
      for (let k = 0; k < 3; k++) out.push(P('cyl', 'metal', cx + (r() - 0.5) * 0.25, roofY + 2, cz + (r() - 0.5) * 0.25, 0.035, 0.8 + r() * 0.7, 0.035, 0x6b3a20, { lod: 'mid' }));
    }
  } else if (r() < o.hoarding && h > 7 && span > 4) {
    // a hoarding on a steel frame facing the street
    const hw = Math.min(span * 0.95, 7 + r() * 3);
    out.push(onFront(f, 'box', 'metal', -hw / 3, -1.2, roofY + 0.6, 0.12, 2.4, 0.12, 0x444444, { lod: 'mid' }));
    out.push(onFront(f, 'box', 'metal', hw / 3, -1.2, roofY + 0.6, 0.12, 2.4, 0.12, 0x444444, { lod: 'mid' }));
    out.push({ ...boardOn(f, 0, roofY + 2.2, hw, r, -1.1), sy: hw / 3.2 });
  }
  // a tin / tarp lean-to on the front (a tea shop, a cobbler, a puncture-repair stand)
  if (r() < o.leanTo) {
    const lw = Math.min(span * 0.7, 2.5 + r() * 2), a = (r() - 0.5) * (span - lw);
    const tarp = r() < 0.5;
    out.push({ ...onFront(f, 'box', tarp ? 'tarp' : 'metal', a, 0.05, baseY + 2.35, lw, 0.05, 1.7, tarp ? pick(r, TARP) : pick(r, SHEET)), pitch: 0.28, perch: true, lod: 'mid' });
    for (const s of [-1, 1]) out.push(onFront(f, 'cyl', 'trunk', a + s * (lw / 2 - 0.1), 1.45, baseY, 0.08, 1.95, 0.08, 0x6a5038, { lod: 'near' }));
  }
}

function darken(c: number, k: number): number {
  const r = ((c >> 16) & 255) * k, g = ((c >> 8) & 255) * k, b = (c & 255) * k;
  return (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b);
}

const TOWN: Record<'market' | 'old' | 'mixed' | 'chawl' | 'house', TownOpts> = {
  market: { minF: 2, maxF: 4, shops: 0.95, mat: 'shop', palette: FADED.concat(SHOP), leanTo: 0.2, halfBuilt: 0.12, hoarding: 0.15 },
  old: { minF: 3, maxF: 5, shops: 0.9, mat: 'shop', palette: FADED.concat(DECO), leanTo: 0.2, halfBuilt: 0.08, hoarding: 0.08, jharokha: true },
  mixed: { minF: 3, maxF: 7, shops: 0.75, mat: 'chawl', palette: FADED, leanTo: 0.15, halfBuilt: 0.15, hoarding: 0.2 },
  chawl: { minF: 2, maxF: 5, shops: 0.45, mat: 'chawl', palette: CHAWL.concat(FADED), leanTo: 0.3, halfBuilt: 0.12, hoarding: 0.06, corridor: true },
  house: { minF: 2, maxF: 3, shops: 0.35, mat: 'shop', palette: BUNGALOW.concat(FADED), leanTo: 0.1, halfBuilt: 0.2, hoarding: 0.03 },
};

/** a lot cut into narrow town buildings along its frontage */
function townLot(lot: LotLike, baseY: number, r: Rand, o: TownOpts, minW = 3.5, maxW = 9): Piece[] {
  const out: Piece[] = [];
  const fr = front(lot);
  for (const p of splitFrontage(lot, fr, r, minW, maxW)) townBuilding(out, p, fr, baseY, r, o);
  return out;
}

// ------------------------------------------------------------------ styles
function chawl(lot: LotLike, baseY: number, r: Rand): Piece[] {
  const out: Piece[] = [];
  const floors = 3 + Math.floor(r() * 3);
  const fh = 3.1;
  const h = floors * fh;
  const { nz } = front(lot);
  // the open corridor runs along the front: leave room for it inside the lot
  const w = lot.w - (nz === 0 ? 1.6 : 0.4), d = lot.d - (nz !== 0 ? 1.6 : 0.4);
  const cx = lot.x - (nz === 0 ? front(lot).nx * 0.6 : 0), cz = lot.z - (nz !== 0 ? nz * 0.6 : 0);
  const color = pick(r, CHAWL);
  out.push(P('box', 'chawl', cx, baseY, cz, w, h, d, color, { solid: true, foot: true }));
  const sub = { ...lot, x: cx, z: cz };
  for (let f = 1; f < floors; f++) {
    const y = baseY + f * fh;
    out.push(frontStrip(sub, w, d, y - 0.15, 0.7, 1.4, 0.15, 'box', 'concrete', 0xb8b0a0)); // corridor slab
    out.push(frontStrip(sub, w, d, y, 1.38, 0.06, 0.95, 'box', 'trim', 0x3a3530)); // railing
    // laundry on the railing
    const n = Math.floor(r() * 4);
    for (let k = 0; k < n; k++) {
      const p = frontStrip(sub, w, d, y + 0.3, 1.45, 0.02, 0.75, 'box', 'cloth', pick(r, CLOTHES));
      const along = (r() - 0.5) * (nz !== 0 ? w : d) * 0.8;
      if (nz !== 0) { p.x += along; p.sx = 0.6; } else { p.z += along; p.sz = 0.6; }
      out.push(p);
    }
  }
  // monsoon streak band under the roof, water tanks
  out.push(frontStrip(sub, w, d, baseY + h - 0.5, 0.02, 0.05, 0.5, 'box', 'plaster', 0x5a5248));
  waterTank(out, cx + (r() - 0.5) * (w - 2), baseY + h, cz + (r() - 0.5) * (d - 2));
  // (no boards here: the corridor slab at 3 m would cut across them; town chawls carry the shops)
  return out;
}

function slum(lot: LotLike, baseY: number, r: Rand): Piece[] {
  const out: Piece[] = [];
  const minX = lot.x - lot.w / 2, maxX = lot.x + lot.w / 2;
  const minZ = lot.z - lot.d / 2, maxZ = lot.z + lot.d / 2;
  // columns of shanties separated by narrow lanes; each column split into rows
  let x0 = minX;
  while (maxX - x0 > 2.2) {
    const cw = Math.min(maxX - x0, 2.6 + r() * 1.8);
    let z0 = minZ;
    while (maxZ - z0 > 2.2) {
      const cd = Math.min(maxZ - z0, 2.6 + r() * 1.8);
      const floors = r() < 0.55 ? 1 : r() < 0.75 ? 2 : 3;
      const h = floors * (2.4 + r() * 0.4);
      const x = x0 + cw / 2, z = z0 + cd / 2;
      out.push(P('box', 'plaster', x, baseY, z, cw, h, cd, pick(r, SLUM_WALL), { solid: true, foot: true }));
      // roof: blue tarp or corrugated sheet, a little overhang
      const tarp = r() < 0.55;
      out.push(P('box', tarp ? 'tarp' : 'metal', x, baseY + h, z, cw + 0.2, 0.08, cd + 0.2, tarp ? pick(r, TARP) : pick(r, SHEET)));
      if (r() < 0.12) waterTank(out, x, baseY + h + 0.08, z);
      if (r() < 0.08) out.push(P('box', 'cloth', x, baseY + h + 0.08, z + cd * 0.2, cw * 0.8, 0.3, 0.03, pick(r, CLOTHES)));
      z0 += cd + 1.1 + r() * 0.7;
    }
    x0 += cw + 1.2 + r() * 0.7;
  }
  return out;
}

function decoBlock(lot: LotLike, baseY: number, r: Rand, maxH: number): Piece[] {
  const out: Piece[] = [];
  const floors = 5 + Math.floor(r() * 3);
  const fh = 3.3;
  const h = Math.min(maxH, floors * fh);
  const w = lot.w - 1.2, d = lot.d - 1.2;
  const color = pick(r, DECO);
  out.push(P('box', 'deco', lot.x, baseY, lot.z, w, h, d, color, { solid: true, foot: true }));
  // horizontal "eyebrow" ledges every floor
  for (let y = baseY + fh; y < baseY + h - 0.5; y += fh) out.push(P('box', 'plaster', lot.x, y, lot.z, w + 0.9, 0.12, d + 0.9, 0xd8cdb2));
  // rounded corner tower on the front corner
  const { nx, nz } = front(lot);
  const cx = lot.x + (nx !== 0 ? nx : 1) * (w / 2 - 1.5), cz = lot.z + (nz !== 0 ? nz : 1) * (d / 2 - 1.5);
  out.push(P('cyl', 'deco', cx, baseY, cz, 4.2, h + 1.2, 4.2, color));
  // weathered trim band, a parapet on the roof
  out.push(P('box', 'plaster', lot.x, baseY + h, lot.z, w + 0.2, 0.7, d + 0.2, 0x8c7b65));
  return out;
}

/** Shutters, stocked shops, awnings and boards along one ground-floor frontage. */
function shopLine(out: Piece[], f: Front, baseY: number, r: Rand): void {
  const span = spanOf(f) - 0.6;
  const n = Math.max(1, Math.round(span / 4.6)), sw = span / n;
  for (let k = 0; k < n; k++) {
    const a = -span / 2 + (k + 0.5) * sw, open = r() < 0.7;
    out.push(onFront(f, 'box', open ? 'goods' : 'metal', a, 0.02, baseY + 0.02, sw * 0.88, 2.5, 0.05, open ? pick(r, LIT_SHOP) : pick(r, SHUTTER)));
    out.push(boardOn(f, a, baseY + BOARD_Y, Math.min(sw * 0.94, 5.2), r));
    if (r() < 0.75) out.push({ ...onFront(f, 'box', 'cloth', a, 0.55, baseY + AWNING_Y, sw * 0.94, 0.08, 1.1, pick(r, AWNING)), pitch: 0.18, perch: true, lod: 'mid' });
  }
}

/** The Indian high-rise: pastel flats with stacked balconies, grilles and AC boxes over a row of shops. */
function flatsTower(lot: LotLike, baseY: number, r: Rand): Piece[] {
  const out: Piece[] = [];
  const h = Math.max(26, lot.h * (0.75 + r() * 0.4));
  const col = pick(r, FLATS), band = pick(r, FLATS);
  const gf = 4.2, w = lot.w * 0.8, d = lot.d * 0.8;
  out.push(P('box', 'shop', lot.x, baseY, lot.z, lot.w, gf, lot.d, 0xd8cfbf, { solid: true, foot: true }));
  out.push(P('box', 'plaster', lot.x, baseY + gf, lot.z, lot.w + 0.3, 0.35, lot.d + 0.3, 0xb9ae9c));
  out.push(P('box', 'deco', lot.x, baseY + gf, lot.z, w, h - gf, d, col, { solid: true }));
  for (const [nx, nz] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) shopLine(out, frontOf(lot.x, lot.z, lot.w, lot.d, { nx, nz }), baseY, r);
  // balcony stacks: a column of slabs + parapets on two faces, a coloured shaft up the other two
  const fh = 3.3;
  for (const s of [-1, 1]) {
    for (let y = baseY + gf + fh; y < baseY + h - 2; y += fh) {
      for (const t of [-0.27, 0.27]) out.push(P('box', 'plaster', lot.x + t * w, y - 0.12, lot.z + s * (d / 2 + 0.55), w * 0.3, 1.1, 1.1, band, { lod: 'mid' }));
    }
    out.push(P('box', 'plaster', lot.x + s * (w / 2 + 0.15), baseY + gf, lot.z, 0.5, h - gf, d * 0.22, band));
  }
  out.push(P('box', 'plaster', lot.x, baseY + h, lot.z, w + 0.3, 1.1, d + 0.3, band));
  out.push(P('box', 'plaster', lot.x, baseY + h + 1.1, lot.z, w * 0.3, 2.6, d * 0.3, col)); // lift room
  waterTank(out, lot.x + w * 0.3, baseY + h + 1.1, lot.z - d * 0.28);
  waterTank(out, lot.x - w * 0.3, baseY + h + 1.1, lot.z + d * 0.28);
  return out;
}

function glassTower(lot: LotLike, baseY: number, r: Rand, keepHeight: boolean): Piece[] {
  const out: Piece[] = [];
  const h = keepHeight ? lot.h : Math.max(24, lot.h);
  const podium = !keepHeight && r() < 0.6;
  const color = pick(r, GLASS);
  if (podium) {
    out.push(P('box', 'shop', lot.x, baseY, lot.z, lot.w, 7, lot.d, 0xcfc6b6, { solid: true, foot: true }));
    for (const [nx, nz] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) shopLine(out, frontOf(lot.x, lot.z, lot.w, lot.d, { nx, nz }), baseY, r);
    out.push(P('box', 'glass', lot.x, baseY + 7, lot.z, lot.w * 0.7, h - 7, lot.d * 0.7, color, { solid: true }));
  } else {
    out.push(P('box', 'glass', lot.x, baseY, lot.z, lot.w, h, lot.d, color, { solid: true, foot: true }));
  }
  if (!keepHeight) out.push(P('box', 'trim', lot.x, baseY + h, lot.z, lot.w * 0.3, 2.2, lot.d * 0.3, 0x55595e));
  return out;
}

function techpark(lot: LotLike, baseY: number, r: Rand): Piece[] {
  const out: Piece[] = [];
  // campus lawn over the whole lot, the office block set back on it
  out.push(P('box', 'lawn', lot.x, baseY, lot.z, lot.w, 0.05, lot.d, 0x5c8a3a));
  const floors = 6 + Math.floor(r() * 7);
  const h = floors * 3.6;
  const w = lot.w * 0.72, d = lot.d * 0.72;
  out.push(P('box', 'office', lot.x, baseY, lot.z, w, h, d, pick(r, [0x3d6c6a, 0x3a6a72, 0x2f6058]), { solid: true, foot: true }));
  // white aluminium cladding bands
  for (let y = baseY + 3.6; y < baseY + h; y += 7.2) out.push(P('box', 'plaster', lot.x, y - 0.3, lot.z, w + 0.12, 0.6, d + 0.12, 0xe6e8e6));
  out.push(P('box', 'plaster', lot.x, baseY + h, lot.z, w + 0.2, 0.9, d + 0.2, 0xe6e8e6));
  // a few young trees on the lawn
  for (const sx of [-1, 1]) {
    const tx = lot.x + sx * (lot.w / 2 - 1.2), tz = lot.z + (r() - 0.5) * lot.d * 0.6;
    out.push(P('cyl', 'trunk', tx, baseY, tz, 0.3, 2.6, 0.3, 0x5a4030));
    out.push(P('canopy', 'leaf', tx, baseY + 2.4, tz, 2.4, 1.2, 2.4, 0x4d7a3a));
  }
  return out;
}

function bungalow(lot: LotLike, baseY: number, r: Rand): Piece[] {
  const out: Piece[] = [];
  const w = lot.w * 0.62, d = lot.d * 0.62;
  const floors = r() < 0.6 ? 2 : 3;
  const h = floors * 3.2;
  // the house sits back from the gate, the tree in the opposite corner
  const { nx, nz } = front(lot);
  const hx = lot.x - nx * lot.w * 0.08, hz = lot.z - nz * lot.d * 0.08;
  out.push(P('box', 'shop', hx, baseY, hz, w, h, d, pick(r, BUNGALOW), { solid: true, foot: true }));
  out.push(P('box', 'plaster', hx, baseY + h, hz, w + 0.3, 0.5, d + 0.3, 0xcfc6b0)); // parapet
  waterTank(out, hx + w * 0.25, baseY + h + 0.5, hz - d * 0.25);
  // compound wall with a gate gap on the front
  const wallH = 1.6, t = 0.25, wc = 0xd8d0bc;
  const minX = lot.x - lot.w / 2 + t / 2, maxX = lot.x + lot.w / 2 - t / 2;
  const minZ = lot.z - lot.d / 2 + t / 2, maxZ = lot.z + lot.d / 2 - t / 2;
  const gate = 3;
  const side = (x0: number, z0: number, x1: number, z1: number, isFront: boolean) => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const along = Math.abs(x1 - x0) > 0.01;
    if (!isFront) {
      out.push(P('box', 'plaster', (x0 + x1) / 2, baseY, (z0 + z1) / 2, along ? len : t, wallH, along ? t : len, wc, { solid: true }));
      return;
    }
    const half = (len - gate) / 2;
    for (const s of [-1, 1]) {
      const cx = (x0 + x1) / 2 + (along ? s * (gate / 2 + half / 2) : 0);
      const cz = (z0 + z1) / 2 + (along ? 0 : s * (gate / 2 + half / 2));
      out.push(P('box', 'plaster', cx, baseY, cz, along ? half : t, wallH, along ? t : half, wc, { solid: true }));
    }
  };
  side(minX, minZ, maxX, minZ, nz === -1);
  side(minX, maxZ, maxX, maxZ, nz === 1 || (nz === 0 && nx === 0));
  side(minX, minZ + t, minX, maxZ - t, nx === -1);
  side(maxX, minZ + t, maxX, maxZ - t, nx === 1);
  // big rain tree in a back corner (canopy reaches over the wall)
  const tx = lot.x - (nx || 0.7) * lot.w * 0.3 + (nz !== 0 ? lot.w * 0.3 : 0);
  const tz = lot.z - (nz || 0.7) * lot.d * 0.3 + (nx !== 0 ? lot.d * 0.3 : 0);
  out.push(P('cyl', 'trunk', tx, baseY, tz, 0.6, 4.5, 0.6, 0x5a4030));
  out.push(P('canopy', 'leaf', tx, baseY + 4.2, tz, 6 + r() * 2, 2.2, 6 + r() * 2, r() < 0.25 ? 0xe2492b : pick(r, [0x3e6b2f, 0x5c8a3a, 0x4a7a35])));
  return out;
}

function shopRow(lot: LotLike, baseY: number, r: Rand, old: boolean): Piece[] {
  const out: Piece[] = [];
  const floors = old ? 3 + Math.floor(r() * 2) : 2 + Math.floor(r() * 2);
  const fh = 3.2;
  const h = floors * fh;
  const w = lot.w - 0.4, d = lot.d - 0.4;
  const color = pick(r, old ? DECO.concat(SHOP) : SHOP);
  out.push(P('box', 'shop', lot.x, baseY, lot.z, w, h, d, color, { solid: true, foot: true }));
  // rolled shutters (dark band) on the ground floor, awnings, painted boards above them
  out.push(frontStrip(lot, w * 0.94, d, baseY + 0.02, 0.02, 0.05, 2.6, 'box', 'metal', 0x6e7276));
  const aw = frontStrip(lot, w * 0.96, d, baseY + 2.9, 0.75, 1.5, 0.1, 'box', 'cloth', pick(r, AWNING));
  out.push(aw);
  signs(out, lot, w, d, baseY + 3.2, 1 + Math.floor(r() * 3), r);
  if (old) {
    // small balconies (jharokha-ish boxes) on the upper floors
    for (let f = 1; f < floors; f++) {
      const b = frontStrip(lot, w * 0.25, d, baseY + f * fh + 0.4, 0.45, 0.9, 1.6, 'box', 'plaster', 0xc9b18f);
      const along = (r() - 0.5) * (front(lot).nz !== 0 ? w : d) * 0.5;
      if (front(lot).nz !== 0) b.x += along; else b.z += along;
      out.push(b);
    }
  }
  waterTank(out, lot.x + (r() - 0.5) * (w - 2), baseY + h, lot.z + (r() - 0.5) * (d - 2));
  return out;
}

/**
 * Pieces for one lot in an Indian-styled district. `keepHeight` keeps a flat roof at the lot's
 * height (the tallest tower's roof is a helipad).
 */
export function buildIndianLot(style: DistrictStyle, lot: LotLike, baseY: number, keepHeight = false): Piece[] {
  const r = mulberry(lot.seed);
  // the helipad tower stays a flat-roofed tower at the lot's height whatever the district
  if (keepHeight) return glassTower(lot, baseY, r, true);
  const k = r();
  switch (style) {
    // chawls, with a slum pocket or a new glass tower squeezed in here and there
    case 'in-chawl': return k < 0.12 ? slum(lot, baseY, r) : k < 0.2 ? flatsTower(lot, baseY, r) : k < 0.3 ? chawl(lot, baseY, r) : townLot(lot, baseY, r, TOWN.chawl, 6, 14);
    case 'in-slum': return k < 0.85 ? slum(lot, baseY, r) : townLot(lot, baseY, r, TOWN.mixed, 3, 6);
    // rich next to poor: towers, art-deco blocks, old mixed buildings and a slum belt
    case 'in-highrise': return k < 0.1 ? glassTower(lot, baseY, r, false) : k < 0.36 ? flatsTower(lot, baseY, r) : k < 0.52 ? decoBlock(lot, baseY, r, Math.max(18, lot.h)) : k < 0.86 ? townLot(lot, baseY, r, TOWN.mixed) : slum(lot, baseY, r);
    case 'in-seaface': return k < 0.6 ? decoBlock(lot, baseY, r, 24) : townLot(lot, baseY, r, TOWN.old);
    case 'in-techpark': return k < 0.8 ? techpark(lot, baseY, r) : townLot(lot, baseY, r, TOWN.market);
    case 'in-bungalow': return k < 0.65 ? bungalow(lot, baseY, r) : townLot(lot, baseY, r, TOWN.house, 6, 11);
    case 'in-market': return townLot(lot, baseY, r, TOWN.market);
    case 'in-oldcity': return townLot(lot, baseY, r, TOWN.old);
    default: return [];
  }
}

/** kept for reference / tests: the old single-box shop row */
export function shopRowLot(lot: LotLike, baseY: number, old: boolean): Piece[] {
  return shopRow(lot, baseY, mulberry(lot.seed), old);
}

// ------------------------------------------------------------------ places of worship
/** Generic, respectful places of worship (original designs). */
export function buildWorship(kind: WorshipKind, lot: LotLike, baseY: number): Piece[] {
  const out: Piece[] = [];
  const { x, z } = lot;
  const w = lot.w, d = lot.d;
  const s = Math.min(w, d);
  switch (kind) {
    case 'temple': {
      // plinth, sanctum with a tiered shikhara tower, a porch (mandapa), saffron flag
      const stone = 0xeee4cf;
      out.push(P('box', 'stone', x, baseY, z, w * 0.8, 1, d * 0.8, 0xd8c8a8, { solid: true, foot: true }));
      const sw = s * 0.42;
      out.push(P('box', 'stone', x, baseY + 1, z - d * 0.12, sw, 5, sw, stone, { solid: true }));
      let y = baseY + 6, r0 = sw * 1.05;
      for (let k = 0; k < 3; k++) {
        out.push({ ...P('cone4', 'stone', x, y, z - d * 0.12, r0, 4.5 - k * 0.8, r0, k % 2 ? 0xe8d8b8 : stone), yaw: Math.PI / 4 });
        y += 2.6 - k * 0.4;
        r0 *= 0.68;
      }
      out.push(P('dome', 'gold', x, y + 1.2, z - d * 0.12, 0.5, 0.6, 0.5, 0xd4a017)); // kalash
      out.push(P('cyl', 'trim', x, y + 1.2, z - d * 0.12, 0.06, 3, 0.06, 0x4a3b2c)); // flagpole
      out.push(P('flag', 'cloth', x, y + 3.2, z - d * 0.12, 1.6, 0.9, 1, 0xff9933));
      // mandapa: pillared porch with a low pyramid roof, in front of the sanctum
      const mz = z + d * 0.2;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) out.push(P('cyl', 'stone', x + sx * sw * 0.4, baseY + 1, mz + sz * sw * 0.3, 0.35, 3, 0.35, stone));
      out.push(P('box', 'stone', x, baseY + 4, mz, sw * 1.0, 0.4, sw * 0.8, stone));
      out.push({ ...P('cone4', 'stone', x, baseY + 4.4, mz, sw * 0.95, 1.8, sw * 0.8, 0xe8d8b8), yaw: Math.PI / 4 });
      out.push(P('box', 'cloth', x, baseY + 3.3, mz + sw * 0.42, sw * 0.9, 0.18, 0.05, 0xf59e0b)); // marigold garland
      break;
    }
    case 'mosque': {
      // prayer hall, a central dome, two minarets at the front corners, green accents
      const white = 0xf2efe6, green = 0x2e7d4f;
      const hw = w * 0.75, hd = d * 0.6;
      out.push(P('box', 'stone', x, baseY, z - d * 0.1, hw, 7, hd, white, { solid: true, foot: true }));
      out.push(P('box', 'plaster', x, baseY + 6.4, z - d * 0.1, hw + 0.1, 0.5, hd + 0.1, green));
      out.push(P('cyl', 'stone', x, baseY + 7, z - d * 0.1, s * 0.42, 1.2, s * 0.42, white)); // drum
      out.push(P('dome', 'stone', x, baseY + 8.2, z - d * 0.1, s * 0.42, s * 0.3, s * 0.42, white));
      out.push(P('cyl', 'gold', x, baseY + 8.2 + s * 0.3, z - d * 0.1, 0.12, 1.4, 0.12, 0xd4a017)); // finial
      for (const sx of [-1, 1]) {
        const mx = x + sx * (hw / 2 + 0.6), mz = z + d * 0.25;
        out.push(P('cyl', 'stone', mx, baseY, mz, 1.6, 18, 1.6, white, { solid: true }));
        out.push(P('cyl', 'plaster', mx, baseY + 12, mz, 2.4, 0.5, 2.4, green)); // balcony
        out.push(P('cyl', 'plaster', mx, baseY + 17.5, mz, 2.0, 0.4, 2.0, green));
        out.push(P('dome', 'plaster', mx, baseY + 18, mz, 1.6, 1.4, 1.6, green));
      }
      break;
    }
    case 'church': {
      // nave with a gable roof, bell tower with a spire and a cross
      const cream = 0xefe7d6, roof = 0x8e3b2e;
      const nw = Math.min(9, w * 0.55), nl = d * 0.7;
      out.push(P('box', 'stone', x, baseY, z - d * 0.05, nw, 7, nl, cream, { solid: true, foot: true }));
      out.push(P('prism', 'stone', x, baseY + 7, z - d * 0.05, nw + 0.6, 3.5, nl + 0.4, roof));
      const tz = z - d * 0.05 + nl / 2 + 1.6;
      out.push(P('box', 'stone', x, baseY, tz, 3.4, 15, 3.2, cream, { solid: true }));
      out.push({ ...P('cone4', 'stone', x, baseY + 15, tz, 3.6, 5, 3.4, roof), yaw: Math.PI / 4 });
      out.push(P('box', 'gold', x, baseY + 20, tz, 0.15, 1.6, 0.15, 0xf2efe6));
      out.push(P('box', 'gold', x, baseY + 20.9, tz, 0.9, 0.15, 0.15, 0xf2efe6));
      break;
    }
    case 'gurdwara': {
      // white hall, a central white dome with a gold finial, small corner kiosks, Nishan Sahib
      const white = 0xf6f4ee;
      const hw = w * 0.7, hd = d * 0.6;
      out.push(P('box', 'stone', x, baseY, z, hw, 7, hd, white, { solid: true, foot: true }));
      out.push(P('cyl', 'stone', x, baseY + 7, z, s * 0.38, 1.4, s * 0.38, white));
      out.push(P('dome', 'stone', x, baseY + 8.4, z, s * 0.38, s * 0.34, s * 0.38, white));
      out.push(P('dome', 'gold', x, baseY + 8.4 + s * 0.34, z, 0.5, 1.4, 0.5, 0xd4a017));
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        out.push(P('cyl', 'stone', x + sx * (hw / 2 - 0.8), baseY + 7, z + sz * (hd / 2 - 0.8), 1.4, 1.2, 1.4, white));
        out.push(P('dome', 'stone', x + sx * (hw / 2 - 0.8), baseY + 8.2, z + sz * (hd / 2 - 0.8), 1.4, 0.9, 1.4, white));
      }
      // Nishan Sahib: a tall pole wrapped in saffron cloth with a saffron pennant, in the forecourt
      const fx = x + w * 0.38, fz = z + d * 0.38;
      out.push(P('cyl', 'cloth', fx, baseY, fz, 0.35, 16, 0.35, 0xff9933));
      out.push(P('flag', 'cloth', fx, baseY + 13.4, fz, 3.2, 2.2, 1, 0xff9933));
      out.push(P('dome', 'gold', fx, baseY + 16, fz, 0.35, 0.5, 0.35, 0xd4a017));
      break;
    }
  }
  return out;
}

/**
 * A neighbourhood-sized place of worship squeezed into the street fabric: it takes a 10-16 m
 * slice of the lot's frontage and ordinary town buildings fill the rest, wall to wall.
 * Big lots sometimes keep the full-size version.
 */
/** Where an embedded place of worship sits along its lot's frontage (shared by the builder and the entrance). */
function embeddedSlice(lot: LotLike): { full: true; r: Rand } | { full: false; r: Rand; alongX: boolean; span: number; lo: number; a0: number; ww: number } {
  const r = mulberry(lot.seed * 0.618 + 0.17);
  if (Math.min(lot.w, lot.d) >= 20 && r() < 0.35) return { full: true, r };
  const fr = front(lot);
  const alongX = fr.nz !== 0;
  const span = alongX ? lot.w : lot.d;
  const ww = Math.min(span, 10 + r() * 6);
  const lo = (alongX ? lot.x : lot.z) - span / 2;
  const a0 = lo + (span - ww) * (0.2 + r() * 0.6);
  return { full: false, r, alongX, span, lo, a0, ww };
}

/**
 * The street entrance of a place of worship (on the lot's front edge, facing the street),
 * matching what buildWorship / buildWorshipEmbedded put there. `packed`: embedded variant.
 */
export function worshipEntrance(lot: LotLike, packed: boolean): { x: number; z: number; nx: number; nz: number } {
  const fr = front(lot);
  let x = lot.x, z = lot.z;
  if (packed) {
    const s = embeddedSlice(lot);
    if (!s.full) {
      const mid = s.a0 + s.ww / 2;
      if (s.alongX) x = mid;
      else z = mid;
    }
  }
  if (fr.nz !== 0) z = lot.z + fr.nz * lot.d / 2;
  else x = lot.x + fr.nx * lot.w / 2;
  return { x, z, nx: fr.nx, nz: fr.nz };
}

export function buildWorshipEmbedded(kind: WorshipKind, lot: LotLike, baseY: number, town: 'market' | 'old' | 'mixed' | 'chawl' | 'house' = 'mixed'): Piece[] {
  const sl = embeddedSlice(lot);
  if (sl.full) return buildWorship(kind, lot, baseY);
  const { r, alongX, span, lo, a0, ww } = sl;
  const fr = front(lot);
  const rect = (s0: number, s1: number) => (alongX
    ? { x: (s0 + s1) / 2, z: lot.z, w: s1 - s0, d: lot.d }
    : { x: lot.x, z: (s0 + s1) / 2, w: lot.w, d: s1 - s0 });
  const out: Piece[] = [];
  const sub = { ...rect(a0, a0 + ww), h: lot.h, seed: lot.seed, door: { nx: fr.nx, nz: fr.nz } };
  out.push(...buildWorshipSmall(kind, sub, baseY, r));
  const alley = 0.6 + r() * 0.8;
  for (const [s0, s1] of [[lo, a0 - alley], [a0 + ww + alley, lo + span]]) {
    if (s1 - s0 < 3) continue;
    for (const p of splitFrontage(rect(s0, s1), fr, r)) townBuilding(out, p, fr, baseY, r, TOWN[town]);
  }
  return out;
}

/** Small versions: a corner temple, a one-minaret masjid, a chapel with a cross, a small gurdwara. */
export function buildWorshipSmall(kind: WorshipKind, lot: LotLike, baseY: number, r: Rand): Piece[] {
  const out: Piece[] = [];
  const fr = front(lot);
  const f = frontOf(lot.x, lot.z, lot.w, lot.d, fr);
  const span = spanOf(f), depth = depthOf(f);
  // the building sits a little back from the street, with a forecourt
  const back = Math.min(3, depth * 0.25);
  const bd = Math.min(depth - back, 12), bw = span - 0.6;
  const cx = lot.x - fr.nx * (back / 2 + (depth - back - bd) / 2), cz = lot.z - fr.nz * (back / 2 + (depth - back - bd) / 2);
  const W = fr.nz !== 0 ? bw : bd, D = fr.nz !== 0 ? bd : bw;
  const b = frontOf(cx, cz, W, D, fr);
  const s = Math.min(bw, bd);
  switch (kind) {
    case 'temple': {
      const col = pick(r, [0xf3e3c3, 0xe9a46b, 0xf2c94c, 0xe58b6b, 0xfff2dc]);
      out.push(P('box', 'stone', cx, baseY, cz, W, 0.8, D, 0xd8c8a8, { solid: true, foot: true }));
      const sw = Math.min(5, s * 0.6);
      out.push(P('box', 'plaster', cx, baseY + 0.8, cz, sw, 3.6, sw, col, { solid: true }));
      let y = baseY + 4.4, r0 = sw * 1.02;
      for (let k = 0; k < 3; k++) {
        out.push({ ...P('cone4', 'stone', cx, y, cz, r0, 3.2 - k * 0.6, r0, k % 2 ? 0xe8d8b8 : col), yaw: Math.PI / 4 });
        y += 1.9 - k * 0.3;
        r0 *= 0.66;
      }
      out.push(P('dome', 'gold', cx, y + 0.8, cz, 0.4, 0.5, 0.4, 0xd4a017));
      out.push(P('cyl', 'trim', cx, y + 0.8, cz, 0.05, 2.4, 0.05, 0x4a3b2c));
      out.push(P('flag', 'cloth', cx, y + 2.4, cz, 1.2, 0.7, 1, 0xff9933));
      // bells and marigold strings over the entrance, a bit of a porch
      out.push(onFront(b, 'box', 'cloth', 0, 0.4, baseY + 3.1, sw * 1.2, 0.16, 0.05, 0xf59e0b));
      out.push(onFront(b, 'box', 'stone', 0, 0.8, baseY + 3.4, sw * 1.3, 0.25, 1.8, 0xe8d8b8, { perch: true }));
      for (const sx of [-1, 1]) out.push(onFront(b, 'cyl', 'stone', sx * sw * 0.55, 1.5, baseY + 0.8, 0.3, 2.6, 0.3, 0xeee4cf));
      break;
    }
    case 'mosque': {
      const white = pick(r, [0xf2efe6, 0xe9f0e6, 0xeef2f6]), green = pick(r, [0x2e7d4f, 0x1f6f5a, 0x3a8a5a]);
      out.push(P('box', 'stone', cx, baseY, cz, W, 5.6, D, white, { solid: true, foot: true }));
      out.push(P('box', 'plaster', cx, baseY + 5.1, cz, W + 0.1, 0.5, D + 0.1, green));
      out.push(onFront(b, 'box', 'plaster', 0, 0.02, baseY + 0.02, Math.min(3, span * 0.3), 3.2, 0.05, green));
      const dr = s * 0.32;
      out.push(P('cyl', 'stone', cx, baseY + 5.6, cz, dr * 2, 0.7, dr * 2, white));
      out.push(P('dome', 'stone', cx, baseY + 6.3, cz, dr * 2, dr * 1.4, dr * 2, white));
      out.push(P('cyl', 'gold', cx, baseY + 6.3 + dr * 1.4, cz, 0.08, 1, 0.08, 0xd4a017));
      // one minaret at a front corner, with a loudspeaker balcony
      const side = r() < 0.5 ? -1 : 1;
      const m = onFront(b, 'cyl', 'stone', side * (span / 2 - 0.9), -0.9, baseY, 1.3, 13, 1.3, white, { solid: true });
      out.push(m);
      out.push({ ...m, mat: 'plaster', y: baseY + 9, sx: 2, sy: 0.4, sz: 2, color: green, solid: false, perch: true });
      out.push({ ...m, mat: 'plaster', shape: 'dome', y: baseY + 13, sx: 1.3, sy: 1.2, sz: 1.3, color: green, solid: false });
      out.push({ ...m, mat: 'gold', y: baseY + 14.2, sx: 0.07, sy: 0.9, sz: 0.07, color: 0xd4a017, solid: false });
      break;
    }
    case 'church': {
      const cream = pick(r, [0xefe7d6, 0xf4f1ea, 0xe8d8c4]), roof = pick(r, [0x8e3b2e, 0x7a5040, 0x5a6a7a]);
      const nw = Math.min(7, span - 1);
      const nave = fr.nz !== 0 ? { w: nw, d: D } : { w: W, d: nw };
      out.push(P('box', 'stone', cx, baseY, cz, nave.w, 6, nave.d, cream, { solid: true, foot: true }));
      // gable roof prism: its ridge runs along local z, so turn it to run front-to-back
      out.push({ ...P('prism', 'stone', cx, baseY + 6, cz, nw + 0.5, 2.6, (fr.nz !== 0 ? nave.d : nave.w) + 0.3, roof), yaw: Math.atan2(fr.nx, fr.nz) });
      // a taller front gable with a cross, a round window, a door
      const g = frontOf(cx, cz, nave.w, nave.d, fr);
      out.push(onFront(g, 'box', 'stone', 0, 0.2, baseY, nw * 0.7, 9, 0.4, cream));
      out.push(onFront(g, 'box', 'gold', 0, 0.3, baseY + 9, 0.16, 2.2, 0.16, 0xf6f4ee));
      out.push(onFront(g, 'box', 'gold', 0, 0.3, baseY + 10.3, 1.2, 0.16, 0.16, 0xf6f4ee));
      out.push(onFront(g, 'cyl', 'trim', 0, 0.42, baseY + 6.2, 0.9, 0.04, 0.9, 0x2a3f6a, { pitch: Math.PI / 2 }));
      out.push(onFront(g, 'box', 'trim', 0, 0.42, baseY, 1.4, 2.6, 0.05, 0x5a3a24));
      break;
    }
    case 'gurdwara': {
      const white = 0xf6f4ee;
      out.push(P('box', 'stone', cx, baseY, cz, W, 6, D, white, { solid: true, foot: true }));
      out.push(P('cyl', 'stone', cx, baseY + 6, cz, s * 0.5, 1, s * 0.5, white));
      out.push(P('dome', 'stone', cx, baseY + 7, cz, s * 0.5, s * 0.4, s * 0.5, white));
      out.push(P('dome', 'gold', cx, baseY + 7 + s * 0.4, cz, 0.45, 1.1, 0.45, 0xd4a017));
      const n = onFront(b, 'cyl', 'cloth', span / 2 - 0.6, back * 0.6, baseY, 0.3, 12, 0.3, 0xff9933);
      out.push(n, { ...n, shape: 'flag', y: baseY + 10, sx: 2.4, sy: 1.6, sz: 1, yaw: 0 }, { ...n, mat: 'gold', shape: 'dome', y: baseY + 12, sx: 0.3, sy: 0.4, sz: 0.3, color: 0xd4a017 });
      break;
    }
  }
  return out;
}

/** seeded rand (same as CityGen.mulberry32, kept local so this module has no imports) */
export function mulberry(seed: number): Rand {
  let a = (Math.floor(seed * 4294967296) ^ 0x9e3779b9) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Axis-aligned overlap test for two `foot` pieces (with a small tolerance). */
export function footprintsOverlap(a: Piece, b: Piece, eps = 1e-6): boolean {
  return Math.abs(a.x - b.x) < (a.sx + b.sx) / 2 - eps && Math.abs(a.z - b.z) < (a.sz + b.sz) / 2 - eps;
}

/** Is a `foot` piece inside its lot? */
export function insideLot(p: Piece, lot: LotLike, eps = 1e-6): boolean {
  return p.x - p.sx / 2 >= lot.x - lot.w / 2 - eps && p.x + p.sx / 2 <= lot.x + lot.w / 2 + eps
    && p.z - p.sz / 2 >= lot.z - lot.d / 2 - eps && p.z + p.sz / 2 <= lot.z + lot.d / 2 + eps;
}
