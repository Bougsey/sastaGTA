import { describe, expect, it } from 'vitest';
import { callOutcome, reward, targetCar, targetCruise } from '../src/missions/vigilanteLogic';

const base = { healthShare: 1, exploded: false, stoppedFor: 0, dist: 40, time: 10 };

describe('vigilante', () => {
  it('ends when the suspect is wrecked, gives up or gets away', () => {
    expect(callOutcome(base)).toBeNull();
    expect(callOutcome({ ...base, healthShare: 0.2 })).toBe('wrecked');
    expect(callOutcome({ ...base, exploded: true })).toBe('wrecked');
    expect(callOutcome({ ...base, stoppedFor: 3, dist: 5 })).toBe('surrendered');
    expect(callOutcome({ ...base, stoppedFor: 3, dist: 50 })).toBeNull();
    expect(callOutcome({ ...base, dist: 400 })).toBe('escaped');
    expect(callOutcome({ ...base, time: 999 })).toBe('escaped');
  });
  it('gets harder and pays more', () => {
    expect(targetCruise(5)).toBeGreaterThan(targetCruise(1));
    expect(reward(4).money).toBeGreaterThan(reward(1).money);
    expect(['sedan', 'hatch']).toContain(targetCar(1, 0.5));
    expect(['sports', 'muscle', 'super']).toContain(targetCar(6, 0.5));
  });
});
