/**
 * Pure rules for the player's gear and rough exits (unit tested in tests/gear.test.ts).
 *
 * - Parachute: you only have one if you bought it (gun shop / phone courier) or picked one up
 *   from under the seat of a helicopter or plane. Pulling the cord uses it up.
 * - Grappling rope (Z): fire it at the top edge of a wall or a roof within ROPE_RANGE and get
 *   hauled up and over the lip.
 * - Bailing out of a moving car or bike: momentum carries you along the road, tumbling, and
 *   it hurts more the faster you were going.
 */

/** below this speed (m/s, ~29 km/h) you step out normally */
export const BAIL_MIN_SPEED = 8;

/** Damage for diving out of a vehicle doing `speed` m/s. */
export function bailDamage(speed: number): number {
  const s = Math.abs(speed);
  if (s < BAIL_MIN_SPEED) return 0;
  return Math.round(Math.min(85, 6 + (s - BAIL_MIN_SPEED) * 2.6));
}

/** how much of the car's velocity you keep as you hit the road (the rest is the door / drag) */
export const BAIL_CARRY = 0.65;

/** the rope reaches this far (m) */
export const ROPE_RANGE = 45;
/** a ledge counts if its top is at most this far (m) above where the hook hit */
export const ROPE_LIP_SEARCH = 3.2;
/** seconds the reel-in takes for a haul of `dist` m */
export function ropeDuration(dist: number): number {
  return 0.45 + Math.max(0, dist) / 13;
}

export const ROPE_PRICE = 450;
export const CHUTE_PRICE = 150;

export type GearPick = 'chute' | 'rope' | null;
/** What the phone courier brings next: a parachute first, then the rope, then nothing. */
export function courierItem(hasChute: boolean, hasRope: boolean): GearPick {
  if (!hasChute) return 'chute';
  if (!hasRope) return 'rope';
  return null;
}
