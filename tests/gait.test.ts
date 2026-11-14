import { describe, expect, it } from 'vitest';
import { createGait, gaitStep, MAX_BANK } from '../src/character/gaitLogic';
import { computePose, newPose } from '../src/character/CharacterRig';

describe('gait lean', () => {
  it('banks into a turn when running, not when standing', () => {
    const s = createGait();
    gaitStep(s, 0, 6, 1 / 60);
    for (let i = 1; i <= 30; i++) gaitStep(s, i * 0.04, 6, 1 / 60); // turning left
    expect(s.bank).toBeGreaterThan(0.05);
    expect(s.bank).toBeLessThanOrEqual(MAX_BANK);
    const still = createGait();
    for (let i = 0; i <= 30; i++) gaitStep(still, i * 0.04, 0, 1 / 60);
    expect(Math.abs(still.bank)).toBeLessThan(1e-6);
  });
  it('leans forward pushing off, back pulling up', () => {
    const s = createGait();
    for (let i = 0; i <= 20; i++) gaitStep(s, 0, i * 0.4, 1 / 60);
    expect(s.lean).toBeGreaterThan(0);
    const t = createGait();
    for (let i = 0; i <= 20; i++) gaitStep(t, 0, 8 - i * 0.4, 1 / 60);
    expect(t.lean).toBeLessThan(0.05);
  });
});

describe('run cycle', () => {
  it('sprinting lifts the knees higher and leans the chest more than jogging', () => {
    const jog = computePose(newPose(), { phase: Math.PI / 2, speed: 4.5, aiming: false, aimPitch: 0, time: 0 });
    const jogHip = Math.min(jog.rot.hipL.x, jog.rot.hipR.x), jogSpine = jog.rot.spine.x;
    const sprint = computePose(newPose(), { phase: Math.PI / 2, speed: 8.5, aiming: false, aimPitch: 0, time: 0 });
    expect(Math.min(sprint.rot.hipL.x, sprint.rot.hipR.x)).toBeLessThan(jogHip);
    expect(sprint.rot.spine.x).toBeGreaterThan(jogSpine);
  });
});

import { armWrestleChance } from '../src/world/nightlifeLogic';
describe('pub arm-wrestling', () => {
  it('fit and sober beats hurt and drunk', () => {
    expect(armWrestleChance(1, 0)).toBeGreaterThan(armWrestleChance(0.3, 0.9));
    expect(armWrestleChance(0, 1)).toBeGreaterThanOrEqual(0.15);
    expect(armWrestleChance(1, 0)).toBeLessThanOrEqual(0.7);
  });
});
