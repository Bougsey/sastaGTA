/**
 * Daravi Street (Mayanagri only; pure, unit tested): the dense informal settlement on the land
 * just north of the airport fence and the slum blocks across the ring road from it. Shown as a
 * working neighbourhood: tightly packed 1-3 storey homes with tin and blue-tarp roofs and narrow
 * lanes, plus small workshops, recycling and sorting yards, potters' rows, a tailor's, tiny
 * shops, laundry lines, a cricket patch where kids play.
 *
 * Built around the airport (airportLayout boxes untouched, kept clear with `nearAirport` + a
 * pad), the east helipad and the city boundary.
 */
import type { CityLayout } from '../CityGen';
import type { CityTheme } from '../theme';
import { CITY_MARGIN } from '../harborLogic';
import { airportLayout, inBox, nearAirport, type Box2 } from '../airportLogic';
import { helipadLayout, nearHelipad } from '../helipadLogic';
import { mulberry, type Piece } from './buildingGen';

export const DARAVI_NAME = 'Daravi Street';

const WALLS = [0x9c5a3c, 0xa9a49a, 0x8f8a80, 0xb26b4a, 0x6f8fa8, 0xc9a56a, 0x7aa38a, 0xd0c4b0, 0xe0d0b0, 0x8fb0c8];
const TARP = [0x2f6db5, 0x2a62a8, 0x3a7cc4, 0x2f6db5, 0x1f5aa0];
const SHEET = [0x9ea3a6, 0x8a4b2a, 0x7d8286, 0xa45a30, 0x6a6e70];
const CLOTHES = [0xd2232a, 0xffffff, 0x2a6fb0, 0xf59e0b, 0x1e7b3a, 0xe91e63, 0x6a1b9a, 0xffeb3b];
const POTS = [0xa0522d, 0xb5653a, 0x8b4513, 0xc0703a];
const SACKS = [0xd8c8a0, 0xe8e0d0, 0xc0b090, 0x2a62a8, 0xf2f2ee];

export interface DaraviSite {
  /** areas that carry the name (HUD label, map) */
  named: Box2[];
  /** the land north of the airport the settlement is built on */
  land: Box2;
}

/** Where Daravi Street is in this city (null outside Mayanagri). */
export function daraviSite(L: CityLayout, theme: CityTheme): DaraviSite | null {
  if (theme.id !== 'mumbai') return null;
  const h = L.half;
  const A = airportLayout(L);
  const land: Box2 = { minX: h + 1.5, maxX: h + CITY_MARGIN - 2.5, minZ: Math.max(0, A.area.minZ - 55), maxZ: A.area.minZ - 2.5 };
  // the slum blocks across the ring road from the airport (east column, south half)
  const step = L.blockSize + L.roadWidth;
  const blocks: Box2 = { minX: h - step, maxX: h, minZ: A.area.minZ - 30, maxZ: h - step * 2 };
  return { named: [land, blocks], land };
}

export function inDaravi(site: DaraviSite | null, x: number, z: number): boolean {
  return !!site && site.named.some((b) => inBox(b, x, z));
}

export interface DaraviBuild {
  pieces: Piece[];
  /** workshops / yards / shops / play area (crowds gather, kids play) */
  spots: { kind: 'workshop' | 'yard' | 'shop' | 'play'; x: number; z: number }[];
}

/**
 * The settlement: rows of homes separated by 0.9-1.4 m lanes, with a main lane every few rows
 * where the workshops, yards and shops face. Nothing on the airfield (pad 2 m), the helipad
 * (pad 10 m) or past the land box.
 */
export function daraviBuild(L: CityLayout, site: DaraviSite, seed = 0.4711, keepClear: (x: number, z: number) => boolean = () => false): DaraviBuild {
  const r = mulberry(seed);
  const A = airportLayout(L);
  const pads = helipadLayout(L).filter((p) => !p.roof);
  const pick = <T,>(a: readonly T[]) => a[Math.min(a.length - 1, Math.floor(r() * a.length))];
  const out: Piece[] = [];
  const spots: DaraviBuild['spots'] = [];
  const { land } = site;
  const blocked = (x0: number, z0: number, x1: number, z1: number) => {
    for (const [x, z] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1], [(x0 + x1) / 2, (z0 + z1) / 2]]) {
      if (nearAirport(A, x, z, 2) || nearHelipad(pads, x, z, 10) || keepClear(x, z)) return true;
    }
    return x0 < land.minX || x1 > land.maxX || z0 < land.minZ || z1 > land.maxZ;
  };
  // packed earth under it all
  out.push({ shape: 'box', mat: 'lawn', x: (land.minX + land.maxX) / 2, y: -0.01, z: (land.minZ + land.maxZ) / 2, sx: land.maxX - land.minX, sy: 0.04, sz: land.maxZ - land.minZ, yaw: 0, color: 0x7a6650 });
  let x0 = land.minX, col = 0;
  while (land.maxX - x0 > 2.4) {
    const mainLane = col % 4 === 3;
    if (mainLane) {
      // a wider lane (2.5 m) with work going on along it
      const lx = x0 + 1.25;
      for (let z = land.minZ + 2; z < land.maxZ - 2; z += 4 + r() * 4) {
        if (blocked(lx - 1, z - 1, lx + 1, z + 1)) continue;
        workSpot(out, spots, lx, z, r, pick);
      }
      x0 += 2.5;
      col++;
      continue;
    }
    const cw = Math.min(land.maxX - x0, 2.4 + r() * 1.8);
    let z0 = land.minZ;
    while (land.maxZ - z0 > 2.2) {
      const cd = Math.min(land.maxZ - z0, 2.4 + r() * 1.8);
      const x = x0 + cw / 2, z = z0 + cd / 2;
      if (!blocked(x0, z0, x0 + cw, z0 + cd)) {
        const floors = r() < 0.45 ? 1 : r() < 0.75 ? 2 : 3;
        const h = floors * (2.4 + r() * 0.35);
        out.push({ shape: 'box', mat: 'plaster', x, y: 0, z, sx: cw, sy: h, sz: cd, yaw: 0, color: pick(WALLS), solid: true, foot: true });
        const tarp = r() < 0.5;
        out.push({ shape: 'box', mat: tarp ? 'tarp' : 'metal', x, y: h, z, sx: cw + 0.25, sy: 0.07, sz: cd + 0.25, yaw: 0, color: tarp ? pick(TARP) : pick(SHEET), perch: true, lod: 'mid' });
        // tyres / bricks holding the roof down, a tank, a dish now and then
        if (r() < 0.5) out.push({ shape: 'cyl', mat: 'trim', x: x + (r() - 0.5) * cw * 0.6, y: h + 0.07, z: z + (r() - 0.5) * cd * 0.6, sx: 0.55, sy: 0.18, sz: 0.55, yaw: 0, color: 0x1a1a1a, lod: 'near', layer: 'clutter' });
        if (r() < 0.12) out.push({ shape: 'cyl', mat: 'trim', x, y: h + 0.07, z, sx: 1.1, sy: 1.0, sz: 1.1, yaw: 0, color: 0x1b1b1b, lod: 'mid' });
        // a doorway with a curtain, laundry on a line across the lane
        out.push({ shape: 'box', mat: 'cloth', x: x0 + cw + 0.01, y: 0, z, sx: 0.04, sy: 1.9, sz: 0.8, yaw: 0, color: pick(CLOTHES), lod: 'near' });
        if (r() < 0.35) {
          const ly = Math.min(h, 2.2) - 0.1;
          for (let k = 0; k < 3; k++) out.push({ shape: 'box', mat: 'cloth', x: x0 + cw + 0.55, y: ly - 0.7, z: z - cd / 3 + k * (cd / 3), sx: 0.02, sy: 0.65, sz: 0.4, yaw: 0, color: pick(CLOTHES), lod: 'near', layer: 'clutter' });
        }
      }
      z0 += cd + (r() < 0.25 ? 0 : 0.9 + r() * 0.5); // some share a wall
    }
    x0 += cw + 0.9 + r() * 0.5;
    col++;
  }
  // a patch of open ground where kids play cricket, near the middle
  const px = (land.minX + land.maxX) / 2, pz = (land.minZ + land.maxZ) / 2;
  spots.push({ kind: 'play', x: px, z: pz });
  return { pieces: out, spots };
}

/** one work spot on a main lane: a workshop, a recycling / sorting yard, a potter, a tailor, a shop */
function workSpot(out: Piece[], spots: DaraviBuild['spots'], x: number, z: number, r: () => number, pick: <T>(a: readonly T[]) => T): void {
  const k = r();
  const P = (shape: Piece['shape'], mat: Piece['mat'], px: number, py: number, pz: number, sx: number, sy: number, sz: number, color: number, extra: Partial<Piece> = {}): Piece =>
    ({ shape, mat, x: px, y: py, z: pz, sx, sy, sz, yaw: 0, color, lod: 'near', layer: 'clutter', ...extra });
  if (k < 0.3) {
    // recycling yard: heaps of sacks, bottles and scrap, sorted by colour
    for (let i = 0; i < 6; i++) out.push(P('rock', 'cloth', x + (r() - 0.5) * 1.6, 0, z + (r() - 0.5) * 2.4, 0.7, 0.55, 0.7, pick(SACKS)));
    out.push(P('box', 'metal', x, 0, z + 1.4, 1.2, 0.6, 0.8, 0x7d8286));
    spots.push({ kind: 'yard', x, z });
  } else if (k < 0.5) {
    // potters: rows of terracotta pots drying, a wheel
    for (let i = 0; i < 8; i++) out.push(P('cyl', 'plaster', x + ((i % 4) - 1.5) * 0.45, 0, z + (Math.floor(i / 4) - 0.5) * 0.5, 0.36, 0.42, 0.36, pick(POTS)));
    out.push(P('cyl', 'trunk', x, 0, z + 1.3, 0.6, 0.35, 0.6, 0x5a4030));
    spots.push({ kind: 'workshop', x, z });
  } else if (k < 0.7) {
    // tailor / garment work: a table under a tarp, bolts of cloth on a rack
    out.push(P('box', 'trunk', x, 0, z, 1.4, 0.75, 0.7, 0x7a5638));
    out.push(P('box', 'tarp', x, 2.1, z, 2.2, 0.05, 2.0, pick(TARP), { pitch: 0.15, perch: true }));
    for (let i = 0; i < 4; i++) out.push(P('cyl', 'cloth', x - 0.5 + i * 0.32, 0.78, z, 0.22, 0.22, 0.22, pick(CLOTHES), { pitch: Math.PI / 2 }));
    spots.push({ kind: 'workshop', x, z });
  } else if (k < 0.85) {
    // a tiny shop: a counter, sweets jars, a board
    out.push(P('box', 'plaster', x, 0, z, 1.3, 1.0, 0.6, 0xe0d0b0));
    for (let i = 0; i < 3; i++) out.push(P('cyl', 'trim', x - 0.4 + i * 0.4, 1.0, z, 0.22, 0.3, 0.22, 0xd8e8e8));
    out.push(P('box', 'tarp', x, 2.0, z, 1.8, 0.05, 1.6, pick(TARP), { pitch: 0.2, perch: true }));
    spots.push({ kind: 'shop', x, z });
  } else {
    // a metal workshop: a workbench, sheets stacked against the wall
    out.push(P('box', 'metal', x, 0, z, 1.6, 0.85, 0.7, 0x5a5e62));
    for (let i = 0; i < 3; i++) out.push(P('box', 'metal', x + 0.9, 0, z - 0.6 + i * 0.6, 0.06, 1.6, 0.5, pick(SHEET)));
    spots.push({ kind: 'workshop', x, z });
  }
}
