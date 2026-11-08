import { describe, expect, it } from 'vitest';
import {
  ACHIEVEMENTS, addXp, createProgress, findStash, levelReward, recordStat, STASH_COUNT, validateProgress, xpToNext,
} from '../src/progress/progressLogic';
import { carHitDamage, CAR_HIT_COOLDOWN } from '../src/vehicles/damage';

describe('progression', () => {
  it('levels up with carry-over XP and pays coins per level', () => {
    const p = createProgress();
    const need = xpToNext(1);
    const r = addXp(p, need + 10);
    expect(p.level).toBe(2);
    expect(p.xp).toBe(10);
    expect(r.levels).toEqual([2]);
    expect(r.coins).toBe(levelReward(2));
    // a huge chunk can cross several levels at once
    const r2 = addXp(p, xpToNext(2) + xpToNext(3));
    expect(r2.levels).toEqual([3, 4]);
    expect(addXp(p, 0).levels).toEqual([]);
    expect(addXp(p, -50).levels).toEqual([]);
  });

  it('each level needs more XP than the last', () => {
    for (let l = 1; l < 30; l++) expect(xpToNext(l + 1)).toBeGreaterThan(xpToNext(l));
  });

  it('achievements unlock once, on reaching the stat', () => {
    const p = createProgress();
    expect(recordStat(p, 'bestDrift', 1500)).toEqual([]);
    const got = recordStat(p, 'bestDrift', 2400);
    expect(got.map((a) => a.id)).toEqual(['sensei']);
    expect(recordStat(p, 'bestDrift', 9000)).toEqual([]); // not twice
    // max-stats keep the best, counters add up
    recordStat(p, 'bestDrift', 100);
    expect(p.stats.bestDrift).toBe(9000);
    recordStat(p, 'carsWrecked');
    recordStat(p, 'carsWrecked');
    expect(p.stats.carsWrecked).toBe(2);
  });

  it('stashes are found once each and drive the hunter achievements', () => {
    const p = createProgress();
    expect(findStash(p, 3)).toBe(true);
    expect(findStash(p, 3)).toBe(false);
    expect(findStash(p, STASH_COUNT)).toBe(false);
    const unlocked: string[] = [];
    for (let i = 0; i < STASH_COUNT; i++) {
      findStash(p, i);
      unlocked.push(...recordStat(p, 'stashes').map((a) => a.id));
    }
    expect(unlocked).toEqual(['hunter', 'everycorner']);
  });

  it('every achievement has unique id, hint and a positive goal', () => {
    expect(new Set(ACHIEVEMENTS.map((a) => a.id)).size).toBe(ACHIEVEMENTS.length);
    for (const a of ACHIEVEMENTS) {
      expect(a.need).toBeGreaterThan(0);
      expect(a.hint.length).toBeGreaterThan(0);
      expect(a.xp).toBeGreaterThan(0);
    }
  });

  it('validates saved progress', () => {
    expect(validateProgress(null)).toEqual(createProgress());
    const v = validateProgress({ xp: 50, level: 3, stats: { bestAir: 2.5, bogus: 'x' }, achievements: ['badge', 'nope', 'badge'], stashes: [1, 1, 99, -1, 2] });
    expect(v.level).toBe(3);
    expect(v.xp).toBe(50);
    expect(v.stats.bestAir).toBe(2.5);
    expect(v.achievements).toEqual(['badge']);
    expect(v.stashes).toEqual([1, 2]);
  });
});

describe('getting hit by a car on foot', () => {
  it('a slow nudge barely hurts; even a fast hit never one-shots full health', () => {
    expect(carHitDamage(3)).toBe(0);
    expect(carHitDamage(8)).toBeLessThan(20);
    expect(carHitDamage(20)).toBeLessThan(40); // 72 km/h
    expect(carHitDamage(60)).toBeLessThanOrEqual(70);
    expect(carHitDamage(-20)).toBe(carHitDamage(20));
    expect(CAR_HIT_COOLDOWN).toBeGreaterThanOrEqual(0.5); // one hit per contact, not one per physics step
  });
});
