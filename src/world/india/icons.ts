/**
 * One unmistakable landmark per Indian city (pure pieces, original designs, unit tested):
 * Mayanagri's sea-front arch on its own plaza plus the cable-stayed sea link across the bay, and
 * Udyana Nagara's domed granite assembly house in the downtown park.
 */
import type { CityLayout, Lot } from '../CityGen';
import type { Pier } from '../harborLogic';
import type { CityTheme } from '../theme';
import type { Piece } from './buildingGen';

type Opt = Partial<Piece>;
const P = (shape: Piece['shape'], mat: Piece['mat'], x: number, y: number, z: number, sx: number, sy: number, sz: number, color: number, o: Opt = {}): Piece =>
  ({ shape, mat, x, y, z, sx, sy, sz, yaw: 0, color, ...o }) as Piece;

/** Half width / length of the arch plaza that juts into the bay (it is laid like a pier). */
export const PLAZA = { halfW: 17, len: 30 };

/** The plaza deck, as one more "pier": level with the road, so you can walk or drive onto it. */
export function plazaPier(theme: Pick<CityTheme, 'id'>, wallZ: number): Pier | null {
  return theme.id === 'mumbai' ? { x: 0, z0: wallZ, z1: wallZ + PLAZA.len, halfW: PLAZA.halfW } : null;
}

export function seaArch(p: Pier): Piece[] {
  const out: Piece[] = [];
  const x = p.x, z = p.z0 + 17;
  const basalt = 0xcfa968, dark = 0xa9854c, trim = 0xe2c48b;
  const D = 9;
  // plinth, then four piers leaving a tall centre arch and two side arches
  out.push(P('box', 'stone', x, 0, z, 26, 0.12, D + 4, 0xb9a583));
  for (const s of [-1, 1]) {
    out.push(P('box', 'stone', x + s * 5.4, 0, z, 3.4, 13, D, basalt, { solid: true }));
    out.push(P('box', 'stone', x + s * 11.4, 0, z, 2.6, 13, D, basalt, { solid: true }));
    // stepped shoulders turn the square openings into pointed arches
    out.push(P('box', 'stone', x + s * 3.1, 8.6, z, 1.3, 4.4, D - 0.4, dark));
    out.push(P('box', 'stone', x + s * 2.0, 10.2, z, 1.3, 2.8, D - 0.5, dark));
    out.push(P('box', 'stone', x + s * 0.8, 11.5, z, 1.7, 1.5, D - 0.6, dark));
    for (const t of [-1, 1]) out.push(P('box', 'stone', x + s * 8.6 + t * 1.2, 6.4, z, 0.8, 2.4, D - 0.5, dark));
    out.push(P('box', 'stone', x + s * 8.6, 7.6, z, 3.2, 5.4, D - 0.3, basalt));
    // lattice screens above the side arches
    for (const f of [-1, 1]) for (let k = -1; k <= 1; k++) out.push(P('box', 'stone', x + s * 8.6 + k * 0.8, 8.3, z + f * (D / 2 - 0.05), 0.35, 1.6, 0.2, 0x5f4a2c));
    // four turrets with little domes
    for (const f of [-1, 1]) {
      const tx = x + s * 12.2, tz = z + f * (D / 2 - 0.6);
      out.push(P('cyl', 'stone', tx, 0, tz, 2.1, 17.4, 2.1, trim));
      out.push(P('cyl', 'stone', tx, 17.4, tz, 2.9, 0.4, 2.9, dark));
      for (let c = 0; c < 4; c++) out.push(P('cyl', 'stone', tx + Math.cos(c * Math.PI / 2 + 0.78) * 0.95, 17.8, tz + Math.sin(c * Math.PI / 2 + 0.78) * 0.95, 0.3, 1.7, 0.3, trim));
      out.push(P('dome', 'stone', tx, 19.5, tz, 2.6, 1.7, 2.6, trim));
      out.push(P('cyl', 'gold', tx, 21.1, tz, 0.16, 1, 0.16, 0xe0b34a));
    }
  }
  out.push(P('box', 'stone', x, 13, z, 25.4, 2.6, D, basalt, { solid: true }));
  out.push(P('box', 'stone', x, 15.6, z, 26.2, 0.5, D + 0.9, trim));
  out.push(P('box', 'stone', x, 16.1, z, 24, 1.1, D - 1, basalt));
  out.push(P('cyl', 'stone', x, 17.2, z, 7.4, 1.4, 7.4, trim));
  out.push(P('dome', 'stone', x, 18.6, z, 7.2, 3.6, 7.2, basalt));
  out.push(P('cyl', 'gold', x, 22, z, 0.22, 1.6, 0.22, 0xe0b34a));
  return out;
}

/** The sea link: a long deck on piers, two pylons and fans of cables, 200 m out in the bay. */
export function seaLink(L: CityLayout, wallZ: number): Piece[] {
  const out: Piece[] = [];
  const z = wallZ + 215, y = 13, W = 13;
  const len = L.half * 2 + 260;
  const grey = 0xc9cdd0;
  for (let k = 0; k < 6; k++) out.push(P('box', 'concrete', -len / 2 + (k + 0.5) * (len / 6), y, z, len / 6, 1.3, W, grey, { solid: true }));
  for (const s of [-1, 1]) out.push(P('box', 'concrete', 0, y + 1.3, z + s * (W / 2 - 0.2), len, 0.9, 0.3, 0xdde0e2));
  for (let x = -len / 2 + 25; x < len / 2; x += 50) {
    if (Math.abs(Math.abs(x + 90) - 45) < 24) continue; // clear water between the pylons
    out.push(P('box', 'concrete', x, -8, z, 3, y + 8, 7, 0xaeb2b4, { solid: true }));
  }
  for (const s of [-1, 1]) {
    const tx = -90 + s * 70, top = 74;
    for (const f of [-1, 1]) {
      out.push(P('box', 'concrete', tx, -8, z + f * 9, 3.4, 26, 3.4, 0xd7dadc, { solid: true }));
      // the two legs lean in to meet at the top
      const lean = Math.atan2(-f * 9, top - 18), h = Math.hypot(9, top - 18);
      out.push(P('box', 'concrete', tx, 18, z + f * 9, 3, h, 2.6, 0xe4e6e8, { pitch: lean }));
    }
    out.push(P('box', 'concrete', tx, y - 1.4, z, 3, 1.6, 20, 0xd7dadc));
    for (let k = 1; k <= 8; k++) for (const d of [-1, 1]) for (const f of [-1, 1]) {
      const bx = tx + d * k * 8, ty = top - 4 - k * 1.5;
      const dx = tx - bx, dy = ty - (y + 1.3);
      out.push(P('box', 'wire', bx, y + 1.3, z + f * (W / 2 - 0.4), 0.16, Math.hypot(dx, dy), 0.16, 0xf2f4f5, { yaw: Math.PI / 2, pitch: Math.atan2(dx, dy) }));
    }
  }
  return out;
}

/** The park that holds the assembly house (null = this city has none). */
export function assemblyLot(L: CityLayout, theme: Pick<CityTheme, 'id'>): Lot | null {
  if (theme.id !== 'bengaluru') return null;
  const mid = L.n / 2;
  let best: Lot | null = null, bd = Infinity;
  for (const b of L.blocks) for (const l of b.lots) {
    if (l.kind !== 'park' || b.district !== 'downtown') continue;
    const d = Math.hypot(b.ix + 0.5 - mid, b.iz + 0.5 - mid);
    if (d < bd) { bd = d; best = l; }
  }
  return best;
}

/** Granite, colonnades, a broad stair and a big central dome, set back behind lawns. */
export function assemblyHouse(lot: Pick<Lot, 'x' | 'z' | 'w' | 'd'>, baseY: number): Piece[] {
  const out: Piece[] = [];
  const granite = 0xdcd3c3, pale = 0xece5d8, shade = 0xb9ae9b;
  const x = lot.x, w = Math.min(36, lot.w - 12), d = 13;
  const z = lot.z - lot.d / 2 + d / 2 + 3; // at the back, facing the avenue (+z)
  const f = z + d / 2;
  const h = 12.5;
  out.push(P('box', 'stone', x, baseY, z, w + 2, 1.5, d + 2, shade, { solid: true }));
  out.push(P('box', 'office', x, baseY + 1.5, z, w, h - 1.5, d, granite, { solid: true }));
  for (const y of [5.2, 8.9, h]) out.push(P('box', 'stone', x, baseY + y, z, w + 1, 0.4, d + 1, pale));
  // the porch: steps, eight tall columns, a pediment slab
  for (let s = 0; s < 6; s++) out.push(P('box', 'stone', x, baseY, f + 1 + (5 - s) * 0.55 + 2, 17, 0.25 * (s + 1), 0.6 + 0.01 * s, pale));
  out.push(P('box', 'stone', x, baseY, f + 1.6, 17, 1.5, 3.2, pale, { solid: true }));
  for (let c = 0; c < 8; c++) {
    const cx = x - 7.4 + c * (14.8 / 7);
    out.push(P('cyl', 'stone', cx, baseY + 1.5, f + 2.5, 0.9, 9.4, 0.9, pale, { solid: true }));
  }
  out.push(P('box', 'stone', x, baseY + 10.9, f + 1.5, 17.4, 1.7, 3.8, granite));
  out.push(P('prism', 'stone', x, baseY + 12.6, f + 1.5, 17.4, 2.2, 3.8, pale));
  // side colonnades
  for (const s of [-1, 1]) for (let c = 0; c < 5; c++) out.push(P('cyl', 'stone', x + s * (10 + c * 2.1), baseY + 1.5, f + 0.45, 0.5, 7.2, 0.5, pale));
  // the big dome on its drum, gold finial with a capital on top, four corner domes
  out.push(P('box', 'stone', x, baseY + h, z, 13, 2.4, 11, granite));
  out.push(P('cyl', 'stone', x, baseY + h + 2.4, z, 10, 3, 10, pale));
  for (let c = 0; c < 12; c++) out.push(P('cyl', 'stone', x + Math.cos(c * Math.PI / 6) * 5, baseY + h + 2.4, z + Math.sin(c * Math.PI / 6) * 5, 0.45, 3, 0.45, granite));
  out.push(P('dome', 'stone', x, baseY + h + 5.4, z, 9.8, 5.4, 9.8, granite));
  out.push(P('cyl', 'gold', x, baseY + h + 10.6, z, 0.7, 1.4, 0.7, 0xe0b34a));
  out.push(P('dome', 'gold', x, baseY + h + 12, z, 1.1, 0.8, 1.1, 0xe0b34a));
  for (const s of [-1, 1]) for (const t of [-1, 1]) {
    const cx = x + s * (w / 2 - 2.4), cz = z + t * (d / 2 - 2.4);
    out.push(P('cyl', 'stone', cx, baseY + h + 0.4, cz, 3.8, 1.8, 3.8, pale));
    out.push(P('dome', 'stone', cx, baseY + h + 2.2, cz, 3.6, 2.2, 3.6, granite));
  }
  // flag, lawns' path and clipped hedges
  out.push(P('cyl', 'metal', x, baseY + h + 12.8, z, 0.14, 5, 0.14, 0xd8dcde));
  const front = lot.z + lot.d / 2;
  out.push(P('box', 'concrete', x, baseY + 0.02, (f + 6 + front) / 2, 6, 0.03, Math.max(2, front - f - 6), 0xb7ab98));
  for (const s of [-1, 1]) out.push(P('box', 'leaf', x + s * 3.7, baseY, (f + 7 + front) / 2, 0.7, 0.7, Math.max(2, front - f - 8), 0x4a7a35));
  return out;
}
