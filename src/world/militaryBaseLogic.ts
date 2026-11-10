/**
 * Pure military-base layout + restricted-zone rules (unit tested in tests/militaryBase.test.ts).
 *
 * Fort Redstone sits in the north end of the east grass strip (between the outer ring road
 * and the east boundary wall), north of the east gap-jump ramps, the helipad and the
 * Spray & Go. The north-east corner stash stays outside the fence.
 *
 * Walking, driving or flying low into the fenced compound is an instant 4-star wanted
 * level, and the soldiers posted inside open fire.
 */
import { STAR_THRESHOLDS, type WantedState } from '../ai/wanted';

export const BASE_NAME = 'Fort Redstone';
/** wanted level for trespassing */
export const RESTRICTED_STARS = 4;
/** flying higher than this over the base doesn't count as trespassing */
export const RESTRICTED_CEILING = 70;

export interface Box2 { x: number; z: number; w: number; d: number; h: number; yaw?: number }
export interface Post { x: number; z: number; yaw: number }

export interface MilitaryBase {
  minX: number; maxX: number; minZ: number; maxZ: number;
  /** gate opening on the west fence (faces the ring road) */
  gate: { x: number; z: number; halfW: number };
  towers: { x: number; z: number }[];
  hangars: Box2[];
  barracks: Box2[];
  /** static tanks + parked trucks (drivable, olive) */
  tanks: Post[];
  trucks: Post[];
  heliPad: { x: number; z: number; yaw: number };
  /** the secret: a weapon crate at the back of the north hangar */
  crate: { x: number; z: number };
  /** where soldiers stand guard */
  posts: Post[];
  blipX: number; blipZ: number;
}

interface LayoutLike { half: number }

export function militaryBaseLayout(L: LayoutLike): MilitaryBase {
  const h = L.half;
  const minX = h + 6, maxX = h + 56;
  const minZ = -(h + 44);
  // keep clear of the east gap-jump run-up (ramps at z = -90 / -20, see Ramps.rampLayout)
  const maxZ = Math.min(minZ + 200, -170);
  const len = maxZ - minZ;
  const cx = (minX + maxX) / 2;
  const gate = { x: minX, z: minZ + len * 0.62, halfW: 4.5 };
  const towers = [
    { x: minX + 3, z: minZ + 3 }, { x: maxX - 3, z: minZ + 3 },
    { x: minX + 3, z: maxZ - 3 }, { x: maxX - 3, z: maxZ - 3 },
  ];
  // two hangars along the east fence (doors face west), two barracks along the west side
  const hangars: Box2[] = [
    { x: maxX - 14, z: minZ + len * 0.2, w: 22, d: Math.min(18, len * 0.2), h: 9 },
    { x: maxX - 14, z: minZ + len * 0.42, w: 22, d: Math.min(18, len * 0.2), h: 9 },
  ];
  const barracks: Box2[] = [
    { x: minX + 9, z: minZ + len * 0.2, w: 9, d: Math.min(24, len * 0.22), h: 4.5 },
    { x: minX + 9, z: minZ + len * 0.4, w: 9, d: Math.min(24, len * 0.22), h: 4.5 },
  ];
  const tanks: Post[] = [
    { x: cx - 2, z: minZ + len * 0.72, yaw: -Math.PI / 2 },
    { x: cx + 8, z: minZ + len * 0.8, yaw: -Math.PI / 2 },
  ];
  const trucks: Post[] = [
    { x: cx - 6, z: minZ + len * 0.9, yaw: Math.PI },
    { x: cx + 2, z: minZ + len * 0.9, yaw: Math.PI },
  ];
  const heliPad = { x: cx - 2, z: minZ + len * 0.06 + 8, yaw: -Math.PI / 2 };
  const crate = { x: hangars[0].x + hangars[0].w / 2 - 2.2, z: hangars[0].z - hangars[0].d / 2 + 2.2 };
  const posts: Post[] = [
    { x: gate.x + 3, z: gate.z - gate.halfW - 2, yaw: -Math.PI / 2 },
    { x: gate.x + 3, z: gate.z + gate.halfW + 2, yaw: -Math.PI / 2 },
    ...towers.map((t) => ({ x: t.x + (t.x < cx ? 3 : -3), z: t.z + (t.z < (minZ + maxZ) / 2 ? 3 : -3), yaw: Math.atan2(cx - t.x, (minZ + maxZ) / 2 - t.z) })),
    { x: hangars[0].x - hangars[0].w / 2 - 3, z: hangars[0].z, yaw: -Math.PI / 2 },
    { x: cx, z: minZ + len * 0.6, yaw: -Math.PI / 2 },
  ];
  return { minX, maxX, minZ, maxZ, gate, towers, hangars, barracks, tanks, trucks, heliPad, crate, posts, blipX: cx, blipZ: (minZ + maxZ) / 2 };
}

/** Inside the fence (+ pad): keeps trees and props out. */
export function inBase(B: MilitaryBase, x: number, z: number, pad = 0): boolean {
  return x > B.minX - pad && x < B.maxX + pad && z > B.minZ - pad && z < B.maxZ + pad;
}

/** Trespassing: inside the fence and below the ceiling (y = feet / vehicle height). */
export function inRestrictedZone(B: MilitaryBase, x: number, y: number, z: number): boolean {
  return inBase(B, x, z, -0.5) && y < RESTRICTED_CEILING;
}

/** Raise the wanted level to at least `stars` (never lowers it). Returns true if it changed. */
export function forceWanted(w: WantedState, stars: number): boolean {
  if (w.stars >= stars) {
    w.unseenTime = 0;
    return false;
  }
  w.stars = stars;
  w.heat = Math.max(w.heat, STAR_THRESHOLDS[stars]);
  w.unseenTime = 0;
  return true;
}

/** How many soldiers the base keeps out: none when you're far, a guard detail nearby, more on alert. */
export function soldierTarget(distToBase: number, alert: boolean, posts: number): number {
  if (distToBase > 260) return 0;
  return alert ? posts + 4 : posts;
}

/** Distance from (x, z) to the base rectangle (0 inside). */
export function distToBase(B: MilitaryBase, x: number, z: number): number {
  const dx = Math.max(0, B.minX - x, x - B.maxX);
  const dz = Math.max(0, B.minZ - z, z - B.maxZ);
  return Math.hypot(dx, dz);
}
