import { describe, expect, it } from 'vitest';
import { airArrival, squadSpot } from '../src/ai/armyLogic';
import { AIRSPACE_STARS, heatFor, MAX_STARS, policeBudget, starsForHeat } from '../src/ai/wanted';
import { airspaceViolation, completeTrip, createTravel } from '../src/world/travelLogic';

describe('6-7 stars: the army', () => {
  it('goes up to seven stars, with soldiers only at 6+', () => {
    expect(MAX_STARS).toBe(7);
    expect(starsForHeat(heatFor(7))).toBe(7);
    expect(starsForHeat(heatFor(AIRSPACE_STARS))).toBe(6);
    expect(policeBudget(5).soldiers).toBe(0);
    expect(policeBudget(6).soldiers).toBeGreaterThan(0);
    expect(policeBudget(7).soldiers).toBeGreaterThan(policeBudget(6).soldiers);
  });
  it('squads land a fair way off, inside the city', () => {
    for (const r of [0, 0.3, 0.77, 0.99]) {
      const s = squadSpot(0, 0, r, 400);
      const d = Math.hypot(s.x, s.z);
      expect(d).toBeGreaterThanOrEqual(44);
      expect(d).toBeLessThanOrEqual(71);
    }
    const edge = squadSpot(395, 0, 0.25, 400);
    expect(edge.x).toBeLessThanOrEqual(392);
  });
  it('arrive over the edge, heading into the city', () => {
    const a = airArrival(400, false);
    expect(a.x).toBeLessThan(-400);
    expect(Math.sin(a.yaw)).toBeCloseTo(1); // facing +x, toward the centre
  });
});

describe('flying in without a visa', () => {
  it('is an airspace violation and leaves you without papers', () => {
    const t = createTravel();
    expect(airspaceViolation(t, 'sasta', 'mumbai')).toBe(true);
    completeTrip(t, 'sasta', 'mumbai', 'plane');
    expect(t.illegal.india).toBe(true);
    expect(airspaceViolation(t, 'mumbai', 'bengaluru')).toBe(false); // same country
  });
});
