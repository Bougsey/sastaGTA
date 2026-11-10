import * as THREE from 'three';

/**
 * Photo-scanned PBR textures (CC0, see public/textures/CREDITS.md): color + normal +
 * roughness per surface. They load asynchronously; materials render with their plain
 * colour until the images arrive.
 */
export type SurfaceName = 'asphalt' | 'paving' | 'brick' | 'roof' | 'grass' | 'concrete';

export interface PBRSet {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
}

const loader = new THREE.TextureLoader();
const cache = new Map<SurfaceName, PBRSet>();
const base = `${import.meta.env.BASE_URL}textures/`;
/** 'half' = 512 px colour maps for weak devices / slow connections (see assetTier) */
let colorDir = '';
export function setTextureTier(tier: 'full' | 'half'): void {
  colorDir = tier === 'half' ? 'half/' : '';
}

function load(url: string, srgb: boolean, anisotropy: number): THREE.Texture {
  const t = loader.load(url);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = anisotropy;
  return t;
}

/** Shared texture set for a surface (loaded once). */
export function surface(name: SurfaceName, anisotropy = 8): PBRSet {
  let s = cache.get(name);
  if (!s) {
    s = {
      map: load(`${base}${colorDir}${name}_c.jpg`, true, anisotropy),
      normalMap: load(`${base}${name}_n.jpg`, false, anisotropy),
      roughnessMap: load(`${base}${name}_r.jpg`, false, 1),
    };
    cache.set(name, s);
  }
  return s;
}

export function disposeSurfaces(): void {
  for (const s of cache.values()) {
    s.map.dispose();
    s.normalMap.dispose();
    s.roughnessMap.dispose();
  }
  cache.clear();
}

/**
 * Makes a material's texture coordinates come from real-world metres (one tile =
 * `metres` m), measured in the mesh's own axes and scaled by its (instance) transform.
 * Stretched boxes (sidewalk slabs, roof panels, walls) then tile correctly instead of
 * smearing one texture across 60 m. Faces pick the plane by their normal.
 */
export function useMetreUVs(mat: THREE.MeshStandardMaterial, metres: number): void {
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    prev?.call(mat, shader, renderer);
    shader.vertexShader = shader.vertexShader.replace(
      '#include <uv_vertex>',
      `#include <uv_vertex>
      {
        vec3 sc = vec3(1.0);
        #ifdef USE_INSTANCING
          sc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        #endif
        sc *= vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz));
        vec3 lp = position * sc;
        vec3 an = abs(normal);
        vec2 muv = an.y > 0.5 ? lp.xz : (an.x > 0.5 ? vec2(lp.z, lp.y) : lp.xy);
        muv /= ${metres.toFixed(3)};
        #ifdef USE_MAP
          vMapUv = muv;
        #endif
        #ifdef USE_NORMALMAP
          vNormalMapUv = muv;
        #endif
        #ifdef USE_ROUGHNESSMAP
          vRoughnessMapUv = muv;
        #endif
      }`,
    );
  };
  const key = mat.customProgramCacheKey.bind(mat);
  mat.customProgramCacheKey = () => `${key()}-muv${metres}`;
}

/** A standard material for a surface, tiled every `metres` metres. */
export function surfaceMaterial(name: SurfaceName, metres: number, opts: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  const s = surface(name);
  const m = new THREE.MeshStandardMaterial({ ...s, roughness: 1, metalness: 0, ...opts });
  useMetreUVs(m, metres);
  return m;
}
