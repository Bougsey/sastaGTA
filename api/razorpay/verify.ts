/**
 * POST /api/razorpay/verify  { razorpay_order_id, razorpay_payment_id, razorpay_signature }
 * (Authorization: Bearer <Firebase ID token>)
 *
 * Checks the Checkout signature (HMAC-SHA256 of "order_id|payment_id" with the key
 * secret), re-fetches the order from Razorpay, checks it belongs to the signed-in user and
 * is paid, then grants the plan in Firestore (idempotent; the webhook may also grant it).
 * Without a token: a guest purchase, answered with a signed receipt the device keeps.
 */
import { RECEIPT_ERRORS } from '../../src/online/shared/receipt.js';
import { verifyPaymentSignature } from '../../src/online/shared/razorpaySig.js';
import { adminConfigured, verifyUser } from '../_lib/firebaseAdmin.js';
import { bearer, env, onlyPost, readJson, send, type Req, type Res } from '../_lib/http.js';
import { fetchOrder, grantFromOrder, guestReceipt, razorpayConfigured } from '../_lib/razorpay.js';

export default async function handler(req: Req, res: Res): Promise<void> {
  if (!onlyPost(req, res)) return;
  if (!razorpayConfigured()) return send(res, 503, { error: 'Payments are not set up on this server.' });
  const token = bearer(req);
  const user = token && adminConfigured() ? await verifyUser(token) : null;
  if (token && !user) return send(res, 401, { error: 'Please sign in again.' });
  const b = ((await readJson(req)) ?? {}) as Record<string, unknown>;
  const orderId = typeof b.razorpay_order_id === 'string' ? b.razorpay_order_id : '';
  const paymentId = typeof b.razorpay_payment_id === 'string' ? b.razorpay_payment_id : '';
  const signature = typeof b.razorpay_signature === 'string' ? b.razorpay_signature : '';
  if (!/^pay_[A-Za-z0-9]+$/.test(paymentId)) return send(res, 400, { error: 'Bad payment id.' });
  if (!(await verifyPaymentSignature(orderId, paymentId, signature, env('RAZORPAY_KEY_SECRET')))) {
    return send(res, 400, { error: 'Payment signature did not match.' });
  }
  try {
    if (!user) {
      const g = await guestReceipt(paymentId, false);
      return 'receipt' in g ? send(res, 200, { ok: true, receipt: g.receipt }) : send(res, 400, { error: RECEIPT_ERRORS[g.code] });
    }
    const order = await fetchOrder(orderId);
    if (order.notes?.uid !== user.uid) return send(res, 403, { error: 'This order belongs to another account.' });
    // a valid signature means the payment was authorized/captured for this order
    const g = await grantFromOrder(order, paymentId, 'verify');
    send(res, 200, { ok: true, plan: g.plan, duplicate: g.result === 'duplicate' });
  } catch (e) {
    console.error('[razorpay/verify]', e);
    send(res, 500, { error: 'Payment received; it will be applied shortly.' });
  }
}
