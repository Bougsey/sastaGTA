/**
 * How the photographed (midday) sky sits over the painted one. High sun: the photo as it is. Low
 * sun: its clouds turn warm and it thins out, so the sunset behind shows. Night: gone.
 * Pure, tested in tests/sky.test.ts.
 */
export function photoSky(sunY: number, night: number): { opacity: number; warm: number } {
  const t = Math.min(1, Math.max(0, (sunY - 0.12) / 0.33));
  const warm = 1 - t * t * (3 - 2 * t);
  return { opacity: Math.max(0, 1 - night * 1.8) * (1 - warm * 0.6), warm };
}
