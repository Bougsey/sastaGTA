import { shadowOnlyPass } from './chunks';
import { photoSky } from './skyLogic';
import * as THREE from 'three';
import { lookOf, type StreetLook } from './india/streetLook';
import { FLASH_TIME, flashAt, strikeChance, thunderFor } from './stormLogic';
import type { GameContext } from '../core/GameContext';
import { buildingUniforms } from './materials';
import { headlightMaterial } from '../vehicles/VehicleMesh';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';

export type Weather = 'clear' | 'rain' | 'fog';

interface Key {
  h: number;
  top: number;
  horizon: number;
  sun: number;
  sunI: number;
  hemiI: number;
  fog: number;
}

// Sky/lighting keyframes across the day (hours)
const KEYS: Key[] = [
  { h: 0, top: 0x050a1c, horizon: 0x131e3a, sun: 0x9fb0e0, sunI: 0.45, hemiI: 0.55, fog: 0x0e1830 },
  { h: 5, top: 0x070d22, horizon: 0x1c2648, sun: 0x9fb0e0, sunI: 0.45, hemiI: 0.55, fog: 0x161f3a },
  { h: 6.3, top: 0x2a3e6e, horizon: 0xf0905a, sun: 0xffa060, sunI: 0.9, hemiI: 0.45, fog: 0xc08a70 },
  { h: 8, top: 0x3d78c8, horizon: 0xbcd4ea, sun: 0xfff0d8, sunI: 2.4, hemiI: 1.4, fog: 0xb8cce0 },
  { h: 12, top: 0x2f6fd0, horizon: 0xb6d2ee, sun: 0xffffff, sunI: 3.0, hemiI: 1.6, fog: 0xb4cce6 },
  { h: 16.5, top: 0x3a70c0, horizon: 0xc8d4e0, sun: 0xfff0d0, sunI: 2.5, hemiI: 1.4, fog: 0xbcc8d8 },
  { h: 18.4, top: 0x34386e, horizon: 0xff7a48, sun: 0xff8040, sunI: 1.1, hemiI: 0.45, fog: 0xc07058 },
  { h: 19.6, top: 0x0c1230, horizon: 0x3a2a50, sun: 0x9fb0e0, sunI: 0.45, hemiI: 0.5, fog: 0x2a2240 },
  { h: 24, top: 0x050a1c, horizon: 0x131e3a, sun: 0x9fb0e0, sunI: 0.45, hemiI: 0.55, fog: 0x0e1830 },
];

const _a = new THREE.Color();
const _b = new THREE.Color();
const _rainGrey = new THREE.Color(0x56606c);
const _fogGrey = new THREE.Color(0x9aa3ab);

function sample(h: number, field: 'top' | 'horizon' | 'sun' | 'fog', out: THREE.Color): THREE.Color;
function sample(h: number, field: 'sunI' | 'hemiI'): number;
function sample(h: number, field: keyof Key, out?: THREE.Color): THREE.Color | number {
  let i = 0;
  while (i < KEYS.length - 2 && KEYS[i + 1].h <= h) i++;
  const k0 = KEYS[i], k1 = KEYS[i + 1];
  const t = Math.min(1, Math.max(0, (h - k0.h) / (k1.h - k0.h)));
  if (field === 'sunI' || field === 'hemiI') return k0[field] + (k1[field] - k0[field]) * t;
  return out!.setHex(k0[field] as number).lerp(_b.setHex(k1[field] as number), t);
}

const SKY_VERT = `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * p; gl_Position.z = gl_Position.w; }`;
const SKY_FRAG = `
uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uSunDir; uniform vec3 uSunColor; uniform float uNight; uniform float uCloud;
varying vec3 vDir;
float hash(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,37.719))) * 43758.5453); }
void main(){
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 col = mix(uHorizon, uTop, pow(clamp(h, 0.0, 1.0), 0.55));
  col = mix(col, uHorizon * 0.55, clamp(-h * 4.0, 0.0, 1.0));
  float s = max(dot(d, uSunDir), 0.0);
  col += uSunColor * (pow(s, 900.0) * 6.0 + pow(s, 12.0) * 0.25) * (1.0 - uCloud * 0.85);
  // moon opposite the sun
  float m = max(dot(d, -uSunDir), 0.0);
  col += vec3(0.8, 0.85, 1.0) * pow(m, 1400.0) * 3.0 * uNight;
  vec3 sp = floor(d * 380.0);
  float star = step(0.9975, hash(sp)) * uNight * clamp(h * 3.0, 0.0, 1.0) * (1.0 - uCloud);
  col += vec3(star);
  gl_FragColor = vec4(col, 1.0);
  // convert for the screen when drawn straight to it (Low quality has no composer): without this
  // the sky came out as raw linear values, far too dark
  #include <colorspace_fragment>
}`;

export class Environment {
  timeOfDay = 13;
  weather: Weather = 'clear';
  rain = 0;
  fogAmount = 0;
  wet = 0;
  night = 0;
  readonly sun: THREE.DirectionalLight;
  readonly hemi: THREE.HemisphereLight;
  readonly fog: THREE.Fog;
  private sky: THREE.Mesh;
  private skyMat: THREE.ShaderMaterial;
  private rainLines: THREE.LineSegments;
  private rainPos: Float32Array;
  private rainVel: Float32Array;
  private envScene = new THREE.Scene();
  private pmrem: THREE.PMREMGenerator | null = null;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private envTimer = 0;
  /** photographed sky (CC0 HDRI) blended over the procedural sky by day: real clouds + reflections */
  private hdrMat: THREE.MeshBasicMaterial | null = null;
  private hdrTex: THREE.DataTexture | null = null;
  private hdrMeshes: THREE.Mesh[] = [];
  private weatherTimer = 150;
  private sunDir = new THREE.Vector3();
  private readonly RAIN_COUNT = 2200;
  /** One real light for the player's car headlights (always in the scene; intensity 0 by day). */
  private headlight = new THREE.SpotLight(0xfff0d0, 0, 60, 0.55, 0.5, 1.2);

  /** set once per launch from assetTier() */
  static hdrSky = true;

  constructor(private ctx: GameContext) {
    this.look = lookOf(ctx.theme);
    const scene = ctx.scene;
    this.sun = new THREE.DirectionalLight(0xffffff, 3);
    this.sun.castShadow = ctx.quality.shadows;
    if (ctx.quality.shadows) shadowOnlyPass(ctx.scene, this.sun.shadow);
    const sm = ctx.quality.shadowMapSize;
    this.sun.shadow.mapSize.set(sm, sm);
    const sc = this.sun.shadow.camera;
    sc.left = -70; sc.right = 70; sc.top = 70; sc.bottom = -70; sc.near = 1; sc.far = 400;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.04;
    scene.add(this.sun, this.sun.target);
    this.hemi = new THREE.HemisphereLight(0xbfd8ff, 0x7a705e, 0.8);
    scene.add(this.hemi);
    scene.add(this.headlight, this.headlight.target);
    this.fog = new THREE.Fog(0xb4cce6, 60, ctx.quality.drawDistance);
    scene.fog = this.fog;

    this.skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      uniforms: {
        uTop: { value: new THREE.Color() },
        uHorizon: { value: new THREE.Color() },
        uSunDir: { value: new THREE.Vector3(0, 1, 0) },
        uSunColor: { value: new THREE.Color() },
        uNight: { value: 0 },
        uCloud: { value: 0 },
      },
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 16), this.skyMat);
    this.sky.renderOrder = -10;
    this.sky.frustumCulled = false;
    scene.add(this.sky);
    // Separate scene with the same sky material, used to bake the reflection environment.
    this.envScene.add(new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), this.skyMat));
    if (ctx.quality.envReflections) this.pmrem = new THREE.PMREMGenerator(ctx.renderer);
    // the photographic sky is skipped on light devices / slow connections (procedural sky only)
    if (Environment.hdrSky) new RGBELoader().load(`${import.meta.env.BASE_URL}textures/sky_1k.hdr`, (tex) => {
      if (this.disposed) {
        tex.dispose();
        return;
      }
      tex.mapping = THREE.EquirectangularReflectionMapping;
      this.hdrTex = tex;
      this.hdrMat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, depthWrite: false, fog: false, transparent: true, opacity: 0 });
      this.hdrMat.color.setScalar(0.62);
      // drawn just inside the procedural sky dome, and in the reflection-bake scene
      const big = new THREE.Mesh(new THREE.SphereGeometry(880, 48, 24), this.hdrMat);
      big.renderOrder = -9;
      big.frustumCulled = false;
      const small = new THREE.Mesh(new THREE.SphereGeometry(90, 32, 16), this.hdrMat);
      scene.add(big);
      this.envScene.add(small);
      this.hdrMeshes.push(big, small);
      this.envTimer = 0; // re-bake reflections with the real sky right away
    });

    // Rain streaks: line segments recycled in a box around the camera
    this.rainPos = new Float32Array(this.RAIN_COUNT * 6);
    this.rainVel = new Float32Array(this.RAIN_COUNT);
    for (let i = 0; i < this.RAIN_COUNT; i++) this.resetDrop(i, true, ctx.camera.position);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.rainPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.rainLines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xaab8cc, transparent: true, opacity: 0, depthWrite: false }));
    this.rainLines.frustumCulled = false;
    scene.add(this.rainLines);
  }

  private resetDrop(i: number, anywhere: boolean, c: THREE.Vector3): void {
    const x = c.x + (Math.random() - 0.5) * 60;
    const z = c.z + (Math.random() - 0.5) * 60;
    const y = anywhere ? c.y + (Math.random() - 0.3) * 40 : c.y + 20 + Math.random() * 10;
    const o = i * 6;
    this.rainPos[o] = x; this.rainPos[o + 1] = y; this.rainPos[o + 2] = z;
    this.rainPos[o + 3] = x + 0.08; this.rainPos[o + 4] = y + 0.9; this.rainPos[o + 5] = z + 0.05;
    this.rainVel[i] = 22 + Math.random() * 8;
  }

  setWeather(w: Weather): void {
    this.weather = w;
  }

  /** Game-logic tick: time + weather targets (fixed step). */
  update(dt: number): void {
    const s = this.ctx.settings;
    if (!this.ctx.debug.freezeTime) this.timeOfDay = (this.timeOfDay + (dt * s.timeScale) / 60) % 24;
    if (s.weather !== 'auto') this.weather = s.weather;
    else {
      this.weatherTimer -= dt;
      if (this.weatherTimer <= 0) {
        this.weatherTimer = 120 + Math.random() * 180;
        const r = Math.random();
        this.weather = r < 0.55 ? 'clear' : r < 0.82 ? 'rain' : 'fog';
      }
    }
    const tr = this.weather === 'rain' ? 1 : 0;
    const tf = this.weather === 'fog' ? 1 : this.weather === 'rain' ? 0.35 : 0;
    const k = Math.min(1, dt * 0.25);
    this.rain += (tr - this.rain) * k;
    this.fogAmount += (tf - this.fogAmount) * k;
    // Roads get wet quickly in rain and dry slowly
    if (this.rain > 0.3) this.wet = Math.min(1, this.wet + dt * 0.12 * this.rain);
    else this.wet = Math.max(0, this.wet - dt * 0.015);
  }

  /** Visual update (per frame): lights, sky, fog, rain, material params. */
  /** lightning (stormLogic): seconds into the current flash (-1 = none) and the pending thunder */
  private flashT = -1;
  private thunderIn = -1;
  private thunderGain = 0;
  /** debug: force a strike */
  strike(): void {
    this.flashT = 0;
    const th = thunderFor(Math.random());
    this.thunderIn = th.delay;
    this.thunderGain = th.gain;
  }

  render(dt: number, focus: THREE.Vector3): void {
    const h = this.timeOfDay;
    const ctx = this.ctx;
    // Sun path: rises at 6, sets at 18-19
    const ang = ((h - 6) / 13) * Math.PI;
    this.sunDir.set(Math.cos(ang) * 0.75, Math.sin(ang), 0.45).normalize();
    const below = this.sunDir.y < 0;
    // When the sun is down, the directional light becomes the moon
    const lightDir = below ? _moonDir.copy(this.sunDir).negate() : this.sunDir;
    if (lightDir.y < 0.15) lightDir.y = 0.15;
    lightDir.normalize();
    this.night = Math.min(1, Math.max(0, (0.12 - this.sunDir.y) / 0.25));
    const cloud = Math.max(this.rain, this.fogAmount * 0.8);

    sample(h, 'top', this.skyMat.uniforms.uTop.value as THREE.Color).lerp(_rainGrey, cloud * 0.7 * (1 - this.night * 0.7));
    sample(h, 'horizon', this.skyMat.uniforms.uHorizon.value as THREE.Color).lerp(_fogGrey, cloud * 0.6 * (1 - this.night * 0.8));
    sample(h, 'sun', this.skyMat.uniforms.uSunColor.value as THREE.Color);
    // the city's own air: sea haze and dust in Mayanagri, a softer light in Udyana Nagara
    const haze = this.look.haze;
    let hazeLight = 0;
    const hz = haze ? haze.amount * Math.max(0, 1 - this.night * 1.4) * (1 - cloud * 0.7) : 0;
    if (haze) {
      (this.skyMat.uniforms.uTop.value as THREE.Color).lerp(_a.setHex(haze.top), hz);
      (this.skyMat.uniforms.uHorizon.value as THREE.Color).lerp(_a.setHex(haze.horizon), hz);
      hazeLight = hz;
    }
    (this.skyMat.uniforms.uSunDir.value as THREE.Vector3).copy(this.sunDir);
    this.skyMat.uniforms.uNight.value = this.night;
    this.skyMat.uniforms.uCloud.value = cloud;

    sample(h, 'sun', this.sun.color);
    this.sun.intensity = sample(h, 'sunI') * (1 - cloud * 0.65);
    this.hemi.intensity = sample(h, 'hemiI') * (1 - cloud * 0.25) + 0.05;
    // no reflection environment on Low: make up its bounce light, or shaded walls go black
    if (!this.pmrem) this.hemi.intensity *= 1 + 0.55 * (1 - this.night);
    // thunderstorm: lightning lights everything for a moment, thunder follows
    if (dt > 0 && !this.ctx.interiors?.inside && Math.random() < strikeChance(this.rain, dt)) this.strike();
    if (this.flashT >= 0) {
      const f = flashAt(this.flashT);
      this.hemi.intensity += f * 4.5;
      (this.skyMat.uniforms.uTop.value as THREE.Color).lerp(_a.setHex(0xc8d4ff), f * 0.7);
      (this.skyMat.uniforms.uHorizon.value as THREE.Color).lerp(_a.setHex(0xdde4ff), f * 0.6);
      this.flashT += dt;
      if (this.flashT > FLASH_TIME) this.flashT = -1;
    }
    if (this.thunderIn >= 0) {
      this.thunderIn -= dt;
      if (this.thunderIn < 0) this.ctx.audio?.thunder(this.thunderGain);
    }
    // dusty air scatters: softer sun, brighter shade
    this.sun.intensity *= 1 - hazeLight * 0.22;
    this.hemi.intensity *= 1 + hazeLight * 0.35;
    this.hemi.color.copy(this.skyMat.uniforms.uTop.value as THREE.Color).lerp(_a.setHex(0xffffff), 0.5);
    this.sun.position.copy(focus).addScaledVector(lightDir, 150);
    this.sun.target.position.copy(focus);
    // Snap shadow camera to texels to avoid shimmering
    this.sun.shadow.camera.updateMatrixWorld();

    sample(h, 'fog', this.fog.color).lerp(_fogGrey, cloud * 0.5 * (1 - this.night * 0.85));
    if (haze) this.fog.color.lerp(_a.setHex(haze.fog), hz);
    const dd = ctx.quality.drawDistance;
    this.fog.near = 40 * (1 - this.fogAmount * 0.85) + 5;
    this.fog.far = dd * (1 - this.fogAmount * 0.72);
    this.sky.position.copy(ctx.camera.position);

    // Night lighting on world materials
    const n = this.night;
    buildingUniforms.uNight.value = n;
    buildingUniforms.uWet.value = this.wet;
    const city = ctx.city;
    city.neonMat.color.setScalar(0.35 + n * 2.6);
    city.lampMat.color.setRGB(1, 0.89, 0.66).multiplyScalar(0.25 + n * 3.5);
    city.poolMat.opacity = n * 0.55;
    city.doorGlowMat.color.setRGB(0.4, 1, 0.8).multiplyScalar(0.8 + n * 1.5);
    headlightMaterial().emissiveIntensity = 0.4 + n * 4;
    // Wet roads: lower roughness -> environment reflections + darker albedo
    city.roadMat.roughness = 0.92 - this.wet * 0.72;
    city.roadMat.metalness = this.wet * 0.25;
    city.roadMat.color.copy(city.roadTint).multiplyScalar(1 - this.wet * 0.45);
    city.sidewalkMat.roughness = 0.95 - this.wet * 0.5;
    city.sidewalkMat.color.copy(city.sidewalkTint).multiplyScalar(1 - this.wet * 0.3);
    ctx.renderer.toneMappingExposure = 0.88 + n * 0.37; // a touch darker by day: richer colours, no chalky roads
    if (this.hdrMat) {
      // the photo sky shows by day and fades out at dusk; overcast weather hides it
      const { opacity, warm } = photoSky(this.sunDir.y, n);
      this.hdrMat.color.setRGB(0.62 * (1 + warm * 0.3), 0.62 * (1 - warm * 0.3), 0.62 * (1 - warm * 0.48));
      this.hdrMat.opacity = opacity * (1 - Math.max(this.rain, this.fogAmount) * 0.85) * (1 - hz * 0.95);
      this.hdrMeshes[0].visible = this.hdrMat.opacity > 0.01;
      this.hdrMeshes[0].position.copy(ctx.camera.position);
    }

    // Player headlights
    const pv = ctx.player.inVehicle ? ctx.player.vehicle : null;
    if (pv && !pv.exploded && n > 0.05) {
      const root = pv.parts.root;
      this.headlight.position.set(0, 0.3, pv.cfg.halfExtents[2] + 0.2).applyMatrix4(root.matrixWorld);
      this.headlight.target.position.set(0, -1.2, pv.cfg.halfExtents[2] + 14).applyMatrix4(root.matrixWorld);
      this.headlight.intensity = n * 120;
    } else this.headlight.intensity = 0;

    // Rain
    const rm = this.rainLines.material as THREE.LineBasicMaterial;
    rm.opacity = this.rain * 0.45;
    this.rainLines.visible = this.rain > 0.02;
    if (this.rainLines.visible) {
      const c = ctx.camera.position;
      const active = Math.floor(this.RAIN_COUNT * this.rain);
      for (let i = 0; i < this.RAIN_COUNT; i++) {
        const o = i * 6;
        if (i >= active) {
          this.rainPos[o + 1] = this.rainPos[o + 4] = -1000;
          continue;
        }
        const dy = this.rainVel[i] * dt;
        this.rainPos[o + 1] -= dy;
        this.rainPos[o + 4] -= dy;
        this.rainPos[o] -= dt * 1.5;
        this.rainPos[o + 3] -= dt * 1.5;
        if (this.rainPos[o + 1] < 0 || this.rainPos[o + 1] < c.y - 15 || Math.abs(this.rainPos[o] - c.x) > 30 || Math.abs(this.rainPos[o + 2] - c.z) > 30) this.resetDrop(i, false, c);
      }
      (this.rainLines.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    }

    // Re-bake the reflection environment from the sky now and then
    if (this.pmrem) {
      this.envTimer -= dt;
      if (this.envTimer <= 0) this.bakeReflections();
    }
  }

  /**
   * Also called once while loading: whether there is a reflection map decides how every
   * material's shader is built, so it has to be there before they are compiled. The sky has no
   * colours for the hour yet at that point, so loading passes 0 to bake again on the first frame.
   */
  bakeReflections(again = 3): void {
    if (!this.pmrem) return;
    this.envTimer = again;
    const rt = this.pmrem.fromScene(this.envScene, 0, 0.1, 200);
    this.envRT?.dispose();
    this.envRT = rt;
    this.ctx.scene.environment = rt.texture;
    this.ctx.scene.environmentIntensity = 0.6 + (1 - this.night) * 0.4;
  }

  private disposed = false;
  private look: StreetLook;

  dispose(): void {
    this.disposed = true;
    for (const m of this.hdrMeshes) {
      m.removeFromParent();
      m.geometry.dispose();
    }
    this.hdrMat?.dispose();
    this.hdrTex?.dispose();
    this.envRT?.dispose();
    this.pmrem?.dispose();
    this.sky.geometry.dispose();
    this.skyMat.dispose();
    this.rainLines.geometry.dispose();
    (this.rainLines.material as THREE.Material).dispose();
  }
}

const _moonDir = new THREE.Vector3();
