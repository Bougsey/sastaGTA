/**
 * Pure crowd placement for the Indian cities (unit tested). Besides the full AI pedestrians,
 * busy places get an "ambient crowd" of cheap instanced people standing, chatting, browsing
 * and milling about: markets, food stalls, bus stops, temple and mosque fronts, roadside
 * shrines, the spawn point. A traffic cop stands on a podium at the cop-controlled junctions.
 */
import { insideBuilding, type CityLayout } from '../world/CityGen';
import type { CityTheme, DistrictStyle } from '../world/theme';
import { mulberry } from '../world/india/buildingGen';
import type { StreetSpot } from '../world/india/streetLife';

export type HotspotKind = 'market' | 'stall' | 'busStop' | 'worship' | 'shrine' | 'spawn' | 'cop';

export interface Hotspot {
  kind: HotspotKind;
  x: number; z: number;
  /** radius people spread over (m) */
  r: number;
  /** people at a normal hour (scaled by peakFactor at run time) */
  n: number;
  seed: number;
}

export interface CrowdSlot {
  x: number; z: number;
  /** facing */
  yaw: number;
  /** what they're doing: 0 stand/chat, 1 browse (lean in), 2 mill (slow drift back and forth) */
  act: 0 | 1 | 2;
}

const MARKET_STYLES: readonly DistrictStyle[] = ['in-market', 'in-oldcity'];

export function crowdHotspots(
  L: CityLayout,
  theme: CityTheme,
  spots: readonly StreetSpot[],
  worship: readonly { x: number; z: number }[],
  busStops: readonly { x: number; z: number; yaw: number }[],
  cops: readonly { x: number; z: number }[],
): Hotspot[] {
  const out: Hotspot[] = [];
  if (theme.country !== 'india') return out;
  let seed = 1;
  const add = (kind: HotspotKind, x: number, z: number, r: number, n: number) => out.push({ kind, x, z, r, n, seed: seed++ });
  // markets: every block edge of the bazaar districts is a busy strip
  for (const b of L.blocks) {
    const style = theme.districts[b.district]?.style;
    if (!style || !MARKET_STYLES.includes(style)) continue;
    const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2, inset = L.sidewalk / 2;
    add('market', cx, b.minZ + inset, (b.maxX - b.minX) * 0.4, 12);
    add('market', cx, b.maxZ - inset, (b.maxX - b.minX) * 0.4, 12);
    add('market', b.minX + inset, cz, (b.maxZ - b.minZ) * 0.4, 10);
    add('market', b.maxX - inset, cz, (b.maxZ - b.minZ) * 0.4, 10);
  }
  for (const s of spots) {
    if (s.kind === 'stall') add('stall', s.x, s.z, 2.4, 4);
    else if (s.kind === 'shrine') add('shrine', s.x, s.z, 1.8, 2);
  }
  for (const w of worship) add('worship', w.x, w.z, 9, 16);
  for (const b of busStops) add('busStop', b.x, b.z, 2.6, 8);
  for (const c of cops) add('cop', c.x, c.z, 0, 1);
  add('spawn', L.spawn.x, L.spawn.z, 10, 14);
  return out;
}

/**
 * The people of one hotspot: spread over its radius, kept out of buildings and off the middle
 * of the road (`roadOk(x, z)` says whether a spot on the road edge is fine), in little groups
 * facing each other or facing the stall / shrine / temple.
 */
export function crowdSlots(h: Hotspot, L: CityLayout, n: number, roadOk: (x: number, z: number) => boolean): CrowdSlot[] {
  const r = mulberry((h.seed * 0.6180339 + h.x * 0.0013 + h.z * 0.0007) % 1);
  const out: CrowdSlot[] = [];
  let tries = 0;
  while (out.length < n && tries++ < n * 12) {
    // groups of 1-3 around a group centre
    const a = r() * Math.PI * 2, d = Math.sqrt(r()) * h.r;
    const gx = h.x + Math.cos(a) * d, gz = h.z + Math.sin(a) * d;
    const size = 1 + Math.floor(r() * 3);
    for (let k = 0; k < size && out.length < n; k++) {
      const ang = (k / size) * Math.PI * 2 + r();
      const rad = size > 1 ? 0.45 + r() * 0.2 : 0;
      const x = gx + Math.cos(ang) * rad, z = gz + Math.sin(ang) * rad;
      if (insideBuilding(L, x, z, 0.35)) continue;
      if (!roadOk(x, z)) continue;
      if (out.some((o) => (o.x - x) ** 2 + (o.z - z) ** 2 < 0.36)) continue;
      // in a group: face its centre; alone: face the hotspot (the stall, the shrine)
      const yaw = size > 1 ? Math.atan2(gx - x, gz - z) : Math.atan2(h.x - x, h.z - z) + (r() - 0.5) * 0.8;
      const act: CrowdSlot['act'] = h.kind === 'stall' || h.kind === 'market' ? (r() < 0.45 ? 1 : r() < 0.5 ? 2 : 0) : h.kind === 'busStop' ? 0 : r() < 0.25 ? 2 : 0;
      out.push({ x, z, yaw, act });
    }
  }
  return out;
}

/** Is (x, z) fine for someone standing: a footpath, or the road within `edge` m of the kerb. */
export function standable(L: CityLayout, x: number, z: number, edge = 1.2): boolean {
  for (const b of L.blocks) {
    if (x >= b.minX - edge && x <= b.maxX + edge && z >= b.minZ - edge && z <= b.maxZ + edge) return true;
  }
  return false;
}

/**
 * Where people already are when the game opens: metres ahead of the player and to the side
 * (- left, + right), both pavements, never on top of each other and mostly within 30 m.
 */
export function openingSpots(n: number, r: () => number): { ahead: number; side: number }[] {
  const out: { ahead: number; side: number }[] = [];
  for (let i = 0; i < n; i++) out.push({ ahead: 6 + (i * 30) / Math.max(1, n - 1) + r() * 2, side: (i % 2 ? 1 : -1) * 14 });
  return out;
}

/**
 * Walking along the side of a block that (x, z) is nearest to: the corner to head for and which
 * way round the block that is. Corners: 0 = min x, min z; 1 = max x, min z; 2 = max, max; 3 = min x, max z.
 */
export function walkAlong(b: { minX: number; maxX: number; minZ: number; maxZ: number }, x: number, z: number, forward: boolean): { side: 'minX' | 'maxX' | 'minZ' | 'maxZ'; corner: number; dir: 1 | -1 } {
  const d = { minZ: z - b.minZ, maxX: b.maxX - x, maxZ: b.maxZ - z, minX: x - b.minX };
  const sides = ['minZ', 'maxX', 'maxZ', 'minX'] as const; // side k runs from corner k to k + 1
  let k = 0;
  for (let i = 1; i < 4; i++) if (d[sides[i]] < d[sides[k]]) k = i;
  return { side: sides[k], corner: forward ? (k + 1) % 4 : k, dir: forward ? 1 : -1 };
}
