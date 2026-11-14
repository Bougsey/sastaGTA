/** Pure helpers for the army response (unit tested in tests/army.test.ts). */

/** Where a squad lands: 45-70 m from the player in a random direction, kept inside the city. */
export function squadSpot(px: number, pz: number, r: number, half: number): { x: number; z: number } {
  const a = r * Math.PI * 2;
  const d = 45 + ((r * 7919) % 1) * 25;
  const lim = Math.max(10, half - 8);
  return {
    x: Math.max(-lim, Math.min(lim, px + Math.sin(a) * d)),
    z: Math.max(-lim, Math.min(lim, pz + Math.cos(a) * d)),
  };
}

/** Where you appear when you fly yourself into a city: over the water / edge, heading in. */
export function airArrival(half: number, heli: boolean): { x: number; y: number; z: number; yaw: number } {
  return { x: -(half + (heli ? 60 : 160)), y: heli ? 55 : 110, z: 0, yaw: Math.PI / 2 };
}
