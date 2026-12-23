import * as THREE from 'three';
import { assemblyLot } from './india/icons';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GameContext } from '../core/GameContext';
import { WEAPONS, WEAPON_ORDER } from '../combat/weapons/configs';
import { applyPickup, applyWeaponPickup, dropFor, DROPPABLE_WEAPONS, weaponDropFor, type PickupKind, type PickupTarget, type WeaponSlot } from './pickupLogic';
import { mulberry32 } from './CityGen';
import { stashSpots } from './coins';

const CAPACITY = 160;
const KINDS: PickupKind[] = ['cash', 'health', 'ammo', 'coin', 'weapon'];
const DROP_TTL = 40;
const FIXED_RESPAWN = 60;
const R_FOOT = 1.3;
const R_CAR = 2.6;
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3(1.5, 1.5, 1.5); // readable from the follow camera
const _up = new THREE.Vector3(0, 1, 0);
const _zero = new THREE.Matrix4().makeScale(0, 0, 0);

export interface Pickup {
  active: boolean;
  kind: PickupKind;
  amount: number;
  x: number; y: number; z: number;
  /** seconds left for drops; Infinity for fixed spawns */
  ttl: number;
  /** fixed spawns: seconds until it comes back after being taken */
  respawn: number;
  fixed: boolean;
  phase: number;
  /** fixed spawns: seconds before returning after being taken */
  respawnAfter: number;
  /** stash index (coins) or DROPPABLE_WEAPONS index (weapons); -1 otherwise */
  tag: number;
}

/**
 * Cash/health/ammo pickups: dropped by pedestrians (via `pedKilled`) and placed in parks.
 * One InstancedMesh per kind; slots are pooled.
 */
export class Pickups {
  readonly items: Pickup[] = [];
  private meshes = {} as Record<PickupKind, THREE.InstancedMesh>;
  private geos: THREE.BufferGeometry[] = [];
  private mats: THREE.Material[] = [];
  private time = 0;
  private target: PickupTarget = { money: 0, coins: 0, health: 0, maxHealth: 100, ammo: [] };
  /** coins collected this session (stats) */
  coinsCollected = 0;
  private offs: (() => void)[] = [];

  constructor(private ctx: GameContext) {
    for (let i = 0; i < CAPACITY; i++) this.items.push({ active: false, kind: 'cash', amount: 0, x: 0, y: 0, z: 0, ttl: 0, respawn: 0, fixed: false, phase: 0, respawnAfter: FIXED_RESPAWN, tag: -1 });
    this.target.ammo = WEAPON_ORDER.map(() => ({ reserve: 0, maxReserve: 0, magSize: 0 }));

    const mk = (color: number, emissive: number, geo: THREE.BufferGeometry) => {
      const mat = new THREE.MeshStandardMaterial({ color, emissive, emissiveIntensity: 0.9, roughness: 0.4, metalness: 0.1 });
      const mesh = new THREE.InstancedMesh(geo, mat, CAPACITY);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.castShadow = true;
      mesh.frustumCulled = false;
      for (let i = 0; i < CAPACITY; i++) mesh.setMatrixAt(i, _zero);
      ctx.scene.add(mesh);
      this.geos.push(geo);
      this.mats.push(mat);
      return mesh;
    };
    const cash = mergeGeometries([
      new THREE.BoxGeometry(0.36, 0.1, 0.18),
      new THREE.BoxGeometry(0.06, 0.104, 0.184), // paper band
    ].map((g) => g.toNonIndexed()))!;
    const cross = mergeGeometries([new THREE.BoxGeometry(0.4, 0.13, 0.13), new THREE.BoxGeometry(0.13, 0.4, 0.13)])!;
    const ammo = new THREE.BoxGeometry(0.34, 0.22, 0.2);
    this.meshes.cash = mk(0x3fbf5a, 0x0d4a1a, cash);
    this.meshes.health = mk(0xff4040, 0x661010, cross);
    this.meshes.ammo = mk(0xc9a23a, 0x4a3608, ammo);
    // stashes are rare now, so they're big, bright and easy to spot once you're close
    const coin = new THREE.CylinderGeometry(0.45, 0.45, 0.09, 24).rotateX(Math.PI / 2);
    this.meshes.coin = mk(0xffcf3a, 0x8a5a00, coin);
    (this.meshes.coin.material as THREE.MeshStandardMaterial).metalness = 0.8;
    (this.meshes.coin.material as THREE.MeshStandardMaterial).roughness = 0.25;
    // dropped guns: a simple gun silhouette (slide + grip + barrel)
    const gun = mergeGeometries([
      new THREE.BoxGeometry(0.08, 0.1, 0.42).translate(0, 0.04, 0.05),
      new THREE.BoxGeometry(0.07, 0.2, 0.09).rotateX(-0.25).translate(0, -0.08, -0.08),
      new THREE.CylinderGeometry(0.025, 0.025, 0.2, 8).rotateX(Math.PI / 2).translate(0, 0.05, 0.34),
    ].map((g) => g.toNonIndexed()))!;
    this.meshes.weapon = mk(0x2a2d33, 0x3a5aff, gun);
    (this.meshes.weapon.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.5;
    (this.meshes.weapon.material as THREE.MeshStandardMaterial).metalness = 0.7;

    // fixed health/ammo in parks (deterministic)
    const rng = mulberry32(4242);
    for (const lot of ctx.layout.lots) {
      if (lot.kind !== 'park') continue;
      const kind = rng() < 0.6 ? 'health' : 'ammo', px = lot.x + (rng() - 0.5) * lot.w * 0.4, pz = lot.z + (rng() - 0.5) * lot.d * 0.4;
      // (not inside the assembly house: out on its front lawn)
      this.spawn(kind, px, 0, lot === assemblyLot(ctx.layout, ctx.theme) ? lot.z + 12 : pz, 50, true);
    }

    // secret stashes: never respawn (found ones are hidden again by syncStashes after a load)
    for (const c of stashSpots(ctx.layout, ctx.ramps.defs)) {
      const it = this.spawn('coin', c.x, c.y, c.z, c.value, true);
      if (it) {
        it.respawnAfter = Infinity;
        it.tag = c.index;
      }
    }

    this.offs.push(
      ctx.bus.on('pedKilled', (e) => {
        if (!e.byPlayer) return;
        // armed people drop their gun (cops instead of an ammo box), everyone else drops loot
        const w = weaponDropFor(e.cop, !!e.armed, ctx.wanted.stars);
        if (w) {
          const it = this.spawn('weapon', e.position.x + 0.4, e.position.y - 1, e.position.z, 1);
          if (it) it.tag = DROPPABLE_WEAPONS.indexOf(w);
        }
        const d = e.cop ? null : dropFor(false);
        if (d) this.spawn(d.kind, e.position.x, e.position.y - 1, e.position.z, d.amount);
      }),
    );
  }

  /** Spawns a pickup; returns the slot, or null if the pool is full. */
  spawn(kind: PickupKind, x: number, y: number, z: number, amount: number, fixed = false): Pickup | null {
    // prefer a free slot; otherwise recycle the oldest drop
    let slot = this.items.find((p) => !p.active && !p.fixed);
    if (!slot) {
      let best: Pickup | null = null;
      for (const p of this.items) if (!p.fixed && (!best || p.ttl < best.ttl)) best = p;
      slot = best ?? undefined;
    }
    if (!slot) return null;
    Object.assign(slot, { active: true, kind, amount, x, y: Math.max(0, y), z, ttl: fixed ? Infinity : DROP_TTL, respawn: 0, fixed, phase: Math.random() * 6, respawnAfter: FIXED_RESPAWN, tag: -1 });
    return slot;
  }

  /** Hides stashes that the save says were already found. */
  syncStashes(found: readonly number[]): void {
    for (const p of this.items) {
      if (p.fixed && p.kind === 'coin' && found.includes(p.tag)) {
        p.active = false;
        p.respawn = Infinity;
      }
    }
  }

  private wslot: WeaponSlot = { owned: false, mag: 0, reserve: 0, magSize: 0, maxReserve: 0 };
  private collectWeapon(p: Pickup): boolean {
    const ctx = this.ctx;
    const id = DROPPABLE_WEAPONS[p.tag] ?? 'pistol';
    const st = ctx.combat.states[id];
    const w = this.wslot;
    w.owned = ctx.combat.owned[id];
    w.mag = st.mag;
    w.reserve = st.reserve;
    w.magSize = WEAPONS[id].magSize;
    w.maxReserve = WEAPONS[id].maxReserve;
    const res = applyWeaponPickup(w);
    if (!res) return false;
    ctx.combat.owned[id] = w.owned;
    st.mag = w.mag;
    st.reserve = w.reserve;
    ctx.audio.pickup('ammo');
    if (res === 'new') {
      ctx.hud.toast(`Grabbed a ${WEAPONS[id].name}`, 'info');
      ctx.bus.emit('stat', { id: 'gunsSnatched' });
      if (!ctx.player.inVehicle) ctx.combat.switchTo(id);
    } else ctx.hud.toast(`+${WEAPONS[id].name} ammo`, 'info');
    ctx.bus.emit('xp', { amount: 15, label: 'Snatched' });
    return true;
  }

  get activeCount(): number {
    let n = 0;
    for (const p of this.items) if (p.active) n++;
    return n;
  }

  /** Fixed step: expiry, respawn and collection. */
  update(dt: number): void {
    const ctx = this.ctx;
    const pl = ctx.player;
    const v = pl.inVehicle ? pl.vehicle : null;
    const pos = v ? v.position : pl.position;
    const canCollect = (pl.mode === 'onFoot' || pl.mode === 'driving') && !ctx.interiors.inside;
    const r = v ? R_CAR : R_FOOT;
    for (const p of this.items) {
      if (!p.active) {
        if (p.fixed && p.respawn > 0) {
          p.respawn -= dt;
          if (p.respawn <= 0) p.active = true;
        }
        continue;
      }
      p.ttl -= dt;
      if (p.ttl <= 0) {
        p.active = false;
        continue;
      }
      if (!canCollect || (p.x - pos.x) ** 2 + (p.z - pos.z) ** 2 > r * r || Math.abs(p.y - pos.y) > 2.5) continue;
      if (this.collect(p)) {
        p.active = false;
        if (p.fixed) p.respawn = p.respawnAfter;
      }
    }
  }

  private collect(p: Pickup): boolean {
    const ctx = this.ctx;
    if (p.kind === 'weapon') return this.collectWeapon(p);
    const pl = ctx.player;
    const t = this.target;
    t.money = pl.money;
    t.coins = pl.coins;
    t.health = pl.health;
    t.maxHealth = pl.maxHealth;
    for (let k = 0; k < WEAPON_ORDER.length; k++) {
      const id = WEAPON_ORDER[k];
      const a = t.ammo[k];
      const owned = ctx.combat.owned[id];
      a.reserve = owned ? ctx.combat.states[id].reserve : Infinity; // unowned weapons never take ammo
      a.maxReserve = WEAPONS[id].maxReserve;
      a.magSize = WEAPONS[id].magSize;
    }
    if (!applyPickup(p.kind, p.amount, t)) return false;
    pl.money = t.money;
    pl.coins = t.coins;
    pl.health = t.health;
    for (let k = 0; k < WEAPON_ORDER.length; k++) {
      const id = WEAPON_ORDER[k];
      if (ctx.combat.owned[id]) ctx.combat.states[id].reserve = t.ammo[k].reserve;
    }
    ctx.audio.pickup(p.kind);
    if (p.kind === 'coin') {
      this.coinsCollected += p.amount;
      if (p.tag >= 0) ctx.bus.emit('stashFound', { index: p.tag });
      return true; // the progression system announces the stash
    }
    if (p.kind === 'cash') ctx.hud.toast(`+$${p.amount}`, 'info');
    else if (p.kind === 'health') ctx.hud.toast(`+${p.amount} health`, 'info');
    else ctx.hud.toast('Ammo', 'info');
    return true;
  }

  /** Render: bob + spin. */
  render(dt: number): void {
    this.time += dt;
    for (const k of KINDS) {
      const mesh = this.meshes[k];
      for (let i = 0; i < CAPACITY; i++) {
        const p = this.items[i];
        if (!p.active || p.kind !== k) {
          mesh.setMatrixAt(i, _zero);
          continue;
        }
        const blink = p.ttl < 6 && Math.floor(this.time * 8) % 2 === 0;
        _q.setFromAxisAngle(_up, this.time * (k === 'coin' ? 3.2 : k === 'weapon' ? 1.2 : 1.8) + p.phase);
        _p.set(p.x, p.y + 0.55 + Math.sin(this.time * 2.5 + p.phase) * 0.12, p.z);
        mesh.setMatrixAt(i, blink ? _zero : _m.compose(_p, _q, _s));
      }
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  dispose(): void {
    for (const o of this.offs) o();
    for (const k of KINDS) {
      this.ctx.scene.remove(this.meshes[k]);
      this.meshes[k].dispose();
    }
    for (const g of this.geos) g.dispose();
    for (const m of this.mats) m.dispose();
  }
}
