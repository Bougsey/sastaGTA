import { describe, expect, it } from 'vitest';
import { createStunts, NITRO_BURN_TIME, slipAngle, tickStunts, type StuntInput } from '../src/vehicles/stunts';

const dt = 1 / 60;
const inp = (o: Partial<StuntInput> = {}): StuntInput => ({ vx: 0, vz: 20, fx: 0, fz: 1, x: 0, z: 0, wheels: 4, crashed: false, wantBoost: false, alive: true, ...o });
// sliding: heading rotated ~0.6 rad from travel
const slide = (o: Partial<StuntInput> = {}) => inp({ fx: Math.sin(0.6), fz: Math.cos(0.6), ...o });

function run(s: ReturnType<typeof createStunts>, seconds: number, i: StuntInput) {
  const evs = [];
  for (let k = 0; k < Math.round(seconds / dt); k++) {
    const e = tickStunts(s, dt, i);
    if (e) evs.push(e);
  }
  return evs;
}

describe('stunts', () => {
  it('slip angle', () => {
    expect(slipAngle(0, 10, 0, 1)).toBeCloseTo(0);
    expect(slipAngle(10, 0, 0, 1)).toBeCloseTo(Math.PI / 2);
    expect(slipAngle(0, 0.1, 1, 0)).toBe(0); // too slow to count
  });

  it('a clean drift banks cash and nitro, with a growing combo', () => {
    const s = createStunts();
    const n0 = s.nitro;
    expect(run(s, 4.5, slide())).toEqual([]);
    expect(s.combo).toBe(3);
    const evs = run(s, 1, inp()); // straighten out
    expect(evs.length).toBe(1);
    expect(evs[0].kind).toBe('drift');
    if (evs[0].kind === 'drift') expect(evs[0].cash).toBeGreaterThan(0);
    expect(s.nitro).toBeGreaterThan(n0);
    expect(s.drifting).toBe(false);
  });

  it('crashing mid-drift loses the points', () => {
    const s = createStunts();
    run(s, 2, slide());
    const evs = run(s, dt, slide({ crashed: true }));
    expect(evs[0]?.kind).toBe('driftLost');
    expect(run(s, 1, inp())).toEqual([]);
  });

  it('spinning out or going slowly is not a drift', () => {
    const s = createStunts();
    expect(run(s, 3, inp({ fx: 1, fz: 0.0 }))).toEqual([]); // 90° = spin
    expect(s.drifting).toBe(false);
    run(s, 3, slide({ vz: 5 }));
    expect(s.drifting).toBe(false);
  });

  it('airtime pays on landing', () => {
    const s = createStunts();
    run(s, 1.5, inp({ wheels: 0 }));
    const evs = run(s, dt, inp({ wheels: 4, z: 30 }));
    expect(evs[0]?.kind).toBe('air');
    if (evs[0]?.kind === 'air') {
      expect(evs[0].time).toBeCloseTo(1.5, 1);
      expect(evs[0].dist).toBeCloseTo(30);
    }
    // tiny hop = nothing
    run(s, 0.3, inp({ wheels: 0 }));
    expect(run(s, dt, inp())).toEqual([]);
  });

  it('nitro burns over NITRO_BURN_TIME and stops at empty', () => {
    const s = createStunts();
    s.nitro = 1;
    run(s, NITRO_BURN_TIME / 2, inp({ wantBoost: true }));
    expect(s.nitro).toBeCloseTo(0.5, 1);
    run(s, NITRO_BURN_TIME, inp({ wantBoost: true }));
    expect(s.nitro).toBeLessThan(0.1);
    expect(s.boosting).toBe(false); // can't restart until there's 10% charge
    s.nitro = 0.2;
    tickStunts(s, dt, inp({ wantBoost: true }));
    expect(s.boosting).toBe(true);
  });
});

import { rampLayout, wedgePoints } from '../src/world/Ramps';
import { generateCity } from '../src/world/CityGen';

describe('stunt park ramps', () => {
  const L = generateCity({ seed: 1337 });
  const ramps = rampLayout(L);
  const margin = 60; // City boundary walls sit at half + 60

  it('every ramp sits on the outer grass strip, fully inside the boundary walls', () => {
    for (const r of ramps) {
      const pts = wedgePoints(r);
      const c = Math.cos(r.yaw), s = Math.sin(r.yaw);
      for (let k = 0; k < pts.length; k += 3) {
        const wx = r.x + pts[k] * c + pts[k + 2] * s;
        const wz = r.z - pts[k] * s + pts[k + 2] * c;
        expect(Math.abs(wx)).toBeLessThan(L.half + margin - 3);
        expect(Math.abs(wz)).toBeLessThan(L.half + margin - 3);
        // outside the road grid (outer road edge = half), so traffic is never blocked
        expect(Math.max(Math.abs(wx), Math.abs(wz))).toBeGreaterThan(L.half + 4);
      }
    }
  });

  it('ramps do not overlap and are drivable (slope under ~20°)', () => {
    for (const r of ramps) expect(Math.atan2(r.height, r.length)).toBeLessThan((21 * Math.PI) / 180);
    for (let i = 0; i < ramps.length; i++)
      for (let j = i + 1; j < ramps.length; j++)
        expect(Math.hypot(ramps[i].x - ramps[j].x, ramps[i].z - ramps[j].z)).toBeGreaterThan(20);
  });
});

import { inRampCorridor } from '../src/world/Ramps';
describe('ramp corridors', () => {
  const r = { x: 0, z: 0, yaw: Math.PI / 2, length: 10, width: 6, height: 2 }; // rises toward +x
  it('covers run-up, ramp and landing lane only', () => {
    expect(inRampCorridor(-50, 0, [r])).toBe(true); // run-up
    expect(inRampCorridor(5, 2, [r])).toBe(true); // on the ramp
    expect(inRampCorridor(80, -3, [r])).toBe(true); // landing
    expect(inRampCorridor(0, 20, [r])).toBe(false); // beside it
    expect(inRampCorridor(-100, 0, [r])).toBe(false); // far behind
  });
});

import { canRespray, garageLayout, inGarage, nearGarage, resprayPrice } from '../src/world/resprayLogic';
import { generateCity as genCity } from '../src/world/CityGen';
import { inRampCorridor as inCorridor, rampLayout as layoutRamps } from '../src/world/Ramps';

describe('respray garages', () => {
  const L = genCity({ seed: 1337 });
  const gs = garageLayout(L);
  it('sit on the verge, clear of the stunt lanes, with the floor inside', () => {
    const ramps = layoutRamps(L);
    for (const g of gs) {
      expect(Math.abs(g.x)).toBeGreaterThan(L.half);
      expect(inCorridor(g.x, g.z, ramps)).toBe(false);
      expect(inGarage(g, g.x, g.z)).toBe(true);
      expect(nearGarage(gs, g.x, g.z)).toBe(true);
      // the open side faces the city (toward x = 0)
      expect(Math.sign(Math.sin(g.yaw))).toBe(-Math.sign(g.x));
      // 10 m out of the door is outside
      expect(inGarage(g, g.x + Math.sin(g.yaw) * 10, g.z + Math.cos(g.yaw) * 10)).toBe(false);
    }
  });
  it('only works while the cops cannot see you, and costs more per star', () => {
    const base = { stars: 3, sinceSeen: 5, money: 10000, cooldown: 0, carHealth: 80 };
    expect(canRespray(base)).toBe('ok');
    expect(canRespray({ ...base, sinceSeen: 0.2 })).toBe('seen');
    expect(canRespray({ ...base, stars: 0, sinceSeen: 0 })).toBe('ok'); // no heat: just a repair shop
    expect(canRespray({ ...base, money: resprayPrice(3) - 1 })).toBe('broke');
    expect(canRespray({ ...base, cooldown: 3 })).toBe('cooldown');
    expect(canRespray({ ...base, carHealth: 0 })).toBe('wrecked');
    expect(resprayPrice(4)).toBeGreaterThan(resprayPrice(1));
  });
});
