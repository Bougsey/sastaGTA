import { describe, expect, it } from 'vitest';
import { cornerRoll, crashHitStop, createHitStop, driftCamOffset, HITSTOP_MAX, stepHitStop, triggerHitStop } from '../src/core/feelLogic';

describe('hit-stop', () => {
  it('freezes briefly then returns to full speed', () => {
    const h = createHitStop();
    triggerHitStop(h, 0.08);
    expect(stepHitStop(h, 1 / 60)).toBeLessThan(0.2);
    let t = 1 / 60;
    while (t < 0.2) { stepHitStop(h, 1 / 60); t += 1 / 60; }
    expect(stepHitStop(h, 1 / 60)).toBe(1);
  });
  it('never longer than the cap, and rapid fire does not chain freezes', () => {
    const h = createHitStop();
    triggerHitStop(h, 5);
    expect(h.t).toBeLessThanOrEqual(HITSTOP_MAX);
    for (let i = 0; i < 8; i++) stepHitStop(h, 1 / 60); // ~0.13 s: over, but cooling down
    triggerHitStop(h, 0.08);
    expect(stepHitStop(h, 1 / 60)).toBe(1);
  });
  it('only real crashes freeze', () => {
    expect(crashHitStop(8)).toBe(0);
    expect(crashHitStop(20)).toBeGreaterThan(0);
    expect(crashHitStop(200)).toBeLessThanOrEqual(HITSTOP_MAX);
  });
});

import { createNearMiss, nearMissCash, nearMissStep } from '../src/vehicles/nearMissLogic';
describe('near misses', () => {
  const pass = (gap: number, rel: number, crash = false) => {
    const s = createNearMiss();
    nearMissStep(s, 0.016, false, [{ id: 1, gap: 4, rel }]);
    nearMissStep(s, 0.016, crash, [{ id: 1, gap, rel }]);
    return nearMissStep(s, 0.016, false, []);
  };
  it('counts a close, fast pass', () => {
    expect(pass(0.6, 20)).toBe(1);
    const s = createNearMiss();
    nearMissStep(s, 0.016, false, [{ id: 7, gap: 0.4, rel: 20 }]);
    nearMissStep(s, 0.016, false, []);
    expect(s.missed).toEqual([7]);
  });
  it('not a wide pass, a slow one, or one that hit', () => {
    expect(pass(2.5, 20)).toBe(0);
    expect(pass(0.6, 5)).toBe(0);
    expect(pass(0.6, 20, true)).toBe(0);
  });
  it('chains into a combo that pays more, and runs out', () => {
    const s = createNearMiss();
    nearMissStep(s, 0.016, false, [{ id: 1, gap: 0.5, rel: 20 }]);
    expect(nearMissStep(s, 0.016, false, [{ id: 2, gap: 0.5, rel: 20 }])).toBe(1);
    expect(nearMissStep(s, 0.016, false, [])).toBe(2);
    expect(nearMissCash(2)).toBeGreaterThan(nearMissCash(1));
    nearMissStep(s, 5, false, []);
    expect(s.combo).toBe(0);
  });
});

import { hitIndicatorAngle } from '../src/core/feelLogic';
describe('damage direction arc', () => {
  it('points at the shooter relative to where the camera looks', () => {
    // camera yaw 0 looks along +z; its right is -x (see CameraRig)
    expect(hitIndicatorAngle(0, 0, 0, 0, 10)).toBeCloseTo(0);
    expect(hitIndicatorAngle(0, 0, 0, -10, 0)).toBeCloseTo(Math.PI / 2);
    expect(hitIndicatorAngle(0, 0, 0, 10, 0)).toBeCloseTo(-Math.PI / 2);
    expect(Math.abs(hitIndicatorAngle(0, 0, 0, 0, -10))).toBeCloseTo(Math.PI);
    // turn to face the shooter and the arc moves to the top
    expect(hitIndicatorAngle(Math.PI / 2, 0, 0, 10, 0)).toBeCloseTo(0);
  });
});

describe('drift cam', () => {
  it('swings toward the slide, capped, and not when straight or slow', () => {
    expect(driftCamOffset(0.6, 20)).toBeGreaterThan(0.1);
    expect(driftCamOffset(-0.6, 20)).toBeLessThan(-0.1);
    expect(Math.abs(driftCamOffset(1.5, 40))).toBeLessThanOrEqual(0.35);
    expect(driftCamOffset(0.02, 30)).toBe(0);
    expect(driftCamOffset(0.6, 3)).toBe(0);
    expect(driftCamOffset(3, 20)).toBe(0); // spinning
  });
  it('rolls a touch into corners', () => {
    expect(Math.abs(cornerRoll(9))).toBeGreaterThan(0.02);
    expect(Math.abs(cornerRoll(100))).toBeLessThanOrEqual(0.045);
  });
});
