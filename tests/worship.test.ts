import { describe, expect, it } from 'vitest';
import { CANDLE_PRICE, hallLayout, poseDrop, WORSHIP, WORSHIP_COOLDOWN, worshipAct } from '../src/world/worshipLogic';
import { worshipEntrance } from '../src/world/india/buildingGen';

const base = { health: 30, maxHealth: 100, hunger: 40, money: 10 };

describe('worship halls', () => {
  it('each kind has its own kindness', () => {
    expect(WORSHIP.temple.action).toBe('prasad');
    expect(WORSHIP.mosque.action).toBe('rest');
    expect(WORSHIP.church.action).toBe('candle');
    expect(WORSHIP.gurdwara.action).toBe('langar');
  });

  it('prasad feeds a little, rest heals fully, langar fills you up for free', () => {
    const p = worshipAct('prasad', base, -Infinity, 0);
    expect(p.ok && p.state.hunger).toBe(60);
    const r = worshipAct('rest', base, -Infinity, 0);
    expect(r.ok && r.state.health).toBe(100);
    const l = worshipAct('langar', base, -Infinity, 0);
    expect(l.ok && l.state.hunger).toBe(100);
    expect(l.ok && l.state.money).toBe(10);
  });

  it('a candle costs a coin and needs one', () => {
    const c = worshipAct('candle', base, -Infinity, 0);
    expect(c.ok && c.state.money).toBe(10 - CANDLE_PRICE);
    const broke = worshipAct('candle', { ...base, money: 0 }, -Infinity, 0);
    expect(broke.ok).toBe(false);
    expect(!broke.ok && broke.reason).toBe('money');
  });

  it('has a cooldown', () => {
    expect(worshipAct('rest', base, 100, 100 + WORSHIP_COOLDOWN - 1).ok).toBe(false);
    expect(worshipAct('rest', base, 100, 100 + WORSHIP_COOLDOWN).ok).toBe(true);
  });

  it('never overfills', () => {
    const p = worshipAct('prasad', { ...base, hunger: 95, health: 99 }, -Infinity, 0);
    expect(p.ok && p.state.hunger).toBe(100);
    expect(p.ok && p.state.health).toBe(100);
  });

  it('halls have people inside, within the walls, and are deterministic', () => {
    for (const k of ['temple', 'mosque', 'church', 'gurdwara'] as const) {
      const h = hallLayout(k, 0.37);
      expect(h.people.length).toBeGreaterThan(8);
      for (const p of h.people) {
        expect(Math.abs(p.x)).toBeLessThan(h.w / 2);
        expect(Math.abs(p.z)).toBeLessThan(h.d / 2);
      }
      expect(Math.abs(h.spot.x)).toBeLessThan(h.w / 2);
      expect(Math.abs(h.spot.z)).toBeLessThan(h.d / 2);
      expect(hallLayout(k, 0.37)).toEqual(h);
    }
    expect(poseDrop('stand')).toBe(0);
    expect(poseDrop('floor')).toBeLessThan(poseDrop('pew'));
  });

  it('the entrance sits on the lot front edge, facing the street', () => {
    const lot = { x: 100, z: 50, w: 30, d: 24, h: 10, seed: 0.42, door: { nx: 0, nz: 1 } };
    for (const packed of [false, true]) {
      const e = worshipEntrance(lot, packed);
      expect(e.z).toBeCloseTo(62);
      expect(Math.abs(e.x - 100)).toBeLessThanOrEqual(15);
      expect(e.nz).toBe(1);
    }
    const side = worshipEntrance({ ...lot, door: { nx: -1, nz: 0 } }, true);
    expect(side.x).toBeCloseTo(85);
    expect(Math.abs(side.z - 50)).toBeLessThanOrEqual(12);
  });
});
