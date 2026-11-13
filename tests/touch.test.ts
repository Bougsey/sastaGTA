import { describe, expect, it } from 'vitest';
import { STICK_DEAD, stickVector } from '../src/ui/touchLogic';

describe('virtual stick', () => {
  it('up on screen is forward', () => {
    const v = stickVector(0, -50, 50);
    expect(v.y).toBeCloseTo(1);
    expect(v.x).toBeCloseTo(0);
  });
  it('clamps to the rim and keeps direction', () => {
    const v = stickVector(200, 0, 50);
    expect(v.x).toBeCloseTo(1);
    expect(v.px).toBeCloseTo(50);
  });
  it('dead zone in the middle', () => {
    expect(stickVector(50 * STICK_DEAD * 0.5, 0, 50)).toMatchObject({ x: 0, y: 0 });
  });
});
