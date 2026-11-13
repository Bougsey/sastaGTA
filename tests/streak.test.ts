import { describe, expect, it } from 'vitest';
import { NO_STREAK, streakReward, validateStreak, visit } from '../src/progress/streakLogic';

describe('daily streak', () => {
  it('first visit starts a streak and pays', () => {
    const r = visit(NO_STREAK, 100);
    expect(r.streak).toEqual({ lastDay: 100, count: 1, best: 1 });
    expect(r.reward).toBe(streakReward(1));
  });
  it('same day pays nothing; next day grows; a gap resets', () => {
    const a = visit(NO_STREAK, 100).streak;
    expect(visit(a, 100).reward).toBe(0);
    const b = visit(a, 101).streak;
    expect(b.count).toBe(2);
    const c = visit(b, 105).streak;
    expect(c.count).toBe(1);
    expect(c.best).toBe(2);
  });
  it('reward caps after a week', () => {
    expect(streakReward(30)).toBe(streakReward(7));
  });
  it('validates', () => {
    expect(validateStreak({ lastDay: 'x', count: -3 })).toEqual({ lastDay: -1, count: 0, best: 0 });
  });
});
