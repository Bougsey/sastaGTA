import { describe, expect, it } from 'vitest';
import { clinicPrice, clinicVisit, eat, HUNGER_MAX, HUNGER_SECONDS, hungerStep, regenFactor, starveDamage, STARVE_FLOOR, validHunger, vendorAt, VENDORS } from '../src/world/foodLogic';

describe('hunger', () => {
  it('empties over HUNGER_SECONDS of walking, faster sprinting, slower driving', () => {
    expect(hungerStep(HUNGER_MAX, HUNGER_SECONDS, 'walk')).toBeCloseTo(0);
    expect(hungerStep(100, 10, 'sprint')).toBeLessThan(hungerStep(100, 10, 'walk'));
    expect(hungerStep(100, 10, 'drive')).toBeGreaterThan(hungerStep(100, 10, 'walk'));
    expect(hungerStep(0.01, 100)).toBe(0);
  });
  it('slows then stops regeneration', () => {
    expect(regenFactor(80)).toBe(1);
    expect(regenFactor(10)).toBe(0.5);
    expect(regenFactor(0)).toBe(0);
  });
  it('starving drains health but never below the floor', () => {
    expect(starveDamage(5, 80, 1)).toBe(0);
    expect(starveDamage(0, 80, 1)).toBeLessThan(0);
    expect(starveDamage(0, STARVE_FLOOR + 0.1, 10)).toBeCloseTo(-0.1);
    expect(starveDamage(0, STARVE_FLOOR, 10)).toBe(0);
  });
});

describe('eating', () => {
  const vadapav = VENDORS.mumbai[0].items[0];
  const chai = VENDORS.mumbai[0].items[1];
  const base = { hunger: 20, health: 50, maxHealth: 100, refreshed: 0, money: 10 };
  it('fills, heals and charges', () => {
    const r = eat(vadapav, base);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.hunger).toBe(20 + vadapav.fill);
      expect(r.health).toBe(50 + vadapav.heal);
      expect(r.money).toBe(10 - vadapav.price);
    }
  });
  it('drinks refresh you', () => {
    const r = eat(chai, base);
    expect(r.ok && r.refreshed).toBe(chai.refresh);
  });
  it('refuses when broke or stuffed', () => {
    expect(eat(vadapav, { ...base, money: 0 })).toEqual({ ok: false, reason: 'money' });
    expect(eat(vadapav, { ...base, hunger: 100, health: 100 })).toEqual({ ok: false, reason: 'full' });
    expect(eat(chai, { ...base, hunger: 100, health: 100 }).ok).toBe(true);
  });
  it('every city has vendors and a stall keeps its vendor', () => {
    for (const c of ['sasta', 'mumbai', 'bengaluru'] as const) {
      expect(VENDORS[c].length).toBeGreaterThan(2);
      expect(vendorAt(c, 12.3, -40.1)).toBe(vendorAt(c, 12.3, -40.1));
    }
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) seen.add(vendorAt('mumbai', i * 13.7, i * -7.1).name);
    expect(seen.size).toBeGreaterThan(3);
  });
});

describe('clinics', () => {
  it('heal to full for a fee that grows with the damage', () => {
    expect(clinicPrice('sasta', 20, 100)).toBeGreaterThan(clinicPrice('sasta', 90, 100));
    const r = clinicVisit('mumbai', { health: 30, maxHealth: 100, money: 100 });
    expect(r.ok && r.health).toBe(100);
    expect(clinicVisit('sasta', { health: 100, maxHealth: 100, money: 999 }).ok).toBe(false);
    expect(clinicVisit('sasta', { health: 10, maxHealth: 100, money: 1 })).toMatchObject({ ok: false, reason: 'money' });
  });
  it('save values are clamped', () => {
    expect(validHunger(undefined)).toBe(100);
    expect(validHunger(-5)).toBe(0);
    expect(validHunger(55)).toBe(55);
  });
});
