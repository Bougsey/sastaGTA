/**
 * POST /api/razorpay/restore  { paymentId }
 * Brings a pass bought without an account to another device (or re-checks one now and then): asks
 * Razorpay about the payment and answers with a fresh signed receipt. Refunded payments and coin
 * packs are refused. The payment id is in the buyer's Razorpay email / SMS.
 */
import { RECEIPT_ERRORS } from '../../src/online/shared/receipt.js';
import { onlyPost, readJson, send, tooMany, type Req, type Res } from '../_lib/http.js';
import { guestReceipt, razorpayConfigured } from '../_lib/razorpay.js';

export default async function handler(req: Req, res: Res): Promise<void> {
  if (!onlyPost(req, res)) return;
  if (!razorpayConfigured()) return send(res, 503, { error: 'Payments are not set up on this server.' });
  // payment ids can't be guessed, and this keeps it that way
  if (tooMany(req, 8)) return send(res, 429, { error: 'Too many tries. Wait a minute.' });
  const body = (await readJson(req)) as { paymentId?: unknown } | null;
  const id = typeof body?.paymentId === 'string' ? body.paymentId.trim() : '';
  try {
    const g = await guestReceipt(id, true);
    if ('receipt' in g) return send(res, 200, { ok: true, receipt: g.receipt });
    send(res, g.code === 'refunded' ? 410 : 400, { error: RECEIPT_ERRORS[g.code], code: g.code });
  } catch (e) {
    console.error('[razorpay/restore]', e);
    send(res, 502, { error: 'Could not find that payment. Check the id and try again.' });
  }
}
