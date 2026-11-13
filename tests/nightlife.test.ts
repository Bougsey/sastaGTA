import { describe, expect, it } from 'vitest';
import { barMenu, COVER, doorCheck, drink, fmtHour, isOpen, soberStep, TIPSY_WEAR, VENUES } from '../src/world/nightlifeLogic';

describe('nightlife', () => {
  it('clubs open late, pubs from late morning, both past midnight', () => {
    expect(isOpen('club', 22)).toBe(true);
    expect(isOpen('club', 2)).toBe(true);
    expect(isOpen('club', 4)).toBe(false);
    expect(isOpen('club', 15)).toBe(false);
    expect(isOpen('pub', 13)).toBe(true);
    expect(isOpen('pub', 0.5)).toBe(true);
    expect(isOpen('pub', 3)).toBe(false);
    expect(isOpen('pub', 9)).toBe(false);
  });

  it('the bouncer checks hours, heat and the cover', () => {
    expect(doorCheck('club', 14, 0, 100, false)).toMatchObject({ ok: false, reason: 'closed' });
    expect(doorCheck('club', 23, 2, 100, false)).toMatchObject({ ok: false, reason: 'wanted' });
    expect(doorCheck('club', 23, 0, 1, false)).toMatchObject({ ok: false, reason: 'money' });
    expect(doorCheck('club', 23, 0, 100, false)).toEqual({ ok: true, cover: COVER.club });
    expect(doorCheck('club', 23, 0, 0, true)).toEqual({ ok: true, cover: 0 });
    expect(doorCheck('pub', 12, 0, 0, false)).toEqual({ ok: true, cover: 0 });
  });

  it('formats hours', () => {
    expect(fmtHour(21)).toBe('9 PM');
    expect(fmtHour(11)).toBe('11 AM');
    expect(fmtHour(0)).toBe('12 AM');
  });

  it('every city has clubs and pubs, and every bar has a soft drink', () => {
    for (const list of Object.values(VENUES)) {
      expect(list.some((v) => v.kind === 'club')).toBe(true);
      expect(list.some((v) => v.kind === 'pub')).toBe(true);
    }
    for (const c of ['sasta', 'mumbai', 'bengaluru'] as const) for (const k of ['club', 'pub'] as const) {
      expect(barMenu(c, k).some((d) => d.tipsy === 0)).toBe(true);
    }
  });

  it('drinks cost money, add up to a cap and wear off', () => {
    const d = { name: 'x', price: 3, tipsy: 0.4 };
    expect(drink(d, 2, 0).ok).toBe(false);
    const r = drink(d, 10, 0.8);
    expect(r.ok && r.money).toBe(7);
    expect(r.ok && r.tipsy).toBe(1);
    expect(soberStep(1, TIPSY_WEAR / 2)).toBeCloseTo(0.5);
    expect(soberStep(0.1, 1000)).toBe(0);
  });
});
