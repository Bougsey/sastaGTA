import { describe, expect, it } from 'vitest';
import { FLASH_TIME, flashAt, strikeChance, thunderFor } from '../src/world/stormLogic';

describe('thunderstorms', () => {
  it('a strike flickers twice and fades', () => {
    expect(flashAt(-0.1)).toBe(0);
    expect(flashAt(0.03)).toBeGreaterThan(0.9);
    expect(flashAt(0.1)).toBeLessThan(flashAt(0.17));
    expect(flashAt(FLASH_TIME + 0.01)).toBe(0);
  });
  it('only in heavy rain', () => {
    expect(strikeChance(0.3, 1)).toBe(0);
    expect(strikeChance(1, 1)).toBeGreaterThan(strikeChance(0.7, 1));
  });
  it('far strikes: later, quieter thunder', () => {
    expect(thunderFor(1).delay).toBeGreaterThan(thunderFor(0).delay);
    expect(thunderFor(1).gain).toBeLessThan(thunderFor(0).gain);
  });
});
