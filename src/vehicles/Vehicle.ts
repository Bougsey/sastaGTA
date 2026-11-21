import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { GameContext } from '../core/GameContext';
import { G, groups } from '../core/Physics';
import type { VehicleConfig } from './configs';
import { buildVehicleMesh, dentBody, disposeVehicleMesh, resetBody, type VehicleMeshParts } from './VehicleMesh';
import { crashHitStop } from '../core/feelLogic';
import { BEACHED_TIME, isBeached } from './recoverLogic';
import { BURN_TIME, enginePowerFactor, escYawRate, impactDamage, PLAYER_CAR_DAMAGE_SCALE, SMOKE_THRESHOLD, VEHICLE_MAX_HEALTH, damageTaken, type DamageKind } from './damage';
import { createParts, hitParts, partHealth, partsLost, PARTS, PART_IDS, type PartId, type PartsState } from './parts';
import { groundEffect, heliApproach } from './heliLogic';
import { heliBlend, heliStep, heliTargetVelocity, landingVy, touchedDown, type HeliState, liftFactor, ROTOR_LIFT, rotorStep } from './heliLogic';
import { boatStep, buoyancyVy, inSea, waveHeight, WATER_Y, type BoatState } from '../world/harborLogic';
import { BRAKE_FRONT, BRAKE_REAR, handbrakeRecovery, HANDBRAKE_RECOVERY, rearGripBias, slideDamping, driftCarry } from './gripLogic';
import { bodyStep, createBodyMotion, ROAD_CAR, SPORTS_CAR, TALL_VAN, type Suspension } from './bodyMotion';
import { rearSkidLevel, riderPose, slideCrash } from './bikeLogic';
import { cleanLanding, createWheelie, trickResult, wheelieStep, type AirTrick } from './bikeLogic';
import { bikeBrakeStep, bikeDecel, bikePitch, createBikeBrakes, FRONT_BRAKE_TUCK_YAW, G as GRAV, isRealJump } from './bikeLogic';

export type DriverKind = 'none' | 'player' | 'traffic' | 'police' | 'service' | 'racer';

export interface VehicleControls {
  throttle: number; // 0..1
  brake: number; // 0..1 (also reverse when slow)
  steer: number; // -1 (left) .. 1 (right)
  handbrake: boolean;
  /** helicopters: -1 descend .. 1 climb */
  lift: number;
  /** bikes: lean back (wheelie key) */
  stunt?: boolean;
  /** helicopters (player): sideways flight -1..1 and the heading to face (NaN = steer instead) */
  strafe?: number;
  yawTarget?: number;
}

// Sign conventions, verified in-browser: with this wheel setup, +engine force drives toward +Z.
const _hv = { x: 0, z: 0 };
const ENGINE_SIGN = 1;
// Positive Rapier steering rotates the wheel about +Y (toward +X = left side), so right input = negative angle.
const STEER_SIGN = -1;

import { createPlaneState, isAirCrash, planeStep, planeVelocity, settle, touchdown, TOUCHDOWN_DAMAGE } from './planeLogic';
const _plIn = { throttle: 0, brake: 0, steer: 0, lift: 0 };
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _fwd = new THREE.Vector3();
const _up = new THREE.Vector3();
const _e = new THREE.Euler();
const _brk: PartId[] = [];
const _bin = { throttle: 0, brake: 0, steer: 0, handbrake: false };
const DEFAULT_ON: [number, number] = [0xff2020, 0x3070ff];
const DEFAULT_OFF: [number, number] = [0x401010, 0x101840];
const _bv = { x: 0, z: 0 };
/** LOD distances (m) */
const LOD_MID = 55;
const LOD_FAR = 130;
const LOD_CULL = 280;
let nextId = 1;

export class Vehicle {
  readonly id = nextId++;
  readonly parts: VehicleMeshParts;
  readonly body: RAPIER.RigidBody;
  readonly collider: RAPIER.Collider;
  readonly ctrl: RAPIER.DynamicRayCastVehicleController;
  health = VEHICLE_MAX_HEALTH;
  exploded = false;
  burnTimer = 0;
  driver: DriverKind = 'none';
  readonly controls: VehicleControls = { throttle: 0, brake: 0, steer: 0, handbrake: false, lift: 0 };
  /** helicopters: rotor speed 0..1 (lift only above ~0.8), flight attitude, rotor angles */
  rotor = 0;
  readonly heliState: HeliState = { yaw: 0, pitch: 0, roll: 0 };
  /** boats: hull attitude (pitch/roll are cosmetic) */
  readonly boatState: BoatState = { yaw: 0, pitch: 0, roll: 0 };
  /** a land vehicle that ended up in the sea: engine dead, sinking (wrecked, no explosion) */
  flooded = false;
  /** boats: on the water this step (false = beached or airborne) */
  afloat = false;
  private sinkTime = 0;
  /** helicopters: height of the skids above whatever is below (m), and auto-land (L, or the pilot bailed out) */
  agl = 0;
  autoLand = false;
  private aglTimer = 0;
  /** bikes: brake lever pressures + front-overload timer (see bikeLogic) */
  readonly bikeBrakes = createBikeBrakes();
  /** bikes: how long a rear-brake slide has been out of control (bikeLogic.slideCrash) */
  private readonly slide = { slideOver: 0 };
  /** bikes: tyre squeal from a locked rear (0..1, read by the audio) */
  skidLevel = 0;
  private leanBaseY = 0;
  private handbrakeHeld = false;
  private handbrakeOffAt = -99;
  /** cars: body pitch/roll on the springs (visual) */
  readonly bodyMotion = createBodyMotion();
  private suspension: Suspension = ROAD_CAR;
  private prevSpeed = 0;
  /** bikes: braking deceleration this step (m/s²) and the visual pitch (+ = nose up) */
  bikeDecelV = 0;
  pitchV = 0;
  /** bikes: down on its side after a crash (no upright assist until someone gets back on) */
  fallen = false;
  /** bikes: wheelie balance and rotation collected in the air (stunts) */
  readonly wheelie = createWheelie();
  private airTrick: AirTrick = { pitch: 0, yaw: 0 };
  private airborne = false;
  /** seconds with no wheel on the ground (bumps and kerbs are short; jumps are long) */
  private airTime = 0;
  /** a wreck the fire crew has hosed down (no more smoke) */
  doused = false;
  private wasAfloat = false;
  private wakeTimer = 0;
  private rotorPhase = 0;
  private spinHinted = false;
  /** aeroplanes */
  readonly planeState = createPlaneState();
  private planeExpect = 0;
  /** tanks: turret heading relative to the hull (rad) */
  turretYaw = 0;
  /** signed forward speed, m/s */
  speed = 0;
  steerAngle = 0;
  sirenOn = false;
  /** 0..1 visual door opening */
  doorOpen = 0;
  doorTarget = 0;
  /** last damage was caused by the player (for crime attribution) */
  lastDamageByPlayer = false;
  /** seconds since the player last drove this (despawn protection) */
  lastPlayerUse = -Infinity;
  /** health of whoever's in the driver's seat (combat/windowLogic), and a dead one still in it */
  occupantHp = 60;
  deadDriver = false;
  /** shot-out glass (shards shown once per pane) */
  glassBroken = 0;
  /** traffic/police AI scratch data */
  ai: unknown = null;
  readonly prevPos = new THREE.Vector3();
  readonly currPos = new THREE.Vector3();
  readonly prevQuat = new THREE.Quaternion();
  readonly currQuat = new THREE.Quaternion();
  /** velocity before this step's physics (the speed going into a crash) */
  readonly prevVel = new THREE.Vector3();
  private upsideDownTime = 0;
  private beachedTime = 0;
  private fxTimer = 0;
  /** wheels touching the ground last step (0..4) */
  wheelsInContact = 0;
  /** arcade drift state: entered with the handbrake, held with throttle + slip */
  drifting = false;
  private driftTimer = 0;
  private prevHeading = 0;
  /** +1 = drifting right, -1 = left */
  private driftDir = 1;
  private driftSpeed = 0;
  /** seconds since the last drift ended (for linking drifts) */
  private sinceDrift = 99;
  /** seconds off the throttle during a drift */
  private liftTimer = 0;
  /** seconds with the stick centred during a drift */
  private neutralTimer = 0;
  private headingRate = 0;
  /** current slip angle (rad, signed: + = sliding to the car's left) */
  slip = 0;
  /** nitro active (set by the stunt system for the player's car) */
  boost = false;
  /** increments on every damaging impact (stunt scoring watches it) */
  impacts = 0;
  /** tyres burst by a spike strip */
  flat = false;
  private flatSide = 1;
  /** bikes: current visual lean (rad, + = leaning right) */
  leanAngle = 0;
  /** current level of detail (0 near, 1 mid, 2 far); -1 = not set yet */
  private lod = -1;
  /** per-panel damage: panels loosen, then break off as debris */
  partState: PartsState = createParts();
  readonly wheelbase: number;

  constructor(
    private ctx: GameContext,
    readonly cfg: VehicleConfig,
    color: number,
    x: number, z: number, yaw: number,
  ) {
    const R = ctx.physics.R;
    const world = ctx.physics.world;
    const [hx, hy, hz] = cfg.halfExtents;
    const rideHeight = cfg.suspensionRest + cfg.wheelRadius - cfg.wheelY;
    _q.setFromAxisAngle(_up.set(0, 1, 0), yaw);
    const bodyDesc = R.RigidBodyDesc.dynamic()
      .setTranslation(x, cfg.boat ? WATER_Y + cfg.boat.draft : rideHeight + 0.15, z)
      .setRotation({ x: _q.x, y: _q.y, z: _q.z, w: _q.w })
      .setLinearDamping(0.05)
      .setAngularDamping(0.8)
      .setCcdEnabled(true);
    this.body = world.createRigidBody(bodyDesc);
    const m = cfg.mass;
    const ix = (m / 12) * ((2 * hy) ** 2 + (2 * hz) ** 2);
    const iy = (m / 12) * ((2 * hx) ** 2 + (2 * hz) ** 2);
    const iz = (m / 12) * ((2 * hx) ** 2 + (2 * hy) ** 2);
    const colDesc = R.ColliderDesc.cuboid(hx, hy, hz)
      .setMassProperties(m, { x: 0, y: -cfg.comDrop, z: 0 }, { x: ix, y: iy, z: iz }, { x: 0, y: 0, z: 0, w: 1 })
      .setFriction(0.35)
      .setRestitution(0.1)
      .setCollisionGroups(groups(G.VEHICLE, G.ALL));
    this.collider = world.createCollider(colDesc, this.body);
    ctx.physics.owners.set(this.collider.handle, this);
    // planes roll on their belly box: no ground friction, the flight model sets the speed
    if (cfg.plane) this.collider.setFriction(0);

    this.ctrl = world.createVehicleController(this.body);
    const wheelPos: [number, number][] = [
      [cfg.wheelX, cfg.wheelFrontZ],
      [-cfg.wheelX, cfg.wheelFrontZ],
      [cfg.wheelX, cfg.wheelRearZ],
      [-cfg.wheelX, cfg.wheelRearZ],
    ];
    for (let i = 0; i < (cfg.heli || cfg.plane || cfg.boat ? 0 : 4); i++) {
      const [wx, wz] = wheelPos[i];
      this.ctrl.addWheel({ x: wx, y: cfg.wheelY, z: wz }, { x: 0, y: -1, z: 0 }, { x: -1, y: 0, z: 0 }, cfg.suspensionRest, cfg.wheelRadius);
      this.ctrl.setWheelSuspensionStiffness(i, cfg.suspensionStiffness);
      this.ctrl.setWheelSuspensionCompression(i, cfg.suspensionCompression);
      this.ctrl.setWheelSuspensionRelaxation(i, cfg.suspensionRelaxation);
      this.ctrl.setWheelMaxSuspensionTravel(i, cfg.maxSuspensionTravel);
      this.ctrl.setWheelMaxSuspensionForce(i, m * 9.81 * 1.2);
      this.ctrl.setWheelFrictionSlip(i, cfg.frictionSlip);
      this.ctrl.setWheelSideFrictionStiffness(i, cfg.sideFriction);
    }
    this.wheelbase = cfg.wheelFrontZ - cfg.wheelRearZ;

    if (cfg.heli) {
      this.heliState.yaw = yaw;
      this.noPanels();
    }
    if (cfg.plane) {
      this.planeState.yaw = yaw;
      this.noPanels();
    }
    if (cfg.tank) this.noPanels();
    if (cfg.bike) this.noPanels();
    if (cfg.boat) {
      this.boatState.yaw = yaw;
      this.noPanels();
    }
    this.parts = buildVehicleMesh(cfg, color);
    this.leanBaseY = this.parts.lean ? this.parts.lean.position.y : 0;
    const st = cfg.body.style;
    this.suspension = st === 'super' || st === 'sports' ? SPORTS_CAR : st === 'truck' || st === 'bus' || st === 'auto' ? TALL_VAN : ROAD_CAR;
    ctx.scene.add(this.parts.root);
    this.syncTransforms();
    this.prevPos.copy(this.currPos);
    this.prevQuat.copy(this.currQuat);
    this.parts.root.position.copy(this.currPos);
    this.parts.root.quaternion.copy(this.currQuat);
  }

  get position(): THREE.Vector3 {
    return this.currPos;
  }

  get drivable(): boolean {
    return !this.exploded && !this.flooded;
  }

  forward(out: THREE.Vector3): THREE.Vector3 {
    return out.set(0, 0, 1).applyQuaternion(this.currQuat);
  }

  get yaw(): number {
    this.forward(_fwd);
    return Math.atan2(_fwd.x, _fwd.z);
  }

  /** Helicopters have no breakable panels (their parts state is all "gone" so hits skip it). */
  private noPanels(): void {
    for (const id of PART_IDS) this.partState[id] = 0;
  }

  /** Arcade aeroplane: ground roll, take-off, banked turns, stall, landing (see planeLogic). */
  private planeUpdate(dt: number): void {
    const p = this.cfg.plane!;
    const c = this.controls;
    const s = this.planeState;
    const lv = this.body.linvel();
    this.prevVel.set(lv.x, lv.y, lv.z);
    this.speed = s.speed;
    this.wheelsInContact = 0;
    this.drifting = false;
    this.aglTimer -= dt;
    if (this.aglTimer <= 0) {
      this.aglTimer = 0.05;
      const hit = this.ctx.physics.castRay(this.currPos.x, this.currPos.y, this.currPos.z, 0, -1, 0, 400, groups(G.ALL, G.STATIC | G.VEHICLE), undefined, this.body);
      this.agl = hit < 0 ? 400 : Math.max(0, hit - this.cfg.halfExtents[1]);
    }
    const powered = !this.exploded && this.health > 0 && this.driver !== 'none';
    this.rotor = THREE.MathUtils.clamp(this.rotor + (powered ? 0.8 : -0.3) * dt, 0, 1);
    this.rotorPhase += this.rotor * dt * (18 + s.speed * 0.6);
    if (this.exploded) {
      this.body.setGravityScale(1, true);
      return;
    }
    // flew into something: the airframe lost most of its speed in one step
    const actual = Math.hypot(lv.x, lv.z);
    if (s.airborne && isAirCrash(this.planeExpect, actual)) {
      this.applyDamage(999, this.driver === 'player');
      return;
    }
    // on the ground the roll speed can't outrun reality (blocked by a wall = not accelerating)
    if (!s.airborne) s.speed = Math.min(s.speed, actual + 2.5);
    _plIn.throttle = c.throttle;
    _plIn.brake = c.brake;
    _plIn.steer = c.steer;
    _plIn.lift = c.lift;
    planeStep(s, _plIn, dt, p, powered, enginePowerFactor(this.health));
    planeVelocity(s, p, _v);
    if (s.airborne) {
      this.body.setGravityScale(0, true);
      // wheels meet the ground
      if (this.agl <= 0.15 && _v.y <= 0) {
        const td = touchdown(s, -lv.y);
        if (td === 'crash') {
          this.applyDamage(999, this.driver === 'player');
          return;
        }
        if (TOUCHDOWN_DAMAGE[td] > 0) this.applyDamage(TOUCHDOWN_DAMAGE[td], false);
        settle(s);
        _v.y = 0;
      }
      this.body.setLinvel({ x: _v.x, y: _v.y, z: _v.z }, true);
      this.planeExpect = Math.hypot(_v.x, _v.z);
    } else {
      // rolling on the ground: gravity holds it down, the engine sets the roll speed
      this.body.setGravityScale(1, true);
      this.body.setLinvel({ x: _v.x, y: Math.min(lv.y, 0), z: _v.z }, true);
      this.planeExpect = 0;
    }
    // nose up = negative rotation about X; bank right = positive about Z (right wing is -X)
    _q.setFromEuler(_e.set(-s.pitch, s.yaw, s.roll, 'YXZ'));
    this.body.setRotation({ x: _q.x, y: _q.y, z: _q.z, w: _q.w }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
  }

  /** Arcade helicopter: rotor spin-up, then the stick sets a target velocity (see heliLogic). */
  private flyUpdate(dt: number): void {
    const h = this.cfg.heli!;
    const c = this.controls;
    const lv = this.body.linvel();
    this.prevVel.set(lv.x, lv.y, lv.z);
    this.forward(_fwd);
    this.speed = lv.x * _fwd.x + lv.z * _fwd.z;
    this.wheelsInContact = 0;
    this.drifting = false;
    // height above whatever is below (ground, roof, pad), measured a few times a second
    this.aglTimer -= dt;
    if (this.aglTimer <= 0) {
      this.aglTimer = 0.08;
      const hit = this.ctx.physics.castRay(this.currPos.x, this.currPos.y, this.currPos.z, 0, -1, 0, 300, groups(G.ALL, G.STATIC | G.VEHICLE), undefined, this.body);
      this.agl = hit < 0 ? 300 : Math.max(0, hit - this.cfg.halfExtents[1]);
    }
    // an empty helicopter that's auto-landing keeps its rotor turning until it's down
    const powered = !this.exploded && this.health > 0 && (this.driver !== 'none' || this.autoLand);
    if (this.autoLand && touchedDown(this.agl) && Math.abs(lv.y) < 2) this.autoLand = false;
    this.rotor = rotorStep(this.rotor, powered, dt);
    this.rotorPhase += this.rotor * dt * 32;
    if (powered && this.driver === 'player' && this.rotor < ROTOR_LIFT) {
      if (!this.spinHinted) {
        this.spinHinted = true;
        this.ctx.hud.toast('Rotor spinning up… lift-off in a few seconds', 'info');
      }
    } else if (!powered) this.spinHinted = false;
    if (powered && this.rotor > ROTOR_LIFT) {
      this.body.setGravityScale(0, true);
      heliStep(this.heliState, c, dt, h, this.speed);
      heliTargetVelocity(this.heliState.yaw, c, h, _v);
      // damaged engines lose authority: slower and sinking
      const power = enginePowerFactor(this.health);
      _v.x *= power;
      _v.z *= power;
      if (power < 1) _v.y = Math.min(_v.y, (power - 1) * 4);
      // landing assist: a cushioned descent near the ground; auto-land comes straight down
      if (this.autoLand && this.driver === 'none') _v.x = _v.z = 0;
      // just off the ground the rotor is still winding up: a gentle climb
      if (_v.y > 0) _v.y *= 0.3 + 0.7 * liftFactor(this.rotor);
      _v.y = landingVy(_v.y, this.agl, this.autoLand);
      // lift off before flying anywhere: no sideways/forward flight while still on the skids
      const ge = this.driver === 'player' ? groundEffect(this.agl) : 1;
      _v.x *= ge;
      _v.z *= ge;
      const kh = heliBlend(h.response * 1.6, dt), kv = heliBlend(3, dt);
      // momentum: acceleration-limited, so it takes time to get going and drifts when you let go
      heliApproach(lv.x, lv.z, _v.x, _v.z, kh, dt, _hv);
      this.body.setLinvel({ x: _hv.x, y: lv.y + (_v.y - lv.y) * kv, z: _hv.z }, true);
      const s = this.heliState;
      _q.setFromEuler(_e.set(s.pitch, s.yaw, s.roll, 'YXZ'));
      this.body.setRotation({ x: _q.x, y: _q.y, z: _q.z, w: _q.w }, true);
      this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    } else {
      // unpowered (no pilot, spinning up, burning): gravity takes over
      this.body.setGravityScale(1, true);
      if (!this.exploded && this.health > 0) this.heliState.yaw = this.yaw;
      this.heliState.pitch *= 0.95;
      this.heliState.roll *= 0.95;
    }
  }

  /**
   * Arcade boat: floats on the swell (a vertical spring toward the water line), the hull
   * model sets the horizontal velocity (see harborLogic.boatStep), attitude is forced.
   * Out of the water (beached on a pier, airborne off a wave) gravity takes over.
   */
  private sailUpdate(dt: number): void {
    const b = this.cfg.boat!;
    const lv = this.body.linvel();
    this.prevVel.set(lv.x, lv.y, lv.z);
    this.forward(_fwd);
    this.speed = lv.x * _fwd.x + lv.z * _fwd.z;
    this.wheelsInContact = 0;
    this.drifting = false;
    const p = this.currPos;
    const h = this.ctx.city.harbor;
    const t = this.ctx.time;
    let targetY = WATER_Y + b.draft + waveHeight(p.x, p.z, t);
    // wrecked boats go down by the stern
    const wrecked = this.exploded || this.health <= 0;
    if (wrecked) {
      this.sinkTime += dt;
      targetY -= Math.min(5, this.sinkTime * (this.exploded ? 0.6 : 0.08));
    }
    const wet = inSea(h, p.x, p.z) && p.y < targetY + 0.6;
    this.afloat = wet;
    if (!wet) {
      this.body.setGravityScale(1, true);
      return;
    }
    this.body.setGravityScale(0, true);
    const powered = !wrecked && this.driver !== 'none';
    const c = this.controls;
    const s = this.boatState;
    _bin.throttle = powered ? c.throttle * enginePowerFactor(this.health) : 0;
    _bin.brake = powered ? c.brake : 0;
    _bin.steer = powered ? c.steer : 0;
    _bin.handbrake = powered && c.handbrake;
    _bv.x = lv.x;
    _bv.z = lv.z;
    this.speed = boatStep(s, _bin, dt, b, _bv);
    // slip angle (wake spray, camera)
    const sp = Math.hypot(_bv.x, _bv.z);
    this.slip = sp > 2 ? Math.asin(THREE.MathUtils.clamp((Math.sin(s.yaw) * _bv.z - Math.cos(s.yaw) * _bv.x) / sp, -1, 1)) : 0;
    const vy = buoyancyVy(p.y, lv.y, targetY, dt);
    this.body.setLinvel({ x: _bv.x, y: vy, z: _bv.z }, true);
    // the swell rocks the hull a little (slope of the waves along / across it)
    const sy = Math.sin(s.yaw), cy = Math.cos(s.yaw);
    const wx = waveHeight(p.x + sy * 2, p.z + cy * 2, t) - waveHeight(p.x - sy * 2, p.z - cy * 2, t);
    const wr = waveHeight(p.x + cy, p.z - sy, t) - waveHeight(p.x - cy, p.z + sy, t);
    const sinkTilt = wrecked ? -Math.min(0.4, this.sinkTime * 0.1) : 0;
    _q.setFromEuler(_e.set(s.pitch - wx * 0.25 + sinkTilt, s.yaw, s.roll + wr * 0.4, 'YXZ'));
    this.body.setRotation({ x: _q.x, y: _q.y, z: _q.z, w: _q.w }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
  }

  /** A land vehicle drove into the sea: the engine floods and it sinks (no explosion). */
  private flood(): void {
    this.flooded = true;
    this.controls.throttle = this.controls.brake = this.controls.steer = 0;
    this.body.setLinearDamping(2.2);
    this.body.setAngularDamping(2.5);
    this.ctx.effects.splash(this.currPos, Math.min(1.5, 0.5 + Math.abs(this.prevVel.y) * 0.1 + Math.abs(this.speed) * 0.03));
    this.ctx.audio.splash(this.currPos, 1);
    this.sirenOn = false;
  }

  /** Called every fixed step before world.step(). */
  fixedUpdate(dt: number): void {
    if (this.cfg.plane) {
      this.planeUpdate(dt);
      return;
    }
    if (this.cfg.heli) {
      this.flyUpdate(dt);
      return;
    }
    if (this.cfg.boat) {
      this.sailUpdate(dt);
      return;
    }
    if (this.flooded) {
      this.controls.throttle = this.controls.brake = this.controls.steer = 0;
      this.controls.handbrake = false;
    }
    const cfg = this.cfg;
    const c = this.controls;
    if (cfg.bike) {
      if (this.fallen && this.driver === 'player') this.standUp();
      // (in the air the rider can flip it, so no upright assist there)
      if (!this.fallen && !(this.airborne && this.driver === 'player')) this.keepUpright();
    }
    const lv = this.body.linvel();
    this.prevVel.set(lv.x, lv.y, lv.z);
    this.forward(_fwd);
    this.speed = lv.x * _fwd.x + lv.y * _fwd.y + lv.z * _fwd.z;
    {
      const fl = Math.hypot(_fwd.x, _fwd.z) || 1;
      const sp = Math.hypot(lv.x, lv.z);
      this.slip = sp > 1 ? Math.asin(THREE.MathUtils.clamp((_fwd.x * lv.z - _fwd.z * lv.x) / (fl * sp), -1, 1)) : 0;
      // turn rate of the travel direction (rad/s), for the drift controller
      const heading = Math.atan2(lv.x, lv.z);
      const dh = Math.atan2(Math.sin(heading - this.prevHeading), Math.cos(heading - this.prevHeading));
      this.headingRate = sp > 2 && dt > 0 ? THREE.MathUtils.clamp(dh / dt, -3, 3) : 0;
      this.prevHeading = heading;
    }
    this.updateDrift(dt);

    let engine = 0;
    let brake = 0;
    if (!this.exploded && !this.flooded && this.health > 0 && this.driver !== 'none') {
      const power = enginePowerFactor(this.health);
      if (this.boost) {
        // nitro: full throttle with extra force and a higher top speed
        if (this.speed < cfg.maxSpeed * 1.35 * this.flatFactor) engine = cfg.engineForce * 1.9 * power;
      } else if (c.throttle > 0.05) {
        if (this.speed < -1.5) brake = cfg.brakeForce * c.throttle;
        else if (this.speed < cfg.maxSpeed * this.flatFactor) engine = cfg.engineForce * c.throttle * power;
      }
      if (c.brake > 0.05) {
        if (this.speed > 1.5) brake = Math.max(brake, cfg.brakeForce * c.brake);
        else if (this.speed > -cfg.maxSpeed * 0.35) engine = -cfg.reverseForce * c.brake * power;
      }
    } else if (this.driver === 'none' || this.exploded) {
      brake = cfg.brakeForce * 0.3; // parked: hold still
    }

    // Bikes brake through the grip model (progressive levers, friction circle, lowside), not
    // the wheel brakes: the deceleration is applied directly along the direction of travel
    if (cfg.bike && !this.fallen && !this.exploded && this.driver !== 'none') {
      const frontIn = c.brake > 0.05 && this.speed > 1.5 ? c.brake : 0;
      bikeBrakeStep(this.bikeBrakes, frontIn, c.handbrake && Math.abs(this.speed) > 1 ? 1 : 0, dt);
      const aLat = Math.abs(this.speed * this.body.angvel().y);
      const r = bikeDecel(this.bikeBrakes, aLat, frontIn > 0 ? 0 : c.throttle);
      this.bikeDecelV = r.decel;
      if (frontIn > 0 || c.handbrake) brake = 0;
      const sp = Math.hypot(lv.x, lv.z);
      if (sp > 0.3 && r.decel > 0 && !(c.throttle > 0.05 && frontIn === 0 && !c.handbrake)) {
        const j = Math.min(cfg.mass * r.decel * dt, cfg.mass * sp) / sp;
        this.body.applyImpulse({ x: -lv.x * j, y: 0, z: -lv.z * j }, true);
      }
      // front braking while leaned pulls the bike tighter into the turn (rear braking doesn't)
      if (this.bikeBrakes.front > 0.05 && Math.abs(this.leanAngle) > 0.12 && this.speed > 4) {
        const av = this.body.angvel();
        const tuck = Math.sign(this.leanAngle) * FRONT_BRAKE_TUCK_YAW * (this.bikeBrakes.front * r.decel / GRAV) * dt * 6;
        this.body.setAngvel({ x: av.x, y: av.y - tuck, z: av.z }, true); // lean right (+) = turning right = yaw down
      }
      this.skidLevel = this.wheelsInContact >= 2 ? rearSkidLevel(this.bikeBrakes.rear, this.speed) : 0;
      // Space at speed: the locked rear steps out (steer to swing it); hold a wild slide too long and you go down
      if (c.handbrake && this.speed > 6 && Math.abs(c.steer) > 0.2 && this.wheelsInContact >= 2) {
        const av = this.body.angvel();
        this.body.setAngvel({ x: av.x, y: av.y + c.steer * 1.4 * dt * Math.min(1, this.speed / 15) * 6 * STEER_SIGN, z: av.z }, true);
      }
      if (this.driver === 'player' && slideCrash(this.slide, this.bikeBrakes.rear > 0.6, this.slip, this.speed, dt)) {
        this.slide.slideOver = 0;
        this.ctx.hud.toast('Lost the back end!', 'warn');
        this.crashBike();
      }
      // ABS: a locking front is released a little (it never throws you off; braking in a turn just runs wide)
      if (r.frontOver) this.bikeBrakes.front = Math.max(0, this.bikeBrakes.front - 4 * dt);
    } else if (cfg.bike) this.bikeDecelV = 0;

    // Steering with speed-sensitive falloff and a rate limit
    const speedFrac = Math.min(1, Math.abs(this.speed) / cfg.maxSpeed);
    // burst tyres pull to one side and wobble
    const pull = this.flat ? 0.12 * this.flatSide + Math.sin(this.ctx.time * 9) * 0.05 * Math.min(1, Math.abs(this.speed) / 15) : 0;
    const target = (c.steer + pull) * cfg.maxSteer * (1 - cfg.steerSpeedFalloff * speedFrac);
    const maxDelta = cfg.steerRate * dt;
    this.steerAngle += Math.max(-maxDelta, Math.min(maxDelta, target - this.steerAngle));
    const steer = this.steerAngle * STEER_SIGN;

    const driveFront = cfg.drive !== 'rear';
    const driveRear = cfg.drive !== 'front';
    const wheelsDriven = (driveFront ? 2 : 0) + (driveRear ? 2 : 0);
    const perWheel = (engine * ENGINE_SIGN * 4) / wheelsDriven / 4;
    // handbrake bookkeeping (grip comes back smoothly after release)
    if (c.handbrake) this.handbrakeHeld = true;
    else if (this.handbrakeHeld) {
      this.handbrakeHeld = false;
      this.handbrakeOffAt = this.ctx.time;
    }
    const style = this.ctx.settings.drivingStyle;
    const rearBias = rearGripBias(cfg.drive, style);
    const sinceRelease = this.ctx.time - this.handbrakeOffAt;
    for (let i = 0; i < 4; i++) {
      const front = i < 2;
      this.ctrl.setWheelSteering(i, front ? steer : 0);
      this.ctrl.setWheelEngineForce(i, (front ? driveFront : driveRear) ? perWheel : 0);
      this.ctrl.setWheelFrictionSlip(i, cfg.frictionSlip * (front ? 1 : rearBias));
      // front-biased brakes (65/35) keep the tail behind you under braking
      let b = brake * (style === 'grip' && !cfg.bike ? (front ? BRAKE_FRONT : BRAKE_REAR) : 1);
      let side = cfg.sideFriction;
      if (!front && !c.handbrake && style === 'grip' && sinceRelease < HANDBRAKE_RECOVERY && !this.drifting) {
        side = cfg.sideFriction * handbrakeRecovery(sinceRelease, cfg.driftSideFriction * 0.4);
      }
      if (!front && c.handbrake && !this.exploded) {
        // (bikes: the rear brake is in the grip model; a locked rear just loses side grip)
        if (!cfg.bike) b = Math.max(b, cfg.handbrakeForce);
        side = cfg.sideFriction * cfg.driftSideFriction * (cfg.bike ? 0.6 : 0.4);
      } else if (!front && this.drifting) {
        // sustained slide: the rear stays loose while you hold the throttle
        side = cfg.sideFriction * cfg.driftSideFriction * 0.3;
      }
      this.ctrl.setWheelBrake(i, b);
      this.ctrl.setWheelSideFrictionStiffness(i, side);
    }
    this.ctrl.updateVehicle(dt, undefined, groups(G.VEHICLE, G.STATIC | G.VEHICLE));
    // an unintended slide (no handbrake, not drifting) is gently straightened out
    if (!cfg.bike && !this.drifting && this.driver !== 'none') {
      const k = slideDamping(this.slip, c.handbrake, style, dt);
      if (k > 0) {
        const v2 = this.body.linvel();
        this.forward(_fwd);
        const fl = Math.hypot(_fwd.x, _fwd.z) || 1;
        const rx = _fwd.z / fl, rz = -_fwd.x / fl; // sideways axis
        const lat = v2.x * rx + v2.z * rz;
        const j = -lat * k * cfg.mass;
        this.body.applyImpulse({ x: rx * j, y: 0, z: rz * j }, true);
      }
    }

    // drift momentum: tyres biting again shouldn't kill the speed you slid in with
    if (!cfg.bike && this.driver === 'player' && !this.exploded && (this.drifting || this.ctx.time - this.handbrakeOffAt < 0.8 || c.handbrake)) {
      const v1 = this.body.linvel();
      const before = Math.hypot(lv.x, lv.z), after = Math.hypot(v1.x, v1.z);
      const keep = driftCarry(before, after, Math.abs(this.slip), c.brake > 0.05 || (c.handbrake && !this.drifting && this.ctx.time - this.handbrakeOffAt > 0.8));
      if (keep > after && after > 0.5) {
        const k = keep / after;
        this.body.setLinvel({ x: v1.x * k, y: v1.y, z: v1.z * k }, true);
      }
    }

    // Count grounded wheels
    let contact = 0;
    for (let i = 0; i < 4; i++) if (this.ctrl.wheelIsInContact(i)) contact++;
    this.wheelsInContact = contact;

    if (contact >= 2 && !this.exploded) {
      // Downforce keeps the car planted at speed
      const v2 = this.speed * this.speed;
      const down = cfg.downforce * v2 * (cfg.mass / 400) * dt;
      _up.set(0, 1, 0).applyQuaternion(this.currQuat);
      this.body.applyImpulse({ x: -_up.x * down, y: -_up.y * down, z: -_up.z * down }, true);

      // Yaw assist toward the bicycle-model yaw rate, which makes drifts controllable
      if (this.driver !== 'none' && Math.abs(this.speed) > 2) {
        // Bicycle-model yaw rate, clamped to what tire grip allows (a_lat = v * yawRate)
        const aLat = c.handbrake || this.drifting ? 15 : 10;
        const cap = Math.min(2.4, aLat / Math.max(1, Math.abs(this.speed)));
        let desired = THREE.MathUtils.clamp((this.speed * Math.tan(steer)) / this.wheelbase, -cap, cap);
        const av = this.body.angvel();
        const iy = (cfg.mass / 12) * ((2 * cfg.halfExtents[0]) ** 2 + (2 * cfg.halfExtents[2]) ** 2);
        let k = cfg.yawAssist * (c.handbrake ? 1.6 : 1) * 3;
        if (this.drifting) {
          // hold the slide: steering sets the drift angle (counter-steer reduces it) and a
          // soft limit stops it from spinning out past ~60°
          // slip = heading - travel direction, so a right-hand drift has slip < 0.
          // Steering into the drift widens the angle, counter-steering narrows it.
          const dir = this.driftDir; // +1 = drifting right (decided by the steering at entry)
          // centred stick: the angle relaxes over ~1.5 s so the car straightens out by itself
          const relax = Math.max(0, 1 - this.neutralTimer * 0.7);
          // bikes slide at smaller angles than cars (backing it in, not full drifts)
          const amp = cfg.bike ? 0.55 : 1;
          const target = -dir * amp * THREE.MathUtils.clamp((0.5 + 0.42 * c.steer * dir) * (Math.abs(c.steer) < 0.2 ? relax : 1), 0.0, 0.95);
          const err = this.slip - target;
          // d(slip)/dt = yawRate - headingRate, so follow the travel direction and close the error
          desired = this.headingRate - THREE.MathUtils.clamp(err * 5, -2.4, 2.4);
          // arcade: drive the yaw rate directly (tire torque alone can't hold a slide)
          const blend = Math.min(1, dt * 7);
          this.body.setAngvel({ x: av.x, y: av.y + (desired - av.y) * blend, z: av.z }, true);
          // on throttle, hold most of the entry speed along the travel direction (sideways tires bleed it fast)
          if (c.throttle > 0.1) {
            const lv2 = this.body.linvel();
            const sp = Math.hypot(lv2.x, lv2.z);
            const want = this.driftSpeed * 0.92 * c.throttle;
            if (sp > 1 && sp < want) {
              const j = cfg.mass * (want - sp) * Math.min(1, dt * 10) / sp;
              this.body.applyImpulse({ x: lv2.x * j, y: 0, z: lv2.z * j }, true);
            }
          }
        } else {
          const torque = (desired - av.y) * iy * k * dt;
          this.body.applyTorqueImpulse({ x: 0, y: torque, z: 0 }, true);
          // stability control: no unintended slides (only the handbrake / a drift break traction)
          if (!c.handbrake && !cfg.bike) {
            const av2 = this.body.angvel();
            const y = escYawRate(av2.y, this.headingRate, this.slip, this.speed, dt);
            if (y !== av2.y) this.body.setAngvel({ x: av2.x, y, z: av2.z }, true);
          }
        }
      }
    }
  }

  /** Bikes: no roll in the physics (the narrow base would tip); pitch stays for ramps. */
  private keepUpright(): void {
    const r = this.body.rotation();
    _q.set(r.x, r.y, r.z, r.w);
    _e.setFromQuaternion(_q, 'YXZ');
    if (Math.abs(_e.z) > 1e-4) {
      _q.setFromEuler(_e.set(_e.x, _e.y, 0, 'YXZ'));
      this.body.setRotation({ x: _q.x, y: _q.y, z: _q.z, w: _q.w }, true);
    }
    // drop angular velocity about the forward axis (roll)
    const av = this.body.angvel();
    _fwd.set(0, 0, 1).applyQuaternion(_q);
    const d = av.x * _fwd.x + av.y * _fwd.y + av.z * _fwd.z;
    this.body.setAngvel({ x: av.x - _fwd.x * d, y: av.y - _fwd.y * d, z: av.z - _fwd.z * d }, true);
  }

  private updateDrift(dt: number): void {
    const c = this.controls;
    if (this.cfg.bike && this.fallen) {
      this.drifting = false;
      return;
    }
    const sp = Math.abs(this.speed);
    if (this.driver === 'none' || this.exploded || this.wheelsInContact < 2) {
      if (this.wheelsInContact < 2 && this.drifting) return; // keep the state over small bumps
      this.drifting = false;
      return;
    }
    this.sinceDrift += dt;
    if (!this.drifting) {
      const steer = Math.abs(c.steer) > 0.3 ? Math.sign(c.steer) : 0;
      // handbrake + steer starts a drift; within a moment of one ending, a hard flick the
      // other way on the throttle links straight into the next one (no handbrake needed)
      // (throttle-only "linked" drifts only in Drift style: in Grip style the handbrake is the only way to slide)
      const linked = this.ctx.settings.drivingStyle === 'drift' && this.sinceDrift < 0.6 && steer !== 0 && steer !== this.driftDir && c.throttle > 0.5 && Math.abs(c.steer) > 0.7;
      if (sp > 9 && steer !== 0 && (c.handbrake || linked)) {
        this.drifting = true;
        this.driftTimer = 0;
        this.liftTimer = 0;
        this.neutralTimer = 0;
        // already sliding? drift the way the car is actually going sideways (slip < 0 = sliding right)
        this.driftDir = Math.abs(this.slip) > 0.15 && !linked ? (this.slip < 0 ? 1 : -1) : steer;
        this.driftSpeed = Math.min(Math.max(sp, this.driftSpeed * (linked ? 0.95 : 0)), this.cfg.maxSpeed);
        // a yaw kick so the slide starts right away instead of building up over half a second
        const av = this.body.angvel();
        this.body.setAngvel({ x: av.x, y: av.y - this.driftDir * (linked ? 1.6 : 1.1) * (this.cfg.bike ? 0.6 : 1), z: av.z }, true);
      }
      return;
    }
    this.driftTimer += dt;
    // lifting off for a moment doesn't kill the slide (lets you feather the throttle)
    this.liftTimer = c.throttle < 0.1 && !c.handbrake ? this.liftTimer + dt : 0;
    this.neutralTimer = Math.abs(c.steer) < 0.2 && !c.handbrake ? this.neutralTimer + dt : 0;
    const slipAbs = Math.abs(this.slip);
    const lowSlip = this.driftTimer > 0.35 && slipAbs < 0.12;
    // counter-steering hard straightens the car out: end the drift (a flick links into the next)
    const counter = this.driftTimer > 0.3 && c.steer * this.driftDir < -0.7 && slipAbs < 0.3;
    // Grip style: the slide ends shortly after the handbrake is let go
    const released = this.ctx.settings.drivingStyle === 'grip' && !c.handbrake && this.ctx.time - this.handbrakeOffAt > 0.4;
    if (lowSlip || counter || sp < 5 || c.brake > 0.5 || this.liftTimer > 0.35 || released) {
      this.drifting = false;
      this.sinceDrift = 0;
    }
  }

  /** Called every fixed step after world.step(). */
  afterStep(dt: number): void {
    this.prevPos.copy(this.currPos);
    this.prevQuat.copy(this.currQuat);
    this.syncTransforms();

    // Impact detection from the sudden velocity change
    const lv = this.body.linvel();
    _v.set(lv.x - this.prevVel.x, (lv.y - this.prevVel.y) * 0.4, lv.z - this.prevVel.z);
    const dv = _v.length();
    const dmg = impactDamage(dv, this.cfg.toughness) * (this.driver === 'player' ? PLAYER_CAR_DAMAGE_SCALE : 1);
    if (dmg > 0 && !this.exploded) {
      // Contact side = opposite of the velocity change (works for being rammed too,
      // not just for driving into things), in local space
      _v2.set(this.prevVel.x - lv.x, 0, this.prevVel.z - lv.z);
      if (_v2.lengthSq() > 0.01) {
        _v2.normalize();
        _q.copy(this.currQuat).invert();
        _v2.applyQuaternion(_q);
        const [hx, hy, hz] = this.cfg.halfExtents;
        const sx = Math.abs(_v2.x) > 1e-4 ? hx / Math.abs(_v2.x) : Infinity;
        const sz = Math.abs(_v2.z) > 1e-4 ? hz / Math.abs(_v2.z) : Infinity;
        const s = Math.min(sx, sz);
        this.breakParts(_v2.x, _v2.z, dmg);
        const point = _v.set(_v2.x * s, hy * 0.2, _v2.z * s);
        _v2.negate();
        dentBody(this.parts, point, _v2, Math.min(0.28, dv * 0.018));
        // world-space spark point
        point.applyQuaternion(this.currQuat).add(this.currPos);
        this.ctx.effects.sparks(point, Math.min(24, 4 + dv * 1.5));
      }
      this.ctx.audio.impact(this.currPos, Math.min(1, dv / 20));
      if (this.driver === 'player') {
        this.ctx.cameraRig.shake(Math.min(0.6, dv * 0.03));
        const hs = crashHitStop(dv);
        if (hs > 0) this.ctx.cameraRig.hitStop(hs, 0.08);
      }
      this.impacts++;
      this.applyDamage(dmg, this.driver === 'player');
      // a hard hit on a bike throws the rider off
      // (only a sideways / head-on hit: the suspension soaks up landing on the wheels)
      const dvH = Math.hypot(lv.x - this.prevVel.x, lv.z - this.prevVel.z);
      if (this.cfg.bike && dvH > 10 && this.driver === 'player') this.ctx.player.throwFromBike(this, dv);
      // an AI rider rammed (or riding into something) goes flying off, and the bike goes down
      else if (this.cfg.bike && dvH > 5 && this.driver === 'traffic') {
        this.ctx.traffic.seize(this);
        this.ctx.peds.spawnThrownRider(this, lv.x, lv.z, dvH);
        this.crashBike();
      }
    }

    // land vehicles that end up in the sea flood and sink
    if (!this.cfg.boat && !this.cfg.heli && !this.cfg.plane && !this.flooded && this.currPos.y < WATER_Y + 0.1 && inSea(this.ctx.city.harbor, this.currPos.x, this.currPos.z)) this.flood();
    if (this.cfg.boat) this.boatFx(dt);

    // cars: the body pitches and rolls on its springs from the accelerations it feels
    if (this.parts.sprung && dt > 0) {
      const grounded = this.wheelsInContact >= 2 && !this.exploded;
      const aLong = grounded ? (this.speed - this.prevSpeed) / dt : 0;
      // centripetal acceleration toward the inside of the turn (+X when turning left)
      const aLat = grounded ? this.speed * this.body.angvel().y : 0;
      bodyStep(this.bodyMotion, aLong, aLat, this.suspension, dt);
    }
    this.prevSpeed = this.speed;

    if (this.cfg.bike && !this.fallen && this.driver === 'player') this.bikeStunts(dt);

    // bikes lean into turns (visual): roughly speed × turn rate, smoothed
    if (this.cfg.bike) {
      // pitch: nose dive / stoppie under braking, wheelies (balanced by the rider, see bikeStunts)
      const pt = this.fallen ? 0 : Math.max(bikePitch(this.bikeDecelV, this.bikeBrakes.front, this.driver !== 'none' && !this.controls.stunt ? this.controls.throttle : 0, Math.abs(this.speed)), this.wheelie.angle);
      this.pitchV += (pt - this.pitchV) * Math.min(1, dt * 6);
      // sliding along on its side: sparks
      if (this.fallen && Math.abs(this.speed) > 3 && Math.random() < 0.5) this.ctx.effects.sparks(this.currPos, 2);
      const av = this.body.angvel();
      const grounded = this.wheelsInContact >= 2;
      const target = grounded && this.driver !== 'none' ? THREE.MathUtils.clamp(-av.y * this.speed * 0.05, -0.8, 0.8) : 0;
      this.leanAngle += (target - this.leanAngle) * Math.min(1, dt * 7);
    }

    // Burning -> explode
    if (this.health <= 0 && !this.exploded && !this.flooded) {
      this.burnTimer += dt;
      if (this.burnTimer >= BURN_TIME) this.explode();
    }

    // Auto-right an upside-down car the player is using
    _up.set(0, 1, 0).applyQuaternion(this.currQuat);
    if (_up.y < 0.25 && Math.abs(this.speed) < 2 && !this.exploded && !this.flooded && !this.cfg.heli && !this.cfg.plane && !this.cfg.tank && !this.cfg.boat) {
      this.upsideDownTime += dt;
      if (this.upsideDownTime > 2.5 && this.driver === 'player') {
        const yaw = this.yaw;
        _q.setFromAxisAngle(_v.set(0, 1, 0), yaw);
        this.body.setRotation({ x: _q.x, y: _q.y, z: _q.z, w: _q.w }, true);
        this.body.setTranslation({ x: this.currPos.x, y: this.currPos.y + 1.2, z: this.currPos.z }, true);
        this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
        this.upsideDownTime = 0;
      }
    } else this.upsideDownTime = 0;

    // Beached on a kerb / median / prop with the wheels hanging: after a moment of trying,
    // hop it off in the direction the player is pushing
    if (this.driver === 'player' && !this.cfg.heli && !this.cfg.plane && !this.cfg.boat && !this.exploded) {
      const c = this.controls;
      const lvb = this.body.linvel();
      if (isBeached(this.wheelsInContact, this.speed, _up.y, lvb.y, c.throttle > 0.2 || c.brake > 0.2)) {
        this.beachedTime += dt;
        if (this.beachedTime > BEACHED_TIME) {
          this.beachedTime = 0;
          const dir = c.throttle > 0.2 ? 1 : -1;
          this.forward(_v);
          this.body.setTranslation({ x: this.currPos.x, y: this.currPos.y + 0.35, z: this.currPos.z }, true);
          this.body.setLinvel({ x: _v.x * 3 * dir, y: 2.2, z: _v.z * 3 * dir }, true);
          this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
        }
      } else this.beachedTime = 0;
    }

    // Door animation
    this.doorOpen += Math.sign(this.doorTarget - this.doorOpen) * Math.min(Math.abs(this.doorTarget - this.doorOpen), dt * 4);

    // Damage effects (smoke/fire), throttled
    this.fxTimer -= dt;
    if (this.fxTimer <= 0) {
      this.fxTimer = 0.06;
      const hood = _v.set(0, this.cfg.halfExtents[1], this.cfg.halfExtents[2] * 0.7).applyQuaternion(this.currQuat).add(this.currPos);
      if (this.exploded) {
        if (!this.doused && Math.random() < 0.5) this.ctx.effects.smoke(hood, 0.9, true);
      } else if (this.health <= 0) {
        this.ctx.effects.fire(hood, 1);
        this.ctx.effects.smoke(hood, 1, true);
      } else if (this.flat && Math.abs(this.speed) > 8 && Math.random() < 0.4) {
        // rims grinding on the road
        _v2.set((Math.random() < 0.5 ? -1 : 1) * this.cfg.wheelX, this.cfg.wheelY - 0.3, Math.random() < 0.5 ? this.cfg.wheelFrontZ : this.cfg.wheelRearZ).applyQuaternion(this.currQuat).add(this.currPos);
        this.ctx.effects.sparks(_v2, 2);
      }
      if (!this.exploded && this.health > 0 && this.health < SMOKE_THRESHOLD) {
        this.ctx.effects.smoke(hood, 1 - this.health / SMOKE_THRESHOLD, this.health < SMOKE_THRESHOLD * 0.4);
      }
    }
  }

  /** Boats: bow spray, a foaming wake and a splash when the hull lands from a jump. */
  private boatFx(dt: number): void {
    const was = this.wasAfloat;
    this.wasAfloat = this.afloat;
    if (this.afloat && !was && this.prevVel.y < -3) {
      this.ctx.effects.splash(this.currPos, Math.min(1.4, -this.prevVel.y * 0.12));
      this.ctx.audio.splash(this.currPos, Math.min(1, -this.prevVel.y * 0.1));
    }
    this.wakeTimer -= dt;
    const sp = Math.abs(this.speed);
    if (!this.afloat || sp < 3 || this.wakeTimer > 0) return;
    this.wakeTimer = 0.05;
    const [hx, , hz] = this.cfg.halfExtents;
    const k = Math.min(1, sp / this.cfg.boat!.maxSpeed);
    for (const sx of [-1, 1]) {
      // stern wash
      _v.set(sx * hx * 0.8, 0, -hz).applyQuaternion(this.currQuat).add(this.currPos);
      _v.y = WATER_Y + 0.05;
      _v2.set(sx * 2.5 * k, 0, -2).applyQuaternion(this.currQuat);
      this.ctx.effects.wake(_v, _v2.x, _v2.z, k + Math.abs(this.slip) * 2);
      // bow spray off the chines at speed
      if (k > 0.35) {
        _v.set(sx * hx * 0.9, 0, hz * 0.45).applyQuaternion(this.currQuat).add(this.currPos);
        _v.y = WATER_Y + 0.1;
        _v2.set(sx * 3.5 * k, 0, 0).applyQuaternion(this.currQuat);
        this.ctx.effects.wake(_v, _v2.x, _v2.z, k * 0.6);
      }
    }
  }

  /**
   * Bike lowside: the front tucked under hard braking mid-corner. The bike tips onto its
   * side and slides, the rider is thrown. It stays down until someone picks it up.
   */
  crashBike(): void {
    if (!this.cfg.bike || this.fallen) return;
    this.fallen = true;
    this.drifting = false;
    this.bikeBrakes.front = this.bikeBrakes.rear = this.bikeBrakes.overload = 0;
    const side = this.leanAngle >= 0 ? 1 : -1; // + = leaning right
    // roll over toward the lean (positive rotation about the forward axis tips it right)
    this.forward(_fwd);
    const av = this.body.angvel();
    this.body.setAngvel({ x: av.x + _fwd.x * side * 3.2, y: av.y, z: av.z + _fwd.z * side * 3.2 }, true);
    this.body.setLinearDamping(0.7);
    this.leanAngle = 0;
    this.ctx.effects.sparks(this.currPos, 18);
    this.ctx.audio.impact(this.currPos, 0.7);
    if (this.driver === 'player') {
      this.ctx.hud.toast('Wiped out!', 'warn');
      this.ctx.player.throwFromBike(this, Math.abs(this.speed) * 0.6);
    }
  }

  /**
   * Bike stunts (player only): hold the wheelie key to lift the front and balance it with
   * the throttle / brake; in the air W/S flip it and A/D spin it. Landing on the wheels
   * pays the trick, landing on your head is a crash.
   */
  private bikeStunts(dt: number): void {
    const c = this.controls;
    const ctx = this.ctx;
    _up.set(0, 1, 0).applyQuaternion(this.currQuat);
    if (this.wheelsInContact >= 1) this.airTime = 0;
    if (this.wheelsInContact >= 2) {
      if (this.airborne) {
        this.airborne = false;
        if (!cleanLanding(_up.y)) {
          this.crashBike();
          return;
        }
        const r = trickResult(this.airTrick);
        if (r.name) ctx.stunts.trick(r.name, 150 * Math.abs(r.flips) + 100 * r.spins, 40 * Math.abs(r.flips) + 25 * r.spins);
      }
      const ev = wheelieStep(this.wheelie, c.stunt ? 1 : 0, c.throttle, Math.max(c.brake, this.bikeBrakes.front), this.speed, dt);
      if (ev === 'ended') {
        const d = Math.round(this.wheelie.dist);
        this.wheelie.dist = 0;
        ctx.stunts.trick(`WHEELIE ${d} m`, d * 3, Math.round(d * 0.8));
      } else if (ev === 'loop') {
        ctx.hud.toast('Looped it! Ease off the throttle to hold a wheelie', 'warn');
        this.crashBike();
      }
      return;
    }
    if (this.wheelsInContact === 0) {
      this.airTime += dt;
      // a bump, kerb or pothole isn't a jump: no flip controls or landing check until it's real air
      if (!this.airborne && !isRealJump(this.airTime)) return;
      if (!this.airborne) {
        this.airborne = true;
        this.airTrick.pitch = this.airTrick.yaw = 0;
        this.wheelie.angle = this.wheelie.rate = this.wheelie.dist = 0;
      }
      // air control: W = front flip, S / X = backflip, A/D = spin
      _v.set(-1, 0, 0).applyQuaternion(this.currQuat); // right axis
      const flip = (c.throttle > 0.1 ? 1 : 0) - (c.brake > 0.1 || c.stunt ? 1 : 0);
      const av = this.body.angvel();
      const pitchRate = av.x * _v.x + av.y * _v.y + av.z * _v.z;
      const yawRate = av.x * _up.x + av.y * _up.y + av.z * _up.z;
      const k = Math.min(1, dt * 6);
      const dp = (flip * -5.5 - pitchRate) * (flip !== 0 ? k : 0);
      const dy = (-c.steer * 5 - yawRate) * (Math.abs(c.steer) > 0.1 ? k : 0);
      this.body.setAngvel({ x: av.x + _v.x * dp + _up.x * dy, y: av.y + _v.y * dp + _up.y * dy, z: av.z + _v.z * dp + _up.z * dy }, true);
      // rotation collected (front flip = nose down = negative about the right axis)
      this.airTrick.pitch -= pitchRate * dt;
      this.airTrick.yaw += yawRate * dt;
    }
  }

  /** Back on its wheels (someone got on a fallen bike). */
  private standUp(): void {
    const yaw = this.yaw;
    _q.setFromAxisAngle(_v.set(0, 1, 0), yaw);
    this.body.setRotation({ x: _q.x, y: _q.y, z: _q.z, w: _q.w }, true);
    this.body.setTranslation({ x: this.currPos.x, y: this.currPos.y + 0.45, z: this.currPos.z }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setLinearDamping(0.05);
    this.fallen = false;
    this.airborne = false;
    this.wheelie.angle = this.wheelie.rate = this.wheelie.dist = 0;
  }

  /** Damages the panels facing a hit (local dir) and throws off the ones that break. */
  breakParts(dx: number, dz: number, damage: number): void {
    const broke = hitParts(this.partState, dx, dz, damage, _brk);
    if (!broke.length) return;
    const lv = this.body.linvel();
    for (const id of broke) {
      const g = this.parts.detachables[id];
      if (PARTS[id].kind === 'light') {
        g.updateWorldMatrix(true, false);
        _v.setFromMatrixPosition(g.matrixWorld);
        this.ctx.effects.sparks(_v, 6);
        g.visible = false;
        continue;
      }
      // fling it off: the car's velocity plus a push out from the side that was hit
      _v.set(dx, 0.2, dz).normalize().applyQuaternion(this.currQuat).multiplyScalar(3);
      _v.x += lv.x * 0.7;
      _v.y += Math.max(0, lv.y);
      _v.z += lv.z * 0.7;
      this.ctx.debris.spawn(g, _v, id === 'bumperF' || id === 'bumperR' ? null : this.parts.bodyMat);
    }
    this.ctx.audio.impact(this.currPos, 0.8);
    if (this.driver === 'player') this.ctx.bus.emit('stat', { id: 'partsLost', value: partsLost(this.partState) });
  }

  /** Spike strip: all four tyres burst (until repaired). Slower, less grip, pulls to one side. */
  puncture(): void {
    if (this.flat || this.cfg.heli || this.cfg.plane || this.cfg.tank || this.cfg.boat) return;
    this.flat = true;
    this.flatSide = Math.random() < 0.5 ? -1 : 1;
    for (let i = 0; i < 4; i++) this.ctrl.setWheelFrictionSlip(i, this.cfg.frictionSlip * 0.5);
    for (const w of this.parts.wheels) w.scale.set(1, 0.84, 1);
    _v.copy(this.currPos);
    this.ctx.effects.sparks(_v, 20);
    this.ctx.audio.impact(_v, 0.7);
  }

  get flatFactor(): number {
    return this.flat ? 0.5 : 1;
  }

  /** Full repair (respray garage / debug): health, dents and every broken-off part. */
  repair(): void {
    if (this.exploded) return;
    // new glass
    const cab = this.parts.cabin;
    if (cab?.userData.origMat) {
      cab.material = cab.userData.origMat;
      delete cab.userData.origMat;
    }
    this.glassBroken = 0;
    if (this.flat) {
      this.flat = false;
      for (let i = 0; i < 4; i++) this.ctrl.setWheelFrictionSlip(i, this.cfg.frictionSlip);
      for (const w of this.parts.wheels) w.scale.set(1, 1, 1);
    }
    this.health = VEHICLE_MAX_HEALTH;
    this.burnTimer = 0;
    this.partState = createParts();
    for (const g of Object.values(this.parts.detachables)) {
      g.visible = true;
      g.rotation.set(0, 0, 0);
    }
    if (this.cfg.heli || this.cfg.bike || this.cfg.boat) this.noPanels();
    resetBody(this.parts);
  }

  applyDamage(amount: number, byPlayer: boolean, kind: DamageKind = 'raw'): void {
    if (this.exploded || amount <= 0) return;
    if (this.driver === 'player' && this.ctx.debug.godMode) return;
    this.health = Math.max(0, this.health - damageTaken(amount, this.cfg.toughness, kind));
    if (byPlayer) this.lastDamageByPlayer = true;
  }

  explode(): void {
    if (this.exploded) return;
    this.exploded = true;
    this.health = 0;
    const m = this.parts.bodyMat;
    m.color.setHex(0x161412);
    m.roughness = 1;
    m.metalness = 0;
    this.parts.tailMat.emissiveIntensity = 0;
    this.sirenOn = false;
    // the blast blows the lids and doors off
    for (const id of ['hood', 'trunk', 'door'] as const) {
      if (this.partState[id] > 0 && Math.random() < 0.8) {
        this.partState[id] = 0;
        _v.set((Math.random() - 0.5) * 6, 7 + Math.random() * 4, (Math.random() - 0.5) * 6);
        this.ctx.debris.spawn(this.parts.detachables[id], _v, m);
      }
    }
    this.controls.throttle = this.controls.brake = this.controls.steer = 0;
    // Kick upward with a random tumble
    const mass = this.cfg.mass;
    this.body.applyImpulse({ x: (Math.random() - 0.5) * mass * 2, y: mass * 6.5, z: (Math.random() - 0.5) * mass * 2 }, true);
    this.body.applyTorqueImpulse({ x: (Math.random() - 0.5) * mass * 3, y: (Math.random() - 0.5) * mass * 2, z: (Math.random() - 0.5) * mass * 3 }, true);
    this.ctx.bus.emit('explosion', { position: this.currPos.clone(), radius: 9, damage: 120, byPlayer: this.lastDamageByPlayer || this.driver === 'player' });
  }

  /** Interpolated visual update. Read-only with respect to physics. */
  render(alpha: number, time: number, night: number): void {
    const root = this.parts.root;
    root.position.lerpVectors(this.prevPos, this.currPos, alpha);
    // level of detail by camera distance (far cars are a handful of draw calls instead of ~25)
    const cd = root.position.distanceToSquared(this.ctx.camera.position);
    const lod = cd > LOD_CULL * LOD_CULL ? 3 : cd > LOD_FAR * LOD_FAR ? 2 : cd > LOD_MID * LOD_MID ? 1 : 0;
    if (lod !== this.lod) {
      this.lod = lod;
      for (const o of this.parts.lodMid) o.visible = lod === 0;
      for (const o of this.parts.lodFar) o.visible = lod < 2;
      // helicopters stay visible from far away (they're up in the sky)
      root.visible = lod < 3 || !!this.cfg.heli || !!this.cfg.plane;
    }

    root.quaternion.slerpQuaternions(this.prevQuat, this.currQuat, alpha);
    const cfg = this.cfg;
    if (this.parts.rotor) {
      this.parts.rotor.rotation.y = this.cfg.tank ? this.turretYaw : this.rotorPhase;
      this.parts.tailRotor!.rotation.x = this.rotorPhase * 1.7;
    }
    const wmap = this.parts.wheelMap;
    for (let i = 0; i < (lod >= 2 ? 0 : this.parts.wheels.length); i++) {
      const pivot = this.parts.wheels[i];
      const w = wmap ? wmap[i] : i; // bikes: two drawn wheels follow raycast wheels 0 and 2
      const len = this.ctrl.wheelSuspensionLength(w) ?? cfg.suspensionRest;
      pivot.position.y = cfg.wheelY - len;
      pivot.rotation.y = this.ctrl.wheelSteering(w) ?? 0;
      this.parts.wheelSpin[i].rotation.x = this.ctrl.wheelRotation(w) ?? 0;
    }
    if (this.parts.sprung) {
      // + pitch = nose up (rotation.x lowers the nose), + roll = left side down
      this.parts.sprung.rotation.x = -this.bodyMotion.pitch;
      this.parts.sprung.rotation.z = -this.bodyMotion.roll;
    }
    if (this.parts.lean) {
      const ln = this.parts.lean;
      ln.rotation.z = this.leanAngle;
      // pitch about the wheel that stays down (rear for a wheelie, front for a stoppie / dive)
      const rx = -this.pitchV;
      ln.rotation.x = rx;
      const pz = this.pitchV > 0 ? cfg.wheelRearZ : cfg.wheelFrontZ;
      ln.position.y = this.leanBaseY + Math.sin(rx) * pz;
      ln.position.z = pz - Math.cos(rx) * pz;
    }
    if (this.parts.rider) {
      const rd = this.parts.rider;
      rd.visible = this.driver !== 'none' && !this.exploded && !(this.driver === 'player' && this.ctx.cameraRig.firstPerson);
      if (cfg.bike && rd.visible) {
        const pose = riderPose(this.leanAngle, this.pitchV, this.speed, this.bikeDecelV / 9.81, this.slip, this.bikeBrakes.rear > 0.6);
        rd.rotation.set(pose.pitch * 0.6, 0, pose.roll * 0.5);
        rd.position.set(pose.hang, pose.rise, 0);
      }
    }
    // loose panels: fine until ~25% damaged, then they sag/lift more and rattle at speed
    const det = this.parts.detachables;
    const rattle = Math.min(1, Math.abs(this.speed) / 25) * Math.sin(time * 31 + this.id);
    const loose = (id: PartId) => Math.max(0, Math.min(1, (0.75 - partHealth(this.partState, id)) / 0.75));
    let l = loose('hood');
    det.hood.rotation.x = -(l * 0.42 + l * rattle * 0.05);
    l = loose('trunk');
    det.trunk.rotation.x = l * 0.38 + l * rattle * 0.05;
    l = loose('bumperF');
    det.bumperF.rotation.z = l * 0.22 + l * rattle * 0.03;
    l = loose('bumperR');
    det.bumperR.rotation.z = l * 0.22 + l * rattle * 0.03;
    this.parts.door.rotation.y = -(this.doorOpen * 1.1 + loose('door') * (0.3 + rattle * 0.06));
    const braking = this.controls.brake > 0.1 && this.speed > 0.5;
    this.parts.tailMat.emissiveIntensity = this.exploded ? 0 : braking ? 3 : 0.3 + night * 1.2;
    const lb = this.parts.lightBar;
    if (lb) {
      const on = this.sirenOn && !this.exploded;
      const phase = Math.floor(time * 6) % 2 === 0;
      const onC = lb.on ?? DEFAULT_ON, offC = lb.off ?? DEFAULT_OFF;
      lb.red.color.setHex(on && phase ? onC[0] : offC[0]);
      lb.blue.color.setHex(on && !phase ? onC[1] : offC[1]);
    }
  }

  get grounded(): boolean {
    return this.wheelsInContact >= 2;
  }

  /** Where raycast wheel `i` touches the ground (world space), or false if it's in the air. */
  wheelContact(i: number, out: THREE.Vector3): boolean {
    if (i >= this.ctrl.numWheels() || !this.ctrl.wheelIsInContact(i)) return false;
    const p = this.ctrl.wheelContactPoint(i);
    if (!p) return false;
    out.set(p.x, p.y, p.z);
    return true;
  }

  /** Fire crew: a burning (not yet exploded) vehicle is put out and stops counting down. */
  extinguish(): boolean {
    if (this.exploded) {
      // a smouldering wreck: hosing it down stops the smoke
      if (this.doused) return false;
      this.doused = true;
      return true;
    }
    if (this.health > 0) return false;
    this.health = 12;
    this.burnTimer = 0;
    return true;
  }

  /** Teleport (fixed-step only). */
  placeAt(x: number, y: number, z: number, yaw: number): void {
    _q.setFromAxisAngle(_v.set(0, 1, 0), yaw);
    this.body.setTranslation({ x, y, z }, true);
    this.body.setRotation({ x: _q.x, y: _q.y, z: _q.z, w: _q.w }, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.syncTransforms();
    this.prevPos.copy(this.currPos);
    this.prevQuat.copy(this.currQuat);
  }

  private syncTransforms(): void {
    const t = this.body.translation();
    const r = this.body.rotation();
    this.currPos.set(t.x, t.y, t.z);
    this.currQuat.set(r.x, r.y, r.z, r.w);
  }

  dispose(): void {
    this.ctx.physics.owners.delete(this.collider.handle);
    this.ctx.physics.world.removeVehicleController(this.ctrl);
    this.ctx.physics.world.removeRigidBody(this.body);
    this.ctx.scene.remove(this.parts.root);
    disposeVehicleMesh(this.parts);
  }
}
