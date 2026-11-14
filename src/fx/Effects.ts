import * as THREE from 'three';
import type { GameContext } from '../core/GameContext';

/**
 * Pooled visual effects. Everything is preallocated, so spawning never allocates.
 * - Two particle pools (additive: fire/sparks/flash, alpha: smoke/blood/dust)
 * - Tracer line pool
 * - A couple of reusable point lights for muzzle flashes and explosions
 */
const VERT = `
attribute float aSize; attribute float aAlpha; attribute vec3 aColor;
uniform float uScale;
varying float vAlpha; varying vec3 vColor;
void main(){
  vAlpha = aAlpha; vColor = aColor;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * uScale / max(0.1, -mv.z);
  gl_Position = projectionMatrix * mv;
}`;
const FRAG = `
varying float vAlpha; varying vec3 vColor; uniform float uSoft;
void main(){
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c) * 2.0;
  float a = smoothstep(1.0, uSoft, d) * vAlpha;
  if (a < 0.01) discard;
  gl_FragColor = vec4(vColor, a);
}`;

export class ParticlePool {
  readonly points: THREE.Points;
  private pos: Float32Array;
  private col: Float32Array;
  private size: Float32Array;
  private alpha: Float32Array;
  private vel: Float32Array;
  private life: Float32Array;
  private maxLife: Float32Array;
  private grow: Float32Array;
  private grav: Float32Array;
  private drag: Float32Array;
  private startAlpha: Float32Array;
  private cursor = 0;
  readonly material: THREE.ShaderMaterial;

  constructor(readonly capacity: number, additive: boolean) {
    this.pos = new Float32Array(capacity * 3);
    this.col = new Float32Array(capacity * 3);
    this.size = new Float32Array(capacity);
    this.alpha = new Float32Array(capacity);
    this.vel = new Float32Array(capacity * 3);
    this.life = new Float32Array(capacity);
    this.maxLife = new Float32Array(capacity);
    this.grow = new Float32Array(capacity);
    this.grav = new Float32Array(capacity);
    this.drag = new Float32Array(capacity);
    this.startAlpha = new Float32Array(capacity);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { uScale: { value: 400 }, uSoft: { value: additive ? 0.0 : 0.2 } },
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(g, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 5 : 4;
  }

  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, r: number, g: number, b: number, size: number, life: number, grow: number, gravity: number, drag: number, alpha = 1): void {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.capacity;
    const i3 = i * 3;
    this.pos[i3] = x; this.pos[i3 + 1] = y; this.pos[i3 + 2] = z;
    this.vel[i3] = vx; this.vel[i3 + 1] = vy; this.vel[i3 + 2] = vz;
    this.col[i3] = r; this.col[i3 + 1] = g; this.col[i3 + 2] = b;
    this.size[i] = size;
    this.life[i] = life;
    this.maxLife[i] = life;
    this.grow[i] = grow;
    this.grav[i] = gravity;
    this.drag[i] = drag;
    this.alpha[i] = alpha;
    this.startAlpha[i] = alpha;
  }

  update(dt: number): void {
    for (let i = 0; i < this.capacity; i++) {
      if (this.life[i] <= 0) {
        if (this.alpha[i] !== 0) this.alpha[i] = 0;
        continue;
      }
      this.life[i] -= dt;
      const i3 = i * 3;
      const dragK = Math.max(0, 1 - this.drag[i] * dt);
      this.vel[i3] *= dragK;
      this.vel[i3 + 1] = this.vel[i3 + 1] * dragK - this.grav[i] * dt;
      this.vel[i3 + 2] *= dragK;
      this.pos[i3] += this.vel[i3] * dt;
      this.pos[i3 + 1] += this.vel[i3 + 1] * dt;
      this.pos[i3 + 2] += this.vel[i3 + 2] * dt;
      if (this.pos[i3 + 1] < 0.02 && this.grav[i] > 0) {
        this.pos[i3 + 1] = 0.02;
        this.vel[i3 + 1] *= -0.3;
      }
      this.size[i] += this.grow[i] * dt;
      const t = Math.max(0, this.life[i] / this.maxLife[i]);
      this.alpha[i] = this.startAlpha[i] * Math.min(1, t * 2.5);
    }
    const g = this.points.geometry;
    (g.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.aColor as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
  }

  dispose(): void {
    this.points.geometry.dispose();
    this.material.dispose();
  }
}

const TRACERS = 48;
const r = Math.random;

export class Effects {
  private glow: ParticlePool;
  private puff: ParticlePool;
  private tracerPos = new Float32Array(TRACERS * 6);
  private tracerCol = new Float32Array(TRACERS * 6);
  private tracerLife = new Float32Array(TRACERS);
  private tracerBase = new Float32Array(TRACERS * 3);
  private tracerCursor = 0;
  private tracers: THREE.LineSegments;
  private lights: THREE.PointLight[] = [];
  private lightLife: number[] = [];
  private lightMax: number[] = [];
  private lightPeak: number[] = [];
  private lightCursor = 0;
  /** ground blood decals: pooled, they spread then fade */
  private pools: THREE.InstancedMesh;
  private poolGeo = new THREE.CircleGeometry(0.5, 14).rotateX(-Math.PI / 2);
  private poolMat = new THREE.MeshStandardMaterial({ color: 0x5a0606, roughness: 0.25, metalness: 0.1, transparent: true, opacity: 0.9, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  private poolData: { x: number; z: number; y: number; size: number; age: number; rot: number }[] = [];
  private poolCursor = 0;

  constructor(private ctx: GameContext) {
    this.glow = new ParticlePool(1800, true);
    this.puff = new ParticlePool(1400, false);
    ctx.scene.add(this.glow.points, this.puff.points);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.tracerPos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.tracerCol, 3).setUsage(THREE.DynamicDrawUsage));
    this.tracers = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    this.tracers.frustumCulled = false;
    ctx.scene.add(this.tracers);
    this.pools = new THREE.InstancedMesh(this.poolGeo, this.poolMat, BLOOD_POOLS);
    this.pools.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.pools.frustumCulled = false;
    this.pools.receiveShadow = true;
    this.pools.renderOrder = 1;
    for (let i = 0; i < BLOOD_POOLS; i++) {
      this.poolData.push({ x: 0, z: 0, y: 0, size: 0, age: Infinity, rot: 0 });
      this.pools.setMatrixAt(i, _zeroM);
    }
    ctx.scene.add(this.pools);
    for (let i = 0; i < 3; i++) {
      const l = new THREE.PointLight(0xffaa55, 0, 18, 1.6);
      // Lights stay in the scene at intensity 0: toggling visibility changes the
      // light count and forces every material to recompile (a frame hitch).
      ctx.scene.add(l);
      this.lights.push(l);
      this.lightLife.push(0);
      this.lightMax.push(1);
      this.lightPeak.push(0);
    }
  }

  private flashLight(p: THREE.Vector3, color: number, intensity: number, distance: number, life: number): void {
    const i = this.lightCursor;
    this.lightCursor = (this.lightCursor + 1) % this.lights.length;
    const l = this.lights[i];
    l.position.copy(p);
    l.color.setHex(color);
    l.distance = distance;
    l.intensity = intensity;
    this.lightLife[i] = life;
    this.lightMax[i] = life;
    this.lightPeak[i] = intensity;
  }

  muzzleFlash(p: THREE.Vector3, dir: THREE.Vector3): void {
    for (let k = 0; k < 6; k++) {
      const s = 2 + r() * 6;
      this.glow.emit(p.x, p.y, p.z, dir.x * s + (r() - 0.5), dir.y * s + (r() - 0.5), dir.z * s + (r() - 0.5), 1, 0.75, 0.35, 0.25 + r() * 0.2, 0.05 + r() * 0.03, -2, 0, 0);
    }
    this.flashLight(p, 0xffc070, 6, 10, 0.06);
  }

  tracer(from: THREE.Vector3, to: THREE.Vector3, color = 0xffd890): void {
    const i = this.tracerCursor;
    this.tracerCursor = (this.tracerCursor + 1) % TRACERS;
    const o = i * 6;
    this.tracerPos[o] = from.x; this.tracerPos[o + 1] = from.y; this.tracerPos[o + 2] = from.z;
    this.tracerPos[o + 3] = to.x; this.tracerPos[o + 4] = to.y; this.tracerPos[o + 5] = to.z;
    const c = _col.setHex(color);
    this.tracerBase[i * 3] = c.r; this.tracerBase[i * 3 + 1] = c.g; this.tracerBase[i * 3 + 2] = c.b;
    this.tracerLife[i] = 0.07;
  }

  sparks(p: THREE.Vector3, count = 8): void {
    for (let k = 0; k < count; k++) {
      this.glow.emit(p.x, p.y, p.z, (r() - 0.5) * 8, r() * 5, (r() - 0.5) * 8, 1, 0.8, 0.4, 0.06 + r() * 0.06, 0.25 + r() * 0.3, 0, 12, 1);
    }
  }

  /** A window shattering: little pale-blue glints spraying out and dropping. */
  glass(p: THREE.Vector3, dir: THREE.Vector3): void {
    for (let k = 0; k < 22; k++) {
      this.glow.emit(p.x, p.y, p.z, dir.x * 2.5 + (r() - 0.5) * 4, 1 + r() * 2.5, dir.z * 2.5 + (r() - 0.5) * 4, 0.75, 0.9, 1, 0.035 + r() * 0.04, 0.5 + r() * 0.5, 0, 12, 0.3, 1);
    }
  }

  /** Bullet impact on a surface */
  impact(p: THREE.Vector3, normal: THREE.Vector3): void {
    for (let k = 0; k < 5; k++) {
      this.glow.emit(p.x, p.y, p.z, normal.x * 3 + (r() - 0.5) * 4, normal.y * 3 + r() * 3, normal.z * 3 + (r() - 0.5) * 4, 1, 0.85, 0.5, 0.05, 0.2 + r() * 0.15, 0, 14, 1);
    }
    for (let k = 0; k < 3; k++) {
      this.puff.emit(p.x, p.y, p.z, normal.x * 1.2 + (r() - 0.5) * 0.6, normal.y + r() * 0.6, normal.z * 1.2 + (r() - 0.5) * 0.6, 0.6, 0.58, 0.55, 0.25, 0.5 + r() * 0.4, 1.2, -0.2, 2, 0.6);
    }
  }

  /** A pool of blood on the ground that spreads to `size` metres over a second or two. */
  bloodPool(x: number, y: number, z: number, size: number): void {
    const d = this.poolData[this.poolCursor];
    this.poolCursor = (this.poolCursor + 1) % BLOOD_POOLS;
    d.x = x; d.y = y + 0.025 + this.poolCursor * 0.0004; d.z = z; d.size = size; d.age = 0; d.rot = r() * Math.PI * 2;
  }

  /** Heavier spray for vehicle impacts. */
  bloodBurst(p: THREE.Vector3, dir: THREE.Vector3, strength: number): void {
    const n = Math.min(40, 10 + Math.floor(strength * 20));
    for (let k = 0; k < n; k++) {
      const s = 1 + r() * 3 * strength;
      this.puff.emit(p.x, p.y, p.z, dir.x * s + (r() - 0.5) * 3, 0.5 + r() * 3, dir.z * s + (r() - 0.5) * 3, 0.5, 0.02, 0.02, 0.08 + r() * 0.14, 0.5 + r() * 0.5, 0.1, 12, 0.8, 0.95);
    }
  }

  blood(p: THREE.Vector3, dir: THREE.Vector3): void {
    for (let k = 0; k < 10; k++) {
      this.puff.emit(p.x, p.y, p.z, dir.x * 2 + (r() - 0.5) * 2, r() * 2, dir.z * 2 + (r() - 0.5) * 2, 0.55, 0.03, 0.03, 0.1 + r() * 0.12, 0.4 + r() * 0.4, 0.2, 9, 1, 0.95);
    }
  }

  smoke(p: THREE.Vector3, intensity: number, dark: boolean): void {
    const c = dark ? 0.12 : 0.55;
    this.puff.emit(p.x + (r() - 0.5) * 0.4, p.y, p.z + (r() - 0.5) * 0.4, (r() - 0.5) * 0.6, 1.4 + r() * 1.2, (r() - 0.5) * 0.6, c, c, c * 1.05, 0.5 + intensity * 0.4, 1.6 + r() * 1.2, 1.4 + intensity, -0.3, 0.5, 0.35 + intensity * 0.35);
  }

  fire(p: THREE.Vector3, intensity: number): void {
    for (let k = 0; k < 2; k++) {
      this.glow.emit(p.x + (r() - 0.5) * 0.8, p.y, p.z + (r() - 0.5) * 0.8, (r() - 0.5) * 0.6, 1.5 + r() * 2, (r() - 0.5) * 0.6, 1, 0.45 + r() * 0.2, 0.1, 0.5 * intensity + r() * 0.3, 0.35 + r() * 0.25, -0.6, -1, 1, 0.9);
    }
  }

  explosion(p: THREE.Vector3, radius: number): void {
    const s = radius / 8;
    for (let k = 0; k < 70; k++) {
      const a = r() * Math.PI * 2, e = r() * Math.PI * 0.5, sp = (4 + r() * 10) * s;
      this.glow.emit(p.x, p.y + 0.5, p.z, Math.cos(a) * Math.cos(e) * sp, Math.sin(e) * sp + 2, Math.sin(a) * Math.cos(e) * sp, 1, 0.5 + r() * 0.3, 0.12, (1 + r() * 1.5) * s, 0.5 + r() * 0.5, 1.5, -1.5, 3, 1);
    }
    for (let k = 0; k < 40; k++) {
      this.glow.emit(p.x, p.y + 0.5, p.z, (r() - 0.5) * 30, r() * 18, (r() - 0.5) * 30, 1, 0.8, 0.4, 0.08, 0.6 + r() * 0.8, 0, 14, 0.5, 1);
    }
    for (let k = 0; k < 40; k++) {
      this.puff.emit(p.x + (r() - 0.5) * 2, p.y + 1 + r() * 2, p.z + (r() - 0.5) * 2, (r() - 0.5) * 5, 2 + r() * 4, (r() - 0.5) * 5, 0.1, 0.09, 0.09, (1.5 + r()) * s, 2.5 + r() * 2, 2.2, -0.4, 1.2, 0.85);
    }
    this.flashLight(_tmp.copy(p).setY(p.y + 2), 0xff8a3a, 60, 40 * s, 0.6);
  }

  /** One burst of a broken hydrant's fountain (call every frame while it gushes). */
  water(p: THREE.Vector3, strength = 1): void {
    // a narrow jet of droplets (small, bright, no growth) that arcs back down
    for (let k = 0; k < 6; k++) {
      const up = (8.5 + r() * 2.5) * strength;
      this.puff.emit(p.x + (r() - 0.5) * 0.1, p.y, p.z + (r() - 0.5) * 0.1, (r() - 0.5) * 1.3, up, (r() - 0.5) * 1.3, 0.92, 0.97, 1.15, 0.07 + r() * 0.07, 1.3 + r() * 0.4, 0.15, 9.8, 0.05, 0.85);
    }
    // a little spray mist where it lands
    if (r() < 0.35) this.puff.emit(p.x + (r() - 0.5) * 2, p.y - 0.35, p.z + (r() - 0.5) * 2, (r() - 0.5) * 1.5, 0.3, (r() - 0.5) * 1.5, 0.9, 0.95, 1, 0.35, 0.9, 1.2, 0, 1.5, 0.18);
  }

  /** A car ploughing through a road puddle: sheets of spray thrown out to both sides. */
  roadSplash(p: THREE.Vector3, vx: number, vz: number, strength = 1): void {
    const sp = Math.hypot(vx, vz) || 1;
    const sx = -vz / sp, sz = vx / sp; // sideways
    for (let k = 0; k < 14; k++) {
      const side = k % 2 ? 1 : -1;
      const out = (2 + r() * 3) * strength;
      this.puff.emit(p.x + sx * side * 0.9, p.y + 0.1, p.z + sz * side * 0.9, sx * side * out + vx * 0.25, (2.5 + r() * 3) * strength, sz * side * out + vz * 0.25, 0.9, 0.95, 1.05, 0.1 + r() * 0.1, 0.7 + r() * 0.4, 0.3, 9.8, 0.2, 0.8);
    }
  }

  /** Something big hitting the water: a crown of spray and a white foam ring. */
  splash(p: THREE.Vector3, strength = 1): void {
    const n = Math.round(18 + 30 * strength);
    for (let k = 0; k < n; k++) {
      const a = r() * Math.PI * 2, sp = (1.5 + r() * 3.5) * strength;
      this.puff.emit(p.x + Math.cos(a) * 0.8, -0.5, p.z + Math.sin(a) * 0.8, Math.cos(a) * sp, (4 + r() * 6) * strength, Math.sin(a) * sp, 0.9, 0.95, 1.05, 0.12 + r() * 0.12, 1 + r() * 0.5, 0.4, 9.8, 0.1, 0.9);
    }
    for (let k = 0; k < 10; k++) {
      const a = r() * Math.PI * 2;
      this.puff.emit(p.x + Math.cos(a) * 1.5, -0.55, p.z + Math.sin(a) * 1.5, Math.cos(a) * 1.5, 0.2, Math.sin(a) * 1.5, 0.95, 0.97, 1, 0.8 + r() * 0.6, 1.6, 1.4, 0, 1.2, 0.35 * strength);
    }
  }

  /** Fire hose: a stream of water from `p` toward (dx, dz), arcing down over `reach` (0..1). */
  hose(p: THREE.Vector3, dx: number, dz: number, reach = 1): void {
    for (let k = 0; k < 6; k++) {
      const sp = (9 + r() * 3) * (0.6 + reach * 0.5);
      this.puff.emit(p.x, p.y, p.z, dx * sp + (r() - 0.5) * 0.6, 3 + r() * 1.2, dz * sp + (r() - 0.5) * 0.6, 0.9, 0.96, 1.1, 0.045 + r() * 0.035, 1.1 + r() * 0.3, 0.1, 9.8, 0.05, 0.8);
    }
    if (r() < 0.3) this.puff.emit(p.x + dx * 9 * reach, 0.4, p.z + dz * 9 * reach, (r() - 0.5) * 2, 0.6, (r() - 0.5) * 2, 0.9, 0.95, 1, 0.6, 1.2, 1.5, 0, 1.4, 0.2);
  }

  /** Medic: a soft green sparkle rising around a revived / healed person. */
  heal(p: THREE.Vector3): void {
    for (let k = 0; k < 14; k++) {
      const a = r() * Math.PI * 2;
      this.glow.emit(p.x + Math.cos(a) * 0.5, p.y - 0.6 + r() * 0.6, p.z + Math.sin(a) * 0.5, Math.cos(a) * 0.3, 1.2 + r() * 1.2, Math.sin(a) * 0.3, 0.35, 1, 0.5, 0.12 + r() * 0.08, 0.9 + r() * 0.5, -0.5, -0.5, 0.5, 1);
    }
  }

  /** Boat wake: foam on the surface plus a little spray, pushed outward by (vx, vz). */
  wake(p: THREE.Vector3, vx: number, vz: number, strength = 1): void {
    const s = Math.min(1.5, strength);
    this.puff.emit(p.x + (r() - 0.5) * 0.4, p.y, p.z + (r() - 0.5) * 0.4, vx * 0.5, 0.02, vz * 0.5, 0.95, 0.97, 1, 0.18 + 0.14 * s, 1.8, 0.7, 0, 0.8, 0.14 + 0.1 * s);
    if (s > 0.3) {
      for (let k = 0; k < 2; k++) {
        this.puff.emit(p.x, p.y + 0.1, p.z, vx + (r() - 0.5), (1.5 + r() * 2) * s, vz + (r() - 0.5), 0.92, 0.96, 1.05, 0.08 + r() * 0.06, 0.7 + r() * 0.3, 0.3, 9.8, 0.1, 0.8);
      }
    }
  }

  dust(p: THREE.Vector3): void {
    this.puff.emit(p.x, p.y + 0.05, p.z, (r() - 0.5) * 0.8, 0.3 + r() * 0.4, (r() - 0.5) * 0.8, 0.45, 0.42, 0.38, 0.3, 0.7, 1.5, 0, 2, 0.25);
  }

  /** per-frame visual update */
  render(dt: number): void {
    const cam = this.ctx.camera;
    const h = this.ctx.renderer.getDrawingBufferSize(_size).y;
    const scale = h / (2 * Math.tan((cam.fov * Math.PI) / 360));
    this.glow.material.uniforms.uScale.value = scale;
    this.puff.material.uniforms.uScale.value = scale;
    this.glow.update(dt);
    this.puff.update(dt);
    for (let i = 0; i < TRACERS; i++) {
      const o = i * 6;
      if (this.tracerLife[i] > 0) {
        this.tracerLife[i] -= dt;
        const k = Math.max(0, this.tracerLife[i] / 0.07);
        for (const off of [0, 3]) {
          this.tracerCol[o + off] = this.tracerBase[i * 3] * k * (off ? 1.2 : 0.2);
          this.tracerCol[o + off + 1] = this.tracerBase[i * 3 + 1] * k * (off ? 1.2 : 0.2);
          this.tracerCol[o + off + 2] = this.tracerBase[i * 3 + 2] * k * (off ? 1.2 : 0.2);
        }
      } else if (this.tracerCol[o] !== 0 || this.tracerCol[o + 3] !== 0) {
        this.tracerCol.fill(0, o, o + 6);
      }
    }
    (this.tracers.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.tracers.geometry.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    for (let i = 0; i < BLOOD_POOLS; i++) {
      const d = this.poolData[i];
      if (d.age === Infinity) continue;
      d.age += dt;
      if (d.age > POOL_LIFE) {
        d.age = Infinity;
        this.pools.setMatrixAt(i, _zeroM);
        continue;
      }
      // spread quickly, then slowly; shrink away at the end of its life
      const grow = 1 - Math.exp(-d.age * 1.6);
      const fade = d.age > POOL_LIFE - 4 ? (POOL_LIFE - d.age) / 4 : 1;
      const s = Math.max(0.01, d.size * grow * fade);
      _q.setFromAxisAngle(_up, d.rot);
      this.pools.setMatrixAt(i, _m.compose(_tmp.set(d.x, d.y, d.z), _q, _sc.set(s, 1, s * 0.8)));
    }
    this.pools.instanceMatrix.needsUpdate = true;
    for (let i = 0; i < this.lights.length; i++) {
      if (this.lightLife[i] <= 0) {
        this.lights[i].intensity = 0;
        continue;
      }
      this.lightLife[i] -= dt;
      this.lights[i].intensity = this.lightPeak[i] * Math.max(0, this.lightLife[i] / this.lightMax[i]);
    }
  }

  dispose(): void {
    this.glow.dispose();
    this.puff.dispose();
    this.tracers.geometry.dispose();
    (this.tracers.material as THREE.Material).dispose();
    for (const l of this.lights) this.ctx.scene.remove(l);
    this.ctx.scene.remove(this.pools);
    this.pools.dispose();
    this.poolGeo.dispose();
    this.poolMat.dispose();
  }
}

const BLOOD_POOLS = 32;
const POOL_LIFE = 70;
const _zeroM = new THREE.Matrix4().makeScale(0, 0, 0);
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _up = new THREE.Vector3(0, 1, 0);
const _sc = new THREE.Vector3();

const _col = new THREE.Color();
const _tmp = new THREE.Vector3();
const _size = new THREE.Vector2();
