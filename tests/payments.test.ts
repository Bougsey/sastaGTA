import { describe, expect, it } from 'vitest';
import { hmacSha256Hex, timingSafeEqual, verifyPaymentSignature, verifyWebhookSignature } from '../src/online/shared/razorpaySig';
import { applyPlan, enabledPlans, formatRupees, isPlanId, isPremiumActive, planAmount, PLANS, unclaimedCoins } from '../src/online/shared/plans';

// Vectors computed independently with:
//   printf '%s' 'order_IluGWxBm9U8zJ8|pay_IH4NVgf4Dreq1l' | openssl dgst -sha256 -hmac 'EnLs21M47BllR3X8PSFtjtbd'
//   printf '%s' '{"entity":"event","event":"order.paid"}' | openssl dgst -sha256 -hmac 'whsec_test_123'
const SECRET = 'EnLs21M47BllR3X8PSFtjtbd';
const ORDER = 'order_IluGWxBm9U8zJ8';
const PAY = 'pay_IH4NVgf4Dreq1l';
const SIG = 'c7a6b6e37e5fb8b5387cd93cff2f9cedbf5cb78112fd50292c56b4cecb49b80d';
const WH_BODY = '{"entity":"event","event":"order.paid"}';
const WH_SECRET = 'whsec_test_123';
const WH_SIG = 'dbf92468478aefd053e7c581f4d95296addd2b959cb391ba8a983e1eae2a87ed';

describe('Razorpay signatures', () => {
  it('HMAC-SHA256 hex matches openssl', async () => {
    expect(await hmacSha256Hex(SECRET, `${ORDER}|${PAY}`)).toBe(SIG);
    expect(await hmacSha256Hex(WH_SECRET, WH_BODY)).toBe(WH_SIG);
  });

  it('accepts a valid checkout signature (case-insensitive hex)', async () => {
    expect(await verifyPaymentSignature(ORDER, PAY, SIG, SECRET)).toBe(true);
    expect(await verifyPaymentSignature(ORDER, PAY, SIG.toUpperCase(), SECRET)).toBe(true);
  });

  it('rejects tampered ids, wrong secret, malformed signatures', async () => {
    expect(await verifyPaymentSignature('order_other', PAY, SIG, SECRET)).toBe(false);
    expect(await verifyPaymentSignature(ORDER, 'pay_other', SIG, SECRET)).toBe(false);
    expect(await verifyPaymentSignature(ORDER, PAY, SIG, 'wrong')).toBe(false);
    expect(await verifyPaymentSignature(ORDER, PAY, SIG.slice(0, 63), SECRET)).toBe(false);
    expect(await verifyPaymentSignature(ORDER, PAY, 'zz' + SIG.slice(2), SECRET)).toBe(false);
    expect(await verifyPaymentSignature(ORDER, PAY, SIG, '')).toBe(false);
  });

  it('verifies webhook bodies byte for byte', async () => {
    expect(await verifyWebhookSignature(WH_BODY, WH_SIG, WH_SECRET)).toBe(true);
    expect(await verifyWebhookSignature(new TextEncoder().encode(WH_BODY), WH_SIG, WH_SECRET)).toBe(true);
    // re-serialised JSON (a space added) no longer matches
    expect(await verifyWebhookSignature('{"entity": "event","event":"order.paid"}', WH_SIG, WH_SECRET)).toBe(false);
    expect(await verifyWebhookSignature(WH_BODY, null, WH_SECRET)).toBe(false);
    expect(await verifyWebhookSignature(WH_BODY, WH_SIG, '')).toBe(false);
  });

  it('timingSafeEqual', () => {
    expect(timingSafeEqual('abc', 'abc')).toBe(true);
    expect(timingSafeEqual('abc', 'abd')).toBe(false);
    expect(timingSafeEqual('abc', 'abcd')).toBe(false);
    expect(timingSafeEqual('', '')).toBe(true);
  });
});

describe('plans', () => {
  const DAY = 86_400_000;
  const now = 1_700_000_000_000;

  it('ids and defaults', () => {
    expect(isPlanId('pass-month')).toBe(true);
    expect(isPlanId('toString')).toBe(false);
    expect(isPlanId(5)).toBe(false);
    expect(PLANS['pass-month'].amount).toBe(9900);
    expect(formatRupees(9900)).toBe('₹99');
    expect(formatRupees(199900)).toBe('₹1,999');
    expect(formatRupees(4950)).toBe('₹49.50');
  });

  it('env overrides prices, ignoring junk and amounts under ₹1', () => {
    expect(planAmount('pass-month', { PRICE_PASS_MONTH_PAISE: '14900' })).toBe(14900);
    expect(planAmount('pass-month', { PRICE_PASS_MONTH_PAISE: ' 14900 ' })).toBe(14900);
    expect(planAmount('pass-month', { PRICE_PASS_MONTH_PAISE: '0' })).toBe(9900);
    expect(planAmount('pass-month', { PRICE_PASS_MONTH_PAISE: '99.5' })).toBe(9900);
    expect(planAmount('pass-month', { PRICE_PASS_MONTH_PAISE: '-100' })).toBe(9900);
    expect(planAmount('pass-month', {})).toBe(9900);
  });

  it('plans can be disabled', () => {
    expect(enabledPlans({ DISABLED_PLANS: 'pass-year, coins-1500' })).not.toContain('pass-year');
    expect(enabledPlans({ DISABLED_PLANS: 'pass-year, coins-1500' })).toContain('pass-month');
    expect(enabledPlans({}).length).toBe(Object.keys(PLANS).length);
  });

  it('premium is active until it expires; null = lifetime', () => {
    expect(isPremiumActive(null, now)).toBe(false);
    expect(isPremiumActive({ premium: false, premiumUntil: null }, now)).toBe(false);
    expect(isPremiumActive({ premium: true, premiumUntil: null }, now)).toBe(true);
    expect(isPremiumActive({ premium: true, premiumUntil: now + 1 }, now)).toBe(true);
    expect(isPremiumActive({ premium: true, premiumUntil: now }, now)).toBe(false);
  });

  it('passes stack, lifetime wins, coin packs add up', () => {
    const a = applyPlan(null, 'pass-month', now);
    expect(a).toEqual({ premium: true, premiumUntil: now + 30 * DAY, coinsPurchased: 0 });
    const b = applyPlan(a, 'pass-month', now + 10 * DAY);
    expect(b.premiumUntil).toBe(now + 60 * DAY);
    // expired pass: starts from now
    const c = applyPlan({ premium: true, premiumUntil: now - DAY }, 'pass-month', now);
    expect(c.premiumUntil).toBe(now + 30 * DAY);
    const life = applyPlan(b, 'pass-life', now);
    expect(life.premiumUntil).toBeNull();
    expect(applyPlan(life, 'pass-year', now).premiumUntil).toBeNull();
    const coins = applyPlan(applyPlan(life, 'coins-500', now), 'coins-1500', now);
    expect(coins.coinsPurchased).toBe(2000);
    expect(coins.premium).toBe(true);
  });

  it('unclaimed coins never go negative', () => {
    expect(unclaimedCoins(2000, 500)).toBe(1500);
    expect(unclaimedCoins(500, 2000)).toBe(0);
    expect(unclaimedCoins(undefined, undefined)).toBe(0);
    expect(unclaimedCoins('9' as unknown, 0)).toBe(0);
  });
});
