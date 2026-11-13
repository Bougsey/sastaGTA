import { describe, expect, it } from 'vitest';
import { danceXp, MAX_TIPS, tipAmount, tipChancePerSec } from '../src/world/buskLogic';

describe('street dancing', () => {
  it('nobody tips with no crowd or while wanted', () => {
    expect(tipChancePerSec(0, 0)).toBe(0);
    expect(tipChancePerSec(5, 1)).toBe(0);
  });
  it('bigger crowds tip more often, capped', () => {
    expect(tipChancePerSec(2, 0)).toBeLessThan(tipChancePerSec(4, 0));
    expect(tipChancePerSec(50, 0)).toBe(0.7);
  });
  it('tips are small', () => {
    expect(tipAmount(0)).toBe(1);
    expect(tipAmount(0.8)).toBe(2);
    expect(tipAmount(0.99)).toBe(3);
    expect(MAX_TIPS * 3).toBeLessThanOrEqual(15);
  });
  it('xp scales with the peak crowd and caps', () => {
    expect(danceXp(1)).toBe(13);
    expect(danceXp(100)).toBe(60);
  });
});
