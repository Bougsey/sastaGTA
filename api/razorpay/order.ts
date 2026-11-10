/**
 * POST /api/razorpay/order  { plan }  (Authorization: Bearer <Firebase ID token>)
 * Creates a Razorpay order for a plan. The price comes from the server (plans.ts + env
 * overrides), never from the client. Returns { orderId, amount, currency }.
 */
import { enabledPlans, isPlanId } from '../../src/online/shared/plans.js';
import { adminConfigured, verifyUser } from '../_lib/firebaseAdmin.js';
import { bearer, onlyPost, readJson, send, type Req, type Res } from '../_lib/http.js';
import { createOrder, razorpayConfigured } from '../_lib/razorpay.js';

export default async function handler(req: Req, res: Res): Promise<void> {
  if (!onlyPost(req, res)) return;
  if (!razorpayConfigured() || !adminConfigured()) return send(res, 503, { error: 'Payments are not set up on this server.' });
  const user = await verifyUser(bearer(req));
  if (!user) return send(res, 401, { error: 'Please sign in again.' });
  const body = (await readJson(req)) as { plan?: unknown } | null;
  const plan = body?.plan;
  if (!isPlanId(plan) || !enabledPlans(process.env).includes(plan)) return send(res, 400, { error: 'Unknown plan.' });
  try {
    const order = await createOrder(plan, user.uid);
    send(res, 200, { orderId: order.id, amount: order.amount, currency: order.currency });
  } catch (e) {
    console.error('[razorpay/order]', e);
    send(res, 502, { error: 'Could not create the order. Try again.' });
  }
}
