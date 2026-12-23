import { entitlementFrom, parseReceipt, parseReceipts, type Receipt } from './shared/receipt';
import type { Entitlement } from './shared/plans';

type KV = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const KEY = 'sasta.receipts.v1';
/** ask the server again this often whether a pass still stands (refunds) */
const RECHECK_MS = 7 * 86_400_000;

/** Purchases made without an account, kept on this device. */
export class GuestPurchases {
  private list: Receipt[] = [];
  private coinsTaken = 0;
  private checkedAt = 0;

  constructor(private storage: KV | null) {
    try {
      const o = JSON.parse(storage?.getItem(KEY) ?? 'null') as { list?: unknown; coinsTaken?: unknown; checkedAt?: unknown } | null;
      this.list = parseReceipts(o?.list);
      if (typeof o?.coinsTaken === 'number' && o.coinsTaken > 0) this.coinsTaken = Math.floor(o.coinsTaken);
      if (typeof o?.checkedAt === 'number') this.checkedAt = o.checkedAt;
    } catch {
      /* unreadable: start empty; passes can be restored */
    }
  }

  get entitlement(): Entitlement {
    return entitlementFrom(this.list);
  }
  get coinsLeft(): number {
    return Math.max(0, this.entitlement.coinsPurchased - this.coinsTaken);
  }
  get lastPaymentId(): string | null {
    return this.list[this.list.length - 1]?.pay ?? null;
  }

  private save(): void {
    try {
      this.storage?.setItem(KEY, JSON.stringify({ list: this.list, coinsTaken: this.coinsTaken, checkedAt: this.checkedAt }));
    } catch {
      /* storage blocked: lasts until the tab closes */
    }
  }

  add(o: unknown): boolean {
    const r = parseReceipt(o);
    if (!r) return false;
    this.list = parseReceipts([...this.list.filter((x) => x.pay !== r.pay), r]);
    this.checkedAt ||= Date.now(); // just checked: the weekly look can wait a week
    this.save();
    return true;
  }

  takeCoins(): number {
    const n = this.coinsLeft;
    this.coinsTaken += n;
    if (n) this.save();
    return n;
  }

  async restore(paymentId: string): Promise<string> {
    const r = await post('/api/razorpay/restore', { paymentId: paymentId.trim() });
    if (r.ok && this.add(r.data.receipt)) return 'Your Sasta Pass is back on this device.';
    return String(r.data.error ?? 'Could not restore it. Check your connection and try again.');
  }

  /** Once a week: drop passes that were refunded. Offline or unsure = keep them. */
  async recheck(now = Date.now()): Promise<boolean> {
    const passes = this.list.filter((r) => r.plan.startsWith('pass'));
    if (!passes.length || now - this.checkedAt < RECHECK_MS) return false;
    let changed = false;
    for (const p of passes) {
      const r = await post('/api/razorpay/restore', { paymentId: p.pay });
      if (r.status === 410) {
        this.list = this.list.filter((x) => x !== p);
        changed = true;
      }
    }
    this.checkedAt = now;
    this.save();
    return changed;
  }
}

export async function post(path: string, body: unknown, token?: string | null): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
  try {
    const res = await fetch(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    });
    return { ok: res.ok, status: res.status, data: (await res.json().catch(() => ({}))) as Record<string, unknown> };
  } catch {
    return { ok: false, status: 0, data: {} };
  }
}
