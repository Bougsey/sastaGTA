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
  /**
   * 'india': lived-in facades drawn in the shader (no extra geometry): window frames, grills,
   * curtains, closed wooden shutters, AC units, laundry, damp streaks under the sills, drain
   * pipes and floor lines. `shopFront` adds rolling shutters / open shops at street level.
   */
  detail?: 'india';
  shopFront?: boolean;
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
        float bShop;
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
          bShop = 0.0;
          float roof = step(0.5, vBNormal.y);
          diffuseColor.rgb *= mix(1.0, 0.55, roof);
          ${opts.wall ? `{
            // photo texture on the wall (tinted by the building colour), not on windows or roofs
            vec3 wt = texture2D(uWallMap, vec2(horiz, vBWorld.y) / ${opts.wall.metres.toFixed(2)}).rgb;
            diffuseColor.rgb *= mix(vec3(1.0), wt * 1.9, wall * (1.0 - bWin) * ${opts.wall.strength.toFixed(2)});
          }` : ''}
          ${opts.detail === 'india' ? `{
            float y0 = step(${opts.minY.toFixed(2)}, vBWorld.y);
            float hw = bHash(id + 1.7);
            float shut = step(hw, 0.16);                                           // closed wooden shutters
            // frame around the opening, damp streak under the sill
            float frame = wall * y0 * step(0.12, f.x) * step(f.x, 0.88) * step(0.18, f.y) * step(f.y, 0.86);
            float streak = wall * y0 * step(0.2, f.x) * step(f.x, 0.8) * smoothstep(0.2, 0.0, f.y) * step(0.5, bHash(id + 5.3));
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.55, frame * (1.0 - bWin));
            diffuseColor.rgb *= 1.0 - 0.32 * streak;
            // what is in the window: dark glass, side curtains, or a closed shutter; a grill over some
            vec3 glass = vec3(0.05, 0.07, 0.1) + 0.05 * h;
            vec3 curtain = (0.25 + 0.5 * vec3(bHash(id + 2.1), bHash(id + 4.2), bHash(id + 6.3))) * 0.6;
            float side = abs(f.x - 0.5) / 0.34;
            float cur = step(0.45, hw) * step(0.5 - 0.3 * bHash(id + 9.1), side);
            vec3 shutCol = mix(vec3(0.3, 0.19, 0.1), vec3(0.1, 0.28, 0.3), step(0.5, bHash(id + 3.3))) * (0.78 + 0.22 * step(0.5, fract(f.y * 14.0)));
            float bars = max(step(0.86, fract(f.x * 7.0)), step(0.88, fract(f.y * 6.0))) * step(0.35, bHash(id + 7.7));
            vec3 win = mix(glass, curtain, cur);
            win = mix(win, vec3(0.13), bars * 0.75);
            win = mix(win, shutCol, shut);
            win = mix(win, diffuseColor.rgb * 0.5, step(abs(f.x - 0.5), 0.012) * (1.0 - shut));   // centre mullion
            diffuseColor.rgb = mix(diffuseColor.rgb, win, bWin);
            bLit *= 1.0 - shut;
            // an AC unit under some windows
            float ac = wall * y0 * step(0.8, bHash(id + 11.0)) * step(0.3, f.x) * step(f.x, 0.7) * step(0.03, f.y) * step(f.y, 0.15);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.76, 0.76, 0.72) * (0.78 + 0.22 * step(0.5, fract(f.x * 28.0))), ac);
            // washing hung out under the floor above
            float lh = bHash(id + 13.0);
            float lc = floor(f.x * 6.0 + lh * 3.0);
            float cloth = wall * y0 * step(0.68, lh) * step(0.87, f.y) * step(f.y, 0.985) * step(0.14, f.x) * step(f.x, 0.86) * step(0.32, fract(f.x * 6.0 + lh * 3.0));
            vec3 clothCol = 0.3 + 0.7 * vec3(bHash(vec2(lc, id.x) + 1.0), bHash(vec2(lc, id.y) + 2.0), bHash(vec2(lc, id.x) + 3.0));
            diffuseColor.rgb = mix(diffuseColor.rgb, clothCol, cloth);
            // floor slab line and the odd drain pipe
            diffuseColor.rgb *= 1.0 - 0.28 * wall * y0 * step(f.y, 0.035);
            float pipe = wall * step(0.55, bHash(vec2(floor(cell.x), 3.0))) * step(f.x, 0.04) * step(0.3, vBWorld.y);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.2, 0.22), pipe);
            ${opts.shopFront ? `{
              // street level: rolling shutters (some up, showing a dim shop), a painted name band above
              float gy = vBWorld.y;
              float gf = wall * step(gy, ${opts.minY.toFixed(2)}) * step(0.3, gy);
              float sxf = fract(horiz / 3.4);
              float sid = floor(horiz / 3.4) + floor(vBNormal.x * 3.0 + 7.0) * 17.0;
              float bay = gf * step(0.07, sxf) * step(sxf, 0.93);
              float band = bay * step(${(opts.minY - 0.7).toFixed(2)}, gy);
              float door = bay * (1.0 - step(${(opts.minY - 0.7).toFixed(2)}, gy));
              float open = step(0.45, bHash(vec2(sid, 1.0)));
              vec3 roll = mix(vec3(0.52, 0.54, 0.57), vec3(0.28, 0.4, 0.52), step(0.6, bHash(vec2(sid, 2.0)))) * (0.72 + 0.28 * step(0.5, fract(gy * 9.0)));
              vec3 inside = vec3(0.07, 0.055, 0.05) + vec3(0.35, 0.24, 0.1) * (0.25 + uNight) * step(gy, 2.2) * 0.4;
              diffuseColor.rgb = mix(diffuseColor.rgb, mix(roll, inside, open), door);
              vec3 sign = 0.25 + 0.6 * vec3(bHash(vec2(sid, 4.0)), bHash(vec2(sid, 5.0)), bHash(vec2(sid, 6.0)));
              diffuseColor.rgb = mix(diffuseColor.rgb, sign, band * 0.85);
              bShop = door * open;
            }` : ''}
          }` : `{
            // curtain-wall glass: tinted (blue-green / bronze / grey per building block), each pane a
            // touch different, thin mullions; slightly metallic so sky reflections take the tint
            float tb = bHash(floor(vBWorld.xz * 0.02) + 9.0);
            vec3 tint = tb < 0.5 ? vec3(0.13, 0.22, 0.27) : tb < 0.8 ? vec3(0.2, 0.17, 0.12) : vec3(0.16, 0.17, 0.19);
            vec3 pane = tint * (0.8 + 0.4 * h);
            float mull = step(abs(f.x - 0.5), 0.015);
            diffuseColor.rgb = mix(diffuseColor.rgb, mix(pane, diffuseColor.rgb * 0.6, mull), bWin);
          }`}
          // subtle vertical grime gradient near the ground
          diffuseColor.rgb *= mix(0.8, 1.0, clamp(vBWorld.y / 6.0, 0.0, 1.0));
        }`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, ${opts.detail === 'india' ? '0.08' : '0.12'}, bWin);
        roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.5, uWet * (1.0 - bWin));`,
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `#include <metalnessmap_fragment>
        ${opts.detail === 'india' ? '' : 'metalnessFactor = mix(metalnessFactor, 0.6, bWin);'}`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        {
          float hc = bHash(floor(vBWorld.xy * 0.37) + 3.1);
          vec3 warm = mix(vec3(1.0, 0.78, 0.45), vec3(0.7, 0.85, 1.0), step(0.7, hc));
          totalEmissiveRadiance += bLit * warm * (0.06 + uNight * 0.75);
          totalEmissiveRadiance += bShop * vec3(1.0, 0.8, 0.5) * uNight * 0.35;
        }`,
      );
  };
  mat.customProgramCacheKey = () => `bld2-${opts.winW}-${opts.winH}-${opts.litChance}-${opts.minY}-${opts.wall ? opts.wall.metres : 0}-${opts.detail ?? ''}-${opts.shopFront ? 1 : 0}`;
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
