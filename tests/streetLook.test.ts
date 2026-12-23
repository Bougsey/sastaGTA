import { describe, expect, it } from 'vitest';
import { CITIES, type CityId } from '../src/world/theme';
import { generateCity, insideBuilding } from '../src/world/CityGen';
import { layoutParams } from '../src/world/themeHelpers';
import { packIndianLots } from '../src/world/india/density';
import { avenueTrees, crossedBreaker, roadScars, speedBreakers, STREET_LOOKS } from '../src/world/india/streetLook';
import { assemblyHouse, assemblyLot, plazaPier, seaArch, seaLink } from '../src/world/india/icons';
import { harborLayout } from '../src/world/harborLogic';
import { CAR_LEN, CARS, DWELL, railLine, trainAt, type TrainState } from '../src/world/india/railLogic';

const city = (id: CityId) => {
  const L = generateCity(layoutParams(CITIES[id], null));
  if (CITIES[id].country === 'india') packIndianLots(L, CITIES[id]);
  return L;
};

describe('street looks', () => {
  it('no two cities share a road, kerb or sky', () => {
    const { sasta, mumbai, bengaluru } = STREET_LOOKS;
    expect(new Set([sasta.road, mumbai.road, bengaluru.road]).size).toBe(3);
    expect(mumbai.kerb).not.toEqual(bengaluru.kerb);
    expect(sasta.kerb).toBeNull();
    expect(mumbai.haze!.amount).toBeGreaterThan(bengaluru.haze!.amount);
    expect(bengaluru.trees.chance).toBeGreaterThan(mumbai.trees.chance); // the garden city
  });
  it('speed breakers and patches only in India, on the road', () => {
    expect(speedBreakers(city('sasta'), CITIES.sasta)).toEqual([]);
    expect(roadScars(city('sasta'), CITIES.sasta)).toEqual([]);
    for (const id of ['mumbai', 'bengaluru'] as const) {
      const L = city(id);
      const b = speedBreakers(L, CITIES[id]);
      expect(b.length).toBeGreaterThan(15);
      for (const s of b) expect(L.roadCenters.some((c) => Math.abs((s.axis === 'x' ? s.z : s.x) - c) < 0.01)).toBe(true);
      for (const s of roadScars(L, CITIES[id])) {
        const onX = L.roadCenters.some((c) => Math.abs(s.z - c) + s.d / 2 <= L.roadWidth / 2 + 0.01);
        const onZ = L.roadCenters.some((c) => Math.abs(s.x - c) + s.w / 2 <= L.roadWidth / 2 + 0.01);
        expect(onX || onZ).toBe(true);
      }
    }
  });
  it('a breaker is felt once, when driven over', () => {
    const b = [{ x: 10, z: 0, axis: 'x' as const }];
    expect(crossedBreaker(b, 9.8, 1, 10.1, 1, 4.5)).toBe(true);
    expect(crossedBreaker(b, 10.1, 1, 10.4, 1, 4.5)).toBe(false);
    expect(crossedBreaker(b, 9.8, 8, 10.1, 8, 4.5)).toBe(false); // on the footpath
    expect(crossedBreaker(b, -50, 1, 60, 1, 4.5)).toBe(false); // teleport
  });
});

describe('elevated railway', () => {
  it('exists in both Indian cities, with piers clear of roads and buildings', () => {
    expect(railLine(city('sasta'), CITIES.sasta)).toBeNull();
    for (const id of ['mumbai', 'bengaluru'] as const) {
      const L = city(id);
      const r = railLine(L, CITIES[id])!;
      expect(r.piers.length).toBe(L.n * 4);
      for (const p of r.piers) {
        expect(insideBuilding(L, p.x, p.z, 0.4)).toBeFalsy();
        expect(L.roadCenters.every((c) => Math.abs(p.x - c) > L.roadWidth / 2 + 0.5 && Math.abs(p.z - c) > L.roadWidth / 2 + 0.2)).toBe(true);
      }
    }
  });
  it('trains move smoothly, stay on the line and stop at the station', () => {
    const L = city('bengaluru');
    const r = railLine(L, CITIES.bengaluru)!;
    const s: TrainState = { x: 0, dir: 1, moving: false };
    const half = (CARS * CAR_LEN) / 2;
    let prev = trainAt(r, 0, s).x, stopped = 0;
    for (let t = 0.1; t < 400; t += 0.1) {
      trainAt(r, t, s);
      expect(Math.abs(s.x - prev)).toBeLessThan(17 * 0.1 + 0.05);
      expect(s.x - half).toBeGreaterThanOrEqual(r.x0 - 0.01);
      expect(s.x + half).toBeLessThanOrEqual(r.x1 + 0.01);
      if (!s.moving && Math.abs(s.x - r.station.x) < 0.01) stopped += 0.1;
      prev = s.x;
    }
    expect(stopped).toBeGreaterThan(DWELL);
  });
});

describe('city landmarks and trees', () => {
  it('Mumbai gets the sea arch, Bengaluru the assembly house', () => {
    expect(plazaPier(CITIES.sasta, 100)).toBeNull();
    expect(plazaPier(CITIES.bengaluru, 100)).toBeNull();
    const L = city('mumbai'), H = harborLayout(L), p = plazaPier(CITIES.mumbai, H.wallZ)!;
    for (const o of H.piers) expect(Math.abs(o.x - p.x)).toBeGreaterThan(o.halfW + p.halfW + 20); // room for the boats
    // the arch stands on its plaza and you can walk through the middle
    const solid = seaArch(p).filter((s) => s.solid && s.y < 2);
    for (const s of solid) {
      expect(Math.abs(s.x - p.x) + s.sx / 2).toBeLessThan(p.halfW);
      expect(Math.abs(s.x - p.x) - s.sx / 2).toBeGreaterThan(3);
    }
    // the sea link clears the lighthouse island
    for (const s of seaLink(L, H.wallZ).filter((q) => q.y < 0)) expect(Math.hypot(s.x - H.island.x, s.z - H.island.z)).toBeGreaterThan(H.island.r + 7);
    const B = city('bengaluru'), lot = assemblyLot(B, CITIES.bengaluru)!;
    expect(lot.kind).toBe('park');
    for (const s of assemblyHouse(lot, 0.18).filter((q) => q.solid)) {
      expect(Math.abs(s.x - lot.x) + s.sx / 2).toBeLessThanOrEqual(lot.w / 2);
      expect(Math.abs(s.z - lot.z) + s.sz / 2).toBeLessThanOrEqual(lot.d / 2);
    }
  });
  it('trees line the footpaths, never the road, and Bengaluru has far more', () => {
    const count = (id: 'mumbai' | 'bengaluru') => {
      const L = city(id);
      const t = avenueTrees(L, CITIES[id], STREET_LOOKS[id], L.streetlights.map((s) => ({ x: s.x, z: s.z, r: 1 })), railLine(L, CITIES[id])!.z);
      for (const a of t) {
        expect(L.roadCenters.every((c) => Math.abs(a.x - c) > L.roadWidth / 2 + 0.3 && Math.abs(a.z - c) > L.roadWidth / 2 + 0.3)).toBe(true);
        expect(insideBuilding(L, a.x, a.z, 0.1)).toBeFalsy();
      }
      return t.length;
    };
    const m = count('mumbai'), b = count('bengaluru');
    expect(m).toBeGreaterThan(40);
    expect(b).toBeGreaterThan(m * 2);
  });
});
