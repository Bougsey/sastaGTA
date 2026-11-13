/**
 * "Stop, thief!" street event (pure rules, unit tested). Every few minutes, when you're
 * around town with no heat on you, someone nearby gets their bag snatched and the thief
 * bolts. Catch them (run them down on foot, knock them over, cut them off with a car) to
 * return the bag for a reward. Roughing up a thief is no crime. They give up after a while.
 */
import type { CountryId } from '../world/theme';

/** seconds between events (random in this range) */
export const THIEF_GAP: [number, number] = [150, 300];
/** how far away the snatch happens */
export const SNATCH_DIST: [number, number] = [16, 42];
/** a thief who gets this far away, or runs this long, is gone */
export const ESCAPE_DIST = 120;
export const ESCAPE_TIME = 75;
/** close enough on foot to grab them */
export const GRAB_DIST = 1.4;
/** a thief runs a little slower than your sprint (7 m/s), a little faster than your jog */
export const THIEF_SPEED = 6.1;

export function nextGap(r: number): number {
  return THIEF_GAP[0] + r * (THIEF_GAP[1] - THIEF_GAP[0]);
}

export type CatchHow = 'grab' | 'knocked' | 'killed';

/** reward (internal dollars) + XP for returning the bag */
export function thiefReward(how: CatchHow, country: CountryId): { money: number; xp: number } {
  const base = country === 'india' ? 10 : 25;
  if (how === 'killed') return { money: Math.round(base * 0.4), xp: 20 };
  return { money: how === 'grab' ? base + 5 : base, xp: how === 'grab' ? 90 : 70 };
}

export function shoutLine(country: CountryId, r: number): string {
  const l = country === 'india'
    ? ['"Chor! Chor! Pakdo usko!"', '"Mera bag! Somebody stop him!"', '"Arre, mera purse le gaya!"']
    : ['"Stop, thief! He took my bag!"', '"Hey! Somebody stop that guy!"', '"My purse! Get him!"'];
  return l[Math.floor(r * l.length) % l.length];
}
