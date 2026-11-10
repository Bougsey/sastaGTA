/** Pure coin-shop rules (unit tested). Cosmetic only: nothing here changes gameplay. */

export type ShopKind = 'paint' | 'underglow' | 'outfit';

export interface ShopItem {
  id: string;
  name: string;
  kind: ShopKind;
  /** price in coins */
  price: number;
  /** main colour (paint / glow / shirt) */
  color: number;
  /** outfits: sleeve + pants colours */
  sleeve?: number;
  pants?: number;
  /** paint: chrome-like finish */
  metallic?: boolean;
  /** underglow: cycles through hues */
  rainbow?: boolean;
  /** Sasta Pass perk: free, but only Pass holders can take it */
  premium?: boolean;
}

export const SHOP_ITEMS: ShopItem[] = [
  { id: 'paint-black', name: 'Midnight Black', kind: 'paint', price: 20, color: 0x111216 },
  { id: 'paint-white', name: 'Arctic White', kind: 'paint', price: 20, color: 0xf2f3f5 },
  { id: 'paint-red', name: 'Racing Red', kind: 'paint', price: 30, color: 0xd0121a },
  { id: 'paint-blue', name: 'Electric Blue', kind: 'paint', price: 40, color: 0x1f6bff },
  { id: 'paint-lime', name: 'Acid Lime', kind: 'paint', price: 40, color: 0x7cff2a },
  { id: 'paint-pink', name: 'Hot Pink', kind: 'paint', price: 60, color: 0xff3fa4 },
  { id: 'paint-gold', name: 'Gold Chrome', kind: 'paint', price: 120, color: 0xd9a92b, metallic: true },
  { id: 'paint-pass-gold', name: 'Sasta Pass Gold', kind: 'paint', price: 0, color: 0xffc83a, metallic: true, premium: true },
  { id: 'glow-cyan', name: 'Cyan Underglow', kind: 'underglow', price: 50, color: 0x22e6ff },
  { id: 'glow-magenta', name: 'Magenta Underglow', kind: 'underglow', price: 50, color: 0xff2ad4 },
  { id: 'glow-green', name: 'Toxic Underglow', kind: 'underglow', price: 50, color: 0x39ff4a },
  { id: 'glow-orange', name: 'Sunset Underglow', kind: 'underglow', price: 50, color: 0xff7a1a },
  { id: 'glow-rainbow', name: 'Rainbow Underglow', kind: 'underglow', price: 200, color: 0xffffff, rainbow: true },
  { id: 'fit-hoodie', name: 'Street Hoodie', kind: 'outfit', price: 30, color: 0x3a3f8a, sleeve: 0x3a3f8a, pants: 0x222326 },
  { id: 'fit-track', name: 'Red Tracksuit', kind: 'outfit', price: 60, color: 0xd12f2f, sleeve: 0xf4f4f4, pants: 0xd12f2f },
  { id: 'fit-suit', name: 'Business', kind: 'outfit', price: 80, color: 0xeeeeee, sleeve: 0x23262d, pants: 0x23262d },
  { id: 'fit-gold', name: 'Golden Drip', kind: 'outfit', price: 250, color: 0xd9a92b, sleeve: 0xd9a92b, pants: 0x111111 },
];

export interface ShopState {
  owned: string[];
  equipped: Partial<Record<ShopKind, string>>;
}

export const itemById = (id: string): ShopItem | undefined => SHOP_ITEMS.find((i) => i.id === id);

export function createShop(): ShopState {
  return { owned: [], equipped: {} };
}

export type BuyResult = { ok: true; coins: number } | { ok: false; coins: number; reason: 'unknown' | 'owned' | 'poor' | 'premium' };

/** Buys an item (and equips it). Returns the coin balance after. */
export function buyItem(s: ShopState, id: string, coins: number, premium = false): BuyResult {
  const it = itemById(id);
  if (!it) return { ok: false, coins, reason: 'unknown' };
  if (s.owned.includes(id)) return { ok: false, coins, reason: 'owned' };
  if (it.premium && !premium) return { ok: false, coins, reason: 'premium' };
  if (coins < it.price) return { ok: false, coins, reason: 'poor' };
  s.owned.push(id);
  s.equipped[it.kind] = id;
  return { ok: true, coins: coins - it.price };
}

/** Equips an owned item; equipping the one already worn takes it off. Returns false if not owned. */
export function equipItem(s: ShopState, id: string): boolean {
  const it = itemById(id);
  if (!it || !s.owned.includes(id)) return false;
  if (s.equipped[it.kind] === id) delete s.equipped[it.kind];
  else s.equipped[it.kind] = id;
  return true;
}

export function equippedItem(s: ShopState, kind: ShopKind): ShopItem | undefined {
  const id = s.equipped[kind];
  return id ? itemById(id) : undefined;
}

/** Sanitises untrusted save data: unknown ids dropped, can't equip what you don't own. */
export function validateShop(obj: unknown): ShopState {
  const s = createShop();
  if (!obj || typeof obj !== 'object') return s;
  const o = obj as { owned?: unknown; equipped?: unknown };
  if (Array.isArray(o.owned)) for (const id of o.owned) if (typeof id === 'string' && itemById(id) && !s.owned.includes(id)) s.owned.push(id);
  if (o.equipped && typeof o.equipped === 'object') {
    for (const [kind, id] of Object.entries(o.equipped as Record<string, unknown>)) {
      const it = typeof id === 'string' ? itemById(id) : undefined;
      if (it && it.kind === kind && s.owned.includes(it.id)) s.equipped[it.kind] = it.id;
    }
  }
  return s;
}
