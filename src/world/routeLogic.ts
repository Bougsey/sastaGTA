/**
 * Pure GPS routing over the road graph (unit tested): Dijkstra between intersections,
 * weighted by road length. The grid is small (≤ 64 nodes), so a simple O(n²) scan is fine.
 */

export interface RouteNode {
  x: number;
  z: number;
  neighbors: number[];
}

/** Index of the intersection closest to (x, z). */
export function closestNode(nodes: RouteNode[], x: number, z: number): number {
  let best = 0, bd = Infinity;
  for (let i = 0; i < nodes.length; i++) {
    const d = (nodes[i].x - x) ** 2 + (nodes[i].z - z) ** 2;
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}

/** Shortest node path from `from` to `to` (inclusive), or [] if unreachable. */
export function shortestPath(nodes: RouteNode[], from: number, to: number): number[] {
  const n = nodes.length;
  if (from < 0 || to < 0 || from >= n || to >= n) return [];
  const dist = new Array<number>(n).fill(Infinity);
  const prev = new Array<number>(n).fill(-1);
  const done = new Array<boolean>(n).fill(false);
  dist[from] = 0;
  for (;;) {
    let u = -1, bd = Infinity;
    for (let i = 0; i < n; i++) if (!done[i] && dist[i] < bd) { bd = dist[i]; u = i; }
    if (u < 0 || u === to) break;
    done[u] = true;
    for (const v of nodes[u].neighbors) {
      const w = Math.hypot(nodes[v].x - nodes[u].x, nodes[v].z - nodes[u].z);
      if (dist[u] + w < dist[v]) { dist[v] = dist[u] + w; prev[v] = u; }
    }
  }
  if (dist[to] === Infinity) return [];
  const path: number[] = [];
  for (let u = to; u >= 0; u = prev[u]) path.push(u);
  return path.reverse();
}

/**
 * GPS polyline from (px, pz) to the waypoint (wx, wz) along the roads:
 * start → nearest intersection → … → intersection nearest the waypoint → waypoint.
 */
export function gpsRoute(nodes: RouteNode[], px: number, pz: number, wx: number, wz: number): { x: number; z: number }[] {
  const a = closestNode(nodes, px, pz), b = closestNode(nodes, wx, wz);
  const pts = [{ x: px, z: pz }];
  for (const i of shortestPath(nodes, a, b)) pts.push({ x: nodes[i].x, z: nodes[i].z });
  pts.push({ x: wx, z: wz });
  return pts;
}

/** Total length of a polyline (m). */
export function routeLength(pts: { x: number; z: number }[]): number {
  let d = 0;
  for (let i = 1; i < pts.length; i++) d += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
  return d;
}
