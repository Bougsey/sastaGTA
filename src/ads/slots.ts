export type AdKind = 'interstitial' | 'rewarded';
export type RewardType = 'keepWeapons' | 'refillAmmo' | 'clearWanted' | 'doublePay' | 'coins' | 'repairCar';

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

/**
 * Where ads appear. Two rules: full-screen ads only at natural breaks (never while someone is
 * driving or shooting), and everything else is the player's choice, for something they want at
 * that moment. Rewarded ads pay several times more per view, so most slots are rewarded.
 */
export const AD_SLOTS = {
  // ---- natural breaks
  respawn: { kind: 'interstitial', trigger: 'Player respawns after being knocked out', cooldownSec: 240, globalInterstitialGapSec: 120 },
  missionComplete: { kind: 'interstitial', trigger: 'After a job, when the double-pay offer was ignored last time', cooldownSec: 300, globalInterstitialGapSec: 120 },
  resumeSession: { kind: 'interstitial', trigger: 'Title screen "Continue" after loading a save', cooldownSec: 600, globalInterstitialGapSec: 120 },
  travel: { kind: 'interstitial', trigger: 'After landing in another city (it was a loading screen anyway)', cooldownSec: 300, globalInterstitialGapSec: 120 },
  // ---- the player's choice
  continueKeepGear: { kind: 'rewarded', trigger: 'Knocked-out screen: "Watch an ad to keep your weapons"', cooldownSec: 0, reward: { type: 'keepWeapons' } },
  doublePay: { kind: 'rewarded', trigger: 'Offer for a few seconds after a job: "double your pay" (Y)', cooldownSec: 60, reward: { type: 'doublePay' } },
  refillAmmo: { kind: 'rewarded', trigger: 'Pause menu, free stuff: "Refill ammo"', cooldownSec: 90, reward: { type: 'refillAmmo' } },
  freeCoins: { kind: 'rewarded', trigger: 'Pause menu, free stuff: "+15 coins"', cooldownSec: 240, reward: { type: 'coins', amount: 15 } },
  repairCar: { kind: 'rewarded', trigger: 'Pause menu, free stuff: "Fix my car"', cooldownSec: 120, reward: { type: 'repairCar' } },
  loseHeat: { kind: 'rewarded', trigger: 'Pause menu, free stuff: "Lose the cops" (up to 3 stars)', cooldownSec: 300, reward: { type: 'clearWanted' } },
} satisfies Record<string, AdSlot>;

export type AdSlotName = keyof typeof AD_SLOTS;
