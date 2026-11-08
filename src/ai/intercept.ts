/**
 * Pure police intercept planning (unit tested). Instead of every cruiser tailing the player,
 * "interceptor" units look for an intersection ahead of a fast-moving player that they can
 * reach first, drive there by the cross streets, and stop across the road.
 */

export interface NodeLite {
  x: number;
  z: number;
}

/** Player must be at least this fast (m/s) before cops try to get ahead of them. */
export const INTERCEPT_MIN_SPEED = 8;
/** Road-grid detour factor: driving distance ≈ straight line × this. */
const GRID_FACTOR = 1.3;
/** Seconds the cop must arrive ahead of the player to have time to stop. */
const LEAD_TIME = 1.2;

/**
 * Best intersection to cut the player off at, or -1. Only nodes on the player's current line
 * of travel (within `laneTol` m of it), 30–200 m ahead, that the cop reaches with time to
 * spare. Prefers the earliest such node. `taken` = nodes other units are already blocking.
 */
export function interceptNode(
  nodes: readonly NodeLite[],
  px: number, pz: number, vx: number, vz: number,
  cx: number, cz: number, copSpeed: number,
  taken: readonly number[] = [], laneTol = 14,
): number {
  const ps = Math.hypot(vx, vz);
  if (ps < INTERCEPT_MIN_SPEED || copSpeed <= 0) return -1;
  const dx = vx / ps, dz = vz / ps;
  let best = -1;
  let bestT = Infinity;
  for (let i = 0; i < nodes.length; i++) {
    if (taken.includes(i)) continue;
    const n = nodes[i];
    const rx = n.x - px, rz = n.z - pz;
    const along = rx * dx + rz * dz;
    if (along < 30 || along > 200) continue;
    const lateral = Math.abs(rx * dz - rz * dx);
    if (lateral > laneTol) continue;
    const tPlayer = along / ps;
    const tCop = (Math.hypot(n.x - cx, n.z - cz) * GRID_FACTOR) / copSpeed;
    if (tCop + LEAD_TIME > tPlayer) continue;
    // the cop shouldn't have to drive along the player's own road to get there (that's just
    // a head-on chase): it must come in from the side or from far ahead
    if (tPlayer < bestT) {
      bestT = tPlayer;
      best = i;
    }
  }
  return best;
}

/** Is the block still worth holding? False once the player has gone past or turned off. */
export function blockStillUseful(node: NodeLite, px: number, pz: number, vx: number, vz: number): boolean {
  const ps = Math.hypot(vx, vz);
  const rx = node.x - px, rz = node.z - pz;
  const d = Math.hypot(rx, rz);
  if (d < 6) return true; // right there
  if (ps < 2) return d < 60; // stopped nearby: keep the road shut
  const along = (rx * vx + rz * vz) / ps;
  const lateral = Math.abs(rx * vz - rz * vx) / ps;
  return along > -8 && lateral < 18 && d < 220;
}

/** Yaw that puts a car broadside across the player's line of travel. */
export function blockYaw(vx: number, vz: number): number {
  // forward = (sin yaw, cos yaw); perpendicular to (vx, vz) is (vz, -vx)
  return Math.atan2(vz, -vx);
}
