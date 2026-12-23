import * as THREE from 'three';
import type { GameContext } from '../../core/GameContext';
import { honk, templeBell, trainHorn } from '../../audio/ambientSounds';
import { honkChance, potholeHit } from './ambienceLogic';
import { crossedBreaker } from './streetLook';

/**
 * Indian-city street ambience (created only when the theme is an Indian city): constant
 * honking (theme.honk per car per minute, more when stuck behind something), a temple bell
 * now and then near temples, a distant train horn when the city has a rail line, and small
 * suspension jolts from potholes. Fixed step; sound only, plus the jolt impulse.
 */
const _p = new THREE.Vector3();
const _f = new THREE.Vector3();

export class IndiaAmbience {
  private bellTimer = 3;
  private trainTimer = 25;
  private potCd = 0;
  private lastX = 0;
  private lastZ = 0;
  /** debug toggle */
  enabled = true;

  constructor(private ctx: GameContext) {}

  update(dt: number): void {
    const ctx = this.ctx;
    if (!this.enabled || ctx.interiors.inside) return;
    const cam = ctx.camera.position;
    const th = ctx.theme;
    // honking traffic
    for (const v of ctx.traffic.cars) {
      const d2 = (v.currPos.x - cam.x) ** 2 + (v.currPos.z - cam.z) ** 2;
      if (d2 > 80 * 80) continue;
      const ai = v.ai as { obstacle?: number } | null;
      const blocked = !!ai && (ai.obstacle ?? Infinity) < 8;
      if (Math.random() < honkChance(th.honk, blocked, dt)) {
        const kind = v.cfg.bike ? 'scooter' : v.cfg.body.style === 'bus' || v.cfg.id === 'truck' ? 'bus' : 'car';
        honk(ctx.audio, v.currPos, kind);
      }
    }
    // temple bells near a temple
    const india = ctx.city.india;
    this.bellTimer -= dt;
    if (india && this.bellTimer <= 0) {
      this.bellTimer = 4 + Math.random() * 6;
      for (const w of india.worshipSpots) {
        if (w.kind !== 'temple') continue;
        if ((w.x - cam.x) ** 2 + (w.z - cam.z) ** 2 < 90 * 90) {
          templeBell(ctx.audio, _p.set(w.x, 4, w.z));
          break;
        }
      }
    }
    // a train somewhere across town
    if (th.landmarks.trainLine) {
      this.trainTimer -= dt;
      if (this.trainTimer <= 0) {
        this.trainTimer = 45 + Math.random() * 60;
        trainHorn(ctx.audio);
      }
    }
    // potholes: a jolt for the player's car / bike when a wheel drops in
    this.potCd = Math.max(0, this.potCd - dt);
    const v = ctx.player.inVehicle ? ctx.player.vehicle : null;
    // speed breakers: a soft hop, never enough to lose the car
    if (v && india?.skin) {
      const s = Math.abs(v.speed);
      if (s > 3 && v.currPos.y < 3 && !v.cfg.heli && !v.cfg.boat && crossedBreaker(india.skin.breakers, this.lastX, this.lastZ, v.currPos.x, v.currPos.z, ctx.layout.roadWidth / 2)) {
        const k = Math.min(1, s / 18);
        v.body.applyImpulse({ x: 0, y: v.cfg.mass * (v.cfg.bike ? 0.5 : 1.1) * k, z: 0 }, true);
        ctx.cameraRig.shake(0.04 + 0.1 * k);
        ctx.audio.impact(v.currPos, 0.18 * k);
      }
      this.lastX = v.currPos.x;
      this.lastZ = v.currPos.z;
    }
    if (india && v && this.potCd <= 0 && !v.cfg.heli && !v.cfg.boat && Math.abs(v.speed) > 3) {
      v.forward(_f);
      const hit = potholeHit(india.potholes, v.currPos.x, v.currPos.z, _f.x, _f.z, v.cfg.halfExtents[0], v.cfg.halfExtents[2]);
      if (hit) {
        this.potCd = 0.35;
        const k = Math.min(1, Math.abs(v.speed) / 20) * (hit.kind === 'hole' ? 1 : 0.4);
        // (gentler on two-wheelers: a light bike would bounce right off the road)
        v.body.applyImpulse({ x: 0, y: -v.cfg.mass * (v.cfg.bike ? 0.5 : 1.4) * k, z: 0 }, true);
        ctx.cameraRig.shake(0.06 + 0.12 * k);
        ctx.audio.impact(v.currPos, 0.25 * k);
      }
    }
  }

  dispose(): void {}
}
