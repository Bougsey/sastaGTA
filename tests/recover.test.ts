import { describe, expect, it } from 'vitest';
import { isBeached } from '../src/vehicles/recoverLogic';

describe('beached car', () => {
  it('perched on something, wheels hanging, pushing: beached', () => {
    expect(isBeached(1, 0.2, 0.95, 0, true)).toBe(true);
  });
  it('not when driving, airborne, upside down or not trying', () => {
    expect(isBeached(4, 0.2, 0.95, 0, true)).toBe(false); // on its wheels
    expect(isBeached(0, 0.2, 0.95, -6, true)).toBe(false); // falling
    expect(isBeached(0, 0.2, -0.9, 0, true)).toBe(false); // upside down (auto-right handles it)
    expect(isBeached(0, 0.2, 0.95, 0, false)).toBe(false); // not pushing
    expect(isBeached(1, 5, 0.95, 0, true)).toBe(false); // moving
  });
});
