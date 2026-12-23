/** Pure rules for ad offers during play (unit tested; run by AdOffers.ts). */
import type { AdSlotName } from './slots';

/** how long "double your pay" stays up */
export const OFFER_SEC = 12;
/** jobs smaller than this aren't worth an offer (internal dollars) */
export const MIN_DOUBLE = 40;

/**
 * After a job: offer to double the pay. Someone who ignored the last offer gets a normal ad break
 * instead (if one is due), then an offer again next time. Never both.
 */
export function afterJob(pay: number, ignoredLast: boolean, canOffer: boolean, canBreak: boolean): 'offer' | 'break' | 'none' {
  const offer = canOffer && pay >= MIN_DOUBLE;
  if (ignoredLast && canBreak) return 'break';
  return offer ? 'offer' : canBreak ? 'break' : 'none';
}

export type FreeStuff = Extract<AdSlotName, 'refillAmmo' | 'freeCoins' | 'repairCar' | 'loseHeat'>;
export const FREE_STUFF: readonly { slot: FreeStuff; label: string }[] = [
  { slot: 'freeCoins', label: '+15 coins' },
  { slot: 'refillAmmo', label: 'Refill ammo' },
  { slot: 'repairCar', label: 'Fix my car' },
  { slot: 'loseHeat', label: 'Lose the cops' },
];

/** Why a reward makes no sense right now (null = go ahead). Checked before the ad plays. */
export function blockedReason(slot: FreeStuff, s: { stars: number; car: boolean; carDamaged: boolean; armed: boolean }): string | null {
  if (slot === 'repairCar') return !s.car ? 'Get in the car you want fixed first' : !s.carDamaged ? 'There is nothing to fix' : null;
  if (slot === 'loseHeat') return s.stars === 0 ? 'Nobody is after you' : s.stars > 3 ? 'Too hot: nobody can make 4 stars go away' : null;
  if (slot === 'refillAmmo') return s.armed ? null : 'You have no gun to load';
  return null;
}

export function waitText(sec: number): string {
  return sec >= 90 ? `Back in ${Math.ceil(sec / 60)} minutes` : `Back in ${Math.max(1, Math.ceil(sec))} seconds`;
}
