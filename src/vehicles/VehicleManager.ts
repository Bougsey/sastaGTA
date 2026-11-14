import * as THREE from 'three';
import type { GameContext } from '../core/GameContext';
import { CIVILIAN_COLORS, VEHICLE_CONFIGS } from './configs';
import { resolveVehicleId } from './resolveVehicle';
import { pickTraffic } from '../world/theme';
import { Vehicle } from './Vehicle';
import { explosionDamage, explosionImpulse } from './damage';
import { mulberry32 } from '../world/CityGen';
import { liveryFor } from './liveries';

const _d = new THREE.Vector3();
const _qi = new THREE.Quaternion();

export class VehicleManager {
  readonly list: Vehicle[] = [];
  private offExplosion: () => void;
  private wreckTimers = new Map<Vehicle, number>();

  constructor(private ctx: GameContext) {
    this.offExplosion = ctx.bus.on('explosion', (e) => this.onExplosion(e.position, e.radius, e.damage, e.byPlayer));
  }

  spawn(configId: string, x: number, z: number, yaw: number, color?: number): Vehicle {
    const cfg = VEHICLE_CONFIGS[configId] ?? VEHICLE_CONFIGS.sedan;
    const official = cfg.body.style === 'police' || !!cfg.heli?.police || !!cfg.boat?.police || !!cfg.service;
    // city liveries (autos, cabs, buses) and the local colour mix (India kit, see liveries.ts)
    const livery = official ? null : liveryFor(cfg.id, this.ctx.theme?.id ?? 'sasta', Math.random());
    const c = color ?? (official ? cfg.body.color : livery ?? CIVILIAN_COLORS[Math.floor(Math.random() * CIVILIAN_COLORS.length)]);
    const v = new Vehicle(this.ctx, cfg, c, x, z, yaw);
    this.list.push(v);
    return v;
  }

  remove(v: Vehicle): void {
    const i = this.list.indexOf(v);
    // already removed (two systems both letting go of the same car): disposing twice would
    // free its Rapier body twice and crash the physics world
    if (i < 0) return;
    this.list.splice(i, 1);
    this.wreckTimers.delete(v);
    v.dispose();
  }

  /** Parked cars along the curbs, deterministic per seed. */
  spawnParked(count: number, seed = 7): void {
    const L = this.ctx.layout;
    const rand = mulberry32(seed);
    // Indian cities: parked half up on the footpath
    const curb = L.roadWidth / 2 - (this.ctx.theme?.country === 'india' ? 0.5 : 1.4);
    let placed = 0, guard = 0;
    while (placed < count && guard++ < count * 20) {
      const alongX = rand() < 0.5;
      const roadIdx = Math.floor(rand() * (L.n + 1));
      const seg = Math.floor(rand() * L.n);
      const t = 0.2 + rand() * 0.6;
      const side = rand() < 0.5 ? -1 : 1;
      const a = L.roadCenters[seg] + L.roadWidth / 2;
      const b = L.roadCenters[seg + 1] - L.roadWidth / 2;
      const along = a + (b - a) * t;
      const across = L.roadCenters[roadIdx] + side * curb;
      const x = alongX ? along : across;
      const z = alongX ? across : along;
      // keep away from the spawn point and other cars
      if (Math.hypot(x - L.spawn.x, z - L.spawn.z) < 14) continue;
      if (this.list.some((v) => v.position.distanceToSquared(_d.set(x, v.position.y, z)) < 49)) continue;
      // Right-hand traffic: parked facing the direction of their lane
      const yaw = alongX ? (side > 0 ? Math.PI / 2 : -Math.PI / 2) : side > 0 ? Math.PI : 0;
      let type = resolveVehicleId(pickTraffic(this.ctx.theme, rand()), VEHICLE_CONFIGS);
      if (VEHICLE_CONFIGS[type]?.body.style === 'bus') type = 'hatch'; // no buses parked at the kerb
      this.spawn(type, x, z, yaw);
      placed++;
    }
  }

  /** Nearest drivable vehicle whose driver door is within `radius` of `pos`. */
  findEnterable(pos: THREE.Vector3, radius: number): Vehicle | null {
    let best: Vehicle | null = null;
    let bd = radius * radius;
    for (const v of this.list) {
      if (!v.drivable || v.driver === 'player') continue;
      // distance to the vehicle's side, not its centre (so a bus, tank or plane can be boarded anywhere along it)
      _d.copy(pos).sub(v.position).applyQuaternion(_qi.copy(v.currQuat).invert());
      const [hx, hy, hz] = v.cfg.halfExtents;
      const ex = Math.max(0, Math.abs(_d.x) - hx), ey = Math.max(0, Math.abs(_d.y) - hy - 1), ez = Math.max(0, Math.abs(_d.z) - hz);
      const reach = radius - Math.min(1.4, Math.max(hx, hz) * 0.5);
      const d = (ex * ex + ey * ey + ez * ez) * ((radius * radius) / (reach * reach));
      if (d < bd) {
        bd = d;
        best = v;
      }
    }
    return best;
  }

  /** Fixed step: controller inputs, before world.step(). */
  update(dt: number): void {
    for (const v of this.list) {
      if (v.driver === 'none' && v.body.isSleeping()) continue;
      v.fixedUpdate(dt);
    }
  }

  afterStep(dt: number): void {
    for (const v of this.list) v.afterStep(dt);
    // Wrecks far from the player get cleaned up after a while
    const p = this.ctx.player.position;
    for (const v of [...this.list]) {
      if (!v.exploded && !v.flooded) continue;
      const t = (this.wreckTimers.get(v) ?? 0) + dt;
      this.wreckTimers.set(v, t);
      if (t > 40 && v.position.distanceTo(p) > 60) this.remove(v);
    }
  }

  render(alpha: number, time: number, night: number): void {
    for (const v of this.list) v.render(alpha, time, night);
  }

  private onExplosion(pos: THREE.Vector3, radius: number, damage: number, byPlayer: boolean): void {
    for (const v of this.list) {
      _d.subVectors(v.position, pos);
      const dist = _d.length();
      if (dist < 0.01) continue; // the exploding vehicle itself
      const imp = explosionImpulse(dist, radius);
      if (imp > 0) {
        _d.normalize();
        _d.y = Math.max(0.4, _d.y);
        const m = v.cfg.mass * imp;
        v.body.applyImpulse({ x: _d.x * m, y: _d.y * m, z: _d.z * m }, true);
      }
      const dmg = explosionDamage(dist, radius, damage);
      if (dmg > 0) v.applyDamage(dmg, byPlayer, 'blast');
    }
  }

  dispose(): void {
    this.offExplosion();
    for (const v of [...this.list]) this.remove(v);
  }
}
