import { describe, expect, it } from 'vitest';
import { EVENT_DEF, eventSite, nextEventDelay, pickRoadEvent, ROAD_EVENTS } from '../src/ai/roadEventLogic';
import { generateCity, blockAt } from '../src/world/CityGen';
import { CITIES } from '../src/world/theme';
import { layoutParams } from '../src/world/themeHelpers';
import { mulberry } from '../src/world/india/buildingGen';

describe('road events', () => {
  it('evening processions, daytime cricket, the rest any time', () => {
    const roll = (h: number) => new Set(Array.from({ length: 200 }, (_, i) => pickRoadEvent(i / 200, h)));
    expect(roll(20).has('baraat')).toBe(true);
    expect(roll(23.5).has('cricket')).toBe(false);
    expect(roll(11).has('cricket')).toBe(true);
    for (const h of [3, 11, 20]) for (const k of ['breakdown', 'argument', 'cow'] as const) expect(roll(h).has(k)).toBe(true);
    for (const k of ROAD_EVENTS) expect(EVENT_DEF[k].duration).toBeGreaterThan(30);
    expect(nextEventDelay(0.5, 1.7)).toBeLessThan(nextEventDelay(0.5, 0.4));
  });

  it('sites are on a road, mid-block, 40-90 m from the player; cricket avoids the main avenues', () => {
    const L = generateCity(layoutParams(CITIES.bengaluru));
    const r = mulberry(0.77);
    const mid = Math.floor(L.n / 2);
    for (let i = 0; i < 100; i++) {
      const kind = ROAD_EVENTS[i % ROAD_EVENTS.length];
      const s = eventSite(L, kind, 0, 0, r, [mid, mid + 1]);
      if (!s) continue;
      const d = Math.hypot(s.x, s.z);
      expect(d).toBeGreaterThanOrEqual(40);
      expect(d).toBeLessThanOrEqual(90);
      expect(blockAt(L, s.x, s.z)).toBe(null); // on the road, not a block
      if (kind === 'cricket') {
        const onRoad = (c: number) => L.roadCenters.findIndex((rc) => Math.abs(rc - c) < L.roadWidth / 2);
        const road = Math.abs(s.ax) > 0.5 ? onRoad(s.z) : onRoad(s.x);
        expect([mid, mid + 1]).not.toContain(road);
      }
    }
  });
});
