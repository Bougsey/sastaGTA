import { describe, expect, it } from 'vitest';
import { garageSpot, storable, validateGarage } from '../src/world/garageLogic';
import { blockAt, generateCity, insideBuilding } from '../src/world/CityGen';

describe('safehouse garage', () => {
  const L = generateCity({ seed: 1337 });
  it('the bay is on the road in front of an enterable safehouse', () => {
    const s = garageSpot(L)!;
    expect(s).not.toBeNull();
    expect(blockAt(L, s.x, s.z)).toBeNull(); // on the road, not on a block
    expect(insideBuilding(L, s.x, s.z)).toBeNull();
    const house = L.lots.find((l) => l.kind === 'house' && l.door?.enterable)!;
    expect(Math.hypot(house.door!.x - s.x, house.door!.z - s.z)).toBeLessThan(10);
  });
  it('stores cars and bikes, not helicopters or police cars', () => {
    expect(storable('super')).toBe(true);
    expect(storable('bike')).toBe(true);
    expect(storable('heli')).toBe(false);
    expect(storable('police')).toBe(false);
    expect(storable('nope')).toBe(false);
  });
  it('validates saved data', () => {
    expect(validateGarage({ id: 'muscle', color: 0x1d3f8a })).toEqual({ id: 'muscle', color: 0x1d3f8a });
    expect(validateGarage({ id: 'heli', color: 1 })).toBeNull();
    expect(validateGarage(null)).toBeNull();
    expect(validateGarage({ id: 'sedan', color: 'red' })).toEqual({ id: 'sedan', color: 0xffffff });
  });
});
