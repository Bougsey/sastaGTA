import { describe, expect, it } from 'vitest';
import { CITIES, cityTheme, COUNTRIES, countryOf, pickTraffic, START_CITIES } from '../src/world/theme';
import { generateCity } from '../src/world/CityGen';

describe('city themes', () => {
  it('defines three cities in two countries, each with all four district roles named', () => {
    expect(Object.keys(CITIES).sort()).toEqual(['bengaluru', 'mumbai', 'sasta']);
    for (const c of Object.values(CITIES)) {
      expect(COUNTRIES[c.country]).toBeDefined();
      expect(Object.keys(c.districts).sort()).toEqual(['downtown', 'industrial', 'suburbs', 'waterfront']);
      expect(c.signs.length).toBeGreaterThan(0);
      // every city generates
      const L = generateCity({ seed: c.seed, n: c.n, blockSize: c.blockSize, roadWidth: c.roadWidth });
      expect(L.blocks.length).toBe(c.n * c.n);
    }
    expect(countryOf('mumbai').id).toBe('india');
    expect(cityTheme('nope').id).toBe('mumbai'); // India is where the game starts
    expect(START_CITIES.every((c) => CITIES[c].country === 'india')).toBe(true);
  });
  it('India-like cities are denser, noisier and have strays; only the US-like city has guns and a base', () => {
    const us = CITIES.sasta, mum = CITIES.mumbai;
    expect(mum.roadWidth).toBeLessThan(us.roadWidth);
    expect(mum.crowd).toBeGreaterThan(us.crowd);
    expect(mum.animals.dog).toBeGreaterThan(us.animals.dog);
    expect(mum.honk).toBeGreaterThan(us.honk);
    expect(us.landmarks.gunShop && us.landmarks.militaryBase).toBe(true);
    expect(mum.landmarks.militaryBase).toBe(false);
    expect(CITIES.bengaluru.signs[0]).toBe('kn');
  });
  it('picks traffic by weight', () => {
    const counts: Record<string, number> = {};
    for (let i = 0; i < 1000; i++) {
      const id = pickTraffic(CITIES.mumbai, i / 1000);
      counts[id] = (counts[id] ?? 0) + 1;
    }
    expect(counts.auto).toBeGreaterThan(counts.sedan);
    expect(pickTraffic(CITIES.sasta, 0.9999)).toBeDefined();
  });
});
