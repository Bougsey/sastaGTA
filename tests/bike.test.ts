import { describe, expect, it } from 'vitest';
import {
  frontOnlyLimitG, rearOnlyLimitG,
  BIKE_MU, bikeBrakeStep, bikeDecel, bikePitch, createBikeBrakes, G, gripLeft, lowside, LOWSIDE_TIME,
} from '../src/vehicles/bikeLogic';

describe('bike braking (friction circle)', () => {
  it('brake limits follow the textbook formulas', () => {
    // dynamotion.it example: p 1.4, h 0.7, b 0.7, mu 0.8 -> rear-only ~0.29 g
    expect(rearOnlyLimitG(0.8)).toBeCloseTo(0.286, 2);
    // front alone is capped by pitching over the front wheel at 1 g (b/h)
    expect(frontOnlyLimitG(1.1)).toBeCloseTo(1, 6);
    expect(frontOnlyLimitG(0.8)).toBeLessThan(1);
  });

  it('squeezes in progressively and releases fast', () => {
    const s = createBikeBrakes();
    bikeBrakeStep(s, 1, 0, 0.1);
    expect(s.front).toBeGreaterThan(0.2);
    expect(s.front).toBeLessThan(0.4);
    for (let k = 0; k < 10; k++) bikeBrakeStep(s, 1, 0, 0.1);
    expect(s.front).toBe(1);
    bikeBrakeStep(s, 0, 0, 0.1);
    expect(s.front).toBeLessThan(0.3);
  });

  it('stops a 100 km/h bike in a realistic distance (about 1 g, ~40 m)', () => {
    const s = createBikeBrakes();
    let v = 27.8, x = 0, t = 0;
    const dt = 1 / 60;
    while (v > 0 && t < 10) {
      bikeBrakeStep(s, 1, 0, dt);
      v = Math.max(0, v - bikeDecel(s, 0, 0).decel * dt);
      x += v * dt;
      t += dt;
    }
    expect(x).toBeGreaterThan(36);
    expect(x).toBeLessThan(48);
    // rear brake alone takes much longer
    const r = createBikeBrakes();
    let vr = 27.8, xr = 0;
    while (vr > 0) {
      bikeBrakeStep(r, 0, 1, dt);
      vr = Math.max(0, vr - bikeDecel(r, 0, 0).decel * dt);
      xr += vr * dt;
    }
    expect(xr).toBeGreaterThan(x * 1.8);
  });

  it('shares one grip budget between cornering and braking', () => {
    expect(gripLeft(0)).toBeCloseTo(BIKE_MU * G, 6);
    expect(gripLeft(BIKE_MU * G)).toBe(0);
    expect(gripLeft(6)).toBeLessThan(gripLeft(2));
    const s = createBikeBrakes();
    s.front = 1;
    expect(bikeDecel(s, 0, 0).frontOver).toBe(false); // straight line: full front brake is fine
    expect(bikeDecel(s, 9, 0).frontOver).toBe(true); // leaned hard: same brake locks the front
    expect(bikeDecel(s, 9, 0).decel).toBeLessThan(gripLeft(9) + 1e-9);
  });

  it('lowsides only after a sustained front lock while leaned at speed', () => {
    const s = createBikeBrakes();
    expect(lowside(s, true, LOWSIDE_TIME * 0.5, 20, 0.5)).toBe(false); // a blip
    expect(lowside(s, true, LOWSIDE_TIME, 20, 0.5)).toBe(true);
    const u = createBikeBrakes();
    expect(lowside(u, true, 1, 20, 0.05)).toBe(false); // upright: no tuck
    const slow = createBikeBrakes();
    expect(lowside(slow, true, 1, 3, 0.6)).toBe(false); // walking pace
  });

  it('dives under braking, stoppies at the limit, wheelies off the line', () => {
    expect(bikePitch(0.5 * G, 0.5, 0, 20)).toBeLessThan(0);
    expect(bikePitch(1.0 * G, 1, 0, 20)).toBeLessThan(bikePitch(0.8 * G, 0.8, 0, 20));
    expect(bikePitch(0, 0, 1, 5)).toBeGreaterThan(0.1);
    expect(bikePitch(0, 0, 1, 20)).toBe(0);
  });
});

import { cleanLanding, createWheelie, trickResult, wheelieStep, WHEELIE_LOOP_OUT } from '../src/vehicles/bikeLogic';

describe('bike stunts', () => {
  const sim = (lean: number, throttle: number, brake: number, speed: number, secs: number, s = createWheelie()) => {
    let ev: string | null = null;
    for (let t = 0; t < secs && !ev; t += 1 / 60) ev = wheelieStep(s, lean, throttle, brake, speed, 1 / 60);
    return { s, ev };
  };
  it('the front stays down when just riding', () => {
    expect(sim(0, 1, 0, 25, 2).s.angle).toBe(0);
  });
  it('leaning back on the throttle pops a wheelie, the brake brings it down', () => {
    const { s } = sim(1, 0.7, 0, 10, 0.6);
    expect(s.angle).toBeGreaterThan(0.2);
    const r = sim(0, 0, 1, 10, 2, s);
    expect(r.s.angle).toBe(0);
  });
  it('full throttle leaning back for too long loops out', () => {
    expect(sim(1, 1, 0, 5, 4).ev).toBe('loop');
  });
  it('a long wheelie scores its distance when it ends', () => {
    const s = createWheelie();
    // feather it: lean back with half throttle, then let it down
    let ended = false;
    for (let t = 0; t < 6; t += 1 / 60) {
      const thr = s.angle > 0.5 ? 0.2 : 0.75;
      if (wheelieStep(s, 1, thr, 0, 15, 1 / 60) === 'loop') break;
    }
    expect(s.angle).toBeLessThan(WHEELIE_LOOP_OUT);
    const d = s.dist;
    expect(d).toBeGreaterThan(20);
    for (let t = 0; t < 3 && !ended; t += 1 / 60) ended = wheelieStep(s, 0, 0, 1, 15, 1 / 60) === 'ended';
    expect(ended).toBe(true);
  });
  it('names air tricks and checks the landing', () => {
    expect(trickResult({ pitch: -2 * Math.PI * 1.05, yaw: 0 }).name).toBe('BACKFLIP');
    expect(trickResult({ pitch: 4 * Math.PI, yaw: 0 }).name).toBe('FRONTFLIP x2');
    expect(trickResult({ pitch: 0, yaw: 2 * Math.PI * 0.9 }).name).toBe('360');
    expect(trickResult({ pitch: 0.4, yaw: 0.5 }).name).toBe('');
    expect(cleanLanding(0.95)).toBe(true);
    expect(cleanLanding(-0.2)).toBe(false);
  });
});

import { AIR_TRICK_DELAY, isRealJump } from '../src/vehicles/bikeLogic';
describe('bumps are not jumps', () => {
  it('a wheel-off over a kerb or pothole does not arm air tricks or the landing check', () => {
    expect(isRealJump(1 / 60)).toBe(false);
    expect(isRealJump(0.2)).toBe(false);
    expect(isRealJump(AIR_TRICK_DELAY)).toBe(true);
  });
  it('a slightly crooked landing is still a landing', () => {
    expect(cleanLanding(Math.cos(1.0))).toBe(true); // 57°
  });
});
