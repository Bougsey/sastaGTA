import { describe, expect, it } from 'vitest';
import { nextSegment, skidIntensity, SKID_BREAK, SKID_STEP } from '../src/fx/skidLogic';

const base = { speed: 20, slip: 0, drifting: false, rearLocked: false, decel: 0 };

describe('skid marks', () => {
  it('no marks when rolling straight, or crawling', () => {
    expect(skidIntensity(base)).toBe(0);
    expect(skidIntensity({ ...base, speed: 2, drifting: true })).toBe(0);
  });
  it('marks in slides, drifts, locked rears and limit braking', () => {
    expect(skidIntensity({ ...base, slip: 0.5 })).toBeGreaterThan(0.8);
    expect(skidIntensity({ ...base, drifting: true })).toBeGreaterThanOrEqual(0.6);
    expect(skidIntensity({ ...base, rearLocked: true })).toBeGreaterThanOrEqual(0.75);
    expect(skidIntensity({ ...base, decel: 9.5 })).toBeGreaterThan(0);
    expect(skidIntensity({ ...base, decel: 5 })).toBe(0); // normal braking: clean
    expect(skidIntensity({ ...base, slip: 0.1 })).toBe(0); // small slip angles are normal cornering
  });
  it('lays segments at a steady spacing and restarts after a gap', () => {
    expect(nextSegment(0, 0, SKID_STEP / 2, 0)).toBe('skip');
    expect(nextSegment(0, 0, SKID_STEP, 0)).toBe('lay');
    expect(nextSegment(0, 0, SKID_BREAK + 1, 0)).toBe('restart');
  });
});
