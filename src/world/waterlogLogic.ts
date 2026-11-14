/**
 * Monsoon waterlogging (pure, unit tested). In the Indian cities, heavy rain floods the same
 * low spots in the road every time: puddles grow as the roads get wet and drain slowly after.
 * Driving through one throws up a sheet of spray and drags the car back a little.
 */
export interface Puddle { x: number; z: number; r: number; yaw: number }

interface NodeLike { x: number; z: number; neighbors: number[] }

/** deterministic flood spots: midpoints of some road segments (hashed by index) */
export function puddleSpots(nodes: NodeLike[], count: number, seed = 7): Puddle[] {
  const out: Puddle[] = [];
  let h = seed >>> 0;
  const rnd = () => ((h = (Math.imul(h ^ (h >>> 15), 2246822519) + 0x9e3779b9) >>> 0) / 4294967296);
  const edges: [number, number][] = [];
  nodes.forEach((n, i) => n.neighbors.forEach((j) => { if (j > i) edges.push([i, j]); }));
  for (let k = 0; k < count && edges.length; k++) {
    const [i, j] = edges.splice(Math.floor(rnd() * edges.length), 1)[0];
    const a = nodes[i], b = nodes[j];
    const t = 0.3 + rnd() * 0.4;
    out.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, r: 3 + rnd() * 2.5, yaw: Math.atan2(b.x - a.x, b.z - a.z) });
  }
  return out;
}

/** 0..1 how flooded the spots are for this road wetness */
export function floodLevel(wet: number): number {
  const t = Math.min(1, Math.max(0, (wet - 0.5) / 0.4));
  return t * t * (3 - 2 * t);
}

/** inside the (stretched-along-the-road) puddle? */
export function inPuddle(p: Puddle, x: number, z: number, level: number): boolean {
  if (level < 0.2) return false;
  const dx = x - p.x, dz = z - p.z;
  const s = Math.sin(p.yaw), c = Math.cos(p.yaw);
  const along = dx * s + dz * c, across = dx * c - dz * s;
  const r = p.r * level;
  return (along / (r * 1.6)) ** 2 + (across / r) ** 2 < 1;
}

/** speed lost per second (fraction) ploughing through at `speed` m/s */
export function waterDrag(speed: number, level: number): number {
  return speed > 3 ? 0.55 * level : 0;
}
