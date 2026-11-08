import { describe, expect, it } from 'vitest';
import { PROFILES, sculptBody, topAt } from '../src/vehicles/bodyShape';
import { VEHICLE_CONFIGS } from '../src/vehicles/configs';

describe('car body sculpting', () => {
  const p = PROFILES.super;
  it('the hood slopes down to the nose; the cabin area stays full height', () => {
    expect(topAt(p, 0.3, 0)).toBeCloseTo(0.3, 2);
    expect(topAt(p, 0.3, 1)).toBeLessThan(0.3 - 0.15);
    expect(topAt(PROFILES.truck, 0.75, 0)).toBeCloseTo(0.75, 3);
    // never inverted: the top stays above the bottom
    for (const s of Object.values(PROFILES)) for (let u = -1; u <= 1; u += 0.1) expect(topAt(s, 0.4, u)).toBeGreaterThan(-0.4 + 0.2);
  });
  it('sculpting keeps vertices inside the original box and welded points together', () => {
    const hx = 1, hy = 0.3, hz = 2.3;
    const pts = new Float32Array([hx, hy, hz, hx, hy, hz, -hx, -hy, -hz, 0, hy, 0, hx, 0, -hz * 0.4]);
    sculptBody(pts, hx, hy, hz, p);
    for (let i = 0; i < pts.length; i += 3) {
      expect(Math.abs(pts[i])).toBeLessThanOrEqual(hx * (1 + p.haunch) + 1e-6);
      expect(Math.abs(pts[i + 1])).toBeLessThanOrEqual(hy + 1e-6);
      expect(Math.abs(pts[i + 2])).toBeLessThanOrEqual(hz + 1e-6);
    }
    expect([pts[0], pts[1], pts[2]]).toEqual([pts[3], pts[4], pts[5]]);
    // the front top corner is rounded in and pulled down
    expect(pts[0]).toBeLessThan(hx * 0.85);
    expect(pts[1]).toBeLessThan(hy - 0.1);
    // the rear haunch bulges out a little
    expect(pts[12]).toBeGreaterThan(hx);
  });
  it('every car style has a profile', () => {
    for (const c of Object.values(VEHICLE_CONFIGS)) expect(PROFILES[c.body.style]).toBeDefined();
  });
});
