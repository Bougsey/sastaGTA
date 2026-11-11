import { describe, expect, it } from 'vitest';
import { generateCity } from '../src/world/CityGen';
import { layoutParams } from '../src/world/themeHelpers';
import { CITIES, type CityId } from '../src/world/theme';
import { VEHICLE_CONFIGS } from '../src/vehicles/configs';
import { PROPERTY_CATALOGUE } from '../src/world/propertyLogic';
import {
  MILESTONE_EVERY, SIDE_JOBS, TRIP_MAX, TRIP_MIN, basePay, crashCut, jobForVehicle, kerbAt, levelMult, parTime, pickStop, speedTip, streakBonus, timeLimit, tripPay,
} from '../src/missions/sideJobLogic';

const taxi = SIDE_JOBS.sasta[0];
const pizza = SIDE_JOBS.sasta[1];

describe('side job catalogue', () => {
  it('each city has a fare job and a delivery job, on vehicles that exist', () => {
    for (const c of Object.keys(CITIES) as CityId[]) {
      const kinds = SIDE_JOBS[c].map((j) => j.kind).sort();
      expect(kinds).toEqual(['delivery', 'fare']);
      for (const j of SIDE_JOBS[c]) for (const v of j.vehicles) expect(VEHICLE_CONFIGS[v], `${c}/${j.id}/${v}`).toBeDefined();
    }
    expect(jobForVehicle('mumbai', 'auto')!.id).toBe('auto');
    expect(jobForVehicle('mumbai', 'scooter')!.id).toBe('dabba');
    expect(jobForVehicle('bengaluru', 'hatch')!.id).toBe('appcab');
    expect(jobForVehicle('bengaluru', 'scooter')!.id).toBe('food');
    expect(jobForVehicle('sasta', 'taxi')!.id).toBe('taxi');
    expect(jobForVehicle('sasta', 'bike')!.id).toBe('pizza');
    expect(jobForVehicle('sasta', 'heli')).toBeNull();
    expect(jobForVehicle('sasta', 'police')).toBeNull();
  });
});

describe('fare maths', () => {
  it('pays more for longer trips and higher levels (capped at level 30)', () => {
    expect(basePay(600, taxi)).toBeGreaterThan(basePay(200, taxi));
    expect(levelMult(1)).toBe(1);
    expect(levelMult(11)).toBeCloseTo(1.8);
    expect(levelMult(99)).toBe(levelMult(30));
  });
  it('speed tip: 50% when very quick, nothing at or over par', () => {
    const par = parTime(400);
    expect(speedTip(par * 0.5, par)).toBe(0.5);
    expect(speedTip(par * 0.8, par)).toBeCloseTo(0.25);
    expect(speedTip(par, par)).toBe(0);
    expect(speedTip(par * 2, par)).toBe(0);
  });
  it('crash cut grows with damage, capped at 60%', () => {
    expect(crashCut(0)).toBe(0);
    expect(crashCut(10)).toBeCloseTo(0.12);
    expect(crashCut(500)).toBe(0.6);
    expect(crashCut(-5)).toBe(0);
  });
  it('streak bonus +10% per trip in a row, capped at +100%', () => {
    expect(streakBonus(0)).toBe(0);
    expect(streakBonus(3)).toBeCloseTo(0.3);
    expect(streakBonus(40)).toBe(1);
  });
});

describe('tripPay', () => {
  const dist = 400;
  it('a clean, quick fare earns a tip and extends the streak', () => {
    const r = tripPay({ def: taxi, dist, time: parTime(dist) * 0.5, damage: 0, level: 1, streak: 2 });
    expect(r.tip).toBe(0.5);
    expect(r.streak).toBeCloseTo(0.2);
    expect(r.nextStreak).toBe(3);
    expect(r.total).toBe(Math.round(r.base * 1.7));
  });
  it('a crashed fare is cut and a heavy crash breaks the streak', () => {
    const light = tripPay({ def: taxi, dist, time: parTime(dist), damage: 10, level: 1, streak: 4 });
    expect(light.cut).toBeCloseTo(0.12);
    expect(light.nextStreak).toBe(5);
    const heavy = tripPay({ def: taxi, dist, time: parTime(dist), damage: 40, level: 1, streak: 4 });
    expect(heavy.cut).toBeCloseTo(0.48);
    expect(heavy.nextStreak).toBe(0);
    expect(heavy.total).toBeLessThan(light.total);
  });
  it('a late delivery pays half, no tip, and resets the streak', () => {
    const r = tripPay({ def: pizza, dist, time: timeLimit(dist) + 1, damage: 0, level: 1, streak: 6 });
    expect(r).toMatchObject({ late: true, tip: 0, cut: 0.5, streak: 0, nextStreak: 0, bonus: 0 });
    expect(r.total).toBe(Math.round(r.base * 0.5));
    // deliveries don't care about scuffs
    expect(tripPay({ def: pizza, dist, time: 5, damage: 0, level: 1, streak: 0 }).late).toBe(false);
  });
  it('every 5th trip in a row pays a milestone bonus', () => {
    const r = tripPay({ def: taxi, dist, time: parTime(dist), damage: 0, level: 1, streak: MILESTONE_EVERY - 1 });
    expect(r.nextStreak).toBe(MILESTONE_EVERY);
    expect(r.bonus).toBeGreaterThan(0);
    expect(tripPay({ def: taxi, dist, time: parTime(dist), damage: 0, level: 1, streak: 1 }).bonus).toBe(0);
  });
  it('jobs are a steady way to the starter home: tens of trips, not hundreds', () => {
    for (const c of Object.keys(CITIES) as CityId[]) {
      const starter = PROPERTY_CATALOGUE[c].find((p) => p.starter)!;
      // an average (par time, no crash) mid-length trip at level 2 with a modest streak
      const each = tripPay({ def: SIDE_JOBS[c][0], dist: 420, time: parTime(420), damage: 0, level: 2, streak: 2 }).total;
      const trips = starter.price / each;
      expect(trips, c).toBeGreaterThan(15);
      expect(trips, c).toBeLessThan(80);
    }
  });
});

describe('stops', () => {
  it('pickStop picks a node in range (deterministic for a given r)', () => {
    const L = generateCity(layoutParams(CITIES.sasta, null));
    for (const r of [0, 0.37, 0.99]) {
      const i = pickStop(L.nodes, 0, 0, TRIP_MIN, TRIP_MAX, () => r);
      const d = Math.hypot(L.nodes[i].x, L.nodes[i].z);
      expect(d).toBeGreaterThanOrEqual(TRIP_MIN);
      expect(d).toBeLessThanOrEqual(TRIP_MAX);
    }
    expect(pickStop(L.nodes, 0, 0, TRIP_MIN, TRIP_MAX, () => 0.5)).toBe(pickStop(L.nodes, 0, 0, TRIP_MIN, TRIP_MAX, () => 0.5));
  });
  it('falls back to the farthest node in reach when nothing fits', () => {
    const nodes = [{ x: 0, z: 0 }, { x: 10, z: 0 }, { x: 30, z: 0 }];
    expect(pickStop(nodes, 0, 0, 100, 200, () => 0)).toBe(2);
    expect(pickStop(nodes, 0, 0, 100, 5, () => 0)).toBe(0);
  });
  it('kerbAt puts the stop on the corner sidewalk', () => {
    expect(kerbAt({ x: 10, z: 20 }, 14)).toEqual({ x: 18, z: 28 });
  });
});
