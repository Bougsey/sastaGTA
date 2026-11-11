import { describe, expect, it } from 'vitest';
import { generateCity } from '../src/world/CityGen';
import { CITIES } from '../src/world/theme';
import { layoutParams } from '../src/world/themeHelpers';
import { airportLayout, nearAirport } from '../src/world/airportLogic';
import { helipadLayout, nearHelipad } from '../src/world/helipadLogic';
import { daraviBuild, daraviSite, inDaravi } from '../src/world/india/daravi';
import { footprintsOverlap } from '../src/world/india/buildingGen';

describe('Daravi Street', () => {
  const L = generateCity(layoutParams(CITIES.mumbai));
  const site = daraviSite(L, CITIES.mumbai)!;

  it('exists only in Mayanagri', () => {
    expect(site).toBeTruthy();
    expect(daraviSite(generateCity(layoutParams(CITIES.bengaluru)), CITIES.bengaluru)).toBe(null);
    expect(daraviSite(generateCity(layoutParams(CITIES.sasta)), CITIES.sasta)).toBe(null);
    expect(inDaravi(site, (site.land.minX + site.land.maxX) / 2, (site.land.minZ + site.land.maxZ) / 2)).toBe(true);
    expect(inDaravi(site, 0, 0)).toBe(false);
    expect(inDaravi(null, 0, 0)).toBe(false);
  });

  it('is dense, keeps off the airfield and the helipad, and is a working neighbourhood', () => {
    const A = airportLayout(L);
    const pads = helipadLayout(L).filter((p) => !p.roof);
    const b = daraviBuild(L, site);
    const feet = b.pieces.filter((p) => p.foot);
    expect(feet.length).toBeGreaterThan(40);
    for (const p of feet) {
      expect(nearAirport(A, p.x, p.z, 0)).toBe(false);
      expect(nearHelipad(pads, p.x, p.z, 4)).toBe(false);
      expect(p.x - p.sx / 2).toBeGreaterThanOrEqual(site.land.minX - 1e-6);
      expect(p.x + p.sx / 2).toBeLessThanOrEqual(site.land.maxX + 1e-6);
      expect(p.z + p.sz / 2).toBeLessThanOrEqual(site.land.maxZ + 1e-6);
      expect(p.sy).toBeLessThan(9); // 1-3 storeys
    }
    for (let i = 0; i < feet.length; i++) for (let j = i + 1; j < feet.length; j++) expect(footprintsOverlap(feet[i], feet[j])).toBe(false);
    const kinds = new Set(b.spots.map((s) => s.kind));
    expect(kinds.has('play')).toBe(true);
    expect(kinds.has('workshop') || kinds.has('yard')).toBe(true);
    expect(b.pieces.some((p) => p.mat === 'tarp')).toBe(true);
    expect(daraviBuild(L, site).pieces.length).toBe(b.pieces.length); // deterministic
  });
});
