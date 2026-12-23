/**
 * Purchases without an account (pure, unit tested; shared with /api). The server checks a payment
 * with Razorpay and hands back a signed receipt; the device keeps it. The pass or coins are worked
 * out from the receipts, and a pass can be brought to another device with its payment id.
 * No imports except the two pure files next door: the Vercel functions import this directly.
 */
import { applyPlan, emptyEntitlement, type Entitlement, isPlanId, type PlanId, PLANS } from './plans.js';
import { hmacSha256Hex, timingSafeEqual } from './razorpaySig.js';

export interface Receipt {
  plan: PlanId;
  /** Razorpay payment id */
  pay: string;
  /** when it was paid (ms epoch) */
  at: number;
  sig: string;
}

/** Signs with a key derived from the Razorpay secret, so a receipt can never pass for one of Razorpay's own signatures. */
async function sign(r: Omit<Receipt, 'sig'>, keySecret: string): Promise<string> {
  const key = await hmacSha256Hex(keySecret, 'sasta-city receipt v1');
  return hmacSha256Hex(key, `${r.plan}|${r.pay}|${r.at}`);
}

export async function makeReceipt(plan: PlanId, pay: string, at: number, keySecret: string): Promise<Receipt> {
  return { plan, pay, at, sig: await sign({ plan, pay, at }, keySecret) };
}

export async function receiptValid(r: Receipt, keySecret: string): Promise<boolean> {
  return !!keySecret && timingSafeEqual(r.sig, await sign(r, keySecret));
}

export const isPaymentId = (v: unknown): v is string => typeof v === 'string' && /^pay_[A-Za-z0-9]{8,30}$/.test(v);

export function parseReceipt(o: unknown): Receipt | null {
  const r = o as Partial<Receipt> | null;
  if (!r || !isPlanId(r.plan) || !isPaymentId(r.pay) || typeof r.at !== 'number' || !Number.isFinite(r.at) || r.at <= 0 || typeof r.sig !== 'string' || !/^[0-9a-f]{64}$/.test(r.sig)) return null;
  return { plan: r.plan, pay: r.pay, at: r.at, sig: r.sig };
}

/** Everything in storage that looks like a receipt, each payment once, oldest first. */
export function parseReceipts(o: unknown): Receipt[] {
  const seen = new Set<string>(), out: Receipt[] = [];
  for (const x of Array.isArray(o) ? o : []) {
    const r = parseReceipt(x);
    if (r && !seen.has(r.pay)) {
      seen.add(r.pay);
      out.push(r);
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

export function entitlementFrom(receipts: readonly Receipt[]): Entitlement {
  let e = emptyEntitlement();
  for (const r of [...receipts].sort((a, b) => a.at - b.at)) e = applyPlan(e, r.plan, r.at);
  return e;
}

export interface PaymentFacts {
  status: string;
  currency: string;
  amount: number;
  refunded: number;
  plan: unknown;
  guest: boolean;
}

/** What a payment is good for. Coins are handed over once, at checkout: `restore` is for passes. */
export function judgePayment(p: PaymentFacts, price: number, restore: boolean): { ok: true; plan: PlanId } | { ok: false; code: 'unpaid' | 'refunded' | 'wrong' | 'coins' | 'account' } {
  if (!isPlanId(p.plan)) return { ok: false, code: 'wrong' };
  if (!p.guest) return { ok: false, code: 'account' };
  if (p.status === 'refunded' || p.refunded > 0) return { ok: false, code: 'refunded' };
  if (p.status !== 'captured' && !(p.status === 'authorized' && !restore)) return { ok: false, code: 'unpaid' };
  // at checkout the price must match; an old payment being restored was checked back then
  if (p.currency !== 'INR' || (!restore && p.amount < price)) return { ok: false, code: 'wrong' };
  if (restore && PLANS[p.plan].kind === 'coins') return { ok: false, code: 'coins' };
  return { ok: true, plan: p.plan };
}

export const RECEIPT_ERRORS: Record<'unpaid' | 'refunded' | 'wrong' | 'coins' | 'account', string> = {
  unpaid: 'That payment has not gone through yet. Give it a few minutes and try again.',
  refunded: 'That payment was refunded, so there is nothing to restore.',
  wrong: 'That payment is not for Sasta City.',
  coins: 'Coin packs are added once, on the device that bought them.',
  account: 'That was bought with an account: sign in to use it.',
};
