import { describe, expect, it } from 'vitest';
import { animalBudget, animalStep, CHASE_TIME, createAnimal, knockDown, SPECIES_DEF, type Senses } from '../src/ai/animalLogic';
import { generateAppearance, copLook } from '../src/character/appearance';
import { EXTRA_KINDS, EXTRA_PART } from '../src/character/extraKinds';
import { mulberry32, generateCity } from '../src/world/CityGen';
import { CITIES } from '../src/world/theme';
import { buildIndianLot, buildWorship, footprintsOverlap, insideLot, type LotLike } from '../src/world/india/buildingGen';
import { assignWorship, hillHeightAt, hillLayout, potholeLayout, seafrontLayout } from '../src/world/india/landmarks';
import { honkChance, potholeHit } from '../src/world/india/ambienceLogic';
import { ENGLISH_SIGNS, SCRIPT_RANGE, SIGN_STRINGS } from '../src/world/signs/strings';
import { autoScheme, busScheme, LIVERY, liveryFor } from '../src/vehicles/liveries';
import { VEHICLE_CONFIGS } from '../src/vehicles/configs';
import { ENGINE_VOICES, firingHz } from '../src/audio/engineLogic';
import { PROFILES } from '../src/vehicles/bodyShape';

const senses = (o: Partial<Senses> = {}): Senses => ({
  playerX: 100, playerZ: 100, playerSpeed: 0, carDist: Infinity, carX: 0, carZ: 0, noiseX: 0, noiseZ: 0, noiseAge: 99, ...o,
});

describe('India kit: vehicles', () => {
  it('has the five new vehicles with profiles and engine voices', () => {
    for (const id of ['auto', 'taxi', 'scooter', 'hatch', 'bus']) {
      const c = VEHICLE_CONFIGS[id];
      expect(c).toBeDefined();
      expect(PROFILES[c.body.style]).toBeDefined();
      expect(ENGINE_VOICES[id]).toBeDefined();
    }
    expect(VEHICLE_CONFIGS.scooter.bike).toBe(true);
    // the auto putters: a single-cylinder two-stroke fires once per revolution, slow at idle
    expect(firingHz(0, ENGINE_VOICES.auto)).toBeCloseTo(1500 / 60, 6);
    expect(VEHICLE_CONFIGS.auto.maxSpeed).toBeLessThan(VEHICLE_CONFIGS.hatch.maxSpeed);
    expect(VEHICLE_CONFIGS.bus.mass).toBeGreaterThan(VEHICLE_CONFIGS.truck.mass);
  });
  it('city liveries: autos and buses change colour by city, the US city keeps its colours', () => {
    expect(liveryFor('auto', 'mumbai', 0.5)).toBe(LIVERY.black);
    expect(liveryFor('auto', 'bengaluru', 0.5)).toBe(LIVERY.autoGreen);
    expect(liveryFor('bus', 'mumbai', 0.5)).toBe(LIVERY.busRed);
    expect(liveryFor('bus', 'bengaluru', 0.5)).toBe(LIVERY.busBlue);
    expect(liveryFor('taxi', 'mumbai', 0.1)).toBe(LIVERY.black);
    expect(liveryFor('sedan', 'mumbai', 0.1)).toBeNull();
    expect(liveryFor('hatch', 'sasta', 0.1)).toBeNull();
    expect(autoScheme(LIVERY.black).canopy).toBe(LIVERY.yellow);
    expect(autoScheme(LIVERY.autoGreen)).toEqual({ lower: LIVERY.autoGreen, upper: LIVERY.yellow, canopy: LIVERY.black });
    expect(busScheme(LIVERY.busBlue).upper).toBe(LIVERY.white);
  });
});

describe('India kit: people', () => {
  const valid = (c: number) => Number.isInteger(c) && c >= 0 && c <= 0xffffff;
  it('is deterministic per seed and produces valid colours', () => {
    for (const pool of ['us', 'india-west', 'india-south'] as const) {
      const a = generateAppearance(pool, mulberry32(42)), b = generateAppearance(pool, mulberry32(42));
      expect(a).toEqual(b);
      const r = mulberry32(7);
      for (let i = 0; i < 300; i++) {
        const p = generateAppearance(pool, r);
        for (const k of ['skin', 'shirt', 'sleeve', 'pants', 'shoes', 'hair', 'eyes'] as const) expect(valid(p[k])).toBe(true);
        for (const e of p.extras ?? []) {
          expect(EXTRA_KINDS).toContain(e.kind);
          expect(valid(e.color)).toBe(true);
        }
        expect(p.height).toBeGreaterThan(0.85);
        expect(p.height).toBeLessThan(1.1);
      }
    }
  });
  it('mixes clothing per pool', () => {
    const tally = (pool: 'us' | 'india-west' | 'india-south') => {
      const r = mulberry32(99);
      const t: Record<string, number> = {};
      for (let i = 0; i < 3000; i++) {
        const p = generateAppearance(pool, r);
        if (p.outfit) t[p.outfit] = (t[p.outfit] ?? 0) + 1;
        for (const e of p.extras ?? []) t[e.kind] = (t[e.kind] ?? 0) + 1;
      }
      return t;
    };
    const us = tally('us'), west = tally('india-west'), south = tally('india-south');
    // the US pool only gets street-style extras (no traditional wear)
    for (const k of Object.keys(us)) expect(['sunglasses', 'skirtShort', 'jacket', 'quiff', 'chain']).toContain(k);
    for (const t of [west, south]) {
      for (const k of ['saree', 'salwar', 'western', 'burqa', 'kurta', 'turban', 'bindi', 'pallu', 'dupatta', 'moustache']) expect(t[k] ?? 0).toBeGreaterThan(0);
      expect(t.western).toBeGreaterThan(300);
      expect(t.saree).toBeLessThan(1200);
    }
    // lungi / mundu are far more common in the south; sarees too
    expect(south.lungi).toBeGreaterThan(west.lungi * 3);
    expect(south.saree).toBeGreaterThan(west.saree);
    expect(copLook('india-west', mulberry32(1)).shirt).not.toBe(copLook('us', mulberry32(1)).shirt);
  });
  it('every extra follows a rig part', () => {
    for (const k of EXTRA_KINDS) expect(['pelvis', 'chest', 'head']).toContain(EXTRA_PART[k]);
  });
});

describe('India kit: signs', () => {
  it('has strings for every Indian sign language, in the right script, NFC-normalised', () => {
    for (const lang of ['hi', 'mr', 'kn'] as const) {
      const list = SIGN_STRINGS[lang];
      expect(list.length).toBeGreaterThan(5);
      const [lo, hi] = SCRIPT_RANGE[lang];
      for (const s of list) {
        expect(s.text.normalize('NFC')).toBe(s.text);
        expect(s.en.length).toBeGreaterThan(0);
        expect(/[A-Za-z]/.test(s.text)).toBe(false);
        for (const ch of s.text) {
          const cp = ch.codePointAt(0)!;
          if (ch === ' ' || ch === '/' || cp === 0x200c || cp === 0x200d) continue;
          expect(cp >= lo && cp <= hi).toBe(true);
        }
      }
    }
    expect(ENGLISH_SIGNS.length).toBeGreaterThan(0);
  });
});

describe('India kit: buildings', () => {
  const styles = ['in-chawl', 'in-slum', 'in-highrise', 'in-seaface', 'in-techpark', 'in-bungalow', 'in-market', 'in-oldcity'] as const;
  it('generators produce non-overlapping footprints inside their lot', () => {
    const L = generateCity({ seed: CITIES.mumbai.seed, n: 11, blockSize: 52, roadWidth: 10 });
    const lots = L.lots.filter((l) => l.kind !== 'park');
    for (const style of styles) {
      let feet = 0;
      for (const lot of lots.slice(0, 60)) {
        const pieces = buildIndianLot(style, lot, 0.18);
        expect(pieces.length).toBeGreaterThan(0);
        const foot = pieces.filter((p) => p.foot);
        expect(foot.length).toBeGreaterThan(0);
        feet += foot.length;
        for (const p of foot) expect(insideLot(p, lot)).toBe(true);
        for (let i = 0; i < foot.length; i++) for (let j = i + 1; j < foot.length; j++) expect(footprintsOverlap(foot[i], foot[j])).toBe(false);
        for (const p of pieces) for (const v of [p.x, p.y, p.z, p.sx, p.sy, p.sz]) expect(Number.isFinite(v)).toBe(true);
        // every solid piece has a real size
        for (const p of pieces.filter((q) => q.solid)) expect(p.sx * p.sy * p.sz).toBeGreaterThan(0);
      }
      if (style === 'in-slum') expect(feet).toBeGreaterThan(60 * 1.5); // several shanties per lot, even on small lots
    }
  });
  it('keeps the helipad tower flat at the lot height', () => {
    const lot: LotLike = { x: 0, z: 0, w: 20, d: 20, h: 70, seed: 0.3, door: null };
    for (const style of styles) {
      const p = buildIndianLot(style, lot, 0.18, true);
      expect(Math.max(...p.map((q) => q.y + q.sy))).toBeCloseTo(0.18 + 70, 5);
    }
  });
  it('places of worship: counts from the theme, inside their lots', () => {
    for (const id of ['mumbai', 'bengaluru'] as const) {
      const th = CITIES[id];
      const L = generateCity({ seed: th.seed, n: th.n, blockSize: th.blockSize, roadWidth: th.roadWidth });
      const m = assignWorship(L, th);
      const counts: Record<string, number> = {};
      for (const k of m.values()) counts[k] = (counts[k] ?? 0) + 1;
      expect(counts.temple ?? 0).toBe(th.landmarks.temples);
      expect(counts.mosque ?? 0).toBe(th.landmarks.mosques);
      expect(counts.church ?? 0).toBe(th.landmarks.churches);
      expect(counts.gurdwara ?? 0).toBe(th.landmarks.gurdwaras);
      for (const [lotId, kind] of m) {
        const lot = L.lots.find((l) => l.id === lotId)!;
        expect(lot.door?.enterable ?? false).toBe(false);
        const pieces = buildWorship(kind, lot, 0.18);
        for (const p of pieces.filter((q) => q.foot)) expect(insideLot(p, lot)).toBe(true);
      }
      expect(assignWorship(L, th)).toEqual(m); // deterministic
    }
    expect(assignWorship(generateCity(), CITIES.sasta).size).toBe(0); // US-styled districts: untouched
  });
  it('potholes, hills and the sea face', () => {
    const L = generateCity({ seed: 4022, n: 11, blockSize: 52, roadWidth: 10 });
    const few = potholeLayout(L, 0.02, 1).length, many = potholeLayout(L, 0.18, 1).length;
    expect(many).toBeGreaterThan(few * 4);
    expect(potholeLayout(L, 0, 1).length).toBe(0);
    for (const h of potholeLayout(L, 0.18, 1)) {
      // on a road, not on a block
      expect(L.blocks.some((b) => h.x > b.minX && h.x < b.maxX && h.z > b.minZ && h.z < b.maxZ)).toBe(false);
    }
    const hills = hillLayout(L, 60, 5600, () => false);
    expect(hills.length).toBeGreaterThanOrEqual(2);
    for (const h of hills) {
      expect(h.z).toBeLessThan(-L.half);
      expect(hillHeightAt(h, 0)).toBeCloseTo(h.h);
      expect(hillHeightAt(h, h.r + 1)).toBe(0);
    }
    expect(hillLayout(L, 60, 1, () => true).length).toBe(0);
    const sf = seafrontLayout(L, L.half + 10, [{ x: 0, halfW: 5 }], 1);
    expect(sf.tetrapods.length).toBeGreaterThan(50);
    expect(sf.tetrapods.every((t) => Math.abs(t.x) > 5 + 3 || t.z > L.half + 10)).toBe(true);
    expect(sf.palms.length).toBeGreaterThan(5);
  });
});

describe('India kit: strays', () => {
  const r = mulberry32(3);
  it('dogs chase a running player for a while, then give up', () => {
    const d = createAnimal('dog', 0, 0);
    const s = senses({ playerX: 6, playerZ: 0, playerSpeed: 6 });
    animalStep(d, s, 1 / 60, r);
    expect(d.mode).toBe('chase');
    let barked = false;
    for (let t = 0; t < CHASE_TIME + 1; t += 1 / 60) {
      s.playerX += 6 / 60;
      if (animalStep(d, s, 1 / 60, r) === 'bark') barked = true;
    }
    expect(barked).toBe(true);
    expect(d.mode).not.toBe('chase');
    expect(d.x).toBeGreaterThan(5); // it followed
    // a walking player is left alone
    const d2 = createAnimal('dog', 0, 0);
    animalStep(d2, senses({ playerX: 4, playerZ: 0, playerSpeed: 1.4 }), 1 / 60, r);
    expect(d2.mode).not.toBe('chase');
  });
  it('dogs and cats flee cars and gunshots; cats and rats flee people; cows stay calm', () => {
    const dog = createAnimal('dog', 0, 0);
    animalStep(dog, senses({ carDist: 3, carX: -3, carZ: 0 }), 1 / 60, r);
    expect(dog.mode).toBe('flee');
    for (let i = 0; i < 30; i++) animalStep(dog, senses({ carDist: 3, carX: -3, carZ: 0 }), 1 / 60, r);
    expect(dog.x).toBeGreaterThan(0); // running away from the car
    const cat = createAnimal('cat', 0, 0);
    animalStep(cat, senses({ playerX: 2, playerZ: 0 }), 1 / 60, r);
    expect(cat.mode).toBe('flee');
    const rat = createAnimal('rat', 0, 0);
    animalStep(rat, senses({ playerX: 1, playerZ: 1 }), 1 / 60, r);
    expect(rat.mode).toBe('flee');
    const shot = createAnimal('dog', 0, 0);
    animalStep(shot, senses({ noiseX: 10, noiseZ: 0, noiseAge: 0.05 }), 1 / 60, r);
    expect(shot.mode).toBe('flee');
    const cow = createAnimal('cow', 0, 0);
    animalStep(cow, senses({ carDist: 2, carX: -2, carZ: 0, playerX: 1, playerZ: 0 }), 1 / 60, r);
    expect(cow.mode).not.toBe('flee');
    expect(SPECIES_DEF.cow.heavy).toBe(true);
  });
  it('a cow lingers in the road; knocked-down animals get back up', () => {
    const cow = createAnimal('cow', 0, 0);
    cow.mode = 'wander';
    cow.tx = cow.x; cow.tz = cow.z;
    animalStep(cow, senses(), 1 / 60, r);
    expect(cow.mode).toBe('idle');
    expect(cow.timer).toBeGreaterThanOrEqual(8);
    const dog = createAnimal('dog', 0, 0);
    const t = knockDown(dog);
    expect(dog.mode).toBe('down');
    for (let s = 0; s < t + 0.1; s += 1 / 60) animalStep(dog, senses(), 1 / 60, r);
    expect(dog.mode).not.toBe('down');
  });
  it('budgets from the theme: India has many more strays and some cows; the US none', () => {
    const us = animalBudget(CITIES.sasta.animals, 872), mum = animalBudget(CITIES.mumbai.animals, 692);
    expect(us.cow).toBe(0);
    expect(us.dog).toBeGreaterThan(0);
    expect(mum.dog).toBeGreaterThan(us.dog * 2);
    expect(mum.cow).toBeGreaterThan(0);
  });
});

describe('India kit: ambience', () => {
  it('honks more in Indian cities and when stuck', () => {
    expect(honkChance(CITIES.mumbai.honk, false, 1 / 60)).toBeGreaterThan(honkChance(CITIES.sasta.honk, false, 1 / 60));
    expect(honkChance(4, true, 1 / 60)).toBeCloseTo(honkChance(4, false, 1 / 60) * 3);
    expect(honkChance(1e6, true, 1)).toBe(1);
  });
  it('finds a pothole under a wheel track only', () => {
    const holes = [{ x: 0.7, z: 1, r: 0.5, rot: 0, kind: 'hole' as const }];
    expect(potholeHit(holes, 0, 0, 0, 1, 0.9, 2)).not.toBeNull();
    expect(potholeHit(holes, 5, 0, 0, 1, 0.9, 2)).toBeNull();
    expect(potholeHit([{ ...holes[0], x: 0 }], 0, 0, 0, 1, 0.9, 2)).toBeNull(); // between the wheels
  });
});
