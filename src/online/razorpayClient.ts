/**
 * Razorpay Checkout (lazy chunk). The order is created server-side (`/api/razorpay/order`,
 * which knows the price and the key secret); after payment the signature is verified
 * server-side (`/api/razorpay/verify`), which then writes premium / coins to Firestore.
 * The client never decides what was paid for.
 */
import type { OnlineHub } from './hub';
import { PLANS, type PlanId } from './shared/plans';

interface RzpResponse {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}
interface RzpInstance {
  open(): void;
  on(ev: 'payment.failed', fn: (r: { error?: { description?: string } }) => void): void;
}
type RzpCtor = new (opts: Record<string, unknown>) => RzpInstance;

const CHECKOUT_SRC = 'https://checkout.razorpay.com/v1/checkout.js';

let loading: Promise<RzpCtor> | null = null;
function loadCheckout(): Promise<RzpCtor> {
  const w = window as Window & { Razorpay?: RzpCtor };
  if (w.Razorpay) return Promise.resolve(w.Razorpay);
  return (loading ??= new Promise<RzpCtor>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = CHECKOUT_SRC;
    s.async = true;
    s.onload = () => (w.Razorpay ? resolve(w.Razorpay) : reject(new Error('Razorpay did not load')));
    s.onerror = () => {
      loading = null;
      reject(new Error('Could not load Razorpay checkout'));
    };
    document.head.appendChild(s);
  }));
}

async function post(path: string, token: string, body: unknown): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  let data: Record<string, unknown> = {};
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    /* empty body */
  }
  return { ok: res.ok, data };
}

export async function buyPlan(hub: OnlineHub, plan: PlanId): Promise<string> {
  const keyId = hub.cfg.razorpay?.keyId;
  const token = await hub.getIdToken();
  if (!keyId || !token) return 'Sign in first.';
  try {
    const [Razorpay, order] = await Promise.all([loadCheckout(), post('/api/razorpay/order', token, { plan })]);
    if (!order.ok) return String(order.data.error ?? 'Could not start the payment.');
    const u = hub.user;
    return await new Promise<string>((resolve) => {
      const rzp = new Razorpay({
        key: keyId,
        order_id: order.data.orderId,
        amount: order.data.amount,
        currency: order.data.currency,
        name: 'Sasta City',
        description: PLANS[plan].name,
        prefill: { email: u?.email ?? '', name: u?.displayName ?? '' },
        notes: { plan },
        theme: { color: '#3ef0c8' },
        handler: async (r: RzpResponse) => {
          const t = (await hub.getIdToken()) ?? token;
          const v = await post('/api/razorpay/verify', t, r).catch(() => ({ ok: false, data: {} as Record<string, unknown> }));
          resolve(v.ok ? 'Payment successful. Thank you! Perks unlock in a few seconds.' : String(v.data.error ?? 'Payment received but not verified yet: it will apply shortly (webhook).'));
        },
        modal: { ondismiss: () => resolve('Payment cancelled.') },
      });
      rzp.on('payment.failed', (r) => resolve(`Payment failed: ${r.error?.description ?? 'unknown error'}`));
      rzp.open();
    });
  } catch (e) {
    return String((e as Error)?.message ?? e);
  }
}
