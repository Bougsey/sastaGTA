/**
 * What makes a street read as Mumbai, Bengaluru or the US at a glance (pure data + layout,
 * unit tested in tests/streetLook.test.ts). The generic city builder used one road, kerb, pavement and
 * sky for every country, so India looked like the US with different buildings.
 */
import { mulberry32, type CityLayout } from '../CityGen';
import { edgeFootpath } from './density';
import type { CityId, CityTheme } from '../theme';

export interface StreetLook {
  /** tints over the shared asphalt / paving photo textures */
  road: number;
  sidewalk: number;
  /** interlocking paver colours (null = the photo paving) */
  pavers: [number, number, number] | null;
  /** painted kerb stones, alternating (null = bare concrete) */
  kerb: [number, number] | null;
  /** streetlight poles; banded signal poles */
  pole: number;
  signalPole: [number, number] | null;
  /** broken white centre line instead of the solid US yellow */
  whiteCentre: boolean;
  /** daytime air: the sky, horizon and fog lean this far toward these colours */
  haze: { amount: number; top: number; horizon: number; fog: number } | null;
  /** roadside trees: chance per ~11 m of kerb, and crown colours */
  trees: { chance: number; crowns: number[]; wide: number };
}

export const STREET_LOOKS: Record<CityId, StreetLook> = {
  sasta: {
    road: 0xffffff, sidewalk: 0xffffff, pavers: null, kerb: null, pole: 0x33383d, signalPole: null, whiteCentre: false, haze: null,
    trees: { chance: 0, crowns: [], wide: 0 },
  },
  mumbai: {
    // sea haze and dust: a pale, warm sky, brown-grey roads, black-and-yellow kerbs
    road: 0xd9c9b6, sidewalk: 0xe6dccf, pavers: [0xa4563f, 0xb9ab97, 0x8d8a84], kerb: [0x1c1c1c, 0xe8b90c], pole: 0x8f979b, signalPole: [0x1c1c1c, 0xe8b90c],
    whiteCentre: true, haze: { amount: 0.62, top: 0x86a9bf, horizon: 0xe6d8bd, fog: 0xd8cbb2 },
    trees: { chance: 0.2, crowns: [0x4a6b2f, 0x3f5f2b, 0x5d7434], wide: 5 },
  },
  bengaluru: {
    // clear highland light under rain trees, red earth at the edges, black-and-white kerbs
    road: 0xd6cdc6, sidewalk: 0xe2dcd4, pavers: [0x8f8b86, 0xa9a49c, 0xb0604a], kerb: [0x1c1c1c, 0xf0eee8], pole: 0x7f8a86, signalPole: [0x1c1c1c, 0xf0eee8],
    whiteCentre: true, haze: { amount: 0.3, top: 0x7fb2dc, horizon: 0xe4e6dc, fog: 0xcfd6d0 },
    // rain tree greens, gulmohar red, jacaranda / tabebuia
    trees: { chance: 0.62, crowns: [0x4f7a33, 0x45702e, 0x5c8a3a, 0x4f7a33, 0xd9482a, 0x9a78c8, 0xe58fb6], wide: 7.5 },
  },
};

export const lookOf = (theme: Pick<CityTheme, 'id'>): StreetLook => STREET_LOOKS[theme.id];

const hash = (a: number, b: number, c: number) => {
  const h = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453;
  return h - Math.floor(h);
};

export interface SpeedBreaker {
  x: number; z: number;
  /** the road runs along this axis (the hump lies across it) */
  axis: 'x' | 'z';
}

/** Speed breakers across side streets, a car length or two before a junction. */
export function speedBreakers(L: CityLayout, theme: CityTheme, chance = 0.2): SpeedBreaker[] {
  if (theme.country !== 'india') return [];
  const out: SpeedBreaker[] = [];
  const mid = Math.floor(L.n / 2);
  for (let road = 0; road <= L.n; road++) {
    if (road === mid || road === mid + 1) continue; // the main avenues stay fast
    for (let seg = 0; seg < L.n; seg++) {
      const a = L.roadCenters[seg] + L.roadWidth / 2 + 7, b = L.roadCenters[seg + 1] - L.roadWidth / 2 - 7;
      for (const axis of ['x', 'z'] as const) {
        const k = hash(road + 0.3, seg + 0.7, theme.seed + (axis === 'x' ? 1 : 2));
        if (k > chance) continue;
        const along = k < chance / 2 ? a : b;
        out.push(axis === 'x' ? { x: along, z: L.roadCenters[road], axis } : { x: L.roadCenters[road], z: along, axis });
      }
    }
  }
  return out;
}

/** Did a vehicle's centre cross a breaker between two positions? Pure. */
export function crossedBreaker(list: readonly SpeedBreaker[], px: number, pz: number, x: number, z: number, halfRoad: number): boolean {
  for (const b of list) {
    const p0 = b.axis === 'x' ? px - b.x : pz - b.z, p1 = b.axis === 'x' ? x - b.x : z - b.z;
    if (p0 * p1 > 0 || Math.abs(p1 - p0) > 6) continue; // same side, or a teleport
    if (p0 === 0 && p1 === 0) continue;
    if (Math.abs(b.axis === 'x' ? z - b.z : x - b.x) <= halfRoad) return true;
  }
  return false;
}

export interface RoadScar { x: number; z: number; w: number; d: number; shade: number }

/** Resurfaced rectangles and cable trenches: the patchwork every Indian road turns into. */
export function roadScars(L: CityLayout, theme: CityTheme, perSegment = 1.1): RoadScar[] {
  if (theme.country !== 'india') return [];
  const r = mulberry32(theme.seed * 3 + 11);
  const out: RoadScar[] = [];
  for (let road = 0; road <= L.n; road++) {
    for (let seg = 0; seg < L.n; seg++) {
      const a = L.roadCenters[seg] + L.roadWidth / 2 + 1, b = L.roadCenters[seg + 1] - L.roadWidth / 2 - 1;
      for (const alongX of [true, false]) {
        if (r() > perSegment / 2) continue;
        const trench = r() < 0.4;
        const len = trench ? 0.7 : 2.5 + r() * 7, wide = trench ? L.roadWidth * (0.5 + r() * 0.48) : 1.4 + r() * 2.4;
        const along = a + len / 2 + r() * Math.max(0, b - a - len);
        const lim = Math.max(0, (L.roadWidth - wide) / 2 - 0.1);
        const across = L.roadCenters[road] + (r() * 2 - 1) * lim;
        out.push({ x: alongX ? along : across, z: alongX ? across : along, w: alongX ? len : wide, d: alongX ? wide : len, shade: r() < 0.65 ? 0x4b4845 : 0x8b8378 });
      }
    }
  }
  return out;
}

export interface AvenueTree { x: number; z: number; yaw: number; s: number; r: number; color: number; painted: boolean }

/**
 * Kerbside trees whose crowns meet over the road. They keep off corners, doors and whatever already
 * stands on the footpath (`taken`), and off the avenue the railway runs over (`railZ`).
 */
export function avenueTrees(L: CityLayout, theme: CityTheme, look: StreetLook, taken: readonly { x: number; z: number; r: number }[], railZ: number | null): AvenueTree[] {
  if (look.trees.chance <= 0) return [];
  const r = mulberry32(theme.seed + 77);
  const out: AvenueTree[] = [];
  // spatial hash: thousands of obstacles, hundreds of trees
  const cell = new Map<string, { x: number; z: number; r: number }[]>();
  const key = (x: number, z: number) => `${Math.floor(x / 8)},${Math.floor(z / 8)}`;
  for (const t of taken) {
    const k = key(t.x, t.z);
    const c = cell.get(k);
    if (c) c.push(t); else cell.set(k, [t]);
  }
  const clear = (x: number, z: number) => {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const t of cell.get(key(x + i * 8, z + j * 8)) ?? []) if (Math.hypot(t.x - x, t.z - z) < t.r + 0.7) return false;
    return true;
  };
  for (const b of L.blocks) {
    const doors = b.lots.flatMap((l) => (l.door ? [l.door] : []));
    for (const [nx, nz] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
      if (!edgeFootpath(theme, b, nx, nz)) continue;
      const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
      const half = (nz ? b.maxX - b.minX : b.maxZ - b.minZ) / 2;
      const ex = nx ? (nx > 0 ? b.maxX : b.minX) - nx * 0.85 : 0, ez = nz ? (nz > 0 ? b.maxZ : b.minZ) - nz * 0.85 : 0;
      if (railZ !== null && nz && Math.abs(ez - railZ) < L.roadWidth) continue;
      for (let t = -half + 8; t <= half - 8; t += 11) {
        const roll = r(), a = t + (r() - 0.5) * 3, size = 0.9 + r() * 0.35, wide = look.trees.wide * (0.75 + r() * 0.4), tone = r(), spin = r() * 6.28, pt = r();
        if (roll > look.trees.chance) continue;
        const x = nz ? cx + a : ex, z = nz ? ez : cz + a;
        if (!clear(x, z) || doors.some((d) => Math.hypot(d.x - x, d.z - z) < 4.5)) continue;
        if (railZ !== null && Math.abs(z - railZ) < 5 + wide) continue;
        out.push({ x, z, yaw: spin, s: size, r: wide * 0.62, color: look.trees.crowns[Math.floor(tone * look.trees.crowns.length)], painted: pt < 0.55 });
      }
    }
  }
  return out;
}
