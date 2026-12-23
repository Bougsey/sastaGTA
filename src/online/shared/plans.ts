/**
 * Sasta Pass + coin packs: pure plan / entitlement rules shared by the client and the
 * serverless functions in `/api` (unit tested). No imports on purpose: the Vercel Node
 * functions import this file directly.
 *
 * Amounts are in paise (₹1 = 100 paise), Razorpay's smallest currency unit. The server is
 * the source of truth for prices: it reads overrides from env vars (see `planAmounts`) and
 * the client only shows the defaults (or what the order endpoint returned).
 */

export type PlanId = 'pass-month' | 'pass-year' | 'pass-life' | 'coins-500' | 'coins-1500';

export interface Plan {
  id: PlanId;
  kind: 'pass' | 'coins';
  name: string;
  /** default price in paise */
  amount: number;
  /** pass: days of premium (0 = lifetime) */
  days?: number;
  /** coin packs: coins granted */
  coins?: number;
  /** env var that overrides the price (paise, integer) */
  envKey: string;
}

export const PLANS: Record<PlanId, Plan> = {
  'pass-month': { id: 'pass-month', kind: 'pass', name: 'Sasta Pass · 30 days', amount: 9900, days: 30, envKey: 'PRICE_PASS_MONTH_PAISE' },
  'pass-year': { id: 'pass-year', kind: 'pass', name: 'Sasta Pass · 1 year', amount: 79900, days: 365, envKey: 'PRICE_PASS_YEAR_PAISE' },
  'pass-life': { id: 'pass-life', kind: 'pass', name: 'Sasta Pass · Lifetime', amount: 199900, days: 0, envKey: 'PRICE_PASS_LIFE_PAISE' },
  'coins-500': { id: 'coins-500', kind: 'coins', name: '500 coins', amount: 4900, coins: 500, envKey: 'PRICE_COINS_500_PAISE' },
  'coins-1500': { id: 'coins-1500', kind: 'coins', name: '1500 coins', amount: 9900, coins: 1500, envKey: 'PRICE_COINS_1500_PAISE' },
};

export const PLAN_IDS = Object.keys(PLANS) as PlanId[];
export const CURRENCY = 'INR';
/** Razorpay's minimum order amount is ₹1 */
export const MIN_AMOUNT = 100;
const DAY_MS = 86_400_000;

export function isPlanId(v: unknown): v is PlanId {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(PLANS, v);
}

/**
 * Price of a plan, with an optional env override (integer paise ≥ ₹1). A malformed
 * override is ignored so a typo in the dashboard can't make something free.
 */
export function planAmount(id: PlanId, env: Record<string, string | undefined> = {}): number {
  const raw = env[PLANS[id].envKey];
  if (raw !== undefined && /^\d+$/.test(raw.trim())) {
    const n = Number(raw.trim());
    if (Number.isSafeInteger(n) && n >= MIN_AMOUNT) return n;
  }
  return PLANS[id].amount;
}

/** Disabled plans: `DISABLED_PLANS=pass-year,coins-1500`. */
export function enabledPlans(env: Record<string, string | undefined> = {}): PlanId[] {
  const off = new Set((env.DISABLED_PLANS ?? '').split(',').map((s) => s.trim()).filter(Boolean));
  return PLAN_IDS.filter((id) => !off.has(id));
}

/** "₹99" / "₹1,999" / "₹49.50" */
export function formatRupees(paise: number): string {
  const r = paise / 100;
  const s = Number.isInteger(r) ? r.toLocaleString('en-IN') : r.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `₹${s}`;
}

/** What the server stores on `users/{uid}` (only the server may write these fields). */
export interface Entitlement {
  premium: boolean;
  /** ms epoch; null = lifetime */
  premiumUntil: number | null;
  /** total coins bought (the client claims the difference into its save) */
  coinsPurchased: number;
}

export function emptyEntitlement(): Entitlement {
  return { premium: false, premiumUntil: null, coinsPurchased: 0 };
}

/** Premium is active if the flag is set and it hasn't expired (null = lifetime). */
export function isPremiumActive(e: Partial<Entitlement> | null | undefined, now: number): boolean {
  if (!e || e.premium !== true) return false;
  if (e.premiumUntil === null || e.premiumUntil === undefined) return true;
  return typeof e.premiumUntil === 'number' && e.premiumUntil > now;
}

/**
 * Entitlement after a paid plan. Passes stack: buying 30 days while 10 are left gives 40.
 * Lifetime beats everything; buying a timed pass on top of lifetime keeps lifetime.
 */
export function applyPlan(current: Partial<Entitlement> | null | undefined, id: PlanId, now: number): Entitlement {
  const cur: Entitlement = {
    premium: current?.premium === true,
    premiumUntil: current?.premiumUntil ?? null,
    coinsPurchased: typeof current?.coinsPurchased === 'number' && current.coinsPurchased > 0 ? Math.floor(current.coinsPurchased) : 0,
  };
  const plan = PLANS[id];
  if (plan.kind === 'coins') return { ...cur, coinsPurchased: cur.coinsPurchased + (plan.coins ?? 0) };
  const active = isPremiumActive(cur, now);
  if (plan.days === 0) return { ...cur, premium: true, premiumUntil: null };
  if (active && cur.premiumUntil === null) return cur; // already lifetime
  const base = active && cur.premiumUntil !== null ? cur.premiumUntil : now;
  return { ...cur, premium: true, premiumUntil: base + (plan.days ?? 0) * DAY_MS };
}

/** Coins the client may still claim into its save (never negative). */
export function unclaimedCoins(purchased: unknown, claimed: unknown): number {
  const p = typeof purchased === 'number' && Number.isFinite(purchased) ? Math.floor(purchased) : 0;
  const c = typeof claimed === 'number' && Number.isFinite(claimed) ? Math.floor(claimed) : 0;
  return Math.max(0, p - c);
}
