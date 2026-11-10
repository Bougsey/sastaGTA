/**
 * Razorpay REST calls + granting a paid plan (server only). Uses fetch + Basic auth
 * (key_id:key_secret), no SDK. Granting is idempotent: `payments/{paymentId}` is created
 * inside the same Firestore transaction that updates `users/{uid}`, so a payment counted by
 * /verify is not counted again by the webhook (or a retried request).
 */
import { applyPlan, isPlanId, planAmount, type PlanId } from '../../src/online/shared/plans.js';
import { db } from './firebaseAdmin.js';
import { env } from './http.js';

export interface RzpOrder {
  id: string;
  amount: number;
  amount_paid?: number;
  currency: string;
  status: string;
  receipt?: string;
  notes?: Record<string, string>;
}

export function razorpayConfigured(): boolean {
  return !!env('RAZORPAY_KEY_ID') && !!env('RAZORPAY_KEY_SECRET');
}

async function rzp<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const auth = Buffer.from(`${env('RAZORPAY_KEY_ID')}:${env('RAZORPAY_KEY_SECRET')}`).toString('base64');
  const res = await fetch(`https://api.razorpay.com/v1${path}`, {
    method: init?.method ?? 'GET',
    headers: { authorization: `Basic ${auth}`, 'content-type': 'application/json' },
    body: init?.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: { description?: string } };
  if (!res.ok) throw new Error(`Razorpay ${res.status}: ${data?.error?.description ?? 'request failed'}`);
  return data;
}

export function createOrder(plan: PlanId, uid: string): Promise<RzpOrder> {
  return rzp<RzpOrder>('/orders', {
    method: 'POST',
    body: {
      amount: planAmount(plan, process.env),
      currency: 'INR',
      // receipt: max 40 chars
      receipt: `sc_${uid.slice(0, 20)}_${Date.now().toString(36)}`,
      notes: { uid, plan },
    },
  });
}

export function fetchOrder(orderId: string): Promise<RzpOrder> {
  if (!/^order_[A-Za-z0-9]+$/.test(orderId)) return Promise.reject(new Error('bad order id'));
  return rzp<RzpOrder>(`/orders/${orderId}`);
}

export type GrantResult = 'granted' | 'duplicate';

/**
 * Applies the plan in the order's notes to the user in the notes. The order (fetched from
 * Razorpay, not from the client) is the source of truth for who paid and for what.
 */
export async function grantFromOrder(order: RzpOrder, paymentId: string, source: 'verify' | 'webhook'): Promise<{ result: GrantResult; uid: string; plan: PlanId }> {
  const uid = order.notes?.uid ?? '';
  const plan = order.notes?.plan;
  if (!uid || !isPlanId(plan)) throw new Error('order has no uid/plan notes');
  if (order.currency !== 'INR' || order.amount < planAmount(plan, process.env)) throw new Error('order amount does not match the plan');
  const store = db();
  const payRef = store.collection('payments').doc(paymentId);
  const userRef = store.collection('users').doc(uid);
  const result = await store.runTransaction(async (tx) => {
    const [pay, user] = await Promise.all([tx.get(payRef), tx.get(userRef)]);
    if (pay.exists) return 'duplicate' as const;
    const now = Date.now();
    const next = applyPlan(user.exists ? user.data() : null, plan, now);
    tx.set(userRef, { ...next, plan, premiumUpdatedAt: now }, { merge: true });
    tx.create(payRef, { uid, plan, orderId: order.id, amount: order.amount, currency: order.currency, source, at: now });
    return 'granted' as const;
  });
  return { result, uid, plan };
}
