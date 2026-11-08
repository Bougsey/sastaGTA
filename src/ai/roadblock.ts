/** Pure roadblock placement (unit tested). */

interface NodeLike {
  x: number;
  z: number;
  neighbors: number[];
}

export interface RoadblockSpot {
  node: number;
  /** the neighbouring node the player will come from */
  from: number;
  /** centre of the block, on the approach road */
  x: number;
  z: number;
  /** direction along the road, toward the intersection (radians, 0 = +Z) */
  roadYaw: number;
}

/**
 * Picks an intersection ahead of a moving player (within ±maxAngle of their travel direction,
 * minD..maxD away) and places the block `setback` metres before it on the road the player
 * is most likely to arrive on. Returns null when nothing suitable is ahead.
 */
export function pickRoadblock(
  nodes: NodeLike[], px: number, pz: number, vx: number, vz: number,
  minD = 60, maxD = 120, maxAngle = 0.6, setback = 14,
): RoadblockSpot | null {
  const sp = Math.hypot(vx, vz);
  if (sp < 3) return null;
  const hx = vx / sp, hz = vz / sp;
  const ideal = (minD + maxD) / 2;
  let best = -1, bestScore = Infinity;
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    const dx = n.x - px, dz = n.z - pz;
    const d = Math.hypot(dx, dz);
    if (d < minD || d > maxD) continue;
    const cos = (dx * hx + dz * hz) / d;
    if (cos < Math.cos(maxAngle)) continue;
    const score = Math.abs(d - ideal) + (1 - cos) * 120;
    if (score < bestScore) { bestScore = score; best = i; }
  }
  if (best < 0) return null;
  const n = nodes[best];
  // approach road: the neighbour closest to the player
  let from = n.neighbors[0], fd = Infinity;
  for (const k of n.neighbors) {
    const m = nodes[k];
    const d = Math.hypot(m.x - px, m.z - pz);
    if (d < fd) { fd = d; from = k; }
  }
  const f = nodes[from];
  const ex = f.x - n.x, ez = f.z - n.z;
  const el = Math.hypot(ex, ez) || 1;
  return {
    node: best, from,
    x: n.x + (ex / el) * setback,
    z: n.z + (ez / el) * setback,
    roadYaw: Math.atan2(-ex, -ez),
  };
}

/** Spike strip laid `ahead` metres in front of a roadblock, across the approach road. */
export function spikeStripFor(spot: RoadblockSpot, ahead = 8): { x: number; z: number; yaw: number } {
  return { x: spot.x - Math.sin(spot.roadYaw) * ahead, z: spot.z - Math.cos(spot.roadYaw) * ahead, yaw: spot.roadYaw };
}

/** Is a car centred at (px, pz) on the strip? (`halfWidth` = half the strip's length across the road) */
export function onSpikeStrip(px: number, pz: number, strip: { x: number; z: number; yaw: number }, halfWidth: number): boolean {
  const dx = px - strip.x, dz = pz - strip.z;
  const s = Math.sin(strip.yaw), c = Math.cos(strip.yaw);
  const along = dx * s + dz * c;
  const across = dx * c - dz * s;
  return Math.abs(along) < 1.4 && Math.abs(across) < halfWidth;
}
