/**
 * Pure rules for riding as a passenger and renting a two-wheeler (unit tested).
 *
 * Hail a taxi / auto-rickshaw / yellow cab in traffic (G when it's close and slow), ride along
 * for a few seconds, then skip the rest of the trip: you're dropped at the kerb nearest your
 * map waypoint (or somewhere across town) and pay a meter fare by straight-line distance.
 * Rental stands hand out a scooter (India) or a motorbike (Sasta City) for a flat fee, with
 * no crime attached (unlike taking someone's ride).
 * Money is internal dollars, whole numbers (shown in rupees in the Indian cities).
 */
import type { CityId } from './theme';

export const HAILABLE = ['taxi', 'auto', 'cab'] as const;
export type HailKind = (typeof HAILABLE)[number];

export function isHailable(configId: string): configId is HailKind {
  return (HAILABLE as readonly string[]).includes(configId);
}

/** base fare + per km (internal dollars) */
const METER: Record<HailKind, { base: number; perKm: number }> = {
  auto: { base: 1, perKm: 0.25 },
  taxi: { base: 1, perKm: 0.35 },
  cab: { base: 4, perKm: 2.5 },
};

/** The fare for a trip of `metres` (rounded up to whole money). */
export function fare(kind: HailKind, metres: number): number {
  const m = METER[kind];
  return Math.ceil(m.base + (Math.max(0, metres) / 1000) * m.perKm);
}

/** seconds you ride along before the trip skips ahead */
export const RIDE_SHOW = 5;
/** a vehicle must be this close (m) and this slow (m/s) to hail */
export const HAIL_RADIUS = 7;
export const HAIL_SPEED = 7;
/** trips shorter than this aren't worth it ("you could walk that") */
export const MIN_TRIP = 120;

export type HailCheck = { ok: true; fare: number } | { ok: false; reason: 'short' | 'money' };

export function canHail(kind: HailKind, metres: number, money: number): HailCheck {
  if (metres < MIN_TRIP) return { ok: false, reason: 'short' };
  const f = fare(kind, metres);
  return money < f ? { ok: false, reason: 'money' } : { ok: true, fare: f };
}

/**
 * Where to go without a waypoint: the candidate farthest from here among a deterministic
 * handful (so it's "across town", never next door). `pts` must not be empty.
 */
export function pickDestination(pts: { x: number; z: number }[], x: number, z: number, seed: number): { x: number; z: number } {
  let best = pts[0], bd = -1;
  for (let k = 0; k < 6; k++) {
    const p = pts[Math.abs(Math.floor(seed * 9973 + k * 7919)) % pts.length];
    const d = Math.hypot(p.x - x, p.z - z);
    if (d > bd) { bd = d; best = p; }
  }
  return best;
}

// ------------------------------------------------------------------ rentals
export interface Rental { vehicle: string; price: number; name: string }

export function rentalFor(city: CityId): Rental {
  return city === 'sasta' ? { vehicle: 'bike', price: 25, name: 'Moto Rental' } : { vehicle: 'scooter', price: 3, name: city === 'bengaluru' ? 'Bounce-a-Scooty' : 'Rent-a-Scooty' };
}

export function canRent(r: Rental, money: number, wantedStars: number): 'ok' | 'money' | 'wanted' {
  if (wantedStars > 0) return 'wanted';
  return money < r.price ? 'money' : 'ok';
}

// ------------------------------------------------------------------ haggling (autos)
export type HaggleResult = { kind: 'discount'; fare: number; line: string } | { kind: 'meter'; line: string } | { kind: 'refuse'; line: string };

/** H at an auto: usually a discount, sometimes "meter only", sometimes he won't go at all */
export function haggle(meterFare: number, r: number, r2: number): HaggleResult {
  const pick = (l: string[]) => l[Math.floor(r2 * l.length) % l.length];
  if (r < 0.55) return { kind: 'discount', fare: Math.max(1, Math.round(meterFare * 0.7)), line: pick(['"Achha theek hai, aapke liye kam kar deta hoon."', '"Chalo, last price. Baitho."']) };
  if (r < 0.8) return { kind: 'meter', line: pick(['"Meter se hi chalega, boss."', '"Fixed rate nahi, meter dekho."']) };
  return { kind: 'refuse', line: pick(['"Nahi jaana udhar." (he looks away)', '"Wahan? Traffic hai. Nahi."']) };
}
