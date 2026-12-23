import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { hmacSha256Hex } from '../src/online/shared/razorpaySig';

// The real serverless functions, with Razorpay's API played by `rzp` below.
type Handler = (req: unknown, res: unknown) => Promise<void>;
const files = import.meta.glob<{ default: Handler }>('../api/razorpay/*.ts');
const SECRET = 'test-secret', HOOK = 'hook-secret';
type Order = { id: string; amount: number; amount_paid: number; currency: string; status: string; notes: Record<string, string> };
type Payment = { id: string; status: string; amount: number; currency: string; order_id: string; amount_refunded: number; created_at: number };
let orders: Record<string, Order>, payments: Record<string, Payment>, ip = 0;

async function call(name: string, body: unknown, headers: Record<string, string> = {}): Promise<{ status: number; data: Record<string, any> }> {
  const { default: h } = await files[`../api/razorpay/${name}.ts`]();
  const raw = typeof body === 'string' ? body : JSON.stringify(body);
  const req = { method: 'POST', headers: { 'x-forwarded-for': `10.0.0.${ip}`, ...headers }, async *[Symbol.asyncIterator]() { yield raw; } };
  let text = '';
  const res = { statusCode: 200, setHeader() {}, end(t: string) { text = t; } };
  await h(req, res);
  return { status: res.statusCode, data: JSON.parse(text) };
}
const pay = async (order: string, over: Partial<Payment> = {}) => {
  const id = 'pay_TESTTESTTEST01';
  payments[id] = { id, status: 'captured', amount: orders[order].amount, currency: 'INR', order_id: order, amount_refunded: 0, created_at: 1_800_000_000, ...over };
  Object.assign(orders[order], { status: 'paid', amount_paid: payments[id].amount });
  return { razorpay_order_id: order, razorpay_payment_id: id, razorpay_signature: await hmacSha256Hex(SECRET, `${order}|${id}`) };
};

// the first load pulls in firebase-admin, which is slow on a busy machine: not part of any test's time
beforeAll(async () => {
  await Promise.all(Object.values(files).map((load) => load()));
}, 60_000);
beforeEach(() => {
  orders = {};
  payments = {};
  ip++;
  vi.stubEnv('RAZORPAY_KEY_ID', 'rzp_test_standin');
  vi.stubEnv('RAZORPAY_KEY_SECRET', SECRET);
  vi.stubEnv('RAZORPAY_WEBHOOK_SECRET', HOOK);
  vi.stubGlobal('fetch', async (url: string, init?: { method?: string; body?: string }) => {
    const path = url.replace('https://api.razorpay.com/v1', '');
    if (path === '/orders' && init?.method === 'POST') {
      const o = { id: 'order_TEST1', status: 'created', amount_paid: 0, ...JSON.parse(init.body!) } as Order;
      return Response.json((orders[o.id] = o));
    }
    const hit = path.startsWith('/orders/') ? orders[path.slice(8)] : payments[path.slice(10)];
    return hit ? Response.json(hit) : Response.json({ error: { description: 'not found' } }, { status: 400 });
  });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('buying without an account (server functions)', () => {
  it('order, pay, verify: a receipt for the right plan', async () => {
    const o = await call('order', { plan: 'pass-month' });
    expect(o.status).toBe(200);
    expect(orders.order_TEST1).toMatchObject({ amount: 9900, currency: 'INR', notes: { guest: '1', plan: 'pass-month' } });
    const v = await call('verify', await pay('order_TEST1'));
    expect(v.status).toBe(200);
    expect(v.data.receipt).toMatchObject({ plan: 'pass-month', pay: 'pay_TESTTESTTEST01', at: 1_800_000_000_000 });
  });
  it('a forged signature or a failed payment gets nothing', async () => {
    await call('order', { plan: 'pass-life' });
    const r = await pay('order_TEST1');
    expect((await call('verify', { ...r, razorpay_signature: 'a'.repeat(64) })).status).toBe(400);
    payments[r.razorpay_payment_id].status = 'failed';
    expect((await call('verify', r)).data.receipt).toBeUndefined();
  });
  it('restores a pass; refuses refunds, coins and unknown ids', async () => {
    await call('order', { plan: 'pass-life' });
    const { razorpay_payment_id: paymentId } = await pay('order_TEST1');
    expect((await call('restore', { paymentId })).data.receipt.plan).toBe('pass-life');
    payments[paymentId].amount_refunded = 100;
    expect((await call('restore', { paymentId })).status).toBe(410);
    payments[paymentId].amount_refunded = 0;
    orders.order_TEST1.notes.plan = 'coins-500';
    expect((await call('restore', { paymentId })).status).toBe(400);
    expect((await call('restore', { paymentId: 'pay_NOPENOPENOPE' })).status).toBe(502);
    expect((await call('restore', { paymentId: '../orders' })).status).toBe(400);
  });
  it('slows down someone guessing payment ids', async () => {
    let last = 0;
    for (let i = 0; i < 9; i++) last = (await call('restore', { paymentId: 'pay_NOPENOPENOPE' })).status;
    expect(last).toBe(429);
  });
  it('the webhook accepts a guest payment quietly, so Razorpay does not keep retrying', async () => {
    await call('order', { plan: 'pass-month' });
    const { razorpay_payment_id: id } = await pay('order_TEST1');
    const body = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: payments[id] }, order: { entity: orders.order_TEST1 } } });
    const ok = await call('webhook', body, { 'x-razorpay-signature': await hmacSha256Hex(HOOK, body) });
    expect(ok.status).toBe(200);
    expect((await call('webhook', body, { 'x-razorpay-signature': 'b'.repeat(64) })).status).toBe(400);
  });
  it('does nothing until the keys are set', async () => {
    vi.stubEnv('RAZORPAY_KEY_SECRET', '');
    for (const f of ['order', 'verify', 'restore']) expect((await call(f, {})).status).toBe(503);
  });
});
