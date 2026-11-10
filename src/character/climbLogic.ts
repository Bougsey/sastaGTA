/**
 * Pure ledge-climb rules (unit tested). Space in front of something chest- to head-high
 * (a car roof, wall, stall counter, bus) pulls you up onto it, GTA style, instead of a
 * plain hop that can't reach.
 */

/** ledge heights (m above the feet) a mantle can reach; lower ones are just stepped/hopped */
export const CLIMB_MIN = 0.55;
export const CLIMB_MAX = 2.4;
/** how far ahead (m) the wall may be when Space is pressed */
export const CLIMB_REACH = 1.3;

export function canClimb(ledgeHeight: number): boolean {
  return ledgeHeight >= CLIMB_MIN && ledgeHeight <= CLIMB_MAX;
}

/** seconds a mantle takes: a quick vault for low ledges, a proper pull-up for high ones */
export function climbDuration(ledgeHeight: number): number {
  return 0.3 + 0.15 * Math.max(0, ledgeHeight - CLIMB_MIN);
}

/**
 * Progress t (0..1) → fractions of the rise and of the forward move. You go up first, then
 * over the edge, so you never clip through the lip.
 */
export function climbPath(t: number): { up: number; fwd: number } {
  const c = Math.max(0, Math.min(1, t));
  const up = Math.min(1, c / 0.65);
  const fwd = c < 0.55 ? 0 : Math.min(1, (c - 0.55) / 0.45);
  return { up: up * up * (3 - 2 * up), fwd };
}
