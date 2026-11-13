import { describe, expect, it } from 'vitest';
import { heliAutopilot, heliBlend, heliStep, heliTargetVelocity, landingVy, touchedDown, LAND_ASSIST_HEIGHT, type HeliInput, type HeliState } from '../src/vehicles/heliLogic';
import { VEHICLE_CONFIGS } from '../src/vehicles/configs';
import { helipadLayout, nearHelipad, tallestTower } from '../src/world/helipadLogic';
import { generateCity } from '../src/world/CityGen';
import { inRampCorridor, rampLayout } from '../src/world/Ramps';
import { garageLayout, nearGarage } from '../src/world/resprayLogic';

const cfg = VEHICLE_CONFIGS.heli.heli!;
const input = (o: Partial<HeliInput> = {}): HeliInput => ({ throttle: 0, brake: 0, steer: 0, lift: 0, ...o });

describe('helicopter flight', () => {
  it('hovers with no input, climbs on lift, flies along its heading', () => {
    const v = { x: 9, y: 9, z: 9 };
    heliTargetVelocity(0, input(), cfg, v);
    expect(v).toEqual({ x: 0, y: 0, z: 0 });
    heliTargetVelocity(0, input({ lift: 1 }), cfg, v);
    expect(v.y).toBe(cfg.climb);
    heliTargetVelocity(Math.PI / 2, input({ throttle: 1 }), cfg, v);
    expect(v.x).toBeCloseTo(cfg.maxSpeed);
    expect(v.z).toBeCloseTo(0);
    // backwards is slower than forwards
    heliTargetVelocity(0, input({ brake: 1 }), cfg, v);
    expect(v.z).toBeLessThan(0);
    expect(-v.z).toBeLessThan(cfg.maxSpeed * 0.5);
  });

  it('right stick turns right (yaw goes down) and banks right; forward pitches the nose down', () => {
    const s: HeliState = { yaw: 0, pitch: 0, roll: 0 };
    for (let k = 0; k < 60; k++) heliStep(s, input({ steer: 1, throttle: 1 }), 1 / 60, cfg, 30);
    expect(s.yaw).toBeLessThan(0);
    expect(s.roll).toBeGreaterThan(0.15);
    expect(s.pitch).toBeGreaterThan(0.15);
    for (let k = 0; k < 120; k++) heliStep(s, input(), 1 / 60, cfg, 0);
    expect(Math.abs(s.pitch)).toBeLessThan(0.01); // levels out when you let go
    expect(Math.abs(s.roll)).toBeLessThan(0.01);
  });

  it('mouse flight: the nose follows the camera heading, A/D strafe sideways and bank', () => {
    const s: HeliState = { yaw: 0, pitch: 0, roll: 0 };
    for (let k = 0; k < 180; k++) heliStep(s, input({ yawTarget: 1.2 }), 1 / 60, cfg, 0);
    expect(s.yaw).toBeCloseTo(1.2, 2); // turned to face the camera, without overshooting
    // across the ±π seam it takes the short way round
    const w: HeliState = { yaw: 3.0, pitch: 0, roll: 0 };
    heliStep(w, input({ yawTarget: -3.0 }), 1 / 60, cfg, 0);
    expect(w.yaw).toBeGreaterThan(3.0);
    // strafe right while facing +Z: moves toward -X (right), no forward motion
    const v = { x: 0, y: 0, z: 0 };
    heliTargetVelocity(0, input({ strafe: 1 }), cfg, v);
    expect(v.x).toBeLessThan(-cfg.maxSpeed * 0.4);
    expect(Math.abs(v.z)).toBeLessThan(1e-9);
    const b: HeliState = { yaw: 0, pitch: 0, roll: 0 };
    for (let k = 0; k < 60; k++) heliStep(b, input({ strafe: 1, yawTarget: 0 }), 1 / 60, cfg, 0);
    expect(b.roll).toBeGreaterThan(0.15); // banks right
    expect(Math.abs(b.yaw)).toBeLessThan(1e-6); // without turning
  });

  it('cushions the descent near the ground and auto-lands gently', () => {
    expect(landingVy(-9, 40, false)).toBe(-9); // high up: full descent rate
    expect(landingVy(-9, 2, false)).toBeGreaterThan(-3); // near the ground: gentle
    expect(landingVy(-9, 0.2, false)).toBeCloseTo(-1.5 - 0.1, 1);
    expect(landingVy(5, 1, false)).toBe(5); // climbing is never limited
    expect(landingVy(0, 30, true)).toBeLessThan(-4); // auto-land comes down briskly from height
    expect(landingVy(0, 1, true)).toBeGreaterThan(-1.3); // and gently at the end
    expect(touchedDown(0.2)).toBe(true);
    expect(touchedDown(LAND_ASSIST_HEIGHT)).toBe(false);
    // simulate an auto-land from 40 m: it lands, and the touchdown speed is soft
    let y = 40, vy = 0, t = 0;
    while (!touchedDown(y) && t < 60) { vy = landingVy(0, y, true); y += vy / 60; t += 1 / 60; }
    expect(t).toBeLessThan(25);
    expect(Math.abs(vy)).toBeLessThan(1.5);
  });

  it('velocity easing is frame-rate independent', () => {
    const a = 1 - (1 - heliBlend(1.3, 1 / 60)) ** 60;
    const b = 1 - (1 - heliBlend(1.3, 1 / 30)) ** 30;
    expect(a).toBeCloseTo(b, 6);
  });

  it('autopilot turns toward the target, then flies at it and holds altitude', () => {
    const o = input();
    heliAutopilot(0, 10, 0, 0, 100, 40, 0, o); // target is to the +X side (left of a +Z heading)
    expect(o.steer).toBeLessThan(0); // turn left = negative steer
    expect(o.lift).toBe(1);
    heliAutopilot(0, 40, 0, 0, 0, 40, 100, o); // dead ahead, at altitude
    expect(o.steer).toBeCloseTo(0);
    expect(o.throttle).toBeGreaterThan(0.9);
    expect(o.lift).toBeCloseTo(0);
    heliAutopilot(0, 40, 0, 0, 1, 40, 1, o); // on top of it: stop
    expect(o.throttle).toBe(0);
  });
});

describe('helipads', () => {
  const L = generateCity({ seed: 1337 });
  const pads = helipadLayout(L);
  it('two ground pads off the roads and stunt lanes, plus one on the tallest roof', () => {
    const ground = pads.filter((p) => !p.roof);
    expect(ground.length).toBe(2);
    const ramps = rampLayout(L), gs = garageLayout(L);
    for (const p of ground) {
      expect(Math.abs(p.x)).toBeGreaterThan(L.half + 10);
      expect(inRampCorridor(p.x, p.z, ramps)).toBe(false);
      expect(nearGarage(gs, p.x, p.z)).toBe(false);
      expect(nearHelipad(pads, p.x, p.z)).toBe(true);
    }
    const roof = pads.find((p) => p.roof)!;
    const t = tallestTower(L)!;
    expect(roof.y).toBeCloseTo(t.h + 0.18);
    expect(L.lots.every((l) => l.kind !== 'tower' || l.h <= t.h)).toBe(true);
  });
});

describe('autopilot safety', () => {
  it('climbs before flying on when far below the target altitude', () => {
    const o = input();
    heliAutopilot(0, 30, 0, 0, 0, 90, 200, o);
    expect(o.lift).toBe(1);
    expect(o.throttle).toBeLessThan(0.2);
  });
});

import { liftFactor, ROTOR_LIFT, rotorStep } from '../src/vehicles/heliLogic';
describe('rotor spin-up', () => {
  it('takes about four seconds to reach lift-off', () => {
    let r = 0, t = 0;
    while (r <= ROTOR_LIFT && t < 20) { r = rotorStep(r, true, 1 / 60); t += 1 / 60; }
    expect(t).toBeGreaterThan(3.5);
    expect(t).toBeLessThan(4.6);
  });
  it('spins down without a pilot and climbs gently at first', () => {
    expect(rotorStep(0.5, false, 1)).toBeLessThan(0.5);
    expect(liftFactor(ROTOR_LIFT)).toBe(0);
    expect(liftFactor(1)).toBe(1);
  });
});
