import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  BUFFER_MAX, CHEATS, FORBIDDEN_LETTERS, MONEY_CAP, MONEY_GRANT, applyCheat, cheatById, letterOf, matchCode, pushCheatKey, type CheatState,
} from '../src/core/cheatLogic';

const keys = (s: string) => [...s].map((c) => (/[A-Z]/.test(c) ? `Key${c}` : c === ' ' ? 'Space' : c === '1' ? 'Digit1' : 'ShiftLeft'));
function type(text: string, buf = '') {
  const hits: string[] = [];
  for (const k of keys(text)) {
    const r = pushCheatKey(buf, k);
    buf = r.buf;
    if (r.hit) hits.push(r.hit.id);
  }
  return { buf, hits };
}
const base: CheatState = { money: 500, health: 30, maxHealth: 100, armor: 0, stars: 2, timeOfDay: 21, weather: 'clear' };

describe('cheat code list', () => {
  it('has every cheat the brief asks for, with unique codes', () => {
    const ids = CHEATS.map((c) => c.id).sort();
    expect(ids).toEqual(['bike', 'clearWanted', 'devMenu', 'giveHouse', 'health', 'heli', 'maxWanted', 'money', 'superCar', 'timeSkip', 'unlockProperties', 'weapons', 'weather'].sort());
    expect(new Set(CHEATS.map((c) => c.code)).size).toBe(CHEATS.length);
    expect(cheatById('devMenu').code).toBe('DEVBUG');
  });
  it('codes are A-Z only, fit the buffer, and avoid M/O/P/T/J (map, photo, pause, talk, side job)', () => {
    for (const c of CHEATS) {
      expect(c.code, c.code).toMatch(/^[A-Z]{5,}$/);
      expect(c.code.length).toBeLessThanOrEqual(BUFFER_MAX);
      for (const l of FORBIDDEN_LETTERS) expect(c.code.includes(l), `${c.code} has ${l}`).toBe(false);
    }
  });
  it('no code ends with another code (the shorter would always fire first)', () => {
    for (const a of CHEATS) for (const b of CHEATS) if (a !== b) expect(a.code.endsWith(b.code), `${a.code} / ${b.code}`).toBe(false);
  });
});

describe('rolling buffer matcher', () => {
  it('fires when the buffer ends with a code, then clears', () => {
    expect(type('DEVBUG')).toEqual({ buf: '', hits: ['devMenu'] });
  });
  it('ignores what came before, and non-letter keys mid-code', () => {
    expect(type('WWWASDDDKACHING').hits).toEqual(['money']);
    expect(type('KA CH1ING').hits).toEqual(['money']);
  });
  it('a typo means no cheat (and no false hits while driving around)', () => {
    expect(type('KACHIMG').hits).toEqual([]);
    expect(type('WASDWASDWWWWSSSSAD').hits).toEqual([]);
  });
  it('the buffer never grows past BUFFER_MAX', () => {
    const r = type('ABCDEFGHIJKLNQRSUVWXYZABCDEFGHIJKL');
    expect(r.buf.length).toBe(BUFFER_MAX);
    expect(type('BHAIBIKE', r.buf).hits).toEqual(['bike']);
  });
  it('several codes in a row all fire', () => {
    expect(type('SABCHANGAGHADIBHAAG').hits).toEqual(['clearWanted', 'timeSkip']);
  });
  it('letterOf maps KeyboardEvent.code', () => {
    expect(letterOf('KeyQ')).toBe('Q');
    expect(letterOf('Digit1')).toBeNull();
    expect(letterOf('KeyboardX')).toBeNull();
  });
  it('the pause-menu box matches whole codes, any case', () => {
    expect(matchCode(' devbug ')!.id).toBe('devMenu');
    expect(matchCode('Ghar-Chahiye')!.id).toBe('giveHouse');
    expect(matchCode('xxDEVBUG')).toBeNull();
    expect(matchCode('')).toBeNull();
  });
});

describe('applyCheat', () => {
  it('money adds a grant, capped', () => {
    expect(applyCheat('money', base).state.money).toBe(500 + MONEY_GRANT);
    expect(applyCheat('money', { ...base, money: MONEY_CAP - 5 }).state.money).toBe(MONEY_CAP);
  });
  it('health fills health and armour', () => {
    const r = applyCheat('health', base).state;
    expect([r.health, r.armor]).toEqual([100, 100]);
  });
  it('wanted cheats set stars and ask the runtime to apply them', () => {
    expect(applyCheat('clearWanted', base)).toMatchObject({ state: { stars: 0 }, effects: [{ kind: 'wanted', stars: 0 }] });
    expect(applyCheat('maxWanted', base)).toMatchObject({ state: { stars: 5 }, effects: [{ kind: 'wanted', stars: 5 }] });
  });
  it('weather cycles clear, rain, fog, clear; time skips 6 h and wraps', () => {
    let s = base;
    const seen: string[] = [];
    for (let i = 0; i < 3; i++) {
      s = applyCheat('weather', s).state;
      seen.push(s.weather);
    }
    expect(seen).toEqual(['rain', 'fog', 'clear']);
    expect(applyCheat('timeSkip', base).state.timeOfDay).toBe(3);
  });
  it('spawns, weapons, menus and houses are effects for the runtime', () => {
    expect(applyCheat('heli', base).effects).toEqual([{ kind: 'spawn', vehicle: 'heli' }]);
    expect(applyCheat('superCar', base).effects).toEqual([{ kind: 'spawn', vehicle: 'super' }]);
    expect(applyCheat('bike', base).effects).toEqual([{ kind: 'spawn', vehicle: 'bike' }]);
    expect(applyCheat('weapons', base).effects).toEqual([{ kind: 'allWeapons' }]);
    expect(applyCheat('devMenu', base).effects).toEqual([{ kind: 'openCheatMenu' }]);
    expect(applyCheat('unlockProperties', base).effects).toEqual([{ kind: 'unlockProperties' }]);
    expect(applyCheat('giveHouse', base).effects).toEqual([{ kind: 'giveHouse' }]);
  });
  it('every cheat marks the save, toasts, and leaves the input state alone', () => {
    for (const c of CHEATS) {
      const before = { ...base };
      const r = applyCheat(c.id, base);
      expect(r.cheated).toBe(true);
      expect(r.toast).toMatch(/^Cheat: /);
      expect(base).toEqual(before);
    }
  });
  it('no cheat can grant coins, the Sasta Pass or premium', () => {
    const allowed = new Set(['openCheatMenu', 'allWeapons', 'spawn', 'wanted', 'weather', 'unlockProperties', 'giveHouse']);
    for (const c of CHEATS) {
      const r = applyCheat(c.id, base);
      for (const e of r.effects) expect(allowed.has(e.kind), e.kind).toBe(true);
      expect(Object.keys(r.state).sort()).toEqual(Object.keys(base).sort());
      expect(JSON.stringify(r)).not.toMatch(/coin|premium|pass\b/i);
    }
    // and the runtime never reaches the online layer or coins
    for (const f of ['src/core/Cheats.ts', 'src/core/cheatLogic.ts']) {
      const src = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
      expect(src, f).not.toMatch(/\.online\b|premium|\.coins\b|from '\.\.\/online/);
    }
  });
});
