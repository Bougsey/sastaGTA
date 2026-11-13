import { describe, expect, it } from 'vitest';
import { haggle } from '../src/world/rideLogic';

describe('haggling with the auto bhaiya', () => {
  it('usually knocks 30% off', () => {
    const h = haggle(100, 0.1, 0);
    expect(h.kind).toBe('discount');
    if (h.kind === 'discount') expect(h.fare).toBe(70);
  });
  it('sometimes meter only, sometimes no', () => {
    expect(haggle(100, 0.7, 0).kind).toBe('meter');
    expect(haggle(100, 0.95, 0).kind).toBe('refuse');
  });
  it('never free', () => {
    const h = haggle(1, 0, 0);
    if (h.kind === 'discount') expect(h.fare).toBeGreaterThanOrEqual(1);
  });
});
