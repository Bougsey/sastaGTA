/**
 * Pure street food, hunger and clinics (unit tested, no three.js).
 *
 * The player has a `hunger` meter (100 = full, 0 = starving) that empties over about 25 real
 * minutes, faster when sprinting or swimming. Arcade-forgiving: being hungry only slows and then
 * stops health regeneration, and starving drains health down to a floor, never to death.
 * Food at a stall fills it and heals a little; drinks (chai, coffee, juice, coconut water) also
 * give `refreshed`: a short burst of faster running. Clinics heal you to full for a fee.
 * Prices are internal dollars (shown converted to rupees in the Indian cities).
 */

export type FoodCity = 'sasta' | 'mumbai' | 'bengaluru';

export interface FoodItem {
  id: string;
  name: string;
  /** internal dollars */
  price: number;
  /** hunger restored */
  fill: number;
  /** health restored at once */
  heal: number;
  /** seconds of faster running (drinks) */
  refresh: number;
}

export interface Vendor {
  /** what the sign / prompt calls it */
  name: string;
  items: FoodItem[];
}

const I = (id: string, name: string, price: number, fill: number, heal: number, refresh = 0): FoodItem => ({ id, name, price, fill, heal, refresh });

/** every vendor kind per city (a stall picks one from its position) */
export const VENDORS: Record<FoodCity, Vendor[]> = {
  mumbai: [
    { name: 'Vada pav stall', items: [I('vadapav', 'Vada pav', 1, 30, 10), I('cutting', 'Cutting chai', 1, 5, 4, 60)] },
    { name: 'Pani puri cart', items: [I('panipuri', 'Pani puri (6)', 1, 22, 8), I('sevpuri', 'Sev puri', 1, 20, 6)] },
    { name: 'Juice centre', items: [I('sugarcane', 'Sugarcane juice', 1, 10, 8, 90), I('mosambi', 'Mosambi juice', 2, 12, 12, 90)] },
    { name: 'Coconut seller', items: [I('coconut', 'Tender coconut', 1, 12, 14, 75)] },
    { name: 'Chai tapri', items: [I('chai', 'Masala chai', 1, 5, 4, 60), I('bunmaska', 'Bun maska', 1, 22, 8)] },
    { name: 'Bhel stall', items: [I('bhel', 'Bhel puri', 1, 24, 8), I('lime', 'Nimbu pani', 1, 6, 6, 60)] },
  ],
  bengaluru: [
    { name: 'Darshini', items: [I('dosa', 'Masala dosa', 2, 40, 14), I('idli', 'Idli vada', 1, 30, 10), I('filter', 'Filter coffee', 1, 5, 4, 75)] },
    { name: 'Momo cart', items: [I('momos', 'Steamed momos', 1, 28, 8), I('friedmomo', 'Fried momos', 2, 34, 8)] },
    { name: 'Juice centre', items: [I('watermelon', 'Watermelon juice', 1, 10, 10, 90), I('mango', 'Mango milkshake', 2, 18, 12, 90)] },
    { name: 'Coconut seller', items: [I('coconut', 'Tender coconut', 1, 12, 14, 75)] },
    { name: 'Chai stall', items: [I('chai', 'Masala chai', 1, 5, 4, 60), I('bajji', 'Mirchi bajji', 1, 22, 6)] },
    { name: 'Chaat corner', items: [I('masalapuri', 'Masala puri', 1, 24, 8), I('lime', 'Nimbu soda', 1, 6, 6, 60)] },
  ],
  sasta: [
    { name: 'Hot dog cart', items: [I('hotdog', 'Hot dog', 4, 32, 10), I('soda', 'Soda', 2, 6, 4, 60)] },
    { name: 'Pretzel cart', items: [I('pretzel', 'Pretzel', 3, 24, 8), I('coffee', 'Coffee', 3, 5, 4, 75)] },
    { name: 'Taco truck', items: [I('tacos', 'Tacos (3)', 8, 45, 16), I('horchata', 'Horchata', 3, 10, 6, 75)] },
    { name: 'Smoothie cart', items: [I('smoothie', 'Fruit smoothie', 5, 16, 12, 90)] },
  ],
};

export const HUNGER_MAX = 100;
/** seconds for a full meter to empty when just walking around (~25 min) */
export const HUNGER_SECONDS = 1500;
/** below this the HUD warns and regeneration halves */
export const HUNGRY = 25;
/** starving drains health, but never below this */
export const STARVE_FLOOR = 25;
/** health lost per second at 0 hunger */
export const STARVE_DPS = 0.5;
/** run speed multiplier while refreshed */
export const REFRESH_SPEED = 1.12;

/** Hunger after `dt` seconds of activity ('drive' burns less, 'sprint'/'swim' more). */
export function hungerStep(hunger: number, dt: number, activity: 'idle' | 'walk' | 'sprint' | 'swim' | 'drive' = 'walk'): number {
  const k = activity === 'sprint' || activity === 'swim' ? 2 : activity === 'drive' ? 0.6 : activity === 'idle' ? 0.8 : 1;
  return Math.max(0, Math.min(HUNGER_MAX, hunger - (HUNGER_MAX / HUNGER_SECONDS) * k * dt));
}

/** Multiplier on the normal health regeneration: 1 fed, 0.5 hungry, 0 starving. */
export function regenFactor(hunger: number): number {
  if (hunger <= 0) return 0;
  return hunger < HUNGRY ? 0.5 : 1;
}

/** Health change per second from starving (negative), stopping at the floor. */
export function starveDamage(hunger: number, health: number, dt: number): number {
  if (hunger > 0 || health <= STARVE_FLOOR) return 0;
  return -Math.min(STARVE_DPS * dt, health - STARVE_FLOOR);
}

export type BuyFood = { ok: true; hunger: number; health: number; refreshed: number; money: number } | { ok: false; reason: 'money' | 'full' };

/**
 * Eat or drink `item`. Refused when you can't afford it, or when you are full and it would do
 * nothing (a drink still sells for the refresh).
 */
export function eat(item: FoodItem, s: { hunger: number; health: number; maxHealth: number; refreshed: number; money: number }): BuyFood {
  if (s.money < item.price) return { ok: false, reason: 'money' };
  if (s.hunger >= HUNGER_MAX - 1 && s.health >= s.maxHealth && item.refresh <= 0) return { ok: false, reason: 'full' };
  return {
    ok: true,
    hunger: Math.min(HUNGER_MAX, s.hunger + item.fill),
    health: Math.min(s.maxHealth, s.health + item.heal),
    refreshed: Math.max(s.refreshed, item.refresh),
    money: s.money - item.price,
  };
}

/** Which vendor a stall at (x, z) is: stable for a position. */
export function vendorAt(city: FoodCity, x: number, z: number): Vendor {
  const list = VENDORS[city];
  const h = Math.abs(Math.floor(x * 7.31 + z * 3.17 + Math.floor(x / 9) * 13 + Math.floor(z / 11) * 29));
  return list[h % list.length];
}

// ------------------------------------------------------------------ clinics
/** what a clinic visit costs: a base fee plus a little per missing hit point */
export function clinicPrice(city: FoodCity, health: number, maxHealth: number): number {
  const missing = Math.max(0, maxHealth - health);
  const base = city === 'sasta' ? 40 : 6;
  const per = city === 'sasta' ? 1.2 : 0.15;
  return Math.ceil(base + missing * per);
}

export const CLINIC_NAME: Record<FoodCity, string> = { sasta: 'Urgent Care', mumbai: 'Clinic', bengaluru: 'Clinic' };

export function clinicVisit(city: FoodCity, s: { health: number; maxHealth: number; money: number }): { ok: true; health: number; money: number; price: number } | { ok: false; reason: 'healthy' | 'money'; price: number } {
  const price = clinicPrice(city, s.health, s.maxHealth);
  if (s.health >= s.maxHealth) return { ok: false, reason: 'healthy', price };
  if (s.money < price) return { ok: false, reason: 'money', price };
  return { ok: true, health: s.maxHealth, money: s.money - price, price };
}

/** Save validation. */
export function validHunger(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(HUNGER_MAX, v)) : HUNGER_MAX;
}
