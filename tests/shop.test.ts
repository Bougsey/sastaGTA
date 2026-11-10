import { describe, expect, it } from 'vitest';
import { buyItem, createShop, equipItem, equippedItem, SHOP_ITEMS, validateShop } from '../src/shop/shopLogic';

describe('coin shop', () => {
  it('catalogue ids are unique and prices positive', () => {
    expect(new Set(SHOP_ITEMS.map((i) => i.id)).size).toBe(SHOP_ITEMS.length);
    // Sasta Pass perks are free for Pass holders
    for (const i of SHOP_ITEMS) if (!i.premium) expect(i.price).toBeGreaterThan(0);
    for (const k of ['paint', 'underglow', 'outfit']) expect(SHOP_ITEMS.some((i) => i.kind === k)).toBe(true);
  });

  it('buying spends coins, owns and equips', () => {
    const s = createShop();
    const r = buyItem(s, 'paint-red', 100);
    expect(r).toEqual({ ok: true, coins: 70 });
    expect(s.owned).toContain('paint-red');
    expect(equippedItem(s, 'paint')?.id).toBe('paint-red');
  });

  it('refuses unknown, owned, or unaffordable items without spending', () => {
    const s = createShop();
    expect(buyItem(s, 'nope', 999)).toMatchObject({ ok: false, reason: 'unknown', coins: 999 });
    expect(buyItem(s, 'paint-gold', 50)).toMatchObject({ ok: false, reason: 'poor', coins: 50 });
    buyItem(s, 'paint-black', 100);
    expect(buyItem(s, 'paint-black', 100)).toMatchObject({ ok: false, reason: 'owned' });
  });

  it('equip swaps within a kind, toggles off, needs ownership', () => {
    const s = createShop();
    buyItem(s, 'paint-black', 100);
    buyItem(s, 'paint-white', 100);
    expect(equippedItem(s, 'paint')?.id).toBe('paint-white');
    expect(equipItem(s, 'paint-black')).toBe(true);
    expect(equippedItem(s, 'paint')?.id).toBe('paint-black');
    expect(equipItem(s, 'paint-black')).toBe(true); // toggle off
    expect(equippedItem(s, 'paint')).toBeUndefined();
    expect(equipItem(s, 'glow-cyan')).toBe(false); // not owned
  });

  it('validates untrusted save data', () => {
    const s = validateShop({ owned: ['paint-red', 'hax', 'paint-red', 5], equipped: { paint: 'paint-red', underglow: 'glow-cyan', outfit: 'paint-red' } });
    expect(s.owned).toEqual(['paint-red']);
    expect(s.equipped).toEqual({ paint: 'paint-red' }); // glow not owned, outfit slot holds wrong kind
    expect(validateShop(null)).toEqual(createShop());
  });
});

describe('Sasta Pass cosmetic', () => {
  it('only Pass holders can take the premium paint (free for them)', () => {
    const s = createShop();
    expect(buyItem(s, 'paint-pass-gold', 999)).toMatchObject({ ok: false, reason: 'premium' });
    expect(buyItem(s, 'paint-pass-gold', 0, true)).toMatchObject({ ok: true, coins: 0 });
    expect(equippedItem(s, 'paint')?.id).toBe('paint-pass-gold');
  });
});
