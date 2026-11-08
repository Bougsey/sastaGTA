import * as THREE from 'three';

/** Uniforms shared by every building material; Environment drives them. */
export const buildingUniforms = {
  uNight: { value: 0 },
  uWet: { value: 0 },
};

export interface BuildingMaterialOpts {
  winW: number;
  winH: number;
  litChance: number;
  /** windows start above this height (ground-floor shopfronts / walls) */
  minY: number;
  roughness?: number;
  /** optional photo texture on the walls between windows (brick, concrete), tiled every `metres` */
  wall?: { map: THREE.Texture; metres: number; strength: number };
}

/**
 * MeshStandardMaterial with procedural windows computed from world position:
 * no textures and no UVs, and it works with InstancedMesh + per-instance color.
 * Lit windows glow at night (emissive) and are picked by a hash of the window cell.
 */
export function makeBuildingMaterial(opts: BuildingMaterialOpts): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: opts.roughness ?? 0.85, metalness: 0.05 });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uNight = buildingUniforms.uNight;
    shader.uniforms.uWet = buildingUniforms.uWet;
    if (opts.wall) shader.uniforms.uWallMap = { value: opts.wall.map };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBWorld;\nvarying vec3 vBNormal;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vec4 bwp = vec4(transformed, 1.0);
        vec3 bn = objectNormal;
        #ifdef USE_INSTANCING
          bwp = instanceMatrix * bwp;
          bn = mat3(instanceMatrix) * bn;
        #endif
        bwp = modelMatrix * bwp;
        vBWorld = bwp.xyz;
        vBNormal = normalize(mat3(modelMatrix) * bn);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vBWorld;
        varying vec3 vBNormal;
        uniform float uNight;
        uniform float uWet;
        float bHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float bWin;
        float bLit;
        ${opts.wall ? 'uniform sampler2D uWallMap;' : ''}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          float wall = 1.0 - step(0.5, abs(vBNormal.y));
          float horiz = abs(vBNormal.x) > 0.5 ? vBWorld.z : vBWorld.x;
          vec2 cell = vec2(horiz / ${opts.winW.toFixed(2)}, (vBWorld.y - ${opts.minY.toFixed(2)}) / ${opts.winH.toFixed(2)});
          vec2 f = fract(cell);
          vec2 id = floor(cell) + vec2(floor(vBNormal.x * 3.0 + 7.0), floor(vBNormal.z * 5.0 + 11.0));
          bWin = wall * step(0.16, f.x) * step(f.x, 0.84) * step(0.22, f.y) * step(f.y, 0.82) * step(${opts.minY.toFixed(2)}, vBWorld.y);
          float h = bHash(id + floor(vBWorld.xz * 0.01));
          bLit = bWin * step(1.0 - ${opts.litChance.toFixed(2)}, h);
          float roof = step(0.5, vBNormal.y);
          diffuseColor.rgb *= mix(1.0, 0.55, roof);
          ${opts.wall ? `{
            // photo texture on the wall (tinted by the building colour), not on windows or roofs
            vec3 wt = texture2D(uWallMap, vec2(horiz, vBWorld.y) / ${opts.wall.metres.toFixed(2)}).rgb;
            diffuseColor.rgb *= mix(vec3(1.0), wt * 1.9, wall * (1.0 - bWin) * ${opts.wall.strength.toFixed(2)});
          }` : ''}
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.07, 0.1) + 0.05 * h, bWin);
          // subtle vertical grime gradient near the ground
          diffuseColor.rgb *= mix(0.8, 1.0, clamp(vBWorld.y / 6.0, 0.0, 1.0));
        }`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.08, bWin);
        roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.5, uWet * (1.0 - bWin));`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        {
          float hc = bHash(floor(vBWorld.xy * 0.37) + 3.1);
          vec3 warm = mix(vec3(1.0, 0.78, 0.45), vec3(0.7, 0.85, 1.0), step(0.7, hc));
          totalEmissiveRadiance += bLit * warm * (0.06 + uNight * 0.75);
        }`,
      );
  };
  mat.customProgramCacheKey = () => `bld-${opts.winW}-${opts.winH}-${opts.litChance}-${opts.minY}-${opts.wall ? opts.wall.metres : 0}`;
  return mat;
}

/** Simple canvas noise texture (asphalt, concrete). */
export function noiseTexture(size: number, base: [number, number, number], variance: number, seed = 1): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const img = g.createImageData(size, size);
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < size * size; i++) {
    const n = (rnd() - 0.5) * variance;
    img.data[i * 4] = Math.max(0, Math.min(255, base[0] + n));
    img.data[i * 4 + 1] = Math.max(0, Math.min(255, base[1] + n));
    img.data[i * 4 + 2] = Math.max(0, Math.min(255, base[2] + n));
    img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Radial gradient texture for light pools / glows. */
export function radialTexture(size = 128): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.4, 'rgba(255,255,255,0.35)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
