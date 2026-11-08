import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { GameContext } from '../core/GameContext';
import { G, groups } from '../core/Physics';
import { clearWanted } from '../ai/wanted';
import { CIVILIAN_COLORS } from '../vehicles/configs';
import { canRespray, garageLayout, GARAGE_HALF, inGarage, resprayPrice, RESPRAY_COOLDOWN, type GarageDef, type ResprayResult } from './resprayLogic';

const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();

/**
 * Respray garages ("Spray & Go"): drive in out of sight to clear the wanted level, fix
 * the car and get new paint. Static walls and roof with colliders, a glowing floor pad,
 * and minimap blips.
 */
export class Respray {
  readonly defs: GarageDef[];
  readonly blips: { x: number; z: number }[];
  private group = new THREE.Group();
  private colliders: RAPIER.Collider[] = [];
  private disposables: { dispose(): void }[] = [];
  private padMat: THREE.MeshBasicMaterial;
  private cooldown = 0;
  /** seconds until the respray happens (screen is fading to black) */
  private pending = -1;
  private hinted: ResprayResult | null = null;
  private time = 0;

  constructor(private ctx: GameContext) {
    this.defs = garageLayout(ctx.layout);
    this.blips = this.defs.map((g) => ({ x: g.x, z: g.z }));
    const { R, world } = ctx.physics;
    const box = new THREE.BoxGeometry(1, 1, 1);
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x8a8f96, roughness: 0.85 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x3a3f46, roughness: 0.7, metalness: 0.3 });
    this.padMat = new THREE.MeshBasicMaterial({ color: 0x38ff8a, transparent: true, opacity: 0.35, depthWrite: false });
    const sign = this.signTexture();
    const signMat = new THREE.MeshStandardMaterial({ map: sign, emissive: 0xffffff, emissiveMap: sign, emissiveIntensity: 0.9 });
    this.disposables.push(box, wallMat, roofMat, this.padMat, sign, signMat);
    const { w, h, d } = GARAGE_HALF;
    const t = 0.25; // wall half-thickness
    const sg = groups(G.STATIC, G.ALL);
    for (const g of this.defs) {
      const root = new THREE.Group();
      root.position.set(g.x, 0, g.z);
      root.rotation.y = g.yaw;
      // local frame: +z = toward the open side, x = across
      const parts: [number, number, number, number, number, number, THREE.Material][] = [
        [0, h, -d - t, w + t * 2, h, t, wallMat], // back wall
        [w + t, h, 0, t, h, d + t, wallMat], // side walls
        [-w - t, h, 0, t, h, d + t, wallMat],
        [0, h * 2 + t, 0, w + t * 2, t, d + t, roofMat], // roof
        [0, h * 2 - 0.5, d + t, w + t * 2, 0.5, t * 0.6, signMat], // sign over the door
      ];
      _q.setFromEuler(_e.set(0, g.yaw, 0));
      for (const [x, y, z, hx, hy, hz, mat] of parts) {
        const m = new THREE.Mesh(box, mat);
        m.position.set(x, y, z);
        m.scale.set(hx * 2, hy * 2, hz * 2);
        m.castShadow = true;
        m.receiveShadow = true;
        root.add(m);
        if (mat === signMat) continue;
        _p.set(x, y, z).applyQuaternion(_q);
        this.colliders.push(world.createCollider(
          R.ColliderDesc.cuboid(hx, hy, hz).setTranslation(g.x + _p.x, _p.y, g.z + _p.z).setRotation({ x: _q.x, y: _q.y, z: _q.z, w: _q.w }).setCollisionGroups(sg).setFriction(0.9),
        ));
      }
      const pad = new THREE.Mesh(box, this.padMat);
      pad.scale.set(w * 1.6, 0.02, d * 1.6);
      pad.position.set(0, 0.03, 0);
      root.add(pad);
      this.group.add(root);
    }
    ctx.scene.add(this.group);
  }

  private signTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 48;
    const g = c.getContext('2d')!;
    g.fillStyle = '#121a22';
    g.fillRect(0, 0, 256, 48);
    g.fillStyle = '#38ff8a';
    g.font = 'bold 30px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('SPRAY & GO', 128, 25);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  /** Fixed step. */
  update(dt: number): void {
    const ctx = this.ctx;
    this.cooldown = Math.max(0, this.cooldown - dt);
    const p = ctx.player;
    const v = p.mode === 'driving' ? p.vehicle : null;
    if (this.pending >= 0) {
      this.pending -= dt;
      if (this.pending < 0 && v) this.apply(v);
      return;
    }
    const inside = v ? this.defs.some((g) => inGarage(g, v.position.x, v.position.z)) : false;
    if (!v || !inside) {
      this.hinted = null;
      return;
    }
    if (Math.abs(v.speed) > 7) return;
    const res = canRespray({ stars: ctx.wanted.stars, sinceSeen: ctx.police.sinceSeen, money: p.money, cooldown: this.cooldown, carHealth: v.health });
    if (res === 'ok') {
      this.pending = 0.45;
      ctx.hud.fade(0.4, 0.7);
      v.controls.throttle = 0;
      return;
    }
    if (res !== this.hinted) {
      this.hinted = res;
      if (res === 'seen') ctx.hud.toast('Cops are watching! Lose them first, then come back', 'warn');
      else if (res === 'broke') ctx.hud.toast(`A respray costs $${resprayPrice(ctx.wanted.stars)}`, 'warn');
      else if (res === 'wrecked') ctx.hud.toast('This car is too far gone', 'warn');
    }
  }

  private apply(v: import('../vehicles/Vehicle').Vehicle): void {
    const ctx = this.ctx;
    const stars = ctx.wanted.stars;
    const price = resprayPrice(stars);
    ctx.player.money -= price;
    v.repair();
    if (v.cfg.body.style !== 'police') {
      const cur = v.parts.bodyMat.color.getHex();
      const options = CIVILIAN_COLORS.filter((c) => c !== cur);
      v.parts.bodyMat.color.setHex(options[Math.floor(Math.random() * options.length)]);
    }
    if (stars > 0) {
      clearWanted(ctx.wanted);
      ctx.bus.emit('wantedChanged', { stars: 0 });
    }
    this.cooldown = RESPRAY_COOLDOWN;
    this.hinted = 'cooldown';
    ctx.hud.toast(stars > 0 ? `Resprayed! The cops have lost you. -$${price}` : `Fixed and resprayed. -$${price}`, 'info');
    ctx.audio.pickup('cash');
  }

  /** Render: pulse the floor pads (dim while on cooldown). */
  render(dt: number): void {
    this.time += dt;
    this.padMat.opacity = this.cooldown > 0 ? 0.08 : 0.22 + Math.sin(this.time * 3) * 0.1;
  }

  dispose(): void {
    this.ctx.scene.remove(this.group);
    for (const c of this.colliders) this.ctx.physics.world.removeCollider(c, false);
    for (const d of this.disposables) d.dispose();
  }
}
