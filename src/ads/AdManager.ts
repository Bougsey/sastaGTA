import { AD_SLOTS, type AdKind, type AdSlot, type AdSlotName, type RewardType } from './slots';

/**
 * Ad-slot abstraction. Gameplay calls ONLY `AdManager.request(slotName)`
 * (or the `showRewardedAd` / `showInterstitial` convenience wrappers).
 * The provider is swappable: `PlaceholderAdProvider` (default, logs only) or
 * `AdSenseProvider` (H5 Games Ads, only when `VITE_ADSENSE_CLIENT` is set; see providers.ts).
 * Premium (Sasta Pass) players never see ads: interstitials are skipped and rewarded
 * slots pay out without an ad.
 */
export interface AdResult {
  slot: AdSlotName;
  shown: boolean;
  /** rewarded slots only: did the user earn the reward */
  rewarded: boolean;
  reward?: { type: RewardType; amount?: number };
  skippedReason?: 'cooldown' | 'interstitialGap' | 'providerUnavailable' | 'disabled' | 'premium' | 'noFill';
}

export interface AdProvider {
  readonly name: string;
  isAvailable(kind: AdKind): boolean;
  /**
   * Resolves when the ad is closed. `completed` = rewarded ad watched to the end.
   * `shown: false` = the network had nothing to show (no fill / frequency cap).
   */
  show(kind: AdKind, slot: AdSlotName): Promise<{ completed: boolean; shown?: boolean }>;
  /** set by AdManager: the provider calls it when an ad starts / ends playing */
  onAdActive?: (on: boolean) => void;
}

/** Resolves immediately with a mock result. Logs so you can see where ads would appear. */
export class PlaceholderAdProvider implements AdProvider {
  readonly name = 'placeholder';
  onShow?: (kind: AdKind, slot: AdSlotName) => void;
  onAdActive?: (on: boolean) => void;
  isAvailable(): boolean {
    return true;
  }
  async show(kind: AdKind, slot: AdSlotName): Promise<{ completed: boolean }> {
    this.onShow?.(kind, slot);
    if (typeof console !== 'undefined') console.info(`[ads] placeholder ${kind} for slot "${slot}"`);
    return { completed: true };
  }
}

export class AdManager {
  private lastShown = new Map<AdSlotName, number>();
  private lastInterstitial = -Infinity;
  enabled = true;
  /** premium players get no ads (wired to the Sasta Pass by Game) */
  isPremium: () => boolean = () => false;
  /** called when an ad starts / stops playing (Game pauses audio) */
  onAdActive?: (on: boolean) => void;

  constructor(
    private provider: AdProvider = new PlaceholderAdProvider(),
    private now: () => number = () => performance.now() / 1000,
    private slots: Record<AdSlotName, AdSlot> = AD_SLOTS,
  ) {
    this.hook(provider);
  }

  private hook(p: AdProvider): void {
    p.onAdActive = (on) => this.onAdActive?.(on);
  }

  setProvider(p: AdProvider): void {
    this.provider = p;
    this.hook(p);
  }

  get providerName(): string {
    return this.provider.name;
  }

  /** Whether `request(slot)` would currently show something. */
  canShow(slot: AdSlotName): AdResult['skippedReason'] | null {
    if (!this.enabled) return 'disabled';
    const cfg = this.slots[slot];
    if (this.isPremium()) return 'premium';
    const t = this.now();
    const last = this.lastShown.get(slot);
    if (last !== undefined && t - last < cfg.cooldownSec) return 'cooldown';
    if (cfg.kind === 'interstitial' && cfg.globalInterstitialGapSec !== undefined && t - this.lastInterstitial < cfg.globalInterstitialGapSec) return 'interstitialGap';
    if (!this.provider.isAvailable(cfg.kind)) return 'providerUnavailable';
    return null;
  }

  async request(slot: AdSlotName): Promise<AdResult> {
    const cfg = this.slots[slot];
    const skip = this.canShow(slot);
    if (skip === 'premium') {
      // Sasta Pass: no ad, and rewarded slots pay out anyway
      const rewarded = cfg.kind === 'rewarded';
      return { slot, shown: false, rewarded, reward: rewarded ? cfg.reward : undefined, skippedReason: 'premium' };
    }
    if (skip) return { slot, shown: false, rewarded: false, skippedReason: skip };
    const t = this.now();
    this.lastShown.set(slot, t);
    const { completed, shown = true } = await this.provider.show(cfg.kind, slot);
    if (cfg.kind === 'interstitial' && shown) this.lastInterstitial = t;
    const rewarded = cfg.kind === 'rewarded' && completed;
    return { slot, shown, rewarded, reward: rewarded ? cfg.reward : undefined, skippedReason: shown ? undefined : 'noFill' };
  }

  /** Debug panel: show an ad of this kind now, ignoring cooldowns and premium. */
  debugBreak(kind: AdKind): Promise<{ completed: boolean; shown?: boolean }> {
    return this.provider.show(kind, kind === 'rewarded' ? 'refillAmmo' : 'respawn');
  }

  /** Convenience wrappers matching the original design brief. */
  showRewardedAd(slot: AdSlotName = 'continueKeepGear'): Promise<AdResult> {
    return this.request(slot);
  }
  showInterstitial(slot: AdSlotName = 'respawn'): Promise<AdResult> {
    return this.request(slot);
  }

  dispose(): void {
    this.lastShown.clear();
    this.onAdActive = undefined;
  }
}
