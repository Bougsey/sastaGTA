import * as THREE from 'three';
import type { GameContext } from '../core/GameContext';
import type { Vehicle } from '../vehicles/Vehicle';
import { nearestNode } from '../world/CityGen';
import { obstacleAhead, speedTo, steerTo } from './aiDriving';
import { closeIncident, createDispatch, medicHeal, nextIncident, report, SERVICE_VEHICLE, type Incident, type ServiceKind } from './emergencyLogic';

interface Unit {
  v: Vehicle;
  kind: ServiceKind;
  inc: Incident;
  state: 'driving' | 'onScene' | 'leaving';
  timer: number;
  /** graph navigation (same scheme as the police) */
  target: number;
  prev: number;
  goal: number;
  scan: number;
  obstacle: number;
  stuck: number;
  reverse: number;
  work: number;
  sprayT: number;
  /** reached the junction nearest the scene: driving straight to it now */
  approach: boolean;
}

/** how long a crew works a scene (s) */
const SCENE_TIME: Record<ServiceKind, number> = { fire: 14, medical: 12 };
/** units give up on a call they can't reach in this long (s) */
const GIVE_UP = 90;
const _v = new THREE.Vector3();
const _n = new THREE.Vector3();

/**
 * Emergency services: explosions and burning cars call a fire engine, people down call an
 * ambulance. Units come from out of sight, drive the street grid with lights and sirens,
 * work the scene (hosing burning cars out, reviving the injured, patching up a hurt player
 * standing close), then leave. They're ordinary vehicles: you can steal one.
 */
export class Emergency {
  readonly dispatch = createDispatch();
  readonly units: Unit[] = [];
  private offs: (() => void)[] = [];
  private scanTimer = 0;
  /** stats for the debug overlay */
  sent = 0;
  revived = 0;
  doused = 0;

  constructor(private ctx: GameContext) {
    this.offs.push(
      ctx.bus.on('explosion', (e) => report(this.dispatch, 'fire', e.position.x, e.position.z, ctx.time)),
      ctx.bus.on('pedKilled', (e) => report(this.dispatch, 'medical', e.position.x, e.position.z, ctx.time)),
    );
  }

  /** The player took one of our vehicles (carjack): the crew gives up the call. */
  release(v: Vehicle): void {
    const i = this.units.findIndex((u) => u.v === v);
    if (i < 0) return;
    this.units[i].inc.assigned = false;
    this.units.splice(i, 1);
    v.sirenOn = false;
  }

  /** Fixed step. */
  update(dt: number): void {
    const ctx = this.ctx;
    // burning cars call the fire brigade too (not only explosions)
    this.scanTimer -= dt;
    if (this.scanTimer <= 0) {
      this.scanTimer = 1;
      for (const v of ctx.vehicles.list) if (!v.exploded && v.health <= 0 && !v.cfg.heli && !v.cfg.boat) report(this.dispatch, 'fire', v.position.x, v.position.z, ctx.time);
    }
    // one unit per service at a time
    for (const kind of ['fire', 'medical'] as ServiceKind[]) {
      if (this.units.some((u) => u.kind === kind)) continue;
      const inc = nextIncident(this.dispatch, kind, ctx.time);
      if (inc) this.send(kind, inc);
    }
    for (let i = this.units.length - 1; i >= 0; i--) {
      const u = this.units[i];
      if (u.v.exploded || u.v.driver !== 'service' || !ctx.vehicles.list.includes(u.v)) {
        // wrecked or taken: the call goes back on the board
        u.inc.assigned = false;
        this.units.splice(i, 1);
        continue;
      }
      if (!this.tick(u, dt)) {
        this.units.splice(i, 1);
        ctx.vehicles.remove(u.v);
      }
    }
  }

  private send(kind: ServiceKind, inc: Incident): void {
    const ctx = this.ctx;
    const L = ctx.layout;
    const pl = ctx.player.position;
    // start on a road node a fair way off, ideally out of the player's sight
    let best = -1;
    let bestScore = Infinity;
    L.nodes.forEach((n, i) => {
      const d = Math.hypot(n.x - inc.x, n.z - inc.z);
      if (d < 110 || d > 260) return;
      const dp = Math.hypot(n.x - pl.x, n.z - pl.z);
      const score = d + (dp < 90 ? 400 : 0);
      if (score < bestScore && !ctx.vehicles.list.some((o) => Math.hypot(o.position.x - n.x, o.position.z - n.z) < 10)) {
        bestScore = score;
        best = i;
      }
    });
    if (best < 0) return;
    const nd = L.nodes[best];
    const goal = nearestNode(L, inc.x, inc.z);
    const toward = nd.neighbors.reduce((b, n) => (Math.hypot(L.nodes[n].x - inc.x, L.nodes[n].z - inc.z) < Math.hypot(L.nodes[b].x - inc.x, L.nodes[b].z - inc.z) ? n : b), nd.neighbors[0]);
    const tn = L.nodes[toward];
    const v = ctx.vehicles.spawn(SERVICE_VEHICLE[kind], nd.x, nd.z, Math.atan2(tn.x - nd.x, tn.z - nd.z));
    v.driver = 'service';
    v.sirenOn = true;
    inc.assigned = true;
    this.units.push({ v, kind, inc, state: 'driving', timer: 0, target: toward, prev: best, goal, scan: 0, obstacle: Infinity, stuck: 0, reverse: 0, work: 0, sprayT: 0, approach: false });
    this.sent++;
  }

  /** Drives / works one unit. Returns false when it should be removed. */
  private tick(u: Unit, dt: number): boolean {
    const ctx = this.ctx;
    const v = u.v;
    u.timer += dt;
    const dInc = Math.hypot(u.inc.x - v.currPos.x, u.inc.z - v.currPos.z);
    if (u.state === 'driving') {
      if (u.timer > GIVE_UP) return this.leave(u);
      // close enough: pull up near the scene
      if (dInc < 26 || u.approach) {
        u.approach = true;
        const stopAt = u.kind === 'fire' ? 11 : 8;
        steerTo(v, u.inc.x, u.inc.z, 2.4);
        speedTo(v, dInc > stopAt ? Math.min(9, (dInc - stopAt) * 1.2 + 2) : 0);
        // blocked short of it (the wreck, other cars): close enough to work from
        u.stuck = Math.abs(v.speed) < 0.8 && dInc < 22 ? u.stuck + dt : 0;
        if ((dInc <= stopAt + 0.5 && Math.abs(v.speed) < 1.5) || u.stuck > 2) {
          u.stuck = 0;
          u.state = 'onScene';
          u.timer = 0;
          v.controls.throttle = v.controls.brake = 0;
          v.controls.handbrake = true;
        }
        return true;
      }
      this.navigate(u, dt, 19);
      return true;
    }
    if (u.state === 'onScene') {
      speedTo(v, 0);
      u.work -= dt;
      if (u.kind === 'fire') {
        // hose: water arcing from the engine toward the fire
        u.sprayT -= dt;
        if (u.sprayT <= 0) {
          u.sprayT = 0.05;
          _n.set(u.inc.x - v.currPos.x, 0, u.inc.z - v.currPos.z).normalize();
          _v.set(v.currPos.x + _n.x * 2, v.currPos.y + 1.6, v.currPos.z + _n.z * 2);
          ctx.effects.hose(_v, _n.x, _n.z, Math.min(1, dInc / 14));
        }
        if (u.work <= 0) {
          u.work = 0.5;
          for (const o of ctx.vehicles.list) {
            if (Math.hypot(o.position.x - u.inc.x, o.position.z - u.inc.z) < 22 && o.extinguish()) {
              this.doused++;
              ctx.effects.smoke(o.position, 1, false);
            }
          }
        }
      } else {
        if (u.work <= 0) {
          u.work = 1.5;
          const r = ctx.peds.reviveNear(u.inc.x, u.inc.z, 24);
          if (r) {
            this.revived++;
            _v.set(r.x, 1, r.z);
            ctx.effects.heal(_v);
          }
        }
        // a hurt player standing by the ambulance gets patched up
        const p = ctx.player;
        if (p.mode === 'onFoot') {
          const d = Math.hypot(p.position.x - v.currPos.x, p.position.z - v.currPos.z);
          const h = medicHeal(p.health, p.maxHealth, d);
          if (h > p.health) {
            p.health = h;
            ctx.hud.toast('The paramedics patched you up', 'info');
            _v.set(p.position.x, p.position.y + 1, p.position.z);
            ctx.effects.heal(_v);
          }
        }
      }
      if (u.timer > SCENE_TIME[u.kind]) return this.leave(u);
      return true;
    }
    // leaving: drive off and vanish once well away from the player
    const dp = v.position.distanceTo(ctx.player.position);
    if (dp > 170 || (u.timer > 75 && dp > 60)) return false;
    this.navigate(u, dt, 15);
    return true;
  }

  private leave(u: Unit): boolean {
    const ctx = this.ctx;
    const L = ctx.layout;
    closeIncident(this.dispatch, u.inc.id);
    u.state = 'leaving';
    u.timer = 0;
    u.v.sirenOn = false;
    u.v.controls.handbrake = false;
    u.reverse = 2.2; // parked nose-in at the scene: back out first
    // head for a node far from the player
    const pl = ctx.player.position;
    let far = u.goal, fd = -1;
    for (let i = 0; i < L.nodes.length; i++) {
      const d = Math.hypot(L.nodes[i].x - pl.x, L.nodes[i].z - pl.z);
      if (d > fd && d < 400) {
        fd = d;
        far = i;
      }
    }
    u.goal = far;
    return true;
  }

  /** Street-grid driving toward `u.goal` (neighbour closest to the goal at each junction). */
  private navigate(u: Unit, dt: number, cruise: number): void {
    const ctx = this.ctx;
    const L = ctx.layout;
    const v = u.v;
    const nd = L.nodes[u.target];
    if (u.reverse > 0) {
      // back up while swinging the nose toward where we're going (steerTo flips for reverse)
      u.reverse -= dt;
      steerTo(v, nd.x, nd.z, 3);
      if (v.speed > -0.5) v.controls.steer = -v.controls.steer;
      v.controls.throttle = 0;
      v.controls.brake = 0.8;
      v.controls.handbrake = false;
      return;
    }
    if (Math.hypot(nd.x - v.currPos.x, nd.z - v.currPos.z) < 9) {
      // at the junction by the scene: the last bit is a straight run to it
      if (u.target === u.goal && u.state === 'driving') {
        u.approach = true;
        return;
      }
      const g = L.nodes[u.goal];
      const options = nd.neighbors.filter((n) => n !== u.prev || nd.neighbors.length === 1);
      let best = options[0], bd = Infinity;
      for (const n of options) {
        const c = L.nodes[n];
        const d = n === u.goal ? -1 : Math.hypot(c.x - g.x, c.z - g.z);
        if (d < bd) { bd = d; best = n; }
      }
      u.prev = u.target;
      u.target = best;
    }
    const t = L.nodes[u.target];
    // keep to the right-hand lane
    const dx = t.x - v.currPos.x, dz = t.z - v.currPos.z;
    const dl = Math.hypot(dx, dz) || 1;
    const lane = L.roadWidth / 4;
    const err = Math.abs(steerTo(v, t.x - (dz / dl) * lane * 0.6, t.z + (dx / dl) * lane * 0.6, 2.4));
    let desired = cruise - Math.min(cruise * 0.55, err * 16);
    u.scan -= dt;
    if (u.scan <= 0) {
      u.scan = 0.2;
      u.obstacle = obstacleAhead(ctx, v, 5 + Math.abs(v.speed) * 0.7);
    }
    const wanted = desired;
    if (u.obstacle < Infinity) desired = Math.min(desired, Math.max(0, (u.obstacle - 2.5) * 0.8));
    speedTo(v, desired);
    // jammed (blocked or nosed into something): back up a bit
    if (Math.abs(v.speed) < 0.8 && wanted > 3) {
      u.stuck += dt;
      if (u.stuck > 3) {
        u.stuck = 0;
        u.reverse = 2.2;
      }
    } else u.stuck = 0;
  }

  dispose(): void {
    for (const o of this.offs) o();
    this.units.length = 0;
  }
}
