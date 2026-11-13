import { describe, expect, it } from 'vitest';
import { DRAG_OUT_DELAY, DRAG_REACH, DRAG_SPEED, dragStep, jackReaction } from '../src/ai/jackLogic';

describe('carjack reactions', () => {
  it('most people run, some fight, fewer with a gun in their face', () => {
    const count = (gun: boolean, brave: boolean) => {
      let fight = 0;
      for (let k = 0; k < 100; k++) if (jackReaction(k / 100, 0.5, brave, gun, false) !== 'flee') fight++;
      return fight;
    };
    expect(count(false, false)).toBeGreaterThan(20);
    expect(count(false, false)).toBeLessThan(50);
    expect(count(true, false)).toBeLessThan(count(false, false));
    expect(count(false, true)).toBeGreaterThan(count(false, false));
  });
  it('only US fighters pull a pistol, and not when you are pointing a gun', () => {
    expect(jackReaction(0, 0.1, false, false, true)).toBe('gun');
    expect(jackReaction(0, 0.1, false, false, false)).toBe('fight');
    expect(jackReaction(0, 0.1, false, true, true)).toBe('fight');
  });
  it('dragging out needs a stopped car and someone at the door for a moment', () => {
    let t = 0;
    for (let k = 0; k < 120; k++) t = dragStep(t, 0.5, 1, 1 / 60);
    expect(t).toBeGreaterThanOrEqual(DRAG_OUT_DELAY - 1e-6);
    expect(dragStep(t, DRAG_SPEED + 1, 1, 1 / 60)).toBe(0);
    expect(dragStep(t, 0, DRAG_REACH + 0.5, 1 / 60)).toBe(0);
  });
});
