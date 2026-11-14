import { describe, expect, it } from 'vitest';
import { absorbDamage, addArmor, ARMOR_ABSORB, ARMOR_MAX } from '../src/combat/armorLogic';
import { ARMOR_MIN_PRICE, ARMOR_PRICE, canBuy, gunShopCatalog, gunShopLot, itemPrice, type Buyer } from '../src/shop/gunShopLogic';
import { WEAPONS, WEAPON_ORDER } from '../src/combat/weapons/configs';
import { distToBase, forceWanted, inBase, inRestrictedZone, militaryBaseLayout, RESTRICTED_CEILING, RESTRICTED_STARS, soldierTarget } from '../src/world/militaryBaseLogic';
import { createWanted, STAR_THRESHOLDS, starsForHeat } from '../src/ai/wanted';
import { generateCity } from '../src/world/CityGen';
import { stuntParkLayout, inStuntPark } from '../src/world/stuntParkLogic';
import { helipadLayout, nearHelipad } from '../src/world/helipadLogic';
import { garageLayout, nearGarage } from '../src/world/resprayLogic';
import { inRampCorridor, rampLayout } from '../src/world/Ramps';
import { stashSpots } from '../src/world/coins';
import { CITIES } from '../src/world/theme';
import { bubbleTime, canBark, createBarkState, LINES, noteBark, pickLine, poolFor, POOLS, SITUATIONS, syllables, voicePitch } from '../src/ai/dialogue';

describe('body armour', () => {
  it('soaks most of a hit while it lasts', () => {
    const r = absorbDamage(100, 20);
    expect(r.armor).toBeCloseTo(100 - 20 * ARMOR_ABSORB);
    expect(r.health).toBeCloseTo(20 * (1 - ARMOR_ABSORB));
    expect(100 - r.armor + r.health).toBeCloseTo(20); // the whole hit is accounted for
  });
  it('spills over once the vest is used up', () => {
    const r = absorbDamage(5, 40);
    expect(r.armor).toBe(0);
    expect(r.health).toBe(35);
    expect(absorbDamage(0, 30)).toEqual({ armor: 0, health: 30 });
  });
  it('falls bypass the vest; zero damage does nothing', () => {
    expect(absorbDamage(80, 25, true)).toEqual({ armor: 80, health: 25 });
    expect(absorbDamage(80, 0)).toEqual({ armor: 80, health: 0 });
  });
  it('tops up to the cap', () => {
    expect(addArmor(60, 100)).toBe(ARMOR_MAX);
    expect(addArmor(10, -5)).toBe(10);
  });
});

const buyer = (o: Partial<Buyer> = {}): Buyer => ({
  money: 5000,
  stars: 0,
  owned: { pistol: true, rifle: true, shotgun: false, smg: false, sniper: false, rpg: false },
  reserve: { pistol: 10, rifle: 10, shotgun: 0, smg: 0, sniper: 0, rpg: 0 },
  armor: 0,
  ...o,
});

describe('gun shop', () => {
  const items = gunShopCatalog();
  const get = (id: string) => items.find((i) => i.id === id)!;

  it('sells every gun, ammo for every gun and armour (the first 12 have keys)', () => {
    for (const w of WEAPON_ORDER) {
      expect(get(`gun:${w}`).price).toBeGreaterThan(0);
      expect(get(`ammo:${w}`).amount).toBeGreaterThan(0);
    }
    expect(get('armor')).toBeTruthy();
    expect(items.length).toBeLessThanOrEqual(16);
    expect(get('gun:smg').price).toBe(WEAPONS.smg.price);
  });

  it('refuses anyone with a wanted level', () => {
    for (const it of items) expect(canBuy(it, buyer({ stars: 1 }))).toBe('wanted');
  });

  it('purchase rules', () => {
    expect(canBuy(get('gun:smg'), buyer())).toBe('ok');
    expect(canBuy(get('gun:pistol'), buyer())).toBe('owned');
    expect(canBuy(get('gun:smg'), buyer({ money: 10 }))).toBe('broke');
    expect(canBuy(get('ammo:shotgun'), buyer())).toBe('needGun');
    expect(canBuy(get('ammo:rifle'), buyer({ reserve: { pistol: 0, rifle: WEAPONS.rifle.maxReserve, shotgun: 0, smg: 0, sniper: 0, rpg: 0 } }))).toBe('full');
    expect(canBuy(get('ammo:rifle'), buyer())).toBe('ok');
    expect(canBuy(get('armor'), buyer({ armor: 100 }))).toBe('full');
  });

  it('prorates armour with a floor', () => {
    expect(itemPrice(get('armor'), buyer())).toBe(ARMOR_PRICE);
    expect(itemPrice(get('armor'), buyer({ armor: 50 }))).toBe(Math.round(ARMOR_PRICE / 2));
    expect(itemPrice(get('armor'), buyer({ armor: 99 }))).toBe(ARMOR_MIN_PRICE);
    expect(canBuy(get('armor'), buyer({ armor: 50, money: ARMOR_PRICE / 2 }))).toBe('ok');
  });

  it('picks a downtown street-door shop that is not the corner store', () => {
    const L = generateCity({ seed: 1337 });
    const lot = gunShopLot(L)!;
    expect(lot).toBeTruthy();
    expect(lot.kind).toBe('shop');
    expect(lot.door).not.toBeNull();
    expect(lot.door!.enterable).toBe(false);
    expect(['downtown', 'waterfront']).toContain(lot.district);
    expect(gunShopLot(L)).toBe(lot); // deterministic
  });
});

describe('military base', () => {
  const L = generateCity({ seed: 1337 });
  const B = militaryBaseLayout(L);
  const h = L.half;

  it('sits in the east grass strip, inside the boundary wall', () => {
    expect(B.minX).toBeGreaterThan(h);
    expect(B.maxX).toBeLessThan(h + 60);
    expect(B.minZ).toBeGreaterThan(-(h + 60));
    expect(B.maxZ).toBeLessThan(0);
    expect(B.maxZ - B.minZ).toBeGreaterThan(120);
  });

  it("doesn't overlap the stunt park, helipads, garages, ramp lanes or stashes", () => {
    const park = stuntParkLayout(L);
    const pads = helipadLayout(L);
    const garages = garageLayout(L);
    const ramps = rampLayout(L);
    for (let x = B.minX; x <= B.maxX; x += 4) {
      for (let z = B.minZ; z <= B.maxZ; z += 4) {
        expect(inStuntPark(park, x, z)).toBe(false);
        expect(nearHelipad(pads, x, z)).toBe(false);
        expect(nearGarage(garages, x, z)).toBe(false);
        expect(inRampCorridor(x, z, ramps)).toBe(false);
      }
    }
    for (const s of stashSpots(L, ramps)) expect(inBase(B, s.x, s.z, 2)).toBe(false);
  });

  it('everything is inside the fence; the gate is on the west fence', () => {
    for (const p of [...B.posts, ...B.tanks, ...B.trucks, B.heliPad, B.crate, ...B.towers]) expect(inBase(B, p.x, p.z)).toBe(true);
    for (const b of [...B.hangars, ...B.barracks]) {
      expect(b.x - b.w / 2).toBeGreaterThan(B.minX);
      expect(b.x + b.w / 2).toBeLessThan(B.maxX);
    }
    expect(B.gate.x).toBe(B.minX);
  });

  it('restricted zone: inside the fence and below the ceiling', () => {
    expect(inRestrictedZone(B, B.blipX, 0, B.blipZ)).toBe(true);
    expect(inRestrictedZone(B, B.blipX, RESTRICTED_CEILING + 5, B.blipZ)).toBe(false);
    expect(inRestrictedZone(B, B.minX - 3, 0, B.gate.z)).toBe(false);
    expect(inRestrictedZone(B, 0, 0, 0)).toBe(false);
    expect(distToBase(B, B.blipX, B.blipZ)).toBe(0);
    expect(distToBase(B, B.minX - 10, B.blipZ)).toBeCloseTo(10);
  });

  it('trespassing forces 4 stars, never lowers a higher level', () => {
    const w = createWanted();
    expect(forceWanted(w, RESTRICTED_STARS)).toBe(true);
    expect(w.stars).toBe(4);
    expect(starsForHeat(w.heat)).toBe(4);
    expect(forceWanted(w, RESTRICTED_STARS)).toBe(false);
    w.stars = 5;
    w.heat = STAR_THRESHOLDS[5];
    expect(forceWanted(w, RESTRICTED_STARS)).toBe(false);
    expect(w.stars).toBe(5);
  });

  it('soldier numbers', () => {
    expect(soldierTarget(500, false, 8)).toBe(0);
    expect(soldierTarget(100, false, 8)).toBe(8);
    expect(soldierTarget(0, true, 8)).toBeGreaterThan(8);
  });

  it('only the US city has one', () => {
    expect(CITIES.sasta.landmarks.militaryBase && CITIES.sasta.landmarks.gunShop).toBe(true);
    expect(CITIES.mumbai.landmarks.militaryBase || CITIES.bengaluru.landmarks.militaryBase).toBe(false);
    // every city has a gun shop now
    expect(CITIES.mumbai.landmarks.gunShop && CITIES.bengaluru.landmarks.gunShop).toBe(true);
  });
});

describe('dialogue', () => {
  it('every situation has lines for every pool', () => {
    for (const pool of POOLS) for (const s of SITUATIONS) {
      expect(LINES[pool][s].length).toBeGreaterThanOrEqual(4);
      for (const l of LINES[pool][s]) expect(l.trim().length).toBeGreaterThan(0);
    }
  });

  it('Indian pools include some native script', () => {
    const all = (p: 'india-west' | 'india-south') => Object.values(LINES[p]).flat().join(' ');
    expect(/[ऀ-ॿ]/.test(all('india-west'))).toBe(true); // Devanagari
    expect(/[ಀ-೿]/.test(all('india-south'))).toBe(true); // Kannada
  });

  it('picking is deterministic per seed and stays in the table', () => {
    for (const pool of POOLS) for (const s of SITUATIONS) for (let seed = 0; seed < 40; seed++) {
      const a = pickLine(pool, s, seed);
      expect(pickLine(pool, s, seed)).toBe(a);
      expect(LINES[pool][s]).toContain(a);
    }
    // different seeds give some variety
    const seen = new Set<string>();
    for (let seed = 0; seed < 50; seed++) seen.add(pickLine('us', 'greet', seed));
    expect(seen.size).toBeGreaterThan(3);
  });

  it('avoids repeating the last line', () => {
    const a = pickLine('us', 'cop', 7);
    expect(pickLine('us', 'cop', 7, a)).not.toBe(a);
  });

  it('maps theme people ids to pools', () => {
    expect(poolFor(CITIES.sasta.people)).toBe('us');
    expect(poolFor(CITIES.mumbai.people)).toBe('india-west');
    expect(poolFor(CITIES.bengaluru.people)).toBe('india-south');
    expect(poolFor('mars')).toBe('us');
  });

  it('voice and timing helpers', () => {
    for (let s = 0; s < 100; s++) {
      const p = voicePitch(s);
      expect(p).toBeGreaterThanOrEqual(95);
      expect(p).toBeLessThanOrEqual(255);
      expect(voicePitch(s)).toBe(p);
    }
    expect(syllables('Hi')).toBe(1);
    expect(syllables('x'.repeat(200))).toBe(7);
    expect(bubbleTime('Hey.')).toBeGreaterThan(1);
    expect(bubbleTime('x'.repeat(500))).toBeLessThanOrEqual(4.5);
  });

  it('rate limits barks', () => {
    const st = createBarkState();
    expect(canBark(st, 1, 0, 0)).toBe(true);
    noteBark(st, 1, 0);
    expect(canBark(st, 2, 0.2, 1)).toBe(false); // global gap
    expect(canBark(st, 2, 0.2, 1, true)).toBe(true); // urgent skips it
    expect(canBark(st, 1, 3, 1, true)).toBe(false); // same ped too soon
    expect(canBark(st, 1, 20, 1)).toBe(true);
    expect(canBark(st, 3, 20, 3, true)).toBe(false); // too many bubbles up
  });
});
