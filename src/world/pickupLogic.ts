/** Pure pickup rules (unit tested). */

export type PickupKind = 'cash' | 'health' | 'ammo' | 'coin' | 'weapon';

export interface PickupTarget {
  money: number;
  coins: number;
  health: number;
  maxHealth: number;
  /** per owned weapon: reserve, max reserve and mag size */
  ammo: { reserve: number; maxReserve: number; magSize: number }[];
}

/**
 * Applies a pickup. Returns false (and changes nothing) when it would be wasted,
 * e.g. health at full or every owned weapon at max reserve, so it stays on the ground.
 */
export function applyPickup(kind: PickupKind, amount: number, t: PickupTarget): boolean {
  switch (kind) {
    case 'cash':
      t.money += Math.max(0, Math.floor(amount));
      return true;
    case 'coin':
      t.coins += Math.max(0, Math.floor(amount));
      return true;
    case 'weapon':
      return false; // guns go through applyWeaponPickup (they need the weapon slot)
    case 'health':
      if (t.health >= t.maxHealth) return false;
      t.health = Math.min(t.maxHealth, t.health + amount);
      return true;
    case 'ammo': {
      let any = false;
      for (const a of t.ammo) {
        if (a.reserve >= a.maxReserve) continue;
        a.reserve = Math.min(a.maxReserve, a.reserve + Math.ceil(a.magSize * amount));
        any = true;
      }
      return any;
    }
  }
}

/** What a dead pedestrian drops (rng injectable for tests). */
export function dropFor(cop: boolean, rng: () => number = Math.random): { kind: PickupKind; amount: number } | null {
  if (cop) return rng() < 0.7 ? { kind: 'ammo', amount: 1 } : null;
  const r = rng();
  if (r < 0.15) return null;
  if (r < 0.25) return { kind: 'health', amount: 25 };
  return { kind: 'cash', amount: 5 + Math.floor(rng() * 40) };
}

/** Weapons that can be picked up off the ground (order = pickup `amount` id). */
export const DROPPABLE_WEAPONS = ['pistol', 'rifle', 'shotgun'] as const;
export type DroppableWeapon = (typeof DROPPABLE_WEAPONS)[number];

/**
 * What gun a downed armed person leaves behind. Cops always drop their sidearm; at 3+
 * stars some carry shotguns. Armed civilians drop a pistol.
 */
export function weaponDropFor(cop: boolean, armed: boolean, stars: number, rng: () => number = Math.random): DroppableWeapon | null {
  if (cop) return stars >= 3 && rng() < 0.4 ? 'shotgun' : stars >= 4 && rng() < 0.3 ? 'rifle' : 'pistol';
  return armed ? 'pistol' : null;
}

export interface WeaponSlot {
  owned: boolean;
  mag: number;
  reserve: number;
  magSize: number;
  maxReserve: number;
}

/**
 * Picking up a gun. A new gun comes loaded, plus one spare mag. A gun you already own
 * gives its ammo instead. Returns 'new' | 'ammo', or null if it would be wasted.
 */
export function applyWeaponPickup(w: WeaponSlot): 'new' | 'ammo' | null {
  if (!w.owned) {
    w.owned = true;
    w.mag = w.magSize;
    w.reserve = Math.min(w.maxReserve, w.reserve + w.magSize);
    return 'new';
  }
  if (w.reserve >= w.maxReserve) return null;
  w.reserve = Math.min(w.maxReserve, w.reserve + w.magSize);
  return 'ammo';
}
