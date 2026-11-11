import { describe, expect, it } from 'vitest';
import { VEHICLE_CONFIGS } from '../src/vehicles/configs';
import { createPlaneState, isAirCrash, planeStep, planeVelocity, touchdown } from '../src/vehicles/planeLogic';

const cfg = VEHICLE_CONFIGS.plane.plane!;
const fly = (s: ReturnType<typeof createPlaneState>, i: { throttle: number; brake: number; steer: number; lift: number }, seconds: number) => {
  for (let k = 0; k < seconds * 60; k++) planeStep(s, i, 1 / 60, cfg, true);
};

describe('light plane', () => {
  it('takes off with full throttle and the nose up, and climbs', () => {
    const s = createPlaneState();
    fly(s, { throttle: 1, brake: 0, steer: 0, lift: 0 }, 2);
    expect(s.airborne).toBe(false); // nose down: stays on the runway
    fly(s, { throttle: 1, brake: 0, steer: 0, lift: 1 }, 6);
    expect(s.airborne).toBe(true);
    const v = { x: 0, y: 0, z: 0 };
    planeVelocity(s, cfg, v);
    expect(v.y).toBeGreaterThan(1);
  });
  it('banks into a turn and stalls when too slow', () => {
    const s = createPlaneState();
    fly(s, { throttle: 1, brake: 0, steer: 0, lift: 1 }, 8);
    const yaw0 = s.yaw;
    fly(s, { throttle: 1, brake: 0, steer: 1, lift: 0 }, 2);
    expect(s.yaw).toBeLessThan(yaw0); // right turn lowers yaw
    fly(s, { throttle: 0, brake: 1, steer: 0, lift: 1 }, 8);
    expect(s.stalled || !s.airborne || s.speed < cfg.takeoffSpeed).toBe(true);
  });
  it('gentle level touchdowns are landings; steep or fast ones are crashes', () => {
    const s = createPlaneState();
    expect(touchdown(s, 2)).toBe('landed');
    expect(touchdown(s, 8)).toBe('hard');
    expect(touchdown(s, 20)).toBe('crash');
    s.roll = 0.7;
    expect(touchdown(s, 2)).toBe('crash');
    expect(isAirCrash(40, 5)).toBe(true);
    expect(isAirCrash(40, 38)).toBe(false);
  });
  it('the tank is a heavy, tough, slow vehicle', () => {
    const t = VEHICLE_CONFIGS.tank;
    expect(t.tank).toBe(true);
    expect(t.mass).toBeGreaterThan(10000);
    expect(t.maxSpeed).toBeLessThan(VEHICLE_CONFIGS.sedan.maxSpeed);
  });
});

describe('every vehicle config is complete', () => {
  it('has finite physics numbers (a missing field poisons the physics engine with NaN)', () => {
    const keys = ['mass', 'comDrop', 'engineForce', 'reverseForce', 'brakeForce', 'handbrakeForce', 'maxSpeed', 'maxSteer', 'steerSpeedFalloff', 'steerRate',
      'wheelRadius', 'wheelWidth', 'wheelX', 'wheelFrontZ', 'wheelRearZ', 'wheelY', 'suspensionRest', 'suspensionStiffness', 'suspensionCompression',
      'suspensionRelaxation', 'maxSuspensionTravel', 'frictionSlip', 'sideFriction', 'toughness'] as const;
    for (const [id, c] of Object.entries(VEHICLE_CONFIGS)) {
      const bare = !!c.heli || !!c.plane || !!c.boat; // no wheels: suspension fields unused
      for (const k of keys) {
        const v = (c as unknown as Record<string, unknown>)[k];
        if (bare && v === undefined) continue;
        expect(Number.isFinite(v), `${id}.${k}`).toBe(true);
      }
      for (const h of c.halfExtents) expect(Number.isFinite(h), `${id}.halfExtents`).toBe(true);
    }
  });
});
