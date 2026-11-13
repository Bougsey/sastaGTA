import { describe, expect, it } from 'vitest';
import { nextGap, shoutLine, THIEF_GAP, THIEF_SPEED, thiefReward } from '../src/ai/thiefLogic';

describe('bag snatchers', () => {
  it('events are minutes apart', () => {
    expect(nextGap(0)).toBe(THIEF_GAP[0]);
    expect(nextGap(0.999)).toBeLessThan(THIEF_GAP[1]);
  });
  it('a thief is catchable on foot (slower than a sprint, faster than a jog)', () => {
    expect(THIEF_SPEED).toBeLessThan(7);
    expect(THIEF_SPEED).toBeGreaterThan(4.6);
  });
  it('grabbing pays best, killing least', () => {
    const g = thiefReward('grab', 'usa'), k = thiefReward('knocked', 'usa'), x = thiefReward('killed', 'usa');
    expect(g.money).toBeGreaterThan(k.money);
    expect(k.money).toBeGreaterThan(x.money);
    expect(g.xp).toBeGreaterThan(x.xp);
  });
  it('shouts in the local style', () => {
    expect(shoutLine('india', 0)).toContain('Chor');
    expect(shoutLine('usa', 0)).toContain('thief');
  });
});
