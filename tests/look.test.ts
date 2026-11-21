import { describe, expect, it } from 'vitest';
import { DEFAULT_LOOK, hex, LOOK_SHIRTS, randomLook, validateLook } from '../src/progress/lookLogic';

describe('character creator', () => {
  it('validates field by field against the palettes', () => {
    expect(validateLook(null)).toEqual(DEFAULT_LOOK);
    const l = validateLook({ body: 'woman', skin: 123, shirt: LOOK_SHIRTS[3], hairStyle: 1, longSleeves: true });
    expect(l.body).toBe('woman');
    expect(l.skin).toBe(DEFAULT_LOOK.skin);
    expect(l.shirt).toBe(LOOK_SHIRTS[3]);
    expect(l.hairStyle).toBe(1);
    expect(l.longSleeves).toBe(true);
  });
  it('random looks are valid looks', () => {
    let s = 1;
    const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 20; i++) {
      const l = randomLook(r);
      expect(validateLook(l)).toEqual(l);
    }
  });
  it('hex', () => {
    expect(hex(0x0a0b0c)).toBe('#0a0b0c');
  });
});

import { HAT_COUNT, LOOK_HAT_COLORS } from '../src/progress/lookLogic';
describe('hats and shades', () => {
  it('keeps valid accessories and drops junk', () => {
    const ok = validateLook({ ...DEFAULT_LOOK, hat: 3, hatColor: LOOK_HAT_COLORS[2], shades: true });
    expect(ok.hat).toBe(3);
    expect(ok.hatColor).toBe(LOOK_HAT_COLORS[2]);
    expect(ok.shades).toBe(true);
    const bad = validateLook({ ...DEFAULT_LOOK, hat: HAT_COUNT, hatColor: 0x123456, shades: 'yes' });
    expect(bad.hat).toBe(0);
    expect(bad.hatColor).toBe(DEFAULT_LOOK.hatColor);
    expect(bad.shades).toBe(false);
  });
  it('old saves without accessories get none', () => {
    const { hat: _h, hatColor: _c, shades: _s, ...old } = DEFAULT_LOOK;
    expect(validateLook(old).hat).toBe(0);
  });
});
