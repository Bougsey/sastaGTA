import { describe, expect, it } from 'vitest';
import { BRAKE_FRONT, BRAKE_REAR, handbrakeRecovery, HANDBRAKE_RECOVERY, rearGripBias, slideDamping } from '../src/vehicles/gripLogic';

describe('grip tuning', () => {
  it('gives the rear more grip than the front in Grip style, most for rear-drive', () => {
    expect(rearGripBias('rear', 'grip')).toBeGreaterThan(rearGripBias('front', 'grip'));
    expect(rearGripBias('front', 'grip')).toBeGreaterThan(rearGripBias('all', 'grip'));
    expect(rearGripBias('all', 'grip')).toBeGreaterThan(1);
    expect(rearGripBias('rear', 'drift')).toBe(1);
  });
  it('biases the brakes 65/35 front/rear', () => {
    expect(BRAKE_FRONT / (BRAKE_FRONT + BRAKE_REAR)).toBeCloseTo(0.65, 6);
  });
  it('brings rear grip back smoothly after the handbrake', () => {
    expect(handbrakeRecovery(0, 0.3)).toBeCloseTo(0.3, 6);
    expect(handbrakeRecovery(HANDBRAKE_RECOVERY / 2, 0.3)).toBeCloseTo(0.65, 6);
    expect(handbrakeRecovery(HANDBRAKE_RECOVERY, 0.3)).toBe(1);
    let prev = 0;
    for (let t = 0; t <= HANDBRAKE_RECOVERY; t += 0.01) {
      const v = handbrakeRecovery(t, 0.3);
      expect(v).toBeGreaterThanOrEqual(prev);
      prev = v;
    }
  });
  it('straightens unintended slides only', () => {
    expect(slideDamping(0.1, false, 'grip', 1 / 60)).toBe(0); // ~6°: normal cornering
    expect(slideDamping(0.5, false, 'grip', 1 / 60)).toBeGreaterThan(0); // ~29°: a slide
    expect(slideDamping(0.5, true, 'grip', 1 / 60)).toBe(0); // handbrake: intended
    expect(slideDamping(0.5, false, 'drift', 1 / 60)).toBe(0); // drift style: allowed
  });
});
