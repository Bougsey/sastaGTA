import { describe, expect, it } from 'vitest';
import { leashCamera, nextFilter, photoFileName, PHOTO_FILTERS, PHOTO_LEASH, zoomFov } from '../src/ui/photoLogic';

describe('photo mode', () => {
  it('cycles filters both ways and wraps', () => {
    expect(PHOTO_FILTERS[0].css).toBe('none');
    expect(nextFilter(0)).toBe(1);
    expect(nextFilter(PHOTO_FILTERS.length - 1)).toBe(0);
    expect(nextFilter(0, -1)).toBe(PHOTO_FILTERS.length - 1);
    for (const f of PHOTO_FILTERS) {
      expect(f.vignette).toBeGreaterThanOrEqual(0);
      expect(f.vignette).toBeLessThanOrEqual(1);
    }
  });

  it('keeps the camera on a leash and out of the ground', () => {
    const p = { x: 100, y: 0, z: 0 };
    leashCamera(p, 0, 0, 0);
    expect(Math.hypot(p.x, p.y, p.z)).toBeLessThanOrEqual(PHOTO_LEASH + 0.31);
    expect(p.y).toBeGreaterThanOrEqual(0.3);
    const q = { x: 3, y: 5, z: 4 };
    leashCamera(q, 0, 0, 0);
    expect(q).toEqual({ x: 3, y: 5, z: 4 }); // inside: untouched
  });

  it('zooms within a lens range', () => {
    expect(zoomFov(60, 1)).toBe(64);
    expect(zoomFov(20, -5)).toBe(15);
    expect(zoomFov(90, 10)).toBe(100);
  });

  it('names photos by date and time', () => {
    expect(photoFileName(new Date(2026, 10, 8, 9, 5, 7))).toBe('sasta-city-2026-11-08_09-05-07.png');
  });
});
