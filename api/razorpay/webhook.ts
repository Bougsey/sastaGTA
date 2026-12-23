/**
 * POST /api/razorpay/webhook  (called by Razorpay, not by the game)
 *
 * Verifies `X-Razorpay-Signature` (HMAC-SHA256 of the RAW body with RAZORPAY_WEBHOOK_SECRET),
 * then on `order.paid` / `payment.captured` grants the plan from the order's notes. Safe to
 * receive twice: grants are keyed by payment id (see _lib/razorpay.ts). This is the backup
 * path for players who close the tab before /verify returns.
 */
import { verifyWebhookSignature } from '../../src/online/shared/razorpaySig.js';
import { adminConfigured } from '../_lib/firebaseAdmin.js';
import { env, onlyPost, readRaw, send, type Req, type Res } from '../_lib/http.js';
import { fetchOrder, grantFromOrder, razorpayConfigured, type RzpOrder } from '../_lib/razorpay.js';

interface WebhookBody {
  event?: string;
  payload?: {
    payment?: { entity?: { id?: string; order_id?: string; status?: string } };
    order?: { entity?: RzpOrder };
  };
}

export default async function handler(req: Req, res: Res): Promise<void> {
  if (!onlyPost(req, res)) return;
  const secret = env('RAZORPAY_WEBHOOK_SECRET');
  if (!secret || !razorpayConfigured()) return send(res, 503, { error: 'not configured' });
  let raw: string;
  try {
    raw = await readRaw(req);
  } catch {
    return send(res, 413, { error: 'too large' });
  }
  const sig = req.headers['x-razorpay-signature'];
  if (!(await verifyWebhookSignature(raw, typeof sig === 'string' ? sig : null, secret))) return send(res, 400, { error: 'bad signature' });
  let body: WebhookBody;
  try {
    body = JSON.parse(raw) as WebhookBody;
  } catch {
    return send(res, 400, { error: 'bad json' });
  }
  if (body.event !== 'order.paid' && body.event !== 'payment.captured') return send(res, 200, { ignored: body.event ?? '' });
  const pay = body.payload?.payment?.entity;
  const paymentId = pay?.id ?? '';
  const orderId = pay?.order_id ?? body.payload?.order?.entity?.id ?? '';
  if (!paymentId || !orderId) return send(res, 200, { ignored: 'no order' });
  try {
    // re-fetch the order so we act on Razorpay's current data (amount, notes)
    const order = await fetchOrder(orderId);
    // no account to credit: the buyer's device has the receipt, or restores it with the payment id
    if (order.notes?.guest === '1' || !adminConfigured()) return send(res, 200, { ignored: 'guest' });
    const g = await grantFromOrder(order, paymentId, 'webhook');
    send(res, 200, { ok: true, result: g.result });
  } catch (e) {
    console.error('[razorpay/webhook]', e);
    // 5xx makes Razorpay retry later
    send(res, 500, { error: 'grant failed' });
  }
}
