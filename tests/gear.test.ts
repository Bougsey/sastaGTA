import { describe, expect, it } from 'vitest';
import { bailDamage, BAIL_MIN_SPEED, courierItem, ropeDuration } from '../src/character/gearLogic';
import { canBuy, gunShopCatalog, type Buyer } from '../src/shop/gunShopLogic';

describe('bailing out of a moving vehicle', () => {
  it('is free at walking pace and hurts more the faster you go', () => {
    expect(bailDamage(BAIL_MIN_SPEED - 0.1)).toBe(0);
    expect(bailDamage(10)).toBeGreaterThan(0);
    expect(bailDamage(25)).toBeGreaterThan(bailDamage(12));
    expect(bailDamage(-25)).toBe(bailDamage(25));
    expect(bailDamage(200)).toBeLessThan(100); // never instant death on its own
  });
});

describe('gear', () => {
  it('rope haul takes longer for longer ropes', () => {
    expect(ropeDuration(40)).toBeGreaterThan(ropeDuration(5));
  });
  it('the courier brings a parachute first, then the rope', () => {
    expect(courierItem(false, false)).toBe('chute');
    expect(courierItem(true, false)).toBe('rope');
    expect(courierItem(true, true)).toBeNull();
  });
  it('the gun shop sells each piece of gear once', () => {
    const items = gunShopCatalog();
    const chute = items.find((i) => i.id === 'gear:chute')!;
    const rope = items.find((i) => i.id === 'gear:rope')!;
    const b: Buyer = { money: 5000, stars: 0, owned: { pistol: true, rifle: false, shotgun: false, smg: false }, reserve: { pistol: 0, rifle: 0, shotgun: 0, smg: 0 }, armor: 0, chute: false, rope: false };
    expect(canBuy(chute, b)).toBe('ok');
    expect(canBuy(chute, { ...b, chute: true })).toBe('owned');
    expect(canBuy(rope, { ...b, rope: true })).toBe('owned');
  });
});
