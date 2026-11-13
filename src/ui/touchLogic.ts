/**
 * Virtual stick maths (pure, unit tested): a finger offset (screen px, y down) → analog move
 * (x right, y forward), clamped to the stick radius, with a small dead zone, plus where to
 * draw the knob.
 */
export const STICK_DEAD = 0.12;

export function stickVector(dx: number, dy: number, radius: number): { x: number; y: number; px: number; py: number } {
  const len = Math.hypot(dx, dy);
  const k = len > radius ? radius / len : 1;
  const px = dx * k, py = dy * k;
  let x = px / radius, y = -py / radius;
  const m = Math.hypot(x, y);
  if (m < STICK_DEAD) { x = 0; y = 0; } else {
    // rescale past the dead zone so the edge still reaches 1
    const s = (m - STICK_DEAD) / (1 - STICK_DEAD) / m;
    x *= s;
    y *= s;
  }
  return { x, y, px, py };
}
