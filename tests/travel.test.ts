import { describe, expect, it } from 'vitest';
import {
  advanceDay, AMNESTY_FINE, buyVisa, canBoard, completeTrip, createTravel, ferryPartner, FLIGHT_DOMESTIC, FLIGHT_INTERNATIONAL, FERRY_PRICE,
  formatMoney, hasValidVisa, payAmnesty, routesFrom, ticketPrice, toLocal, validateTravel, visaDaysLeft, visaNeeded, VISA_DAYS, VISA_PRICE,
} from '../src/world/travelLogic';
import { airportLayout, atOpenSea, boxesOverlap, ferryLayout, inBox, nearAirport } from '../src/world/airportLogic';
import { CITIES } from '../src/world/theme';
import { cityFeatures, districtName, layoutParams } from '../src/world/themeHelpers';
import { generateCity } from '../src/world/CityGen';
import { harborLayout, CITY_MARGIN, onPier } from '../src/world/harborLogic';
import { helipadLayout, nearHelipad } from '../src/world/helipadLogic';
import { garageLayout, nearGarage } from '../src/world/resprayLogic';
import { inStuntPark, stuntParkLayout } from '../src/world/stuntParkLogic';
import { inRampCorridor, rampLayout } from '../src/world/Ramps';
import { resolveVehicleId } from '../src/vehicles/resolveVehicle';
import { VEHICLE_CONFIGS } from '../src/vehicles/configs';
import { buildMissions } from '../src/missions/missionLogic';

const rich = 1e6;
const check = (from: 'sasta' | 'mumbai' | 'bengaluru', to: 'sasta' | 'mumbai' | 'bengaluru', extra: Partial<{ stars: number; money: number; mode: 'flight' | 'ferry' }> = {}) =>
  ({ from, to, mode: extra.mode ?? 'flight', stars: extra.stars ?? 0, money: extra.money ?? rich }) as const;

describe('travel: tickets and routes', () => {
  it('flies between every city; domestic is cheaper; the ferry links the two coastal cities only', () => {
    expect(routesFrom('sasta', 'flight').map((r) => r.to).sort()).toEqual(['bengaluru', 'mumbai']);
    expect(ticketPrice('mumbai', 'bengaluru', 'flight')).toBe(FLIGHT_DOMESTIC);
    expect(ticketPrice('sasta', 'mumbai', 'flight')).toBe(FLIGHT_INTERNATIONAL);
    expect(FLIGHT_DOMESTIC).toBeLessThan(FLIGHT_INTERNATIONAL);
    expect(ferryPartner('sasta')).toBe('mumbai');
    expect(ferryPartner('mumbai')).toBe('sasta');
    expect(ferryPartner('bengaluru')).toBeNull();
    expect(routesFrom('bengaluru', 'ferry')).toEqual([]);
    expect(FERRY_PRICE).toBeLessThan(FLIGHT_INTERNATIONAL);
  });
  it('converts prices to the destination currency', () => {
    expect(toLocal(100, 'usa')).toBe(100);
    expect(toLocal(100, 'india')).toBe(8000);
    expect(formatMoney(420, 'india')).toBe('₹33,600');
    expect(formatMoney(1250, 'usa')).toBe('$1,250');
  });
});

describe('travel: passport and visas', () => {
  it('needs a visa abroad, not at home; buying one lasts VISA_DAYS in-game days', () => {
    const t = createTravel('usa');
    expect(visaNeeded(t, 'usa')).toBe(false);
    expect(visaNeeded(t, 'india')).toBe(true);
    expect(canBoard(t, check('sasta', 'mumbai'))).toBe('noVisa');
    expect(buyVisa(t, 'india', 10).result).toBe('broke');
    const r = buyVisa(t, 'india', VISA_PRICE);
    expect(r).toEqual({ result: 'ok', cost: VISA_PRICE });
    expect(hasValidVisa(t, 'india')).toBe(true);
    expect(visaDaysLeft(t, 'india')).toBe(VISA_DAYS);
    expect(buyVisa(t, 'india', rich).result).toBe('stillValid');
    expect(buyVisa(t, 'usa', rich).result).toBe('notNeeded');
    expect(canBoard(t, check('sasta', 'mumbai'))).toBe('ok');
  });
  it('expires at midnight after VISA_DAYS days, and is refused when expired', () => {
    const t = createTravel('usa');
    buyVisa(t, 'india', rich);
    let tod = 12;
    for (let k = 0; k < VISA_DAYS; k++) {
      t.day = advanceDay(t.day, tod, 23.9);
      t.day = advanceDay(t.day, 23.9, 0.1); // past midnight
      tod = 0.1;
    }
    expect(Math.floor(t.day)).toBe(VISA_DAYS);
    expect(hasValidVisa(t, 'india')).toBe(false);
    expect(canBoard(t, check('sasta', 'bengaluru'))).toBe('visaExpired');
    // renewable again
    expect(buyVisa(t, 'india', rich).result).toBe('ok');
    expect(canBoard(t, check('sasta', 'bengaluru'))).toBe('ok');
  });
  it('advanceDay only bumps on a midnight wrap', () => {
    expect(advanceDay(3.5, 12, 13)).toBeCloseTo(3 + 13 / 24);
    expect(advanceDay(3.99, 23.9, 0.2)).toBeCloseTo(4 + 0.2 / 24);
  });
  it('domestic flights need no visa once you are in the country legally', () => {
    const t = createTravel('usa');
    t.visas.india = 10;
    expect(canBoard(t, check('mumbai', 'bengaluru'))).toBe('ok');
    expect(canBoard(t, check('mumbai', 'sasta'))).toBe('ok'); // flying home: no visa
  });
});

describe('travel: security, cash and smuggling', () => {
  it('refuses wanted players, broke players and nonsense routes', () => {
    const t = createTravel('usa');
    t.visas.india = 99;
    expect(canBoard(t, check('sasta', 'mumbai', { stars: 1 }))).toBe('wanted');
    expect(canBoard(t, check('sasta', 'mumbai', { money: FLIGHT_INTERNATIONAL - 1 }))).toBe('broke');
    expect(canBoard(t, check('sasta', 'sasta'))).toBe('sameCity');
    expect(canBoard(t, check('bengaluru', 'sasta', { mode: 'ferry' }))).toBe('noRoute');
    expect(canBoard(t, check('sasta', 'mumbai', { mode: 'ferry' }))).toBe('ok');
  });
  it('sneaking in by boat sets "no papers"; airports refuse it until the fine is paid or you leave', () => {
    const t = createTravel('usa');
    completeTrip(t, 'sasta', 'mumbai', 'boat');
    expect(t.illegal.india).toBe(true);
    expect(t.visited).toContain('mumbai');
    t.visas.india = 99; // even with a visa: no entry stamp
    expect(canBoard(t, check('mumbai', 'bengaluru'))).toBe('illegal');
    expect(payAmnesty(t, 'india', AMNESTY_FINE - 1)).toBe('broke');
    expect(payAmnesty(t, 'india', AMNESTY_FINE)).toBe('ok');
    expect(canBoard(t, check('mumbai', 'bengaluru'))).toBe('ok');
    // leaving the country clears it too
    completeTrip(t, 'sasta', 'mumbai', 'boat');
    completeTrip(t, 'mumbai', 'sasta', 'boat');
    expect(t.illegal.india).toBeUndefined();
    expect(t.illegal.usa).toBeUndefined(); // home country: never illegal
    expect(t.trips).toBe(3);
  });
  it('legal arrivals never set the flag', () => {
    const t = createTravel('usa');
    completeTrip(t, 'sasta', 'mumbai', 'airport');
    completeTrip(t, 'mumbai', 'sasta', 'ferry');
    expect(t.illegal).toEqual({});
  });
  it('validates untrusted save data', () => {
    expect(validateTravel(null)).toEqual(createTravel());
    const v = validateTravel({ home: 'mars', visas: { india: 7, mars: 3, usa: 'x' }, illegal: { india: true, usa: 'yes' }, day: -4, trips: 2.7, visited: ['mumbai', 'nope'] });
    expect(v.home).toBe('india'); // new games are at home in India
    expect(validateTravel(null, 'sasta').home).toBe('usa'); // old US saves with no passport keep theirs
    expect(v.visas).toEqual({ india: 7 });
    expect(v.illegal).toEqual({ india: true });
    expect(v.day).toBe(0);
    expect(v.trips).toBe(2);
    expect(v.visited).toEqual(['mumbai']);
  });
  it('open sea is near the bay edge', () => {
    expect(atOpenSea(700, 680)).toBe(true);
    expect(atOpenSea(700, 500)).toBe(false);
  });
});

describe('theme-driven generation and airport placement', () => {
  for (const theme of Object.values(CITIES)) {
    it(`${theme.name}: generates from its theme, and the airport/ferry don't overlap other margin features`, () => {
      const L = generateCity(layoutParams(theme));
      expect(L.n).toBe(theme.n);
      expect(L.roadWidth).toBe(theme.roadWidth);
      expect(L.blockSize).toBe(theme.blockSize);
      const A = airportLayout(L);
      // inside the margin, east of the city, north of the seawall
      expect(A.area.minX).toBeGreaterThan(L.half);
      expect(A.area.maxX).toBeLessThan(L.half + CITY_MARGIN);
      expect(A.area.maxZ).toBeLessThan(L.half + 10);
      expect(A.runway.z1 - A.runway.z0).toBeGreaterThan(150);
      // keep clear of the stunt park, ramps, helipads and respray garages
      const park = stuntParkLayout(L);
      expect(boxesOverlap(A.area, park)).toBe(false);
      const ramps = rampLayout(L), pads = helipadLayout(L), garages = garageLayout(L);
      for (let x = A.area.minX; x <= A.area.maxX; x += 2) {
        for (let z = A.area.minZ; z <= A.area.maxZ; z += 2) {
          expect(inRampCorridor(x, z, ramps, 70, 90, 0)).toBe(false);
          expect(nearHelipad(pads, x, z, 2)).toBe(false);
          expect(nearGarage(garages, x, z, 0)).toBe(false);
          expect(inStuntPark(park, x, z, 0)).toBe(false);
        }
      }
      // desks + arrival are inside the walk-through hall, landside of passport control
      for (const d of [A.checkIn, A.consulate, A.arrival]) {
        expect(inBox(A.terminal, d.x, d.z)).toBe(true);
        expect(d.x).toBeLessThan(A.security.x - 1);
        expect(d.x).toBeGreaterThan(A.entrance.x + 1);
      }
      // doors and passport control are on the hall's walls / inside it; the stairs are by the plane
      expect(A.entrance.z - A.entrance.halfW).toBeGreaterThan(A.terminal.minZ);
      expect(A.gate.z + A.gate.halfW).toBeLessThan(A.terminal.maxZ);
      expect(A.security.x).toBeGreaterThan(A.terminal.minX);
      expect(A.security.x).toBeLessThan(A.terminal.maxX);
      expect(nearAirport(A, A.stairs.x, A.stairs.z, 0)).toBe(true);
      expect(A.stairs.x).toBeLessThan(A.runway.x - 2);
      // the airside field lies beyond the margin, fenced, with a long runway, taxiway, hangars and stands
      expect(A.field.minX).toBeGreaterThanOrEqual(L.half + CITY_MARGIN);
      expect(A.runway.z1 - A.runway.z0).toBeGreaterThan(280);
      expect(A.runway.x - A.runway.halfW).toBeGreaterThan(A.taxiway.x + A.taxiway.halfW);
      expect(A.runway.x + A.runway.halfW).toBeLessThan(A.field.maxX);
      expect(A.stands.length).toBeGreaterThanOrEqual(1);
      expect(A.hangars.length).toBeGreaterThanOrEqual(2);
      for (const hg of A.hangars) expect(boxesOverlap(hg, { minX: A.taxiway.x - A.taxiway.halfW, maxX: A.field.maxX, minZ: A.field.minZ, maxZ: A.field.maxZ })).toBe(false);
      for (const s of [A.plane, ...A.stands, A.lightPlane]) expect(inBox(A.apron, s.x, s.z)).toBe(true);
      expect(boxesOverlap(A.parking, A.terminal)).toBe(false);
      expect(inBox(A.area, A.parking.maxX - 1, A.parking.maxZ - 1, 0)).toBe(true);
      expect(nearAirport(A, A.runway.x, A.runway.z0 + 5, 0)).toBe(true);
      // canopy columns stay off the ring road (the city's outer road ends at x = half)
      expect(A.canopyX).toBeGreaterThan(L.half + 0.5);
      // no road lot or building in the airfield
      for (const l of L.lots) expect(inBox(A.area, l.x, l.z, -1)).toBe(false);
      // the ferry terminal: on the promenade, ship off the pier end (not on a pier)
      const H = harborLayout(L);
      const F = ferryLayout(L, H.piers)!;
      expect(F.kiosk.minZ).toBeGreaterThan(L.half);
      expect(F.kiosk.maxZ).toBeLessThan(H.wallZ);
      expect(onPier(H, F.kiosk.minX, (F.kiosk.minZ + F.kiosk.maxZ) / 2)).toBeNull();
      expect(F.ship.z - F.ship.beam / 2).toBeGreaterThan(H.piers[H.piers.length - 1].z1);
      expect(boxesOverlap(A.area, F.kiosk)).toBe(false);
    });
  }
  it('gates city-specific systems by theme', () => {
    expect(cityFeatures(CITIES.sasta)).toEqual({ stuntPark: true, ferry: true, airport: true });
    expect(cityFeatures(CITIES.mumbai).stuntPark).toBe(false);
    expect(cityFeatures(CITIES.bengaluru).ferry).toBe(false);
  });
  it('?size=N overrides the grid only within 5..15', () => {
    expect(layoutParams(CITIES.mumbai, 7).n).toBe(7);
    expect(layoutParams(CITIES.mumbai, 40).n).toBe(CITIES.mumbai.n);
    expect(layoutParams(CITIES.mumbai, null).seed).toBe(CITIES.mumbai.seed);
  });
  it('names districts from the theme (HUD, map, job briefings)', () => {
    expect(districtName(CITIES.sasta, 'industrial')).toBe('Ironworks');
    expect(districtName(CITIES.mumbai, 'waterfront')).toBe('Sea Face');
    const L = generateCity(layoutParams(CITIES.mumbai));
    const m = buildMissions(L, undefined, { industrial: 'Dharavi-pada', waterfront: 'Sea Face' }).find((d) => d.id === 'delivery')!;
    expect(m.brief).toContain('Dharavi-pada');
    expect(m.brief).not.toContain('Ironworks');
  });
});

describe('traffic id resolver', () => {
  it('keeps existing ids and maps the India pack ids to the closest existing config', () => {
    expect(resolveVehicleId('sedan', VEHICLE_CONFIGS)).toBe('sedan');
    const fake = { sedan: 1, bike: 1, truck: 1 };
    expect(resolveVehicleId('auto', fake)).toBe('bike');
    expect(resolveVehicleId('scooter', fake)).toBe('bike');
    expect(resolveVehicleId('taxi', fake)).toBe('sedan');
    expect(resolveVehicleId('hatch', fake)).toBe('sedan');
    expect(resolveVehicleId('bus', fake)).toBe('truck');
    expect(resolveVehicleId('hovercraft', fake)).toBe('sedan');
    // once the real config exists it wins
    expect(resolveVehicleId('auto', { ...fake, auto: 1 })).toBe('auto');
    // every theme's mix resolves to a real config
    for (const c of Object.values(CITIES)) for (const id of Object.keys(c.traffic)) expect(VEHICLE_CONFIGS[resolveVehicleId(id, VEHICLE_CONFIGS)]).toBeDefined();
  });
});

import { airportLayout as _airport, nearAirport as _nearAirport } from '../src/world/airportLogic';
import { inBase as _inBase, militaryBaseLayout as _base } from '../src/world/militaryBaseLogic';
import { generateCity as _gen } from '../src/world/CityGen';

describe('east strip: airport vs. army base (merged branches)', () => {
  it('the army base and the airport never overlap in the US city', () => {
    const L = _gen({ seed: 1337 });
    const A = _airport(L), B = _base(L);
    // sample the base area; no point may be within the airport
    let hits = 0;
    for (let x = -600; x <= 600; x += 4) for (let z = -600; z <= 600; z += 4) {
      if (_inBase(B, x, z) && _nearAirport(A, x, z, 0)) hits++;
    }
    expect(hits).toBe(0);
  });
});
