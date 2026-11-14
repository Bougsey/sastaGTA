import * as THREE from 'three';
import type { GameContext } from '../core/GameContext';
import type { Vehicle } from '../vehicles/Vehicle';
import { insideBuilding, nearestNode } from './CityGen';
import { formatMoney } from './travelLogic';
import { canHail, canRent, fare, haggle, HAIL_RADIUS, HAIL_SPEED, isHailable, pickDestination, rentalFor, RIDE_SHOW, type HailKind, type Rental } from './rideLogic';

const CURB = 0.18;
const STANDS = 4;
const STAND_R = 2.6;
const FADE = 0.45;

interface Trip { v: Vehicle; kind: HailKind; to: { x: number; z: number }; fare: number; t: number; phase: 'ride' | 'out' | 'in'; fadeT: number; view: number }
interface Stand { x: number; z: number; yaw: number; spawnX: number; spawnZ: number }

/**
 * Riding as a passenger and renting a two-wheeler (rules in world/rideLogic).
 * - G next to a slow taxi / auto / yellow cab in traffic: hop in the back. You ride along for a
 *   few seconds (Space skips), the screen fades and you're at the kerb nearest your map
 *   waypoint (or across town without one); the meter fare comes out of your cash.
 * - Rental stands (map blips): F pays a flat fee and parks a scooter / motorbike next to you.
 *   No crime, and the old rental is returned when you take a new one.
 */
export class Rides {
  /** HUD prompt ("" = none) */
  prompt = '';
  trip: Trip | null = null;
  readonly stands: Stand[] = [];
  private rental: Rental;
  private rented: Vehicle | null = null;
  private group = new THREE.Group();
  private disposables: { dispose(): void }[] = [];
  private fade: HTMLDivElement;
  private cooldown = 0;
  /** autos you've haggled with: the agreed fare, or -1 = he refused */
  private haggled = new Map<Vehicle, number>();

  constructor(private ctx: GameContext, container: HTMLElement) {
    this.rental = rentalFor(ctx.theme.id);
    this.placeStands();
    ctx.scene.add(this.group);
    this.fade = document.createElement('div');
    this.fade.className = 'ride-fade';
    container.appendChild(this.fade);
  }

  // ------------------------------------------------------------------ build
  private placeStands(): void {
    const ctx = this.ctx;
    const L = ctx.layout;
    const off = L.roadWidth / 2;
    const n = L.nodes.length;
    // spread around the city: a node near the spawn, then every so often
    const order = [nearestNode(L, L.spawn.x, L.spawn.z)];
    for (let k = 1; order.length < STANDS * 4 && k < n; k++) order.push(Math.floor((k * 0.6180339 * n) % n));
    for (const i of order) {
      if (this.stands.length >= STANDS) break;
      const nd = L.nodes[i];
      const x = nd.x - (off + 1.6), z = nd.z - (off + 6);
      if (insideBuilding(L, x, z, 1) || this.stands.some((s) => Math.hypot(s.x - x, s.z - z) < 150)) continue;
      if (Math.abs(x) > L.half - 20 || Math.abs(z) > L.half - 20) continue;
      this.stands.push({ x, z, yaw: Math.PI / 2, spawnX: nd.x - off + 1.4, spawnZ: z - 1.5 });
    }
    if (!this.stands.length) return;
    // a sign board on two posts per stand
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 160;
    const g = c.getContext('2d')!;
    g.fillStyle = ctx.theme.country === 'india' ? '#f7c600' : '#1d6fd8';
    g.fillRect(0, 0, 512, 160);
    g.fillStyle = ctx.theme.country === 'india' ? '#111' : '#fff';
    g.font = 'bold 58px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(this.rental.name.toUpperCase(), 256, 58);
    g.font = '600 30px system-ui, sans-serif';
    g.fillText(`${formatMoney(this.rental.price, ctx.theme.country)} · press F`, 256, 124);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const signMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.25 });
    const signGeo = new THREE.BoxGeometry(2.4, 0.75, 0.06);
    const postGeo = new THREE.CylinderGeometry(0.04, 0.04, 2.4, 6).translate(0, 1.2, 0);
    const postMat = new THREE.MeshStandardMaterial({ color: 0x333333, metalness: 0.6, roughness: 0.4 });
    this.disposables.push(tex, signMat, signGeo, postGeo, postMat);
    for (const s of this.stands) {
      const root = new THREE.Group();
      root.position.set(s.x, CURB, s.z);
      root.rotation.y = s.yaw;
      const sign = new THREE.Mesh(signGeo, signMat);
      sign.position.y = 2.2;
      const a = new THREE.Mesh(postGeo, postMat);
      a.position.x = -1.1;
      const b = new THREE.Mesh(postGeo, postMat);
      b.position.x = 1.1;
      root.add(sign, a, b);
      this.group.add(root);
      (ctx.landmarkBlips ??= []).push({ x: s.x, z: s.z, color: '#f7c600', label: this.rental.name.toUpperCase(), kind: 'rental' });
    }
  }

  // ------------------------------------------------------------------ fixed step
  update(dt: number): void {
    const ctx = this.ctx;
    const p = ctx.player;
    this.prompt = '';
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (this.trip) return this.updateTrip(dt);
    if (p.mode !== 'onFoot' || ctx.interiors.inside || p.swimming) {
      ctx.input.consume('ride');
      return;
    }
    // rental stand
    for (const s of this.stands) {
      if (Math.hypot(p.position.x - s.x, p.position.z - s.z) > STAND_R) continue;
      this.prompt = `<kbd>F</kbd> ${this.rental.name}: rent a ${this.rental.vehicle === 'scooter' ? 'scooter' : 'motorbike'} &middot; ${this.money(this.rental.price)}`;
      if (ctx.input.consume('interact') && this.cooldown <= 0) {
        this.cooldown = 1;
        this.rent(s);
      }
      return;
    }
    // hail a cab
    const v = this.hailable();
    if (!v) {
      ctx.input.consume('ride');
      return;
    }
    const kind = v.cfg.id as HailKind;
    const to = this.destination();
    const dist = Math.hypot(to.x - p.position.x, to.z - p.position.z);
    const where = ctx.map.waypoint ? 'to your waypoint' : 'across town (set a waypoint with M)';
    const deal = this.haggled.get(v);
    const price = deal !== undefined && deal > 0 ? deal : fare(kind, dist);
    if (deal === -1) {
      this.prompt = 'This auto bhaiya won’t go there. Try another.';
      ctx.input.consume('ride');
      return;
    }
    this.prompt = `<kbd>G</kbd> Ride the ${v.cfg.name} ${where} &middot; ${this.money(price)}${kind === 'auto' && deal === undefined ? ' &middot; <kbd>H</kbd> haggle' : ''}`;
    if (kind === 'auto' && deal === undefined && ctx.input.consume('horn')) {
      const h = haggle(fare(kind, dist), Math.random(), Math.random());
      this.haggled.set(v, h.kind === 'discount' ? h.fare : h.kind === 'refuse' ? -1 : fare(kind, dist));
      if (h.kind === 'discount') ctx.bus.emit('stat', { id: 'haggles' });
      ctx.hud.toast(h.kind === 'discount' ? `${h.line} ${this.money(h.fare)}` : h.line, h.kind === 'refuse' ? 'warn' : 'info');
      return;
    }
    if (ctx.input.consume('ride')) {
      const r = canHail(kind, dist, p.money);
      if (!r.ok && !(r.reason === 'money' && p.money >= price)) {
        ctx.hud.toast(r.reason === 'money' ? `Driver: "Cash first, boss." You need ${this.money(price)}` : 'Driver: "Walk it, it’s right there!"', 'warn');
        return;
      }
      this.trip = { v, kind, to, fare: price, t: 0, phase: 'ride', fadeT: 0, view: ctx.cameraRig.footView };
      p.riding = v;
      v.doorTarget = 1;
      ctx.audio.door(v.position);
      ctx.cameraRig.footView = 1;
      ctx.hud.toast(kind === 'auto' ? 'Auto bhaiya: "Chalo, meter se!" (Space to skip)' : 'You hop in the back (Space to skip the ride)', 'info');
    }
  }

  private hailable(): Vehicle | null {
    const p = this.ctx.player.position;
    let best: Vehicle | null = null, bd = HAIL_RADIUS;
    for (const v of this.ctx.vehicles.list) {
      if (v.driver !== 'traffic' || !isHailable(v.cfg.id) || v.exploded || Math.abs(v.speed) > HAIL_SPEED) continue;
      const d = Math.hypot(v.position.x - p.x, v.position.z - p.z);
      if (d < bd) { bd = d; best = v; }
    }
    return best;
  }

  private destination(): { x: number; z: number } {
    const ctx = this.ctx;
    if (ctx.map.waypoint) return ctx.map.waypoint;
    const p = ctx.player.position;
    return pickDestination(ctx.layout.nodes, p.x, p.z, Math.floor(ctx.time / 30) + 0.37);
  }

  private updateTrip(dt: number): void {
    const ctx = this.ctx;
    const tr = this.trip!;
    const p = ctx.player;
    tr.t += dt;
    tr.v.doorTarget = tr.t < 0.8 ? 1 : 0;
    // the ride ends early if the cab is wrecked or the driver is pulled out
    const broken = tr.v.exploded || tr.v.driver !== 'traffic' || p.mode !== 'onFoot';
    if (broken && tr.phase === 'ride') {
      this.end(null);
      ctx.hud.toast('Ride over! You scramble out', 'warn');
      return;
    }
    if (tr.phase === 'ride') {
      this.prompt = `Riding to ${ctx.map.waypoint ? 'your waypoint' : 'the other side of town'} &middot; ${this.money(tr.fare)} on the meter &middot; <kbd>Space</kbd> skip`;
      if (tr.t > RIDE_SHOW || ctx.input.consume('jump')) {
        tr.phase = 'out';
        tr.fadeT = 0;
        this.fade.classList.add('show');
      }
      return;
    }
    tr.fadeT += dt;
    if (tr.phase === 'out' && tr.fadeT >= FADE) {
      this.end(tr.to);
      p.money = Math.max(0, p.money - tr.fare);
      ctx.hud.toast(`Trip done: ${this.money(tr.fare)}${tr.kind === 'auto' ? '. "Change nahi hai, boss."' : '. Have a good one.'}`, 'info');
      ctx.audio.door(p.position);
    }
  }

  /** Get out: at the kerb nearest `to` (the trip skipped ahead), or right where the cab is. */
  private end(to: { x: number; z: number } | null): void {
    const ctx = this.ctx;
    const tr = this.trip!;
    const p = ctx.player;
    p.riding = null;
    ctx.cameraRig.footView = tr.view;
    this.trip = null;
    if (to) {
      const L = ctx.layout;
      const n = L.nodes[nearestNode(L, to.x, to.z)];
      const off = L.roadWidth / 2 + 1.5;
      let x = n.x + off, z = n.z + off;
      for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
        if (!insideBuilding(L, n.x + sx * off, n.z + sz * off, 0.5)) { x = n.x + sx * off; z = n.z + sz * off; break; }
      }
      p.teleport(x, z);
      ctx.cameraRig.yaw = p.yaw;
      setTimeout(() => this.fade.classList.remove('show'), 120);
    } else {
      const v = tr.v;
      _v.set(v.cfg.halfExtents[0] + 0.8, 0, 0).applyQuaternion(v.currQuat).add(v.currPos);
      p.teleport(_v.x, _v.z, Math.max(0, v.currPos.y - 0.6));
      this.fade.classList.remove('show');
    }
  }

  private rent(s: Stand): void {
    const ctx = this.ctx;
    const p = ctx.player;
    const r = canRent(this.rental, p.money, ctx.wanted.stars);
    if (r !== 'ok') {
      ctx.hud.toast(r === 'wanted' ? 'Clerk: "Not with the cops after you!"' : `You need ${this.money(this.rental.price)}`, 'warn');
      return;
    }
    // return the last one (if nobody's on it)
    if (this.rented && this.rented.driver === 'none' && p.vehicle !== this.rented && !this.rented.exploded) ctx.vehicles.remove(this.rented);
    p.money -= this.rental.price;
    const v = ctx.vehicles.spawn(this.rental.vehicle, s.spawnX, s.spawnZ, 0);
    this.rented = v;
    ctx.hud.toast(`Rented! Your ${this.rental.vehicle === 'scooter' ? 'scooter' : 'bike'} is parked right here: F to ride`, 'info');
  }

  private money(a: number): string {
    return formatMoney(a, this.ctx.theme.country);
  }

  render(dt: number): void {
    const tr = this.trip;
    if (tr && tr.phase === 'ride') {
      // the camera settles in behind the cab
      const cr = this.ctx.cameraRig;
      let d = tr.v.yaw - cr.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      cr.yaw += d * Math.min(1, dt * 2);
    }
  }

  /** Debug: stand next to the nearest hailable cab (spawning one in traffic if needed). Fixed step only. */
  debugHail(): void {
    const ctx = this.ctx;
    const p = ctx.player;
    let best: Vehicle | null = null, bd = Infinity;
    for (const v of ctx.vehicles.list) {
      if (v.driver !== 'traffic' || !isHailable(v.cfg.id)) continue;
      const d = v.position.distanceTo(p.position);
      if (d < bd) { bd = d; best = v; }
    }
    if (!best) return ctx.hud.toast('No cabs in traffic right now', 'info');
    _v.set(best.cfg.halfExtents[0] + 1.2, 0, 0).applyQuaternion(best.currQuat).add(best.currPos);
    p.teleport(_v.x, _v.z);
    best.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
  }

  debugGotoStand(): void {
    const s = this.stands[0];
    if (s && !this.ctx.player.inVehicle) this.ctx.player.teleport(s.x + 1, s.z + 1);
  }

  dispose(): void {
    this.ctx.scene.remove(this.group);
    for (const d of this.disposables) d.dispose();
    this.fade.remove();
  }
}

const _v = new THREE.Vector3();
