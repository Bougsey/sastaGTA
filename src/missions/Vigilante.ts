import type { GameContext } from '../core/GameContext';
import type { Vehicle } from '../vehicles/Vehicle';
import { VEHICLE_MAX_HEALTH } from '../vehicles/damage';
import { callOutcome, reward, targetCar, targetCruise } from './vigilanteLogic';
import { formatMoney } from '../world/travelLogic';

/**
 * Vigilante shifts (vigilanteLogic): J in a police car. Spawns a criminal's car on a road node
 * ahead of you, hands it to the traffic AI in panic mode (fast, reckless), marks it on the
 * minimap, and pays out when you stop it.
 */
export class Vigilante {
  prompt = '';
  readonly blip = { x: 0, z: 0, color: '#ff3b3b', active: false };
  private onDuty = false;
  private level = 0;
  private target: Vehicle | null = null;
  private t = 0;
  private stoppedFor = 0;
  private nextCall = 0;
  /** seconds since you got out of the police car (the shift ends after OFF_CAR_GRACE) */
  private offCar = 0;

  constructor(private ctx: GameContext) {}

  get active(): boolean {
    return this.onDuty;
  }

  private copCar(): Vehicle | null {
    const v = this.ctx.player.mode === 'driving' ? this.ctx.player.vehicle : null;
    return v && v.cfg.body.style === 'police' && !v.cfg.heli && !v.cfg.boat ? v : null;
  }

  private spawnTarget(): boolean {
    const ctx = this.ctx;
    const pl = ctx.player.position;
    const L = ctx.layout;
    // a road node 70-130 m away
    const cands = L.nodes.filter((n) => {
      const d = Math.hypot(n.x - pl.x, n.z - pl.z);
      return d > 70 && d < 130;
    });
    if (!cands.length) return false;
    const n = cands[Math.floor(Math.random() * cands.length)];
    const nb = L.nodes[n.neighbors[Math.floor(Math.random() * n.neighbors.length)]];
    const yaw = nb ? Math.atan2(nb.x - n.x, nb.z - n.z) : 0;
    const v = ctx.vehicles.spawn(targetCar(this.level, Math.random()), n.x, n.z, yaw);
    ctx.traffic.reclaim(v);
    if (!v.ai) {
      ctx.vehicles.remove(v);
      return false;
    }
    this.target = v;
    this.t = 0;
    this.stoppedFor = 0;
    ctx.hud.toast(`Dispatch: suspect fleeing in a ${v.cfg.name}. Stop them! (red blip)`, 'warn');
    return true;
  }

  private stop(msg: string): void {
    this.onDuty = false;
    this.blip.active = false;
    // the criminal calms down and becomes ordinary traffic again
    if (this.target && !this.target.exploded) this.ctx.traffic.setDrive(this.target, 11, 0);
    this.target = null;
    this.ctx.hud.toast(msg, 'info');
  }

  update(dt: number): void {
    const ctx = this.ctx;
    this.prompt = '';
    const car = this.copCar();
    if (!this.onDuty) {
      if (!car || ctx.sideJobs.active || ctx.missions.active) return;
      if (Math.abs(car.speed) < 4) this.prompt = '<kbd>J</kbd> Vigilante: chase down criminals';
      if (!ctx.input.consume('job')) return;
      if (ctx.wanted.stars > 0) {
        ctx.hud.toast('Dispatch won\'t talk to you with the heat on. Lose your wanted level first.', 'warn');
        return;
      }
      this.onDuty = true;
      this.level = 1;
      this.nextCall = 0.5;
      ctx.hud.toast('Vigilante: on duty. Press J again to clock off.', 'info');
      return;
    }
    if (ctx.input.consume('job') || ctx.player.mode === 'dead') return this.stop(`Vigilante shift over: level ${this.level}.`);
    // stepped out (to shoot, or you jacked the suspect's car): a little while to get back in
    this.offCar = car || ctx.player.vehicle === this.target ? 0 : this.offCar + dt;
    if (this.offCar > 12) return this.stop(`You left the police car. Vigilante shift over: level ${this.level}.`);
    if (this.offCar > 0 && this.offCar - dt <= 0) ctx.hud.toast('Get back in a police car within 12 s to stay on duty.', 'warn');
    if (!this.target) {
      this.nextCall -= dt;
      if (this.nextCall <= 0 && !this.spawnTarget()) this.nextCall = 3;
      return;
    }
    const v = this.target;
    this.t += dt;
    // the criminal floors it
    ctx.traffic.setDrive(v, targetCruise(this.level), 10);
    const pl = ctx.player.position;
    const dist = Math.hypot(v.position.x - pl.x, v.position.z - pl.z);
    // you dragged the suspect out and took their car: that's a catch too
    const tookIt = ctx.player.vehicle === v;
    this.stoppedFor = tookIt ? 99 : Math.abs(v.speed) < 1.5 && dist < 12 ? this.stoppedFor + dt : 0;
    this.blip.active = true;
    this.blip.x = v.position.x;
    this.blip.z = v.position.z;
    const end = callOutcome({ healthShare: v.health / VEHICLE_MAX_HEALTH, exploded: v.exploded, stoppedFor: this.stoppedFor, dist, time: this.t });
    if (!end) return;
    this.blip.active = false;
    if (end === 'escaped') {
      this.target = null;
      return this.stop('The suspect got away. Vigilante shift over.');
    }
    const r = reward(this.level);
    ctx.player.money += r.money;
    ctx.bus.emit('xp', { amount: r.xp, label: `Vigilante lvl ${this.level}` });
    ctx.bus.emit('stat', { id: 'vigilante', value: this.level });
    ctx.audio.pickup('cash');
    ctx.hud.toast(`${end === 'wrecked' ? 'Suspect vehicle disabled' : 'Suspect gave up'}! +${formatMoney(r.money, ctx.theme.country)}. Next call coming in…`, 'info');
    // the car stays where it ended up (no driver) unless you're the one driving it now
    if (!v.exploded && !tookIt) ctx.traffic.seize(v);
    this.target = null;
    this.level++;
    this.nextCall = 4;
  }

  dispose(): void {}
}
