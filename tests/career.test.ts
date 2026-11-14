import { describe, expect, it } from 'vitest';
import {
  accuracy, achievementViews, backupFileName, careerSections, defaultProfile, fmtDistance, fmtDuration, playStyle,
  rankTitle, unwrapBackup, validateProfile, wrapBackup,
} from '../src/progress/careerLogic';
import { createProgress, recordStat } from '../src/progress/progressLogic';

describe('career formatting', () => {
  it('formats distance and time', () => {
    expect(fmtDistance(0)).toBe('0 m');
    expect(fmtDistance(640)).toBe('640 m');
    expect(fmtDistance(12_345)).toBe('12.3 km');
    expect(fmtDistance(250_000)).toBe('250 km');
    expect(fmtDuration(42)).toBe('42s');
    expect(fmtDuration(600)).toBe('10m');
    expect(fmtDuration(3 * 3600 + 5 * 60)).toBe('3h 5m');
  });
  it('accuracy is null before any shot and capped at 100', () => {
    expect(accuracy(0, 0)).toBeNull();
    expect(accuracy(10, 4)).toBe(40);
    expect(accuracy(3, 9)).toBe(100);
  });
  it('rank grows with level', () => {
    expect(rankTitle(1)).toBe('Street Rookie');
    expect(rankTitle(10)).toBe('Enforcer');
    expect(rankTitle(99)).toBe('Legend of the City');
  });
  it('play style picks the dominant habit', () => {
    expect(playStyle({})).toBe('Fresh in town');
    expect(playStyle({ distFlown: 30_000 })).toBe('Pilot');
    expect(playStyle({ carsJacked: 40 })).toBe('Car thief');
  });
});

describe('profile', () => {
  it('validates stored profiles field by field', () => {
    const fb = defaultProfile(1000, 0.3);
    expect(validateProfile(null, fb)).toEqual(fb);
    expect(validateProfile({ name: '<script>', color: 'red', since: -4 }, fb)).toEqual(fb);
    expect(validateProfile({ name: 'Raju  Bhai', color: fb.color, since: 5 }, fb)).toEqual({ name: 'Raju Bhai', color: fb.color, since: 5, look: fb.look, streak: fb.streak, petName: '' });
  });
});

describe('dashboard data', () => {
  it('builds sections and achievement progress', () => {
    const p = createProgress();
    recordStat(p, 'distDriven', 50_000);
    recordStat(p, 'shots', 20);
    recordStat(p, 'shotsHit', 5);
    const secs = careerSections(p);
    expect(secs.map((s) => s.title)).toEqual(['Time & travel', 'Crime', 'Combat', 'Skill', 'Street life']);
    expect(secs[0].rows.find((r) => r.label === 'Driven')!.value).toBe('50.0 km');
    expect(secs[2].rows.find((r) => r.label === 'Accuracy')!.value).toBe('25%');
    const road = achievementViews(p).find((x) => x.a.id === 'roadtrip')!;
    expect(road.got).toBe(false);
    expect(road.progress).toBeCloseTo(0.5);
    recordStat(p, 'distDriven', 60_000);
    expect(achievementViews(p).find((x) => x.a.id === 'roadtrip')!.got).toBe(true);
  });
  it('top speed keeps the best', () => {
    const p = createProgress();
    recordStat(p, 'topSpeed', 150);
    recordStat(p, 'topSpeed', 90);
    expect(p.stats.topSpeed).toBe(150);
  });
});

describe('save backup file', () => {
  it('round-trips and rejects random JSON', () => {
    const prof = defaultProfile(1, 0);
    const text = wrapBackup({ version: 2 }, prof);
    expect(unwrapBackup(text)).toEqual({ save: { version: 2 }, profile: prof });
    expect(unwrapBackup('{"a":1}')).toBeNull();
    expect(unwrapBackup('not json')).toBeNull();
    expect(backupFileName(new Date(2026, 0, 5))).toBe('sasta-city-save-2026-01-05.json');
  });
});
