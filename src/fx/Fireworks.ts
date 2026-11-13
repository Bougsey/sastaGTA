import * as THREE from 'three';
import type { GameContext } from '../core/GameContext';
import { ParticlePool } from './Effects';
import { GOLD, launchRate, PALETTE, pickShell, shellSpec, starDir, type ShellKind } from './fireworkLogic';

interface Rocket { active: boolean; x: number; y: number; z: number; vx: number; vy: number; vz: number; fuse: number; kind: ShellKind; c1: number; c2: number }

const MAX_ROCKETS = 10;
const _dir: [number, number, number] = [0, 0, 0];
const _p = new THREE.Vector3();
const _size = new THREE.Vector2();

/**
 * Night fireworks over the rooftops (fireworkLogic). Purely visual + sound: an additive particle
 * pool of its own, a few rockets in flight at most, bursts that light the bloom. Rockets go up
 * 60-200 m from the camera so they read as "over there in the next district".
 */
export class Fireworks {
  private pool = new ParticlePool(2400, true);
  private rockets: Rocket[] = [];
  private acc = Math.random();
  /** seconds since anything was emitted (skip the particle update once the sky is clear) */
  private quiet = 99;
  /** debug: force a show for this many seconds */
  showFor = 0;

  constructor(private ctx: GameContext) {
    for (let i = 0; i < MAX_ROCKETS; i++) this.rockets.push({ active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, fuse: 0, kind: 'peony', c1: 0, c2: 0 });
    ctx.scene.add(this.pool.points);
  }

  private launch(): void {
    const r = this.rockets.find((k) => !k.active);
    if (!r) return;
    const cam = this.ctx.camera.position;
    const a = Math.random() * Math.PI * 2;
    const d = 60 + Math.random() * 140;
    r.active = true;
    r.x = cam.x + Math.cos(a) * d;
    r.z = cam.z + Math.sin(a) * d;
    r.y = 18 + Math.random() * 10; // off a rooftop
    r.vx = (Math.random() - 0.5) * 3;
    r.vz = (Math.random() - 0.5) * 3;
    r.vy = 30 + Math.random() * 10;
    r.fuse = 1.3 + Math.random() * 0.6;
    r.kind = pickShell(Math.random());
    r.c1 = Math.floor(Math.random() * PALETTE.length);
    r.c2 = Math.random() < 0.35 ? Math.floor(Math.random() * PALETTE.length) : r.c1;
    if (d < 120) this.ctx.audio.firework(_p.set(r.x, r.y, r.z), false);
  }

  private burst(r: Rocket): void {
    const spec = shellSpec(r.kind);
    const tilt = Math.random() * 1.2;
    const n = spec.stars;
    for (let i = 0; i < n; i++) {
      starDir(r.kind, i, n, tilt, _dir);
      const col = r.kind === 'willow' ? GOLD : PALETTE[i % 2 ? r.c1 : r.c2];
      const sp = spec.speed * (0.85 + Math.random() * 0.3);
      const life = spec.life * (0.8 + Math.random() * 0.4);
      this.pool.emit(r.x, r.y, r.z, _dir[0] * sp, _dir[1] * sp, _dir[2] * sp, col[0], col[1], col[2], spec.size, life, r.kind === 'crackle' ? -0.3 : -0.12, spec.gravity, spec.drag, 1);
    }
    // a bright core flash
    this.pool.emit(r.x, r.y, r.z, 0, 0, 0, 1, 0.9, 0.7, 2.5, 0.15, 8, 0, 0, 0.8);
    this.ctx.audio.firework(_p.set(r.x, r.y, r.z), true);
  }

  render(dt: number): void {
    const ctx = this.ctx;
    if (ctx.paused || dt <= 0) return;
    this.showFor = Math.max(0, this.showFor - dt);
    const hour = ctx.env.timeOfDay;
    const rate = this.showFor > 0 ? 1.5 : ctx.interiors.inside ? 0 : launchRate(ctx.env.night, hour, ctx.theme.country);
    this.acc += rate * dt;
    while (this.acc >= 1) {
      this.acc -= 1;
      this.launch();
    }
    for (const r of this.rockets) {
      if (!r.active) continue;
      this.quiet = 0;
      r.fuse -= dt;
      r.vy -= 9 * dt;
      r.x += r.vx * dt;
      r.y += r.vy * dt;
      r.z += r.vz * dt;
      // the rising trail
      this.pool.emit(r.x, r.y, r.z, (Math.random() - 0.5) * 0.6, -2, (Math.random() - 0.5) * 0.6, 1, 0.7, 0.35, 0.35, 0.4, -0.3, 1, 0.5, 0.7);
      if (r.fuse <= 0) {
        r.active = false;
        this.burst(r);
      }
    }
    this.quiet += dt;
    if (this.quiet > 4) return;
    // same point scale as the other effects (pixels per metre at 1 m)
    this.pool.material.uniforms.uScale.value = ctx.renderer.getDrawingBufferSize(_size).y / (2 * Math.tan((ctx.camera.fov * Math.PI) / 360));
    this.pool.update(dt);
  }

  dispose(): void {
    this.ctx.scene.remove(this.pool.points);
    this.pool.dispose();
  }
}
