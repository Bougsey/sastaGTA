import { describe, expect, it } from 'vitest';
import { HEEL, petMove, petName } from '../src/ai/petLogic';

describe('your dog', () => {
  it('settles right at heel distance (no endless shuffling)', () => {
    expect(petMove(HEEL + 0.01, 0, 0, null, 0, 0).speed).toBe(0);
  });
  it('sits at heel when you stand still', () => {
    const m = petMove(1, 0, 0, null, 0, 0);
    expect(m.speed).toBe(0);
    expect(m.sit).toBe(true);
  });
  it('catches up, sprinting when far behind', () => {
    const near = petMove(4, 0, 1.5, null, 4, 0);
    const far = petMove(20, 0, 4.6, null, 20, 0);
    expect(near.speed).toBeGreaterThan(0);
    expect(far.speed).toBeGreaterThan(near.speed);
    // aims for a spot HEEL metres short of you
    expect(far.tx).toBeCloseTo(20 - HEEL);
  });
  it('goes for a threat', () => {
    const m = petMove(1, 0, 0, { x: 5, z: 5 }, 0, 0);
    expect(m).toMatchObject({ tx: 5, tz: 5, sit: false });
    expect(m.speed).toBeGreaterThan(5);
  });
  it('names', () => {
    expect(petName('india')).toBe('Sheru');
    expect(petName('usa')).toBe('Buddy');
  });
});
