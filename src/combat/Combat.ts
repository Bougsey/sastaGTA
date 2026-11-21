import * as THREE from 'three';
import type { GameContext } from '../core/GameContext';
import { G, groups, type Collider } from '../core/Physics';
import { WEAPONS, WEAPON_ORDER, type WeaponConfig, type WeaponId } from './weapons/configs';
import { cancelReload, createWeaponState, currentSpread, hitDamage, nextOwned, startReload, tickWeapon, tryFire, type WeaponState } from './weapons/WeaponState';
import { Vehicle } from '../vehicles/Vehicle';
import { createMeleeState, isFinisher, MELEE, MELEE_ORDER, meleeHits, meleeProgress, pressAttack, resetMelee, strikeFraction, tickMelee, type MeleeAnim, type MeleeConfig, type MeleeId, type MeleeTarget } from './meleeLogic';

/** Everything the player can hold: guns plus fists and the knife. Order = wheel / scroll order. */
export type Slot = WeaponId | MeleeId;
export const SLOT_ORDER: Slot[] = ['fists', 'pistol', 'rifle', 'shotgun', 'smg', 'sniper', 'rpg', 'knife'];
export const isMelee = (s: Slot): s is MeleeId => (MELEE_ORDER as string[]).includes(s);

import { cabinZone, occupantDamage } from './windowLogic';
import { copTyreChance, hitsWheel } from './tyreLogic';
import { bulletPassDistance } from '../core/feelLogic';
/** shot-out car glass: frosted, crazed, half see-through */
const SMASHED = new THREE.MeshStandardMaterial({ color: 0x9fb2bd, roughness: 0.55, metalness: 0.2, transparent: true, opacity: 0.45, depthWrite: false });
const _cabin = new THREE.Vector3();
const _cq = new THREE.Quaternion();
const _o = new THREE.Vector3();
const _d = new THREE.Vector3();
const _p = new THREE.Vector3();
const _n = new THREE.Vector3();
const _muzzle = new THREE.Vector3();
const _tmp = new THREE.Vector3();
const _tmp2 = new THREE.Vector3();
const _aim = new THREE.Vector3();
const _hitOut: { collider: Collider | null } = { collider: null };
/** Bullets damage vehicles less than people. */
const VEHICLE_BULLET_SCALE = 0.32;
/** shooting from a moving car is less accurate */
const DRIVEBY_SPREAD = 1.6;
const _qi = new THREE.Quaternion();
/** reusable melee target list (one entry per ped slot) and hit indices */
const _targets: MeleeTarget[] = [];
const _meleeOut: number[] = [];

export interface HitResult {
  dist: number;
  point: THREE.Vector3;
  kind: 'none' | 'world' | 'vehicle' | 'ped';
  vehicle?: Vehicle;
  ped?: number;
  headshot?: boolean;
  /** index into ctx.animals.list */
  animal?: number;
}

const _result: HitResult = { dist: 0, point: new THREE.Vector3(), kind: 'none' };

export class Combat {
  readonly states: Record<WeaponId, WeaponState>;
  readonly owned: Record<WeaponId, boolean> = { pistol: true, rifle: true, shotgun: false, smg: false, sniper: false, rpg: false };
  current: WeaponId = 'pistol';
  /** HUD crosshair spread (radians) */
  spread = 0;
  private triggerHeld = false;
  private fireHoldTimer = 0;
  /** melee: owned melee weapons (fists always), the one in hand (null = a gun), its combo state */
  readonly meleeOwned: Record<MeleeId, boolean> = { fists: true, knife: true };
  melee: MeleeId | null = null;
  readonly meleeState = createMeleeState();
  /** read by the character visual each frame */
  readonly meleeAnim: MeleeAnim = { kind: null, move: 0, t: -1, strikeAt: 0.3, blocking: false };
  /** holding RMB with fists/knife out: incoming punches do less damage */
  blocking = false;

  constructor(private ctx: GameContext) {
    this.states = {
      pistol: createWeaponState(WEAPONS.pistol, 48),
      rifle: createWeaponState(WEAPONS.rifle, 90),
      shotgun: createWeaponState(WEAPONS.shotgun, 18),
      smg: createWeaponState(WEAPONS.smg, 64),
      sniper: createWeaponState(WEAPONS.sniper, 10),
      rpg: createWeaponState(WEAPONS.rpg, 2),
    };
  }

  get currentConfig(): WeaponConfig {
    return WEAPONS[this.current];
  }
  get currentState(): WeaponState {
    return this.states[this.current];
  }

  switchTo(id: WeaponId): void {
    if (!this.owned[id] || (id === this.current && !this.melee)) return;
    cancelReload(this.states[this.current]);
    this.setMelee(null);
    this.current = id;
    this.ctx.player.model.setWeapon(id);
    this.ctx.audio.click();
  }

  /** What's in the player's hands (a gun, fists or the knife). */
  get equipped(): Slot {
    return this.melee ?? this.current;
  }

  ownsSlot(s: Slot): boolean {
    return isMelee(s) ? this.meleeOwned[s] : this.owned[s];
  }

  /** Equip any slot (guns go through switchTo). */
  equip(s: Slot): void {
    if (!isMelee(s)) return this.switchTo(s);
    if (!this.meleeOwned[s] || this.melee === s) return;
    cancelReload(this.states[this.current]);
    this.setMelee(s);
    this.ctx.audio.click();
  }

  private setMelee(id: MeleeId | null): void {
    this.melee = id;
    resetMelee(this.meleeState);
    this.meleeAnim.kind = id;
    this.meleeAnim.t = -1;
    this.ctx.player.model.setMelee?.(this.meleeAnim);
  }

  /** Next owned slot in SLOT_ORDER (wraps). */
  private nextSlot(step: 1 | -1): Slot {
    const i = SLOT_ORDER.indexOf(this.equipped);
    const n = SLOT_ORDER.length;
    for (let k = 1; k <= n; k++) {
      const s = SLOT_ORDER[(((i + k * step) % n) + n) % n];
      if (this.ownsSlot(s)) return s;
    }
    return this.equipped;
  }

  /** Fixed-step: player weapon input. */
  update(dt: number): void {
    const ctx = this.ctx;
    const input = ctx.input;
    const player = ctx.player;
    for (const id of WEAPON_ORDER) tickWeapon(this.states[id], WEAPONS[id], dt);
    this.updateRockets(dt);
    const cfg = this.currentConfig;
    const st = this.currentState;
    this.spread = currentSpread(st, cfg, player.aiming, player.moveSpeed > 0.5);

    // on foot, or drive-by from the driver's window (aim with RMB, shoot with LMB)
    const driving = player.mode === 'driving' && !!player.vehicle;
    // (no drive-by from a tank or a plane: fire is the tank's main gun)
    const sealed = driving && (!!player.vehicle!.cfg.tank || !!player.vehicle!.cfg.plane);
    if ((player.mode !== 'onFoot' && !driving) || sealed || !!player.riding || !!ctx.worship?.inHall || ctx.paused || player.swimming) {
      player.firing = false;
      if (this.meleeState.phase !== 'idle') resetMelee(this.meleeState);
      this.meleeAnim.t = -1;
      this.blocking = false;
      return;
    }
    if (driving) this.spread *= DRIVEBY_SPREAD;
    if (driving && this.current === 'rpg') this.switchTo(nextOwned(WEAPON_ORDER.filter((w) => w !== 'rpg'), this.owned, 'rpg'));
    if (input.consume('weapon1')) this.switchTo('pistol');
    if (input.consume('weapon2')) this.switchTo('rifle');
    if (input.consume('weapon3')) this.switchTo('shotgun');
    if (input.consume('weapon4')) this.equip('knife');
    if (input.consume('weapon5')) this.switchTo('smg');
    if (input.consume('weapon6')) this.switchTo('sniper');
    if (input.consume('weapon7')) this.switchTo('rpg');
    if (input.consume('weapon0')) this.equip('fists');
    if (driving) {
      // fists/knife can't be used from the seat: drive-by uses the last gun
      if (input.consume('nextWeapon')) this.switchTo(nextOwned(WEAPON_ORDER, this.owned, this.current));
      if (input.consume('prevWeapon')) this.switchTo(nextOwned(WEAPON_ORDER, this.owned, this.current, -1));
    } else {
      if (input.consume('nextWeapon')) this.equip(this.nextSlot(1));
      if (input.consume('prevWeapon')) this.equip(this.nextSlot(-1));
    }
    if (this.melee && !driving) {
      this.updateMelee(dt, MELEE[this.melee]);
      return;
    }
    this.blocking = false;
    this.meleeAnim.t = -1;
    // (in a car R is the radio; an empty mag reloads on its own)
    if (!driving && input.consume('reload') && startReload(st, cfg)) ctx.audio.reload();
    player.model.reload = st.reloading ? 1 - st.reloadTimer / cfg.reloadTime : -1;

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

  /** Fixed-step: fists / knife. LMB attacks (presses chain the combo), RMB blocks. */
  private updateMelee(dt: number, cfg: MeleeConfig): void {
    const ctx = this.ctx;
    const input = ctx.input;
    const player = ctx.player;
    const st = this.meleeState;
    this.spread = 0;
    input.consume('reload');
    if (input.consume('fire') && pressAttack(st, cfg)) this.meleeSwing(cfg);
    const ev = tickMelee(st, cfg, dt);
    if (ev === 'start') this.meleeSwing(cfg);
    else if (ev === 'strike') this.meleeStrike(cfg, st.move);
    this.blocking = player.aiming && st.phase === 'idle';
    // face the camera while fighting (and for a moment after the last swing)
    if (st.phase !== 'idle') this.fireHoldTimer = 0.8;
    else this.fireHoldTimer -= dt;
    player.firing = this.fireHoldTimer > 0;
    const a = this.meleeAnim;
    a.move = st.move;
    a.t = meleeProgress(st, cfg);
    a.strikeAt = strikeFraction(cfg, st.move);
    a.blocking = this.blocking;
  }

  private meleeSwing(cfg: MeleeConfig): void {
    this.fireHoldTimer = 0.8;
    this.ctx.audio.whoosh(this.ctx.player.position, cfg.id === 'knife');
  }

  /** The blow lands: hit the closest peds in front of the player. */
  private meleeStrike(cfg: MeleeConfig, move: number): void {
    const ctx = this.ctx;
    const peds = ctx.peds.peds;
    const pp = ctx.player.position;
    while (_targets.length < peds.length) _targets.push({ x: 0, z: 0, dy: 0, radius: 0.3, alive: false });
    for (let i = 0; i < _targets.length; i++) {
      const t = _targets[i];
      const p = peds[i];
      t.alive = !!p && p.active && p.state !== 'dead';
      if (!t.alive) continue;
      t.x = p.x;
      t.z = p.z;
      t.dy = p.y - pp.y;
    }
    // swing toward where the camera looks (the body is already turning that way)
    const yaw = ctx.cameraRig.yaw;
    const hits = meleeHits(pp.x, pp.z, yaw, _targets, cfg.range, cfg.arc, cfg.maxTargets, _meleeOut);
    if (hits.length === 0) return;
    const mv = cfg.moves[move];
    const heavy = isFinisher(cfg, move) && cfg.id === 'fists';
    const blade = cfg.id === 'knife';
    for (const i of hits) {
      const p = peds[i];
      _d.set(p.x - pp.x, 0, p.z - pp.z);
      if (_d.lengthSq() < 1e-6) _d.set(Math.sin(yaw), 0, Math.cos(yaw));
      _d.normalize();
      ctx.peds.meleeHit(i, mv.damage, _d, mv.knockback, mv.lift, true);
      _p.set(p.x, p.y + 1.4, p.z);
      if (blade || heavy) ctx.effects.blood(_p, _d);
      ctx.audio.punch(_p, heavy, blade);
      ctx.bus.emit('hit', { point: _p, target: 'ped', damage: mv.damage, byPlayer: true });
    }
    ctx.cameraRig.shake(heavy ? 0.22 : 0.08);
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

    if (cfg.explosive) {
      // aim the rocket from the muzzle at whatever the crosshair is on
      const aimHit = this.hitscan(_o, _aim, cfg.range, true, car);
      _d.copy(aimHit.point).sub(_muzzle).normalize();
      this.launchRocket(_muzzle, _d, cfg, true);
      ctx.audio.gunshot(_muzzle, cfg.id, true);
      ctx.cameraRig.addRecoil(cfg.recoilPitch, (Math.random() - 0.5) * 2 * cfg.recoilYaw);
      ctx.cameraRig.shake(0.25);
      ctx.bus.emit('shot', { origin: _muzzle, byPlayer: true, weapon: cfg.id });
      ctx.bus.emit('noise', { position: _muzzle, radius: cfg.noiseRadius, byPlayer: true });
      return;
    }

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

  // ------------------------------------------------------------------ rockets
  private rockets: { mesh: THREE.Group; pos: THREE.Vector3; dir: THREE.Vector3; dist: number; cfg: WeaponConfig; byPlayer: boolean; active: boolean; smokeT: number }[] = [];

  private rocketMesh(): THREE.Group {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.5, 8).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x3d4a2c, roughness: 0.6 }));
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.18, 8).rotateX(Math.PI / 2).translate(0, 0, 0.34), new THREE.MeshStandardMaterial({ color: 0x1d1f1a }));
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.4, 8).rotateX(-Math.PI / 2).translate(0, 0, -0.42), new THREE.MeshBasicMaterial({ color: 0xffb040 }));
    g.add(body, nose, flame);
    g.visible = false;
    this.ctx.scene.add(g);
    return g;
  }

  /** Fire a rocket (player bazooka; later maybe army soldiers). */
  launchRocket(from: THREE.Vector3, dir: THREE.Vector3, cfg: WeaponConfig, byPlayer: boolean): void {
    let r = this.rockets.find((x) => !x.active);
    if (!r) {
      r = { mesh: this.rocketMesh(), pos: new THREE.Vector3(), dir: new THREE.Vector3(), dist: 0, cfg, byPlayer, active: false, smokeT: 0 };
      this.rockets.push(r);
    }
    r.pos.copy(from);
    r.dir.copy(dir);
    r.dist = 0;
    r.cfg = cfg;
    r.byPlayer = byPlayer;
    r.active = true;
    r.mesh.visible = true;
    r.mesh.position.copy(from);
    r.mesh.lookAt(_tmp.copy(from).add(dir));
  }

  private updateRockets(dt: number): void {
    const ctx = this.ctx;
    for (const r of this.rockets) {
      if (!r.active) continue;
      const ex = r.cfg.explosive!;
      const step = ex.speed * dt;
      const hit = this.hitscan(r.pos, r.dir, step, r.byPlayer, r.dist < 3 ? ctx.player.vehicle : null);
      r.smokeT -= dt;
      if (r.smokeT <= 0) {
        r.smokeT = 0.03;
        ctx.effects.smoke(r.pos, 0.35, false);
      }
      if (hit.kind !== 'none' && hit.dist < step) {
        this.detonate(r, hit.point);
        continue;
      }
      r.pos.addScaledVector(r.dir, step);
      r.dist += step;
      r.mesh.position.copy(r.pos);
      if (r.dist > r.cfg.range) this.detonate(r, r.pos);
    }
  }

  private detonate(r: { mesh: THREE.Group; active: boolean; cfg: WeaponConfig; byPlayer: boolean }, at: THREE.Vector3): void {
    r.active = false;
    r.mesh.visible = false;
    const ex = r.cfg.explosive!;
    this.ctx.bus.emit('explosion', { position: at.clone(), radius: ex.radius, damage: ex.damage, byPlayer: r.byPlayer });
    if (r.byPlayer) this.ctx.bus.emit('crime', { type: 'shotsFired', position: at });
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
    r.animal = undefined;
    // someone in an ambient crowd in the line of fire becomes a real person first
    if (byPlayer) ctx.crowd?.promote(origin, dir, r.dist);
    const ph = ctx.peds.raycast(origin, dir, r.dist, byPlayer ? -1 : -2);
    if (ph) {
      r.kind = 'ped';
      r.dist = ph.dist;
      r.ped = ph.index;
      r.headshot = ph.headshot;
      r.vehicle = undefined;
    }
    const an = ctx.animals ? ctx.animals.raycast(origin, dir, r.dist) : -1;
    if (an >= 0) {
      r.kind = 'world';
      r.dist = ctx.animals.hitDist;
      r.animal = an;
      r.ped = undefined;
      r.vehicle = undefined;
    }
    r.point.copy(origin).addScaledVector(dir, r.dist);
    return r;
  }

  /** A bullet into a car's cabin: glass shatters and whoever's in the seat can be hit (windowLogic). */
  private hitCabin(v: Vehicle, point: THREE.Vector3, dir: THREE.Vector3, dmg: number, byPlayer: boolean): void {
    const ctx = this.ctx;
    if (v.exploded || v.cfg.heli || v.cfg.boat || v.cfg.plane || v.cfg.tank) return;
    _cabin.copy(point).sub(v.currPos).applyQuaternion(_cq.copy(v.currQuat).invert());
    const b = v.cfg.body;
    const open = !!v.cfg.bike || b.style === 'auto' || b.style === 'scooter';
    // low on the flank over a wheel: the tyre bursts
    if (!v.cfg.bike && !v.flat && hitsWheel(v.cfg, _cabin.x, _cabin.y, _cabin.z)) {
      v.puncture();
      return;
    }
    const zone = cabinZone({ halfExtents: v.cfg.halfExtents, cabinLength: b.cabinLength, cabinOffsetZ: b.cabinOffsetZ, open }, _cabin.x, _cabin.y, _cabin.z);
    if (zone === 'body') return;
    if (zone === 'window' && v.glassBroken < 4) {
      v.glassBroken++;
      ctx.effects.glass(point, dir);
      ctx.audio.glass(point);
      // the greenhouse goes crazed and see-through (one shared smashed-glass material)
      const cab = v.parts.cabin;
      const m = cab?.material as THREE.MeshStandardMaterial | undefined;
      if (cab && m && !Array.isArray(m) && m !== SMASHED && m.metalness >= 0.8) {
        cab.userData.origMat = m;
        cab.material = SMASHED;
      }
    }
    // only someone actually in the seat: an AI driver (the player's own seat is handled by player damage)
    if (v.driver !== 'traffic' || v.deadDriver) return;
    v.occupantHp = occupantDamage(v.occupantHp, dmg, zone);
    ctx.effects.blood(point, dir);
    if (v.occupantHp > 0) return;
    // the driver is dead: AI off, the car rolls to a stop; the body comes out with the door
    ctx.traffic.seize(v);
    v.deadDriver = true;
    v.controls.throttle = 0;
    v.controls.steer = (Math.random() - 0.5) * 0.4;
    v.controls.brake = 0;
    ctx.audio.horn(v.currPos);
    if (open) {
      // a rider falls off
      ctx.peds.spawnJacked(v, 'flee', dir);
      v.deadDriver = false;
    }
    if (byPlayer) ctx.bus.emit('crime', { type: 'pedKilled', position: v.currPos });
  }

  applyHit(hit: HitResult, cfg: WeaponConfig, byPlayer: boolean, dir: THREE.Vector3): void {
    const ctx = this.ctx;
    const dmg = hitDamage(cfg, hit.dist, !!hit.headshot);
    if (hit.animal !== undefined) {
      const kind = ctx.animals.kill(hit.animal);
      ctx.effects.blood(hit.point, dir);
      // a cow is sacred to many here: killing one enrages the street and the police come
      if (byPlayer && kind === 'cow' && ctx.theme.country === 'india') {
        ctx.hud.toast('You killed a cow. The whole street is furious.', 'warn');
        // bystanders from the crowd join in as real people
        for (let k = 0; k < 4; k++) ctx.peds.spawnAt(hit.point.x + (Math.random() - 0.5) * 10, hit.point.z + (Math.random() - 0.5) * 10);
        ctx.peds.enrage(hit.point.x, hit.point.z, 30);
        ctx.bus.emit('crime', { type: 'pedAssault', position: hit.point });
      }
      return;
    }
    if (hit.kind === 'ped' && hit.ped !== undefined) {
      ctx.peds.damage(hit.ped, dmg, dir, byPlayer);
      ctx.effects.blood(hit.point, dir);
      ctx.bus.emit('hit', { point: hit.point, target: 'ped', damage: dmg, byPlayer, headshot: hit.headshot });
    } else if (hit.kind === 'vehicle' && hit.vehicle) {
      hit.vehicle.applyDamage(dmg * VEHICLE_BULLET_SCALE, byPlayer, 'bullet');
      _n.copy(dir).negate();
      ctx.effects.impact(hit.point, _n);
      ctx.effects.sparks(hit.point, 5);
      ctx.audio.ricochet(hit.point, true);
      this.hitCabin(hit.vehicle, hit.point, dir, dmg, byPlayer);
      // Shooting at cars: the driver panics
      if (byPlayer && hit.vehicle.driver === 'traffic') ctx.traffic.onVehicleShot(hit.vehicle);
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
    // a miss that snaps past your head: you hear it go by (and flinch a little)
    if (!willHit) {
      const reach = wd >= 0 ? wd : dist + 30;
      const pass = bulletPassDistance(from.x, from.y, from.z, _d.x, _d.y, _d.z, _p.x, _p.y, _p.z, reach);
      if (pass < 3) {
        const along = _tmp2.subVectors(_p, from).dot(_d);
        _tmp2.copy(from).addScaledVector(_d, along);
        ctx.audio.whiz(_tmp2, 1 - pass / 3);
        if (!player.inVehicle) ctx.cameraRig.shake(0.05 * (1 - pass / 3));
      }
    }
    let carAlreadyHit = false;
    if (blockedByOther || wd >= 0) {
      const owner = _hitOut.collider ? ctx.physics.owners.get(_hitOut.collider.handle) : undefined;
      if (owner instanceof Vehicle) {
        owner.applyDamage(damage * VEHICLE_BULLET_SCALE, false, 'bullet');
        carAlreadyHit = owner === player.vehicle;
      }
      _n.copy(_d).negate();
      ctx.effects.impact(end, _n);
      if (blockedByOther || !(owner instanceof Vehicle && owner === player.vehicle)) return;
    }
    if (willHit) {
      if (player.inVehicle) {
        // (the ray usually hits the car body first; don't count the same bullet twice)
        if (!carAlreadyHit) player.vehicle?.applyDamage(damage * VEHICLE_BULLET_SCALE, false, 'bullet');
        // a serious chase: they go for your tyres
        const pv = player.vehicle;
        if (pv && !pv.flat && Math.random() < copTyreChance(ctx.wanted.stars)) {
          pv.puncture();
          if (pv.flat) ctx.hud.toast('They shot out your tyres! Get them fixed at a Spray & Go', 'warn');
        }
        if (Math.random() < 0.35) player.damage(damage * 0.5, false, from);
      } else {
        player.damage(damage, false, from);
        ctx.effects.blood(_p, _d);
      }
    }
  }

  dispose(): void {}
}
