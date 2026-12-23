/**
 * Tiny helpers for Vercel Node functions using only Node's http types (no @vercel/node).
 * Files in `api/_lib` start with `_` so Vercel does not expose them as endpoints.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { rateLimitStep, type RateWindow } from '../../src/online/shared/rateLimit.js';

export type Req = IncomingMessage & { body?: unknown };
export type Res = ServerResponse;

const MAX_BODY = 64 * 1024;

export function send(res: Res, status: number, data: unknown): void {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify(data));
}

/** The raw request body (needed for webhook signatures). Don't touch `req.body` before this. */
export async function readRaw(req: Req): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req as AsyncIterable<Buffer | string>) {
    const b = typeof c === 'string' ? Buffer.from(c) : c;
    size += b.length;
    if (size > MAX_BODY) throw new Error('body too large');
    chunks.push(b);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/** JSON body: uses Vercel's parsed `req.body` if present, else reads the stream. */
export async function readJson(req: Req): Promise<unknown> {
  // Vercel's helpers define req.body as a lazy getter; read it once
  const pre = (req as { body?: unknown }).body;
  if (pre !== undefined && pre !== null && typeof pre === 'object' && !Buffer.isBuffer(pre)) return pre;
  const raw = typeof pre === 'string' ? pre : Buffer.isBuffer(pre) ? pre.toString('utf8') : await readRaw(req);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function bearer(req: Req): string | null {
  const h = req.headers.authorization;
  if (!h || typeof h !== 'string') return null;
  const m = /^Bearer\s+(.+)$/i.exec(h.trim());
  return m ? m[1] : null;
}

export function onlyPost(req: Req, res: Res): boolean {
  if (req.method === 'POST') return true;
  res.setHeader('allow', 'POST');
  send(res, 405, { error: 'Method not allowed' });
  return false;
}

/** Best-effort limit per caller and per function instance (no storage needed). True = too many. */
const hits = new Map<string, RateWindow>();
export function tooMany(req: Req, limit: number, windowMs = 60_000): boolean {
  const fwd = req.headers['x-forwarded-for'];
  const ip = (Array.isArray(fwd) ? fwd[0] : fwd ?? '').split(',')[0].trim() || 'unknown';
  if (hits.size > 5000) hits.clear();
  const r = rateLimitStep(hits.get(ip), Date.now(), limit, windowMs);
  hits.set(ip, r.next);
  return !r.allowed;
}

export function env(name: string): string {
  return (process.env[name] ?? '').trim();
}
