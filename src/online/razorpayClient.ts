/**
 * Razorpay Checkout (lazy chunk). The order is created server-side (`/api/razorpay/order`,
 * which knows the price and the key secret); after payment the signature is verified
 * server-side (`/api/razorpay/verify`), which then writes premium / coins to Firestore.
 * The client never decides what was paid for.
 */
import type { OnlineHub } from './hub';
import { post } from './guestPurchases';
import { track } from './analytics';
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

export async function buyPlan(hub: OnlineHub, plan: PlanId): Promise<string> {
  const keyId = hub.cfg.razorpay?.keyId;
  // signed in: the purchase goes to the account. Otherwise it stays on this device
  const token = await hub.getIdToken();
  if (!keyId) return 'Payments are not available';
  if (hub.user && !token) return 'Sign in again first.';
  const item = { item_id: plan, item_name: PLANS[plan].name, price: PLANS[plan].amount / 100, quantity: 1 };
  track('begin_checkout', { currency: 'INR', value: item.price, items: [item] });
  try {
    const [Razorpay, order] = await Promise.all([loadCheckout(), post('/api/razorpay/order', { plan }, token)]);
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
          const v = await post('/api/razorpay/verify', r, t);
          if (v.ok) track('purchase', { transaction_id: r.razorpay_payment_id, currency: 'INR', value: item.price, items: [item] });
          if (token) return resolve(v.ok ? 'Payment successful. Thank you! Perks unlock in a few seconds.' : String(v.data.error ?? 'Payment received but not verified yet: it will apply shortly.'));
          if (v.ok && hub.addReceipt(v.data.receipt)) return resolve(PLANS[plan].kind === 'coins' ? 'Thank you! The coins are in your wallet.' : `Thank you! It is active on this device. Keep your payment id to restore it elsewhere: ${r.razorpay_payment_id}`);
          resolve(`${String(v.data.error ?? 'Your payment went through but we could not confirm it yet.')} Your payment id is ${r.razorpay_payment_id}: use it under "Already paid?" in a minute.`);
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
