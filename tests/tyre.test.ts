import { describe, expect, it } from 'vitest';
import { copTyreChance, hitsWheel, type WheelShape } from '../src/combat/tyreLogic';

const sedan: WheelShape = { halfExtents: [0.9, 0.55, 2.2], wheelX: 0.82, wheelY: -0.18, wheelRadius: 0.36, wheelFrontZ: 1.38, wheelRearZ: -1.32 };

describe('shooting tyres', () => {
  it('low on the flank over an axle is a wheel', () => {
    expect(hitsWheel(sedan, 0.9, -0.3, 1.4)).toBe(true);
    expect(hitsWheel(sedan, -0.9, -0.2, -1.3)).toBe(true);
  });
  it('doors, roof and the gap between the wheels are not', () => {
    expect(hitsWheel(sedan, 0.9, -0.3, 0)).toBe(false);
    expect(hitsWheel(sedan, 0.9, 0.4, 1.4)).toBe(false);
    expect(hitsWheel(sedan, 0, -0.5, 1.4)).toBe(false);
  });
  it('police only go for tyres in a serious chase', () => {
    expect(copTyreChance(2)).toBe(0);
    expect(copTyreChance(3)).toBeGreaterThan(0);
    expect(copTyreChance(5)).toBeGreaterThan(copTyreChance(4));
  });
});
