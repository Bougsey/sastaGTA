import { describe, expect, it } from 'vitest';
import { GuestPurchases } from '../src/online/guestPurchases';
import { isPremiumActive } from '../src/online/shared/plans';
import { entitlementFrom, isPaymentId, judgePayment, makeReceipt, parseReceipts, receiptValid } from '../src/online/shared/receipt';

const SECRET = 'EnLs21M47BllR3X8PSFtjtbd';
const DAY = 86_400_000;
const T = Date.UTC(2027, 0, 1);
const ok = { status: 'captured', currency: 'INR', amount: 9900, refunded: 0, plan: 'pass-month', guest: true };
const mem = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};

describe('purchases without an account', () => {
  it('signs receipts; changing anything breaks the signature', async () => {
    const r = await makeReceipt('pass-month', 'pay_IH4NVgf4Dreq1l', T, SECRET);
    expect(await receiptValid(r, SECRET)).toBe(true);
    expect(await receiptValid({ ...r, plan: 'pass-life' }, SECRET)).toBe(false);
    expect(await receiptValid({ ...r, at: T + DAY }, SECRET)).toBe(false);
    expect(await receiptValid(r, 'other')).toBe(false);
    expect(await receiptValid(r, '')).toBe(false);
  });
  it('only a paid, unrefunded, full-price guest payment counts', () => {
    expect(judgePayment(ok, 9900, false)).toEqual({ ok: true, plan: 'pass-month' });
    expect(judgePayment({ ...ok, amount: 100 }, 9900, false)).toMatchObject({ code: 'wrong' });
    expect(judgePayment({ ...ok, currency: 'USD' }, 9900, false)).toMatchObject({ code: 'wrong' });
    expect(judgePayment({ ...ok, plan: 'x' }, 9900, false)).toMatchObject({ code: 'wrong' });
    expect(judgePayment({ ...ok, guest: false }, 9900, false)).toMatchObject({ code: 'account' });
    expect(judgePayment({ ...ok, status: 'failed' }, 9900, false)).toMatchObject({ code: 'unpaid' });
    expect(judgePayment({ ...ok, refunded: 9900 }, 9900, true)).toMatchObject({ code: 'refunded' });
    // authorized is fine at checkout (it is captured moments later), not for a restore
    expect(judgePayment({ ...ok, status: 'authorized' }, 9900, false).ok).toBe(true);
    expect(judgePayment({ ...ok, status: 'authorized' }, 9900, true).ok).toBe(false);
  });
  it('restores passes (also after a price rise), never coins', () => {
    expect(judgePayment(ok, 19900, true).ok).toBe(true);
    expect(judgePayment({ ...ok, plan: 'coins-500' }, 4900, true)).toMatchObject({ code: 'coins' });
  });
  it('adds up passes and coins from receipts, each payment once', async () => {
    const a = await makeReceipt('pass-month', 'pay_AAAAAAAAAAAAAA', T, SECRET), b = await makeReceipt('pass-month', 'pay_BBBBBBBBBBBBBB', T + 10 * DAY, SECRET);
    const c = await makeReceipt('coins-500', 'pay_CCCCCCCCCCCCCC', T, SECRET);
    const e = entitlementFrom(parseReceipts([b, a, a, c, { junk: 1 }, null]));
    expect(e.premiumUntil).toBe(T + 60 * DAY);
    expect(e.coinsPurchased).toBe(500);
    expect(isPaymentId('pay_IH4NVgf4Dreq1l')).toBe(true);
    expect(isPaymentId('order_x')).toBe(false);
  });
  it('keeps them on the device and hands coins over once', async () => {
    const kv = mem();
    const g = new GuestPurchases(kv);
    expect(g.add({ plan: 'pass-life' })).toBe(false);
    expect(g.add(await makeReceipt('coins-500', 'pay_CCCCCCCCCCCCCC', T, SECRET))).toBe(true);
    expect(g.add(await makeReceipt('pass-life', 'pay_DDDDDDDDDDDDDD', T, SECRET))).toBe(true);
    expect(g.takeCoins()).toBe(500);
    const again = new GuestPurchases(kv);
    expect(again.takeCoins()).toBe(0);
    expect(isPremiumActive(again.entitlement, T + 9999 * DAY)).toBe(true);
  });
});
