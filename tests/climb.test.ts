import { describe, expect, it } from 'vitest';
import { canClimb, climbDuration, climbPath, CLIMB_MAX } from '../src/character/climbLogic';

describe('ledge climbing', () => {
  it('climbs car roofs and walls but not kerbs or buildings', () => {
    expect(canClimb(0.2)).toBe(false); // a kerb: just walk
    expect(canClimb(1.5)).toBe(true); // car roof
    expect(canClimb(2.3)).toBe(true); // wall
    expect(canClimb(CLIMB_MAX + 0.5)).toBe(false); // a building
  });
  it('rises first, then moves over the edge, and ends on top', () => {
    expect(climbPath(0.3).fwd).toBe(0);
    expect(climbPath(0.65).up).toBeCloseTo(1);
    const end = climbPath(1);
    expect(end.up).toBeCloseTo(1);
    expect(end.fwd).toBeCloseTo(1);
    expect(climbDuration(2.2)).toBeGreaterThan(climbDuration(0.8));
  });
});
