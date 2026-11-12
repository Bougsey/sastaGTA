import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Ready-made building / prop kits (GLB files listed under `kits` in
 * public/assets3d/manifest.json; CC0, see docs/ASSET_LICENSES.md). Each file becomes one
 * merged geometry so it can be drawn with instancing; every model of a kit shares one
 * material (the kits use a single small colour-map texture). Missing or broken files are
 * skipped: the city then falls back to its procedural buildings.
 */
export interface KitModel {
  geo: THREE.BufferGeometry;
  /** footprint and height of the model (m, before scaling) */
  w: number;
  d: number;
  h: number;
}
export interface Kit {
  models: KitModel[];
  material: THREE.Material;
}

const kits = new Map<string, Kit>();

export function kit(id: string): Kit | null {
  return kits.get(id) ?? null;
}

export async function preloadKits(ids: string[]): Promise<void> {
  const want = ids.filter((id) => !kits.has(id));
  if (!want.length) return;
  let list: Record<string, string[]> = {};
  try {
    const r = await fetch(`${import.meta.env.BASE_URL}assets3d/manifest.json`, { cache: 'no-cache' });
    if (!r.ok) return;
    list = ((await r.json()) as { kits?: Record<string, string[]> }).kits ?? {};
  } catch {
    return;
  }
  try {
    const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
    const loader = new GLTFLoader();
    for (const id of want) {
      const files = list[id];
      if (!files || !files.length) continue;
      const loaded = await Promise.all(files.map((f) => loader.loadAsync(`${import.meta.env.BASE_URL}${f}`).catch(() => null)));
      const models: KitModel[] = [];
      let material: THREE.Material | null = null;
      for (const gltf of loaded) {
        if (!gltf) continue;
        gltf.scene.updateMatrixWorld(true);
        const parts: THREE.BufferGeometry[] = [];
        gltf.scene.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          const g = m.geometry.clone().applyMatrix4(m.matrixWorld);
          for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
          parts.push(g);
          if (!material) material = Array.isArray(m.material) ? m.material[0] : m.material;
        });
        const geo = parts.length === 1 ? parts[0] : mergeGeometries(parts);
        if (!geo) continue;
        geo.computeBoundingBox();
        const b = geo.boundingBox!;
        // origin at the centre of the footprint, on the ground
        geo.translate(-(b.min.x + b.max.x) / 2, -b.min.y, -(b.min.z + b.max.z) / 2);
        models.push({ geo, w: b.max.x - b.min.x, d: b.max.z - b.min.z, h: b.max.y - b.min.y });
      }
      if (models.length && material) kits.set(id, { models, material });
    }
  } catch {
    /* no loader: procedural buildings */
  }
}
