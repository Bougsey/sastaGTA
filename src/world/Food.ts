import * as THREE from 'three';
import type { GameContext } from '../core/GameContext';
import { insideBuilding } from './CityGen';
import type { DoorInfo } from './City';
import { formatMoney } from './travelLogic';
import { CLINIC_NAME, clinicPrice, clinicVisit, eat, HUNGRY, vendorAt, type FoodCity, type Vendor } from './foodLogic';

/** how close (m) to a stall / cart / clinic door the F prompt shows */
const NEAR = 2.6;
const CURB = 0.18;
const CLINIC_BLIP = '#3ddc84';
const CLINICS = 3;
const US_CARTS = 18;

interface Stand { x: number; z: number; vendor: Vendor; sel: number }
interface Clinic { door: DoorInfo; x: number; z: number }

/**
 * Street food, hunger and clinics (rules in world/foodLogic).
 * Indian cities: every food stall and cart on the footpaths sells something (vada pav, pani puri,
 * chai, juice, coconut water, dosa, momos...). Sasta City: hot dog / pretzel / taco carts on the
 * downtown corners. F buys what the prompt shows; pressing again buys the next item on the menu.
 * Three clinics per city (green cross over the door, green map blip) heal you to full for a fee.
 * The HUD shows the food meter once you start getting hungry.
 */
export class Food {
  /** HUD prompt ("" = none) */
  prompt = '';
  readonly stands: Stand[] = [];
  readonly clinics: Clinic[] = [];
  private city: FoodCity;
  private group = new THREE.Group();
  private disposables: { dispose(): void }[] = [];
  private warned = false;
  private crosses: THREE.Object3D[] = [];
  private t = 0;
  private cooldown = 0;

  constructor(private ctx: GameContext) {
    this.city = ctx.theme.id;
    const spots = ctx.city.india?.spots ?? [];
    for (const s of spots) if (s.kind === 'stall' || s.kind === 'cart') this.stands.push({ x: s.x, z: s.z, vendor: vendorAt(this.city, s.x, s.z), sel: 0 });
    if (!ctx.city.india) this.placeCarts();
    this.placeClinics();
    ctx.scene.add(this.group);
  }

  // ------------------------------------------------------------------ build
  /** US: food carts with umbrellas on downtown street corners (instanced). */
  private placeCarts(): void {
    const L = this.ctx.layout;
    const off = L.roadWidth / 2;
    const picks: { x: number; z: number; yaw: number }[] = [];
    for (let k = 0; k < L.nodes.length && picks.length < US_CARTS; k += 5) {
      const n = L.nodes[k];
      if (Math.hypot(n.x, n.z) > L.half * 0.75) continue;
      const sx = k % 2 ? 1 : -1, sz = k % 4 < 2 ? 1 : -1;
      const x = n.x + sx * (off + 1.4), z = n.z + sz * (off + 4.5);
      if (insideBuilding(L, x, z, 0.8)) continue;
      picks.push({ x, z, yaw: sx > 0 ? -Math.PI / 2 : Math.PI / 2 });
    }
    if (!picks.length) return;
    const cartGeo = new THREE.BoxGeometry(1.6, 0.9, 0.8).translate(0, 0.75, 0);
    const wheelGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.9, 10).rotateX(Math.PI / 2).rotateY(Math.PI / 2).translate(0, 0.22, 0);
    const poleGeo = new THREE.CylinderGeometry(0.03, 0.03, 1.4, 6).translate(0, 1.9, 0);
    const umbGeo = new THREE.ConeGeometry(1.25, 0.45, 8).translate(0, 2.65, 0);
    const cartMat = new THREE.MeshStandardMaterial({ color: 0xd8d8d2, metalness: 0.6, roughness: 0.35 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.8 });
    const umbMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 });
    const UMB = [0xd2232a, 0xf59e0b, 0x2a6fb0, 0x1e7b3a];
    const parts: [THREE.BufferGeometry, THREE.Material][] = [[cartGeo, cartMat], [wheelGeo, darkMat], [poleGeo, darkMat], [umbGeo, umbMat]];
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(1, 1, 1);
    const col = new THREE.Color();
    for (const [geo, mat] of parts) {
      const im = new THREE.InstancedMesh(geo, mat, picks.length);
      picks.forEach((c, i) => {
        im.setMatrixAt(i, m.compose(p.set(c.x, CURB, c.z), q.setFromAxisAngle(_up, c.yaw), s));
        if (geo === umbGeo) im.setColorAt(i, col.set(UMB[i % UMB.length]));
      });
      im.castShadow = true;
      this.group.add(im);
      this.disposables.push(geo, mat);
    }
    for (const c of picks) this.stands.push({ x: c.x, z: c.z, vendor: vendorAt(this.city, c.x, c.z), sel: 0 });
  }

  /** Clinics: shop doors spread across the city, each with a lit green cross and a map blip. */
  private placeClinics(): void {
    const ctx = this.ctx;
    const avoid = ctx.properties?.sites.map((s) => s.door) ?? [];
    const cand = ctx.city.doors.filter((d) => !d.enterable && d.lot.kind === 'shop' && !avoid.some((a) => Math.hypot(a.x - d.position.x, a.z - d.position.z) < 12));
    const pool = cand.length ? cand : ctx.city.doors.filter((d) => !d.enterable);
    if (!pool.length) return;
    // farthest-point spread, starting near the spawn so there's always one close by
    const sp = ctx.layout.spawn;
    let first = pool[0];
    for (const d of pool) if (Math.hypot(d.position.x - sp.x, d.position.z - sp.z) > 25 && Math.hypot(d.position.x - sp.x, d.position.z - sp.z) < Math.hypot(first.position.x - sp.x, first.position.z - sp.z)) first = d;
    const chosen = [first];
    while (chosen.length < CLINICS && chosen.length < pool.length) {
      let best = pool[0], bd = -1;
      for (const d of pool) {
        const m = Math.min(...chosen.map((c) => Math.hypot(c.position.x - d.position.x, c.position.z - d.position.z)));
        if (m > bd) { bd = m; best = d; }
      }
      chosen.push(best);
    }
    const name = CLINIC_NAME[this.city];
    const tex = crossTexture(name, ctx.theme.country === 'india' ? 'DOCTOR · दवाखाना' : 'WALK-INS WELCOME');
    const signMat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
    const signGeo = new THREE.PlaneGeometry(3.2, 1.0);
    const crossMat = new THREE.MeshBasicMaterial({ color: 0x3ddc84, toneMapped: false });
    const barA = new THREE.BoxGeometry(0.9, 0.28, 0.08);
    const barB = new THREE.BoxGeometry(0.28, 0.9, 0.08);
    this.disposables.push(tex, signMat, signGeo, crossMat, barA, barB);
    for (const d of chosen) {
      const yaw = Math.atan2(d.normal.x, d.normal.z);
      const sign = new THREE.Mesh(signGeo, signMat);
      sign.position.set(d.position.x - d.normal.x * 0.8, CURB + 3.9, d.position.z - d.normal.z * 0.8);
      sign.rotation.y = yaw;
      const cross = new THREE.Group();
      cross.add(new THREE.Mesh(barA, crossMat), new THREE.Mesh(barB, crossMat));
      cross.position.set(d.position.x, CURB + 2.75, d.position.z);
      cross.rotation.y = yaw;
      this.crosses.push(cross);
      this.group.add(sign, cross);
      this.clinics.push({ door: d, x: d.position.x, z: d.position.z });
      (ctx.landmarkBlips ??= []).push({ x: d.position.x, z: d.position.z, color: CLINIC_BLIP, label: name.toUpperCase(), kind: 'clinic' });
    }
  }

  // ------------------------------------------------------------------ fixed step
  update(dt: number): void {
    const ctx = this.ctx;
    const p = ctx.player;
    this.prompt = '';
    this.cooldown = Math.max(0, this.cooldown - dt);
    // hunger warning once per hungry spell
    if (p.hunger < HUNGRY && !this.warned) {
      this.warned = true;
      ctx.hud.toast(ctx.city.india ? 'Hungry: grab something at a street stall (F)' : 'Hungry: find a food cart on a downtown corner (F)', 'warn');
    } else if (p.hunger > HUNGRY + 10) this.warned = false;
    if (p.mode !== 'onFoot' || ctx.interiors.inside || p.swimming) return;
    const px = p.position.x, pz = p.position.z;
    for (const c of this.clinics) {
      if (Math.hypot(px - c.x, pz - c.z) > NEAR) continue;
      const price = clinicPrice(this.city, p.health, p.maxHealth);
      this.prompt = p.health >= p.maxHealth ? `${CLINIC_NAME[this.city]}: you're fit as a fiddle` : `<kbd>F</kbd> ${CLINIC_NAME[this.city]}: get patched up &middot; ${this.money(price)}`;
      if (ctx.input.consume('interact') && this.cooldown <= 0) {
        this.cooldown = 0.4;
        const r = clinicVisit(this.city, { health: p.health, maxHealth: p.maxHealth, money: p.money });
        if (r.ok) {
          p.health = r.health;
          p.money = r.money;
          ctx.hud.toast(`Patched up: ${this.money(r.price)}`, 'info');
          ctx.audio.reload();
        } else ctx.hud.toast(r.reason === 'money' ? `The doctor wants ${this.money(r.price)} up front` : 'Nothing wrong with you. Next!', 'warn');
      }
      return;
    }
    let best: Stand | null = null, bd = NEAR;
    for (const s of this.stands) {
      const d = Math.abs(px - s.x) + Math.abs(pz - s.z);
      if (d < bd) { bd = d; best = s; }
    }
    if (!best) return;
    const it = best.vendor.items[best.sel % best.vendor.items.length];
    const next = best.vendor.items.length > 1 ? ` <span class="muted">(again: ${best.vendor.items[(best.sel + 1) % best.vendor.items.length].name})</span>` : '';
    this.prompt = `<kbd>F</kbd> ${best.vendor.name}: ${it.name} &middot; ${this.money(it.price)}${next}`;
    if (ctx.input.consume('interact') && this.cooldown <= 0) {
      this.cooldown = 0.4;
      const r = eat(it, { hunger: p.hunger, health: p.health, maxHealth: p.maxHealth, refreshed: p.refreshed, money: p.money });
      if (r.ok) {
        p.hunger = r.hunger;
        p.health = r.health;
        p.refreshed = r.refreshed;
        p.money = r.money;
        ctx.hud.toast(it.refresh > 0 ? `${it.name}: refreshed! You run faster for a bit` : `${it.name}: tasty`, 'info');
        ctx.bus.emit('stat', { id: 'foodEaten' });
      } else ctx.hud.toast(r.reason === 'money' ? `Not enough cash for ${it.name}` : "You're full", 'warn');
      best.sel++;
    }
  }

  private money(amount: number): string {
    return formatMoney(amount, this.ctx.theme.country);
  }

  render(dt: number): void {
    this.t += dt;
    for (const c of this.crosses) c.rotation.y += dt * 1.2;
  }

  /** Debug: stand at the nearest stall / the first clinic. Fixed step only (teleports). */
  debugGoto(what: 'stall' | 'clinic'): void {
    const p = this.ctx.player;
    if (p.inVehicle) return;
    if (what === 'clinic') {
      const c = this.clinics[0];
      if (c) p.teleport(c.x + c.door.normal.x * 1.5, c.z + c.door.normal.z * 1.5);
      return;
    }
    let best: Stand | null = null, bd = Infinity;
    for (const s of this.stands) {
      const d = Math.hypot(p.position.x - s.x, p.position.z - s.z);
      if (d < bd) { bd = d; best = s; }
    }
    if (best) p.teleport(best.x + 1.2, best.z + 1.2);
  }

  dispose(): void {
    this.ctx.scene.remove(this.group);
    for (const d of this.disposables) d.dispose();
  }
}

const _up = new THREE.Vector3(0, 1, 0);

function crossTexture(title: string, sub: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 160;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f4f7f4';
  g.fillRect(0, 0, 512, 160);
  g.fillStyle = '#18a558';
  g.fillRect(24, 40, 80, 24);
  g.fillRect(52, 12, 24, 80);
  g.fillStyle = '#123';
  g.font = 'bold 64px system-ui, sans-serif';
  g.textBaseline = 'middle';
  g.fillText(title.toUpperCase(), 130, 56);
  g.fillStyle = '#18a558';
  g.font = '600 28px system-ui, sans-serif';
  g.fillText(sub, 130, 122);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
