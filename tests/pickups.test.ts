import { describe, expect, it } from 'vitest';
import { applyPickup, dropFor, type PickupTarget } from '../src/world/pickupLogic';

const target = (o: Partial<PickupTarget> = {}): PickupTarget => ({
  money: 0, coins: 0, health: 50, maxHealth: 100,
  ammo: [{ reserve: 10, maxReserve: 96, magSize: 12 }, { reserve: 210, maxReserve: 210, magSize: 30 }],
  ...o,
});

describe('pickups', () => {
  it('cash always applies', () => {
    const t = target();
    expect(applyPickup('cash', 37.9, t)).toBe(true);
    expect(t.money).toBe(37);
  });

  it('health caps at max and is left on the ground at full health', () => {
    const t = target({ health: 90 });
    expect(applyPickup('health', 25, t)).toBe(true);
    expect(t.health).toBe(100);
    expect(applyPickup('health', 25, t)).toBe(false);
  });

  it('ammo adds a magazine per non-full weapon and is skipped when all are full', () => {
    const t = target();
    expect(applyPickup('ammo', 1, t)).toBe(true);
    expect(t.ammo[0].reserve).toBe(22);
    expect(t.ammo[1].reserve).toBe(210);
    const full = target({ ammo: [{ reserve: 96, maxReserve: 96, magSize: 12 }, { reserve: Infinity, maxReserve: 210, magSize: 30 }] });
    expect(applyPickup('ammo', 1, full)).toBe(false);
  });

  it('drops: cops drop ammo or nothing, civilians mostly cash', () => {
    const seq = (vals: number[]) => {
      let i = 0;
      return () => vals[i++ % vals.length];
    };
    expect(dropFor(true, seq([0.1]))?.kind).toBe('ammo');
    expect(dropFor(true, seq([0.9]))).toBe(null);
    expect(dropFor(false, seq([0.05]))).toBe(null);
    expect(dropFor(false, seq([0.2]))?.kind).toBe('health');
    const c = dropFor(false, seq([0.5, 0.5]));
    expect(c?.kind).toBe('cash');
    expect(c!.amount).toBeGreaterThan(0);
  });
});

import { stashSpots, rampArc, STASH_VALUE } from '../src/world/coins';
import { STASH_COUNT } from '../src/progress/progressLogic';
import { applyWeaponPickup, weaponDropFor } from '../src/world/pickupLogic';
import { inRampCorridor, rampLayout } from '../src/world/Ramps';
import { generateCity } from '../src/world/CityGen';
import { harborLayout, onIsland } from '../src/world/harborLogic';

describe('coins', () => {
  const L = generateCity({ seed: 1337 });
  const ramps = rampLayout(L);
  const spots = stashSpots(L, ramps);
  it('coin pickups add to the coin balance', () => {
    const t = target();
    expect(applyPickup('coin', 5, t)).toBe(true);
    expect(t.coins).toBe(5);
    expect(t.money).toBe(0);
  });
  it('only a handful of secret stashes, deterministic, uniquely indexed', () => {
    expect(spots.length).toBe(STASH_COUNT);
    expect(stashSpots(L, ramps)).toEqual(spots);
    expect(spots.map((s) => s.index)).toEqual([...Array(STASH_COUNT).keys()]);
    for (const s of spots) expect(s.value).toBe(STASH_VALUE);
    // no two stashes on top of each other
    for (let i = 0; i < spots.length; i++) for (let j = i + 1; j < spots.length; j++) {
      expect(Math.hypot(spots[i].x - spots[j].x, spots[i].z - spots[j].z)).toBeGreaterThan(5);
    }
    const air = spots.filter((s) => s.where.startsWith('Mid-air'));
    expect(air.length).toBe(3); // three are mid-air over the big jumps
    for (const a of air) expect(inRampCorridor(a.x, a.z, ramps)).toBe(true);
    // one sits on the tallest tower's roof (helicopter only)
    const roof = spots.find((s) => s.where.includes('tallest tower'))!;
    expect(roof.y).toBeGreaterThan(20);
    // the rest are inside the playable area (within the boundary walls)
    // the last one is out on the lighthouse island (by boat)
    const isle = spots[STASH_COUNT - 1];
    expect(isle.where).toContain('lighthouse');
    expect(onIsland(harborLayout(L), isle.x, isle.z)).toBe(true);
    // the rest are inside the playable area (within the boundary walls)
    for (const s of spots.slice(0, -1)) expect(Math.max(Math.abs(s.x), Math.abs(s.z))).toBeLessThan(L.half + 59);
  });
  it('downed cops always drop a gun; armed civilians a pistol; unarmed nothing', () => {
    expect(weaponDropFor(true, true, 1, () => 0.9)).toBe('pistol');
    expect(weaponDropFor(true, true, 3, () => 0.1)).toBe('shotgun');
    expect(weaponDropFor(false, true, 0)).toBe('pistol');
    expect(weaponDropFor(false, false, 5)).toBeNull();
  });
  it('a snatched gun is new (loaded) or ammo, and is left behind when full', () => {
    const w = { owned: false, mag: 0, reserve: 0, magSize: 6, maxReserve: 48 };
    expect(applyWeaponPickup(w)).toBe('new');
    expect(w).toMatchObject({ owned: true, mag: 6, reserve: 6 });
    expect(applyWeaponPickup(w)).toBe('ammo');
    expect(w.reserve).toBe(12);
    w.reserve = 48;
    expect(applyWeaponPickup(w)).toBeNull();
  });
  it('the arc rises then falls', () => {
    const [a, b, c] = rampArc(ramps[1], [0.2, 0.5, 1.6]);
    expect(b.y).toBeGreaterThan(a.y - 0.5);
    expect(c.y).toBeLessThan(b.y);
  });
});
