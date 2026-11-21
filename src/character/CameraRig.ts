import * as THREE from 'three';
import type { GameContext } from '../core/GameContext';
import { G, groups } from '../core/Physics';
import { makeGun, makeKnife } from './CharacterRig';
import { WEAPON_ORDER, type WeaponId } from '../combat/weapons/configs';
import { cornerRoll, createHitStop, driftCamOffset, stepHitStop, triggerHitStop } from '../core/feelLogic';

export type CamMode = 'foot' | 'vehicle' | 'dead';

const _target = new THREE.Vector3();
const _desired = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _look = new THREE.Vector3();
const _cdir = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0);

/**
 * Third-person camera: over-the-shoulder on foot (with ADS), chase cam in vehicles,
 * smooth blended transitions between modes, collision, recoil and shake.
 * Pure render-side: reads physics, never writes it.
 */
export class CameraRig {
  yaw = Math.PI; // camera yaw; forward = (sin yaw, 0, cos yaw)
  /** helicopter mouse flight: absolute camera heading the helicopter turns toward */
  private heliYawV = 0;
  private heliMode = false;
  get heliYaw(): number {
    return this.heliYawV;
  }
  pitch = -0.12;
  mode: CamMode = 'foot';
  aimBlend = 0;
  /** 0..1, eases in while sprinting on foot (a few degrees of FOV: a sense of pace) */
  private sprintK = 0;
  private blend = 1;
  private blendFrom = new THREE.Vector3();
  private blendFromQ = new THREE.Quaternion();
  private carLookYaw = 0;
  private carLookIdle = 0;
  private smoothPos = new THREE.Vector3();
  private trauma = 0;
  private recoilPitch = 0;
  private recoilYaw = 0;
  private chaseYaw = 0;
  private reverseT = 0;
  private collideDist = 99;
  private time = 0;
  /** camera views, cycled with V / R3: vehicle 0 near chase, 1 far chase, 2 hood, 3 first person; on foot 0 shoulder, 1 far, 2 first person */
  vehView = 0;
  footView = 0;
  static readonly VEH_VIEWS = ['Chase cam', 'Far chase cam', 'Hood cam', 'First person (driver seat)'];
  static readonly FOOT_VIEWS = ['Shoulder cam', 'Far cam', 'First person'];
  /** first-person gun (a child of the camera, only visible in first person on foot) */
  private viewModel = new THREE.Group();
  private vmGuns: Record<WeaponId, THREE.Mesh>;
  private vmMat = new THREE.MeshStandardMaterial({ color: 0x1c1c1e, metalness: 0.75, roughness: 0.35 });
  private vmSteel = new THREE.MeshStandardMaterial({ color: 0xc8ccd2, metalness: 0.9, roughness: 0.25 });
  private vmKnife = makeKnife(this.vmSteel, this.vmMat);
  private vmKick = 0;
  private vmBob = 0;

  constructor(private ctx: GameContext) {
    this.vmGuns = Object.fromEntries(WEAPON_ORDER.map((w) => [w, makeGun(w, this.vmMat)])) as Record<WeaponId, THREE.Mesh>;
    for (const g of Object.values(this.vmGuns)) this.viewModel.add(g);
    this.viewModel.add(this.vmKnife);
    this.viewModel.visible = false;
    ctx.camera.add(this.viewModel);
    if (!ctx.camera.parent) ctx.scene.add(ctx.camera); // camera children only render if it's in the scene
    // hit-stop on the moments that matter (your headshots and kills, blasts you set off nearby)
    this.offs.push(
      ctx.bus.on('hit', (e) => { if (e.byPlayer && e.headshot && e.target === 'ped') this.hitStop(0.06); }),
      ctx.bus.on('pedKilled', (e) => { if (e.byPlayer) this.hitStop(e.cop ? 0.08 : 0.06); }),
      ctx.bus.on('explosion', (e) => {
        const p = ctx.player?.position;
        if (e.byPlayer && p && e.position.distanceTo(p) < 45) this.hitStop(0.1, 0.04);
      }),
    );
  }

  private offs: (() => void)[] = [];
  private stop = createHitStop();
  /** drift cam swing and corner roll (smoothed) */
  private driftOff = 0;
  private roll = 0;
  private prevLatV = 0;

  /** Brief near-freeze (seconds of real time) to give a hit weight. Off with the setting. */
  hitStop(seconds: number, scale = 0.06): void {
    if (!this.ctx.settings.cameraFx) return;
    triggerHitStop(this.stop, seconds, scale);
  }

  /** Time scale for this frame from hit-stop (call once per frame with the real dt). */
  feelScale(realDt: number): number {
    return stepHitStop(this.stop, realDt);
  }


  /** True while looking through the character's eyes (on foot) or from the driver's seat. */
  get firstPerson(): boolean {
    return (this.mode === 'foot' && this.footView === 2) || (this.mode === 'vehicle' && this.vehView === 3);
  }

  setMode(m: CamMode): void {
    if (m === this.mode) return;
    const cam = this.ctx.camera;
    this.blendFrom.copy(cam.position);
    this.blendFromQ.copy(cam.quaternion);
    this.blend = 0;
    if (m === 'vehicle') {
      const v = this.ctx.player.vehicle;
      if (v) this.chaseYaw = v.yaw;
      this.carLookYaw = 0;
    }
    if (m === 'foot' && this.mode === 'vehicle') {
      this.yaw = this.chaseYaw + this.carLookYaw;
      this.pitch = -0.15;
    }
    this.mode = m;
  }

  addRecoil(pitch: number, yaw: number): void {
    this.pitch += pitch;
    this.recoilPitch += pitch * 0.6;
    this.vmKick = Math.min(1, this.vmKick + pitch * 12);
    this.yaw += yaw;
    this.recoilYaw += yaw;
  }

  shake(amount: number): void {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  /** Camera forward ray (for aiming). */
  aimRay(origin: THREE.Vector3, dir: THREE.Vector3): void {
    origin.copy(this.ctx.camera.position);
    this.ctx.camera.getWorldDirection(dir);
  }

  get forwardYaw(): number {
    return this.mode === 'vehicle' ? this.chaseYaw + this.carLookYaw : this.yaw;
  }

  update(dt: number): void {
    const ctx = this.ctx;
    const cam = ctx.camera;
    const input = ctx.input;
    const s = ctx.settings;
    this.time += dt;
    if (input.consume('camera') && this.mode !== 'dead') this.cycleView();
    const [mdx, mdy] = input.consumeLook();
    const sens = 0.0022 * s.mouseSensitivity * (this.aimBlend > 0.5 ? 0.6 : 1);
    const inv = s.invertY ? -1 : 1;
    const lookX = -mdx * sens - input.padLookX * dt * 2.6 * s.mouseSensitivity;
    const lookY = -mdy * sens * inv - input.padLookY * dt * 1.8 * s.mouseSensitivity * inv;

    // Recoil recovery (returns 60% of the kick over time)
    const rec = Math.min(1, dt * 7);
    const rp = this.recoilPitch * rec, ry = this.recoilYaw * rec;
    this.pitch -= rp;
    this.recoilPitch -= rp;
    this.yaw -= ry * 0.5;
    this.recoilYaw -= ry;

    const player = ctx.player;
    const aiming = player.aiming && this.mode === 'foot' && !ctx.combat.melee; // (RMB with fists/knife = block, no zoom)
    this.aimBlend += ((aiming ? 1 : 0) - this.aimBlend) * Math.min(1, dt * 12);

    let fov = s.fov;
    const fpFoot = this.mode === 'foot' && this.footView === 2;
    this.viewModel.visible = fpFoot && player.mode === 'onFoot';
    if (fpFoot) {
      this.yaw += lookX;
      this.pitch = THREE.MathUtils.clamp(this.pitch + lookY, -1.35, 1.35);
      player.renderPosition(_target);
      _fwd.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
      _target.y += 1.62;
      _target.addScaledVector(_fwd, 0.12); // eyes sit in front of the head's centre
      cam.position.copy(_target);
      _dir.set(Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), Math.cos(this.yaw) * Math.cos(this.pitch));
      _m.lookAt(cam.position, _look.copy(_target).add(_dir), UP);
      cam.quaternion.setFromRotationMatrix(_m);
      fov = THREE.MathUtils.lerp(s.fov + 4, ctx.combat.currentConfig.adsFov, this.aimBlend);
      // gun viewmodel: hip position bottom-right, centred when aiming, bobs while walking
      const kind = ctx.combat.current;
      const melee = ctx.combat.melee;
      for (const k of Object.keys(this.vmGuns) as WeaponId[]) this.vmGuns[k].visible = k === kind && !melee;
      this.vmKnife.visible = melee === 'knife';
      if (melee === 'knife') {
        // slash: sweep across the view and back (the knife is a child of the viewmodel group)
        const a = ctx.combat.meleeAnim;
        const sw = a.t >= 0 ? Math.sin(Math.min(1, a.t) * Math.PI) : 0;
        const dir = a.move === 0 ? 1 : -1;
        this.vmKnife.position.set(dir * sw * 0.18, sw * 0.05, -sw * 0.08);
        this.vmKnife.rotation.set(-0.3 * sw, dir * sw * 0.9, dir * sw * 0.6);
      }
      const long = ctx.combat.currentConfig.longGun;
      this.vmBob += dt * player.moveSpeed * 1.6;
      const bob = Math.min(1, player.moveSpeed / 4) * (1 - this.aimBlend * 0.8);
      this.vmKick = Math.max(0, this.vmKick - dt * 6);
      const a = this.aimBlend;
      this.viewModel.position.set(
        THREE.MathUtils.lerp(0.2, 0, a) + Math.sin(this.vmBob) * 0.012 * bob,
        THREE.MathUtils.lerp(-0.2, long ? -0.11 : -0.12, a) - Math.abs(Math.cos(this.vmBob)) * 0.012 * bob,
        THREE.MathUtils.lerp(-0.42, -0.3, a) + this.vmKick * 0.06,
      );
      // guns are modelled pointing along +Z (out of the hand); the camera looks down -Z
      this.viewModel.rotation.set(this.vmKick * 0.25, Math.PI, 0);
    } else if (this.mode === 'foot' || this.mode === 'dead') {
      this.yaw += lookX;
      this.pitch = THREE.MathUtils.clamp(this.pitch + lookY, -1.25, 0.95);
      player.renderPosition(_target);
      _target.y += this.mode === 'dead' ? 0.6 : 1.55;
      _fwd.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
      _right.set(-_fwd.z, 0, _fwd.x); // camera right
      const farFoot = this.footView === 1 && this.mode !== 'dead';
      const dist = THREE.MathUtils.lerp(this.mode === 'dead' ? 5 : farFoot ? 6.2 : 3.4, 1.9, this.aimBlend);
      const shoulder = THREE.MathUtils.lerp(farFoot ? 0.25 : 0.5, 0.85, this.aimBlend);
      if (farFoot) _target.y += 0.35 * (1 - this.aimBlend);
      _dir.set(Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), Math.cos(this.yaw) * Math.cos(this.pitch));
      // pivot: shoulder point beside the head
      _look.copy(_target).addScaledVector(_right, shoulder);
      _desired.copy(_look).addScaledVector(_dir, -dist);
      _desired.y += 0.15;
      this.applyCollision(_look, _desired);
      cam.position.copy(_desired);
      _m.lookAt(cam.position, _look.addScaledVector(_dir, 10), UP);
      cam.quaternion.setFromRotationMatrix(_m);
      const wcfg = ctx.combat.currentConfig;
      const sprinting = player.sprinting && player.grounded && !player.swimming && this.ctx.settings.cameraFx;
      this.sprintK += ((sprinting ? 1 : 0) - this.sprintK) * Math.min(1, dt * (sprinting ? 2.5 : 4));
      fov = THREE.MathUtils.lerp(s.fov + 5 * this.sprintK, wcfg.adsFov, this.aimBlend);
    } else {
      const v = player.vehicle;
      if (v) {
        // Chase yaw follows the car heading with lag; mouse can look around, auto-recenters
        const carYaw = Math.atan2(v.parts.root.matrixWorld.elements[8], v.parts.root.matrixWorld.elements[10]);
        // look backwards only after a steady second of real reversing (a hard stop, a spin or
        // a slide rolling backwards for a moment must not swing the view around)
        this.reverseT = v.speed < -2.5 && !v.cfg.heli && !v.cfg.bike ? this.reverseT + dt : 0;
        const reversing = this.reverseT > 1;
        const targetYaw = carYaw + (reversing ? Math.PI : 0);
        let d = targetYaw - this.chaseYaw;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        this.chaseYaw += d * Math.min(1, dt * (reversing ? 2.5 : 4.5));
        if (v.cfg.heli) {
          // mouse flight: the mouse sets an absolute heading (no recentring) that the
          // helicopter turns to face; the camera hangs behind that heading
          if (!this.heliMode) {
            this.heliMode = true;
            this.heliYawV = carYaw;
          }
          this.heliYawV += lookX;
          this.pitch = THREE.MathUtils.clamp(this.pitch + lookY, -0.9, 0.5);
          this.carLookYaw = Math.atan2(Math.sin(this.heliYawV - carYaw), Math.cos(this.heliYawV - carYaw));
          this.chaseYaw = carYaw;
          this.carLookIdle = 0;
        } else if (Math.abs(mdx) + Math.abs(mdy) > 0 || Math.abs(input.padLookX) > 0.1) {
          this.carLookYaw += lookX;
          this.pitch = THREE.MathUtils.clamp(this.pitch + lookY, -0.8, 0.5);
          this.carLookIdle = 0;
        } else {
          // don't swing the view back to the front while aiming / shooting out of the window
          if (player.aiming || player.firing) this.carLookIdle = 0;
          else this.carLookIdle += dt;
          if (this.carLookIdle > 2) {
            this.carLookYaw *= 1 - Math.min(1, dt * 1.8);
            this.pitch += (-0.12 - this.pitch) * Math.min(1, dt * 2);
          }
        }
        if (!v.cfg.heli) this.heliMode = false;
        // drift cam: in a slide, swing partway toward where the car is really going; and a
        // touch of roll from the sideways g (both eased, both off for helis and boats at rest)
        let driftT = 0, rollT = 0;
        if (!v.cfg.heli && dt > 0) {
          const lv = v.body.linvel();
          const sp = Math.hypot(lv.x, lv.z);
          if (sp > 6 && v.speed > 0) {
            const velYaw = Math.atan2(lv.x, lv.z);
            driftT = driftCamOffset(Math.atan2(Math.sin(velYaw - carYaw), Math.cos(velYaw - carYaw)), sp);
          }
          // sideways velocity in the car's frame -> lateral accel
          const latV = lv.x * Math.cos(carYaw) - lv.z * Math.sin(carYaw);
          rollT = cornerRoll((latV - this.prevLatV) / dt) * (this.firstPerson ? 0 : 1);
          this.prevLatV = latV;
        }
        if (!this.ctx.settings.cameraFx) driftT = rollT = 0;
        this.driftOff += (driftT - this.driftOff) * Math.min(1, dt * 3);
        this.roll += (rollT - this.roll) * Math.min(1, dt * 4);
        const yaw = v.cfg.heli ? this.heliYawV : this.chaseYaw + this.carLookYaw + this.driftOff;
        const speed = Math.abs(v.speed);
        const big = v.cfg.halfExtents[2] / 2.2;
        const farCar = this.vehView === 1;
        const dist = (7.2 + Math.min(speed, 50) * 0.05) * big * (farCar ? 1.7 : 1);
        const height = (2.4 * big + Math.min(speed, 40) * 0.012) * (farCar ? 1.5 : 1);
        if (this.vehView === 3) {
          // first person from the driver's seat (driver = +X side), free look with the mouse
          const [hx, hy] = v.cfg.halfExtents;
          v.parts.root.updateWorldMatrix(true, false);
          _desired.set(hx * 0.42, hy + Math.min(0.42, v.cfg.body.cabinHeight * 0.75), v.cfg.body.cabinOffsetZ + 0.05).applyMatrix4(v.parts.root.matrixWorld);
          cam.position.copy(_desired);
          _dir.set(Math.sin(this.carLookYaw) * Math.cos(this.pitch + 0.1), Math.sin(this.pitch + 0.1), Math.cos(this.carLookYaw) * Math.cos(this.pitch + 0.1));
          _dir.applyQuaternion(v.parts.root.quaternion);
          _look.copy(_desired).addScaledVector(_dir, 10);
          _m.lookAt(cam.position, _look, UP);
          cam.quaternion.setFromRotationMatrix(_m);
          fov = s.fov + 4 + Math.min(10, speed * 0.2) + (v.boost ? 9 : 0);
        } else if (this.vehView !== 2) {
          v.parts.root.getWorldPosition(_target);
          _target.y += 1.1 * big;
          _dir.set(Math.sin(yaw) * Math.cos(this.pitch), Math.sin(this.pitch), Math.cos(yaw) * Math.cos(this.pitch));
          _desired.copy(_target).addScaledVector(_dir, -dist);
          _desired.y += height - 1.0;
          // light positional smoothing for weight
          if (this.smoothPos.distanceToSquared(_desired) > 400) this.smoothPos.copy(_desired);
          this.smoothPos.lerp(_desired, Math.min(1, dt * 12));
          _desired.copy(this.smoothPos);
          this.applyCollision(_target, _desired);
          cam.position.copy(_desired);
          _look.copy(_target).addScaledVector(_dir, 4);
          _m.lookAt(cam.position, _look, UP);
          cam.quaternion.setFromRotationMatrix(_m);
          if (!v.cfg.heli) cam.rotateZ(this.roll);
          fov = s.fov + Math.min(8, speed * 0.16) + (v.boost ? 6 : 0);
          // speed rumble: a fine, low tremble above ~110 km/h (not on smooth heli flight)
          if (!v.cfg.heli && speed > 30 && this.ctx.settings.cameraFx) {
            const k = Math.min(1, (speed - 30) / 30) * (v.boost ? 1.6 : 1);
            cam.position.y += Math.sin(this.time * 63) * 0.012 * k;
            cam.position.x += Math.sin(this.time * 47 + 1) * 0.008 * k;
          }
        } else {
          // hood cam: just above the windscreen, looking where the car points (plus free look)
          const [, hy, hz] = v.cfg.halfExtents;
          v.parts.root.updateWorldMatrix(true, false);
          _desired.set(0, hy + 0.55, hz * 0.25).applyMatrix4(v.parts.root.matrixWorld);
          cam.position.copy(_desired);
          _dir.set(Math.sin(this.carLookYaw) * Math.cos(this.pitch + 0.12), Math.sin(this.pitch + 0.12), Math.cos(this.carLookYaw) * Math.cos(this.pitch + 0.12));
          _dir.applyQuaternion(v.parts.root.quaternion);
          _look.copy(_desired).addScaledVector(_dir, 10);
          _m.lookAt(cam.position, _look, UP);
          cam.quaternion.setFromRotationMatrix(_m);
          fov = s.fov + 6 + Math.min(10, speed * 0.2) + (v.boost ? 9 : 0);
        }
      }
    }

    // Blend from the previous pose on mode switches (cinematic enter/exit)
    if (this.blend < 1) {
      this.blend = Math.min(1, this.blend + dt / 0.85);
      const t = this.blend * this.blend * (3 - 2 * this.blend);
      cam.position.lerpVectors(this.blendFrom, cam.position, t);
      _q.copy(this.blendFromQ).slerp(cam.quaternion, t);
      cam.quaternion.copy(_q);
    }

    // Shake
    if (this.trauma > 0) {
      const sh = this.trauma * this.trauma;
      const t = this.time * 40;
      cam.position.x += (Math.sin(t * 1.1) * 0.25) * sh;
      cam.position.y += (Math.sin(t * 1.7 + 1) * 0.2) * sh;
      cam.rotation.z += Math.sin(t * 1.3 + 2) * 0.03 * sh;
      this.trauma = Math.max(0, this.trauma - dt * 1.6);
    }

    // tipsy from the bar: a slow sway and lean
    const tipsy = ctx.player?.tipsy ?? 0;
    if (tipsy > 0) {
      cam.position.x += Math.sin(this.time * 0.7) * 0.18 * tipsy;
      cam.position.y += Math.sin(this.time * 1.1 + 1) * 0.06 * tipsy;
      cam.rotation.z += Math.sin(this.time * 0.9) * 0.07 * tipsy;
    }

    if (Math.abs(cam.fov - fov) > 0.01) {
      // vehicles: ease the zoom so braking doesn't snap the view
      cam.fov += (fov - cam.fov) * Math.min(1, dt * (this.mode === 'vehicle' ? 2.5 : 10));
      cam.updateProjectionMatrix();
    }
  }

  /** Next camera view for the current mode (V / R3). */
  cycleView(): void {
    const cam = this.ctx.camera;
    this.blendFrom.copy(cam.position);
    this.blendFromQ.copy(cam.quaternion);
    this.blend = 0.55; // short blend, not the full enter/exit cinematic
    if (this.mode === 'vehicle') {
      this.vehView = (this.vehView + 1) % CameraRig.VEH_VIEWS.length;
      this.ctx.hud.toast(CameraRig.VEH_VIEWS[this.vehView], 'info');
    } else {
      this.footView = (this.footView + 1) % CameraRig.FOOT_VIEWS.length;
      this.ctx.hud.toast(CameraRig.FOOT_VIEWS[this.footView], 'info');
    }
  }

  private applyCollision(pivot: THREE.Vector3, desired: THREE.Vector3): void {
    _cdir.subVectors(desired, pivot);
    const len = _cdir.length();
    if (len < 0.01) return;
    _cdir.divideScalar(len);
    const hit = this.ctx.physics.castRay(pivot.x, pivot.y, pivot.z, _cdir.x, _cdir.y, _cdir.z, len + 0.3, groups(G.ALL, G.STATIC));
    const target = hit >= 0 ? Math.max(0.4, hit - 0.3) : len;
    // pull in fast, ease back out
    this.collideDist = target < this.collideDist ? target : Math.min(target, this.collideDist + 0.12);
    if (this.collideDist < len) desired.copy(pivot).addScaledVector(_cdir, this.collideDist);
  }

  dispose(): void {
    for (const o of this.offs) o();
    this.offs.length = 0;
    this.ctx.camera.remove(this.viewModel);
    this.vmMat.dispose();
    for (const g of Object.values(this.vmGuns)) g.geometry.dispose();
    this.vmKnife.geometry.dispose();
    this.vmSteel.dispose();
  }
}
