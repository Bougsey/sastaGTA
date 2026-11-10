import * as THREE from 'three';
import type { GameContext } from '../core/GameContext';
import type { Vehicle } from '../vehicles/Vehicle';
import { VEHICLE_CONFIGS } from '../vehicles/configs';
import { resolveVehicleId } from '../vehicles/resolveVehicle';
import { pickTraffic } from '../world/theme';
import { lightFor } from '../world/CityGen';
import { junctionControl, type JunctionControl } from '../world/india/density';
import { obstacleAhead, speedTo, steerTo } from './aiDriving';
import { shouldYield, YIELD_SHIFT, YIELD_SPEED } from './yieldLogic';

const _sf = new THREE.Vector3();

interface TrafficAI {
  from: number;
  to: number;
  next: number;
  cruise: number;
  stuck: number;
  reverse: number;
  panic: number;
  obstacle: number;
  scanTimer: number;
}

const _v = new THREE.Vector3();

export class Traffic {
  readonly cars: Vehicle[] = [];
  private spawnTimer = 0;

  /** per junction: signals, a traffic cop, or nothing (Indian cities, see world/india/density) */
  readonly control: JunctionControl[];

  constructor(private ctx: GameContext) {
    this.control = ctx.layout.nodes.map((nd) => junctionControl(ctx.theme, nd.i, nd.j));
  }

  private ai(v: Vehicle): TrafficAI {
    return v.ai as TrafficAI;
  }

  private pickNext(from: number, at: number): number {
    const nb = this.ctx.layout.nodes[at].neighbors.filter((n) => n !== from);
    if (!nb.length) return from;
    // prefer going straight a bit more often
    const L = this.ctx.layout;
    const a = L.nodes[from], b = L.nodes[at];
    const straight = nb.find((n) => {
      const c = L.nodes[n];
      return (c.i - b.i === b.i - a.i) && (c.j - b.j === b.j - a.j);
    });
    if (straight !== undefined && Math.random() < 0.5) return straight;
    return nb[Math.floor(Math.random() * nb.length)];
  }

  spawnOnEdge(from: number, to: number, t: number): Vehicle | null {
    const L = this.ctx.layout;
    const A = L.nodes[from], B = L.nodes[to];
    const dx = B.x - A.x, dz = B.z - A.z;
    const len = Math.hypot(dx, dz);
    const fx = dx / len, fz = dz / len;
    const lane = L.roadWidth / 4;
    const x = A.x + fx * len * t - fz * lane;
    const z = A.z + fz * len * t + fx * lane;
    for (const o of this.ctx.vehicles.list) if (Math.hypot(o.position.x - x, o.position.z - z) < 9) return null;
    // the city's traffic mix (autos, scooters, buses in India) (unknown ids fall back to the closest existing config)
    const type = resolveVehicleId(pickTraffic(this.ctx.theme, Math.random()), VEHICLE_CONFIGS);
    const v = this.ctx.vehicles.spawn(type, x, z, Math.atan2(fx, fz));
    v.driver = 'traffic';
    const ai: TrafficAI = { from, to, next: this.pickNext(from, to), cruise: 9 + Math.random() * 4, stuck: 0, reverse: 0, panic: 0, obstacle: Infinity, scanTimer: Math.random() * 0.2 };
    v.ai = ai;
    this.cars.push(v);
    return v;
  }

  /** Player is stealing this car: the driver jumps out and runs. */
  ejectDriver(v: Vehicle): void {
    const i = this.cars.indexOf(v);
    if (i >= 0) this.cars.splice(i, 1);
    v.driver = 'none';
    v.ai = null;
    _v.set(v.cfg.halfExtents[0] + 0.8, 0, 0).applyQuaternion(v.currQuat).add(v.currPos);
    const p = this.ctx.player.position;
    this.ctx.peds.spawnFleeing(_v.x, _v.z, p.x, p.z);
  }

  onVehicleShot(v: Vehicle): void {
    if (v.driver === 'traffic' && v.ai) this.ai(v).panic = 12;
  }

  update(dt: number): void {
    const ctx = this.ctx;
    const L = ctx.layout;
    const pl = ctx.player.position;

    // Clean up cars that are no longer ours
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const v = this.cars[i];
      const far = v.position.distanceTo(pl) > 190;
      if (v.exploded || v.driver !== 'traffic') {
        if (v.driver === 'traffic') v.driver = 'none';
        this.cars.splice(i, 1);
        continue;
      }
      if (far) {
        this.cars.splice(i, 1);
        ctx.vehicles.remove(v);
      }
    }

    // Keep the population topped up
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0 && this.cars.length < ctx.quality.trafficCount && !ctx.interiors.inside) {
      this.spawnTimer = 0.7;
      for (let tries = 0; tries < 6; tries++) {
        const from = Math.floor(Math.random() * L.nodes.length);
        const nbs = L.nodes[from].neighbors;
        const to = nbs[Math.floor(Math.random() * nbs.length)];
        const A = L.nodes[from], B = L.nodes[to];
        const t = 0.25 + Math.random() * 0.5;
        const x = A.x + (B.x - A.x) * t, z = A.z + (B.z - A.z) * t;
        const d = Math.hypot(x - pl.x, z - pl.z);
        if (d < 60 || d > 150) continue;
        if (this.spawnOnEdge(from, to, t)) break;
      }
    }

    // emergency vehicles with sirens on (police cars, ambulances, fire engines): cars pull over
    this.sirens.length = 0;
    for (const pc of ctx.police.cars) if (pc.sirenOn && Math.abs(pc.speed) > 4) this.sirens.push(pc);
    for (const u of ctx.emergency.units) if (u.v.sirenOn && Math.abs(u.v.speed) > 4) this.sirens.push(u.v);
    for (const v of this.cars) this.drive(v, dt);
  }

  /** moving vehicles with a siren on (refreshed every update) */
  private sirens: Vehicle[] = [];

  /** Is a siren coming up behind this car? */
  private yielding(v: Vehicle, dx: number, dz: number): boolean {
    for (const s of this.sirens) {
      if (s === v) continue;
      s.forward(_sf);
      const l = Math.hypot(_sf.x, _sf.z) || 1;
      if (shouldYield(v.currPos.x, v.currPos.z, dx, dz, s.currPos.x, s.currPos.z, _sf.x / l, _sf.z / l)) return true;
    }
    return false;
  }

  private drive(v: Vehicle, dt: number): void {
    const ctx = this.ctx;
    const L = ctx.layout;
    const ai = this.ai(v);
    const A = L.nodes[ai.from], B = L.nodes[ai.to];
    let dx = B.x - A.x, dz = B.z - A.z;
    const len = Math.hypot(dx, dz);
    dx /= len; dz /= len;
    const lane = L.roadWidth / 4;
    const px = v.currPos.x - A.x, pz = v.currPos.z - A.z;
    const t = px * dx + pz * dz;
    const remaining = len - t;
    const speed = Math.abs(v.speed);
    ai.panic = Math.max(0, ai.panic - dt);
    const cruise = ai.cruise * (ai.panic > 0 ? 1.7 : 1);

    // Reversing out of a jam
    if (ai.reverse > 0) {
      ai.reverse -= dt;
      v.controls.throttle = 0;
      v.controls.brake = 0.7;
      v.controls.handbrake = false;
      v.controls.steer = 0.6;
      return;
    }

    let tx: number, tz: number;
    const turnZone = L.roadWidth / 2 + 3;
    // a siren behind: ease over to the kerb and slow right down until it's past
    const yieldNow = this.sirens.length > 0 && this.yielding(v, dx, dz);
    if (remaining < turnZone) {
      // inside the intersection: aim for the start of the next lane
      const C = L.nodes[ai.next];
      let ex = C.x - B.x, ez = C.z - B.z;
      const el = Math.hypot(ex, ez) || 1;
      ex /= el; ez /= el;
      tx = B.x + ex * (L.roadWidth / 2 + 2) - ez * lane;
      tz = B.z + ez * (L.roadWidth / 2 + 2) + ex * lane;
      const ndx = v.currPos.x - B.x, ndz = v.currPos.z - B.z;
      if (ndx * ex + ndz * ez > L.roadWidth / 2 - 1) {
        // made the turn: advance to the next edge
        ai.from = ai.to;
        ai.to = ai.next;
        ai.next = this.pickNext(ai.from, ai.to);
      }
    } else {
      const look = Math.min(remaining - turnZone + 2, 6 + speed * 0.7);
      const off = lane + (yieldNow ? YIELD_SHIFT : 0);
      tx = A.x + dx * (t + look) - dz * off;
      tz = A.z + dz * (t + look) + dx * off;
    }
    steerTo(v, tx, tz);

    // Desired speed: cruise, slow for turns, stop at red lights and for obstacles
    let desired = cruise * (yieldNow ? YIELD_SPEED : 1);
    const C = L.nodes[ai.next];
    const turning = Math.abs((C.x - B.x) * dz - (C.z - B.z) * dx) > 1;
    if (turning && remaining < 30) desired = Math.min(desired, 6 + Math.max(0, remaining - turnZone) * 0.3);
    const stopLine = L.roadWidth / 2 + 2.5;
    if (ai.panic <= 0 && this.control[ai.to] === 'signal' && remaining > stopLine - 1.5 && remaining < 40) {
      const axis = Math.abs(dx) > 0.5 ? 'x' : 'z';
      const light = lightFor(ctx.time, ai.to, axis);
      const canStop = remaining - stopLine > speed * speed / 12;
      if (light === 'red' || (light === 'yellow' && canStop)) desired = Math.min(desired, Math.max(0, (remaining - stopLine) * 0.5));
    }
    ai.scanTimer -= dt;
    if (ai.scanTimer <= 0) {
      ai.scanTimer = 0.15;
      ai.obstacle = obstacleAhead(ctx, v, 5 + speed * 1.3);
    }
    if (ai.obstacle < Infinity) desired = Math.min(desired, Math.max(0, (ai.obstacle - 2.5) * 0.7));
    speedTo(v, desired);
    if (ai.obstacle < 1.8 && Math.abs(v.speed) < 1) v.controls.handbrake = true;

    // Stuck detection (wants to move but can't)
    if (desired > 3 && speed < 0.4) {
      ai.stuck += dt;
      if (ai.stuck > 3.5) {
        ai.reverse = 1.4;
        ai.stuck = 0;
      }
    } else ai.stuck = Math.max(0, ai.stuck - dt * 2);
  }

  dispose(): void {
    this.cars.length = 0;
  }
}
