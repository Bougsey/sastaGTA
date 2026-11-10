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
  | 'tarp' | 'metal' | 'trim' | 'cloth' | 'stone' | 'gold' | 'leaf' | 'trunk' | 'lawn' | 'concrete' | 'sign';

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
  if (r() < 0.5) signs(out, sub, w, d, baseY + 2.4, 1 + Math.floor(r() * 2), r);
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

function glassTower(lot: LotLike, baseY: number, r: Rand, keepHeight: boolean): Piece[] {
  const out: Piece[] = [];
  const h = keepHeight ? lot.h : Math.max(24, lot.h);
  const podium = !keepHeight && r() < 0.6;
  const color = pick(r, GLASS);
  if (podium) {
    out.push(P('box', 'concrete', lot.x, baseY, lot.z, lot.w, 7, lot.d, 0x9c9a94, { solid: true, foot: true }));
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
  switch (style) {
    case 'in-chawl': return chawl(lot, baseY, r);
    case 'in-slum': return slum(lot, baseY, r);
    case 'in-highrise': return r() < 0.6 ? glassTower(lot, baseY, r, keepHeight) : decoBlock(lot, baseY, r, Math.max(18, lot.h));
    case 'in-seaface': return decoBlock(lot, baseY, r, 24);
    case 'in-techpark': return techpark(lot, baseY, r);
    case 'in-bungalow': return bungalow(lot, baseY, r);
    case 'in-market': return shopRow(lot, baseY, r, false);
    case 'in-oldcity': return shopRow(lot, baseY, r, true);
    default: return [];
  }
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
