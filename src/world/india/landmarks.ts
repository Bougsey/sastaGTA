/**
 * Pure city-wide layout for the India kit (unit tested): which lots become places of worship,
 * where the potholes are, where the hills sit on the margin, and the sea-face promenade
 * (tetrapods along the sea wall, palms along the front).
 */
import type { CityLayout, Lot } from '../CityGen';
import type { CityTheme } from '../theme';
import { mulberry, type WorshipKind } from './buildingGen';

export function isIndianStyle(style: string | undefined): boolean {
  return !!style && style.startsWith('in-');
}

/**
 * Picks lots for the theme's temples / mosques / churches / gurdwaras: spread over the
 * Indian-styled districts, roomy lots only, never an enterable door or the helipad tower.
 */
export function assignWorship(L: CityLayout, theme: CityTheme, exclude: (lot: Lot) => boolean = () => false): Map<number, WorshipKind> {
  const out = new Map<number, WorshipKind>();
  const lm = theme.landmarks;
  const want: WorshipKind[] = [];
  for (let i = 0; i < lm.temples; i++) want.push('temple');
  for (let i = 0; i < lm.mosques; i++) want.push('mosque');
  for (let i = 0; i < lm.churches; i++) want.push('church');
  for (let i = 0; i < lm.gurdwaras; i++) want.push('gurdwara');
  if (!want.length) return out;
  const r = mulberry((theme.seed % 9973) / 9973);
  const cands = L.lots.filter((l) => l.kind !== 'park' && isIndianStyle(theme.districts[l.district]?.style)
    && Math.min(l.w, l.d) >= 9 && !(l.door && l.door.enterable) && !exclude(l));
  // shuffle (seeded), then take lots at least ~60 m apart where possible
  for (let i = cands.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [cands[i], cands[j]] = [cands[j], cands[i]];
  }
  const taken: Lot[] = [];
  for (const minGap of [60, 25, 0]) {
    for (const l of cands) {
      if (taken.length >= want.length) break;
      if (taken.includes(l)) continue;
      if (taken.some((t) => Math.hypot(t.x - l.x, t.z - l.z) < minGap)) continue;
      taken.push(l);
    }
  }
  taken.forEach((l, i) => out.set(l.id, want[i]));
  return out;
}

export interface Pothole {
  x: number; z: number;
  /** radius (m) and rotation (rad) of the patch */
  r: number; rot: number;
  /** a dark hole, or a lighter broken / patched slab */
  kind: 'hole' | 'patch';
}

/**
 * Potholes on the road network: every road segment is cut into ~8 m tiles and each tile gets a
 * pothole with probability `density` (theme.potholes). Kept out of the intersections.
 */
export function potholeLayout(L: CityLayout, density: number, seed: number): Pothole[] {
  const out: Pothole[] = [];
  if (density <= 0) return out;
  const r = mulberry((seed % 7919) / 7919);
  const half = L.roadWidth / 2 - 0.9;
  for (let road = 0; road <= L.n; road++) {
    for (let seg = 0; seg < L.n; seg++) {
      const a = L.roadCenters[seg] + L.roadWidth / 2 + 1.5;
      const b = L.roadCenters[seg + 1] - L.roadWidth / 2 - 1.5;
      const tiles = Math.max(1, Math.floor((b - a) / 8));
      for (const alongX of [true, false]) {
        for (let t = 0; t < tiles; t++) {
          if (r() >= density) continue;
          const along = a + (t + r()) * ((b - a) / tiles);
          const across = L.roadCenters[road] + (r() * 2 - 1) * half;
          const rad = 0.35 + r() * 0.75;
          out.push({ x: alongX ? along : across, z: alongX ? across : along, r: rad, rot: r() * Math.PI, kind: r() < 0.6 ? 'hole' : 'patch' });
        }
      }
    }
  }
  return out;
}

export interface Hill {
  x: number; z: number;
  /** base radius and height (m) */
  r: number; h: number;
  /** boulders and trees on its slopes */
  rocks: { x: number; z: number; s: number; y: number }[];
  trees: { x: number; z: number; y: number }[];
}

/** Height of a cone-shaped hill at distance d from its centre. */
export function hillHeightAt(h: Hill, d: number): number {
  return d >= h.r ? 0 : h.h * (1 - d / h.r);
}

/**
 * Two or three rocky mounds on the north margin (between the ring-road tree line and the
 * boundary wall), avoiding anything placed there (`blocked(x, z, r)`).
 */
export function hillLayout(L: CityLayout, margin: number, seed: number, blocked: (x: number, z: number, r: number) => boolean): Hill[] {
  const r = mulberry((seed % 6151) / 6151);
  const out: Hill[] = [];
  const zc = -(L.half + margin * 0.55);
  const rad = Math.min(24, margin * 0.42);
  for (let tries = 0; tries < 40 && out.length < 3; tries++) {
    const x = (r() * 2 - 1) * (L.half - rad);
    if (blocked(x, zc, rad + 4)) continue;
    if (out.some((o) => Math.abs(o.x - x) < o.r + rad + 25)) continue;
    const h: Hill = { x, z: zc, r: rad * (0.8 + r() * 0.2), h: 9 + r() * 7, rocks: [], trees: [] };
    for (let k = 0; k < 9; k++) {
      const a = r() * Math.PI * 2, d = r() * h.r * 0.85;
      const s = 1 + r() * 2.2;
      const px = x + Math.cos(a) * d, pz = zc + Math.sin(a) * d;
      h.rocks.push({ x: px, z: pz, s, y: hillHeightAt(h, d) });
    }
    for (let k = 0; k < 7; k++) {
      const a = r() * Math.PI * 2, d = h.r * (0.25 + r() * 0.6);
      h.trees.push({ x: x + Math.cos(a) * d, z: zc + Math.sin(a) * d, y: hillHeightAt(h, d) });
    }
    out.push(h);
  }
  return out;
}

/** Tetrapods along the sea wall (skipping the pier gaps), palms along the sea front. */
export function seafrontLayout(L: CityLayout, southEdge: number, piers: { x: number; halfW: number }[], seed: number): { tetrapods: { x: number; z: number; yaw: number; s: number }[]; palms: { x: number; z: number }[] } {
  const r = mulberry((seed % 4099) / 4099);
  const tetrapods: { x: number; z: number; yaw: number; s: number }[] = [];
  const free = (x: number) => !piers.some((p) => Math.abs(x - p.x) < p.halfW + 4);
  for (let x = -L.half; x <= L.half; x += 2.2) {
    if (!free(x)) continue;
    for (let row = 0; row < 2; row++) {
      tetrapods.push({ x: x + (r() - 0.5) * 0.8 + row * 1.1, z: southEdge + 1.6 + row * 1.9 + r() * 0.4, yaw: r() * Math.PI * 2, s: 0.9 + r() * 0.3 });
    }
  }
  // palms on the southern sidewalk of the last block row, every ~14 m
  const palms: { x: number; z: number }[] = [];
  const rowZ = L.roadCenters[L.n] + L.roadWidth / 2 + 1.6;
  for (let x = -L.half + 8; x < L.half - 8; x += 14) palms.push({ x: x + (r() - 0.5) * 2, z: rowZ });
  return { tetrapods, palms };
}
