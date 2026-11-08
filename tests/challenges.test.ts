import { describe, expect, it } from 'vitest';
import { CHALLENGE_TEMPLATES, challengeEvent, dailyChallenges, dayIndex, loadChallenges } from '../src/progress/challengeLogic';

describe('daily challenges', () => {
  it('three different challenges per day, the same for everyone on that day', () => {
    const a = dailyChallenges(20000), b = dailyChallenges(20000), c = dailyChallenges(20001);
    expect(a).toEqual(b);
    expect(a.list.length).toBe(3);
    expect(new Set(a.list.map((x) => x.kind)).size).toBe(3);
    // across a month every kind shows up and days differ
    const kinds = new Set<string>();
    let differs = false;
    for (let d = 20000; d < 20030; d++) {
      const s = dailyChallenges(d);
      s.list.forEach((x) => kinds.add(x.kind));
      if (JSON.stringify(s.list) !== JSON.stringify(a.list)) differs = true;
    }
    expect(kinds.size).toBe(CHALLENGE_TEMPLATES.length);
    expect(differs || JSON.stringify(c) !== JSON.stringify(a)).toBe(true);
  });
  it('max challenges keep the best, sum challenges add up; each completes once', () => {
    const s = { day: 1, list: [{ kind: 'drift' as const, target: 2500, progress: 0, done: false }, { kind: 'hydrant' as const, target: 3, progress: 0, done: false }] };
    expect(challengeEvent(s, 'drift', 2000)).toEqual([]);
    expect(challengeEvent(s, 'drift', 900)).toEqual([]);
    expect(s.list[0].progress).toBe(2000);
    expect(challengeEvent(s, 'drift', 2600).length).toBe(1);
    expect(challengeEvent(s, 'drift', 9000)).toEqual([]); // already done
    challengeEvent(s, 'hydrant', 1);
    challengeEvent(s, 'hydrant', 1);
    expect(challengeEvent(s, 'hydrant', 1).length).toBe(1);
  });
  it('saved progress survives a reload the same day and resets on a new day', () => {
    const today = dayIndex(Date.UTC(2026, 10, 8, 12));
    const s = dailyChallenges(today);
    s.list[0].progress = s.list[0].target / 2;
    const again = loadChallenges(JSON.parse(JSON.stringify(s)), today);
    expect(again.list[0].progress).toBe(s.list[0].target / 2);
    const tomorrow = loadChallenges(JSON.parse(JSON.stringify(s)), today + 1);
    expect(tomorrow.day).toBe(today + 1);
    expect(tomorrow.list.every((c) => c.progress === 0)).toBe(true);
    expect(loadChallenges('garbage', today)).toEqual(dailyChallenges(today));
  });
});
