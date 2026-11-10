/**
 * Pure road-event rules for the Indian cities (unit tested): now and then something blocks a
 * street near the player and traffic has to deal with it (honking, bikes squeezing past):
 *  - a wedding procession (baraat) with a band, dancing slowly down the road,
 *  - a bus broken down in its lane, passengers standing around,
 *  - a street cricket match on a quiet side street,
 *  - two drivers arguing after a fender-bender, onlookers gathering,
 *  - a cow lying in the middle of the road.
 */
import type { CityLayout } from '../world/CityGen';

export type RoadEventKind = 'baraat' | 'breakdown' | 'cricket' | 'argument' | 'cow';
export const ROAD_EVENTS: RoadEventKind[] = ['baraat', 'breakdown', 'cricket', 'argument', 'cow'];

/** how long each lasts (s) and how much road it blocks (radius, m) */
export const EVENT_DEF: Record<RoadEventKind, { duration: number; block: number; people: number }> = {
  baraat: { duration: 90, block: 6, people: 18 },
  breakdown: { duration: 120, block: 4.5, people: 5 },
  cricket: { duration: 100, block: 7, people: 8 },
  argument: { duration: 60, block: 4, people: 7 },
  cow: { duration: 80, block: 2, people: 0 },
};

/**
 * Which event, for a roll r in [0,1) at an hour: processions in the evening, cricket in the
 * daytime (not at night), breakdowns and arguments any time (more in the rush).
 */
export function pickRoadEvent(r: number, hour: number): RoadEventKind {
  const evening = hour >= 17 && hour < 23;
  const day = hour >= 7 && hour < 18.5;
  const w: Record<RoadEventKind, number> = {
    baraat: evening ? 3 : 0.3,
    breakdown: 2,
    cricket: day ? 2.5 : 0,
    argument: 2,
    cow: 1.5,
  };
  const total = ROAD_EVENTS.reduce((a, k) => a + w[k], 0);
  let x = r * total;
  for (const k of ROAD_EVENTS) if ((x -= w[k]) < 0) return k;
  return 'cow';
}

export interface EventSite {
  x: number; z: number;
  /** heading along the road */
  yaw: number;
  /** unit vector along the road and the lane side (toward our kerb) */
  ax: number; az: number;
  /** lateral offset of the lane used (m from the centre line, + = kerb side of (ax, az)) */
  lane: number;
}

/**
 * A spot on a road segment 40-90 m from the player, mid-block (away from the junction boxes),
 * in a lane. Cricket wants a side street (not one of the main avenues). Null if none found.
 */
export function eventSite(L: CityLayout, kind: RoadEventKind, px: number, pz: number, r: () => number, mainRoads: number[] = []): EventSite | null {
  for (let tries = 0; tries < 40; tries++) {
    const road = Math.floor(r() * (L.n + 1));
    if (kind === 'cricket' && mainRoads.includes(road)) continue;
    if (road === 0 || road === L.n) continue; // the outer ring road is a fast road
    const seg = Math.floor(r() * L.n);
    const a = L.roadCenters[seg] + L.roadWidth / 2 + 10, b = L.roadCenters[seg + 1] - L.roadWidth / 2 - 10;
    if (b <= a) continue;
    const along = a + r() * (b - a);
    const alongX = r() < 0.5;
    const dir = r() < 0.5 ? 1 : -1;
    const lane = kind === 'cricket' || kind === 'cow' ? 0 : L.roadWidth / 4;
    const ax = alongX ? dir : 0, az = alongX ? 0 : dir;
    // the lane is at +lane along (-az, ax) (same convention as Traffic)
    const cx = alongX ? along : L.roadCenters[road], cz = alongX ? L.roadCenters[road] : along;
    const x = cx - az * lane, z = cz + ax * lane;
    const d = Math.hypot(x - px, z - pz);
    if (d < 40 || d > 90) continue;
    return { x, z, yaw: Math.atan2(ax, az), ax, az, lane };
  }
  return null;
}

/** seconds until the next event (shorter in the rush hours) */
export function nextEventDelay(r: number, peak: number): number {
  return (70 + r * 80) / Math.max(0.5, peak);
}
