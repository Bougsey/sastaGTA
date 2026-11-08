/**
 * Pure photo-mode helpers (unit tested): the filter list (CSS filter strings, applied live to
 * the canvas and baked into saved shots via the 2D canvas `filter`), the free-camera leash,
 * and the file name for saved photos.
 */

export interface PhotoFilter {
  name: string;
  /** CSS filter string ('none' = off) */
  css: string;
  /** vignette strength 0..1 */
  vignette: number;
}

export const PHOTO_FILTERS: PhotoFilter[] = [
  { name: 'Natural', css: 'none', vignette: 0 },
  { name: 'Vivid', css: 'saturate(1.45) contrast(1.12)', vignette: 0.25 },
  { name: 'Noir', css: 'grayscale(1) contrast(1.35) brightness(0.95)', vignette: 0.55 },
  { name: 'Vintage', css: 'sepia(0.55) contrast(1.08) saturate(0.85) brightness(1.04)', vignette: 0.45 },
  { name: 'Golden hour', css: 'sepia(0.25) saturate(1.3) hue-rotate(-12deg) brightness(1.06)', vignette: 0.3 },
  { name: 'Cold', css: 'saturate(0.85) hue-rotate(12deg) contrast(1.1) brightness(0.98)', vignette: 0.3 },
  { name: 'Synthwave', css: 'saturate(1.6) hue-rotate(-35deg) contrast(1.15)', vignette: 0.5 },
];

export function nextFilter(i: number, dir: 1 | -1 = 1): number {
  const n = PHOTO_FILTERS.length;
  return (((i + dir) % n) + n) % n;
}

/** How far the photo camera may stray from the player (m) and how low it may go. */
export const PHOTO_LEASH = 45;
export const PHOTO_MIN_Y = 0.3;

/** Keeps the camera within the leash around (ax, ay, az) and above the ground. Mutates `p`. */
export function leashCamera(p: { x: number; y: number; z: number }, ax: number, ay: number, az: number, max = PHOTO_LEASH, minY = PHOTO_MIN_Y): void {
  const dx = p.x - ax, dy = p.y - ay, dz = p.z - az;
  const d = Math.hypot(dx, dy, dz);
  if (d > max) {
    const k = max / d;
    p.x = ax + dx * k;
    p.y = ay + dy * k;
    p.z = az + dz * k;
  }
  if (p.y < minY) p.y = minY;
}

/** Field of view after a zoom step (wheel), clamped to a sensible lens range. */
export function zoomFov(fov: number, steps: number): number {
  return Math.max(15, Math.min(100, fov + steps * 4));
}

/** "sasta-city-2026-11-08_14-03-22.png" */
export function photoFileName(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `sasta-city-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}.png`;
}
