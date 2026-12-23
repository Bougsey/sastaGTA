/**
 * Razorpay REST calls + granting a paid plan (server only). Uses fetch + Basic auth
 * (key_id:key_secret), no SDK. Granting is idempotent: `payments/{paymentId}` is created
 * inside the same Firestore transaction that updates `users/{uid}`, so a payment counted by
 * /verify is not counted again by the webhook (or a retried request).
 */
import { applyPlan, isPlanId, planAmount, type PlanId } from '../../src/online/shared/plans.js';
import { isPaymentId, judgePayment, makeReceipt, type Receipt, type RECEIPT_ERRORS } from '../../src/online/shared/receipt.js';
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

/** `uid` null = bought without an account: the buyer gets a signed receipt instead */
export function createOrder(plan: PlanId, uid: string | null): Promise<RzpOrder> {
  return rzp<RzpOrder>('/orders', {
    method: 'POST',
    body: {
      amount: planAmount(plan, process.env),
      currency: 'INR',
      // receipt: max 40 chars
      receipt: `sc_${(uid ?? 'guest').slice(0, 20)}_${Date.now().toString(36)}`,
      notes: uid ? { uid, plan } : { guest: '1', plan },
    },
  });
}

export function fetchOrder(orderId: string): Promise<RzpOrder> {
  if (!/^order_[A-Za-z0-9]+$/.test(orderId)) return Promise.reject(new Error('bad order id'));
  return rzp<RzpOrder>(`/orders/${orderId}`);
}

export interface RzpPayment {
  id: string;
  status: string;
  amount: number;
  currency: string;
  order_id: string | null;
  amount_refunded?: number;
  created_at: number;
}

/** Guest purchase: ask Razorpay about the payment and its order, and sign a receipt if it holds up. */
export async function guestReceipt(paymentId: string, restore: boolean): Promise<{ receipt: Receipt } | { code: keyof typeof RECEIPT_ERRORS }> {
  if (!isPaymentId(paymentId)) return { code: 'wrong' };
  const p = await rzp<RzpPayment>(`/payments/${paymentId}`);
  if (!p.order_id) return { code: 'wrong' };
  const order = await fetchOrder(p.order_id);
  const plan = order.notes?.plan;
  const v = judgePayment(
    { status: p.status, currency: p.currency, amount: p.amount, refunded: p.amount_refunded ?? 0, plan, guest: order.notes?.guest === '1' },
    isPlanId(plan) ? planAmount(plan, process.env) : Infinity,
    restore,
  );
  if (!v.ok) return { code: v.code };
  return { receipt: await makeReceipt(v.plan, p.id, p.created_at * 1000, env('RAZORPAY_KEY_SECRET')) };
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
