/**
 * Thunderstorms (pure, unit tested): in heavy rain, lightning now and then lights up the city
 * (a quick double flicker), and the thunder rolls in a second or few later (farther strike,
 * longer wait, quieter rumble).
 */
/** heavy rain only */
export const STORM_RAIN = 0.6;
/** average strikes per second at full rain */
export const STRIKE_RATE = 1 / 14;
export const FLASH_TIME = 0.42;

/** flash brightness 0..1 at `t` s into a strike: two quick peaks */
export function flashAt(t: number): number {
  if (t < 0 || t > FLASH_TIME) return 0;
  const a = Math.exp(-(((t - 0.03) / 0.03) ** 2));
  const b = 0.75 * Math.exp(-(((t - 0.17) / 0.05) ** 2));
  return Math.min(1, a + b);
}

/** chance of a strike this tick */
export function strikeChance(rain: number, dt: number): number {
  return rain < STORM_RAIN ? 0 : STRIKE_RATE * ((rain - STORM_RAIN) / (1 - STORM_RAIN) * 0.7 + 0.3) * dt;
}

/** distance roll r (0..1) → thunder delay (s) and loudness (0..1) */
export function thunderFor(r: number): { delay: number; gain: number } {
  const km = 0.3 + r * 1.2;
  return { delay: km * 3, gain: Math.max(0.35, 1 - km * 0.45) };
}
