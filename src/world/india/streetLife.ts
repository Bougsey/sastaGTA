/**
 * Pure street clutter for the Indian cities (unit tested, no three.js).
 *
 * Every block edge gets what an Indian street has on and over its footpath: food stalls and
 * carts against the shopfronts (chai, vada pav, fruit), parked two-wheelers in clusters at the
 * kerb, handcarts on the road edge, garbage heaps at the corners, small roadside shrines,
 * broken kerb stones, and the tangle of overhead cables on leaning poles (with drops to the
 * buildings and spans across the street). Everything is `Piece`s for the chunked instancing in
 * IndiaCity, plus the spots other systems use (crowds gather at stalls and shrines, rats come
 * out at the garbage, birds sit on the wires, cats on the stall roofs).
 */
import { insideBuilding, type CityLayout } from '../CityGen';
import type { CityTheme, DistrictStyle } from '../theme';
import { cable, mulberry, wheel, type Piece } from './buildingGen';
import { isIndianStyle } from './landmarks';

export type SpotKind = 'stall' | 'shrine' | 'garbage' | 'bikes' | 'cart';

export interface StreetSpot {
  kind: SpotKind;
  x: number; z: number;
  /** facing the road */
  yaw: number;
}

export interface StreetLife {
  pieces: Piece[];
  spots: StreetSpot[];
  /** perches for birds: points on the cables and pole tops */
  wirePoints: { x: number; y: number; z: number }[];
}

const SCOOTERS = [0x2f6fd6, 0xd8262b, 0xf2f2ee, 0x1a1a1a, 0x8a8f96, 0x3fae6a, 0xe8c547, 0x6b2a8a, 0x9c5a3c];
const CART = [0x2a6fb0, 0x1e7b3a, 0xd2232a, 0xf59e0b, 0x8a5a30, 0x00838f];
const FRUIT = [0xf59e0b, 0xd2232a, 0x7cb342, 0xffeb3b, 0xe65100, 0x8bc34a];
const GARBAGE = [0x4a4238, 0x3a3a30, 0x5a5040, 0x6a6a5a];
const BAGS = [0x1a1a1a, 0x2a62a8, 0xe0e0e0, 0x2e7d32, 0xd2232a];

/** how busy each style's streets are with stalls (0..1) */
const STALLS: Partial<Record<DistrictStyle, number>> = {
  'in-market': 0.75, 'in-oldcity': 0.7, 'in-chawl': 0.5, 'in-slum': 0.45, 'in-highrise': 0.35, 'in-seaface': 0.4, 'in-techpark': 0.3, 'in-bungalow': 0.15,
};

/** chance that a block edge is a bazaar: stalls shoulder to shoulder, two rows deep */
const BAZAAR: Partial<Record<DistrictStyle, number>> = {
  'in-market': 0.55, 'in-oldcity': 0.55, 'in-chawl': 0.25, 'in-slum': 0.3, 'in-highrise': 0.15, 'in-seaface': 0.2, 'in-techpark': 0.12, 'in-bungalow': 0.04,
};
/** garbage per district style (times theme.garbage): poor and waterfront areas worst, rich ones clean */
export const GARBAGE_STYLE: Partial<Record<DistrictStyle, number>> = {
  'in-slum': 1, 'in-chawl': 0.8, 'in-seaface': 0.7, 'in-oldcity': 0.6, 'in-market': 0.6, 'in-highrise': 0.2, 'in-bungalow': 0.12, 'in-techpark': 0.08,
};
const LITTER = [0xf2f2ee, 0xe8e0c8, 0x2a62a8, 0xd2232a, 0x1a1a1a, 0x7cb342, 0xf59e0b, 0xb0b0a8];

interface Obstacle { x: number; z: number; r: number }

/**
 * Clutter for every Indian-styled block. `obstacles` (streetlights, hydrants, bus stops...) are
 * kept clear. Deterministic for a seed.
 */
export function streetLife(L: CityLayout, theme: CityTheme, obstacles: Obstacle[] = []): StreetLife {
  const out: Piece[] = [];
  const spots: StreetSpot[] = [];
  const wirePoints: StreetLife['wirePoints'] = [];
  const r = mulberry(((theme.seed * 7 + 3) % 8191) / 8191);
  const taken: Obstacle[] = obstacles.concat(L.streetlights.map((s) => ({ x: s.x, z: s.z, r: 0.5 })));
  const free = (x: number, z: number, rad: number) => {
    if (insideBuilding(L, x, z, rad * 0.3)) return false; // edges where the buildings reach the kerb
    for (const o of taken) if ((o.x - x) ** 2 + (o.z - z) ** 2 < (o.r + rad) ** 2) return false;
    return true;
  };
  const claim = (x: number, z: number, rad: number) => taken.push({ x, z, r: rad });
  const sw = L.sidewalk;
  const CY = 0.18; // kerb top
  for (const b of L.blocks) {
    const style = theme.districts[b.district]?.style;
    if (!isIndianStyle(style)) continue;
    const park = b.lots.some((l) => l.kind === 'park');
    const stallP = STALLS[style!] ?? 0.3;
    const edges: [number, number, number, number, number, number][] = [
      [b.minX, b.minZ, b.maxX, b.minZ, 0, -1],
      [b.maxX, b.maxZ, b.minX, b.maxZ, 0, 1],
      [b.minX, b.maxZ, b.minX, b.minZ, -1, 0],
      [b.maxX, b.minZ, b.maxX, b.maxZ, 1, 0],
    ];
    // poles of this block, in order around it (cables run pole to pole)
    for (const [x0, z0, x1, z1, nx, nz] of edges) {
      const len = Math.hypot(x1 - x0, z1 - z0);
      const tx = (x1 - x0) / len, tz = (z1 - z0) / len;
      const yaw = Math.atan2(nx, nz);
      /** a point `along` the edge, `inset` m in from the kerb (negative = out on the road) */
      const at = (along: number, inset: number) => ({ x: x0 + tx * along - nx * inset, z: z0 + tz * along - nz * inset });

      // --- poles and cables
      const poles: { x: number; z: number; top: number }[] = [];
      for (let a = 5 + r() * 4; a < len - 4; a += 15 + r() * 7) {
        const p = at(a, 0.35);
        if (!free(p.x, p.z, 0.35)) continue;
        const top = 7.6 + r() * 1.2;
        const lean = (r() - 0.5) * 0.08;
        out.push({ shape: 'cyl', mat: 'concrete', x: p.x, y: CY, z: p.z, sx: 0.22, sy: top, sz: 0.22, yaw: yaw + Math.PI / 2, pitch: lean, color: r() < 0.5 ? 0x8a8478 : 0x5a5248, solid: true, layer: 'wires' });
        out.push({ shape: 'box', mat: 'metal', x: p.x, y: CY + top - 0.6, z: p.z, sx: 1.4, sy: 0.08, sz: 0.1, yaw, color: 0x3a3a3a, layer: 'wires', lod: 'mid' });
        // a transformer box or a junction box on some poles
        if (r() < 0.25) out.push({ shape: 'box', mat: 'metal', x: p.x - nx * 0.25, y: CY + 4.5, z: p.z - nz * 0.25, sx: 0.6, sy: 0.9, sz: 0.4, yaw, color: 0x6a7068, layer: 'wires', lod: 'mid' });
        claim(p.x, p.z, 0.5);
        poles.push({ x: p.x, z: p.z, top: CY + top });
        wirePoints.push({ x: p.x, y: CY + top, z: p.z });
      }
      for (let i = 1; i < poles.length; i++) {
        const A = poles[i - 1], B = poles[i];
        const n = 3 + Math.floor(r() * 3);
        for (let k = 0; k < n; k++) {
          const ya = A.top - 0.55 - k * 0.22 + (r() - 0.5) * 0.1, yb = B.top - 0.55 - k * 0.22 + (r() - 0.5) * 0.1;
          const off = (k - n / 2) * 0.12;
          const sag = 0.35 + r() * 0.8;
          cable(out, A.x + tx * 0 - nx * off, ya, A.z - nz * off, B.x - nx * off, yb, B.z - nz * off, sag);
          if (k === 0) wirePoints.push({ x: (A.x + B.x) / 2, y: (ya + yb) / 2 - sag, z: (A.z + B.z) / 2 });
        }
      }
      for (const P of poles) {
        // service drops to the shopfronts behind the footpath
        const drops = Math.floor(r() * 3);
        for (let k = 0; k < drops; k++) {
          const along = (r() - 0.5) * 8;
          const bx = P.x - nx * (sw - 0.2) + tx * along, bz = P.z - nz * (sw - 0.2) + tz * along;
          cable(out, P.x, P.top - 0.7, P.z, bx, CY + 5 + r() * 2, bz, 0.25 + r() * 0.3, 0x222222, 0.025);
        }
        // a span across the street to the building on the other side (one direction only)
        if ((nx > 0 || nz > 0) && r() < 0.35) {
          const across = L.roadWidth + sw - 0.2;
          const ex = P.x + nx * across, ez = P.z + nz * across;
          cable(out, P.x, P.top - 0.5, P.z, ex, CY + 6 + r(), ez, 0.6 + r() * 0.6);
          wirePoints.push({ x: (P.x + ex) / 2, y: P.top - 1.4, z: (P.z + ez) / 2 });
        }
      }

      // --- food stalls and carts against the shopfronts (back of the footpath). On a bazaar edge
      // they stand shoulder to shoulder, with a second row at the kerb: the footpath is gone and
      // people walk on the road.
      const bazaar = r() < (BAZAAR[style!] ?? 0);
      const gapMin = bazaar ? 2.3 : 7, gapVar = bazaar ? 1.3 : 9;
      for (let a = 2.5 + r() * (bazaar ? 1 : 6); a < len - 2.5; a += gapMin + r() * gapVar) {
        if (!bazaar && r() > stallP) continue;
        const p = at(a, sw - 0.75);
        if (!free(p.x, p.z, bazaar ? 0.9 : 1.1)) continue;
        claim(p.x, p.z, bazaar ? 1.0 : 1.2);
        stall(out, p.x, CY, p.z, yaw, r);
        spots.push({ kind: 'stall', x: p.x, z: p.z, yaw });
        if (bazaar && r() < 0.55) {
          const q = at(a + (r() - 0.5), 0.95);
          if (free(q.x, q.z, 0.9)) {
            claim(q.x, q.z, 1.0);
            stall(out, q.x, CY, q.z, yaw + Math.PI, r); // facing the shops, its back to the road
            spots.push({ kind: 'stall', x: q.x, z: q.z, yaw });
          }
        }
      }

      // --- garbage: plastic and paper along the kerb and the walls, an overflowing bin
      const g = theme.garbage * (GARBAGE_STYLE[style!] ?? 0);
      const scatter = Math.round(g * (8 + r() * 14));
      for (let k = 0; k < scatter; k++) {
        const wall = r() < 0.4;
        const p = at(1 + r() * (len - 2), wall ? sw - 0.15 - r() * 0.3 : -0.1 - r() * 0.5);
        const s = 0.12 + r() * 0.3;
        out.push({ shape: 'box', mat: 'cloth', x: p.x, y: wall ? CY : 0.004, z: p.z, sx: s, sy: 0.02 + r() * 0.05, sz: s * (0.5 + r()), yaw: r() * 6, color: pickN(r, LITTER), layer: 'clutter', lod: 'near' });
      }
      if (r() < g * 0.6) {
        const p = at(3 + r() * (len - 6), 0.7);
        if (free(p.x, p.z, 0.8)) {
          claim(p.x, p.z, 0.8);
          bin(out, p.x, CY, p.z, r);
          spots.push({ kind: 'garbage', x: p.x, z: p.z, yaw });
        }
      }
      // heaps along slum / waterfront edges, not just at the corners
      if (r() < g * 0.5) {
        const p = at(5 + r() * (len - 10), sw - 1.0);
        if (free(p.x, p.z, 1.2)) {
          claim(p.x, p.z, 1.2);
          garbage(out, p.x, CY, p.z, r);
          spots.push({ kind: 'garbage', x: p.x, z: p.z, yaw });
        }
      }

      // --- a small roadside shrine (under a tree, at a wall), often
      if (r() < (park ? 0.5 : 0.4)) {
        const p = at(3 + r() * (len - 6), sw - 0.45);
        if (free(p.x, p.z, 0.7)) {
          claim(p.x, p.z, 0.8);
          shrine(out, p.x, CY, p.z, yaw, r);
          spots.push({ kind: 'shrine', x: p.x, z: p.z, yaw });
        }
      }

      // --- parked two-wheelers in clusters at the kerb (half on the road)
      for (let a = 3 + r() * 8; a < len - 5; a += 9 + r() * 12) {
        if (r() < 0.35) continue;
        const n = 3 + Math.floor(r() * 6);
        const p0 = at(a, -0.55);
        if (!free(p0.x, p0.z, 1.0)) continue;
        for (let k = 0; k < n; k++) {
          const p = at(a + k * 0.85, -0.55 + (r() - 0.5) * 0.25);
          if (!free(p.x, p.z, 0.3)) break;
          twoWheeler(out, p.x, 0, p.z, yaw + Math.PI / 2 + 0.5 + (r() - 0.5) * 0.3, pickN(r, SCOOTERS));
          claim(p.x, p.z, 0.4);
        }
        spots.push({ kind: 'bikes', x: p0.x, z: p0.z, yaw });
      }

      // --- a handcart on the road edge
      if (r() < 0.3) {
        const p = at(6 + r() * (len - 12), -1.0);
        if (free(p.x, p.z, 1.2)) {
          claim(p.x, p.z, 1.2);
          handcart(out, p.x, 0, p.z, yaw + Math.PI / 2 + (r() - 0.5) * 0.4, r);
          spots.push({ kind: 'cart', x: p.x, z: p.z, yaw });
        }
      }

      // --- broken kerb stones
      if (r() < 0.45) {
        const p = at(4 + r() * (len - 8), 0.05);
        for (let k = 0; k < 2 + Math.floor(r() * 3); k++) {
          const s = 0.25 + r() * 0.35;
          out.push({ shape: 'rock', mat: 'concrete', x: p.x + (r() - 0.5) * 1.4, y: 0, z: p.z + (r() - 0.5) * 1.4, sx: s * 1.4, sy: s * 0.8, sz: s, yaw: r() * 6, color: 0x9a968c, layer: 'clutter', lod: 'near' });
        }
      }
    }

    // --- garbage heaps at one or two corners of the block (rats live here)
    const corners = [[b.minX, b.minZ, 1, 1], [b.maxX, b.minZ, -1, 1], [b.maxX, b.maxZ, -1, -1], [b.minX, b.maxZ, 1, -1]];
    const gb = theme.garbage * (GARBAGE_STYLE[style!] ?? 0);
    for (const [cx, cz, sx, sz] of corners) {
      if (r() > Math.min(0.9, 0.05 + 0.75 * gb)) continue;
      const x = cx + sx * (1.6 + r() * 1.5), z = cz + sz * (1.6 + r() * 1.5);
      if (!free(x, z, 1)) continue;
      claim(x, z, 1.1);
      garbage(out, x, CY, z, r);
      spots.push({ kind: 'garbage', x, z, yaw: 0 });
    }
  }
  return { pieces: out, spots, wirePoints };
}

const pickN = (r: () => number, a: readonly number[]) => a[Math.min(a.length - 1, Math.floor(r() * a.length))];

/** local → world for a prop facing `yaw` (+z toward the road), x across */
function L2W(x: number, z: number, yaw: number, lx: number, lz: number): [number, number] {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return [x + lx * c + lz * s, z - lx * s + lz * c];
}

function box(out: Piece[], x: number, y: number, z: number, yaw: number, lx: number, lz: number, sx: number, sy: number, sz: number, mat: Piece['mat'], color: number, extra: Partial<Piece> = {}): void {
  const [wx, wz] = L2W(x, z, yaw, lx, lz);
  out.push({ shape: 'box', mat, x: wx, y, z: wz, sx, sy, sz, yaw, color, layer: 'clutter', lod: 'near', ...extra });
}

/** chai counter, vada pav cart or fruit cart (+ a stool or two) */
function stall(out: Piece[], x: number, y: number, z: number, yaw: number, r: () => number): void {
  const kind = r();
  const col = pickN(r, CART);
  if (kind < 0.35) {
    // chai: a counter with a kettle on a stove, glasses, a bench in front, a tarp overhead
    box(out, x, y, z, yaw, 0, 0, 1.5, 0.95, 0.7, 'plaster', 0x8a5a30, { solid: true });
    const [kx, kz] = L2W(x, z, yaw, 0.35, 0);
    out.push({ shape: 'cyl', mat: 'metal', x: kx, y: y + 0.95, z: kz, sx: 0.28, sy: 0.32, sz: 0.28, yaw: 0, color: 0xb0b0b0, layer: 'clutter', lod: 'near' });
    box(out, x, y, z, yaw, 0, 1.1, 1.6, 0.42, 0.35, 'trim', 0x5a4030);
    box(out, x, y + 2.15, z, yaw, 0, 0.3, 2.4, 0.05, 2.0, 'tarp', pickN(r, [0x2f6db5, 0xd2232a, 0xf59e0b]), { pitch: 0.2, perch: true });
    for (const s of [-1, 1]) box(out, x, y, z, yaw, s * 1.1, 1.1, 0.06, 2.0, 0.06, 'trunk', 0x6a5038);
  } else if (kind < 0.65) {
    // vada pav / snack cart: a cart on wheels with a glass case and a stove, an umbrella
    box(out, x, y + 0.35, z, yaw, 0, 0, 1.7, 0.6, 0.9, 'plaster', col, { solid: true });
    box(out, x, y + 0.95, z, yaw, -0.3, 0, 0.8, 0.45, 0.6, 'trim', 0xcfe0e0);
    for (const s of [-1, 1]) {
      const [wx, wz] = L2W(x, z, yaw, s * 0.6, 0.48);
      wheel(out, wx, y + 0.3, wz, yaw - Math.PI / 2, 0.3, 0.06, 0x2a2a2a, { layer: 'clutter' });
    }
    const [ux, uz] = L2W(x, z, yaw, 0.6, 0);
    out.push({ shape: 'cyl', mat: 'trunk', x: ux, y: y + 0.9, z: uz, sx: 0.05, sy: 1.5, sz: 0.05, yaw: 0, color: 0x555555, layer: 'clutter', lod: 'near' });
    out.push({ shape: 'cone4', mat: 'cloth', x: ux, y: y + 2.2, z: uz, sx: 2.0, sy: 0.45, sz: 2.0, yaw: Math.PI / 4, color: pickN(r, [0x2a6fb0, 0x1e7b3a, 0xd2232a, 0xf59e0b]), layer: 'clutter', lod: 'near', perch: true });
  } else if (kind < 0.75) {
    // pani puri: a steel-topped cart with a big glass jar of puris and pots of water
    box(out, x, y + 0.35, z, yaw, 0, 0, 1.4, 0.55, 0.8, 'plaster', col, { solid: true });
    box(out, x, y + 0.9, z, yaw, 0, 0, 1.45, 0.05, 0.85, 'metal', 0xc8c8c8);
    out.push({ shape: 'dome', mat: 'trim', ...xz(x, z, yaw, -0.3, 0), y: y + 0.95, sx: 0.7, sy: 0.5, sz: 0.7, yaw: 0, color: 0xe8c890, layer: 'clutter', lod: 'near' });
    for (const lx of [0.25, 0.5]) out.push({ shape: 'cyl', mat: 'metal', ...xz(x, z, yaw, lx, 0), y: y + 0.95, sx: 0.26, sy: 0.3, sz: 0.26, yaw: 0, color: 0xb8b8b8, layer: 'clutter', lod: 'near' });
    for (const s of [-1, 1]) wheel(out, ...xz3(x, y + 0.25, z, yaw, s * 0.5, 0.43), yaw - Math.PI / 2, 0.25, 0.05, 0x2a2a2a, { layer: 'clutter' });
  } else if (kind < 0.85) {
    // tender coconuts: a heap of green coconuts on a low cart, a few on the kerb
    box(out, x, y + 0.45, z, yaw, 0, 0, 1.8, 0.1, 0.9, 'trunk', 0x7a5638, { solid: true });
    for (let k = 0; k < 9; k++) {
      out.push({ shape: 'rock', mat: 'leaf', ...xz(x, z, yaw, -0.75 + (k % 5) * 0.37, (k < 5 ? -0.18 : 0.18) + (r() - 0.5) * 0.1), y: y + 0.55 + (k >= 5 ? 0.18 : 0), sx: 0.36, sy: 0.32, sz: 0.36, yaw: r() * 6, color: pickN(r, [0x4f8a2a, 0x5f9a32, 0x6aa63a, 0x3f7a24]), layer: 'clutter', lod: 'near' });
    }
    for (let k = 0; k < 3; k++) out.push({ shape: 'rock', mat: 'leaf', ...xz(x, z, yaw, -0.6 + k * 0.5, 0.7), y, sx: 0.36, sy: 0.32, sz: 0.36, yaw: r() * 6, color: 0x5f9a32, layer: 'clutter', lod: 'near' });
  } else if (kind < 0.92) {
    // momos: a cart with a tall aluminium steamer stack and a bottle of red chutney
    box(out, x, y + 0.35, z, yaw, 0, 0, 1.3, 0.6, 0.8, 'plaster', col, { solid: true });
    for (let k = 0; k < 3; k++) out.push({ shape: 'cyl', mat: 'metal', ...xz(x, z, yaw, -0.2, 0), y: y + 0.95 + k * 0.2, sx: 0.55, sy: 0.18, sz: 0.55, yaw: 0, color: 0xd0d0d0, layer: 'clutter', lod: 'near' });
    out.push({ shape: 'cyl', mat: 'trim', ...xz(x, z, yaw, 0.35, 0.1), y: y + 0.95, sx: 0.1, sy: 0.25, sz: 0.1, yaw: 0, color: 0xc0201a, layer: 'clutter', lod: 'near' });
    for (const s of [-1, 1]) wheel(out, ...xz3(x, y + 0.25, z, yaw, s * 0.45, 0.43), yaw - Math.PI / 2, 0.25, 0.05, 0x2a2a2a, { layer: 'clutter' });
  } else {
    // fruit cart: a flat cart heaped with fruit
    box(out, x, y + 0.6, z, yaw, 0, 0, 2.1, 0.12, 1.0, 'trunk', 0x7a5638, { solid: true });
    for (const s of [-1, 1]) {
      const [wx, wz] = L2W(x, z, yaw, s * 0.55, 0.52);
      wheel(out, wx, y + 0.35, wz, yaw - Math.PI / 2, 0.35, 0.06, 0x3a3a3a, { layer: 'clutter' });
    }
    for (let k = 0; k < 5; k++) {
      const [fx, fz] = L2W(x, z, yaw, -0.8 + k * 0.4, (r() - 0.5) * 0.3);
      out.push({ shape: 'rock', mat: 'cloth', x: fx, y: y + 0.66, z: fz, sx: 0.5, sy: 0.4, sz: 0.7, yaw: r() * 6, color: pickN(r, FRUIT), layer: 'clutter', lod: 'near' });
    }
  }
}

const xz = (x: number, z: number, yaw: number, lx: number, lz: number) => {
  const [wx, wz] = L2W(x, z, yaw, lx, lz);
  return { x: wx, z: wz };
};
const xz3 = (x: number, y: number, z: number, yaw: number, lx: number, lz: number): [number, number, number] => {
  const [wx, wz] = L2W(x, z, yaw, lx, lz);
  return [wx, y, wz];
};

/** a municipal bin, overflowing: bags heaped on and around it */
function bin(out: Piece[], x: number, y: number, z: number, r: () => number): void {
  out.push({ shape: 'cyl', mat: 'metal', x, y, z, sx: 0.8, sy: 0.9, sz: 0.8, yaw: 0, color: pickN(r, [0x2e7d32, 0x2a62a8, 0x5a5a5a]), layer: 'clutter', lod: 'near' });
  for (let k = 0; k < 6; k++) {
    const top = k < 2;
    out.push({ shape: 'rock', mat: 'cloth', x: x + (r() - 0.5) * (top ? 0.4 : 1.8), y: top ? y + 0.85 : y, z: z + (r() - 0.5) * (top ? 0.4 : 1.8), sx: 0.4, sy: 0.35, sz: 0.4, yaw: r() * 6, color: pickN(r, BAGS), layer: 'clutter', lod: 'near' });
  }
}

/** a small shrine: a painted niche on a plinth with a little spire, a flag and marigolds */
function shrine(out: Piece[], x: number, y: number, z: number, yaw: number, r: () => number): void {
  box(out, x, y, z, yaw, 0, 0, 1.0, 0.5, 0.75, 'stone', 0xeee4cf);
  box(out, x, y + 0.5, z, yaw, 0, 0, 0.75, 0.85, 0.6, 'plaster', pickN(r, [0xe65100, 0xd2232a, 0xf59e0b, 0xf2efe6]));
  box(out, x, y + 0.6, z, yaw, 0, 0.31, 0.4, 0.55, 0.02, 'trim', 0x2a1a10);
  out.push({ shape: 'cone4', mat: 'stone', x, y: y + 1.35, z, sx: 0.85, sy: 0.75, sz: 0.85, yaw: yaw + Math.PI / 4, color: 0xe8d8b8, layer: 'clutter', lod: 'near' });
  box(out, x, y + 1.32, z, yaw, 0, 0.32, 0.8, 0.12, 0.04, 'cloth', 0xf59e0b);
  out.push({ shape: 'cyl', mat: 'trim', x, y: y + 2.0, z, sx: 0.03, sy: 1.1, sz: 0.03, yaw: 0, color: 0x4a3b2c, layer: 'clutter', lod: 'near' });
  out.push({ shape: 'flag', mat: 'cloth', x, y: y + 2.7, z, sx: 0.6, sy: 0.4, sz: 1, yaw: yaw + Math.PI / 2, color: 0xff9933, layer: 'clutter', lod: 'near' });
}

/**
 * A parked two-wheeler (local +z = front): mostly step-through scooters (leg shield, floorboard,
 * rounded rear cowl, seat, handlebar with headlamp, tail light), some commuter motorbikes
 * (engine block, tank, long seat). Small wheels, everything on the kickstand.
 */
function twoWheeler(out: Piece[], x: number, y: number, z: number, yaw: number, color: number): void {
  const motor = ((Math.floor(x * 7.31) ^ Math.floor(z * 3.17)) & 3) === 0;
  const dark = 0x1a1a1a, grey = 0x3a3a3c;
  for (const s of [-1, 1]) {
    const [wx, wz] = L2W(x, z, yaw, 0, s * (motor ? 0.62 : 0.56));
    wheel(out, wx, y + (motor ? 0.3 : 0.22), wz, yaw, motor ? 0.3 : 0.22, 0.09, 0x161616, { layer: 'clutter' });
  }
  if (motor) {
    box(out, x, y + 0.24, z, yaw, 0, 0.02, 0.24, 0.3, 0.42, 'trim', grey); // engine
    box(out, x, y + 0.58, z, yaw, 0, 0.16, 0.3, 0.2, 0.42, 'metal', color); // tank
    box(out, x, y + 0.62, z, yaw, 0, -0.32, 0.26, 0.09, 0.56, 'cloth', dark); // seat
    box(out, x, y + 0.52, z, yaw, 0, -0.62, 0.16, 0.06, 0.3, 'metal', color); // rear mudguard
    box(out, x, y + 0.3, z, yaw, 0.1, -0.3, 0.06, 0.06, 0.55, 'metal', 0x9a9a9a); // exhaust
    box(out, x, y + 0.62, z, yaw, 0, 0.48, 0.05, 0.38, 0.05, 'trim', grey); // fork
    box(out, x, y + 0.98, z, yaw, 0, 0.46, 0.66, 0.04, 0.05, 'trim', dark); // handlebar
    box(out, x, y + 0.86, z, yaw, 0, 0.56, 0.16, 0.14, 0.1, 'metal', 0xdedede); // headlamp
    return;
  }
  box(out, x, y + 0.17, z, yaw, 0, 0.06, 0.3, 0.07, 0.5, 'trim', 0x2c2c2e); // floorboard
  box(out, x, y + 0.27, z, yaw, 0, -0.36, 0.36, 0.38, 0.62, 'metal', color); // rear cowl
  box(out, x, y + 0.65, z, yaw, 0, -0.32, 0.3, 0.09, 0.58, 'cloth', dark); // seat
  box(out, x, y + 0.2, z, yaw, 0, 0.36, 0.38, 0.7, 0.08, 'metal', color); // leg shield
  box(out, x, y + 0.3, z, yaw, 0, 0.58, 0.14, 0.1, 0.3, 'metal', color); // front fender
  box(out, x, y + 0.85, z, yaw, 0, 0.4, 0.06, 0.18, 0.06, 'trim', grey); // steering column
  box(out, x, y + 1.0, z, yaw, 0, 0.4, 0.6, 0.05, 0.06, 'trim', dark); // handlebar
  box(out, x, y + 0.92, z, yaw, 0, 0.44, 0.18, 0.13, 0.12, 'metal', color); // headlamp housing
  box(out, x, y + 0.5, z, yaw, 0, -0.68, 0.14, 0.05, 0.03, 'trim', 0xb01010); // tail light
}

function handcart(out: Piece[], x: number, y: number, z: number, yaw: number, r: () => number): void {
  box(out, x, y + 0.55, z, yaw, 0, 0, 1.0, 0.1, 2.2, 'trunk', 0x8a6a48);
  box(out, x, y + 0.6, z, yaw, 0, -1.4, 0.06, 0.06, 0.9, 'trunk', 0x6a5038);
  for (const s of [-1, 1]) {
    const [wx, wz] = L2W(x, z, yaw, s * 0.55, 0.2);
    wheel(out, wx, y + 0.45, wz, yaw - Math.PI / 2, 0.45, 0.06, 0x3a3a3a, { layer: 'clutter' });
  }
  // sacks on it
  for (let k = 0; k < 3; k++) box(out, x, y + 0.65, z, yaw, (r() - 0.5) * 0.4, -0.6 + k * 0.6, 0.6, 0.35, 0.5, 'cloth', pickN(r, [0xd8c8a0, 0xc0b090, 0xe8e0d0]));
}

function garbage(out: Piece[], x: number, y: number, z: number, r: () => number): void {
  for (let k = 0; k < 4; k++) {
    const s = 0.5 + r() * 0.7;
    out.push({ shape: 'rock', mat: 'stone', x: x + (r() - 0.5) * 1.6, y: y - 0.05, z: z + (r() - 0.5) * 1.6, sx: s * 1.5, sy: s * 0.7, sz: s * 1.2, yaw: r() * 6, color: pickN(r, GARBAGE), layer: 'clutter', lod: 'near' });
  }
  for (let k = 0; k < 4; k++) {
    out.push({ shape: 'rock', mat: 'cloth', x: x + (r() - 0.5) * 2, y, z: z + (r() - 0.5) * 2, sx: 0.4, sy: 0.35, sz: 0.4, yaw: r() * 6, color: pickN(r, BAGS), layer: 'clutter', lod: 'near' });
  }
}
