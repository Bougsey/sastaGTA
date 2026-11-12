import { describe, expect, it } from 'vitest';
import { canHail, canRent, fare, isHailable, MIN_TRIP, pickDestination, rentalFor } from '../src/world/rideLogic';
import { VEHICLE_CONFIGS } from '../src/vehicles/configs';

describe('passenger rides', () => {
  it('only cabs and autos can be hailed, and they all exist', () => {
    expect(isHailable('auto')).toBe(true);
    expect(isHailable('cab')).toBe(true);
    expect(isHailable('sedan')).toBe(false);
    for (const id of ['taxi', 'auto', 'cab']) expect(VEHICLE_CONFIGS[id]).toBeDefined();
  });
  it('fares grow with distance, autos are cheapest', () => {
    expect(fare('cab', 3000)).toBeGreaterThan(fare('cab', 500));
    expect(fare('auto', 2000)).toBeLessThanOrEqual(fare('taxi', 2000));
    expect(Number.isInteger(fare('taxi', 1234))).toBe(true);
  });
  it('refuses short trips and broke passengers', () => {
    expect(canHail('auto', MIN_TRIP - 1, 999)).toEqual({ ok: false, reason: 'short' });
    expect(canHail('cab', 3000, 0)).toEqual({ ok: false, reason: 'money' });
    expect(canHail('auto', 1000, 50).ok).toBe(true);
  });
  it('picks a far destination without a waypoint', () => {
    const pts = Array.from({ length: 50 }, (_, i) => ({ x: (i % 10) * 100, z: Math.floor(i / 10) * 100 }));
    const d = pickDestination(pts, 0, 0, 3.7);
    expect(Math.hypot(d.x, d.z)).toBeGreaterThan(300);
  });
});

describe('rentals', () => {
  it('scooters in India, bikes in Sasta City; no rental while wanted', () => {
    expect(rentalFor('mumbai').vehicle).toBe('scooter');
    expect(rentalFor('sasta').vehicle).toBe('bike');
    const r = rentalFor('bengaluru');
    expect(canRent(r, 100, 0)).toBe('ok');
    expect(canRent(r, 100, 2)).toBe('wanted');
    expect(canRent(r, 0, 0)).toBe('money');
  });
});
