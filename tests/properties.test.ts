import { describe, expect, it } from 'vitest';
import { generateCity, insideBuilding } from '../src/world/CityGen';
import { layoutParams } from '../src/world/themeHelpers';
import { CITIES, type CityId } from '../src/world/theme';
import { harborLayout } from '../src/world/harborLogic';
import { garageSpot } from '../src/world/garageLogic';
import { tallestTower } from '../src/world/helipadLogic';
import {
  PROPERTY_CATALOGUE, SAFEHOUSE_ID, canBuy, cityEntry, createProperties, freeSlot, isOwned, migrateLegacyGarage, nearestSite,
  ownedIds, placeProperties, propertiesFor, propertyDef, slotKindFor, slotTotals, starterProperty, storeOf, validateProperties,
} from '../src/world/propertyLogic';

const cities = Object.keys(CITIES) as CityId[];

describe('property catalogue', () => {
  it('every city has 3–5 purchasable properties, level-gated and priced in ascending order', () => {
    for (const c of cities) {
      const list = PROPERTY_CATALOGUE[c];
      expect(list.length).toBeGreaterThanOrEqual(3);
      expect(list.length).toBeLessThanOrEqual(5);
      for (let i = 1; i < list.length; i++) {
        expect(list[i].level).toBeGreaterThanOrEqual(list[i - 1].level);
        expect(list[i].price).toBeGreaterThan(list[i - 1].price);
      }
      // a rooftop helipad (penthouse) and a garage with 2+ slots in every city
      expect(list.some((p) => p.slots.heli > 0)).toBe(true);
      expect(list.some((p) => p.slots.garage >= 2)).toBe(true);
      // exactly one starter (the "give me a house" cheat)
      expect(list.filter((p) => p.starter)).toHaveLength(1);
      expect(starterProperty(c).level).toBe(2);
      // ids are unique across the world
    }
    const ids = cities.flatMap((c) => propertiesFor(c).map((p) => `${c}:${p.id}`));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('the US city has the four the brief asks for', () => {
    const [apt, house, pent, villa] = PROPERTY_CATALOGUE.sasta;
    expect([apt.level, house.level, pent.level, villa.level]).toEqual([2, 5, 10, 15]);
    expect(house.slots.garage).toBe(2);
    expect(pent.slots.heli).toBe(1);
    expect(villa.slots.dock).toBe(1);
  });

  it('the free safehouse is always owned and has one garage slot', () => {
    const s = createProperties();
    for (const c of cities) {
      expect(isOwned(s, c, SAFEHOUSE_ID)).toBe(true);
      expect(propertyDef(c, SAFEHOUSE_ID)!.slots).toEqual({ garage: 1, heli: 0, dock: 0 });
      expect(ownedIds(s, c)).toEqual([SAFEHOUSE_ID]);
    }
  });
});

describe('buying', () => {
  const house = PROPERTY_CATALOGUE.sasta[1]; // level 5, $45k
  it('needs the level and the cash', () => {
    expect(canBuy(house, 4, 1e6, false)).toEqual({ ok: false, reason: 'level', need: 5 });
    expect(canBuy(house, 5, 40_000, false)).toEqual({ ok: false, reason: 'cash', need: 5_000 });
    expect(canBuy(house, 5, 45_000, false)).toEqual({ ok: true });
    expect(canBuy(house, 99, 1e9, true)).toEqual({ ok: false, reason: 'owned', need: 0 });
  });
  it('the unlock-all cheat waives the level, not the price', () => {
    expect(canBuy(house, 1, 45_000, false, true)).toEqual({ ok: true });
    expect(canBuy(house, 1, 10, false, true).ok).toBe(false);
  });
});

describe('slots', () => {
  it('sorts vehicles into garage / helipad / dock and refuses police + services', () => {
    expect(slotKindFor('sedan')).toBe('garage');
    expect(slotKindFor('bike')).toBe('garage');
    expect(slotKindFor('scooter')).toBe('garage');
    expect(slotKindFor('heli')).toBe('heli');
    expect(slotKindFor('boat')).toBe('dock');
    for (const id of ['police', 'policeHeli', 'policeBoat', 'ambulance', 'firetruck', 'nope']) expect(slotKindFor(id)).toBeNull();
  });
  it('a future plane config goes on the helipad', () => {
    const cfgs = { jet: { id: 'jet', body: { style: 'sedan' }, plane: {} } } as never;
    expect(slotKindFor('jet', cfgs)).toBe('heli');
  });
  it('counts slots over owned properties and finds free ones', () => {
    const s = createProperties();
    expect(slotTotals(s, 'sasta')).toEqual({ garage: 1, heli: 0, dock: 0 });
    cityEntry(s, 'sasta').owned.push('sasta-penthouse', 'sasta-villa');
    expect(slotTotals(s, 'sasta')).toEqual({ garage: 1 + 2 + 3, heli: 1, dock: 1 });
    const store = storeOf(s, 'sasta', propertyDef('sasta', 'sasta-penthouse')!);
    expect(freeSlot(store, 'garage')).toBe(0);
    store.garage[0] = { id: 'super', color: 1 };
    expect(freeSlot(store, 'garage')).toBe(1);
    store.garage[1] = { id: 'bike', color: 2 };
    expect(freeSlot(store, 'garage')).toBe(-1);
    expect(freeSlot(store, 'dock')).toBe(-1); // the penthouse has no dock
  });
});

describe('save validation', () => {
  it('drops junk: unknown cities, properties, wrong-kind vehicles, extra slots', () => {
    const v = validateProperties({
      unlockAll: true,
      cities: {
        atlantis: { owned: ['x'] },
        sasta: {
          owned: ['sasta-house', 'sasta-house', 'mumbai-1bhk', 3, SAFEHOUSE_ID],
          stored: {
            'sasta-house': { garage: [{ id: 'heli', color: 1 }, { id: 'muscle', color: -5 }, { id: 'sedan', color: 9 }] },
            'sasta-villa': { garage: [{ id: 'sedan', color: 1 }] }, // not owned
            nope: {},
          },
        },
      },
    });
    expect(v.unlockAll).toBe(true);
    expect(Object.keys(v.cities)).toEqual(['sasta']);
    expect(v.cities.sasta!.owned).toEqual(['sasta-house']);
    expect(v.cities.sasta!.stored['sasta-house'].garage).toEqual([null, { id: 'muscle', color: 0 }]);
    expect(v.cities.sasta!.stored['sasta-villa']).toBeUndefined();
    expect(validateProperties('garbage')).toEqual(createProperties());
  });
  it('migrates the old single garage car into the safehouse (once)', () => {
    const s = migrateLegacyGarage(createProperties(), 'bengaluru', { id: 'muscle', color: 0xff0000 });
    expect(s.cities.bengaluru!.stored[SAFEHOUSE_ID].garage).toEqual([{ id: 'muscle', color: 0xff0000 }]);
    migrateLegacyGarage(s, 'bengaluru', { id: 'sedan', color: 1 });
    expect(s.cities.bengaluru!.stored[SAFEHOUSE_ID].garage[0]!.id).toBe('muscle');
    expect(migrateLegacyGarage(createProperties(), 'sasta', { id: 'police', color: 1 }).cities).toEqual({});
  });
});

describe('placement', () => {
  for (const c of cities) {
    it(`${c}: every property gets a site with the right slot counts, apart from each other`, () => {
      const L = generateCity(layoutParams(CITIES[c], null));
      const H = harborLayout(L);
      const defs = propertiesFor(c);
      const sites = placeProperties(L, H, defs);
      expect(sites.map((s) => s.id)).toEqual(defs.map((d) => d.id));
      for (const s of sites) {
        const d = defs.find((x) => x.id === s.id)!;
        expect(s.slots.garage).toHaveLength(d.slots.garage);
        expect(s.slots.heli).toHaveLength(d.slots.heli);
        expect(s.slots.dock).toHaveLength(d.slots.dock);
        // bays are on the road, not inside a building
        for (const g of [...s.slots.garage, ...(s.entrance ? [s.entrance] : [])]) expect(insideBuilding(L, g.x, g.z, 0.5)).toBeNull();
        // docks are in the water off the seawall
        for (const k of s.slots.dock) expect(k.z).toBeGreaterThan(H.wallZ);
      }
      // the safehouse keeps the old garage bay
      const g = garageSpot(L)!;
      expect(sites[0].slots.garage[0]).toMatchObject({ x: g.x, z: g.z });
      // the penthouse helipad is the tallest tower's roof
      const t = tallestTower(L)!;
      const pent = sites.find((s) => s.slots.heli.length)!;
      expect(pent.slots.heli[0]).toMatchObject({ x: t.x, z: t.z });
      expect(pent.slots.heli[0].y).toBeGreaterThan(20);
      // two properties never share a kerb
      for (let i = 0; i < sites.length; i++)
        for (let j = i + 1; j < sites.length; j++) expect(Math.hypot(sites[i].door.x - sites[j].door.x, sites[i].door.z - sites[j].door.z)).toBeGreaterThan(25);
      // deterministic
      expect(placeProperties(L, H, defs)).toEqual(sites);
    });
  }
  it('nearestSite skips unowned and (by default) the safehouse', () => {
    const L = generateCity(layoutParams(CITIES.sasta, null));
    const sites = placeProperties(L, harborLayout(L), propertiesFor('sasta'));
    const s = createProperties();
    expect(nearestSite(sites, (id) => isOwned(s, 'sasta', id), 0, 0)).toBeNull();
    expect(nearestSite(sites, (id) => isOwned(s, 'sasta', id), 0, 0, true)!.id).toBe(SAFEHOUSE_ID);
    cityEntry(s, 'sasta').owned.push('sasta-villa', 'sasta-studio');
    const villa = sites.find((x) => x.id === 'sasta-villa')!;
    expect(nearestSite(sites, (id) => isOwned(s, 'sasta', id), villa.door.x, villa.door.z)!.id).toBe('sasta-villa');
  });
});
