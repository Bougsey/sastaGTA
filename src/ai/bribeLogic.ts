/**
 * Bribing a cop (pure rules, unit tested). Walk up to an officer while you have 1-2 stars and
 * press F to slip them some cash. Indian street cops usually take it ("chai-paani"); in Sasta
 * City it's a long shot. If they refuse, that's another star. At 3+ stars nobody can be bought.
 */
import type { CountryId } from '../world/theme';

export const BRIBE_REACH = 2.6;
export const MAX_BRIBE_STARS = 2;
/** seconds before the same player can try again after a refusal */
export const BRIBE_COOLDOWN = 20;

/** price in internal dollars (₹ = ×80) */
export function bribePrice(stars: number, country: CountryId): number {
  const base = country === 'india' ? 4 : 15;
  return base * stars * stars + (country === 'india' ? 2 : 5);
}

export function acceptChance(stars: number, country: CountryId): number {
  if (stars <= 0 || stars > MAX_BRIBE_STARS) return 0;
  if (country === 'india') return stars === 1 ? 0.85 : 0.6;
  return stars === 1 ? 0.4 : 0.22;
}

export type BribeOutcome = 'accepted' | 'refused' | 'broke' | 'tooHot';

export function tryBribe(stars: number, country: CountryId, money: number, r: number): BribeOutcome {
  if (stars > MAX_BRIBE_STARS) return 'tooHot';
  if (money < bribePrice(stars, country)) return 'broke';
  return r < acceptChance(stars, country) ? 'accepted' : 'refused';
}

const ACCEPT: Record<CountryId, string[]> = {
  india: ['"Chai-paani ho gaya. Chalo, nikal lo."', '"Theek hai, theek hai. I didn\'t see anything."', '"Next time, helmet pehen ke aana."'],
  usa: ['"Huh. Must\'ve been someone else."', '"I\'ll say you went thataway."', '"Get out of here before I change my mind."'],
};
const REFUSE: Record<CountryId, string[]> = {
  india: ['"Rishwat? Ab toh tum gaye!"', '"Main imaandar hoon! You\'re under arrest!"'],
  usa: ['"Attempted bribery of an officer? Hands where I can see them!"', '"Nice try, pal."'],
};

export function bribeLine(country: CountryId, accepted: boolean, r: number): string {
  const l = (accepted ? ACCEPT : REFUSE)[country];
  return l[Math.floor(r * l.length) % l.length];
}
