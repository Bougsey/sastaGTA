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

import { fillImpulse, reverbLevel } from '../src/audio/reverbLogic';
describe('street reverb', () => {
  it('echoes more between close walls than in the open', () => {
    const open = reverbLevel([-1, -1, -1, -1]);
    const street = reverbLevel([8, 9, -1, -1]);
    const alley = reverbLevel([3, 3, 4, 5]);
    expect(open).toBeLessThan(street);
    expect(street).toBeLessThan(alley);
    expect(alley).toBeLessThanOrEqual(0.6);
  });
  it('impulse has early slaps and a decaying tail', () => {
    const sr = 8000, n = sr;
    const l = new Float32Array(n), r = new Float32Array(n);
    let s = 3;
    fillImpulse(l, r, sr, () => ((s = (s * 16807) % 2147483647) / 2147483647));
    const energy = (a: number, b: number) => { let e = 0; for (let i = a; i < b; i++) e += l[i] * l[i]; return e / (b - a); };
    expect(energy(Math.floor(0.07 * sr), Math.floor(0.07 * sr) + 80)).toBeGreaterThan(energy(Math.floor(0.6 * sr), Math.floor(0.6 * sr) + 80));
    expect(l.every(Number.isFinite)).toBe(true);
  });
});

import { bulletPassDistance } from '../src/core/feelLogic';
describe('bullet whiz', () => {
  it('measures how close a round passes, only if it gets that far', () => {
    expect(bulletPassDistance(0, 0, 0, 0, 0, 1, 1.5, 0, 20, 100)).toBeCloseTo(1.5);
    expect(bulletPassDistance(0, 0, 0, 0, 0, 1, 1.5, 0, 20, 10)).toBe(Infinity); // stopped by a wall at 10 m
    expect(bulletPassDistance(0, 0, 0, 0, 0, 1, 0, 0, -5, 100)).toBe(Infinity); // behind the shooter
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
