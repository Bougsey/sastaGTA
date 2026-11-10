/**
 * Fixed-window rate limit (pure, unit tested). Used by `/api/npc-chat` both for the
 * in-memory per-instance counter and for the Firestore counter `chatUsage/{uid}`.
 */

export interface RateWindow {
  /** ms epoch the current window started */
  windowStart: number;
  count: number;
}

export interface RateResult {
  allowed: boolean;
  next: RateWindow;
  /** messages left in this window after this one */
  remaining: number;
  /** ms until the window resets */
  retryInMs: number;
}

export function rateLimitStep(prev: Partial<RateWindow> | null | undefined, now: number, limit: number, windowMs: number): RateResult {
  const hasStart = typeof prev?.windowStart === 'number' && Number.isFinite(prev.windowStart);
  const start = hasStart ? (prev!.windowStart as number) : now;
  const count = typeof prev?.count === 'number' && Number.isFinite(prev.count) ? Math.max(0, Math.floor(prev.count)) : 0;
  // no window yet, an expired one, or one in the future (clock skew, tampering): start fresh
  const fresh = !hasStart || now - start >= windowMs || start > now;
  const cur: RateWindow = fresh ? { windowStart: now, count: 0 } : { windowStart: start, count };
  const retryInMs = Math.max(0, cur.windowStart + windowMs - now);
  if (cur.count >= limit) return { allowed: false, next: cur, remaining: 0, retryInMs };
  const next = { windowStart: cur.windowStart, count: cur.count + 1 };
  return { allowed: true, next, remaining: Math.max(0, limit - next.count), retryInMs };
}
