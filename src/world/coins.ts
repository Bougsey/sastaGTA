/**
 * Pure placement of the secret coin stashes (unit tested). Coins are no longer
 * everywhere. There are only STASH_COUNT stashes, tucked into odd corners and mid-air
 * over the big jumps. They never respawn, and finding them is tracked in the save.
 */
import type { RampDef } from './Ramps';
import { STASH_COUNT } from '../progress/progressLogic';
import { tallestTower } from './helipadLogic';
import { harborLayout } from './harborLogic';

export interface CoinSpot {
  x: number;
  y: number;
  z: number;
  /** coins awarded */
  value: number;
  /** stash index (save/progress id) */
  index: number;
  /** a short hint shown in the pause menu once found */
  where: string;
}

interface LayoutLike {
  half: number;
  lots: { kind: string; x: number; z: number; w: number; d: number; h: number }[];
  /** when present, the last stash sits out on the lighthouse island */
  roadCenters?: number[];
}

/** Assumed take-off speed when placing airborne stashes over ramps (m/s). */
export const RAMP_SPEED = 26;
export const STASH_VALUE = 25;

/** Points along a ramp's jump arc (ramp-top launch at RAMP_SPEED, gravity 9.81). */
export function rampArc(r: RampDef, times: number[]): { x: number; y: number; z: number }[] {
  const a = Math.atan2(r.height, r.length);
  const vh = RAMP_SPEED * Math.cos(a), vy = RAMP_SPEED * Math.sin(a);
  const s = Math.sin(r.yaw), c = Math.cos(r.yaw);
  return times.map((t) => {
    const along = r.length + vh * t;
    return { x: r.x + s * along, y: r.height + vy * t - 4.905 * t * t + 0.6, z: r.z + c * along };
  });
}

export function stashSpots(L: LayoutLike, ramps: RampDef[]): CoinSpot[] {
  const h = L.half;
  // the first ten keep their old indices (saves); the island stash came later as #11
  const BASE = STASH_COUNT - 1;
  const out: Omit<CoinSpot, 'index' | 'value'>[] = [
    { x: -(h + 52), y: 0.15, z: -(h + 52), where: 'North-west corner, past the barriers' },
    { x: h + 52, y: 0.15, z: -(h + 52), where: 'North-east corner, past the barriers' },
    { x: -(h + 52), y: 0.15, z: h + 4, where: 'West grass strip, by the seawall' },
    { x: h + 52, y: 0.15, z: h + 4, where: 'East grass strip, by the seawall' },
    { x: -h * 0.6, y: 0.15, z: h + 8, where: 'On the seawall promenade' },
  ];
  // mid-air over the three biggest jumps: only reachable by actually sending it
  const big = [...ramps].sort((a, b) => b.height - a.height).slice(0, 3);
  for (const r of big) {
    const [p] = rampArc(r, [0.55]);
    out.push({ ...p, where: 'Mid-air over a big jump' });
  }
  // on the roof of the tallest tower: you need a helicopter
  const top = tallestTower(L);
  if (top) out.push({ x: top.x + Math.min(3, top.w * 0.3), y: 0.18 + top.h + 0.15, z: top.z + Math.min(3, top.d * 0.3), where: 'On top of the tallest tower' });
  // hidden in park corners
  for (const lot of L.lots.filter((l) => l.kind === 'park')) {
    if (out.length >= BASE) break;
    out.push({ x: lot.x + lot.w * 0.42, y: 0.15, z: lot.z - lot.d * 0.42, where: 'A quiet corner of a park' });
  }
  // fallback (cities without enough parks): far grass strip ends
  while (out.length < BASE) out.push({ x: 0, y: 0.15, z: -(h + 55) + out.length, where: 'North grass strip' });
  out.length = BASE;
  if (L.roadCenters) {
    const is = harborLayout({ half: L.half, roadCenters: L.roadCenters }).island;
    out.push({ x: is.x - 4, y: is.top + 0.15, z: is.z + 4.5, where: 'At the foot of the lighthouse (take a boat)' });
  } else out.push({ x: 0, y: 0.15, z: -(h + 56), where: 'North grass strip' });
  return out.map((p, index) => ({ ...p, index, value: STASH_VALUE }));
}
