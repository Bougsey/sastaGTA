export type AdKind = 'interstitial' | 'rewarded';
export type RewardType = 'keepWeapons' | 'refillAmmo' | 'clearWanted';

export interface AdSlot {
  kind: AdKind;
  /** human-readable trigger, for docs/debug */
  trigger: string;
  /** minimum seconds between two shows of this slot */
  cooldownSec: number;
  /** skip this slot if ANY interstitial was shown within this many seconds */
  globalInterstitialGapSec?: number;
  reward?: { type: RewardType; amount?: number };
}

export const AD_SLOTS = {
  respawn: { kind: 'interstitial', trigger: 'Player respawns after being knocked out', cooldownSec: 240, globalInterstitialGapSec: 120 },
  continueKeepGear: { kind: 'rewarded', trigger: 'Knocked-out screen: "Watch an ad to keep your weapons"', cooldownSec: 0, reward: { type: 'keepWeapons' } },
  refillAmmo: { kind: 'rewarded', trigger: 'Pause menu: "Refill ammo"', cooldownSec: 90, reward: { type: 'refillAmmo' } },
  missionComplete: { kind: 'interstitial', trigger: 'After the job-complete banner', cooldownSec: 300, globalInterstitialGapSec: 120 },
  resumeSession: { kind: 'interstitial', trigger: 'Title screen "Continue" after loading a save', cooldownSec: 600, globalInterstitialGapSec: 120 },
} satisfies Record<string, AdSlot>;

export type AdSlotName = keyof typeof AD_SLOTS;
