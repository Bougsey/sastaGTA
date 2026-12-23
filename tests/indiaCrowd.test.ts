import { openingSpots, walkAlong } from '../src/ai/crowdLogic';
import { describe, expect, it } from 'vitest';
import { generateCity, insideBuilding } from '../src/world/CityGen';
import { CITIES } from '../src/world/theme';
import { layoutParams } from '../src/world/themeHelpers';
import { packIndianLots } from '../src/world/india/density';
import { streetLife } from '../src/world/india/streetLife';
import { streetPropLayout } from '../src/world/propLayout';
import { crowdHotspots, crowdSlots, standable } from '../src/ai/crowdLogic';
import { birdStep, makeBird, type BirdThreat } from '../src/ai/birdLogic';

const calm = (): BirdThreat => ({ noise: false, noiseX: 0, noiseZ: 0, playerX: 100, playerZ: 100, playerSpeed: 0, carX: 0, carZ: 0, carSpeed: 0 });

describe('ambient crowds', () => {
  const th = CITIES.mumbai;
  const L = generateCity(layoutParams(th));
  packIndianLots(L, th);
  const life = streetLife(L, th);
  const stops = streetPropLayout(L).filter((p) => p.kind === 'busStop');
  const hs = crowdHotspots(L, th, life.spots, [{ x: L.lots[3].x, z: L.lots[3].z }], stops, [{ x: 0, z: 0 }]);

  it('hotspots at markets, stalls, bus stops, worship, the spawn and cop junctions; none in the US city', () => {
    const kinds = new Set(hs.map((h) => h.kind));
    for (const k of ['stall', 'busStop', 'worship', 'spawn', 'cop'] as const) expect(kinds.has(k)).toBe(true);
    const near = hs.filter((h) => Math.hypot(h.x - L.spawn.x, h.z - L.spawn.z) < 120).reduce((a, h) => a + h.n, 0);
    expect(near).toBeGreaterThan(60); // a crowd around the spawn
    expect(crowdHotspots(generateCity(), CITIES.sasta, [], [], [], []).length).toBe(0);
  });

  it('people stand on footpaths / the road edge, never inside buildings, never stacked', () => {
    for (const h of hs.filter((x) => x.kind !== 'cop').slice(0, 200)) {
      const s = crowdSlots(h, L, h.n, (x, z) => standable(L, x, z));
      for (const p of s) {
        expect(insideBuilding(L, p.x, p.z, 0.3)).toBe(null);
        expect(standable(L, p.x, p.z)).toBe(true);
      }
      for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) expect(Math.hypot(s[i].x - s[j].x, s[i].z - s[j].z)).toBeGreaterThanOrEqual(0.59);
      expect(crowdSlots(h, L, h.n, (x, z) => standable(L, x, z))).toEqual(s); // deterministic
    }
  });
});

describe('birds', () => {
  it('sit still until scared, then fly off and come back later', () => {
    const r = () => 0.5;
    const b = makeBird(0, 7, 0, r);
    for (let i = 0; i < 100; i++) birdStep(b, calm(), 1 / 60, r);
    expect(b.mode).toBe('perched');
    expect(birdStep(b, { ...calm(), noise: true, noiseX: 10, noiseZ: 0 }, 1 / 60, r)).toBe(true);
    expect(b.mode).toBe('flying');
    for (let i = 0; i < 60 * 8; i++) birdStep(b, calm(), 1 / 60, r);
    expect(b.mode).toBe('gone');
    for (let i = 0; i < 60 * 30; i++) birdStep(b, calm(), 1 / 60, r);
    expect(b.mode).toBe('perched');
    expect(b.y).toBe(7);
    // a running player close by scares them; walking doesn't
    const c = makeBird(0, 4, 0, r);
    birdStep(c, { ...calm(), playerX: 3, playerZ: 0, playerSpeed: 1.4 }, 1 / 60, r);
    expect(c.mode).toBe('perched');
    birdStep(c, { ...calm(), playerX: 3, playerZ: 0, playerSpeed: 6 }, 1 / 60, r);
    expect(c.mode).toBe('flying');
  });
});

describe('the street you start on', () => {
  it('has people near you on both pavements, spread out', () => {
    const s = openingSpots(12, () => 0.5);
    expect(s).toHaveLength(12);
    expect(s.filter((q) => q.side < 0)).toHaveLength(6);
    expect(s.filter((q) => q.ahead < 20).length).toBeGreaterThanOrEqual(5);
    for (let i = 2; i < s.length; i++) expect(s[i].ahead - s[i - 2].ahead).toBeGreaterThan(3); // same pavement
    expect(openingSpots(1, () => 0)).toHaveLength(1);
  });
  it('sends them along the pavement they are on, not across the block', () => {
    const b = { minX: 0, maxX: 60, minZ: 0, maxZ: 60 }, corner = [[0, 0], [60, 0], [60, 60], [0, 60]];
    for (const [x, z] of [[5, 30], [55, 30], [30, 4], [30, 57]]) for (const forward of [true, false]) {
      const w = walkAlong(b, x, z, forward), [cx, cz] = corner[w.corner];
      if (w.side === 'minX' || w.side === 'maxX') expect(cx).toBe(b[w.side]);
      else expect(cz).toBe(b[w.side]);
      // and on round the corner rather than straight back
      const [nx, nz] = corner[(w.corner + w.dir + 4) % 4];
      expect(w.side.endsWith('X') ? nx !== cx : nz !== cz).toBe(true);
    }
  });
});
