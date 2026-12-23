/**
 * OnlineHub: accounts, cloud saves, premium and coin packs behind one small object that
 * the title screen creates and the game reaches through `GameContext.online`.
 *
 * This file is part of the title-screen bundle, so it stays small: the Firebase SDK
 * (firebaseClient.ts), the account panel UI and Razorpay checkout are lazy chunks. Nothing
 * loads unless Firebase is configured AND the player opens the account panel or was
 * signed in last time (a localStorage flag). With no env vars everything here is a no-op.
 */
import { onlineConfig, type OnlineConfig } from './config';
import { Debouncer, planUpload, parseCloudSave, statsSummary } from './cloudSaveLogic';
import { isPremiumActive, unclaimedCoins, type PlanId } from './shared/plans';
import { GuestPurchases } from './guestPurchases';
import type { SaveData } from '../save/SaveSystem';
import type { Backend, OnlineServices, OnlineUser, UserDoc } from './types';

const SIGNED_IN_KEY = 'sasta.online.signedIn';
/** upload 15 s after the last save, at most 60 s after the first unsent one */
const UPLOAD_DELAY_MS = 15_000;
const UPLOAD_MAX_WAIT_MS = 60_000;

type KV = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export type SyncStatus = 'idle' | 'uploading' | 'synced' | 'cloudNewer' | 'error';

export class OnlineHub implements OnlineServices {
  readonly cfg: OnlineConfig = onlineConfig();
  user: OnlineUser | null = null;
  doc: UserDoc | null = null;
  fakePremium = false;
  /** auth state known (after the first onAuthStateChanged) */
  authKnown = false;
  sync: SyncStatus = 'idle';
  lastError = '';
  private backendP: Promise<Backend> | null = null;
  private backend: Backend | null = null;
  private listeners = new Set<() => void>();
  private offDoc: (() => void) | null = null;
  private claiming = false;
  /** bought without an account */
  readonly guest: GuestPurchases;
  private uploader = new Debouncer<SaveData>((s) => void this.upload(s), UPLOAD_DELAY_MS, UPLOAD_MAX_WAIT_MS);

  constructor(private storage: KV | null) {
    this.guest = new GuestPurchases(storage);
    if (typeof document !== 'undefined') {
      // don't lose the last save when the tab closes
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden' && this.uploader.hasPending) this.uploader.flush();
      });
    }
  }

  get configured(): boolean {
    return !!this.cfg.firebase;
  }
  get paymentsEnabled(): boolean {
    return !!this.cfg.razorpay;
  }
  get premium(): boolean {
    return this.fakePremium || isPremiumActive(this.doc, Date.now()) || isPremiumActive(this.guest.entitlement, Date.now());
  }
  get unclaimedCoins(): number {
    return unclaimedCoins(this.doc?.coinsPurchased, this.doc?.coinsClaimed) + this.guest.coinsLeft;
  }
  /** was signed in last session (so restore the session right away) */
  get remembered(): boolean {
    try {
      return this.storage?.getItem(SIGNED_IN_KEY) === '1';
    } catch {
      return false;
    }
  }

  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  emit(): void {
    for (const fn of [...this.listeners]) {
      try {
        fn();
      } catch (e) {
        console.error(e);
      }
    }
  }

  /** Loads the Firebase chunk (once) and starts listening to auth state. */
  load(): Promise<Backend> {
    if (!this.cfg.firebase) return Promise.reject(new Error('Accounts are not configured'));
    if (this.backendP) return this.backendP;
    const fb = this.cfg.firebase;
    this.backendP = import('./firebaseClient').then(async ({ createBackend }) => {
      const b = await createBackend(fb);
      this.backend = b;
      b.onUser((u) => this.setUser(u));
      return b;
    });
    this.backendP.catch((e) => {
      this.backendP = null;
      this.lastError = String((e as Error)?.message ?? e);
      console.warn('[online] could not load accounts:', e);
    });
    return this.backendP;
  }

  /** Title screen boot: restore the session only if the player was signed in before. */
  boot(): void {
    if (this.configured && this.remembered) void this.load().catch(() => {});
    if (this.paymentsEnabled) void this.guest.recheck().then((c) => c && this.emit());
  }

  private setUser(u: OnlineUser | null): void {
    const changed = u?.uid !== this.user?.uid;
    this.user = u;
    this.authKnown = true;
    try {
      if (u) this.storage?.setItem(SIGNED_IN_KEY, '1');
      else this.storage?.removeItem(SIGNED_IN_KEY);
    } catch {
      /* storage blocked */
    }
    if (changed) {
      this.offDoc?.();
      this.offDoc = null;
      this.doc = null;
      this.sync = 'idle';
      this.uploader.cancel();
      if (u && this.backend) {
        const b = this.backend;
        void b.ensureUserDoc(u).catch((e) => console.warn('[online] profile', e));
        this.offDoc = b.watchUserDoc(u.uid, (d) => {
          this.doc = d;
          this.emit();
        });
      }
    }
    this.emit();
  }

  async getIdToken(): Promise<string | null> {
    if (!this.user || !this.backend) return null;
    try {
      return await this.backend.getIdToken();
    } catch {
      return null;
    }
  }

  async backendOrThrow(): Promise<Backend> {
    return this.backend ?? this.load();
  }

  // ------------------------------------------------------------ cloud saves
  saved(data: SaveData): void {
    if (!this.user) return;
    this.uploader.push(data);
  }

  /** Uploads now unless the cloud already has a newer save (newest savedAt wins). */
  async upload(local: SaveData): Promise<SyncStatus> {
    const u = this.user;
    const b = this.backend;
    if (!u || !b) return this.sync;
    this.sync = 'uploading';
    this.emit();
    try {
      const plan = planUpload(local, await b.getCloudSave(u.uid));
      if (plan.write) {
        await b.putCloudSave(u.uid, plan.doc as unknown as Record<string, unknown>);
        const stats = statsSummary(local);
        if (stats) await b.updateUserDoc(u.uid, { stats }).catch(() => {});
        this.sync = 'synced';
      } else this.sync = plan.reason === 'cloudNewer' ? 'cloudNewer' : plan.reason === 'same' ? 'synced' : 'error';
    } catch (e) {
      this.sync = 'error';
      this.lastError = String((e as Error)?.message ?? e);
      console.warn('[online] cloud save upload failed', e);
    }
    this.emit();
    return this.sync;
  }

  /** The cloud save, validated (null if none / offline / signed out). */
  async cloudSave(): Promise<SaveData | null> {
    const u = this.user;
    if (!u) return null;
    try {
      const b = await this.backendOrThrow();
      return parseCloudSave(await b.getCloudSave(u.uid));
    } catch {
      return null;
    }
  }

  // ------------------------------------------------------------ coins + premium
  async claimCoins(): Promise<number> {
    const acc = await this.claimAccountCoins().catch(() => 0);
    return acc + this.guest.takeCoins(); // last, so a failed account can't lose them
  }

  private async claimAccountCoins(): Promise<number> {
    const n = unclaimedCoins(this.doc?.coinsPurchased, this.doc?.coinsClaimed);
    const u = this.user;
    if (n <= 0 || !u || !this.backend || this.claiming) return 0;
    this.claiming = true;
    try {
      await this.backend.updateUserDoc(u.uid, { coinsClaimed: this.doc?.coinsPurchased ?? 0 });
      return n;
    } catch (e) {
      console.warn('[online] coin claim failed', e);
      return 0;
    } finally {
      this.claiming = false;
    }
  }

  async buy(plan: PlanId): Promise<string> {
    if (!this.paymentsEnabled) return 'Payments are not available';
    const { buyPlan } = await import('./razorpayClient');
    return buyPlan(this, plan);
  }

  /** a receipt from the server for something bought without an account */
  addReceipt(o: unknown): boolean {
    const ok = this.guest.add(o);
    if (ok) this.emit();
    return ok;
  }
  async restorePass(paymentId: string): Promise<string> {
    const m = await this.guest.restore(paymentId);
    this.emit();
    return m;
  }

  // ------------------------------------------------------------ UI (lazy)
  /** plans, prices, restore */
  openPass(): void {
    void import('./PassPanel').then((m) => m.openPassPanel(this)).catch(() => {});
  }
  openPanel(): void {
    if (!this.configured) return;
    void import('./AccountPanel').then((m) => m.openAccountPanel(this));
  }

  renderProfile(panel: HTMLElement): void {
    if (!this.configured) {
      panel.innerHTML = '<p class="hint">Accounts are not set up on this server.</p>';
      return;
    }
    panel.innerHTML = '<p class="hint">Loading…</p>';
    void import('./AccountPanel').then((m) => m.renderProfileInto(this, panel));
  }
}
