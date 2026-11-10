/**
 * Pure density rules for the Indian cities (unit tested, no three.js).
 *
 * The generic city generator lays lots out on a tidy grid with wide, even gaps and a deep
 * setback behind the footpath. Indian streets are packed: buildings run almost edge to edge,
 * the gaps are 0.5-2 m alleys, and shopfronts open straight onto the footpath. This module
 *  - grows the lots of packed district styles over the gaps and the setback (`packIndianLots`),
 *  - cuts a lot's frontage into narrow, irregular plots (`splitFrontage`),
 *  - decides which road segments lost their lane paint (`roadMarked`).
 * The layout is mutated in place right after generation, so every system that reads lots
 * (doors, minimap, peds, animals, the India kit) sees the same packed city.
 */
import type { CityLayout, Lot } from '../CityGen';
import type { CityTheme, DistrictStyle } from '../theme';
import { mulberry } from './buildingGen';

/** district styles whose lots get packed edge to edge (campus-like styles keep their space) */
export const PACKED_STYLES: readonly DistrictStyle[] = ['in-chawl', 'in-slum', 'in-oldcity', 'in-market', 'in-highrise', 'in-seaface'];

/** alley width between two packed lots (m) */
export const ALLEY_MIN = 0.5;
export const ALLEY_MAX = 2;
/** max extra setback behind the footpath edge (m) */
export const FRONT_SETBACK_MAX = 0.5;

const EPS = 1e-6;

/**
 * Grows the lots of packed districts: faces toward the street move out to the back edge of the
 * footpath (+ a small random setback), faces toward a neighbouring lot move into the gap until
 * only a 0.5-2 m alley is left. Doors move with their face. Returns how many lots changed.
 */
export function packIndianLots(L: CityLayout, theme: CityTheme): number {
  let changed = 0;
  for (const b of L.blocks) {
    const style = theme.districts[b.district]?.style;
    if (!style || !PACKED_STYLES.includes(style)) continue;
    const lots = b.lots.filter((l) => l.kind !== 'park');
    if (!lots.length || lots.length !== b.lots.length) continue; // park blocks stay as they are
    const r = mulberry(((b.ix * 131 + b.iz * 71 + theme.seed) % 10007) / 10007);
    const front = L.sidewalk; // block edge → back of the footpath
    // Pre-compute the new extents from the original ones (so neighbours see the old gaps).
    const next = lots.map((l) => {
      const ext = { minX: l.x - l.w / 2, maxX: l.x + l.w / 2, minZ: l.z - l.d / 2, maxZ: l.z + l.d / 2 };
      const grow = (axis: 'x' | 'z', dir: -1 | 1): number => {
        const lo = axis === 'x' ? ext.minX : ext.minZ, hi = axis === 'x' ? ext.maxX : ext.maxZ;
        const plo = axis === 'x' ? ext.minZ : ext.minX, phi = axis === 'x' ? ext.maxZ : ext.maxX;
        // nearest neighbour lot on that side whose span overlaps ours
        let gapEdge = Infinity;
        for (const o of lots) {
          if (o === l) continue;
          const olo = axis === 'x' ? o.x - o.w / 2 : o.z - o.d / 2, ohi = axis === 'x' ? o.x + o.w / 2 : o.z + o.d / 2;
          const oplo = axis === 'x' ? o.z - o.d / 2 : o.x - o.w / 2, ophi = axis === 'x' ? o.z + o.d / 2 : o.x + o.w / 2;
          if (Math.min(phi, ophi) - Math.max(plo, oplo) <= 0.5) continue;
          const d = dir > 0 ? olo - hi : lo - ohi;
          if (d >= -EPS && d < gapEdge) gapEdge = d;
        }
        if (gapEdge < Infinity) {
          // into the gap, leaving half an alley on our side
          const halfAlley = (ALLEY_MIN + r() * (ALLEY_MAX - ALLEY_MIN)) / 2;
          return Math.max(0, gapEdge / 2 - halfAlley);
        }
        // out to the footpath
        const edge = axis === 'x' ? (dir > 0 ? b.maxX - front : b.minX + front) : (dir > 0 ? b.maxZ - front : b.minZ + front);
        const target = edge - dir * r() * FRONT_SETBACK_MAX;
        return Math.max(0, dir > 0 ? target - hi : lo - target);
      };
      return { l, gx0: grow('x', -1), gx1: grow('x', 1), gz0: grow('z', -1), gz1: grow('z', 1) };
    });
    for (const { l, gx0, gx1, gz0, gz1 } of next) {
      if (gx0 + gx1 + gz0 + gz1 < EPS) continue;
      const minX = l.x - l.w / 2 - gx0, maxX = l.x + l.w / 2 + gx1;
      const minZ = l.z - l.d / 2 - gz0, maxZ = l.z + l.d / 2 + gz1;
      l.x = (minX + maxX) / 2; l.w = maxX - minX;
      l.z = (minZ + maxZ) / 2; l.d = maxZ - minZ;
      if (l.door) {
        const dr = l.door;
        if (dr.nz !== 0) { dr.z = l.z + dr.nz * (l.d / 2); dr.x = Math.min(maxX - 1, Math.max(minX + 1, dr.x)); }
        else { dr.x = l.x + dr.nx * (l.w / 2); dr.z = Math.min(maxZ - 1, Math.max(minZ + 1, dr.z)); }
      }
      changed++;
    }
  }
  return changed;
}

export interface Plot {
  /** centre and size of the plot's building (m) */
  x: number; z: number; w: number; d: number;
  /** extra setback from the lot's front face (m) */
  setback: number;
  /** 0..1 per plot, for heights / colours */
  k: number;
}

/**
 * Cuts a lot along its frontage into narrow plots of 3.5-9 m, separated by nothing (shared
 * wall) or by a 0.5-1.2 m alley, each with its own small setback and back line. Plots never
 * overlap and stay inside the lot (tested). `front` is the lot's street normal.
 */
export function splitFrontage(lot: { x: number; z: number; w: number; d: number }, front: { nx: number; nz: number }, r: () => number, minW = 3.5, maxW = 9): Plot[] {
  const alongX = front.nz !== 0; // frontage runs along x when the lot faces ±z
  const span = alongX ? lot.w : lot.d;
  const depth = alongX ? lot.d : lot.w;
  const out: Plot[] = [];
  let t = -span / 2;
  while (span / 2 - t > 0.5) {
    let w = minW + r() * (maxW - minW);
    const rest = span / 2 - t;
    if (rest - w < minW) w = rest; // the last plot takes what is left
    w = Math.min(w, rest);
    const setback = r() < 0.55 ? 0 : r() * 0.8;
    const back = r() * Math.min(2, depth * 0.15);
    const dd = Math.min(depth - setback, Math.max(2, depth - setback - back));
    // centre along the depth: the front face sits `setback` behind the lot's front face
    const fz = depth / 2 - setback - dd / 2; // offset toward the front, in front-normal units
    const c = t + w / 2;
    const fn = alongX ? front.nz : front.nx;
    const x = alongX ? lot.x + c : lot.x + fn * fz;
    const z = alongX ? lot.z + fn * fz : lot.z + c;
    out.push({ x, z, w: alongX ? w : dd, d: alongX ? dd : w, setback, k: r() });
    // shared wall or a narrow alley
    t += w + (r() < 0.45 ? 0 : 0.5 + r() * 0.7);
  }
  // trim plots pushed past the far edge by the last alley
  for (const p of out) {
    if (alongX) {
      const over = p.x + p.w / 2 - (lot.x + lot.w / 2);
      if (over > 0) { p.w -= over; p.x -= over / 2; }
    } else {
      const over = p.z + p.d / 2 - (lot.z + lot.d / 2);
      if (over > 0) { p.d -= over; p.z -= over / 2; }
    }
  }
  return out.filter((p) => p.w > 1.2 && p.d > 1.2);
}

/**
 * Does this road segment keep its lane paint? In the Indian cities about a third of the side
 * streets have none (worn off, never painted); the US-like city keeps them all.
 */
export function roadMarked(theme: CityTheme, road: number, seg: number): boolean {
  if (theme.country !== 'india') return true;
  // the two main avenues through the middle keep their paint
  const mid = Math.floor(theme.n / 2);
  if (road === mid || road === mid + 1) return true;
  const h = Math.sin(road * 127.1 + seg * 311.7 + theme.seed * 0.013) * 43758.5453;
  return h - Math.floor(h) > 0.38;
}

/** Axis-aligned footprint overlap (shared edges don't count). */
export function rectsOverlap(a: { x: number; z: number; w: number; d: number }, b: { x: number; z: number; w: number; d: number }, eps = 1e-6): boolean {
  return Math.abs(a.x - b.x) < (a.w + b.w) / 2 - eps && Math.abs(a.z - b.z) < (a.d + b.d) / 2 - eps;
}

/** smallest gap between two non-overlapping rectangles that face each other (Infinity if they don't) */
export function facingGap(a: Lot | { x: number; z: number; w: number; d: number }, b: { x: number; z: number; w: number; d: number }): number {
  const ox = Math.min(a.x + a.w / 2, b.x + b.w / 2) - Math.max(a.x - a.w / 2, b.x - b.w / 2);
  const oz = Math.min(a.z + a.d / 2, b.z + b.d / 2) - Math.max(a.z - a.d / 2, b.z - b.d / 2);
  if (ox > 0.5 && oz <= 0) return -oz;
  if (oz > 0.5 && ox <= 0) return -ox;
  return Infinity;
}
