/**
 * Pure GPS guidance math (unit tested in tests/gps.test.ts): how far off the route you
 * are, when to drop a passed corner, the "turn left in N m" hint, and the vertices of the
 * glowing ribbon drawn on the road. Coordinates: x east, z south (so a positive cross
 * product of two headings is a right turn).
 */
export interface Pt { x: number; z: number }

/** recalculate when the player is further than this from the route (m) */
export const OFF_ROUTE = 26;
/** a corner counts as passed within this distance (m) */
export const CORNER_PASS = 9;

/** Distance from (px, pz) to the segment a→b. */
export function distToSegment(px: number, pz: number, a: Pt, b: Pt): number {
  const dx = b.x - a.x, dz = b.z - a.z;
  const l2 = dx * dx + dz * dz;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((px - a.x) * dx + (pz - a.z) * dz) / l2)) : 0;
  return Math.hypot(px - a.x - dx * t, pz - a.z - dz * t);
}

/**
 * How far the player has strayed: the distance to the nearest leg between corners
 * (points 1..n; point 0 is the player). Heading for the first corner from nearby is on-route.
 */
export function distToRoute(route: Pt[], px: number, pz: number): number {
  if (route.length < 3) return 0;
  let d = Math.hypot(px - route[1].x, pz - route[1].z);
  for (let i = 1; i < route.length - 1; i++) d = Math.min(d, distToSegment(px, pz, route[i], route[i + 1]));
  return d;
}

/**
 * Keep the route in step with the player (in place, no allocation): point 0 follows the
 * player, and a corner the player has reached (or driven past, toward the next one) is
 * dropped. Returns true if a corner was dropped.
 */
export function advanceRoute(route: Pt[], px: number, pz: number): boolean {
  if (route.length < 2) return false;
  route[0].x = px;
  route[0].z = pz;
  if (route.length < 3) return false;
  const a = route[1], b = route[2];
  const dx = b.x - a.x, dz = b.z - a.z;
  const l2 = dx * dx + dz * dz;
  const t = l2 > 0 ? ((px - a.x) * dx + (pz - a.z) * dz) / l2 : 0;
  const near = Math.hypot(px - a.x, pz - a.z) < CORNER_PASS;
  // already on the a→b leg (between them, close to the line)
  const onLeg = t > 0 && t < 1 && distToSegment(px, pz, a, b) < 12;
  if (near || onLeg) {
    route.splice(1, 1);
    return true;
  }
  return false;
}

export type TurnDir = 'left' | 'right' | 'uturn' | 'arrive';

export interface TurnHint {
  dir: TurnDir;
  /** metres to the turn (or to the destination) */
  dist: number;
}

/**
 * The next instruction: walk the corners ahead, skipping ones where the road carries
 * straight on, and report the first real turn and the distance to it along the route.
 */
export function nextTurn(route: Pt[], out: TurnHint = { dir: 'arrive', dist: 0 }): TurnHint {
  out.dir = 'arrive';
  out.dist = 0;
  if (route.length < 2) return out;
  let d = 0;
  for (let i = 1; i < route.length; i++) {
    const p = route[i - 1], c = route[i];
    d += Math.hypot(c.x - p.x, c.z - p.z);
    if (i === route.length - 1) break;
    const n = route[i + 1];
    const ax = c.x - p.x, az = c.z - p.z, bx = n.x - c.x, bz = n.z - c.z;
    const la = Math.hypot(ax, az), lb = Math.hypot(bx, bz);
    if (la < 1e-3 || lb < 1e-3) continue;
    // the last hop (corner → a waypoint just off the road) isn't a turn worth announcing
    if (i === route.length - 2 && lb < 30) continue;
    const cross = (ax * bz - az * bx) / (la * lb), dot = (ax * bx + az * bz) / (la * lb);
    if (dot < -0.7) { out.dir = 'uturn'; out.dist = d; return out; }
    if (Math.abs(cross) > 0.45) { out.dir = cross > 0 ? 'right' : 'left'; out.dist = d; return out; }
  }
  out.dist = d;
  return out;
}

/** Remaining length of the route (m). */
export function remaining(route: Pt[]): number {
  let d = 0;
  for (let i = 1; i < route.length; i++) d += Math.hypot(route[i].x - route[i - 1].x, route[i].z - route[i - 1].z);
  return d;
}

/** "350 m" / "1.2 km" */
export function formatDist(m: number): string {
  if (m >= 1000) return `${(m / 1000).toFixed(1)} km`;
  return `${Math.max(10, Math.round(m / 10) * 10)} m`;
}

export function turnText(h: TurnHint): string {
  const d = formatDist(h.dist);
  switch (h.dir) {
    case 'left': return `Turn left in ${d}`;
    case 'right': return `Turn right in ${d}`;
    case 'uturn': return `Turn around (${d})`;
    default: return `Destination in ${d}`;
  }
}

const QUAD = [0, 1, 2, 2, 1, 3];

/**
 * Write a flat ribbon (two triangles per leg, `width` wide, at height y) for the legs
 * from point `from` to the end of the route into `pos` (xyz per vertex, 6 vertices per
 * leg). Returns the number of vertices written (capped by the buffer). No allocation.
 */
export function writeRibbon(route: Pt[], from: number, width: number, y: number, pos: Float32Array): number {
  let v = 0;
  const hw = width / 2;
  for (let i = Math.max(1, from + 1); i < route.length; i++) {
    if ((v + 6) * 3 > pos.length) break;
    const a = route[i - 1], b = route[i];
    const dx = b.x - a.x, dz = b.z - a.z;
    const l = Math.hypot(dx, dz);
    if (l < 0.01) continue;
    const nx = (-dz / l) * hw, nz = (dx / l) * hw;
    // extend each leg by half a width so corners overlap into a clean joint
    const ex = (dx / l) * hw, ez = (dz / l) * hw;
    for (let k = 0; k < 6; k++) {
      const c = QUAD[k];
      const end = c >= 2 ? 1 : 0, side = c % 2 === 0 ? 1 : -1;
      pos[v * 3] = (end ? b.x + ex : a.x - ex) + nx * side;
      pos[v * 3 + 1] = y;
      pos[v * 3 + 2] = (end ? b.z + ez : a.z - ez) + nz * side;
      v++;
    }
  }
  return v;
}
