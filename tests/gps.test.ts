import { describe, expect, it } from 'vitest';
import { advanceRoute, distToRoute, distToSegment, formatDist, nextTurn, OFF_ROUTE, remaining, turnText, writeRibbon } from '../src/gps/gpsLogic';
import { cityAt, countryAt, tripInfo, visaStatus, WORLD_CITIES, WORLD_COUNTRIES, worldRoutes } from '../src/gps/worldMapLogic';
import { createTravel, FERRY_PRICE, FLIGHT_DOMESTIC, FLIGHT_INTERNATIONAL, grantAllVisas } from '../src/world/travelLogic';
import { CITIES, type CityId } from '../src/world/theme';

// x east, z south. Player at the origin heading east, then the route turns south (a right turn).
const route = () => [{ x: 0, z: 0 }, { x: 100, z: 0 }, { x: 100, z: 200 }, { x: 300, z: 200 }, { x: 305, z: 204 }];

describe('gps guidance', () => {
  it('finds the next turn and its distance (east then south = right; south then east = left)', () => {
    expect(nextTurn(route())).toEqual({ dir: 'right', dist: 100 });
    const r = route();
    r.shift();
    r[0] = { x: 100, z: 50 };
    expect(nextTurn(r)).toEqual({ dir: 'left', dist: 150 });
    expect(turnText({ dir: 'left', dist: 150 })).toBe('Turn left in 150 m');
  });

  it('ignores corners that carry straight on and the last short hop to the waypoint', () => {
    const r = [{ x: 0, z: 0 }, { x: 100, z: 0 }, { x: 200, z: 0 }, { x: 205, z: 6 }];
    const h = nextTurn(r);
    expect(h.dir).toBe('arrive');
    expect(h.dist).toBeCloseTo(remaining(r), 5);
    expect(nextTurn([{ x: 0, z: 0 }, { x: 50, z: 0 }, { x: -40, z: 0 }, { x: -40, z: 90 }]).dir).toBe('uturn');
  });

  it('drops corners as you pass them and follows the player', () => {
    const r = route();
    expect(advanceRoute(r, 50, 1)).toBe(false);
    expect(r[0]).toEqual({ x: 50, z: 1 });
    expect(advanceRoute(r, 96, 0)).toBe(true); // reached the first corner
    expect(r.length).toBe(4);
    expect(r[1]).toEqual({ x: 100, z: 200 });
    // cutting a corner: already on the next leg
    const r2 = route();
    expect(advanceRoute(r2, 101, 40)).toBe(true);
  });

  it('measures how far off the route you are', () => {
    expect(distToSegment(5, 10, { x: 0, z: 0 }, { x: 10, z: 0 })).toBe(10);
    const r = route();
    expect(distToRoute(r, 100, 100)).toBe(0);
    expect(distToRoute(r, 160, 100)).toBeGreaterThan(OFF_ROUTE);
    expect(distToRoute([{ x: 0, z: 0 }, { x: 500, z: 0 }], 0, 300)).toBe(0); // no corners: nothing to leave
  });

  it('formats distances and writes ribbon quads without overflowing', () => {
    expect(formatDist(1234)).toBe('1.2 km');
    expect(formatDist(347)).toBe('350 m');
    expect(formatDist(2)).toBe('10 m');
    const pos = new Float32Array(6 * 3 * 3);
    expect(writeRibbon(route(), 0, 2, 0.1, pos)).toBe(18); // capped at three legs
    // first leg runs along x: the quad is 2 m wide in z, at height 0.1
    expect(pos[1]).toBeCloseTo(0.1);
    expect(Math.abs(pos[2] - pos[5])).toBeCloseTo(2);
    expect(writeRibbon(route(), 1, 2, 0.1, new Float32Array(600))).toBe(18);
  });
});

describe('world map', () => {
  it('every city is on its own country and clickable', () => {
    for (const id of Object.keys(CITIES) as CityId[]) {
      const p = WORLD_CITIES[id];
      expect(cityAt(p.x + 3, p.y - 3)).toBe(id);
      // coastal cities sit on the shoreline: allow a small inset toward the label
      const c = WORLD_COUNTRIES[CITIES[id].country];
      const ix = p.x + Math.sign(c.label.x - p.x) * 12, iy = p.y + Math.sign(c.label.y - p.y) * 12;
      expect(countryAt(ix, iy)).toBe(CITIES[id].country);
    }
    expect(cityAt(500, 300)).toBeNull();
    expect(countryAt(500, 300)).toBeNull();
  });

  it('lists flights between every pair and the one ferry', () => {
    const r = worldRoutes();
    expect(r.filter((x) => x.mode === 'flight').length).toBe(3);
    const ferry = r.filter((x) => x.mode === 'ferry');
    expect(ferry.length).toBe(1);
    expect(ferry[0].price).toBe(FERRY_PRICE);
    expect(r.find((x) => x.mode === 'flight' && x.a === 'mumbai' && x.b === 'bengaluru')?.price).toBe(FLIGHT_DOMESTIC);
  });

  it('trip info: price, ferry and visa status', () => {
    const t = createTravel('usa');
    const i = tripInfo(t, 'sasta', 'mumbai');
    expect(i.flight).toBe(FLIGHT_INTERNATIONAL);
    expect(i.ferry).toBe(FERRY_PRICE);
    expect(i.visa).toBe('needed');
    expect(i.papersOk).toBe(false);
    grantAllVisas(t);
    expect(tripInfo(t, 'sasta', 'bengaluru')).toMatchObject({ ferry: null, visa: 'valid', papersOk: true });
    expect(visaStatus(t, 'usa')).toBe('home');
    t.day = 99;
    expect(visaStatus(t, 'india')).toBe('expired');
    expect(tripInfo(t, 'sasta', 'sasta')).toMatchObject({ flight: null, ferry: null });
  });
});
