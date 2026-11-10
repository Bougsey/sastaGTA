import * as THREE from 'three';
import type { GameContext } from '../core/GameContext';
import type { Vehicle } from '../vehicles/Vehicle';
import { CharacterModel } from '../character/CharacterRig';
import { generateAppearance } from '../character/appearance';
import { formatMoney } from '../world/travelLogic';
import {
  SIDE_JOBS, STOP_RADIUS, STOP_SPEED, TRIP_MAX, TRIP_MIN, jobForVehicle, kerbAt, parTime, pickStop, timeLimit, tripPay, type NodeLike, type SideJobDef,
} from './sideJobLogic';

type Stage = 'pickup' | 'drop';

const fmtTime = (s: number) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;

/**
 * Vehicle side jobs (see sideJobLogic): taxi / auto / app-cab fares and pizza / dabba / food
 * deliveries, per city. In the right vehicle, press J to go on duty: a GPS waypoint and a
 * light beam mark each stop; stop there to pick up, then drop off. Trips chain until you
 * press J again, leave the vehicle for 10 s, wreck it, or pick up 2 stars.
 */
export class SideJobs {
  /** HUD prompt ("" = none) */
  prompt = '';
  def: SideJobDef | null = null;
  private vehicle: Vehicle | null = null;
  private stage: Stage = 'pickup';
  private target: NodeLike = { x: 0, z: 0 };
  private tripDist = 0;
  private tripTime = 0;
  private startHealth = 0;
  private outOfCar = 0;
  streak = 0;
  private trips = 0;
  private earned = 0;
  private beam: THREE.Mesh;
  private beamMat: THREE.MeshBasicMaterial;
  private passenger: CharacterModel | null = null;
  private hud: HTMLDivElement;
  private lastHud = '';
  private time = 0;

  constructor(private ctx: GameContext, container: HTMLElement) {
    this.beamMat = new THREE.MeshBasicMaterial({ color: 0xffc23e, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide });
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 40, 20, 1, true).translate(0, 20, 0), this.beamMat);
    this.beam.visible = false;
    ctx.scene.add(this.beam);
    this.hud = document.createElement('div');
    this.hud.className = 'sidejob-hud';
    this.hud.style.cssText = 'position:absolute;right:16px;top:96px;max-width:min(320px,calc(100vw - 32px));background:var(--panel);padding:8px 12px;border-radius:4px;font-size:16px;line-height:1.35;display:none;z-index:5;border-left:3px solid #ffc23e';
    container.appendChild(this.hud);
  }

  get active(): boolean {
    return !!this.def;
  }

  // ------------------------------------------------------------------ fixed step
  update(dt: number): void {
    const ctx = this.ctx;
    this.time += dt;
    this.prompt = '';
    const p = ctx.player;
    const v = p.mode === 'driving' ? p.vehicle : null;
    if (!this.def) {
      if (!v || ctx.missions.active || ctx.races.active) return;
      const def = jobForVehicle(ctx.theme.id, v.cfg.id);
      if (!def) return;
      this.prompt = `<kbd>J</kbd> Start ${def.name.toLowerCase()} (earn ${ctx.theme.country === 'usa' ? 'cash' : 'rupees'})`;
      if (ctx.input.consume('job')) this.start(def, v);
      return;
    }
    if (ctx.input.consume('job')) return this.end('You went off duty');
    // the job ends if you ditch or wreck the ride, or the cops get serious
    if (!this.vehicle || !this.vehicle.drivable || !ctx.vehicles.list.includes(this.vehicle)) return this.end('Your ride is wrecked: job over');
    if (ctx.wanted.stars >= 2) return this.end(this.stage === 'drop' && this.def.kind === 'fare' ? 'Your passenger bailed: too much heat' : 'Too much heat: job over');
    if (v !== this.vehicle) {
      this.outOfCar += dt;
      if (this.outOfCar > 10) return this.end('You left your ride: job over');
      this.prompt = `Get back in your ride (${Math.ceil(10 - this.outOfCar)} s)`;
    } else this.outOfCar = 0;
    if (this.stage === 'drop') this.tripTime += dt;
    const veh = this.vehicle;
    const d = Math.hypot(veh.position.x - this.target.x, veh.position.z - this.target.z);
    // switch off the map waypoint just before MapView would toast "reached"
    if (d < 18 && ctx.map.waypoint) ctx.map.clear();
    if (v === veh && d < STOP_RADIUS && Math.abs(veh.speed) < STOP_SPEED) {
      if (this.stage === 'pickup') this.pickedUp();
      else this.delivered();
    }
  }

  private start(def: SideJobDef, v: Vehicle): void {
    this.def = def;
    this.vehicle = v;
    this.streak = 0;
    this.trips = 0;
    this.earned = 0;
    this.outOfCar = 0;
    this.ctx.hud.toast(`${def.name}: on duty. Follow the GPS. J again to stop.`, 'info');
    this.nextPickup();
  }

  private setTarget(t: NodeLike): void {
    this.target = t;
    this.beam.position.set(t.x, 0, t.z);
    this.beam.visible = true;
    this.ctx.map.setWaypoint(t.x, t.z);
  }

  private nextPickup(): void {
    const ctx = this.ctx;
    const L = ctx.layout;
    const pp = ctx.player.position;
    const n = L.nodes[pickStop(L.nodes, pp.x, pp.z, 90, 320, Math.random)];
    this.stage = 'pickup';
    this.setTarget(kerbAt(n, L.roadWidth));
    this.beamMat.color.setHex(0xffc23e);
    if (this.def!.kind === 'fare') this.showPassenger(this.target);
  }

  private showPassenger(at: NodeLike): void {
    const ctx = this.ctx;
    this.passenger?.dispose();
    if (this.passenger) ctx.scene.remove(this.passenger.root);
    const app = generateAppearance(ctx.theme.people, Math.random);
    const m = new CharacterModel(app);
    m.gunVisible = false;
    // face the road (toward the junction centre)
    const yaw = Math.atan2(-ctx.layout.roadWidth, -ctx.layout.roadWidth);
    m.update(at.x, 0.18, at.z, yaw, 0, 0, false, 0, 0, 1 / 60);
    ctx.scene.add(m.root);
    this.passenger = m;
  }

  private hidePassenger(): void {
    if (!this.passenger) return;
    this.ctx.scene.remove(this.passenger.root);
    this.passenger.dispose();
    this.passenger = null;
  }

  private pickedUp(): void {
    const ctx = this.ctx;
    const def = this.def!;
    const L = ctx.layout;
    this.hidePassenger();
    const from = this.target;
    const n = L.nodes[pickStop(L.nodes, from.x, from.z, TRIP_MIN, TRIP_MAX, Math.random)];
    const to = kerbAt(n, L.roadWidth);
    this.tripDist = Math.hypot(to.x - from.x, to.z - from.z);
    this.tripTime = 0;
    this.startHealth = this.vehicle!.health;
    this.stage = 'drop';
    this.setTarget(to);
    this.beamMat.color.setHex(0x3bff9a);
    ctx.audio.door(this.vehicle!.position);
    const msg = def.kind === 'fare' ? 'Passenger in. Drive them to the green marker; quick and smooth pays best.' : `Got the ${def.cargo}. Deliver it in ${fmtTime(timeLimit(this.tripDist))}.`;
    ctx.hud.toast(msg, 'info');
  }

  private delivered(): void {
    const ctx = this.ctx;
    const def = this.def!;
    const damage = Math.max(0, this.startHealth - this.vehicle!.health);
    const r = tripPay({ def, dist: this.tripDist, time: this.tripTime, damage, level: ctx.progress.state.level, streak: this.streak });
    this.streak = r.nextStreak;
    this.trips++;
    this.earned += r.total;
    ctx.player.money += r.total;
    ctx.audio.pickup('cash');
    ctx.bus.emit('xp', { amount: 15 + Math.round(r.total / 25), label: def.kind === 'fare' ? 'Fare' : 'Delivery' });
    const c = ctx.theme.country;
    const parts = [`+${formatMoney(r.total, c)}`];
    if (r.tip > 0) parts.push(`tip ${Math.round(r.tip * 100)}%`);
    if (r.streak > 0) parts.push(`streak +${Math.round(r.streak * 100)}%`);
    if (r.bonus > 0) parts.push(`${this.streak} in a row! +${formatMoney(r.bonus, c)}`);
    if (r.late) parts.push('late: half pay');
    else if (r.cut > 0) parts.push(`crash cut -${Math.round(r.cut * 100)}%`);
    ctx.hud.toast(parts.join(' · '), r.late || r.cut >= 0.3 ? 'warn' : 'info');
    this.nextPickup();
  }

  /** Off duty (also on death / city change via dispose). */
  end(msg: string): void {
    const ctx = this.ctx;
    if (!this.def) return;
    const sum = this.trips ? ` ${this.trips} trip${this.trips > 1 ? 's' : ''}, ${formatMoney(this.earned, ctx.theme.country)} earned.` : '';
    ctx.hud.toast(`${msg}.${sum}`, 'info');
    this.def = null;
    this.vehicle = null;
    this.beam.visible = false;
    this.hidePassenger();
    if (ctx.map.waypoint && Math.hypot(ctx.map.waypoint.x - this.target.x, ctx.map.waypoint.z - this.target.z) < 1) ctx.map.clear();
  }

  // ------------------------------------------------------------------ render
  render(_dt: number): void {
    this.beamMat.opacity = 0.28 + Math.sin(this.time * 3) * 0.08;
    let html = '';
    if (this.def) {
      const def = this.def;
      const c = this.ctx.theme.country;
      const where = this.stage === 'pickup' ? `${def.pickupLabel}: follow the GPS (yellow beam)` : def.kind === 'fare' ? 'Drop-off: green beam' : `Deliver the ${def.cargo}: green beam`;
      let clock = '';
      if (this.stage === 'drop') {
        clock = def.kind === 'delivery' ? `Time left ${fmtTime(timeLimit(this.tripDist) - this.tripTime)}` : `Meter ${fmtTime(this.tripTime)} (par ${fmtTime(parTime(this.tripDist))})`;
      }
      html = `<b>${def.name}</b><br>${where}${clock ? `<br>${clock}` : ''}<br>Trips ${this.trips} · streak ${this.streak} · ${formatMoney(this.earned, c)}<br><small>J: go off duty</small>`;
    }
    if (html !== this.lastHud) {
      this.lastHud = html;
      this.hud.innerHTML = html;
      this.hud.style.display = html ? '' : 'none';
    }
  }

  /** Debug (fixed step): spawn this city's job vehicle `which`, put the player in, go on duty. */
  debugStart(which: number): void {
    const ctx = this.ctx;
    const def = SIDE_JOBS[ctx.theme.id][which];
    if (!def) return;
    if (this.def) this.end('Restarting');
    const p = ctx.player;
    if (p.vehicle) {
      p.vehicle.driver = 'none';
      p.vehicle = null;
    }
    const yaw = ctx.cameraRig.yaw;
    const v = ctx.vehicles.spawn(def.vehicles[0], p.position.x + Math.sin(yaw) * 5, p.position.z + Math.cos(yaw) * 5, yaw);
    // same as Game.putPlayerIn
    p.vehicle = v;
    p.state = { mode: 'driving', timer: 0, progress: 1 };
    v.driver = 'player';
    p.collider.setEnabled(false);
    ctx.cameraRig.setMode('vehicle');
    this.start(def, v);
  }

  /** Debug (fixed step): warp the job vehicle onto the current stop. */
  debugSkip(): void {
    if (!this.vehicle) return;
    this.vehicle.placeAt(this.target.x - 3, 1, this.target.z - 3, this.vehicle.yaw);
  }

  dispose(): void {
    this.end('Off duty');
    this.ctx.scene.remove(this.beam);
    this.beam.geometry.dispose();
    this.beamMat.dispose();
    this.hud.remove();
  }
}
