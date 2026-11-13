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
import { AUTO_STOP_RATE, busStopAhead, creepSpeed, driverTraits, followGap, junctionYield, kindOf, lateralTarget, peakFactor, probeHalfWidth, type Kind, type Traits } from './indiaTraffic';
import { streetPropLayout } from '../world/propLayout';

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
  /** India rules (null in the US-like city) */
  india: IndiaDriver | null;
}

interface IndiaDriver {
  kind: Kind;
  traits: Traits;
  /** current drift across the lane (-1..1) and when it changes next */
  drift: number;
  driftT: number;
  /** filtering side for two-wheelers (-1 centre line, +1 kerb) */
  side: number;
  /** pulled over (auto pick-up, bus stop, breakdown event): seconds left */
  stopT: number;
  /** a bus doesn't stop at the next stop right away again */
  busCd: number;
  /** riding the wrong side on this edge */
  wrong: boolean;
  /** smoothed lateral offset (m) */
  off: number;
}

const _v = new THREE.Vector3();

export class Traffic {
  readonly cars: Vehicle[] = [];
  private spawnTimer = 0;

  /** per junction: signals, a traffic cop, or nothing (Indian cities, see world/india/density) */
  readonly control: JunctionControl[];
  private indian: boolean;
  /** bus stops (shelters from the street-prop layout) */
  private busStops: { x: number; z: number }[] = [];
  /** debug: India traffic rules on/off */
  chaos = true;
  /** extra stop requests from road events (blocked edges): from-node → to-node keys */
  readonly blockedEdges = new Map<string, { x: number; z: number; r: number }>();

  constructor(private ctx: GameContext) {
    this.control = ctx.layout.nodes.map((nd) => junctionControl(ctx.theme, nd.i, nd.j));
    this.indian = ctx.theme?.country === 'india';
    if (this.indian) this.busStops = streetPropLayout(ctx.layout).filter((p) => p.kind === 'busStop').map((p) => ({ x: p.x, z: p.z }));
  }

  /** how many traffic cars to keep around now (time of day; Indian streets are fuller) */
  target(): number {
    const base = this.ctx.quality.trafficCount;
    if (!this.indian) return base;
    return Math.round(base * 1.3 * peakFactor(this.ctx.env?.timeOfDay ?? 12));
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
    let india: IndiaDriver | null = null;
    if (this.indian) {
      const kind = kindOf(v.cfg.body.style, !!v.cfg.bike);
      const traits = driverTraits(kind, Math.random);
      india = { kind, traits, drift: 0, driftT: Math.random() * 3, side: Math.random() < 0.5 ? -1 : 1, stopT: 0, busCd: 5, wrong: traits.wrongSide && Math.random() < 0.5, off: lane };
    }
    // Indian streets are slower and more varied (bikes nip about, buses lumber)
    const cruise = india ? (india.kind === 'bike' ? 9 + Math.random() * 4 : india.kind === 'bus' || india.kind === 'truck' ? 6 + Math.random() * 2 : 7 + Math.random() * 3) : 9 + Math.random() * 4;
    const ai: TrafficAI = { from, to, next: this.pickNext(from, to), cruise, stuck: 0, reverse: 0, panic: 0, obstacle: Infinity, scanTimer: Math.random() * 0.2, india };
    v.ai = ai;
    this.cars.push(v);
    return v;
  }

  /**
   * The owner got their car back (dragged you out): they jump in and drive off in a hurry
   * along the road the car is facing.
   */
  reclaim(v: Vehicle): void {
    const L = this.ctx.layout;
    let from = 0, bd = Infinity;
    L.nodes.forEach((n, k) => {
      const d = (n.x - v.currPos.x) ** 2 + (n.z - v.currPos.z) ** 2;
      if (d < bd) { bd = d; from = k; }
    });
    const fw = v.forward(_v);
    let to = L.nodes[from].neighbors[0], best = -Infinity;
    for (const n of L.nodes[from].neighbors) {
      const dx = L.nodes[n].x - L.nodes[from].x, dz = L.nodes[n].z - L.nodes[from].z;
      const dot = (dx * fw.x + dz * fw.z) / (Math.hypot(dx, dz) || 1);
      if (dot > best) { best = dot; to = n; }
    }
    if (to === undefined) return;
    v.driver = 'traffic';
    v.ai = { from, to, next: this.pickNext(from, to), cruise: 11, stuck: 0, reverse: 0, panic: 10, obstacle: Infinity, scanTimer: 0, india: null };
    this.cars.push(v);
  }

  /** Set how hard an AI car drives (cruise m/s; panic seconds of reckless driving). */
  setDrive(v: Vehicle, cruise: number, panic: number): void {
    if (v.driver !== 'traffic' || !v.ai) return;
    const a = this.ai(v);
    a.cruise = cruise;
    a.panic = panic;
  }

  /** Player is stealing this car: AI off, it stops; the driver is pulled out by Player (Pedestrians.spawnJacked). */
  seize(v: Vehicle): void {
    const i = this.cars.indexOf(v);
    if (i >= 0) this.cars.splice(i, 1);
    v.driver = 'none';
    v.ai = null;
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
    if (this.spawnTimer <= 0 && this.cars.length < this.target() && !ctx.interiors.inside) {
      this.spawnTimer = this.indian ? 0.35 : 0.7;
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
    const ind = this.chaos ? ai.india : null;
    if (ind) this.indiaStops(v, ind, dx, dz, remaining, turnZone, t, dt);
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
        if (ai.india) ai.india.wrong = ai.india.traits.wrongSide && Math.random() < 0.5;
      }
    } else {
      const look = Math.min(remaining - turnZone + 2, 6 + speed * 0.7);
      let off = lane + (yieldNow ? YIELD_SHIFT : 0);
      if (ind) off = this.indiaLateral(ind, ai, lane, L.roadWidth / 2, remaining, turnZone, t, dt, yieldNow);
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
    // signals (or the traffic cop's waved phases, same timing) where a junction has them
    if (ai.panic <= 0 && this.control[ai.to] !== 'none' && remaining > stopLine - 1.5 && remaining < 40) {
      const axis = Math.abs(dx) > 0.5 ? 'x' : 'z';
      const light = lightFor(ctx.time, ai.to, axis);
      const canStop = remaining - stopLine > speed * speed / 12;
      if (light === 'red' || (light === 'yellow' && canStop)) desired = Math.min(desired, Math.max(0, (remaining - stopLine) * 0.5));
    }
    // free-for-all junctions: nose in; the bigger / bolder one goes, the other creeps
    if (ind && ai.panic <= 0 && this.control[ai.to] === 'none' && remaining < 16 && remaining > stopLine - 2) {
      if (this.mustGiveWay(v, ai, ind, dx, dz, remaining)) desired = Math.min(desired, creepSpeed(remaining - stopLine));
    }
    if (ind && ind.stopT > 0) desired = 0; // pulled over (auto fare, bus stop)
    if (ind && this.edgeBlocked(v, dx, dz)) desired = 0; // a road event ahead (procession, breakdown)
    ai.scanTimer -= dt;
    if (ai.scanTimer <= 0) {
      ai.scanTimer = 0.15;
      ai.obstacle = obstacleAhead(ctx, v, 5 + speed * 1.3, ind ? probeHalfWidth(ind.kind) : 0.6);
    }
    const gap = ind ? followGap(ind.kind, ind.traits.bold) : 2.5;
    if (ai.obstacle < Infinity) desired = Math.min(desired, Math.max(0, (ai.obstacle - gap) * 0.7));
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

  // ---------------------------------------------------------------- India rules (see indiaTraffic)
  /** pull-overs: an auto stopping for a fare, a bus at a stop */
  private indiaStops(v: Vehicle, ind: IndiaDriver, dx: number, dz: number, remaining: number, turnZone: number, t: number, dt: number): void {
    ind.busCd -= dt;
    if (ind.stopT > 0) {
      ind.stopT -= dt;
      return;
    }
    const midEdge = remaining > turnZone + 8 && t > 10;
    if (ind.kind === 'auto' && midEdge && Math.random() < AUTO_STOP_RATE * dt) ind.stopT = 3 + Math.random() * 4;
    if (ind.kind === 'bus' && ind.busCd <= 0 && midEdge) {
      const L = this.ctx.layout;
      for (const s of this.busStops) {
        if (busStopAhead(v.currPos.x, v.currPos.z, dx, dz, s.x, s.z, L.roadWidth / 2, L.sidewalk) >= 0) {
          ind.stopT = 6 + Math.random() * 5;
          ind.busCd = 30;
          break;
        }
      }
    }
  }

  /** lateral offset from the centre line: weaving, filtering two-wheelers, wrong-siders, pull-overs */
  private indiaLateral(ind: IndiaDriver, ai: TrafficAI, lane: number, halfRoad: number, remaining: number, turnZone: number, t: number, dt: number, yieldNow: boolean): number {
    ind.driftT -= dt;
    if (ind.driftT <= 0) {
      ind.drift = Math.random() * 2 - 1;
      ind.driftT = 2 + Math.random() * 4;
    }
    const blocked = ai.obstacle < 10;
    if (blocked && ind.kind === 'bike' && Math.random() < dt * 0.4) ind.side = -ind.side; // try the other gap
    let target = lateralTarget(ind.kind, lane, halfRoad, ind.traits, ind.drift, blocked, ind.side, ind.wrong && remaining > turnZone + 6 && t > 6);
    if (ind.stopT > 0 || yieldNow) target = halfRoad - (ind.kind === 'bus' ? 1.3 : 0.9);
    ind.off += (target - ind.off) * Math.min(1, dt * (ind.kind === 'bike' ? 2.5 : 1.2));
    return ind.off;
  }

  /** at a free-for-all junction: does another vehicle win the nose-in contest? */
  private mustGiveWay(v: Vehicle, ai: TrafficAI, ind: IndiaDriver, dx: number, dz: number, remaining: number): boolean {
    const L = this.ctx.layout;
    const B = L.nodes[ai.to];
    for (const o of this.cars) {
      if (o === v) continue;
      const oa = this.ai(o);
      if (!oa || !oa.india || oa.to !== ai.to) continue;
      const OA = L.nodes[oa.from];
      let odx = B.x - OA.x, odz = B.z - OA.z;
      const ol = Math.hypot(odx, odz) || 1;
      odx /= ol; odz /= ol;
      // only crossing traffic (same-direction cars are handled by the obstacle probe)
      if (Math.abs(odx * dx + odz * dz) > 0.5) continue;
      const orem = (B.x - o.currPos.x) * odx + (B.z - o.currPos.z) * odz;
      if (orem < -2 || orem > 18) continue;
      const fromRight = dx * odz - dz * odx < 0;
      if (junctionYield({ kind: ind.kind, bold: ind.traits.bold, dist: remaining }, { kind: oa.india.kind, bold: oa.india.traits.bold, dist: orem }, fromRight)) return true;
    }
    return false;
  }

  /** a road event blocking the road just ahead of this car */
  private edgeBlocked(v: Vehicle, dx: number, dz: number): boolean {
    for (const b of this.blockedEdges.values()) {
      const ex = b.x - v.currPos.x, ez = b.z - v.currPos.z;
      const along = ex * dx + ez * dz;
      if (along < 0 || along > b.r + 9) continue;
      if (Math.abs(ex * dz - ez * dx) < b.r + 1) return true;
    }
    return false;
  }

  dispose(): void {
    this.cars.length = 0;
  }
}
