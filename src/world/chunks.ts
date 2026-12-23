import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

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
  /**
   * Draw only into the sun's shadow map, never on screen. A shadow has no material or colour, so
   * many visible sets can share one batch per shape here (with small cells, as the shadow area is
   * small) and leave `castShadow` off themselves.
   */
  shadowOnly?: boolean;
}

/** materials of the shadow-only batches: visible while the shadow map is drawn, and only then */
const shadowMats = new Set<THREE.Material>();
const showShadowOnly = (on: boolean): void => { for (const m of shadowMats) m.visible = on; };

/**
 * three.js lists what to draw first, then draws the shadow map, then the list. So a material that
 * is hidden when the scene starts and shown when the light sets up its shadow casts a shadow
 * without costing anything in the picture itself.
 */
export function shadowOnlyPass(scene: THREE.Scene, shadow: THREE.LightShadow): void {
  scene.onBeforeRender = () => showShadowOnly(false);
  const update = shadow.updateMatrices.bind(shadow);
  shadow.updateMatrices = (light) => {
    showShadowOnly(true);
    update(light);
  };
}

/** Instances of one geometry + material split into grid cells (see top of file). */
export class ChunkedInstances implements Culled {
  readonly meshes: THREE.InstancedMesh[] = [];
  readonly group = new THREE.Group();
  private cellOf: Int32Array;
  private local: Int32Array;
  private centers: { x: number; z: number; r: number }[] = [];
  private maxDist: number;
  private shadowMat: THREE.Material | null = null;

  constructor(geo: THREE.BufferGeometry, mat: THREE.Material, matrices: readonly THREE.Matrix4[], o: ChunkedOptions) {
    this.maxDist = o.maxDist;
    if (o.shadowOnly) {
      this.shadowMat = mat;
      shadowMats.add(mat);
      mat.visible = false;
    }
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
      if (o.shadowOnly) {
        mesh.castShadow = true;
        mesh.receiveShadow = false;
      }
      this.meshes.push(mesh);
      this.group.add(mesh);
    }
    stayPut(this.group);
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
    if (this.shadowMat) shadowMats.delete(this.shadowMat);
    this.group.removeFromParent();
  }
}

/**
 * For scenery that never moves once it is built: three.js otherwise works out the place of every
 * object again on every frame (thousands of them in Mumbai, about 4 ms). Placed once, on the
 * first frame, then left alone; showing and hiding still work.
 */
export function stayPut(o: THREE.Object3D): void {
  let placed = false;
  o.updateMatrixWorld = () => {
    if (placed) return;
    placed = true;
    THREE.Object3D.prototype.updateMatrixWorld.call(o, true);
  };
}

/** Something split into cells that can be hidden by distance. */
export interface Culled {
  readonly meshes: THREE.Mesh[];
  readonly group: THREE.Group;
  cull(camX: number, camZ: number, maxDist?: number): void;
  dispose(): void;
}

/**
 * Small one-off shapes that share a material but not a geometry (shop signs: one quad each, its
 * own part of the atlas), baked into one mesh per cell. Instancing them needs a draw call per
 * design; this needs one per cell.
 */
export class MergedChunks implements Culled {
  readonly meshes: THREE.Mesh[] = [];
  readonly group = new THREE.Group();
  private r: { x: number; z: number; r: number }[] = [];

  constructor(items: readonly { geo: THREE.BufferGeometry; m: THREE.Matrix4 }[], mat: THREE.Material, private o: { cell: number; maxDist: number; receiveShadow?: boolean }) {
    const pts = items.map((it) => { _p.setFromMatrixPosition(it.m); return { x: _p.x, z: _p.z }; });
    for (const c of partitionByCell(pts, o.cell).cells) {
      const parts = c.items.map((i) => items[i].geo.clone().applyMatrix4(items[i].m));
      const geo = mergeGeometries(parts);
      for (const p of parts) p.dispose();
      const mesh = new THREE.Mesh(geo, mat);
      mesh.receiveShadow = o.receiveShadow ?? true;
      geo.computeBoundingSphere();
      const bs = geo.boundingSphere!;
      this.r.push({ x: bs.center.x, z: bs.center.z, r: bs.radius });
      this.meshes.push(mesh);
      this.group.add(mesh);
    }
    stayPut(this.group);
  }

  cull(camX: number, camZ: number, maxDist = this.o.maxDist): void {
    for (let i = 0; i < this.meshes.length; i++) {
      const c = this.r[i];
      this.meshes[i].visible = cellVisible(c.x, c.z, c.r, camX, camZ, maxDist);
    }
  }

  dispose(): void {
    for (const m of this.meshes) m.geometry.dispose();
    this.group.removeFromParent();
  }
}

/** Helper for one-off use: a matrix at (x, y, z) with uniform scale (for tests / props). */
export function at(x: number, y: number, z: number): THREE.Matrix4 {
  return new THREE.Matrix4().makeTranslation(x, y, z);
}
