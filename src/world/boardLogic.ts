/** Where the big roadside billboards stand (pure, unit tested; drawn by Billboards.ts). */
import { insideBuilding, mulberry32, type CityLayout } from './CityGen';

/** panel size and the height of its lower edge: clear of buses and trucks */
export const BOARD_W = 6.4;
export const BOARD_H = 3.2;
export const BOARD_Y = 6.4;
/** pole: distance in from the kerb, and from the block's corner */
const POLE_IN = 0.7;
const FROM_CORNER = 5.2;
/** at least this far apart */
const SPACING = 52;

export interface BoardSpot {
  /** pole */
  x: number;
  z: number;
  /** unit vector from the pole out over the road (the panel hangs this way) */
  ox: number;
  oz: number;
}

/**
 * One board per few blocks, on a pole at the kerb with the panel out over the near lane, square to
 * the traffic so both directions read it. `keepClear`: other tall things (street lights, props,
 * metro piers). `railZ`: the metro avenue stays free.
 */
export function boardSpots(L: CityLayout, seed: number, keepClear: readonly { x: number; z: number; r: number }[], railZ: number | null, max = 26): BoardSpot[] {
  const r = mulberry32(seed + 991);
  const all: BoardSpot[] = [];
  for (const b of L.blocks) {
    for (const [ox, oz] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
      for (const end of [-1, 1]) {
        const x = ox ? (ox > 0 ? b.maxX : b.minX) - ox * POLE_IN : (end > 0 ? b.maxX : b.minX) - end * FROM_CORNER;
        const z = oz ? (oz > 0 ? b.maxZ : b.minZ) - oz * POLE_IN : (end > 0 ? b.maxZ : b.minZ) - end * FROM_CORNER;
        // only where a road runs past (not the city's outer edge or the shore)
        const rx = x + ox * (POLE_IN + L.roadWidth / 2), rz = z + oz * (POLE_IN + L.roadWidth / 2);
        const road = ox ? L.roadCenters.some((c) => Math.abs(c - rx) < 0.6) : L.roadCenters.some((c) => Math.abs(c - rz) < 0.6);
        if (!road || z > L.waterZ - 8 || (railZ !== null && Math.abs(z - railZ) < L.roadWidth + 4)) continue;
        if (insideBuilding(L, x, z, 0.6) || keepClear.some((k) => Math.hypot(k.x - x, k.z - z) < k.r + 0.6)) continue;
        all.push({ x, z, ox, oz });
      }
    }
  }
  // shuffle, then keep the ones that aren't crowding each other
  for (let i = all.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [all[i], all[j]] = [all[j], all[i]];
  }
  const out: BoardSpot[] = [];
  for (const s of all) {
    if (out.length >= max) break;
    if (out.every((o) => Math.hypot(o.x - s.x, o.z - s.z) > SPACING)) out.push(s);
  }
  return out;
}
