import { describe, expect, it } from 'vitest';
import { NEAR_HOLD, NEAR_RANGE, pickNear } from '../src/ai/pedLodLogic';

describe('near-camera ped models', () => {
  it('picks the closest k within range', () => {
    const out: number[] = [];
    const n = pickNear([10, 3, Infinity, 50, 7], [false, false, false, false, false], 5, 2, out);
    expect(out.slice(0, n)).toEqual([1, 4]);
  });
  it('ignores people out of range', () => {
    const out: number[] = [];
    expect(pickNear([NEAR_RANGE + 1, Infinity], [false, false], 2, 3, out)).toBe(0);
  });
  it('a holder keeps its model against someone only slightly closer (no flicker)', () => {
    const out: number[] = [];
    const n = pickNear([12, 12 - NEAR_HOLD + 1], [true, false], 2, 1, out);
    expect(out.slice(0, n)).toEqual([0]);
  });
});
