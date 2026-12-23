import { describe, expect, it } from 'vitest';
import { NEAR_HOLD, NEAR_RANGE, pickNear, pickBody } from '../src/ai/pedLodLogic';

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

describe('bodies on High', () => {
  const slot = (active: boolean, female: boolean | null) => ({ active, visual: female === null ? null : { female } });
  it('keeps a body that fits, borrows from an unused slot, else asks for a new one', () => {
    const s = [slot(true, false), slot(true, true), slot(false, true), slot(false, null)];
    expect(pickBody(0, s, false)).toBe(0);
    expect(pickBody(0, s, true)).toBe(2); // never slot 1: someone is using it
    expect(pickBody(1, s, false)).toBe(-1);
    expect(pickBody(3, s, true)).toBe(2);
  });
});
