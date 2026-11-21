/**
 * Police sight while they search for you (pure, unit tested in tests/search.test.ts).
 *
 * In a chase they know where you are. Once they've lost you (the search phase) a cruiser only
 * spots you inside a cone ahead of it, or right up close, the way GTA V's search works: break
 * line of sight, then keep out of the cones (they show on the minimap) until the stars fade.
 */

/** half-angle of a searching unit's view cone (rad, ≈ 60°) */
export const CONE_HALF = 1.05;
/** how far a searching unit sees down its cone (m) */
export const CONE_RANGE = 55;
/** this close they notice you whichever way they face (m) */
export const CLOSE_RANGE = 12;
/** sight range in an active chase (m) */
export const CHASE_RANGE = 60;

/**
 * Can a unit facing `heading` (rad, forward = (sin, cos)) see a target at offset (dx, dz)?
 * Line of sight is checked separately; this is just range and field of view.
 */
export function copCanSee(dx: number, dz: number, heading: number, searching: boolean): boolean {
  const d = Math.hypot(dx, dz);
  if (!searching) return d < CHASE_RANGE;
  if (d < CLOSE_RANGE) return true;
  if (d > CONE_RANGE) return false;
  const cos = (dx * Math.sin(heading) + dz * Math.cos(heading)) / d;
  return cos > Math.cos(CONE_HALF);
}
