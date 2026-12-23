import { describe, expect, it } from 'vitest';
import { ALMS, almsSpots, crookLook, greying, pickTrouble, streetAim, TROUBLE_GAP, troubleGap, troubleReward } from '../src/ai/streetCrimeLogic';
import { generateAppearance } from '../src/character/appearance';
import { formatMoney } from '../src/world/travelLogic';
import { mulberry32 } from '../src/world/CityGen';

describe('street trouble', () => {
  it('the US is rough, India mostly quarrels', () => {
    const kinds = (c: 'usa' | 'india') => new Set(Array.from({ length: 50 }, (_, i) => pickTrouble(c, i / 50)));
    expect([...kinds('usa')].sort()).toEqual(['mugging', 'robbery', 'shootout']);
    expect([...kinds('india')]).toEqual(['brawl']);
    expect(TROUBLE_GAP.usa[1]).toBeLessThan(TROUBLE_GAP.india[0]);
    expect(troubleGap('usa', 0.5)).toBeGreaterThan(TROUBLE_GAP.usa[0]);
  });
  it('a crook is anyone in a mask: the look changes clothes, never the person', () => {
    const r = mulberry32(7);
    const skins = new Map<number, number>();
    for (let i = 0; i < 600; i++) {
      const a = generateAppearance('us', r);
      for (const crew of [-1, 0, 1]) {
        const c = crookLook(a, r(), crew);
        expect([c.skin, c.hair, c.hairStyle, c.height, c.width]).toEqual([a.skin, a.hair, a.hairStyle, a.height, a.width]);
        expect(c.shirt).not.toBe(undefined);
        expect(c.extras!.some((e) => e.kind === (crew < 0 ? 'balaclava' : 'bandana'))).toBe(true);
      }
      skins.set(a.skin, (skins.get(a.skin) ?? 0) + 1);
    }
    // the crowd they are drawn from is a mix, with no tone dominating
    expect(skins.size).toBeGreaterThanOrEqual(6);
    for (const n of skins.values()) expect(n / 600).toBeLessThan(0.3);
  });
  it('leaving out grey hair does not change who ends up in a crew', () => {
    const r = mulberry32(11), all = new Map<number, number>(), cast = new Map<number, number>();
    const add = (m: Map<number, number>, k: number) => m.set(k, (m.get(k) ?? 0) + 1);
    const N = 6000;
    let grey = 0;
    for (let i = 0; i < N; i++) {
      let a = generateAppearance('us', r);
      add(all, a.skin);
      if (greying(a)) grey++;
      for (let k = 0; k < 12 && greying(a); k++) a = generateAppearance('us', r);
      expect(greying(a)).toBe(false);
      add(cast, a.skin);
    }
    expect(grey).toBeGreaterThan(0);
    for (const [skin, n] of all) expect(Math.abs((cast.get(skin) ?? 0) - n) / N).toBeLessThan(0.03);
  });
  it('taking them alive pays more; street aim is wild', () => {
    for (const k of ['mugging', 'robbery', 'shootout'] as const) expect(troubleReward(k, true).money).toBeGreaterThan(troubleReward(k, false).money);
    expect(troubleReward('brawl', true).money).toBe(0);
    expect(streetAim(5, false)).toBeLessThan(0.3);
    expect(streetAim(80, true)).toBeGreaterThan(0);
  });
  it('alms: small change, spots apart, facing the gate', () => {
    expect(formatMoney(ALMS, 'india')).toMatch(/^₹(1|2)\d$/);
    const s = almsSpots([{ entry: { x: 0, z: 0, nx: 0, nz: 1 } }], [{ x: 0.5, z: 1, yaw: 0 }, { x: 2.7, z: 0.7, yaw: 0 }]);
    for (let i = 0; i < s.length; i++) for (let j = 0; j < i; j++) expect(Math.hypot(s[i].x - s[j].x, s[i].z - s[j].z)).toBeGreaterThan(1.6);
    expect(s.filter((q) => q.where === 'temple').length).toBe(2);
  });
});
