/**
 * Pure body-armour math (unit tested in tests/armor.test.ts).
 *
 * A vest soaks up most of each hit (ARMOR_ABSORB) until it's used up; the rest goes to
 * health. Once the vest is gone, hits land in full. Falls don't care about kevlar (the
 * caller passes `bypass`).
 */
export const ARMOR_MAX = 100;
/** share of each hit the vest takes while it lasts */
export const ARMOR_ABSORB = 0.7;

export interface ArmorSplit {
  /** armour left after the hit */
  armor: number;
  /** damage that reaches health */
  health: number;
}

export function absorbDamage(armor: number, amount: number, bypass = false): ArmorSplit {
  const a = Math.max(0, Math.min(ARMOR_MAX, armor));
  if (amount <= 0) return { armor: a, health: 0 };
  if (bypass || a <= 0) return { armor: a, health: amount };
  const taken = Math.min(a, amount * ARMOR_ABSORB);
  return { armor: a - taken, health: amount - taken };
}

/** Put on (or top up) a vest: returns the new armour value. */
export function addArmor(armor: number, amount: number): number {
  return Math.max(0, Math.min(ARMOR_MAX, armor + Math.max(0, amount)));
}
