import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GameContext } from '../core/GameContext';
import { generateAppearance, type PeoplePool } from '../character/appearance';
import { streetPropLayout } from '../world/propLayout';
import { crowdHotspots, crowdSlots, standable, type CrowdSlot, type Hotspot } from './crowdLogic';
import { peakFactor } from './indiaTraffic';
import { mulberry } from '../world/india/buildingGen';

/**
 * Ambient crowd for the Indian cities: cheap instanced people (legs/skirt, torso, head with
 * hair) standing, chatting, browsing and milling at the busy places (crowdLogic.crowdHotspots),
 * on top of the full AI pedestrians. No physics, no AI: the hotspots near the player are filled
 * every second (scaled by the clock: peakFactor), and the figures sway, turn and shuffle in the
 * render pass. A gunshot or explosion nearby scatters them (they run off and stay away a while);
 * a car coming at them makes them step aside. Traffic cops wave on their podiums.
 */
const MAX = 260;
const VIEW = 120;
const CURB_Y = 0.18;

interface Member {
  hot: number;
  slot: CrowdSlot;
  x: number; z: number; y: number;
  yaw: number;
  phase: number;
  /** running away (s left) and direction */
  flee: number; fx: number; fz: number;
  /** stepping aside from a car */
  dodge: number; dx: number; dz: number;
  legScale: number;
  look: number;
  /** road events: lifetime (s, -1 = hotspot member), walking velocity, dancing, colour overrides (-1 = none) */
  ttl: number; vx: number; vz: number; dance: boolean; shirt: number; pants: number;
  cop: boolean;
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();
const _zero = new THREE.Matrix4().makeScale(0, 0, 0);
const _f = new THREE.Vector3();

function vcolor(geo: THREE.BufferGeometry, f: (y: number) => number): THREE.BufferGeometry {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = f(pos.getY(i));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

export class AmbientCrowd {
  enabled = true;
  private hotspots: Hotspot[];
  private slotCache = new Map<number, CrowdSlot[]>();
  /** seconds until a hotspot fills again after being scattered */
  private scared: Float32Array;
  private members: Member[] = [];
  private pool: PeoplePool;
  private legs: THREE.InstancedMesh;
  private torso: THREE.InstancedMesh;
  private head: THREE.InstancedMesh;
  private arm: THREE.InstancedMesh;
  private podium: THREE.InstancedMesh;
  private material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, vertexColors: true });
  private refreshT = 0;
  private time = 0;
  private offs: (() => void)[] = [];
  private looks: { shirt: number; pants: number; skin: number; leg: number }[] = [];
  /** drawn last frame (debug) */
  drawn = 0;

  /** how many the preset / "People & traffic" slider allows (medium = all MAX) */
  private cap = MAX;

  constructor(private ctx: GameContext) {
    this.cap = Math.max(60, Math.min(MAX, Math.round(MAX * (ctx.quality?.pedCount ?? 32) / 32)));
    this.pool = ctx.theme.people === 'us' ? 'india-west' : ctx.theme.people;
    const india = ctx.city.india;
    const props = streetPropLayout(ctx.layout);
    const L = ctx.layout;
    const cops = L.nodes.filter((_, i) => ctx.traffic.control[i] === 'cop').map((nd) => ({ x: nd.x + L.roadWidth / 2 - 0.9, z: nd.z + L.roadWidth / 2 - 0.9 }));
    this.hotspots = crowdHotspots(L, ctx.theme, india?.spots ?? [], india?.worshipSpots ?? [], props.filter((p) => p.kind === 'busStop'), cops);
    this.scared = new Float32Array(this.hotspots.length);
    // geometry: a tapered lower body (trousers / saree / lungi read the same at this size), a torso
    // with arms, a head with a dark hair cap (vertex colour) on top
    const legsGeo = vcolor(new THREE.CylinderGeometry(0.13, 0.17, 0.85, 7).translate(0, 0.425, 0), () => 1);
    const torsoGeo = vcolor(mergeGeometries([
      new THREE.BoxGeometry(0.4, 0.58, 0.22).translate(0, 1.14, 0).toNonIndexed(),
      new THREE.BoxGeometry(0.09, 0.55, 0.1).translate(0.25, 1.1, 0).toNonIndexed(),
      new THREE.BoxGeometry(0.09, 0.55, 0.1).translate(-0.25, 1.1, 0).toNonIndexed(),
    ])!, () => 1);
    const headGeo = vcolor(new THREE.SphereGeometry(0.115, 10, 8).translate(0, 1.56, 0), (y) => (y > 1.6 ? 0.08 : 1));
    const armGeo = vcolor(new THREE.BoxGeometry(0.09, 0.55, 0.1).translate(0, -0.25, 0), () => 1);
    const podGeo = vcolor(new THREE.CylinderGeometry(0.55, 0.6, 0.45, 10).translate(0, 0.225, 0), (y) => (y > 0.3 ? 1 : 0.5));
    const mk = (geo: THREE.BufferGeometry, n: number, shadow: boolean) => {
      const mesh = new THREE.InstancedMesh(geo, this.material, n);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.castShadow = shadow;
      for (let i = 0; i < n; i++) { mesh.setMatrixAt(i, _zero); mesh.setColorAt(i, _c.setHex(0xffffff)); }
      mesh.count = 0;
      ctx.scene.add(mesh);
      return mesh;
    };
    this.legs = mk(legsGeo, MAX, true);
    this.torso = mk(torsoGeo, MAX, true);
    this.head = mk(headGeo, MAX, false);
    this.arm = mk(armGeo, 16, false);
    this.podium = mk(podGeo, 16, true);
    // a fixed palette of looks (from the city's people pool), reused round-robin
    const r = mulberry(0.271);
    for (let i = 0; i < 64; i++) {
      const a = generateAppearance(this.pool, r);
      const skirt = a.outfit === 'saree' || a.outfit === 'burqa' || a.outfit === 'salwar' || a.outfit === 'lungi';
      this.looks.push({ shirt: a.shirt, pants: a.pants, skin: a.skin, leg: skirt ? 1.35 : 1 });
    }
    this.offs.push(
      ctx.bus.on('shot', (e) => this.scatter(e.origin.x, e.origin.z, 45)),
      ctx.bus.on('explosion', (e) => this.scatter(e.position.x, e.position.z, 70)),
    );
  }

  private slots(i: number): CrowdSlot[] {
    let s = this.slotCache.get(i);
    if (!s) {
      const h = this.hotspots[i];
      const L = this.ctx.layout;
      s = h.kind === 'cop' ? [{ x: h.x, z: h.z, yaw: 0, act: 0 }] : crowdSlots(h, L, Math.ceil(h.n * 1.8), (x, z) => standable(L, x, z));
      this.slotCache.set(i, s);
    }
    return s;
  }

  private scatter(x: number, z: number, radius: number): void {
    for (const m of this.members) {
      const dx = m.x - x, dz = m.z - z;
      const d = Math.hypot(dx, dz);
      if (d > radius || m.cop) continue;
      m.flee = 3 + Math.random() * 2;
      m.fx = dx / (d || 1); m.fz = dz / (d || 1);
      if (m.hot >= 0) this.scared[m.hot] = 30 + Math.random() * 20;
      else m.ttl = Math.min(m.ttl, 5);
    }
  }

  /**
   * A shot along (o, d): the bystander it would hit steps out of the instanced crowd and
   * becomes a real pedestrian (who can then be hurt like anyone else). Returns the ped index
   * or -1. The rest of the group scatters.
   */
  promote(o: THREE.Vector3, d: THREE.Vector3, maxDist: number): number {
    let best = -1, bd = maxDist;
    for (let i = 0; i < this.members.length; i++) {
      const m = this.members[i];
      if (m.cop) continue;
      const cy = m.y + 0.9;
      const t = (m.x - o.x) * d.x + (cy - o.y) * d.y + (m.z - o.z) * d.z;
      if (t < 0 || t > bd) continue;
      const ex = o.x + d.x * t - m.x, ey = o.y + d.y * t - cy, ez = o.z + d.z * t - m.z;
      if (ex * ex + ez * ez > 0.16 || Math.abs(ey) > 0.95) continue;
      best = i; bd = t;
    }
    if (best < 0) return -1;
    const m = this.members[best];
    const ped = this.ctx.peds.spawnAt(m.x, m.z);
    if (ped < 0) return -1;
    this.members.splice(best, 1);
    this.scatter(m.x, m.z, 14);
    return ped;
  }

  /** fixed step: refill hotspots near the player, cars push people aside, the scared run off */
  update(dt: number): void {
    const ctx = this.ctx;
    this.time += dt;
    for (let i = 0; i < this.scared.length; i++) if (this.scared[i] > 0) this.scared[i] -= dt;
    for (let i = this.members.length - 1; i >= 0; i--) {
      const m = this.members[i];
      if (m.flee > 0) {
        m.flee -= dt;
        m.x += m.fx * 4.5 * dt;
        m.z += m.fz * 4.5 * dt;
        m.yaw = Math.atan2(m.fx, m.fz);
        m.y = this.groundAt(m.x, m.z);
        if (m.flee <= 0) this.members.splice(i, 1);
        continue;
      }
      if (m.cop) m.yaw = Math.sin(this.time * 0.25 + m.phase) * 1.5; // the traffic cop turns to each road in turn
      if (m.ttl > 0) {
        // road-event people: a procession walks, everyone eventually goes home
        m.ttl -= dt;
        m.x += m.vx * dt;
        m.z += m.vz * dt;
        if (m.ttl <= 0) { this.members.splice(i, 1); continue; }
        if (m.vx || m.vz) m.y = this.groundAt(m.x, m.z);
      }
      if (m.dodge > 0) {
        m.dodge -= dt;
        m.x += m.dx * 2.5 * dt;
        m.z += m.dz * 2.5 * dt;
        m.y = this.groundAt(m.x, m.z);
      }
    }
    // a car coming at someone: they step aside (toward the footpath)
    for (const v of ctx.vehicles.list) {
      const sp = Math.abs(v.speed);
      if (sp < 2.5 || v.cfg.heli) continue;
      v.forward(_f);
      for (const m of this.members) {
        if (m.dodge > 0 || m.flee > 0) continue;
        const dx = m.x - v.currPos.x, dz = m.z - v.currPos.z;
        if (dx * dx + dz * dz > 36) continue;
        const along = dx * _f.x + dz * _f.z;
        const lat = dx * _f.z - dz * _f.x;
        if (along < 0 || Math.abs(lat) > v.cfg.halfExtents[0] + 0.9) continue;
        const s = lat >= 0 ? 1 : -1;
        m.dx = _f.z * s; m.dz = -_f.x * s;
        m.dodge = 0.7;
      }
    }
    this.refreshT -= dt;
    if (this.refreshT > 0) return;
    this.refreshT = 1;
    if (!this.enabled || ctx.interiors.inside) {
      this.members.length = 0;
      return;
    }
    const pp = ctx.player.position;
    const scale = Math.min(1.6, peakFactor(ctx.env?.timeOfDay ?? 12));
    // keep the members still near the player; drop the rest
    for (let i = this.members.length - 1; i >= 0; i--) {
      const m = this.members[i];
      if ((m.x - pp.x) ** 2 + (m.z - pp.z) ** 2 > (m.ttl > 0 ? VIEW + 60 : VIEW) ** 2) this.members.splice(i, 1);
    }
    // which hotspots are already populated
    const filled = new Set<number>();
    for (const m of this.members) if (m.hot >= 0) filled.add(m.hot);
    // fill the nearest unfilled hotspots in range
    for (let i = 0; i < this.hotspots.length && this.members.length < this.cap; i++) {
      if (filled.has(i) || this.scared[i] > 0) continue;
      const h = this.hotspots[i];
      if ((h.x - pp.x) ** 2 + (h.z - pp.z) ** 2 > (VIEW - 10) ** 2) continue;
      const slots = this.slots(i);
      const n = h.kind === 'cop' ? 1 : Math.min(slots.length, Math.round(h.n * scale));
      for (let k = 0; k < n && this.members.length < this.cap; k++) {
        const s = slots[k];
        const look = (i * 7 + k) % this.looks.length;
        this.members.push({ hot: i, slot: s, x: s.x, z: s.z, y: this.groundAt(s.x, s.z), yaw: s.yaw, phase: (i * 13 + k * 3.7) % 6.28, flee: 0, fx: 0, fz: 0, dodge: 0, dx: 0, dz: 0, legScale: this.looks[look].leg, look, cop: h.kind === 'cop', ttl: -1, vx: 0, vz: 0, dance: false, shirt: -1, pants: -1 });
      }
    }
  }

  /**
   * A road-event figure (procession, onlookers, cricketers): lives `ttl` s, optionally walks
   * at (vx, vz), dances, wears given colours. Returns false when the crowd is full.
   */
  spawnTransient(x: number, z: number, yaw: number, o: { ttl: number; act?: CrowdSlot['act']; vx?: number; vz?: number; dance?: boolean; shirt?: number; pants?: number }): boolean {
    if (this.members.length >= this.cap) return false;
    const look = Math.floor(Math.random() * this.looks.length);
    this.members.push({
      hot: -1, slot: { x, z, yaw, act: o.act ?? 0 }, x, z, y: this.groundAt(x, z), yaw, phase: Math.random() * 6.28, flee: 0, fx: 0, fz: 0, dodge: 0, dx: 0, dz: 0,
      legScale: this.looks[look].leg, look, cop: false, ttl: o.ttl, vx: o.vx ?? 0, vz: o.vz ?? 0, dance: !!o.dance, shirt: o.shirt ?? -1, pants: o.pants ?? -1,
    });
    return true;
  }

  private groundAt(x: number, z: number): number {
    for (const b of this.ctx.layout.blocks) if (x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ) return CURB_Y;
    return 0;
  }

  /** visual: idle sway, browsing lean, milling, waving cops */
  render(): void {
    const cam = this.ctx.camera.position;
    let n = 0, cops = 0;
    const t = this.time;
    const show = this.enabled;
    for (let i = 0; show && i < this.members.length; i++) {
      const m = this.members[i];
      // milling: drift back and forth along the facing a little
      let x = m.x, z = m.z;
      if (m.slot.act === 2 && m.flee <= 0) {
        const w = Math.sin(t * 0.35 + m.phase) * 0.9;
        x += Math.sin(m.yaw + 1.57) * w;
        z += Math.cos(m.yaw + 1.57) * w;
      }
      if ((x - cam.x) ** 2 + (z - cam.z) ** 2 > VIEW * VIEW) continue;
      const y = m.cop ? 0.45 : m.y;
      const running = m.flee > 0;
      const lean = m.slot.act === 1 && !running ? 0.18 : running ? 0.25 : 0;
      const turn = running ? 0 : m.dance ? Math.sin(t * 3 + m.phase) * 0.9 : Math.sin(t * 0.5 + m.phase * 1.7) * 0.35;
      const bob = running ? Math.abs(Math.sin(t * 12 + m.phase)) * 0.06 : m.dance ? Math.abs(Math.sin(t * 6 + m.phase)) * 0.14 : 0;
      const look = this.looks[m.look];
      const isCop = m.cop;
      // legs
      _q.setFromEuler(_e.set(0, m.yaw + turn * 0.3, 0, 'YXZ'));
      _m.compose(_p.set(x, y + bob, z), _q, _s.set(m.legScale, 1, m.legScale));
      this.legs.setMatrixAt(n, _m);
      this.legs.setColorAt(n, _c.setHex(isCop ? 0xa88f5f : m.pants >= 0 ? m.pants : look.pants));
      // torso + head lean / sway together around the hips
      const sway = running ? 0 : Math.sin(t * 1.3 + m.phase) * 0.03;
      _q.setFromEuler(_e.set(lean, m.yaw + turn, sway, 'YXZ'));
      _m.compose(_p.set(x, y + bob, z), _q, _s.set(1, 1, 1));
      this.torso.setMatrixAt(n, _m);
      this.torso.setColorAt(n, _c.setHex(isCop ? 0xb39b6b : m.shirt >= 0 ? m.shirt : look.shirt));
      this.head.setMatrixAt(n, _m);
      this.head.setColorAt(n, _c.setHex(look.skin));
      n++;
      if (isCop && cops < 16) {
        // podium + a waving right arm
        _q.setFromAxisAngle(_p.set(0, 1, 0), 0);
        _m.compose(_p.set(x, 0, z), _q, _s.set(1, 1, 1));
        this.podium.setMatrixAt(cops, _m);
        this.podium.setColorAt(cops, _c.setHex(0xe8e8e0));
        const wave = -1.6 + Math.sin(t * 3 + m.phase) * 0.7;
        _q.setFromEuler(_e.set(0, m.yaw, wave, 'YXZ'));
        _f.set(0.27, 1.38, 0).applyEuler(_e.set(0, m.yaw, 0));
        _m.compose(_p.set(x + _f.x, y + _f.y, z + _f.z), _q, _s.set(1, 1, 1));
        this.arm.setMatrixAt(cops, _m);
        this.arm.setColorAt(cops, _c.setHex(0xb39b6b));
        cops++;
      }
    }
    for (const mesh of [this.legs, this.torso, this.head]) {
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
    for (const mesh of [this.arm, this.podium]) {
      mesh.count = cops;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
    this.drawn = n;
  }

  get count(): number {
    return this.members.length;
  }

  dispose(): void {
    for (const o of this.offs) o();
    for (const mesh of [this.legs, this.torso, this.head, this.arm, this.podium]) {
      this.ctx.scene.remove(mesh);
      mesh.geometry.dispose();
      mesh.dispose();
    }
    this.material.dispose();
  }
}
