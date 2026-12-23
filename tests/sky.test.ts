import { describe, expect, it } from 'vitest';
import { photoSky } from '../src/world/skyLogic';

describe('photo sky', () => {
  it('is untouched at midday, warm and thin at sunset, gone at night', () => {
    expect(photoSky(0.9, 0)).toEqual({ opacity: 1, warm: 0 });
    const dusk = photoSky(0.14, 0);
    expect(dusk.warm).toBeGreaterThan(0.95);
    expect(dusk.opacity).toBeLessThan(0.5);
    expect(photoSky(-0.2, 1).opacity).toBe(0);
  });
  it('fades steadily as the sun sinks (no jump)', () => {
    let last = photoSky(0.6, 0).opacity;
    for (let y = 0.59; y > 0; y -= 0.01) {
      const o = photoSky(y, Math.min(1, Math.max(0, (0.12 - y) / 0.25))).opacity;
      expect(o).toBeLessThanOrEqual(last + 1e-9);
      expect(last - o).toBeLessThan(0.08);
      last = o;
    }
  });
});
