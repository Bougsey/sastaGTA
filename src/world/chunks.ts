import * as THREE from 'three';

/**
 * Spatial chunking for instanced content. One huge InstancedMesh spanning the whole city
 * can't be culled: its bounding sphere is always in view (of the camera and of the sun's
 * shadow camera), so every instance is drawn twice every frame. Splitting the instances
 * into grid cells gives each cell a tight bounding sphere (frustum + shadow culling work)
 * and lets far cells be hidden outright. Draw calls grow a little; vertex work shrinks a lot.
 */

export interface CellInfo {
  cx: number;
  cz: number;
  /** indices into the input list */
  items: number[];
}

/** Pure: groups points into square cells of `size` m. Order of cells / items is stable. */
export function partitionByCell(points: readonly { x: number; z: number }[], size: number): { cells: CellInfo[]; cellOf: Int32Array; local: Int32Array } {
  const map = new Map<string, CellInfo>();
  const cells: CellInfo[] = [];
  const cellOf = new Int32Array(points.length);
  const local = new Int32Array(points.length);
  points.forEach((p, i) => {
    const cx = Math.floor(p.x / size), cz = Math.floor(p.z / size);
    const key = `${cx},${cz}`;
    let c = map.get(key);
    if (!c) {
      c = { cx, cz, items: [] };
      map.set(key, c);
      cells.push(c);
    }
    cellOf[i] = cells.indexOf(c);
    local[i] = c.items.length;
    c.items.push(i);
  });
  return { cells, cellOf, local };
}

/** Pure: is a cell (centre cx/cz, radius r) close enough to draw? */
export function cellVisible(x: number, z: number, r: number, camX: number, camZ: number, maxDist: number): boolean {
  const d = Math.hypot(x - camX, z - camZ) - r;
  return d <= maxDist;
}

const _p = new THREE.Vector3();

export interface ChunkedOptions {
  cell: number;
  /** cells further than this from the camera (m, to the cell's edge) are hidden */
  maxDist: number;
  castShadow?: boolean;
  receiveShadow?: boolean;
  colors?: readonly number[];
}

/** Instances of one geometry + material split into grid cells (see top of file). */
export class ChunkedInstances {
  readonly meshes: THREE.InstancedMesh[] = [];
  readonly group = new THREE.Group();
  private cellOf: Int32Array;
  private local: Int32Array;
  private centers: { x: number; z: number; r: number }[] = [];
  private maxDist: number;

  constructor(geo: THREE.BufferGeometry, mat: THREE.Material, matrices: readonly THREE.Matrix4[], o: ChunkedOptions) {
    this.maxDist = o.maxDist;
    const pts = matrices.map((m) => {
      _p.setFromMatrixPosition(m);
      return { x: _p.x, z: _p.z };
    });
    const { cells, cellOf, local } = partitionByCell(pts, o.cell);
    this.cellOf = cellOf;
    this.local = local;
    const col = new THREE.Color();
    for (const c of cells) {
      const mesh = new THREE.InstancedMesh(geo, mat, c.items.length);
      c.items.forEach((idx, k) => {
        mesh.setMatrixAt(k, matrices[idx]);
        if (o.colors) mesh.setColorAt(k, col.setHex(o.colors[idx]));
      });
      mesh.castShadow = !!o.castShadow;
      mesh.receiveShadow = o.receiveShadow ?? true;
      mesh.computeBoundingSphere();
      const bs = mesh.boundingSphere!;
      this.centers.push({ x: bs.center.x, z: bs.center.z, r: bs.radius });
      this.meshes.push(mesh);
      this.group.add(mesh);
    }
  }

  /** Change one instance's matrix (index into the original list). */
  setMatrixAt(i: number, m: THREE.Matrix4): void {
    const mesh = this.meshes[this.cellOf[i]];
    mesh.setMatrixAt(this.local[i], m);
    mesh.instanceMatrix.needsUpdate = true;
  }

  /** Hide cells beyond the draw distance. Cheap: one distance per cell. */
  cull(camX: number, camZ: number, maxDist = this.maxDist): void {
    for (let i = 0; i < this.meshes.length; i++) {
      const c = this.centers[i];
      this.meshes[i].visible = cellVisible(c.x, c.z, c.r, camX, camZ, maxDist);
    }
  }

  get count(): number {
    return this.meshes.length;
  }

  /** Disposes the instance buffers (not the shared geometry/material). */
  dispose(): void {
    for (const m of this.meshes) m.dispose();
    this.group.removeFromParent();
  }
}

/** Helper for one-off use: a matrix at (x, y, z) with uniform scale (for tests / props). */
export function at(x: number, y: number, z: number): THREE.Matrix4 {
  return new THREE.Matrix4().makeTranslation(x, y, z);
}
