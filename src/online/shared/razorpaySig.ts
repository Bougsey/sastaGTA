/**
 * Razorpay signature checks (unit tested), shared by `/api/razorpay/*`. No imports: it
 * uses the Web Crypto API (`globalThis.crypto.subtle`), which Node 18+ and browsers both have.
 *
 * Razorpay's documented schemes:
 * - Checkout success: `razorpay_signature = hex(HMAC_SHA256(key_secret, order_id + "|" + razorpay_payment_id))`
 * - Webhooks:         `X-Razorpay-Signature = hex(HMAC_SHA256(webhook_secret, raw_request_body))`
 */

const enc = new TextEncoder();

export async function hmacSha256Hex(secret: string, message: string | Uint8Array): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const data = typeof message === 'string' ? enc.encode(message) : message;
  const sig = await crypto.subtle.sign('HMAC', key, data as BufferSource);
  let hex = '';
  for (const b of new Uint8Array(sig)) hex += b.toString(16).padStart(2, '0');
  return hex;
}

/** Constant-time string compare (no early exit on the first different character). */
export function timingSafeEqual(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  let diff = a.length ^ b.length;
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

const HEX64 = /^[0-9a-f]{64}$/i;

export async function verifyPaymentSignature(orderId: string, paymentId: string, signature: string, keySecret: string): Promise<boolean> {
  if (!orderId || !paymentId || !keySecret || typeof signature !== 'string' || !HEX64.test(signature)) return false;
  const expected = await hmacSha256Hex(keySecret, `${orderId}|${paymentId}`);
  return timingSafeEqual(expected, signature.toLowerCase());
}

export async function verifyWebhookSignature(rawBody: string | Uint8Array, signature: string | null | undefined, webhookSecret: string): Promise<boolean> {
  if (!webhookSecret || typeof signature !== 'string' || !HEX64.test(signature)) return false;
  const expected = await hmacSha256Hex(webhookSecret, rawBody);
  return timingSafeEqual(expected, signature.toLowerCase());
}
