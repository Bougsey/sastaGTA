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
        #ifdef USE_EMISSIVEMAP
          vEmissiveMapUv = muv;
        #endif
      }`,
    );
  };
  const key = mat.customProgramCacheKey.bind(mat);
  mat.customProgramCacheKey = () => `${key()}-muv${metres}`;
}

/**
 * Street-level shopfront: dark aluminium frames, two tall glass panes per tile with a warm
 * lit interior toward the bottom, a transom bar and a kickplate. Returns the colour map and
 * an emissive mask (panes only) so the shops glow at night. One tile = `metres` square.
 */
export function shopfrontMaterial(metres: number): THREE.MeshStandardMaterial {
  const W = 256, H = 256;
  const mk = () => {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    return [c, c.getContext('2d')!] as const;
  };
  const [cc, g] = mk();
  const [ec, e] = mk();
  g.fillStyle = '#2b3035';
  g.fillRect(0, 0, W, H);
  e.fillStyle = '#000';
  e.fillRect(0, 0, W, H);
  const top = 40, bottom = H - 30; // transom above, kickplate below
  for (let i = 0; i < 2; i++) {
    const x0 = i * (W / 2) + 8, x1 = (i + 1) * (W / 2) - 8;
    const grd = g.createLinearGradient(0, top, 0, bottom);
    grd.addColorStop(0, '#9db4c2');
    grd.addColorStop(0.55, '#6f8593');
    grd.addColorStop(1, '#c9a66e'); // warm interior light near the floor
    g.fillStyle = grd;
    g.fillRect(x0, top, x1 - x0, bottom - top);
    // a diagonal sky glint
    g.fillStyle = 'rgba(255,255,255,0.18)';
    g.beginPath();
    g.moveTo(x0 + 20, top);
    g.lineTo(x0 + 60, top);
    g.lineTo(x0 + 10, bottom);
    g.lineTo(x0 - 30 < x0 ? x0 : x0 - 30, bottom);
    g.fill();
    const eg = e.createLinearGradient(0, top, 0, bottom);
    eg.addColorStop(0, '#5a4630');
    eg.addColorStop(1, '#ffd89a');
    e.fillStyle = eg;
    e.fillRect(x0, top, x1 - x0, bottom - top);
  }
  // transom bar (sign band) and kickplate
  g.fillStyle = '#1e2226';
  g.fillRect(0, 0, W, top - 8);
  g.fillStyle = '#3a3f44';
  g.fillRect(0, bottom + 6, W, H - bottom - 6);
  const tex = (c: HTMLCanvasElement) => {
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  };
  const m = new THREE.MeshStandardMaterial({ map: tex(cc), emissiveMap: tex(ec), emissive: 0xffffff, emissiveIntensity: 0.15, roughness: 0.25, metalness: 0.2 });
  useMetreUVs(m, metres);
  return m;
}

/** A standard material for a surface, tiled every `metres` metres. */
export function surfaceMaterial(name: SurfaceName, metres: number, opts: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  const s = surface(name);
  const m = new THREE.MeshStandardMaterial({ ...s, roughness: 1, metalness: 0, ...opts });
  useMetreUVs(m, metres);
  return m;
}
