import * as THREE from 'three';

/**
 * Vehicle models made in Blender (GLB, see assets-src/ and public/assets3d/manifest.json).
 * Each GLB is a handful of meshes named by role: `body` (takes the paint colour and dents),
 * `upper`, `canopy`, `glass`, `trim`, `chrome`, `seat`, `head`, `tail`. Origin on the ground,
 * +Z forward, metres. Loaded once before the city is built; a vehicle with no model keeps
 * its procedural mesh, so a missing or broken file never breaks the game.
 */
export type VehicleModel = Map<string, THREE.BufferGeometry>;

const models = new Map<string, VehicleModel>();

export function vehicleModel(id: string): VehicleModel | null {
  return models.get(id) ?? null;
}

/** Animal models: parts `body`, `head`, `leg`, `tail` at their pivots, with baked vertex colours. */
export function animalModel(id: string): VehicleModel | null {
  return models.get(`animal:${id}`) ?? null;
}

interface Manifest {
  vehicles?: Record<string, { file: string }>;
  animals?: Record<string, { file: string }>;
}

export async function preloadVehicleModels(): Promise<void> {
  if (models.size) return;
  let list: Record<string, { file: string }> = {};
  try {
    const r = await fetch(`${import.meta.env.BASE_URL}assets3d/manifest.json`, { cache: 'no-cache' });
    if (!r.ok) return;
    const man = (await r.json()) as Manifest;
    for (const [id, e] of Object.entries(man.vehicles ?? {})) list[id] = e;
    for (const [id, e] of Object.entries(man.animals ?? {})) list[`animal:${id}`] = e;
  } catch {
    return;
  }
  if (!Object.keys(list).length) return;
  try {
    const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
    const loader = new GLTFLoader();
    await Promise.all(Object.entries(list).map(async ([id, entry]) => {
      try {
        const gltf = await loader.loadAsync(`${import.meta.env.BASE_URL}${entry.file}`);
        gltf.scene.updateMatrixWorld(true);
        const parts: VehicleModel = new Map();
        gltf.scene.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          const g = m.geometry.clone();
          g.applyMatrix4(m.matrixWorld);
          g.deleteAttribute('uv');
          g.computeVertexNormals();
          // vertex colours as plain RGB floats (the game's vertex-coloured materials expect 3 components)
          const c = g.getAttribute('color');
          if (c) {
            const rgb = new Float32Array(c.count * 3);
            for (let i = 0; i < c.count; i++) {
              rgb[i * 3] = c.getX(i);
              rgb[i * 3 + 1] = c.getY(i);
              rgb[i * 3 + 2] = c.getZ(i);
            }
            g.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
          }
          parts.set(m.name.replace(/[._]\d+$/, ''), g);
          (m.material as THREE.Material).dispose();
        });
        if (parts.has('body')) models.set(id, parts);
      } catch {
        /* keep the procedural mesh for this one */
      }
    }));
  } catch {
    /* no loader: procedural meshes */
  }
}
