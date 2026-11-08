import * as THREE from 'three';
import type { GameContext } from '../core/GameContext';
import type { Vehicle } from '../vehicles/Vehicle';
import { helipadLayout, PAD_RADIUS, type PadDef } from './helipadLogic';

/**
 * Helipads: a painted pad with an "H" at each spot from helipadLayout, and a helicopter
 * that waits on each ground pad. When yours is gone (flown off, wrecked), a new one
 * appears once you're away from the pad.
 */
export class Helipads {
  readonly pads: PadDef[];
  private group = new THREE.Group();
  private disposables: { dispose(): void }[] = [];
  private parked: (Vehicle | null)[] = [];
  private timer = 0;

  constructor(private ctx: GameContext) {
    this.pads = helipadLayout(ctx.layout);
    const tex = this.padTexture();
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2 });
    const geo = new THREE.CircleGeometry(PAD_RADIUS, 40).rotateX(-Math.PI / 2);
    this.disposables.push(tex, mat, geo);
    for (const p of this.pads) {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(p.x, p.y + 0.04, p.z);
      m.rotation.y = p.yaw;
      m.receiveShadow = true;
      this.group.add(m);
    }
    ctx.scene.add(this.group);
    this.parked = this.pads.map(() => null);
  }

  private padTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d')!;
    g.fillStyle = '#2b2f36';
    g.beginPath();
    g.arc(128, 128, 128, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#ffd23e';
    g.lineWidth = 12;
    g.beginPath();
    g.arc(128, 128, 112, 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = '#f2f2f2';
    g.font = 'bold 150px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('H', 128, 136);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  /** Fixed step: keep a helicopter waiting on each ground pad. */
  update(dt: number): void {
    this.timer -= dt;
    if (this.timer > 0) return;
    this.timer = 1;
    const ctx = this.ctx;
    const pl = ctx.player.position;
    for (let i = 0; i < this.pads.length; i++) {
      const p = this.pads[i];
      if (p.roof) continue;
      const h = this.parked[i];
      // still parked here and usable?
      if (h && !h.exploded && ctx.vehicles.list.includes(h) && Math.hypot(h.position.x - p.x, h.position.z - p.z) < PAD_RADIUS * 2) continue;
      this.parked[i] = null;
      // a fresh one, once nobody is watching the pad (and nothing is sitting on it)
      if (Math.hypot(pl.x - p.x, pl.z - p.z) < 45 && h) continue;
      if (ctx.vehicles.list.some((v) => Math.hypot(v.position.x - p.x, v.position.z - p.z) < PAD_RADIUS)) continue;
      const v = ctx.vehicles.spawn('heli', p.x, p.z, p.yaw, 0xf2f2f2);
      this.parked[i] = v;
    }
  }

  /** Minimap blips. */
  get blips(): readonly PadDef[] {
    return this.pads;
  }

  dispose(): void {
    this.ctx.scene.remove(this.group);
    for (const d of this.disposables) d.dispose();
  }
}
