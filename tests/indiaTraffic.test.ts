import { describe, expect, it } from 'vitest';
import { busStopAhead, creepSpeed, driverTraits, followGap, isPeak, junctionYield, kindOf, lateralTarget, peakFactor, pedLane, probeHalfWidth } from '../src/ai/indiaTraffic';
import { mulberry } from '../src/world/india/buildingGen';

describe('India traffic rules', () => {
  it('the bigger / bolder vehicle wins a nose-in; equals never deadlock', () => {
    const bus = { kind: 'bus' as const, bold: 0.5, dist: 8 };
    const bike = { kind: 'bike' as const, bold: 0.5, dist: 8 };
    expect(junctionYield(bike, bus, false)).toBe(true);
    expect(junctionYield(bus, bike, true)).toBe(false);
    // whoever is already nosed in (much nearer) gets through even if smaller
    expect(junctionYield({ ...bus, dist: 18 }, { ...bike, bold: 1, dist: 1 }, false)).toBe(true);
    // exact tie: exactly one of the two gives way
    const car = { kind: 'car' as const, bold: 0.4, dist: 6 };
    expect(junctionYield(car, car, true)).not.toBe(junctionYield(car, car, false));
    // the loser creeps forward instead of stopping dead
    expect(creepSpeed(8)).toBeGreaterThan(0.5);
    expect(creepSpeed(1)).toBeGreaterThan(0);
  });

  it('two-wheelers filter through gaps; nobody leaves the road', () => {
    const t = { bold: 0.5, weave: 0.8, wrongSide: false };
    const half = 4.5, lane = 2.25;
    const centre = lateralTarget('bike', lane, half, t, 0, true, -1, false);
    const kerb = lateralTarget('bike', lane, half, t, 0, true, 1, false);
    expect(centre).toBeLessThan(lane - 1);
    expect(kerb).toBeGreaterThan(lane + 1);
    for (const k of ['bike', 'auto', 'car', 'bus', 'truck'] as const) {
      for (let d = -1; d <= 1; d += 0.5) for (const b of [true, false]) for (const s of [-1, 1]) {
        const off = lateralTarget(k, lane, half, driverTraits(k, mulberry(d + 2)), d, b, s, false);
        expect(off).toBeGreaterThan(0); // our side of the centre line
        expect(off).toBeLessThan(half);
      }
    }
    // a wrong-side rider is over the centre line
    expect(lateralTarget('bike', lane, half, t, 0, false, 1, true)).toBeLessThan(0);
    expect(probeHalfWidth('bike')).toBeLessThan(probeHalfWidth('car'));
    expect(followGap('bike', 1)).toBeLessThan(followGap('bus', 0));
    expect(kindOf('scooter', true)).toBe('bike');
    expect(kindOf('bus', false)).toBe('bus');
  });

  it('buses see stops ahead on their own kerb only', () => {
    // heading +z: the lane / kerb side is (-fz, fx) = (-1, 0)
    expect(busStopAhead(0, 0, 0, 1, -6, 5, 4.5, 3.5)).toBeCloseTo(5);
    expect(busStopAhead(0, 0, 0, 1, 6, 5, 4.5, 3.5)).toBe(-1); // other side of the road
    expect(busStopAhead(0, 0, 0, 1, -6, -5, 4.5, 3.5)).toBe(-1); // behind
  });

  it('peak hours are jammed, late night is quiet', () => {
    expect(peakFactor(9.5)).toBeGreaterThan(1.5);
    expect(peakFactor(19)).toBeGreaterThan(1.5);
    expect(peakFactor(14)).toBeGreaterThan(0.9);
    expect(peakFactor(14)).toBeLessThan(1.3);
    expect(peakFactor(2)).toBeLessThan(0.45);
    expect(isPeak(9)).toBe(true);
    expect(isPeak(3)).toBe(false);
    for (let h = 0; h < 24; h += 0.25) expect(peakFactor(h)).toBeGreaterThanOrEqual(0.3);
  });

  it('a good share of people walk at the kerb or on the road edge', () => {
    const lanes = Array.from({ length: 100 }, (_, i) => pedLane(i / 100, 3.5));
    expect(lanes.filter((l) => l < 0).length).toBeGreaterThan(20);
    expect(lanes.filter((l) => l < 1).length).toBeGreaterThan(45);
    expect(Math.max(...lanes)).toBeLessThan(3.5);
  });
});
