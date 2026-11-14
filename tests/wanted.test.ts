import { describe, expect, it } from 'vitest';
import { addCrime, createWanted, escapeRate, escapeTime, noteSighting, policeBudget, searchRadius, starsForHeat, STAR_THRESHOLDS, updateWanted, clearWanted } from '../src/ai/wanted';

describe('wanted level', () => {
  it('starts clean', () => {
    const w = createWanted();
    expect(w.stars).toBe(0);
    expect(w.heat).toBe(0);
  });

  it('maps heat to stars by threshold', () => {
    expect(starsForHeat(0)).toBe(0);
    expect(starsForHeat(STAR_THRESHOLDS[1])).toBe(1);
    expect(starsForHeat(STAR_THRESHOLDS[3] - 0.01)).toBe(2);
    expect(starsForHeat(9999)).toBe(7);
  });

  it('a few shots alone do not trigger a star, but killing does', () => {
    const w = createWanted();
    addCrime(w, 'shotsFired');
    expect(w.stars).toBe(0);
    addCrime(w, 'pedKilled');
    expect(w.stars).toBeGreaterThanOrEqual(1);
  });

  it('killing a cop guarantees at least 2 stars (not an instant 3)', () => {
    const w = createWanted();
    addCrime(w, 'copKilled');
    expect(w.stars).toBe(2);
  });

  it('escalates with repeated crimes and caps at 7 (the army)', () => {
    const w = createWanted();
    for (let i = 0; i < 50; i++) addCrime(w, 'copKilled');
    expect(w.stars).toBe(7);
  });

  it('does not decay while seen', () => {
    const w = createWanted();
    addCrime(w, 'copAssault');
    const s = w.stars;
    for (let i = 0; i < 600; i++) updateWanted(w, 0.1, true);
    expect(w.stars).toBe(s);
  });

  it('drops one star after escapeTime out of sight', () => {
    const w = createWanted();
    addCrime(w, 'copKilled');
    addCrime(w, 'copKilled');
    addCrime(w, 'copKilled'); // 3 stars (each cop kill is only +55 heat)
    expect(w.stars).toBe(3);
    const t = escapeTime(3);
    let changed = false;
    for (let el = 0; el < t - 0.2; el += 0.1) changed = updateWanted(w, 0.1, false) || changed;
    expect(changed).toBe(false);
    expect(w.stars).toBe(3);
    for (let el = 0; el < 0.5; el += 0.1) updateWanted(w, 0.1, false);
    expect(w.stars).toBe(2);
  });

  it('being seen resets the escape timer', () => {
    const w = createWanted();
    addCrime(w, 'pedKilled');
    updateWanted(w, escapeTime(1) - 1, false);
    updateWanted(w, 0.1, true);
    updateWanted(w, escapeTime(1) - 1, false);
    expect(w.stars).toBe(1);
  });

  it('eventually clears completely when hidden', () => {
    const w = createWanted();
    addCrime(w, 'copKilled');
    for (let i = 0; i < 2000; i++) updateWanted(w, 0.1, false);
    expect(w.stars).toBe(0);
  });

  it('police budget ramps gently; the cap of police cars is 6 at 7 stars', () => {
    expect(policeBudget(0).cars).toBe(0);
    for (let s = 1; s <= 7; s++) {
      expect(policeBudget(s).cars).toBeGreaterThanOrEqual(policeBudget(s - 1).cars);
      expect(policeBudget(s).officers).toBeGreaterThan(policeBudget(s - 1).officers);
    }
    expect(policeBudget(1).cars).toBe(1);
    expect(policeBudget(2).cars).toBe(1);
    expect(policeBudget(5).cars).toBe(4);
    expect(policeBudget(99).cars).toBe(6);
    expect(policeBudget(3).driveBy).toBe(false);
    expect(policeBudget(4).driveBy).toBe(true);
    expect(policeBudget(1).lethal).toBe(false);
    expect(policeBudget(2).lethal).toBe(true);
  });

  it('leaving the search area doubles the escape speed', () => {
    expect(escapeRate(searchRadius(2) - 1, 2)).toBe(1);
    expect(escapeRate(searchRadius(2) + 1, 2)).toBe(2);
    const a = createWanted(), b = createWanted();
    addCrime(a, 'pedKilled');
    addCrime(b, 'pedKilled');
    const half = escapeTime(1) / 2 + 0.2;
    updateWanted(a, half, false, 0);
    updateWanted(b, half, false, 999);
    expect(a.stars).toBe(1);
    expect(b.stars).toBe(0);
  });

  it('records the last known position', () => {
    const w = createWanted();
    noteSighting(w, 12, -40);
    expect([w.lkpX, w.lkpZ]).toEqual([12, -40]);
  });

  it('clearWanted resets everything', () => {
    const w = createWanted();
    addCrime(w, 'copKilled');
    clearWanted(w);
    expect(w).toEqual(createWanted());
  });
});

import { pickRoadblock } from '../src/ai/roadblock';
import { generateCity } from '../src/world/CityGen';

describe('roadblocks', () => {
  it('only from 4 stars', () => {
    expect(policeBudget(3).roadblocks).toBe(0);
    expect(policeBudget(4).roadblocks).toBe(1);
    expect(policeBudget(5).roadblocks).toBeGreaterThanOrEqual(policeBudget(4).roadblocks);
  });

  const L = generateCity({ seed: 1337 });
  it('places the block ahead of the player, on the approach road', () => {
    // driving east along the z = -39 road from x = -150
    const s = pickRoadblock(L.nodes, -150, -39, 25, 0)!;
    expect(s).not.toBeNull();
    expect(s.x).toBeGreaterThan(-150 + 50);
    expect(Math.abs(s.z - -39)).toBeLessThan(1); // on the same road
    expect(s.x).toBeLessThan(L.nodes[s.node].x); // before the intersection
    expect(Math.sin(s.roadYaw)).toBeCloseTo(1); // road runs toward +x
  });

  it('nothing when stopped or when no intersection is ahead', () => {
    expect(pickRoadblock(L.nodes, 0, 0, 0.5, 0)).toBeNull();
    // at the east edge heading further east
    expect(pickRoadblock(L.nodes, L.half - 2, 0, 25, 0)).toBeNull();
  });
});

import { ON_FOOT, recognizes, swapBonus, UNKNOWN_LOOK } from '../src/ai/wanted';

describe('police recognition', () => {
  it('the same car is recognised at any distance; a different car only up close or after a long look', () => {
    expect(recognizes(7, 7, 60, 0)).toBe(true);
    expect(recognizes(UNKNOWN_LOOK, 7, 60, 0)).toBe(true);
    expect(recognizes(7, 9, 40, 0)).toBe(false);
    expect(recognizes(7, 9, 10, 0)).toBe(true);
    expect(recognizes(7, 9, 40, 3)).toBe(true);
    // stepped out of the car and walked off
    expect(recognizes(7, ON_FOOT, 35, 0)).toBe(false);
    expect(recognizes(7, ON_FOOT, 15, 0)).toBe(true);
  });
  it('swapping rides unseen is worth a good chunk of the escape timer', () => {
    expect(swapBonus(3)).toBeGreaterThan(escapeTime(3) * 0.25);
    expect(swapBonus(3)).toBeLessThan(escapeTime(3));
  });
  it('helicopter joins at 4 stars', () => {
    expect(policeBudget(3).heli).toBe(false);
    expect(policeBudget(4).heli).toBe(true);
  });
});

import { onSpikeStrip, spikeStripFor } from '../src/ai/roadblock';
describe('spike strips', () => {
  it('lie across the road in front of the block, and catch cars driving over them', () => {
    const spot = { node: 0, from: 1, x: 0, z: 0, roadYaw: 0 }; // road toward +Z
    const st = spikeStripFor(spot, 8);
    expect(st.z).toBeCloseTo(-8); // on the approach side
    expect(onSpikeStrip(0, -8, st, 5)).toBe(true);
    expect(onSpikeStrip(3, -8.5, st, 5)).toBe(true); // off-centre, same lane
    expect(onSpikeStrip(0, -12, st, 5)).toBe(false); // not there yet
    expect(onSpikeStrip(7, -8, st, 5)).toBe(false); // beside the road
  });
});
