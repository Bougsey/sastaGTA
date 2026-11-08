import { describe, expect, it } from 'vitest';
import { bodyStep, createBodyMotion, ROAD_CAR, SPORTS_CAR, TALL_VAN } from '../src/vehicles/bodyMotion';

const run = (aLong: number, aLat: number, s = ROAD_CAR, secs = 3) => {
  const b = createBodyMotion();
  let peak = 0;
  for (let t = 0; t < secs; t += 1 / 60) {
    bodyStep(b, aLong, aLat, s, 1 / 60);
    peak = Math.max(peak, Math.abs(b.pitch), Math.abs(b.roll));
  }
  return { b, peak };
};

describe('body motion on the suspension', () => {
  it('dives under braking, squats under acceleration', () => {
    expect(run(-9.81, 0).b.pitch).toBeCloseTo(-ROAD_CAR.pitchPerG, 3);
    expect(run(4, 0).b.pitch).toBeGreaterThan(0);
  });

  it('rolls away from the turn, more in a van than a sports car', () => {
    const left = run(0, 8).b.roll; // pushed toward +X
    expect(left).toBeLessThan(0);
    expect(Math.abs(run(0, 8, TALL_VAN).b.roll)).toBeGreaterThan(Math.abs(run(0, 8, SPORTS_CAR).b.roll));
  });

  it('overshoots a little then settles (damped, not floaty or rigid)', () => {
    const { b, peak } = run(-9.81, 0, ROAD_CAR, 4);
    expect(peak).toBeGreaterThan(Math.abs(b.pitch)); // a small overshoot
    expect(peak).toBeLessThan(Math.abs(b.pitch) * 1.4);
    expect(Math.abs(b.pitchVel)).toBeLessThan(1e-3); // settled
  });

  it('stays bounded in a crash-sized spike', () => {
    expect(run(-200, 200).peak).toBeLessThanOrEqual(0.14);
  });
});
