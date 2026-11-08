import * as THREE from 'three';
import type { GameContext } from '../core/GameContext';
import { G, groups, type Collider } from '../core/Physics';
import { WEAPONS, WEAPON_ORDER, type WeaponConfig, type WeaponId } from './weapons/configs';
import { cancelReload, createWeaponState, currentSpread, hitDamage, nextOwned, startReload, tickWeapon, tryFire, type WeaponState } from './weapons/WeaponState';
import { Vehicle } from '../vehicles/Vehicle';

const _o = new THREE.Vector3();
const _d = new THREE.Vector3();
const _p = new THREE.Vector3();
const _n = new THREE.Vector3();
const _muzzle = new THREE.Vector3();
const _tmp = new THREE.Vector3();
const _aim = new THREE.Vector3();
const _hitOut: { collider: Collider | null } = { collider: null };
/** Bullets damage vehicles less than people. */
const VEHICLE_BULLET_SCALE = 0.32;
/** shooting from a moving car is less accurate */
const DRIVEBY_SPREAD = 1.6;
const _qi = new THREE.Quaternion();

export interface HitResult {
  dist: number;
  point: THREE.Vector3;
  kind: 'none' | 'world' | 'vehicle' | 'ped';
  vehicle?: Vehicle;
  ped?: number;
  headshot?: boolean;
}

const _result: HitResult = { dist: 0, point: new THREE.Vector3(), kind: 'none' };

export class Combat {
  readonly states: Record<WeaponId, WeaponState>;
  readonly owned: Record<WeaponId, boolean> = { pistol: true, rifle: true, shotgun: false };
  current: WeaponId = 'pistol';
  /** HUD crosshair spread (radians) */
  spread = 0;
  private triggerHeld = false;
  private fireHoldTimer = 0;

  constructor(private ctx: GameContext) {
    this.states = {
      pistol: createWeaponState(WEAPONS.pistol, 48),
      rifle: createWeaponState(WEAPONS.rifle, 90),
      shotgun: createWeaponState(WEAPONS.shotgun, 18),
    };
  }

  get currentConfig(): WeaponConfig {
    return WEAPONS[this.current];
  }
  get currentState(): WeaponState {
    return this.states[this.current];
  }

  switchTo(id: WeaponId): void {
    if (!this.owned[id] || id === this.current) return;
    cancelReload(this.states[this.current]);
    this.current = id;
    this.ctx.player.model.setWeapon(id);
    this.ctx.audio.click();
  }

  /** Fixed-step: player weapon input. */
  update(dt: number): void {
    const ctx = this.ctx;
    const input = ctx.input;
    const player = ctx.player;
    for (const id of WEAPON_ORDER) tickWeapon(this.states[id], WEAPONS[id], dt);
    const cfg = this.currentConfig;
    const st = this.currentState;
    this.spread = currentSpread(st, cfg, player.aiming, player.moveSpeed > 0.5);

    // on foot, or drive-by from the driver's window (aim with RMB, shoot with LMB)
    const driving = player.mode === 'driving' && !!player.vehicle;
    if ((player.mode !== 'onFoot' && !driving) || ctx.paused || player.swimming) {
      player.firing = false;
      return;
    }
    if (driving) this.spread *= DRIVEBY_SPREAD;
    if (input.consume('weapon1')) this.switchTo('pistol');
    if (input.consume('weapon2')) this.switchTo('rifle');
    if (input.consume('weapon3')) this.switchTo('shotgun');
    if (input.consume('nextWeapon')) this.switchTo(nextOwned(WEAPON_ORDER, this.owned, this.current));
    if (input.consume('prevWeapon')) this.switchTo(nextOwned(WEAPON_ORDER, this.owned, this.current, -1));
    // (in a car R is the radio; an empty mag reloads on its own)
    if (!driving && input.consume('reload') && startReload(st, cfg)) ctx.audio.reload();

    const pressed = input.consume('fire');
    const held = input.isHeld('fire');
    const wantFire = cfg.automatic ? held || pressed : pressed || (held && !this.triggerHeld);
    this.triggerHeld = held;
    if (held || pressed) this.fireHoldTimer = 0.6;
    else this.fireHoldTimer -= dt;
    player.firing = this.fireHoldTimer > 0;

    if (wantFire) {
      const wasReloading = st.reloading;
      if (tryFire(st, cfg, ctx.debug.infiniteAmmo)) this.playerShot(cfg);
      else if (st.mag === 0 && !wasReloading) {
        ctx.audio.dryFire();
        if (st.reloading) ctx.audio.reload();
      }
    }
  }

  private playerShot(cfg: WeaponConfig): void {
    const ctx = this.ctx;
    const cam = ctx.camera;
    const player = ctx.player;
    ctx.cameraRig.aimRay(_o, _d);
    _aim.copy(_d);
    const car = player.mode === 'driving' ? player.vehicle : null;
    // Start the ray at the player's depth so nothing behind the player is hit
    if (car) _tmp.copy(car.position);
    else player.renderPosition(_tmp);
    _tmp.y += 1.4;
    const skip = Math.max(0, _tmp.sub(cam.position).dot(_d) - (car ? car.cfg.halfExtents[2] + 0.5 : 0.6));
    _o.addScaledVector(_d, skip);
    if (car) {
      // gun out of the window on whichever side you're aiming at
      car.parts.root.updateWorldMatrix(true, false);
      _tmp.copy(_d).applyQuaternion(_qi.copy(car.currQuat).invert());
      const side = _tmp.x >= 0 ? 1 : -1;
      _muzzle.set(side * (car.cfg.halfExtents[0] + 0.25), car.cfg.halfExtents[1] + 0.35, car.cfg.body.cabinOffsetZ + 0.2).applyMatrix4(car.parts.root.matrixWorld);
    } else player.model.muzzle(_muzzle);
    ctx.effects.muzzleFlash(_muzzle, _d);

    // One hitscan per pellet, each inside the spread cone
    const sp = this.spread;
    const pellets = cfg.pellets ?? 1;
    for (let k = 0; k < pellets; k++) {
      _d.set(_aim.x + (Math.random() - 0.5) * 2 * sp, _aim.y + (Math.random() - 0.5) * 2 * sp, _aim.z + (Math.random() - 0.5) * 2 * sp).normalize();
      const hit = this.hitscan(_o, _d, cfg.range, true, car);
      if (k < 4) ctx.effects.tracer(_muzzle, hit.point);
      if (hit.kind !== 'none') this.applyHit(hit, cfg, true, _d);
    }
    ctx.audio.gunshot(_muzzle, cfg.id, true);
    ctx.cameraRig.addRecoil(cfg.recoilPitch * (player.aiming ? 0.6 : 1), (Math.random() - 0.5) * 2 * cfg.recoilYaw);
    ctx.bus.emit('shot', { origin: _muzzle, byPlayer: true, weapon: cfg.id });
    ctx.bus.emit('noise', { position: _muzzle, radius: cfg.noiseRadius, byPlayer: true });
  }

  /** Nearest hit along a ray against world, vehicles and pedestrians. */
  hitscan(origin: THREE.Vector3, dir: THREE.Vector3, range: number, byPlayer: boolean, excludeVehicle?: Vehicle | null): HitResult {
    const r = _result;
    r.kind = 'none';
    r.vehicle = undefined;
    r.ped = undefined;
    r.headshot = false;
    r.dist = range;
    const ctx = this.ctx;
    const exclude = excludeVehicle?.body ?? (byPlayer && ctx.player.vehicle ? ctx.player.vehicle.body : undefined);
    const wd = ctx.physics.castRay(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, range, groups(G.ALL, G.STATIC | G.VEHICLE), _hitOut, exclude);
    if (wd >= 0) {
      r.dist = wd;
      const owner = _hitOut.collider ? ctx.physics.owners.get(_hitOut.collider.handle) : undefined;
      if (owner instanceof Vehicle) {
        r.kind = 'vehicle';
        r.vehicle = owner;
      } else r.kind = 'world';
    }
    const ph = ctx.peds.raycast(origin, dir, r.dist, byPlayer ? -1 : -2);
    if (ph) {
      r.kind = 'ped';
      r.dist = ph.dist;
      r.ped = ph.index;
      r.headshot = ph.headshot;
      r.vehicle = undefined;
    }
    r.point.copy(origin).addScaledVector(dir, r.dist);
    return r;
  }

  applyHit(hit: HitResult, cfg: WeaponConfig, byPlayer: boolean, dir: THREE.Vector3): void {
    const ctx = this.ctx;
    const dmg = hitDamage(cfg, hit.dist, !!hit.headshot);
    if (hit.kind === 'ped' && hit.ped !== undefined) {
      ctx.peds.damage(hit.ped, dmg, dir, byPlayer);
      ctx.effects.blood(hit.point, dir);
      ctx.bus.emit('hit', { point: hit.point, target: 'ped', damage: dmg, byPlayer, headshot: hit.headshot });
    } else if (hit.kind === 'vehicle' && hit.vehicle) {
      hit.vehicle.applyDamage(dmg * VEHICLE_BULLET_SCALE, byPlayer);
      _n.copy(dir).negate();
      ctx.effects.impact(hit.point, _n);
      ctx.effects.sparks(hit.point, 5);
      ctx.audio.ricochet(hit.point, true);
      // Shooting at cars: the driver panics
      if (byPlayer) ctx.traffic.onVehicleShot(hit.vehicle);
      ctx.bus.emit('hit', { point: hit.point, target: 'vehicle', damage: dmg, byPlayer });
    } else if (hit.kind === 'world') {
      _n.copy(dir).negate();
      ctx.effects.impact(hit.point, _n);
      if (Math.random() < 0.3) ctx.audio.ricochet(hit.point, false);
      ctx.bus.emit('hit', { point: hit.point, target: 'world', damage: 0, byPlayer });
    }
  }

  /**
   * NPC gunfire aimed at the player. `accuracy` = hit probability per shot.
   * Checks line of sight; misses fly past with a visible tracer.
   */
  npcShoot(from: THREE.Vector3, accuracy: number, damage: number, weapon: WeaponId = 'pistol', shooterVehicle: Vehicle | null = null): void {
    const ctx = this.ctx;
    const player = ctx.player;
    player.renderPosition(_p);
    _p.y += player.inVehicle ? 0.9 : 1.2;
    _d.subVectors(_p, from);
    const dist = _d.length();
    _d.divideScalar(dist);
    const willHit = Math.random() < accuracy * (player.inVehicle ? 0.8 : 1) * Math.max(0.3, 1 - dist / 90);
    if (!willHit) {
      // deliberately miss: offset the direction
      _d.x += (Math.random() - 0.5) * 0.12;
      _d.y += (Math.random() - 0.3) * 0.08;
      _d.z += (Math.random() - 0.5) * 0.12;
      _d.normalize();
    }
    ctx.effects.muzzleFlash(from, _d);
    ctx.audio.gunshot(from, weapon, false);
    // Line of sight against world/vehicles (excluding the player's own vehicle so we can hit it)
    const wd = ctx.physics.castRay(from.x, from.y, from.z, _d.x, _d.y, _d.z, dist + (willHit ? 0 : 30), groups(G.ALL, G.STATIC | G.VEHICLE), _hitOut, shooterVehicle?.body);
    const blockedByOther = wd >= 0 && wd < dist - 1.2;
    const end = _tmp.copy(from).addScaledVector(_d, wd >= 0 ? wd : dist + 30);
    ctx.effects.tracer(from, end, 0xffb070);
    let carAlreadyHit = false;
    if (blockedByOther || wd >= 0) {
      const owner = _hitOut.collider ? ctx.physics.owners.get(_hitOut.collider.handle) : undefined;
      if (owner instanceof Vehicle) {
        owner.applyDamage(damage * VEHICLE_BULLET_SCALE, false);
        carAlreadyHit = owner === player.vehicle;
      }
      _n.copy(_d).negate();
      ctx.effects.impact(end, _n);
      if (blockedByOther || !(owner instanceof Vehicle && owner === player.vehicle)) return;
    }
    if (willHit) {
      if (player.inVehicle) {
        // (the ray usually hits the car body first; don't count the same bullet twice)
        if (!carAlreadyHit) player.vehicle?.applyDamage(damage * VEHICLE_BULLET_SCALE, false);
        if (Math.random() < 0.35) player.damage(damage * 0.5);
      } else {
        player.damage(damage);
        ctx.effects.blood(_p, _d);
      }
    }
  }

  dispose(): void {}
}
