import * as THREE from 'three';
import type { GameContext } from '../core/GameContext';
import { floodLevel, inPuddle, puddleSpots, waterDrag, type Puddle } from './waterlogLogic';

const _p = new THREE.Vector3();

/**
 * Monsoon puddles (waterlogLogic): flat reflective water on the flood spots, growing with the
 * road wetness; cars that plough through throw spray and slow down. Indian cities only.
 */
export class Waterlogging {
  private spots: Puddle[];
  private meshes: THREE.Mesh[] = [];
  private mat: THREE.MeshStandardMaterial;
  private geo = new THREE.CircleGeometry(1, 28).rotateX(-Math.PI / 2);
  private level = 0;
  private splashCd = 0;
  /** the puddle we're in (counts each new one once) */
  private inside: Puddle | null = null;

  constructor(private ctx: GameContext) {
    this.spots = puddleSpots(ctx.layout.nodes, 22, ctx.theme.seed ?? 7);
    this.mat = new THREE.MeshStandardMaterial({ color: 0x3c4850, roughness: 0.04, metalness: 0.35, transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    for (const s of this.spots) {
      const m = new THREE.Mesh(this.geo, this.mat);
      m.position.set(s.x, 0.03, s.z);
      m.rotation.y = s.yaw;
      m.renderOrder = 1;
      m.visible = false;
      m.receiveShadow = true;
      ctx.scene.add(m);
      this.meshes.push(m);
    }
  }

  /** debug: flood now */
  flood(): void {
    this.ctx.env.wet = 1;
  }

  update(dt: number): void {
    const ctx = this.ctx;
    this.level = floodLevel(ctx.env.wet);
    this.splashCd = Math.max(0, this.splashCd - dt);
    if (this.level < 0.2) return;
    const v = ctx.player.mode === 'driving' ? ctx.player.vehicle : null;
    if (!v || v.cfg.heli || v.cfg.plane || v.cfg.boat) { this.inside = null; return; }
    const sp = Math.abs(v.speed);
    let now: Puddle | null = null;
    for (const s of this.spots) {
      if (!inPuddle(s, v.position.x, v.position.z, this.level)) continue;
      now = s;
      if (this.inside !== s && sp > 5) ctx.bus.emit('stat', { id: 'splashes' });
      const k = waterDrag(sp, this.level) * dt;
      if (k > 0) {
        const lv = v.body.linvel();
        v.body.setLinvel({ x: lv.x * (1 - k), y: lv.y, z: lv.z * (1 - k) }, true);
      }
      if (sp > 5 && this.splashCd <= 0) {
        this.splashCd = 0.12;
        const lv = v.body.linvel();
        ctx.effects.roadSplash(_p.set(v.position.x, 0.05, v.position.z), lv.x, lv.z, Math.min(1.4, sp / 18));
        if (Math.random() < 0.15) ctx.audio.splash(_p, 0.35);
      }
      break;
    }
    this.inside = now;
  }

  render(): void {
    const show = this.level > 0.02;
    this.mat.opacity = 0.82 * this.level;
    for (let i = 0; i < this.meshes.length; i++) {
      const m = this.meshes[i];
      m.visible = show;
      if (!show) continue;
      const s = this.spots[i];
      m.scale.set(s.r * this.level, 1, s.r * 1.6 * this.level);
    }
  }

  dispose(): void {
    for (const m of this.meshes) this.ctx.scene.remove(m);
    this.geo.dispose();
    this.mat.dispose();
  }
}
