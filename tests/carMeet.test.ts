import { describe, expect, it } from 'vitest';
import { MEET_GAP, meetLineup, nextMeet } from '../src/world/carMeetLogic';

describe('car meets', () => {
  it('lines up fast cars in loud colours', () => {
    let s = 3;
    const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const l = meetLineup(5, r);
    expect(l).toHaveLength(5);
    for (const c of l) expect(['super', 'sports', 'muscle']).toContain(c.id);
  });
  it('a few minutes apart', () => {
    expect(nextMeet(0)).toBe(MEET_GAP[0]);
    expect(nextMeet(0.99)).toBeLessThan(MEET_GAP[1]);
  });
});
