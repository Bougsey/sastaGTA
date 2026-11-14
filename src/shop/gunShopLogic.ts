/**
 * Pure gun-shop rules (unit tested in tests/gunShop.test.ts). The counter at Liberty Arms
 * sells guns, ammo packs and body armour. Nobody sells to you while the cops are after you.
 */
import { WEAPONS, WEAPON_ORDER, type WeaponId } from '../combat/weapons/configs';
import { ARMOR_MAX } from '../combat/armorLogic';
import { CHUTE_PRICE, ROPE_PRICE } from '../character/gearLogic';

export const GUN_SHOP_NAME = 'Liberty Arms';

export type GunShopItemKind = 'gun' | 'ammo' | 'armor' | 'gear';

export interface GunShopItem {
  id: string;
  kind: GunShopItemKind;
  weapon?: WeaponId;
  label: string;
  /** list price (armour: for a full vest) */
  price: number;
  /** rounds per ammo pack / armour points per vest / rounds that come with a gun */
  amount: number;
}

/** Guns the player starts with (price 0 in WEAPONS) still cost money to buy back. */
const GUN_PRICES: Record<WeaponId, number> = {
  pistol: 200,
  rifle: 900,
  shotgun: WEAPONS.shotgun.price,
  smg: WEAPONS.smg.price,
  sniper: WEAPONS.sniper.price,
  rpg: WEAPONS.rpg.price,
};
const AMMO: Record<WeaponId, { price: number; amount: number }> = {
  pistol: { price: 40, amount: 36 },
  rifle: { price: 90, amount: 90 },
  shotgun: { price: 60, amount: 16 },
  smg: { price: 75, amount: 96 },
  sniper: { price: 120, amount: 10 },
  rpg: { price: 350, amount: 3 },
};
export const ARMOR_PRICE = 250;
/** a top-up never costs less than this */
export const ARMOR_MIN_PRICE = 50;

export function gunShopCatalog(): GunShopItem[] {
  const items: GunShopItem[] = [];
  for (const w of WEAPON_ORDER) {
    items.push({ id: `gun:${w}`, kind: 'gun', weapon: w, label: WEAPONS[w].name, price: GUN_PRICES[w], amount: WEAPONS[w].magSize * 2 });
  }
  for (const w of WEAPON_ORDER) {
    items.push({ id: `ammo:${w}`, kind: 'ammo', weapon: w, label: `${WEAPONS[w].name} ammo (${AMMO[w].amount})`, price: AMMO[w].price, amount: AMMO[w].amount });
  }
  items.push({ id: 'armor', kind: 'armor', label: 'Body armour', price: ARMOR_PRICE, amount: ARMOR_MAX });
  items.push({ id: 'gear:chute', kind: 'gear', label: 'Parachute (one jump)', price: CHUTE_PRICE, amount: 1 });
  items.push({ id: 'gear:rope', kind: 'gear', label: 'Grappling rope (Z)', price: ROPE_PRICE, amount: 1 });
  return items;
}

export interface Buyer {
  money: number;
  stars: number;
  owned: Record<WeaponId, boolean>;
  reserve: Record<WeaponId, number>;
  armor: number;
  chute?: boolean;
  rope?: boolean;
}

export type BuyResult = 'ok' | 'wanted' | 'broke' | 'owned' | 'full' | 'needGun';

/** What this item costs this buyer right now (armour is prorated by how much is missing). */
export function itemPrice(item: GunShopItem, b: Buyer): number {
  if (item.kind !== 'armor') return item.price;
  const missing = Math.max(0, ARMOR_MAX - b.armor) / ARMOR_MAX;
  return Math.max(ARMOR_MIN_PRICE, Math.round(item.price * missing));
}

export function canBuy(item: GunShopItem, b: Buyer): BuyResult {
  if (b.stars > 0) return 'wanted';
  if (item.kind === 'gun' && item.weapon && b.owned[item.weapon]) return 'owned';
  if (item.kind === 'ammo' && item.weapon) {
    if (!b.owned[item.weapon]) return 'needGun';
    if (b.reserve[item.weapon] >= WEAPONS[item.weapon].maxReserve) return 'full';
  }
  if (item.kind === 'armor' && b.armor >= ARMOR_MAX) return 'full';
  if (item.id === 'gear:chute' && b.chute) return 'owned';
  if (item.id === 'gear:rope' && b.rope) return 'owned';
  if (b.money < itemPrice(item, b)) return 'broke';
  return 'ok';
}

interface LotLike {
  id: number;
  kind: string;
  district: string;
  x: number;
  z: number;
  door: { x: number; z: number; nx: number; nz: number; enterable: boolean } | null;
}

/**
 * Which building becomes the gun store: the downtown (else waterfront) shop with a street
 * door nearest the spawn point that isn't already the corner store. Null if there's none.
 */
export function gunShopLot<T extends LotLike>(L: { lots: T[]; spawn: { x: number; z: number } }): T | null {
  for (const district of ['downtown', 'waterfront']) {
    let best: T | null = null;
    let bd = Infinity;
    for (const l of L.lots) {
      if (l.kind !== 'shop' || l.district !== district || !l.door || l.door.enterable) continue;
      const d = Math.hypot(l.door.x - L.spawn.x, l.door.z - L.spawn.z);
      // not right on top of the spawn (the player would walk into it on frame one)
      if (d < 25) continue;
      if (d < bd) { bd = d; best = l; }
    }
    if (best) return best;
  }
  let best: T | null = null;
  let bd = Infinity;
  for (const l of L.lots) {
    if (l.kind !== 'shop' || !l.door || l.door.enterable) continue;
    const d = Math.hypot(l.door.x - L.spawn.x, l.door.z - L.spawn.z);
    if (d < 25) continue;
    if (d < bd) { bd = d; best = l; }
  }
  return best;
}

export const BUY_MESSAGES: Record<Exclude<BuyResult, 'ok'>, string> = {
  wanted: "Not while the cops are on you. Come back when it's quiet.",
  broke: 'Not enough cash.',
  owned: 'You already own one.',
  full: "You can't carry any more.",
  needGun: 'Buy the gun first.',
};
