import { describe, expect, it } from 'vitest';
import { CLOSE_RANGE, CONE_RANGE, copCanSee } from '../src/ai/searchLogic';

describe('police sight cones while searching', () => {
  it('in a chase they see all round', () => {
    expect(copCanSee(0, -40, 0, false)).toBe(true); // right behind
  });
  it('searching: only ahead, or right up close', () => {
    expect(copCanSee(0, 40, 0, true)).toBe(true); // ahead
    expect(copCanSee(30, 30, 0, true)).toBe(true); // 45° off
    expect(copCanSee(40, 0, 0, true)).toBe(false); // to the side
    expect(copCanSee(0, -40, 0, true)).toBe(false); // behind
    expect(copCanSee(0, -(CLOSE_RANGE - 1), 0, true)).toBe(true); // behind but too close
    expect(copCanSee(0, CONE_RANGE + 1, 0, true)).toBe(false); // too far
  });
  it('the cone turns with the car', () => {
    expect(copCanSee(40, 0, Math.PI / 2, true)).toBe(true);
  });
});
