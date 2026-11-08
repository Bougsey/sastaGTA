import { AD_SLOTS, type AdKind, type AdSlot, type AdSlotName, type RewardType } from './slots';

/**
 * Ad-slot abstraction. Gameplay calls ONLY `AdManager.request(slotName)`
 * (or the `showRewardedAd` / `showInterstitial` convenience wrappers).
 * No real ad network is wired. Swap `PlaceholderAdProvider` for a real
 * provider later without touching gameplay code.
 */
export interface AdResult {
  slot: AdSlotName;
  shown: boolean;
  /** rewarded slots only: did the user earn the reward */
  rewarded: boolean;
  reward?: { type: RewardType; amount?: number };
  skippedReason?: 'cooldown' | 'interstitialGap' | 'providerUnavailable' | 'disabled';
}

export interface AdProvider {
  readonly name: string;
  isAvailable(kind: AdKind): boolean;
  /** resolves when the ad is closed. `completed` = rewarded ad watched to the end */
  show(kind: AdKind, slot: AdSlotName): Promise<{ completed: boolean }>;
}

/** Resolves immediately with a mock result. Logs so you can see where ads would appear. */
export class PlaceholderAdProvider implements AdProvider {
  readonly name = 'placeholder';
  onShow?: (kind: AdKind, slot: AdSlotName) => void;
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

  constructor(
    private provider: AdProvider = new PlaceholderAdProvider(),
    private now: () => number = () => performance.now() / 1000,
    private slots: Record<AdSlotName, AdSlot> = AD_SLOTS,
  ) {}

  setProvider(p: AdProvider): void {
    this.provider = p;
  }

  /** Whether `request(slot)` would currently show something. */
  canShow(slot: AdSlotName): AdResult['skippedReason'] | null {
    if (!this.enabled) return 'disabled';
    const cfg = this.slots[slot];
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
    if (skip) return { slot, shown: false, rewarded: false, skippedReason: skip };
    const t = this.now();
    this.lastShown.set(slot, t);
    if (cfg.kind === 'interstitial') this.lastInterstitial = t;
    const { completed } = await this.provider.show(cfg.kind, slot);
    const rewarded = cfg.kind === 'rewarded' && completed;
    return { slot, shown: true, rewarded, reward: rewarded ? cfg.reward : undefined };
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
  }
}
