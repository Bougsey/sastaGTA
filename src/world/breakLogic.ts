/** Pure hit test for knock-over props (unit tested). */

/**
 * Is a thin prop at offset (dx, dz) from a car's centre inside the car's footprint?
 * (fx, fz) is the car's unit forward vector; hx/hz are its half width/length; `pad` the prop radius.
 */
export function propHit(dx: number, dz: number, fx: number, fz: number, hx: number, hz: number, pad: number): boolean {
  const along = dx * fx + dz * fz;
  const side = dx * fz - dz * fx;
  return Math.abs(along) <= hz + pad && Math.abs(side) <= hx + pad;
}

/**
 * Pushes a point out of a car's footprint (oriented box) along the shallowest side.
 * Returns the corrected position in `out`, or false if the point wasn't inside.
 */
export function pushOutOfBox(
  px: number, pz: number, cx: number, cz: number, fx: number, fz: number, hx: number, hz: number, pad: number,
  out: { x: number; z: number },
): boolean {
  const dx = px - cx, dz = pz - cz;
  const along = dx * fx + dz * fz;
  const side = dx * fz - dz * fx;
  const pa = hz + pad - Math.abs(along);
  const ps = hx + pad - Math.abs(side);
  if (pa <= 0 || ps <= 0) return false;
  let a = along, s = side;
  if (ps < pa) s = Math.sign(side || 1) * (hx + pad);
  else a = Math.sign(along || 1) * (hz + pad);
  // back to world: right vector = (fz, -fx)
  out.x = cx + fx * a + fz * s;
  out.z = cz + fz * a - fx * s;
  return true;
}

/**
 * Upward push (m/s² per kg of the car) from a burst hydrant's jet at horizontal distance `d` (m),
 * `strength` 0..1 (it weakens as the hydrant runs down). Enough to bounce a car on its springs
 * and pop a light one up a little; zero past the reach.
 */
export const FOUNTAIN_REACH = 1.6;
export function fountainLift(d: number, strength: number): number {
  if (d >= FOUNTAIN_REACH || strength <= 0) return 0;
  return 14 * strength * (1 - d / FOUNTAIN_REACH);
}
