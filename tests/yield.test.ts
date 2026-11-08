import { describe, expect, it } from 'vitest';
import { shouldYield, YIELD_RANGE } from '../src/ai/yieldLogic';

// a car at the origin heading +z
const y = (sx: number, sz: number, sfx = 0, sfz = 1) => shouldYield(0, 0, 0, 1, sx, sz, sfx, sfz);

describe('pulling over for sirens', () => {
  it('yields to a siren coming up behind in the same direction', () => {
    expect(y(0, -20)).toBe(true);
    expect(y(3, -10)).toBe(true); // overtaking in the next lane
  });
  it('ignores sirens ahead, far away, off to the side or on the other carriageway', () => {
    expect(y(0, 20)).toBe(false); // ahead
    expect(y(0, -(YIELD_RANGE + 5))).toBe(false); // too far
    expect(y(15, -10)).toBe(false); // a parallel street
    expect(y(0, -15, 0, -1)).toBe(false); // oncoming / heading away
    expect(y(0, -15, 1, 0)).toBe(false); // crossing traffic
  });
});
