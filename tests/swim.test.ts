import { describe, expect, it } from 'vitest';
import { BREATH_MAX, breathStep, chuteClearance, drownDamage } from '../src/character/swimLogic';

describe('swimming and diving', () => {
  it('air runs down underwater and refills fast at the surface', () => {
    let b = BREATH_MAX;
    for (let i = 0; i < 60 * 5; i++) b = breathStep(b, true, 1 / 60);
    expect(b).toBeCloseTo(BREATH_MAX - 5, 1);
    for (let i = 0; i < 90; i++) b = breathStep(b, false, 1 / 60);
    expect(b).toBe(BREATH_MAX);
  });
  it('drowning only hurts with no air left and still underwater', () => {
    expect(drownDamage(3, true, 1)).toBe(0);
    expect(drownDamage(0, false, 1)).toBe(0);
    expect(drownDamage(0, true, 1)).toBeGreaterThan(0);
  });
  it('over water the parachute measures height to the surface, not the seabed', () => {
    expect(chuteClearance(14, true, 2, -0.6)).toBeCloseTo(2.6);
    expect(chuteClearance(14, false, 2, -0.6)).toBe(14);
  });
});
