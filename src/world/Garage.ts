import * as THREE from 'three';
import type { GameContext } from '../core/GameContext';
import type { Vehicle } from '../vehicles/Vehicle';
import { garageSpot, storable, validateGarage, type GarageSpot, type StoredCar } from './garageLogic';

/**
 * Safehouse garage: a glowing blue bay on the street in front of the safehouse. Stop a car
 * on it to store it (model + paint, saved with the game); come back later and it's parked
 * there waiting. One slot: storing a new car replaces the old one.
 */
export class Garage {
  readonly spot: GarageSpot | null;
  stored: StoredCar | null = null;
  /** the stored car currently in the world (if spawned) */
  private car: Vehicle | null = null;
  private pad: THREE.Mesh | null = null;
  private padMat: THREE.MeshBasicMaterial;
  private cooldown = 0;
  private time = 0;

  constructor(private ctx: GameContext) {
    this.spot = garageSpot(ctx.layout);
    this.padMat = new THREE.MeshBasicMaterial({ color: 0x3ba7ff, transparent: true, opacity: 0.3, depthWrite: false });
    if (this.spot) {
      this.pad = new THREE.Mesh(new THREE.PlaneGeometry(3, 5.6).rotateX(-Math.PI / 2), this.padMat);
      this.pad.position.set(this.spot.x, 0.04, this.spot.z);
      this.pad.rotation.y = this.spot.yaw;
      ctx.scene.add(this.pad);
    }
  }

  /** Fixed step. */
  update(dt: number): void {
    const ctx = this.ctx;
    const sp = this.spot;
    if (!sp) return;
    this.cooldown = Math.max(0, this.cooldown - dt);
    const p = ctx.player;
    const v = p.mode === 'driving' ? p.vehicle : null;
    const d = Math.hypot(p.position.x - sp.x, p.position.z - sp.z);
    // store: stop on the bay in a car that isn't the one already stored
    if (v && d < 3.2 && Math.abs(v.speed) < 2 && this.cooldown <= 0 && v !== this.car) {
      if (!storable(v.cfg.id)) {
        ctx.hud.toast('That one can’t go in the garage', 'warn');
        this.cooldown = 6;
        return;
      }
      this.stored = { id: v.cfg.id, color: v.parts.bodyMat.color.getHex() };
      this.car = v;
      v.repair();
      ctx.hud.toast(`${v.cfg.name} stored in your garage (it'll wait here for you)`, 'info');
      ctx.audio.pickup('cash');
      this.cooldown = 4;
      return;
    }
    // keep the stored car parked here while you're away from it
    if (!this.stored) return;
    const gone = !this.car || this.car.exploded || !ctx.vehicles.list.includes(this.car);
    if (gone && d > 35) {
      if (ctx.vehicles.list.some((o) => Math.hypot(o.position.x - sp.x, o.position.z - sp.z) < 3)) return;
      const c = ctx.vehicles.spawn(this.stored.id, sp.x, sp.z, sp.yaw, this.stored.color);
      this.car = c;
    }
  }

  render(dt: number): void {
    this.time += dt;
    this.padMat.opacity = 0.22 + Math.sin(this.time * 2.5) * 0.08;
  }

  serialize(): StoredCar | null {
    return this.stored ? { ...this.stored } : null;
  }

  load(o: unknown): void {
    this.stored = validateGarage(o);
    this.car = null;
  }

  dispose(): void {
    if (this.pad) {
      this.ctx.scene.remove(this.pad);
      this.pad.geometry.dispose();
    }
    this.padMat.dispose();
  }
}
