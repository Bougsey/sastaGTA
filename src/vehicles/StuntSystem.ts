import * as THREE from 'three';
import { XP } from '../progress/progressLogic';
import type { GameContext } from '../core/GameContext';
import { createStunts, tickStunts, type StuntInput, type StuntState } from './stunts';
import { bigJump, SLOWMO_SCALE, SLOWMO_TIME } from '../character/fallLogic';
import { G, groups } from '../core/Physics';
import type { Vehicle } from './Vehicle';
import { createNearMiss, nearMissCash, nearMissStep, type Nearby } from './nearMissLogic';

const XP_MISS = 8;

const _fwd = new THREE.Vector3();
const _p = new THREE.Vector3();
const _back = new THREE.Vector3();

/**
 * Player-car stunts: drift scoring, airtime bonuses and nitro (Shift / gamepad A while driving).
 * Logic is pure (`stunts.ts`); this wires it to the player's car, money, HUD and FX.
 */
export class StuntSystem {
  readonly state: StuntState = createStunts();
  private input: StuntInput = { vx: 0, vz: 0, fx: 0, fz: 1, x: 0, z: 0, wheels: 4, crashed: false, wantBoost: false, alive: true };
  private car: Vehicle | null = null;
  private lastImpacts = 0;
  /** HUD popup (read by HUD): text + seconds left */
  popup = '';
  popupTimer = 0;
  popupGood = true;
  private fxTimer = 0;
  private smokeTimer = 0;
  totalEarned = 0;

  constructor(private ctx: GameContext) {}

  /** Fixed step (after vehicles.afterStep so wheel contact + impacts are fresh). */
  update(dt: number): void {
    const ctx = this.ctx;
    const p = ctx.player;
    // stunts (nitro, drift, airtime) are for cars; a helicopter is always "in the air"
    const v = p.mode === 'driving' && p.vehicle && !p.vehicle.cfg.heli ? p.vehicle : null;
    this.popupTimer = Math.max(0, this.popupTimer - dt);
    if (v !== this.car) {
      if (this.car) this.car.boost = false;
      this.car = v;
      this.lastImpacts = v ? v.impacts : 0;
      // switching cars cancels any drift/air in progress
      this.state.drifting = false;
      this.state.driftPoints = 0;
      this.state.airTime = 0;
    }
    if (!v) return;
    const lv = v.body.linvel();
    v.forward(_fwd);
    const fl = Math.hypot(_fwd.x, _fwd.z) || 1;
    const i = this.input;
    i.vx = lv.x;
    i.vz = lv.z;
    i.fx = _fwd.x / fl;
    i.fz = _fwd.z / fl;
    i.x = v.position.x;
    i.z = v.position.z;
    i.wheels = v.wheelsInContact;
    i.crashed = v.impacts !== this.lastImpacts;
    this.lastImpacts = v.impacts;
    i.wantBoost = ctx.input.isHeld('sprint') && !ctx.paused;
    i.alive = !v.exploded && v.health > 0;

    const ev = tickStunts(this.state, dt, i);

    // near misses: threading past moving traffic at speed without touching it
    this.nearby.length = 0;
    if (v.wheelsInContact > 0 && Math.hypot(lv.x, lv.z) > 10) {
      const hw = v.cfg.halfExtents[0];
      for (const o of ctx.vehicles.list) {
        if (o === v || o.exploded || o.cfg.heli) continue;
        const dx = o.position.x - v.position.x, dz = o.position.z - v.position.z;
        if (Math.abs(dx) > 12 || Math.abs(dz) > 12) continue;
        const d = Math.hypot(dx, dz);
        if (d > 12) continue;
        const ov = o.body.linvel();
        if (Math.hypot(ov.x, ov.z) < 3) continue; // parked cars don't count
        this.nearby.push({ id: o.id, gap: d - hw - o.cfg.halfExtents[0], rel: Math.hypot(lv.x - ov.x, lv.z - ov.z) });
      }
    }
    const combo = nearMissStep(this.miss, dt, i.crashed, this.nearby);
    if (combo > 0 && !ev) {
      const cash = nearMissCash(combo);
      this.pay(cash);
      this.show(`NEAR MISS${combo > 1 ? ` x${combo}` : ''}<small>+$${cash} &middot; +${XP_MISS} XP</small>`, true);
      ctx.bus.emit('xp', { amount: XP_MISS, label: 'Near miss' });
      ctx.audio.passBy();
      // the driver you just scraped past leans on the horn
      for (const id of this.miss.missed) {
        const o = ctx.vehicles.list.find((x) => x.id === id);
        if (o && o.driver === 'traffic' && Math.random() < 0.7) ctx.audio.horn(o.position);
      }
    }
    // a big, fast jump: time slows for a cinematic moment (once per jump)
    if (v.wheelsInContact > 0) this.jumpSlowed = false;
    else if (!this.jumpSlowed && this.slowmo <= 0 && this.state.airTime > 0.3) {
      const hit = ctx.physics.castRay(v.currPos.x, v.currPos.y, v.currPos.z, 0, -1, 0, 60, groups(G.ALL, G.STATIC), undefined, v.body);
      const h = hit < 0 ? 60 : hit;
      if (bigJump(v.speed, h, this.state.airTime)) {
        this.jumpSlowed = true;
        this.slowmo = SLOWMO_TIME;
        ctx.cameraRig.shake(0.15);
      }
    }
    if (this.slowmo > 0) this.slowmo -= dt / SLOWMO_SCALE; // dt here is already slowed
    if (this.state.boosting && !v.boost) ctx.audio.nitro(v.position);
    v.boost = this.state.boosting;
    if (ev?.kind === 'drift') {
      this.pay(ev.cash);
      const xp = Math.round((ev.points / 100) * XP.driftPer100);
      this.show(`DRIFT ${ev.points.toLocaleString()}<small>+$${ev.cash} &middot; +${xp} XP</small>`, true);
      ctx.bus.emit('xp', { amount: xp, label: 'Drift' });
      ctx.bus.emit('stat', { id: 'bestDrift', value: ev.points });
    } else if (ev?.kind === 'air') {
      this.pay(ev.cash);
      const xp = Math.round(ev.time * XP.airPerSecond);
      this.show(`AIR ${ev.time.toFixed(1)}s &middot; ${Math.round(ev.dist)}m<small>+$${ev.cash} &middot; +${xp} XP</small>`, true);
      ctx.bus.emit('xp', { amount: xp, label: 'Airtime' });
      ctx.bus.emit('stat', { id: 'bestAir', value: ev.time });
    } else if (ev?.kind === 'driftLost') {
      this.show(`DRIFT LOST<small>${ev.points.toLocaleString()} pts</small>`, false);
    }

    // tire smoke from the rear wheels while drifting
    if (v.drifting && v.wheelsInContact >= 2) {
      this.smokeTimer -= dt;
      if (this.smokeTimer <= 0) {
        this.smokeTimer = 0.045;
        const hx = v.cfg.halfExtents[0], rz = v.cfg.wheelRearZ;
        for (const sx of [-1, 1]) {
          _p.set(sx * hx, 0.15, rz).applyQuaternion(v.currQuat).add(v.position);
          _p.y = 0.25;
          ctx.effects.smoke(_p, 0.35, false);
        }
      }
    }

    // exhaust flames while boosting
    if (this.state.boosting) {
      this.fxTimer -= dt;
      if (this.fxTimer <= 0) {
        this.fxTimer = 0.03;
        _back.copy(_fwd).multiplyScalar(-(v.cfg.halfExtents[2] + 0.2));
        _p.copy(v.position).add(_back);
        _p.y += 0.35;
        ctx.effects.fire(_p, 0.35);
      }
    }
  }

  private miss = createNearMiss();
  private nearby: Nearby[] = [];

  /** big-jump slow motion: real seconds left */
  private slowmo = 0;
  private jumpSlowed = false;
  /** game speed multiplier (slow motion over big jumps) */
  get timeScale(): number {
    return this.slowmo > 0 ? SLOWMO_SCALE : 1;
  }

  /** A named trick (bike flips / spins / wheelies): popup, cash and XP. */
  trick(label: string, cash: number, xp: number): void {
    this.pay(cash);
    this.show(`${label}<small>+$${cash} &middot; +${xp} XP</small>`, true);
    this.ctx.bus.emit('xp', { amount: xp, label: 'Stunt' });
  }

  private pay(cash: number): void {
    this.ctx.player.money += cash;
    this.totalEarned += cash;
    this.ctx.audio.pickup('cash');
  }

  private show(html: string, good: boolean): void {
    this.popup = html;
    this.popupTimer = 2.4;
    this.popupGood = good;
  }

  /** Live drift counter for the HUD ("" when not drifting). */
  get liveText(): string {
    const s = this.state;
    if (!s.drifting || s.driftPoints < 20) return '';
    return `${Math.round(s.driftPoints).toLocaleString()}${s.combo > 1 ? ` <b>x${s.combo}</b>` : ''}`;
  }

  get nitro(): number {
    return this.state.nitro;
  }

  dispose(): void {
    if (this.car) this.car.boost = false;
  }
}
