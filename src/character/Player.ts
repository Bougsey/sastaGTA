import * as THREE from 'three';
import { loadProfile } from '../progress/profileStore';
import { applyLookToAppearance } from '../progress/lookApply';
import { safeStorage } from '../core/Settings';
import { danceXp, EMOTE_TIME } from '../world/buskLogic';
import { soberStep } from '../world/nightlifeLogic';
import { JACK_YANK_AT, jackReaction } from '../ai/jackLogic';
import { hungerStep, regenFactor, REFRESH_SPEED, starveDamage } from '../world/foodLogic';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { GameContext } from '../core/GameContext';
import { G, groups } from '../core/Physics';
import { createPlayerState, isInVehicle, transition, type PlayerStateData } from './PlayerState';
import { CharacterModel, PLAYER_APPEARANCE, type CharacterVisual } from './CharacterRig';
import { createPlayerVisual } from './CharacterAssets';
import type { Vehicle } from '../vehicles/Vehicle';
import { CAR_HIT_COOLDOWN, carHitDamage } from '../vehicles/damage';
import type { DoorInfo } from '../world/City';
import type { InteriorAction } from '../world/Interiors';
import { dryPoint, inSea, SWIM_Y, WATER_Y } from '../world/harborLogic';
import { absorbDamage } from '../combat/armorLogic';
import { createGait, gaitStep } from './gaitLogic';
import { bailDamage, BAIL_CARRY, BAIL_MIN_SPEED, ROPE_LIP_SEARCH, ROPE_RANGE, ropeDuration } from './gearLogic';
import { canOpenChute, CHUTE_GLIDE, chuteVelY, dropHeight, fallDamage, FALL_STAGGER_HEIGHT } from './fallLogic';
import { canClimb, climbDuration, climbPath, CLIMB_MAX, CLIMB_REACH } from './climbLogic';
import { approachVelocity, bufferedJump, coyoteJump, stepUpHeight, WALK_SPEED } from './locomotionLogic';
import { BREATH_MAX, breathStep, chuteClearance, DIVE_DEPTH, drownDamage } from './swimLogic';

const HALF_H = 0.5;
const RADIUS = 0.36;
const FOOT_OFFSET = HALF_H + RADIUS; // body center -> feet
const WALK = 4.6; // a brisk jog by default (Shift sprints); 3.4 felt sluggish
const RUN = 7.0;
const AIM_WALK = 2.8;
const JUMP = 5.6;
const GRAVITY = 20;
const ENTER_RADIUS = 3.6;
const SWIM = 2.2;
const SWIM_FAST = 3.6;
const DOOR_RADIUS = 2.0;

/** A ram-air canopy: an arched wing above the jumper on four lines. */
function buildChute(): THREE.Group {
  const g = new THREE.Group();
  const canopyGeo = new THREE.CylinderGeometry(3.2, 3.2, 2.2, 18, 1, true, -Math.PI / 2.4, Math.PI / 1.2).rotateZ(Math.PI / 2).rotateY(Math.PI / 2);
  const canopy = new THREE.Mesh(canopyGeo, new THREE.MeshStandardMaterial({ color: 0xff5a1f, roughness: 0.6, side: THREE.DoubleSide }));
  canopy.position.y = 1.4;
  canopy.castShadow = true;
  g.add(canopy);
  const lineMat = new THREE.MeshBasicMaterial({ color: 0x222222 });
  for (const sx of [-1, 1]) for (const sz of [-0.8, 0.8]) {
    const line = new THREE.Mesh(new THREE.BoxGeometry(0.02, 3.2, 0.02), lineMat.clone());
    line.position.set(sx * 1.25, 0.7, sz * 0.6);
    line.rotation.z = -sx * 0.42;
    g.add(line);
  }
  lineMat.dispose();
  return g;
}

const _shell = new THREE.Vector3();
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _move = new THREE.Vector3();
const _mv = new THREE.Vector3();
const _q = new THREE.Quaternion();

export type Interaction =
  | { kind: 'vehicle'; vehicle: Vehicle }
  | { kind: 'door'; door: DoorInfo }
  | { kind: 'interior'; action: InteriorAction; label: string }
  | null;

export class Player {
  readonly body: RAPIER.RigidBody;
  readonly collider: RAPIER.Collider;
  readonly controller: RAPIER.KinematicCharacterController;
  model: CharacterVisual;
  state: PlayerStateData = createPlayerState();
  health = 100;
  maxHealth = 100;
  /** food meter 0..100 (world/foodLogic) */
  hunger = 100;
  /** 0..1 from drinks at a bar (camera sway); wears off */
  tipsy = 0;
  /** seconds of faster running left (after a drink) */
  refreshed = 0;
  private sprinting = false;
  /** riding as a passenger (world/Rides): hidden, glued to this vehicle */
  riding: Vehicle | null = null;
  /** body armour (0..100, see combat/armorLogic): soaks most of each hit until used up */
  armor = 0;
  vehicle: Vehicle | null = null;
  aiming = false;
  firing = false;
  yaw = Math.PI; // facing yaw; forward = (sin, 0, cos)
  money = 0;
  /** collectible coins (second currency) */
  coins = 0;
  velY = 0;
  grounded = true;
  moveSpeed = 0;
  /** horizontal ground velocity with momentum (m/s) */
  private hv = { x: 0, z: 0 };
  /** the speed the player is asking for this step (m/s) */
  private intent = 0;
  /** C / Caps Lock: walk instead of the default jog */
  walkMode = false;
  interaction: Interaction = null;
  /** in the sea (on foot): slow, can't shoot or jump; Space climbs out next to dry land */
  swimming = false;
  /** where Space would climb out to (null = no dry land within reach) */
  climbOut: { x: number; z: number; y: number } | null = null;
  deadTime = 0;
  lastDamageTime = -99;
  /** knockback velocity (from cars/explosions), decays */
  readonly push = new THREE.Vector3();
  private lastCarHit = -10;
  /** seconds left knocked down after a hard landing (slow, no jumping) */
  private stagger = 0;
  private thrownFrom: Vehicle | null = null;
  /** carjacking in progress: the owner is still in the seat until the door opens */
  private jackPending: Vehicle | null = null;
  private thrownAt = -99;
  private jumpedAt = -99;
  /** last time on the ground / last Space pressed in the air (coyote time + jump buffer) */
  private lastGroundAt = -99;
  private jumpBufAt = -99;
  private readonly gait = createGait();
  private jamCheck = 0;
  private leftVehicle: Vehicle | null = null;
  private leftAt = -99;
  private jumpWarnAt = -99;
  /** thrown off a bike: head-over-heels spin (rad) and its rate; lying on the ground after */
  private tumble = 0;
  private tumbleRate = 0;
  private downed = 0;
  /** seconds left of a street dance emote (see emote()) */
  emoteT = 0;
  private baraatDance = false;
  /** parachute open (falling from height: Space pulls the cord) */
  chute = false;
  /** a packed parachute to jump with (bought, or from under an aircraft seat) */
  hasChute = false;
  /** grappling rope (Z) */
  hasRope = false;
  private ropeLine: THREE.Line;
  private ropeAnchor = new THREE.Vector3();
  private ropeUntil = -1;
  private chuteMesh: THREE.Group;
  private chuteHinted = false;
  private prevPos = new THREE.Vector3();
  private currPos = new THREE.Vector3();
  private walkPhase = 0;
  private enterFrom = new THREE.Vector3();
  private stepTimer = 0;
  /** seconds of air left (diving: hold Ctrl / X in the water) */
  breath = BREATH_MAX;
  /** head under the surface right now */
  underwater = false;
  private swimHinted = false;
  private chuteOpenAt = -99;
  /** seconds pushing into something low while moving (auto-vault) */
  private blockedFor = 0;
  private shellAt = -99;
  private underFor = 0;
  private stuckFor = 0;
  /** last spot you were walking freely (unstick target) */
  private readonly lastFree = new THREE.Vector3();
  /** ledge climb in progress (see tryClimb) */
  private readonly climb = { active: false, t: 0, dur: 0.4, from: new THREE.Vector3(), to: new THREE.Vector3() };
  private exitSideVal = 1;

  constructor(private ctx: GameContext, x: number, z: number, yaw: number) {
    const { R, world } = ctx.physics;
    this.body = world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(x, FOOT_OFFSET + 0.2, z));
    // Player collides physically only with statics; the character controller queries vehicles too.
    this.collider = world.createCollider(R.ColliderDesc.capsule(HALF_H, RADIUS).setCollisionGroups(groups(G.PLAYER, G.STATIC)), this.body);
    this.ropeLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 1, 0)]), new THREE.LineBasicMaterial({ color: 0x3a2a18 }));
    this.ropeLine.frustumCulled = false;
    this.ropeLine.visible = false;
    ctx.scene.add(this.ropeLine);
    this.chuteMesh = buildChute();
    this.chuteMesh.visible = false;
    ctx.scene.add(this.chuteMesh);
    this.controller = world.createCharacterController(0.03);
    this.controller.enableAutostep(0.4, 0.2, false);
    this.controller.enableSnapToGround(0.35);
    this.controller.setMaxSlopeClimbAngle((50 * Math.PI) / 180);
    this.controller.setApplyImpulsesToDynamicBodies(true);
    this.controller.setCharacterMass(80);
    // the character creator's look (local profile): procedural model colours + the skinned body
    const look = loadProfile(safeStorage()).look;
    applyLookToAppearance(PLAYER_APPEARANCE, look);
    this.model = createPlayerVisual(look) ?? new CharacterModel();
    ctx.scene.add(this.model.root);
    this.yaw = yaw;
    this.syncPos();
    this.prevPos.copy(this.currPos);
  }

  get mode() {
    return this.state.mode;
  }

  /** Feet position (latest physics state). */
  get position(): THREE.Vector3 {
    return this.currPos;
  }

  get inVehicle(): boolean {
    return isInVehicle(this.state.mode);
  }

  /** Interpolated feet position for rendering/camera. */
  renderPosition(out: THREE.Vector3): THREE.Vector3 {
    if (this.vehicle && this.state.mode === 'driving') return this.vehicle.parts.root.getWorldPosition(out);
    if (this.riding) return this.riding.parts.root.getWorldPosition(out);
    return out.lerpVectors(this.prevPos, this.currPos, this.ctx.alpha);
  }

  private syncPos(): void {
    const t = this.body.translation();
    this.currPos.set(t.x, t.y - FOOT_OFFSET, t.z);
  }

  /** Fixed-step update. */
  update(dt: number): void {
    const ctx = this.ctx;
    const input = ctx.input;
    this.prevPos.copy(this.currPos);
    const prevMode = this.state.mode;
    this.state = transition(this.state, { type: 'tick', dt });

    switch (this.state.mode) {
      case 'onFoot':
        this.updateOnFoot(dt);
        break;
      case 'entering':
        this.updateEntering();
        break;
      case 'driving':
        this.updateDriving(dt);
        break;
      case 'exiting':
        this.updateExiting();
        break;
      case 'dead':
        this.deadTime += dt;
        this.aiming = false;
        break;
    }

    // Mode-change side effects
    if (prevMode !== this.state.mode) this.onModeChanged(prevMode);

    // Health regen after a while without damage
    // hunger: an empty stomach slows, then stops regeneration, and starving drains (never kills)
    if (this.state.mode !== 'dead' && !ctx.paused && !ctx.debug.godMode) {
      const act = this.inVehicle ? 'drive' : this.swimming ? 'swim' : this.sprinting && this.moveSpeed > 3 ? 'sprint' : this.moveSpeed < 0.3 ? 'idle' : 'walk';
      this.hunger = hungerStep(this.hunger, dt, act);
      if (this.tipsy > 0) this.tipsy = soberStep(this.tipsy, dt);
      this.health += starveDamage(this.hunger, this.health, dt);
    }
    this.refreshed = Math.max(0, this.refreshed - dt);
    if (this.state.mode !== 'dead' && ctx.time - this.lastDamageTime > 6 && this.health < this.maxHealth) {
      this.health = Math.min(this.maxHealth, this.health + dt * 4 * regenFactor(this.hunger));
    }
    input.consume('interact');
  }

  private onModeChanged(prev: string): void {
    const ctx = this.ctx;
    const m = this.state.mode;
    if (m === 'driving' && this.vehicle) {
      this.vehicle.doorTarget = 0;
      ctx.cameraRig.setMode('vehicle');
      ctx.hud.toast(this.vehicle.cfg.name, 'info');
      if ((this.vehicle.cfg.heli || this.vehicle.cfg.plane) && !this.hasChute) {
        this.hasChute = true;
        ctx.hud.toast('There was a parachute under the seat. You took it.', 'info');
      }
    }
    if (m === 'onFoot' && prev === 'exiting' && this.vehicle) {
      this.finishExit(this.vehicle, this.exitSideVal);
      this.vehicle.doorTarget = 0;
      this.vehicle = null;
    }
    if (m === 'dead') {
      this.deadTime = 0;
      ctx.cameraRig.setMode('dead');
      ctx.bus.emit('playerDied', {});
    }
  }

  // ------------------------------------------------------------------ on foot
  private updateOnFoot(dt: number): void {
    const ctx = this.ctx;
    const input = ctx.input;
    this.collider.setEnabled(true);
    if (this.climb.active) {
      this.updateClimb(dt);
      return;
    }
    if (this.riding) {
      // passenger: sit in the back, out of sight; the cab drives (world/Rides ends the trip)
      const v = this.riding;
      this.collider.setEnabled(false);
      this.currPos.copy(v.currPos);
      this.yaw = v.yaw;
      this.moveSpeed = 0;
      this.velY = 0;
      this.aiming = false;
      this.interaction = null;
      this.body.setNextKinematicTranslation({ x: this.currPos.x, y: this.currPos.y + FOOT_OFFSET, z: this.currPos.z });
      return;
    }
    const camYaw = ctx.cameraRig.yaw;
    const mx = input.moveX, my = input.moveY;
    // in the sea? (feet below the surface, out in open water)
    const harbor = ctx.city.harbor;
    const wet = !ctx.interiors.inside && this.currPos.y < WATER_Y - 0.25 && inSea(harbor, this.currPos.x, this.currPos.z);
    if (wet && !this.swimming) {
      ctx.effects.splash(this.currPos, Math.min(1, 0.3 + Math.abs(this.velY) * 0.06));
      ctx.audio.splash(this.currPos, Math.min(1, 0.3 + Math.abs(this.velY) * 0.06));
    }
    this.swimming = wet;
    this.aiming = input.isHeld('aim') && !ctx.paused && !wet;
    const sprint = input.isHeld('sprint') && !this.aiming;
    this.sprinting = sprint;
    this.stagger = Math.max(0, this.stagger - dt);
    // C / Caps Lock: walk instead of jog (Shift still sprints)
    if (input.consume('walk')) {
      this.walkMode = !this.walkMode;
      ctx.hud.toast(this.walkMode ? 'Walking (C to jog)' : 'Jogging (C to walk)', 'info');
    }
    const jog = this.walkMode ? WALK_SPEED : WALK;
    const speed = (wet ? (sprint ? SWIM_FAST : SWIM) : this.aiming ? AIM_WALK : sprint ? RUN * (this.refreshed > 0 ? REFRESH_SPEED : 1) : jog) * (this.stagger > 0 ? 0.45 : 1);
    // camera-relative movement: the stick / keys set a target velocity...
    const fx = Math.sin(camYaw), fz = Math.cos(camYaw);
    const rx = -fz, rz = fx;
    _move.set(fx * my + rx * mx, 0, fz * my + rz * mx);
    const len = Math.min(1, _move.length());
    if (len > 0.01) _move.normalize().multiplyScalar(speed * len);
    else _move.set(0, 0, 0);
    // ...which the body reaches with a little momentum (see locomotionLogic)
    const wantYaw = len > 0.01 ? Math.atan2(_move.x, _move.z) : null;
    this.intent = len > 0.01 ? speed * len : 0;
    approachVelocity(this.hv, _move.x, _move.z, this.grounded || wet, dt);
    _move.set(this.hv.x, 0, this.hv.z);
    this.moveSpeed = _move.length();
    this.updateEmote(dt, wet);
    // H on foot is only for haggling (world/Rides runs first); drop any leftover press
    ctx.input.consume('horn');

    // facing
    let targetYaw = this.yaw;
    if (this.aiming || this.firing || ctx.cameraRig.firstPerson) targetYaw = camYaw;
    else if (wantYaw !== null) targetYaw = wantYaw;
    let d = targetYaw - this.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    this.yaw += d * Math.min(1, dt * (this.aiming || ctx.cameraRig.firstPerson ? 20 : 16));

    if (input.consume('grapple') && !wet) {
      if (!this.hasRope) ctx.hud.toast('No grappling rope: buy one at the gun shop or call the courier (N)', 'warn');
      else if (this.tryGrapple()) return;
    }
    // jump + gravity (in the water: float at swimming depth, Space climbs out)
    this.climbOut = wet ? dryPoint(harbor, this.currPos.x, this.currPos.z, 1.9) : null;
    if (wet) {
      // a canopy doesn't survive a dunk; dive by holding Ctrl / X
      if (this.chute) this.packChute();
      const diving = input.isHeld('stunt');
      const targetY = diving ? WATER_Y - DIVE_DEPTH : SWIM_Y;
      this.velY += ((targetY - this.currPos.y) * (diving ? 1.5 : 4) - this.velY) * Math.min(1, dt * 5);
      this.grounded = false;
      if (!this.swimHinted) {
        this.swimHinted = true;
        ctx.hud.toast('Swimming: Shift swim fast · hold Ctrl / X to dive (watch your air) · Space climbs out by a pier', 'info');
      }
      if (input.consume('jump') && this.climbOut) {
        const c = this.climbOut;
        this.teleport(c.x, c.z, c.y);
        this.swimming = false;
        this.climbOut = null;
        ctx.audio.splash(this.currPos, 0.3);
        return;
      }
    } else if (this.grounded) {
      this.velY = -1;
      if (this.chute) this.packChute();
      this.lastGroundAt = ctx.time;
      const press = input.consume('jump') || bufferedJump(ctx.time, this.jumpBufAt);
      if (press) this.jumpBufAt = -99;
      if (press && this.stagger <= 0 && !this.tryClimb()) {
        this.velY = JUMP;
        this.grounded = false;
        this.jumpedAt = ctx.time;
      }
    } else if (this.chute) {
      // under the canopy: a slow sink and a forward glide you steer with A/D (W faster, S flare)
      this.velY = chuteVelY(this.velY, dt);
      this.yaw -= mx * 1.3 * dt;
      const glide = CHUTE_GLIDE * (1 + 0.35 * Math.max(0, my) - 0.5 * Math.max(0, -my));
      _move.set(Math.sin(this.yaw) * glide, 0, Math.cos(this.yaw) * glide);
      this.hv.x = _move.x;
      this.hv.z = _move.z;
      this.tumbleRate = 0;
      this.tumble = 0;
    } else if (!this.chute && this.stagger <= 0 && this.tumbleRate === 0 && coyoteJump(ctx.time, this.lastGroundAt, this.jumpedAt, this.velY) && input.consume('jump')) {
      // just ran off a kerb or ledge: the jump still counts
      this.velY = JUMP;
      this.jumpedAt = ctx.time;
    } else {
      this.velY -= GRAVITY * dt;
      // Space in the air next to a wall: grab the ledge and pull up (jump-climb)
      if (this.velY > -6 && input.isHeld('jump') && ctx.time - this.jumpedAt > 0.12 && this.tryClimb()) {
        input.consume('jump');
        return;
      }
      // falling from height: Space opens a parachute
      if (this.velY < -2 && !wet) {
        const hit = ctx.physics.castRay(this.currPos.x, this.currPos.y + 0.2, this.currPos.z, 0, -1, 0, 200, groups(G.ALL, G.STATIC | G.VEHICLE));
        const h = chuteClearance(hit < 0 ? 200 : hit, inSea(harbor, this.currPos.x, this.currPos.z), this.currPos.y, WATER_Y);
        if (input.isHeld('jump') && canOpenChute(h, this.velY)) {
          input.consume('jump');
          if (this.hasChute) this.openChute();
          else if (!this.chuteHinted) {
            this.chuteHinted = true;
            ctx.hud.toast('No parachute! Brace yourself', 'warn');
          }
        } else if (!this.chuteHinted && h > 15 && this.velY < -6) {
          this.chuteHinted = true;
          ctx.hud.toast(this.hasChute ? 'Falling! Press Space to open your parachute' : 'Falling with no parachute!', 'warn');
        }
      }
      // a press that did nothing up here is kept briefly for the landing
      if (input.consume('jump')) this.jumpBufAt = ctx.time;
    }

    // knockback: friction on the ground, but in the air you keep flying
    _move.add(this.push);
    this.push.multiplyScalar(Math.max(0, 1 - dt * (this.grounded ? 4 : 0.35)));
    // tumbling through the air after a crash; once down, lie there a moment
    if (this.tumbleRate !== 0) {
      if (!this.grounded || ctx.time - this.thrownAt < 0.15) this.tumble += this.tumbleRate * dt;
      else {
        this.tumbleRate = 0;
        this.downed = 1.3;
        this.stagger = Math.max(this.stagger, 1.6);
        ctx.audio.impact(this.currPos, 0.6);
        ctx.cameraRig.shake(0.4);
      }
    } else if (this.tumble !== 0) {
      // roll back upright as you get up
      const w = Math.atan2(Math.sin(this.tumble), Math.cos(this.tumble));
      this.tumble = Math.abs(w) < 0.02 ? 0 : w * Math.max(0, 1 - dt * 6);
    }
    this.downed = Math.max(0, this.downed - dt);

    // sunk into the ground (a centimetre is enough): Rapier's controller won't move a capsule
    // that starts out penetrating, which froze you mid-street. Lift it back onto the surface.
    if (this.grounded && !wet) this.deground();
    _v.set(_move.x * dt, this.velY * dt, _move.z * dt);
    this.controller.computeColliderMovement(this.collider, _v, undefined, groups(G.PLAYER, G.STATIC | G.VEHICLE));
    let mv: { x: number; y: number; z: number } = this.controller.computedMovement();
    // kerbs and steps: Rapier's autostep often snags a capsule on a box edge, leaving you
    // stuck against an 18 cm kerb. If the move was blocked and there's a low ledge just ahead
    // with room above it, step straight up onto it.
    if (this.grounded && !wet && this.intent > 0.5) {
      const hl = Math.hypot(_v.x, _v.z);
      const dx = _v.x / hl, dz = _v.z / hl;
      const ml = Math.hypot(mv.x, mv.z);
      // lost forward progress (head-on, or sliding along the kerb at an angle)
      if (hl > 1e-4 && (mv.x * dx + mv.z * dz) < hl * 0.85) {
        // a slide runs along the face, so the face normal is across it: how square-on are we?
        const cosA = ml < hl * 0.1 ? 1 : Math.abs(dx * mv.z - dz * mv.x) / ml;
        const up = this.stepUp(dx, dz, (RADIUS + 0.14) / Math.max(0.35, cosA));
        if (up > 0) {
          _mv.set(dx * Math.max(hl, 0.06), up + 0.03, dz * Math.max(hl, 0.06));
          mv = _mv;
        }
      }
    }
    const wasGrounded = this.grounded, vyBefore = this.velY;
    // moving up (a jump, a crash launch) never counts as standing on something: touching the
    // bike you were just thrown from would otherwise cancel the launch
    this.grounded = this.controller.computedGrounded() && vyBefore <= 0.5;
    // hard landing: damage by the height of the drop (see fallLogic). Landing after being
    // thrown off a bike is part of the crash (already paid for) unless it was a long way down.
    if (!wasGrounded && this.grounded && !wet && vyBefore < -8) {
      const h = dropHeight(-vyBefore, GRAVITY);
      if (ctx.time - this.thrownAt > 3 || h > 8) this.land(h);
    }
    const t = this.body.translation();
    this.body.setNextKinematicTranslation({ x: t.x + mv.x, y: t.y + mv.y, z: t.z + mv.z });
    this.currPos.set(t.x + mv.x, t.y + mv.y - FOOT_OFFSET, t.z + mv.z);
    // air: runs down with your head under, refills at the surface; none left = drowning
    this.underwater = wet && this.currPos.y < WATER_Y - 1.6;
    this.breath = breathStep(this.breath, this.underwater, dt);
    const drown = drownDamage(this.breath, this.underwater, dt);
    if (drown > 0) this.damage(drown, true);
    // running into something low (bench, bin, barrier, stall) vaults it instead of getting stuck
    // (measured against what the player is asking for, not the momentum, which a wall has
    // already eaten)
    const intentStep = this.intent * dt;
    const want = Math.max(intentStep, Math.hypot(_v.x, _v.z)), got = Math.hypot(mv.x, mv.z);
    this.blockedFor = this.grounded && !wet && want > 0.02 && got < want * 0.3 ? this.blockedFor + dt : 0;
    if (this.blockedFor > 0.25) {
      this.blockedFor = 0;
      this.tryClimb(1.3);
    }
    // slipped under the street (squeezed through a kerb or a prop): pop back up onto it
    if (!ctx.interiors.inside && !wet && this.currPos.y < -0.6 && !inSea(harbor, this.currPos.x, this.currPos.z)) {
      this.underFor += dt;
      if (this.underFor > 0.3) {
        this.underFor = 0;
        this.teleport(this.currPos.x, this.currPos.z, 0.4);
      }
    } else this.underFor = 0;
    // inside geometry (exits next to a wall, a car shoved into you): pop out to open ground
    this.jamCheck -= dt;
    if (this.jamCheck <= 0 && !wet) {
      this.jamCheck = 0.3;
      if (this.unjam()) this.stuckFor = 0;
    }
    // wedged: pushing but not moving for over a second → step back out the way you came
    const tryMove = Math.max(intentStep, Math.hypot(_v.x, _v.z)), didMove = Math.hypot(mv.x, mv.z);
    this.stuckFor = tryMove > 0.02 && didMove < 0.002 && !wet ? this.stuckFor + dt : 0;
    if (this.stuckFor > 0.6) {
      this.stuckFor = 0;
      if (!this.tryClimb() && !this.unjam() && this.lastFree.lengthSq() > 0 && this.lastFree.distanceToSquared(this.currPos) < 25) this.teleport(this.lastFree.x, this.lastFree.z, this.lastFree.y + 0.1);
    } else if (didMove > 0.03 && this.grounded) this.lastFree.copy(this.currPos);
    // fell out of the world (interiors live far below the city, so measure from the room's floor there)
    const floorY = ctx.interiors.inside ? ctx.interiors.inside.origin.y : 0;
    if (this.currPos.y < floorY - 30) {
      ctx.interiors.reset();
      this.teleport(ctx.layout.spawn.x, ctx.layout.spawn.z);
    }

    this.walkPhase += dt * (this.moveSpeed > 0.1 ? 2.2 + this.moveSpeed * 1.05 : 0);
    this.stepTimer -= dt * this.moveSpeed;
    if (this.stepTimer <= 0 && this.grounded && this.moveSpeed > 0.5) {
      this.stepTimer = 1.6;
      ctx.audio.footstep(this.currPos, sprint);
    }
    // swimming: ripples around you as you paddle
    if (wet && this.moveSpeed > 0.5 && Math.random() < dt * 8) {
      _v.set(this.currPos.x, WATER_Y + 0.03, this.currPos.z);
      ctx.effects.wake(_v, -_move.x * 0.3, -_move.z * 0.3, 0.2);
    }

    this.checkVehicleHits();

    // Interaction prompt + action
    this.interaction = this.findInteraction();
    if (this.interaction && input.consume('interact')) {
      const it = this.interaction;
      if (it.kind === 'vehicle') this.beginEnter(it.vehicle);
      else if (it.kind === 'door') ctx.interiors.enter(it.door);
      else if (it.kind === 'interior') ctx.interiors.act(it.action);
    }
  }

  private findInteraction(): Interaction {
    const ctx = this.ctx;
    if (ctx.interiors.inside) return ctx.interiors.interactionAt(this.currPos);
    const v = ctx.vehicles.findEnterable(this.currPos, ENTER_RADIUS);
    // police cars can be taken once they've stopped (parked, roadblock, or officers out)
    if (v && (v.driver !== 'police' || Math.abs(v.speed) < 3)) return { kind: 'vehicle', vehicle: v };
    for (const d of ctx.city.doors) {
      if (!d.enterable) continue;
      if (d.position.distanceToSquared(_v.set(this.currPos.x, d.position.y, this.currPos.z)) < DOOR_RADIUS * DOOR_RADIUS) return { kind: 'door', door: d };
    }
    return null;
  }

  private checkVehicleHits(): void {
    if (this.ctx.debug.godMode) return;
    // One hit per contact: before this, an overlapping car dealt damage every physics
    // step (60x a second), so a sideswipe was an instant kill.
    if (this.ctx.time - this.lastCarHit < CAR_HIT_COOLDOWN) return;
    for (const v of this.ctx.vehicles.list) {
      const sp = Math.abs(v.speed);
      if (sp < 4) continue;
      // the bike you were just thrown from slides along with you: that's not a second hit
      if (v === this.thrownFrom && this.ctx.time - this.thrownAt < 2) continue;
      // an empty helicopter settling next to you isn't "being run over", nor is the vehicle
      // you're just stepping out of
      if (v.cfg.heli && v.driver === 'none') continue;
      if (v === this.leftVehicle && this.ctx.time - this.leftAt < 1.5) continue;
      // distance from player to the vehicle's oriented box (in vehicle local space)
      _q.copy(v.currQuat).invert();
      _v.subVectors(this.currPos, v.currPos).applyQuaternion(_q);
      const [hx, , hz] = v.cfg.halfExtents;
      if (Math.abs(_v.x) < hx + RADIUS + 0.15 && Math.abs(_v.z) < hz + RADIUS + 0.15 && _v.y > -1.5 && _v.y < 1.5) {
        v.forward(_v2);
        this.push.copy(_v2).multiplyScalar(v.speed * 0.8);
        this.push.y = 0;
        _v.subVectors(this.currPos, v.currPos).setY(0).normalize();
        this.push.addScaledVector(_v, sp * 0.5);
        this.velY = Math.min(8, sp * 0.3);
        this.grounded = false;
        this.lastCarHit = this.ctx.time;
        this.damage(carHitDamage(sp));
        return;
      }
    }
  }

  // ------------------------------------------------------------------ vehicles
  private beginEnter(v: Vehicle): void {
    const ctx = this.ctx;
    // Carjack: pull the driver out (or a dead one's body)
    if (v.deadDriver) this.jackPending = v;
    if (v.driver === 'traffic') {
      // the owner is dragged out once you've got the door open (updateEntering)
      ctx.traffic.seize(v);
      this.jackPending = v;
      ctx.bus.emit('crime', { type: 'carjack', position: v.position });
    } else if (v.driver === 'racer') {
      // pulling a street racer out of their car (they drop out of the race)
      ctx.bus.emit('crime', { type: 'carjack', position: v.position });
    } else if (v.driver === 'service') {
      // ambulance / fire engine: the crew lets you have it (and reports it)
      ctx.emergency.release(v);
      ctx.bus.emit('crime', { type: 'carjack', position: v.position });
    } else if (v.driver === 'police') {
      ctx.police.stealCar(v);
      ctx.bus.emit('crime', { type: 'copAssault', position: v.position });
      ctx.bus.emit('stat', { id: 'copCarStolen' });
    }
    this.vehicle = v;
    v.lastPlayerUse = ctx.time;
    this.enterFrom.copy(this.currPos);
    this.state = transition(this.state, { type: 'enterVehicle' });
    v.doorTarget = 1;
    ctx.audio.door(v.position);
    this.aiming = false;
    this.interaction = null;
  }

  /** Driver-door world position for the vehicle (boats: a dry spot nearby, or the water). */
  private doorPoint(v: Vehicle, out: THREE.Vector3, side = 1): THREE.Vector3 {
    const [hx] = v.cfg.halfExtents;
    out.set(side * (hx + 0.55), 0, v.cfg.body.cabinOffsetZ + 0.2).applyQuaternion(v.currQuat).add(v.currPos);
    if (v.cfg.boat) {
      const h = this.ctx.city.harbor;
      const dry = v.afloat ? dryPoint(h, out.x, out.z, 3.2) : null;
      if (dry) out.set(dry.x, dry.y, dry.z);
      else out.y = v.afloat ? SWIM_Y : Math.max(0, v.currPos.y - 0.6);
      return out;
    }
    out.y = Math.max(0, v.currPos.y - (v.cfg.suspensionRest + v.cfg.wheelRadius - v.cfg.wheelY));
    return out;
  }

  /** Is there room for the player standing with feet at (x, y, z)? */
  private roomAt(x: number, y: number, z: number, margin = 0.03): boolean {
    return !this.ctx.physics.overlapsCapsule(x, y + FOOT_OFFSET + 0.06, z, HALF_H, RADIUS + margin, groups(G.ALL, G.STATIC | G.VEHICLE), this.body);
  }

  /**
   * A spot to stand clear of the vehicle: the preferred door, then the other door, behind,
   * in front, then further out. Writes it to `out` (feet). Falls back to the plain door point.
   */
  private clearSpot(v: Vehicle, out: THREE.Vector3, side: number): THREE.Vector3 {
    if (v.cfg.boat) return this.doorPoint(v, out, side);
    const [hx, , hz] = v.cfg.halfExtents;
    const y0 = Math.max(0, v.currPos.y - (v.cfg.suspensionRest + v.cfg.wheelRadius - v.cfg.wheelY));
    const cands: [number, number][] = [
      [side * (hx + 0.55), v.cfg.body.cabinOffsetZ + 0.2], [-side * (hx + 0.55), v.cfg.body.cabinOffsetZ + 0.2],
      [side * (hx + 1.1), 0], [-side * (hx + 1.1), 0], [0, -(hz + 0.8)], [0, hz + 0.8],
      [side * (hx + 1.8), -hz], [-side * (hx + 1.8), -hz], [side * (hx + 1.8), hz], [-side * (hx + 1.8), hz],
    ];
    for (const [lx, lz] of cands) {
      out.set(lx, 0, lz).applyQuaternion(v.currQuat).add(v.currPos);
      // stand on whatever is under that spot (kerb, pavement), never inside it
      const top = this.ctx.physics.castRay(out.x, y0 + 1.6, out.z, 0, -1, 0, 3, groups(G.ALL, G.STATIC), undefined);
      out.y = top >= 0 ? y0 + 1.6 - top : y0;
      if (this.roomAt(out.x, out.y, out.z)) return out;
    }
    return this.doorPoint(v, out, side);
  }

  /** Inside something (a kerb, a car, a wall corner)? Hop to the nearest open spot around. */
  private unjam(): boolean {
    const p = this.currPos;
    // only real penetration counts (leaning on a car or a wall is fine)
    if (this.roomAt(p.x, p.y + 0.12, p.z, -0.1)) return false;
    for (const r of [0.6, 1.1, 1.7, 2.5]) {
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        const x = p.x + Math.sin(a) * r, z = p.z + Math.cos(a) * r;
        const top = this.ctx.physics.castRay(x, p.y + 1.6, z, 0, -1, 0, 3.5, groups(G.ALL, G.STATIC));
        const y = top >= 0 ? p.y + 1.6 - top : p.y;
        if (this.roomAt(x, y, z)) {
          this.teleport(x, z, y);
          return true;
        }
      }
    }
    return false;
  }

  private updateEntering(): void {
    const v = this.vehicle;
    if (!v || !v.drivable) {
      if (this.jackPending) {
        this.ctx.peds.spawnJacked(this.jackPending, 'flee');
        this.jackPending = null;
      }
      this.state = transition(this.state, { type: 'vehicleDestroyed' });
      return;
    }
    // Walk to the door during the first half, then slide in
    const p = this.state.progress;
    if (this.jackPending === v && p >= JACK_YANK_AT && v.deadDriver) {
      // a driver shot dead in the seat: drag the body out
      this.jackPending = null;
      v.deadDriver = false;
      this.ctx.peds.spawnJacked(v, 'flee', _v2.set(1, 0, 0).applyQuaternion(v.currQuat));
    } else if (this.jackPending === v && p >= JACK_YANK_AT) {
      // yank the owner out of the seat: they hit the road, then run or fight
      this.jackPending = null;
      const gunOut = !this.ctx.combat.melee;
      const r = jackReaction(Math.random(), Math.random(), Math.random() < 0.3, gunOut, this.ctx.theme.people === 'us');
      this.ctx.peds.spawnJacked(v, r);
      this.ctx.bus.emit('stat', { id: 'carsJacked' });
      this.ctx.audio.grunt(v.currPos, false);
      this.ctx.cameraRig.shake(0.12);
    }
    this.doorPoint(v, _v);
    const k = Math.min(1, p * 2);
    this.currPos.lerpVectors(this.enterFrom, _v, k);
    if (p > 0.5) this.currPos.lerp(v.currPos, (p - 0.5) * 2 * 0.6);
    this.yaw = v.yaw + Math.PI / 2 * (1 - p);
    this.walkPhase += 0.25;
    this.moveSpeed = p < 0.5 ? 3 : 0;
    this.collider.setEnabled(false);
    this.body.setNextKinematicTranslation({ x: this.currPos.x, y: this.currPos.y + FOOT_OFFSET, z: this.currPos.z });
  }

  private updateDriving(_dt: number): void {
    const ctx = this.ctx;
    const v = this.vehicle;
    if (!v) {
      this.state = createPlayerState();
      return;
    }
    if (v.exploded) {
      this.health = 0;
      this.state = transition(this.state, { type: 'vehicleDestroyed' });
      this.exitImmediately(v);
      return;
    }
    if (v.flooded) {
      // the car is going under: bail out and swim
      this.state = transition(this.state, { type: 'thrown' });
      v.driver = 'none';
      this.vehicle = null;
      this.teleport(v.currPos.x, v.currPos.z, SWIM_Y);
      ctx.cameraRig.setMode('foot');
      ctx.hud.toast('Your ride is sinking! Swim for it (Space climbs out by a pier or the seawall)', 'warn');
      ctx.bus.emit('stat', { id: 'carsSunk' });
      return;
    }
    if (v.driver !== 'player') {
      v.driver = 'player';
    }
    v.lastPlayerUse = ctx.time;
    const input = ctx.input;
    v.controls.throttle = input.throttle;
    v.controls.brake = input.brake;
    v.controls.steer = input.steer;
    // a few drinks in: the wheel drifts on its own (drunk driving is a bad idea)
    if (this.tipsy > 0.3 && !v.cfg.heli && !v.cfg.plane) v.controls.steer = Math.max(-1, Math.min(1, v.controls.steer + Math.sin(ctx.time * 1.3) * Math.sin(ctx.time * 0.47 + 1) * (this.tipsy - 0.3) * 1.3));
    v.controls.handbrake = input.isHeld('handbrake');
    v.controls.stunt = input.isHeld('stunt');
    // helicopters: Space climbs, Shift descends; mouse flight (nose follows the camera), A/D strafe
    v.controls.lift = v.cfg.heli || v.cfg.plane ? (input.isHeld('handbrake') ? 1 : 0) - (input.isHeld('sprint') ? 1 : 0) : 0;
    if (v.cfg.plane) v.controls.handbrake = false;
    // tank: the turret follows the camera; fire = main gun (a shell every 2.2 s)
    if (v.cfg.tank) {
      const look = ctx.cameraRig.forwardYaw;
      v.turretYaw = Math.atan2(Math.sin(look - v.yaw), Math.cos(look - v.yaw));
      if (input.isHeld('fire') && ctx.time - this.shellAt > 2.2 && !ctx.paused) {
        this.shellAt = ctx.time;
        const dx = Math.sin(look), dz = Math.cos(look);
        const oy = v.currPos.y + 1.3;
        const ox = v.currPos.x + dx * 5.2, oz = v.currPos.z + dz * 5.2;
        const hit = ctx.physics.castRay(ox, oy, oz, dx, -0.02, dz, 260, groups(G.ALL, G.STATIC | G.VEHICLE), undefined, v.body);
        const d = hit < 0 ? 260 : hit;
        _shell.set(ox + dx * d, Math.max(0.3, oy - 0.02 * d), oz + dz * d);
        ctx.bus.emit('explosion', { position: _shell.clone(), radius: 8, damage: 160, byPlayer: true });
        ctx.bus.emit('crime', { type: 'shotsFired', position: _shell });
        ctx.audio.explosion(v.currPos);
        ctx.cameraRig.shake(0.45);
        v.body.applyImpulse({ x: -dx * v.cfg.mass * 0.9, y: 0, z: -dz * v.cfg.mass * 0.9 }, true);
      }
    }
    if (v.cfg.heli) {
      v.controls.strafe = input.steer;
      v.controls.steer = 0;
      v.controls.yawTarget = ctx.cameraRig.heliYaw;
      // L: auto-land straight down (climbing cancels it)
      if (input.consume('autoLand')) {
        v.autoLand = !v.autoLand && v.agl > 0.5;
        ctx.hud.toast(v.autoLand ? 'Auto-land: bringing you down gently' : 'Auto-land off', 'info');
      }
      if (v.autoLand && v.controls.lift > 0) v.autoLand = false;
    } else {
      v.controls.strafe = 0;
      v.controls.yawTarget = undefined;
    }
    this.aiming = input.isHeld('aim') && !ctx.paused; // drive-by aim
    this.interaction = null;
    this.currPos.copy(v.currPos);
    this.body.setNextKinematicTranslation({ x: v.currPos.x, y: v.currPos.y + 1, z: v.currPos.z });
    if (input.consume('horn')) {
      ctx.audio.horn(v.position);
      // people and animals in the road ahead get out of the way (a cow takes its time)
      const fw = v.forward(_v2);
      ctx.peds.honk(v.position.x, v.position.z, fw.x, fw.z);
      ctx.animals.honk(v.position.x, v.position.z, fw.x, fw.z);
    }
    if (input.consume('reload')) ctx.hud.toast(ctx.audio.radioNext(), 'info');
    let wantOut = input.consume('interact');
    // high up in a helicopter: the first F only warns (second F within 3 s jumps)
    if (wantOut && v.cfg.plane && v.planeState.airborne && v.agl > 6 && ctx.time - this.jumpWarnAt > 3) {
      this.jumpWarnAt = ctx.time;
      ctx.hud.toast(`You're ${Math.round(v.agl)} m up! F again to bail out (Space opens your parachute)`, 'warn');
      wantOut = false;
    }
    if (wantOut && v.cfg.heli && v.agl > 6 && ctx.time - this.jumpWarnAt > 3) {
      this.jumpWarnAt = ctx.time;
      ctx.hud.toast(`You're ${Math.round(v.agl)} m up! F again to jump (Space opens your parachute), or L to auto-land`, 'warn');
      wantOut = false;
    }
    if (wantOut && !v.cfg.heli && !v.cfg.plane && !(v.cfg.boat && v.afloat) && Math.abs(v.speed) > BAIL_MIN_SPEED) {
      this.bailOut(v);
      return;
    }
    if (wantOut) {
      v.controls.throttle = 0;
      v.controls.brake = 0;
      v.controls.steer = 0;
      v.controls.handbrake = true;
      v.doorTarget = 1;
      ctx.audio.door(v.position);
      this.exitSideVal = this.exitSide(v);
      this.state = transition(this.state, { type: 'exitVehicle' });
    }
  }

  private updateExiting(): void {
    const v = this.vehicle;
    if (!v) return;
    v.controls.throttle = 0;
    // (a helicopter's "brake" flies it backwards: over the person climbing out. Hover instead.)
    v.controls.brake = v.cfg.heli ? 0 : 1;
    v.controls.handbrake = !v.cfg.heli;
    if (v.cfg.heli) {
      v.controls.lift = 0;
      v.controls.strafe = 0;
      v.controls.yawTarget = v.heliState.yaw;
    }
    this.leftVehicle = v;
    this.leftAt = this.ctx.time;
    const side = this.exitSideVal;
    this.doorPoint(v, _v, side);
    this.currPos.lerpVectors(v.currPos, _v, Math.min(1, this.state.progress * 1.6));
    this.currPos.y = _v.y;
    this.yaw = v.yaw + (side * Math.PI) / 2 * this.state.progress;
    this.collider.setEnabled(false);
  }

  private exitSide(v: Vehicle): number {
    // boats: step off on whichever side has dry land within reach
    if (v.cfg.boat && v.afloat) {
      const h = this.ctx.city.harbor;
      for (const side of [1, -1]) {
        _v2.set(side * (v.cfg.halfExtents[0] + 0.55), 0, v.cfg.body.cabinOffsetZ + 0.2).applyQuaternion(v.currQuat).add(v.currPos);
        if (dryPoint(h, _v2.x, _v2.z, 3.2)) return side;
      }
      return 1;
    }
    // Prefer the driver side; use the passenger side if a wall/car is in the way.
    v.forward(_v2);
    const lx = _v2.z, lz = -_v2.x; // +X local (left)
    const p = v.currPos;
    const hit = this.ctx.physics.castRay(p.x, p.y, p.z, lx, 0, lz, v.cfg.halfExtents[0] + 1.3, groups(G.ALL, G.STATIC | G.VEHICLE), undefined, v.body);
    return hit >= 0 ? -1 : 1;
  }

  private finishExit(v: Vehicle, side: number): void {
    this.clearSpot(v, _v, side);
    v.driver = 'none';
    v.controls.throttle = v.controls.brake = v.controls.steer = 0;
    v.controls.handbrake = false;
    v.controls.yawTarget = undefined;
    v.controls.strafe = 0;
    // stepping out of a helicopter in the air: it lands itself instead of dropping like a stone
    if (v.cfg.heli && v.agl > 1.5 && !v.exploded) v.autoLand = true;
    this.teleport(_v.x, _v.z, _v.y);
    this.ctx.cameraRig.setMode('foot');
  }

  private openChute(): void {
    this.chute = true;
    this.hasChute = false;
    this.chuteMesh.visible = true;
    this.chuteOpenAt = this.ctx.time;
    this.push.set(0, 0, 0);
    this.tumble = this.tumbleRate = 0;
    this.ctx.audio.splash(this.currPos, 0.35); // the canopy snapping open
    this.ctx.cameraRig.shake(0.2);
  }

  private packChute(): void {
    this.chute = false;
    this.chuteMesh.visible = false;
    this.chuteHinted = false;
  }

  /** Landing after a fall of `height` m: damage, a knock-down for big drops, a thud. */
  private land(height: number): void {
    const ctx = this.ctx;
    const dmg = fallDamage(height, this.maxHealth);
    if (dmg <= 0) return;
    ctx.audio.impact(this.currPos, Math.min(1, height / 12));
    ctx.audio.grunt(this.currPos, false);
    ctx.cameraRig.shake(Math.min(0.8, height * 0.05));
    if (height >= FALL_STAGGER_HEIGHT) this.stagger = Math.min(1.6, 0.5 + height * 0.06);
    this.damage(dmg, true); // falls ignore armour
  }

  /** Bike crash: the rider is thrown clear, tumbling forward with the bike's momentum. */
  throwFromBike(v: Vehicle, impact: number): void {
    if (this.vehicle !== v || this.state.mode !== 'driving') return;
    const ctx = this.ctx;
    // the speed going INTO the crash (after a wall hit the bike is already stopped)
    const pv = v.prevVel;
    _v2.set(pv.x, 0, pv.z);
    const sp = _v2.length();
    if (sp > 0.1) _v2.divideScalar(sp);
    else v.forward(_v2).setY(0).normalize();
    this.state = transition(this.state, { type: 'thrown' });
    this.thrownFrom = v;
    this.thrownAt = ctx.time;
    v.driver = 'none';
    this.vehicle = null;
    // leave from the seat, not from beside the bike
    this.teleport(v.currPos.x, v.currPos.z, v.currPos.y + 0.6);
    // a wall straight ahead? bounce up and back off it; otherwise fly up and over the bars
    const blocked = ctx.physics.castRay(v.currPos.x, v.currPos.y + 0.9, v.currPos.z, _v2.x, 0, _v2.z, 3, groups(G.ALL, G.STATIC)) >= 0;
    const horiz = blocked ? -Math.min(6, 1 + sp * 0.12) : Math.min(24, sp * 0.6);
    this.push.copy(_v2).multiplyScalar(horiz);
    this.velY = Math.min(11, 4 + sp * 0.17);
    this.grounded = false;
    this.tumble = 0;
    this.tumbleRate = (blocked ? -1 : 1) * Math.min(10, 3 + sp * 0.14);
    ctx.cameraRig.setMode('foot');
    ctx.audio.grunt(this.currPos, false);
    ctx.cameraRig.shake(0.5);
    this.damage(Math.min(45, 5 + impact * 2.2));
  }

  /** Dragged out of the driver's seat (a cop, or the driver you robbed): thrown onto the road. */
  dragOut(fromX: number, fromZ: number): void {
    const v = this.vehicle;
    if (!v || this.state.mode !== 'driving') return;
    const ctx = this.ctx;
    this.clearSpot(v, _v, 1);
    this.state = transition(this.state, { type: 'thrown' });
    this.thrownFrom = v;
    this.thrownAt = ctx.time;
    v.driver = 'none';
    v.controls.throttle = 0;
    v.controls.steer = 0;
    this.vehicle = null;
    this.teleport(_v.x, _v.z, _v.y + 0.3);
    // flung away from the car, past whoever grabbed you
    _v2.set(_v.x - v.currPos.x, 0, _v.z - v.currPos.z).normalize();
    void fromX; void fromZ;
    this.push.copy(_v2).multiplyScalar(3.5);
    this.velY = 3;
    this.grounded = false;
    this.tumble = 0;
    this.tumbleRate = 4;
    ctx.cameraRig.setMode('foot');
    ctx.audio.grunt(this.currPos, false);
    ctx.cameraRig.shake(0.35);
    this.damage(6);
  }

  /** F at speed: dive out of the door. Momentum carries you down the road, tumbling. */
  private bailOut(v: Vehicle): void {
    const ctx = this.ctx;
    const side = this.exitSide(v);
    this.clearSpot(v, _v, side);
    const vel = v.body.linvel();
    const sp = Math.hypot(vel.x, vel.z);
    this.state = transition(this.state, { type: 'thrown' });
    this.thrownFrom = v;
    this.thrownAt = ctx.time;
    v.driver = 'none';
    v.controls.throttle = v.controls.brake = v.controls.steer = 0;
    v.controls.handbrake = false;
    v.doorTarget = 1;
    this.vehicle = null;
    this.teleport(_v.x, _v.z, _v.y + 0.25);
    // keep most of the car's velocity, plus a shove away from the door
    _v2.set(_v.x - v.currPos.x, 0, _v.z - v.currPos.z).normalize();
    this.push.set(vel.x * BAIL_CARRY + _v2.x * 2.5, 0, vel.z * BAIL_CARRY + _v2.z * 2.5);
    this.velY = 2.5;
    this.grounded = false;
    this.tumble = 0;
    this.tumbleRate = Math.min(11, 4 + sp * 0.2);
    ctx.cameraRig.setMode('foot');
    ctx.audio.door(v.position);
    ctx.audio.grunt(this.currPos, false);
    ctx.cameraRig.shake(Math.min(0.7, 0.2 + sp * 0.015));
    this.damage(bailDamage(sp), true);
    if (this.state.mode !== 'dead') ctx.hud.toast(sp > 22 ? 'Ouch. That was a fast road.' : 'You dove out of a moving car', 'warn');
  }

  /** Z with a rope: hook the edge of the wall / roof you're looking at and get hauled up. */
  private tryGrapple(): boolean {
    const ctx = this.ctx;
    const mask = groups(G.ALL, G.STATIC);
    ctx.cameraRig.aimRay(_v, _v2);
    // from the camera, but only count hits beyond the player
    const d = ctx.physics.castRay(_v.x, _v.y, _v.z, _v2.x, _v2.y, _v2.z, ROPE_RANGE + 8, mask);
    if (d < 0) {
      ctx.hud.toast('Nothing to hook: aim at the top edge of a wall or roof', 'info');
      return false;
    }
    const hx = _v.x + _v2.x * d, hy = _v.y + _v2.y * d, hz = _v.z + _v2.z * d;
    const p = this.currPos;
    const dist = Math.hypot(hx - p.x, hy - p.y, hz - p.z);
    if (dist > ROPE_RANGE) {
      ctx.hud.toast('Too far for the rope', 'info');
      return false;
    }
    // look for the lip just above the hook, a little past the wall face
    const hl = Math.hypot(_v2.x, _v2.z) || 1;
    const fx = _v2.x / hl, fz = _v2.z / hl;
    const tx = hx + fx * 0.7, tz = hz + fz * 0.7;
    const top0 = hy + ROPE_LIP_SEARCH;
    const down = ctx.physics.castRay(tx, top0, tz, 0, -1, 0, ROPE_LIP_SEARCH + 1.2, mask);
    if (down <= 0) {
      ctx.hud.toast('The hook found no ledge: aim at the top edge', 'info');
      return false;
    }
    const topY = top0 - down;
    if (topY < p.y + 1) {
      ctx.hud.toast('Aim higher: at a roof edge or wall top', 'info');
      return false;
    }
    if (ctx.physics.castRay(tx, topY + 0.1, tz, 0, 1, 0, 1.7, mask) >= 0) {
      ctx.hud.toast('No room to stand up there', 'info');
      return false;
    }
    this.yaw = Math.atan2(fx, fz);
    this.climb.active = true;
    this.climb.t = 0;
    this.climb.dur = ropeDuration(dist);
    this.climb.from.copy(p);
    this.climb.to.set(tx, topY + 0.02, tz);
    this.velY = 0;
    this.push.set(0, 0, 0);
    if (this.chute) this.packChute();
    this.ropeAnchor.set(hx, topY, hz);
    this.ropeUntil = ctx.time + this.climb.dur;
    ctx.audio.footstep(p, true);
    ctx.audio.reload();
    return true;
  }

  private exitImmediately(v: Vehicle): void {
    this.clearSpot(v, _v, 1);
    v.driver = 'none';
    this.vehicle = null;
    this.teleport(_v.x, _v.z, _v.y);
  }

  /**
   * Space facing a ledge (car roof, wall, counter) up to CLIMB_MAX high: pull yourself up.
   * Two rays: forward at chest height finds the wall, then down from above it finds the top.
   */
  private tryClimb(maxHeight = CLIMB_MAX): boolean {
    const p = this.currPos;
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    const mask = groups(G.ALL, G.STATIC | G.VEHICLE);
    const wall = this.ctx.physics.castRay(p.x, p.y + 0.75, p.z, fx, 0, fz, CLIMB_REACH + RADIUS, mask);
    if (wall < 0) return false;
    const ahead = wall + RADIUS + 0.15;
    const tx = p.x + fx * ahead, tz = p.z + fz * ahead;
    const top0 = p.y + CLIMB_MAX + 0.4;
    const down = this.ctx.physics.castRay(tx, top0, tz, 0, -1, 0, CLIMB_MAX + 0.4, mask);
    if (down <= 0) return false; // no top (or starts inside something taller)
    const topY = top0 - down;
    const h = topY - p.y;
    if (!canClimb(h) || h > maxHeight) return false;
    // room to stand up there (nothing at head height above the ledge)
    if (this.ctx.physics.castRay(tx, topY + 0.1, tz, 0, 1, 0, 1.7, mask) >= 0) return false;
    // ...and elbow room: never climb into a gap you'd be wedged in
    const ph = this.ctx.physics, wy = topY + 0.9, reach = RADIUS + 0.12;
    if (ph.castRay(tx, wy, tz, 1, 0, 0, reach, mask) >= 0 || ph.castRay(tx, wy, tz, -1, 0, 0, reach, mask) >= 0
      || ph.castRay(tx, wy, tz, 0, 0, 1, reach, mask) >= 0 || ph.castRay(tx, wy, tz, 0, 0, -1, reach, mask) >= 0) return false;
    this.climb.active = true;
    this.climb.t = 0;
    this.climb.dur = climbDuration(h);
    this.climb.from.copy(p);
    this.climb.to.set(tx, topY + 0.02, tz);
    this.velY = 0;
    this.ctx.audio.footstep(p, true);
    return true;
  }

  private updateClimb(dt: number): void {
    const c = this.climb;
    c.t += dt / c.dur;
    const k = climbPath(c.t);
    this.currPos.set(
      c.from.x + (c.to.x - c.from.x) * k.fwd,
      c.from.y + (c.to.y - c.from.y) * k.up,
      c.from.z + (c.to.z - c.from.z) * k.fwd,
    );
    this.body.setNextKinematicTranslation({ x: this.currPos.x, y: this.currPos.y + FOOT_OFFSET, z: this.currPos.z });
    this.moveSpeed = 0;
    if (c.t >= 1) {
      c.active = false;
      this.grounded = true;
      this.velY = 0;
    }
  }

  /**
   * Is there a step (kerb, stair, low plinth) right ahead in direction (dx, dz)? Returns the
   * lift in metres, or 0. Static world only; needs a face at foot level and headroom on top.
   */
  private stepUp(dx: number, dz: number, maxFace: number): number {
    const ph = this.ctx.physics;
    const p = this.currPos;
    const F = groups(G.ALL, G.STATIC);
    // something at ankle height in front (the step's face), close enough to be touching?
    const face = ph.castRay(p.x, p.y + 0.06, p.z, dx, 0, dz, maxFace, F);
    if (face < 0) return 0;
    // the top of it, just past the face
    const reach = face + 0.12;
    const ax = p.x + dx * reach, az = p.z + dz * reach;
    const top = 0.6;
    const h = stepUpHeight(ph.castRay(ax, p.y + top, az, 0, -1, 0, top + 0.05, F), top);
    if (h <= 0) return 0;
    // headroom: nothing at chest / head height over the step
    if (ph.castRay(p.x, p.y + h + 0.9, p.z, dx, 0, dz, RADIUS + 0.35, F) >= 0) return 0;
    return h;
  }

  /** If the feet are below the surface under them (by 3 mm .. 30 cm), lift the body onto it. */
  private deground(): void {
    const ph = this.ctx.physics;
    const p = this.currPos;
    const hit = ph.castRay(p.x, p.y + 0.3, p.z, 0, -1, 0, 0.45, groups(G.ALL, G.STATIC));
    if (hit < 0) return;
    const sink = 0.3 - hit; // surface height above the feet
    if (sink <= 0.003 || sink >= 0.3) return;
    const t = this.body.translation();
    this.body.setTranslation({ x: t.x, y: t.y + sink + 0.01, z: t.z }, true);
    p.y += sink + 0.01;
    ph.world.propagateModifiedBodyPositionsToColliders();
  }

  /** Teleport feet to (x, y, z). Fixed-step only. */
  teleport(x: number, z: number, y = 0): void {
    this.collider.setEnabled(true);
    this.body.setTranslation({ x, y: y + FOOT_OFFSET + 0.05, z }, true);
    this.currPos.set(x, y, z);
    this.prevPos.copy(this.currPos);
    this.velY = 0;
    this.push.set(0, 0, 0);
    this.hv.x = this.hv.z = 0;
  }

  // ------------------------------------------------------------------ health
  damage(amount: number, bypassArmor = false, from?: { x: number; z: number }): void {
    if (this.state.mode === 'dead' || this.ctx.debug.godMode || amount <= 0) return;
    const split = absorbDamage(this.armor, amount, bypassArmor);
    this.armor = split.armor;
    this.health -= split.health;
    this.lastDamageTime = this.ctx.time;
    this.ctx.bus.emit('playerDamaged', { amount, fromX: from?.x, fromZ: from?.z });
    if (this.health <= 0) {
      this.health = 0;
      if (this.vehicle && this.inVehicle) {
        this.vehicle.driver = 'none';
        this.exitImmediately(this.vehicle);
      }
      this.state = transition(this.state, { type: 'died' });
      this.onModeChanged('alive');
    }
  }

  knockback(dir: THREE.Vector3, strength: number): void {
    this.push.addScaledVector(dir, strength);
    this.velY = Math.max(this.velY, strength * 0.4);
    this.grounded = false;
  }

  /** Teleports, deaths and getting into a vehicle put the parachute away. */
  respawn(x: number, z: number): void {
    this.packChute();
    this.health = this.maxHealth;
    this.hunger = Math.max(this.hunger, 60);
    this.tipsy = 0;
    this.vehicle = null;
    this.state = transition(this.state, { type: 'respawn' });
    this.teleport(x, z);
    this.ctx.cameraRig.setMode('foot');
  }

  // ------------------------------------------------------------------ render
  render(dt = 1 / 60): void {
    const m = this.state.mode;
    const hidden = m === 'driving' || (m === 'entering' && this.state.progress > 0.85) || (m === 'exiting' && this.state.progress < 0.15);
    // first person: the body still animates (the muzzle comes from the gun), it just isn't drawn
    this.model.root.visible = !hidden && !this.riding && !(this.ctx.cameraRig.firstPerson && m === 'onFoot');
    this.chuteMesh.visible = this.chute && !hidden;
    this.ropeLine.visible = this.ctx.time < this.ropeUntil && !hidden;
    if (this.ropeLine.visible) {
      const pos = this.ropeLine.geometry.getAttribute('position') as THREE.BufferAttribute;
      pos.setXYZ(0, this.ropeAnchor.x, this.ropeAnchor.y, this.ropeAnchor.z);
      pos.setXYZ(1, this.currPos.x, this.currPos.y + 1.5, this.currPos.z);
      pos.needsUpdate = true;
    }
    if (hidden) return;
    this.renderPosition(_v);
    if (this.chute) {
      // the canopy blooms open over half a second and banks into turns
      const k = Math.min(1, (this.ctx.time - this.chuteOpenAt) / 0.5);
      const bloom = 1 - (1 - k) * (1 - k);
      this.chuteMesh.scale.set(0.25 + 0.75 * bloom, 0.4 + 0.6 * bloom, 0.25 + 0.75 * bloom);
      this.chuteMesh.position.set(_v.x, _v.y + 0.6 + 1.1 * bloom, _v.z);
      this.chuteMesh.rotation.set(0, this.yaw, -this.ctx.input.moveX * 0.3);
    }
    // dead, or flat on the ground for a moment after being thrown
    const lying = m === 'dead' ? Math.min(1, this.deadTime * 3) : Math.min(1, this.downed * 2);
    const aimPitch = this.ctx.cameraRig.pitch;
    this.model.gunVisible = (m === 'onFoot' || m === 'dead') && this.tumbleRate === 0 && this.downed <= 0 && !this.ctx.worship?.inHall;
    // tumble about the hips (not the feet): shift the base so the hip stays put
    const t = this.tumble;
    if (t !== 0) {
      const fwd = 0.9 * Math.sin(t);
      _v.x += Math.sin(this.yaw) * fwd;
      _v.z += Math.cos(this.yaw) * fwd;
      _v.y += 0.9 * (1 - Math.cos(t));
    }
    // whole-body lean: bank into turns, lean into the push-off (on foot, upright, not aiming)
    const leanOk = m === 'onFoot' && this.grounded && !this.swimming && !this.climb.active && lying === 0 && t === 0 && !this.aiming && !this.firing;
    gaitStep(this.gait, this.yaw, leanOk ? this.moveSpeed : 0, dt);
    this.model.leanX = leanOk ? this.gait.lean : 0;
    this.model.bankZ = leanOk ? -this.gait.bank : 0;
    if (Math.hypot(this.hv.x, this.hv.z) > 0.3) this.model.moveRel = Math.atan2(this.hv.x, this.hv.z) - this.yaw;
    this.model.setPose?.(this.swimming ? 'swim' : this.ctx.nightlife?.dancing || this.emoteT > 0 ? 'dance' : this.ctx.chat.open ? 'talk' : 'none');
    this.model.update(_v.x, _v.y, _v.z, this.yaw, this.walkPhase, this.downed > 0 ? 0 : this.moveSpeed, this.aiming || this.firing, aimPitch, lying, dt, t);
  }

  /** B: street dance. Moving, aiming, firing or getting in the water stops it. */
  private updateEmote(dt: number, wet: boolean): void {
    const ctx = this.ctx;
    if (ctx.input.consume('emote') && this.emoteT <= 0 && !wet && this.grounded && !ctx.interiors.inside && !ctx.paused) {
      this.emoteT = EMOTE_TIME;
      this.baraatDance = !!ctx.roadEvents?.baraatNear(this.currPos.x, this.currPos.z, 14);
      ctx.hud.toast(this.baraatDance ? 'You join the baraat, dancing with the band!' : 'Busting a move… (people may tip)', 'info');
    }
    if (this.emoteT <= 0) return;
    const stop = this.moveSpeed > 0.5 || this.aiming || this.firing || wet || this.mode !== 'onFoot';
    this.emoteT = stop ? 0 : this.emoteT - dt;
    if (this.emoteT > 0) ctx.peds.perform(this.currPos.x, this.currPos.z);
    else {
      const peak = ctx.peds.endPerformance();
      if (peak > 0) ctx.bus.emit('xp', { amount: danceXp(peak), label: `Street dance (${peak} watching)` });
      if (peak >= 4) ctx.news?.report('dance', peak);
      // danced with a passing wedding procession: they pull you in, someone hands you a sweet
      if (this.baraatDance) {
        ctx.bus.emit('xp', { amount: 60, label: 'Danced in a baraat' });
        this.health = Math.min(this.maxHealth, this.health + 15);
        ctx.hud.toast('The baraat cheers you on! Someone pushes a laddoo into your hand (+health).', 'info');
      }
      this.baraatDance = false;
    }
  }

  dispose(): void {
    this.ctx.scene.remove(this.chuteMesh);
    this.ctx.scene.remove(this.ropeLine);
    this.ropeLine.geometry.dispose();
    (this.ropeLine.material as THREE.Material).dispose();
    this.chuteMesh.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        (o as THREE.Mesh).geometry.dispose();
        ((o as THREE.Mesh).material as THREE.Material).dispose();
      }
    });
    const w = this.ctx.physics.world;
    w.removeCharacterController(this.controller);
    w.removeRigidBody(this.body);
    this.ctx.scene.remove(this.model.root);
    this.model.dispose();
  }
}
