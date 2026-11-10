import { describe, expect, it } from 'vitest';
import { VEHICLE_CONFIGS } from '../src/vehicles/configs';
import { BUS_BOARDS, busBoardLang, busScheme, LIVERY, liveryFor, POLICE_DECAL, policeCarFor } from '../src/vehicles/liveries';
import { CITIES, pickTraffic } from '../src/world/theme';
import { storable } from '../src/world/garageLogic';

const inRange = (s: string, lo: number, hi: number) => [...s].every((ch) => ch === ' ' || (ch.codePointAt(0)! >= lo && ch.codePointAt(0)! <= hi));

describe('India kit: police and buses', () => {
  it('police in the Indian cities drive the white jeep with the local decal; the US keeps its cruiser', () => {
    expect(policeCarFor('sasta')).toBe('police');
    for (const [city, lang] of [['mumbai', 'mr'], ['bengaluru', 'kn']] as const) {
      const cfg = VEHICLE_CONFIGS[policeCarFor(city)];
      expect(cfg).toBeTruthy();
      expect(cfg.body.style).toBe('police'); // same AI, wanted, mission and garage rules
      expect(cfg.body.jeep).toBe(lang);
      expect(storable(cfg.id)).toBe(false);
      expect(cfg.halfExtents[1]).toBeGreaterThan(VEHICLE_CONFIGS.police.halfExtents[1]); // taller SUV
    }
    expect(inRange(POLICE_DECAL.mr.text, 0x0900, 0x097f)).toBe(true);
    expect(inRange(POLICE_DECAL.kn.text, 0x0c80, 0x0cff)).toBe(true);
  });

  it('buses are city-specific: red single and double-deckers in Mayanagri, a blue/green/AC fleet in Udyana Nagara', () => {
    const mixM = new Set(Array.from({ length: 400 }, (_, i) => pickTraffic(CITIES.mumbai, i / 400)));
    const mixB = new Set(Array.from({ length: 400 }, (_, i) => pickTraffic(CITIES.bengaluru, i / 400)));
    expect(mixM.has('bus') && mixM.has('busDD')).toBe(true);
    expect(mixB.has('busKa') && !mixB.has('bus') && !mixB.has('busDD')).toBe(true);
    expect(VEHICLE_CONFIGS.busDD.halfExtents[1]).toBeGreaterThan(VEHICLE_CONFIGS.bus.halfExtents[1] * 1.3);
    expect(VEHICLE_CONFIGS.busDD.body.bus).toBe('mh-double');
    expect(liveryFor('busDD', 'mumbai', 0.3)).toBe(LIVERY.busRed);
    const ka = new Set(Array.from({ length: 20 }, (_, i) => liveryFor('busKa', 'bengaluru', i / 20)));
    expect(ka).toEqual(new Set([LIVERY.busBlue, LIVERY.busGreen, LIVERY.busAc]));
    expect(busScheme(LIVERY.busAc).upper).toBe(LIVERY.busAc);
    expect(busBoardLang('busKa', LIVERY.busGreen)).toBe('kn');
    expect(busBoardLang('bus', LIVERY.busRed)).toBe('mr');
    for (const s of BUS_BOARDS.mr.stops) expect(inRange(s, 0x0900, 0x097f)).toBe(true);
    for (const s of BUS_BOARDS.kn.stops) expect(inRange(s, 0x0c80, 0x0cff)).toBe(true);
    // invented operators only
    expect(BUS_BOARDS.mr.operator).toMatch(/Mayanagri/);
    expect(BUS_BOARDS.kn.operator).toMatch(/Udyana/);
  });
});
