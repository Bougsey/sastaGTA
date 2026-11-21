import { describe, expect, it } from 'vitest';
import { approachVelocity } from '../src/character/locomotionLogic';

const run = (v: { x: number; z: number }, tx: number, tz: number, secs: number, grounded = true) => {
  for (let t = 0; t < secs; t += 1 / 60) approachVelocity(v, tx, tz, grounded, 1 / 60);
  return v;
};

describe('on-foot momentum', () => {
  it('gets up to a jog quickly but not instantly', () => {
    const v = { x: 0, z: 0 };
    approachVelocity(v, 0, 4.6, true, 1 / 60);
    expect(v.z).toBeGreaterThan(0);
    expect(v.z).toBeLessThan(1);
    run(v, 0, 4.6, 0.3);
    expect(v.z).toBeCloseTo(4.6, 2);
  });
  it('stops in about a fifth of a second', () => {
    const v = run({ x: 0, z: 4.6 }, 0, 0, 0.2);
    expect(Math.hypot(v.x, v.z)).toBeLessThan(0.2);
  });
  it('turning round brakes hard first', () => {
    const v = run({ x: 0, z: 4.6 }, 0, -4.6, 0.25);
    expect(v.z).toBeLessThan(-1);
  });
  it('in the air you keep your momentum', () => {
    const v = run({ x: 0, z: 4.6 }, 4.6, 0, 0.3, false);
    expect(v.z).toBeGreaterThan(3.5);
  });
});

import { STEP_MAX, stepUpHeight } from '../src/character/locomotionLogic';
describe('stepping up kerbs', () => {
  it('steps onto a kerb, not onto flat ground, a wall or into a hole', () => {
    expect(stepUpHeight(0.6 - 0.18, 0.6)).toBeCloseTo(0.18); // 18 cm kerb
    expect(stepUpHeight(0.6, 0.6)).toBe(0); // level
    expect(stepUpHeight(0.6 - 0.9, 0.6)).toBe(0); // too high (probe started inside it)
    expect(stepUpHeight(0.6 - STEP_MAX - 0.1, 0.6)).toBe(0);
    expect(stepUpHeight(-1, 0.6)).toBe(0);
  });
});

import { strafeHips } from '../src/character/locomotionLogic';
describe('aiming while moving', () => {
  it('turns the hips toward a sideways move, capped', () => {
    expect(strafeHips(0)).toEqual({ hips: 0, back: false });
    expect(strafeHips(Math.PI / 2).hips).toBeCloseTo(1.1);
    expect(strafeHips(-Math.PI / 2).hips).toBeCloseTo(-1.1);
    expect(strafeHips(0.5).hips).toBeCloseTo(0.5);
  });
  it('backpedals when moving backwards, hips toward the back diagonal', () => {
    const s = strafeHips(Math.PI);
    expect(s.back).toBe(true);
    expect(Math.abs(s.hips)).toBeLessThan(1e-9);
    const d = strafeHips(Math.PI - 0.6); // back-left
    expect(d.back).toBe(true);
    expect(d.hips).toBeCloseTo(-0.6);
  });
});

import { bufferedJump, coyoteJump, COYOTE_TIME, JUMP_BUFFER } from '../src/character/locomotionLogic';
describe('jump forgiveness', () => {
  it('lets you jump just after walking off an edge, not later, and not twice', () => {
    expect(coyoteJump(10.05, 10, -99, -1)).toBe(true);
    expect(coyoteJump(10 + COYOTE_TIME + 0.05, 10, -99, -2)).toBe(false);
    expect(coyoteJump(10.05, 10, 10, 6)).toBe(false); // already jumped from there
  });
  it('keeps a press made just before landing, drops old ones', () => {
    expect(bufferedJump(5.1, 5)).toBe(true);
    expect(bufferedJump(5 + JUMP_BUFFER + 0.1, 5)).toBe(false);
    expect(bufferedJump(5, -99)).toBe(false);
  });
});
