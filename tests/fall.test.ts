import { describe, expect, it } from 'vitest';
import { dropHeight, fallDamage, FALL_LETHAL_HEIGHT, FALL_SAFE_HEIGHT } from '../src/character/fallLogic';

describe('fall damage', () => {
  it('recovers the drop height from the impact speed', () => {
    // real gravity: a 3.05 m (10 ft) drop lands at ~7.7 m/s
    expect(dropHeight(7.73, 9.81)).toBeCloseTo(3.05, 1);
    // game gravity 20: the same 3 m drop lands faster but is the same height
    expect(dropHeight(Math.sqrt(2 * 20 * 3), 20)).toBeCloseTo(3, 6);
    expect(dropHeight(-5, 20)).toBe(0);
  });

  it('jumps and small drops are free; it ramps up and a tall drop kills', () => {
    // a normal jump (5.2 m/s up and back down) is well under the safe height
    expect(fallDamage(dropHeight(5.2, 20))).toBe(0);
    expect(fallDamage(FALL_SAFE_HEIGHT)).toBe(0);
    const d6 = fallDamage(6), d10 = fallDamage(10);
    expect(d6).toBeGreaterThan(0);
    expect(d6).toBeLessThan(25);
    expect(d10).toBeGreaterThan(d6);
    expect(d10).toBeGreaterThan(30);
    expect(d10).toBeLessThan(70);
    expect(fallDamage(FALL_LETHAL_HEIGHT)).toBe(100);
    expect(fallDamage(60)).toBe(100);
  });
});

import { bigJump, canOpenChute, chuteVelY, CHUTE_SINK } from '../src/character/fallLogic';

describe('parachute and big jumps', () => {
  it('only opens when there is room under you and you are falling', () => {
    expect(canOpenChute(40, -10)).toBe(true);
    expect(canOpenChute(3, -10)).toBe(false);
    expect(canOpenChute(40, 4)).toBe(false); // still going up
  });
  it('slows the fall to a gentle sink (a safe landing)', () => {
    let vy = -25;
    for (let t = 0; t < 3; t += 1 / 60) vy = chuteVelY(vy, 1 / 60);
    expect(vy).toBeCloseTo(-CHUTE_SINK, 1);
    expect(fallDamage(dropHeight(-vy, 20))).toBe(0);
  });
  it('slow motion is for real jumps only', () => {
    expect(bigJump(30, 6, 0.5)).toBe(true);
    expect(bigJump(10, 6, 0.5)).toBe(false); // too slow
    expect(bigJump(30, 1, 0.5)).toBe(false); // a bump
  });
});
