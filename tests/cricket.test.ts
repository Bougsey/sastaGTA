import { describe, expect, it } from 'vitest';
import { ballTime, overCash, overXp, shotFor } from '../src/world/cricketLogic';

describe('gully cricket', () => {
  it('perfect timing hits a six, good timing a four', () => {
    expect(shotFor(0.01, 0.5).runs).toBe(6);
    expect(shotFor(-0.08, 0.5).runs).toBe(4);
    expect(shotFor(0.2, 0.5).runs).toBe(1);
  });
  it('way off is a miss; early swings can be caught; leaving it can be bowled', () => {
    expect(shotFor(0.5, 0.9)).toMatchObject({ runs: 0, out: false });
    expect(shotFor(-0.5, 0.1).out).toBe(true);
    expect(shotFor(null, 0.1).out).toBe(true);
    expect(shotFor(null, 0.9).out).toBe(false);
  });
  it('deliveries take about a second', () => {
    expect(ballTime(0)).toBeGreaterThan(0.6);
    expect(ballTime(1)).toBeLessThan(1.5);
  });
  it('rewards', () => {
    expect(overXp(0)).toBe(0);
    expect(overXp(36)).toBeGreaterThan(overXp(23) + 60);
    expect(overCash(30)).toBeGreaterThan(overCash(12));
  });
});
