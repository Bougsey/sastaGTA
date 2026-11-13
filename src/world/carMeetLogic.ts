/**
 * Car meets (Sasta City; pure rules, unit tested). Every few minutes car people park their
 * pride and joy along a street a block or two away (minimap blip): a row of sports, super and
 * muscle cars in loud paint with a few owners standing around. Nobody's in them...
 */
export const MEET_GAP: [number, number] = [200, 340];
export const MEET_TIME = 180;
export const MEET_DIST: [number, number] = [60, 130];

const RIDES = ['super', 'sports', 'muscle', 'sports', 'super', 'muscle'];
const PAINT = [0xff2d55, 0xffcc00, 0x00e5ff, 0x7cff4f, 0xff6a00, 0xb14dff, 0xf5f5f5, 0x111111];

/** `n` cars for a meet: config id + colour */
export function meetLineup(n: number, r: () => number): { id: string; color: number }[] {
  const out: { id: string; color: number }[] = [];
  for (let i = 0; i < n; i++) out.push({ id: RIDES[Math.floor(r() * RIDES.length) % RIDES.length], color: PAINT[Math.floor(r() * PAINT.length) % PAINT.length] });
  return out;
}

export function nextMeet(r: number): number {
  return MEET_GAP[0] + r * (MEET_GAP[1] - MEET_GAP[0]);
}
