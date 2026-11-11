import * as THREE from 'three';
import type { GameContext } from '../core/GameContext';
import { formatDist, nextTurn, remaining, turnText, writeRibbon, type Pt, type TurnHint } from './gpsLogic';
import './gps.css';

const MAX_LEGS = 48;
const WIDTH = 1.3;
const Y = 0.07;
const ARROWS: Record<TurnHint['dir'], string> = { left: '↰', right: '↱', uturn: '↶', arrive: '⚑' };

/**
 * GTA-style GPS: the waypoint route (ctx.map.route) drawn as a glowing ribbon on the road,
 * plus a HUD readout ("↰ Turn left in 120 m · 1.4 km"). The ribbon's corner legs are
 * rewritten only when the route changes (ctx.map.routeVersion); the short lead leg from
 * the player to the next corner is a separate 2-triangle mesh updated as the player moves.
 * No allocations per frame.
 */
export class Gps {
  /** debug toggle: draw the line on the road */
  line3d = true;
  private geo = new THREE.BufferGeometry();
  private leadGeo = new THREE.BufferGeometry();
  private pos = new Float32Array(MAX_LEGS * 18);
  private leadPos = new Float32Array(18);
  private mat = new THREE.MeshBasicMaterial({ color: 0xc77dff, transparent: true, opacity: 0.7, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  private mesh: THREE.Mesh;
  private leadMesh: THREE.Mesh;
  private el: HTMLDivElement;
  private version = -1;
  private lead: Pt[] = [{ x: 0, z: 0 }, { x: 0, z: 0 }];
  private hint: TurnHint = { dir: 'arrive', dist: 0 };
  private timer = 0;
  private lastText = '';
  private t = 0;

  constructor(private ctx: GameContext) {
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.leadGeo.setAttribute('position', new THREE.BufferAttribute(this.leadPos, 3));
    this.geo.setDrawRange(0, 0);
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.leadMesh = new THREE.Mesh(this.leadGeo, this.mat);
    this.mesh.frustumCulled = this.leadMesh.frustumCulled = false;
    this.mesh.renderOrder = this.leadMesh.renderOrder = 2;
    this.mesh.visible = this.leadMesh.visible = false;
    ctx.scene.add(this.mesh, this.leadMesh);
    this.el = document.createElement('div');
    this.el.className = 'hud-gps';
    ctx.hud.root.appendChild(this.el);
  }

  /** Fixed step: rebuild the ribbon when the route changed; refresh the readout 4×/s. */
  update(dt: number): void {
    const ctx = this.ctx;
    const map = ctx.map;
    const route = map.route;
    const on = !!map.waypoint && route.length > 1 && !ctx.interiors.inside;
    const show = on && this.line3d;
    this.mesh.visible = this.leadMesh.visible = show;
    if (!on) {
      if (this.lastText) {
        this.lastText = '';
        this.el.classList.remove('show');
      }
      this.version = -1;
      return;
    }
    if (map.routeVersion !== this.version) {
      this.version = map.routeVersion;
      const n = writeRibbon(route, 1, WIDTH, Y, this.pos);
      this.geo.setDrawRange(0, n);
      this.geo.attributes.position.needsUpdate = true;
    }
    // lead leg: from just ahead of the player to the next corner
    const a = this.lead[0], b = this.lead[1];
    if (Math.abs(a.x - route[0].x) + Math.abs(a.z - route[0].z) > 0.4 || b.x !== route[1].x || b.z !== route[1].z) {
      a.x = route[0].x;
      a.z = route[0].z;
      b.x = route[1].x;
      b.z = route[1].z;
      writeRibbon(this.lead, 0, WIDTH, Y, this.leadPos);
      this.leadGeo.attributes.position.needsUpdate = true;
    }
    this.timer -= dt;
    if (this.timer <= 0) {
      this.timer = 0.25;
      nextTurn(route, this.hint);
      const recalc = ctx.time - map.recalcAt < 1.6;
      const text = recalc ? 'Recalculating…' : `${ARROWS[this.hint.dir]}|${turnText(this.hint)}|${formatDist(remaining(route))}`;
      if (text !== this.lastText) {
        this.lastText = text;
        if (recalc) this.el.innerHTML = '<i>⟳</i><b>Recalculating…</b>';
        else {
          const [arrow, turn, total] = text.split('|');
          this.el.innerHTML = `<i>${arrow}</i><b>${turn}</b><span>${total} to go</span>`;
        }
        this.el.classList.add('show');
      }
    }
  }

  /** Render: a slow pulse on the ribbon. */
  render(dt: number): void {
    if (!this.mesh.visible) return;
    this.t += dt;
    this.mat.opacity = 0.6 + Math.sin(this.t * 3) * 0.14;
  }

  dispose(): void {
    this.ctx.scene.remove(this.mesh, this.leadMesh);
    this.geo.dispose();
    this.leadGeo.dispose();
    this.mat.dispose();
    this.el.remove();
  }
}
