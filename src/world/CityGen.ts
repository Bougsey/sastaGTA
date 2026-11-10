/**
 * Pure, deterministic city layout. Produces the road grid, blocks, building lots,
 * doors, streetlights and the traffic node graph. No three.js here, so it can be unit-tested.
 */
export type DistrictId = 'downtown' | 'suburbs' | 'industrial' | 'waterfront';

/**
 * Sasta City's district names. @deprecated for display: use `districtName(ctx.theme, id)`
 * (world/themeHelpers.ts), since every city names its districts differently.
 */
export const DISTRICT_NAMES: Record<DistrictId, string> = {
  downtown: 'Midtown',
  suburbs: 'Maple Heights',
  industrial: 'Ironworks',
  waterfront: 'Harborside',
};

export type LotKind = 'tower' | 'shop' | 'house' | 'warehouse' | 'park';

export interface Lot {
  id: number;
  x: number; z: number; // center
  w: number; d: number; // size along x / z
  h: number;
  kind: LotKind;
  district: DistrictId;
  neon: boolean;
  seed: number;
  /** door on the face pointing toward (doorNx, doorNz), if any */
  door: { x: number; z: number; nx: number; nz: number; enterable: boolean } | null;
}

export interface Block {
  ix: number; iz: number;
  minX: number; maxX: number; minZ: number; maxZ: number;
  district: DistrictId;
  lots: Lot[];
}

export interface CityLayout {
  n: number;
  blockSize: number;
  roadWidth: number;
  sidewalk: number;
  size: number;
  half: number;
  /** road centerline coordinate for index 0..n (same for x and z) */
  roadCenters: number[];
  blocks: Block[];
  lots: Lot[];
  streetlights: { x: number; z: number; nx: number; nz: number }[];
  /** traffic graph nodes at intersections, index = i * (n+1) + j  (i along x, j along z) */
  nodes: { i: number; j: number; x: number; z: number; neighbors: number[] }[];
  spawn: { x: number; z: number; yaw: number };
  waterZ: number;
}

export interface CityParams {
  n?: number;
  blockSize?: number;
  roadWidth?: number;
  seed?: number;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function districtFor(ix: number, iz: number, n: number): DistrictId {
  if (iz === n - 1) return 'waterfront';
  if (n >= 11) {
    // large city: two waterfront rows, three industrial columns east, suburbs west + north, a downtown core
    if (iz === n - 2) return 'waterfront';
    if (ix >= n - 3) return 'industrial';
    if (ix <= 2 || iz <= 1) return 'suburbs';
    return 'downtown';
  }
  if (n >= 9) {
    // big city: two-column industrial east side, suburbs west + north + south-west, downtown core
    if (ix >= n - 2) return 'industrial';
    if (ix <= 1 || iz === 0 || (iz >= n - 3 && ix <= 3)) return 'suburbs';
    return 'downtown';
  }
  if (ix === n - 1 || (n >= 7 && ix === n - 2 && iz <= 1)) return 'industrial';
  if (iz === 0 || ix === 0 || (n >= 7 && ix === 1)) return 'suburbs';
  return 'downtown';
}

/** Blocks that are parks: one in the suburbs, plus a central park downtown in bigger cities. */
export function isParkBlock(ix: number, iz: number, n: number): boolean {
  if (ix === 0 && iz === 2) return true;
  const m = Math.floor(n / 2);
  if (n >= 11 && ix === 1 && iz === n - 4) return true; // a neighbourhood park in the south-west suburbs
  if (n >= 11 && ix === n - 5 && iz === 3) return true; // a pocket park on the downtown's east side
  if (n >= 9 && n < 11 && ix === 2 && iz === n - 2) return true; // a neighbourhood park in the south-west suburbs
  return n >= 7 && ix === m - 1 && iz === m - 1;
}

export function generateCity(params: CityParams = {}): CityLayout {
  const n = params.n ?? 11;
  const blockSize = params.blockSize ?? 64;
  const roadWidth = params.roadWidth ?? 14;
  const sidewalk = 3.5;
  const rand = mulberry32(params.seed ?? 1337);
  const size = n * blockSize + (n + 1) * roadWidth;
  const half = size / 2;
  const roadCenters: number[] = [];
  for (let i = 0; i <= n; i++) roadCenters.push(-half + roadWidth / 2 + i * (blockSize + roadWidth));

  const blocks: Block[] = [];
  const lots: Lot[] = [];
  let lotId = 0;
  const inset = sidewalk + 1.5;

  for (let ix = 0; ix < n; ix++) {
    for (let iz = 0; iz < n; iz++) {
      const minX = roadCenters[ix] + roadWidth / 2;
      const maxX = roadCenters[ix + 1] - roadWidth / 2;
      const minZ = roadCenters[iz] + roadWidth / 2;
      const maxZ = roadCenters[iz + 1] - roadWidth / 2;
      const district = districtFor(ix, iz, n);
      const block: Block = { ix, iz, minX, maxX, minZ, maxZ, district, lots: [] };
      const innerMinX = minX + inset, innerMaxX = maxX - inset;
      const innerMinZ = minZ + inset, innerMaxZ = maxZ - inset;
      const iw = innerMaxX - innerMinX, id = innerMaxZ - innerMinZ;

      // Grid subdivisions by district
      let cols = 2, rows = 2, gap = 3;
      if (district === 'suburbs') { cols = 3; rows = 3; gap = 7; }
      if (district === 'industrial') { cols = rand() < 0.5 ? 1 : 2; rows = 2; gap = 6; }
      if (district === 'waterfront') { cols = 3; rows = 2; gap = 4; }
      const isPark = isParkBlock(ix, iz, n);
      // downtown gets taller toward the middle (a skyline instead of a flat wall of towers)
      const c = (n - 1) / 2;
      const central = 1 - Math.max(Math.abs(ix - c), Math.abs(iz - c)) / Math.max(1, c);

      if (isPark) {
        const lot: Lot = { id: lotId++, x: (minX + maxX) / 2, z: (minZ + maxZ) / 2, w: iw, d: id, h: 0, kind: 'park', district, neon: false, seed: rand(), door: null };
        block.lots.push(lot);
        lots.push(lot);
      } else {
        const cw = (iw - gap * (cols - 1)) / cols;
        const rd = (id - gap * (rows - 1)) / rows;
        for (let c = 0; c < cols; c++) {
          for (let r = 0; r < rows; r++) {
            let w = cw, d = rd;
            let kind: LotKind;
            let h: number;
            switch (district) {
              case 'downtown': kind = 'tower'; h = 18 + rand() * (24 + 52 * central); if (rand() < 0.25) { kind = 'shop'; h = 9 + rand() * 6; } break;
              case 'suburbs': kind = 'house'; h = 4.5 + rand() * 2.5; w = cw * (0.65 + rand() * 0.2); d = rd * (0.6 + rand() * 0.2); break;
              case 'industrial': kind = 'warehouse'; h = 7 + rand() * 6; break;
              case 'waterfront': kind = 'shop'; h = 6 + rand() * 9; if (rand() < 0.3) { kind = 'tower'; h = 18 + rand() * 20; } break;
            }
            const x = innerMinX + c * (cw + gap) + cw / 2;
            const z = innerMinZ + r * (rd + gap) + rd / 2;
            const neon = (district === 'downtown' || district === 'waterfront') && rand() < 0.55;
            // Door on the face that touches the block's perimeter (prefer z faces).
            let door: Lot['door'] = null;
            if (rows > 1 && (r === 0 || r === rows - 1)) {
              const nz = r === 0 ? -1 : 1;
              door = { x, z: z + nz * (d / 2), nx: 0, nz, enterable: false };
            } else if (cols > 1 && (c === 0 || c === cols - 1)) {
              const nx = c === 0 ? -1 : 1;
              door = { x: x + nx * (w / 2), z, nx, nz: 0, enterable: false };
            }
            const lot: Lot = { id: lotId++, x, z, w, d, h, kind, district, neon, seed: rand(), door };
            block.lots.push(lot);
            lots.push(lot);
          }
        }
      }
      blocks.push(block);
    }
  }

  // Mark a handful of doors as enterable (shops/towers first), spread across districts.
  const candidates = lots.filter((l) => l.door && (l.kind === 'shop' || l.kind === 'tower' || l.kind === 'house'));
  const perDistrict: Record<DistrictId, number> = { downtown: 0, suburbs: 0, industrial: 0, waterfront: 0 };
  for (const l of candidates) {
    if (perDistrict[l.district] < 2 && rand() < 0.5) {
      l.door!.enterable = true;
      perDistrict[l.district]++;
    }
  }

  // Streetlights along sidewalks, every ~24 m, on each block edge.
  const streetlights: CityLayout['streetlights'] = [];
  const off = 1.0; // from curb into sidewalk
  for (const b of blocks) {
    const edges: [number, number, number, number, number, number][] = [
      // x0, z0, x1, z1, nx, nz (normal pointing to the road)
      [b.minX, b.minZ + off, b.maxX, b.minZ + off, 0, -1],
      [b.minX, b.maxZ - off, b.maxX, b.maxZ - off, 0, 1],
      [b.minX + off, b.minZ, b.minX + off, b.maxZ, -1, 0],
      [b.maxX - off, b.minZ, b.maxX - off, b.maxZ, 1, 0],
    ];
    for (const [x0, z0, x1, z1, nx, nz] of edges) {
      const len = Math.hypot(x1 - x0, z1 - z0);
      const count = Math.max(1, Math.floor(len / 24));
      for (let k = 0; k < count; k++) {
        const t = (k + 0.5) / count;
        streetlights.push({ x: x0 + (x1 - x0) * t, z: z0 + (z1 - z0) * t, nx, nz });
      }
    }
  }

  // Intersection graph
  const nodes: CityLayout['nodes'] = [];
  for (let i = 0; i <= n; i++) {
    for (let j = 0; j <= n; j++) {
      const neighbors: number[] = [];
      if (i > 0) neighbors.push((i - 1) * (n + 1) + j);
      if (i < n) neighbors.push((i + 1) * (n + 1) + j);
      if (j > 0) neighbors.push(i * (n + 1) + j - 1);
      if (j < n) neighbors.push(i * (n + 1) + j + 1);
      nodes.push({ i, j, x: roadCenters[i], z: roadCenters[j], neighbors });
    }
  }

  // Spawn: on the road just south of the center intersection, facing north (-z).
  const mid = Math.floor(n / 2);
  const spawn = { x: roadCenters[mid] + roadWidth / 4, z: (roadCenters[mid] + roadCenters[mid + 1]) / 2, yaw: 0 };

  return { n, blockSize, roadWidth, sidewalk, size, half, roadCenters, blocks, lots, streetlights, nodes, spawn, waterZ: half + 18 };
}

export function blockAt(layout: CityLayout, x: number, z: number): Block | null {
  for (const b of layout.blocks) if (x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ) return b;
  return null;
}

/** District at a world position (roads belong to the nearest block). */
export function districtAt(layout: CityLayout, x: number, z: number): DistrictId {
  const step = layout.blockSize + layout.roadWidth;
  const ix = Math.min(layout.n - 1, Math.max(0, Math.floor((x + layout.half - layout.roadWidth / 2) / step)));
  const iz = Math.min(layout.n - 1, Math.max(0, Math.floor((z + layout.half - layout.roadWidth / 2) / step)));
  return districtFor(ix, iz, layout.n);
}

export function nearestNode(layout: CityLayout, x: number, z: number): number {
  let best = 0, bd = Infinity;
  for (let k = 0; k < layout.nodes.length; k++) {
    const nd = layout.nodes[k];
    const d = (nd.x - x) ** 2 + (nd.z - z) ** 2;
    if (d < bd) { bd = d; best = k; }
  }
  return best;
}

/** True if the point is inside any building footprint (expanded by `pad`). */
export function insideBuilding(layout: CityLayout, x: number, z: number, pad = 0): Lot | null {
  const b = blockAt(layout, x, z);
  if (!b) return null;
  for (const l of b.lots) {
    if (l.kind === 'park') continue;
    if (Math.abs(x - l.x) < l.w / 2 + pad && Math.abs(z - l.z) < l.d / 2 + pad) return l;
  }
  return null;
}

/** Traffic light phase for an intersection. Axis 'x' = traffic moving along x. */
export type LightColor = 'green' | 'yellow' | 'red';
export const LIGHT_GREEN = 9;
export const LIGHT_YELLOW = 2.5;
export const LIGHT_CYCLE = 2 * (LIGHT_GREEN + LIGHT_YELLOW);

export function lightFor(time: number, nodeIndex: number, axis: 'x' | 'z'): LightColor {
  const t = (((time + nodeIndex * 3.7) % LIGHT_CYCLE) + LIGHT_CYCLE) % LIGHT_CYCLE;
  const half = LIGHT_GREEN + LIGHT_YELLOW;
  const xPhase = t < half; // first half: x axis has right of way
  const inPhase = t % half;
  const mine = axis === 'x' ? xPhase : !xPhase;
  if (!mine) return 'red';
  return inPhase < LIGHT_GREEN ? 'green' : 'yellow';
}
