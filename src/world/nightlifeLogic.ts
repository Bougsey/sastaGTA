/**
 * Pure rules for clubs and pubs (unit tested).
 *
 * Each city has a couple of each, on ordinary shop fronts (neon sign + map blip). Clubs open
 * late (21:00-04:00) and charge a cover at the door; pubs open from late morning until 01:00.
 * The bouncer turns you away while you're wanted. Inside: a bar (cycle the menu with F, like a
 * food stall), and in a club a dance floor (dance a few seconds for a little XP, once a visit).
 * Drinks make you tipsy (the camera sways; it wears off over a couple of minutes); the soft
 * drinks don't. Money is internal dollars, whole numbers (₹ in India).
 */
import type { CityId } from './theme';

export type VenueKind = 'club' | 'pub';

export interface Venue { kind: VenueKind; name: string; tag: string }

export const VENUES: Record<CityId, Venue[]> = {
  sasta: [
    { kind: 'club', name: 'Club Sasta', tag: 'DJ • DANCE • TILL 4' },
    { kind: 'pub', name: 'The Rusty Anchor', tag: 'BEER • DARTS • GAME DAY' },
    { kind: 'club', name: 'Velvet Basement', tag: 'HOUSE • TECHNO' },
    { kind: 'pub', name: "O'Malley's Taproom", tag: 'PINTS • WINGS' },
  ],
  mumbai: [
    { kind: 'club', name: 'Mayanagri Nights', tag: 'BOLLYWOOD • EDM • TILL 4' },
    { kind: 'pub', name: 'Sea Breeze Permit Room', tag: 'BEER • CHAKNA • CRICKET' },
    { kind: 'club', name: 'Club Toofan', tag: 'DJ NIGHT • LADIES FREE' },
    { kind: 'pub', name: 'Colaba Social Bar', tag: 'BEER • BAR BITES' },
  ],
  bengaluru: [
    { kind: 'club', name: 'Silicon Beats', tag: 'TECHNO • TILL 1' },
    { kind: 'pub', name: 'Hoppy Hour Brewpub', tag: 'CRAFT BEER • LIVE CRICKET' },
    { kind: 'club', name: 'Club Namma', tag: 'KANNADA HITS • EDM' },
    { kind: 'pub', name: 'The Garden Tap', tag: 'MICROBREWERY' },
  ],
};

/** opening hours [open, close) on a 24 h clock (close may be past midnight) */
export const HOURS: Record<VenueKind, [number, number]> = { club: [21, 4], pub: [11, 1] };

export function isOpen(kind: VenueKind, hour: number): boolean {
  const [o, c] = HOURS[kind];
  const h = ((hour % 24) + 24) % 24;
  return o < c ? h >= o && h < c : h >= o || h < c;
}

/** cover charge at the club door (pubs are free to walk into) */
export const COVER: Record<VenueKind, number> = { club: 5, pub: 0 };

export type DoorCheck = { ok: true; cover: number } | { ok: false; reason: 'closed' | 'wanted' | 'money'; message: string };

export function doorCheck(kind: VenueKind, hour: number, wantedStars: number, money: number, paidTonight: boolean): DoorCheck {
  if (!isOpen(kind, hour)) return { ok: false, reason: 'closed', message: `Closed. Opens at ${fmtHour(HOURS[kind][0])}.` };
  if (wantedStars > 0) return { ok: false, reason: 'wanted', message: 'Bouncer: "Not tonight, boss. Too much heat on you."' };
  const cover = paidTonight ? 0 : COVER[kind];
  if (money < cover) return { ok: false, reason: 'money', message: 'Bouncer: "Cover charge first."' };
  return { ok: true, cover };
}

export function fmtHour(h: number): string {
  const hh = ((h % 24) + 24) % 24;
  const ampm = hh < 12 ? 'AM' : 'PM';
  const n = hh % 12 === 0 ? 12 : hh % 12;
  return `${n} ${ampm}`;
}

// ------------------------------------------------------------------ the bar
export interface Drink { name: string; price: number; tipsy: number }

export function barMenu(city: CityId, kind: VenueKind): Drink[] {
  const soft: Drink = city === 'sasta' ? { name: 'Cola', price: 1, tipsy: 0 } : { name: 'Fresh lime soda', price: 1, tipsy: 0 };
  if (kind === 'pub') return [
    city === 'sasta' ? { name: 'Pint of lager', price: 2, tipsy: 0.25 } : { name: 'Pitcher of beer', price: 3, tipsy: 0.35 },
    soft,
    city === 'sasta' ? { name: 'Whiskey, neat', price: 3, tipsy: 0.4 } : { name: 'Feni shot', price: 2, tipsy: 0.4 },
  ];
  return [{ name: 'Cocktail', price: 4, tipsy: 0.3 }, { name: 'Energy drink', price: 2, tipsy: 0 }, { name: 'Shots for the floor', price: 6, tipsy: 0.5 }];
}

/** how drunk you can get (0..1) and how long a full 1.0 takes to wear off (s) */
export const TIPSY_MAX = 1;
export const TIPSY_WEAR = 150;

export function drink(d: Drink, money: number, tipsy: number): { ok: true; money: number; tipsy: number } | { ok: false } {
  if (money < d.price) return { ok: false };
  return { ok: true, money: money - d.price, tipsy: Math.min(TIPSY_MAX, tipsy + d.tipsy) };
}

export function soberStep(tipsy: number, dt: number): number {
  return Math.max(0, tipsy - dt / TIPSY_WEAR);
}

// ------------------------------------------------------------------ dancing
/** seconds on the floor to earn the dance XP, and how much */
export const DANCE_TIME = 8;
export const DANCE_XP = 40;

// ------------------------------------------------------------------ more to do inside

/** VIP bottle service in the club: price (internal $), XP once a night */
export const VIP_PRICE = 60;
export const VIP_XP = 120;

/** Arm-wrestling at the pub: the bet (internal $) and your chance, from how fit you are right now. */
export const ARM_BET = 10;
export function armWrestleChance(healthFrac: number, tipsy: number): number {
  return Math.max(0.15, Math.min(0.7, 0.35 + healthFrac * 0.25 - tipsy * 0.25));
}
export function armWrestle(healthFrac: number, tipsy: number, r: number): boolean {
  return r < armWrestleChance(healthFrac, tipsy);
}
