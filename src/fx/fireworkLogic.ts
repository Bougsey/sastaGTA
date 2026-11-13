/**
 * Night-sky fireworks (pure rules, unit tested). Indian cities are in festival mood: rockets go
 * up over the rooftops most nights; Sasta City gets the odd one (and a proper show at
 * midnight). Shells are picked from a few classic shapes and colour sets.
 */
import type { CountryId } from '../world/theme';

export type ShellKind = 'peony' | 'ring' | 'willow' | 'crackle';

/** rockets per second (on average) for this darkness (0..1) and hour */
export function launchRate(night: number, hour: number, country: CountryId): number {
  if (night < 0.6) return 0;
  const midnight = hour >= 23.9 || hour < 0.4; // New Year-style show around midnight
  if (midnight) return 1.2;
  if (country === 'india') return hour >= 19 && hour < 23.5 ? 0.35 : 0.08;
  return 0.03;
}

export function pickShell(r: number): ShellKind {
  return r < 0.45 ? 'peony' : r < 0.65 ? 'ring' : r < 0.85 ? 'willow' : 'crackle';
}

/** [r, g, b] 0..1 sets; a shell uses one, sometimes two */
export const PALETTE: [number, number, number][] = [
  [1, 0.08, 0.12], [0.15, 1, 0.3], [0.2, 0.4, 1], [1, 0.8, 0.1], [1, 0.25, 0.95], [0.15, 0.95, 1], [1, 0.45, 0.05], [0.9, 0.9, 1],
];
export const GOLD: [number, number, number] = [1, 0.62, 0.15];

export interface ShellSpec { stars: number; speed: number; life: number; gravity: number; drag: number; size: number }

export function shellSpec(kind: ShellKind): ShellSpec {
  switch (kind) {
    case 'peony': return { stars: 90, speed: 16, life: 1.6, gravity: 3, drag: 1.1, size: 1.1 };
    case 'ring': return { stars: 60, speed: 18, life: 1.4, gravity: 2, drag: 1.2, size: 1.1 };
    case 'willow': return { stars: 70, speed: 11, life: 3.2, gravity: 4, drag: 0.8, size: 0.85 };
    case 'crackle': return { stars: 50, speed: 13, life: 1.1, gravity: 3, drag: 1.4, size: 0.8 };
  }
}

/** unit direction for star `i` of `n`: a sphere (fibonacci) or a flat ring tilted by `tilt` */
export function starDir(kind: ShellKind, i: number, n: number, tilt: number, out: [number, number, number]): [number, number, number] {
  if (kind === 'ring') {
    const a = (i / n) * Math.PI * 2;
    const x = Math.cos(a), y = Math.sin(a);
    out[0] = x; out[1] = y * Math.cos(tilt); out[2] = y * Math.sin(tilt);
    return out;
  }
  const y = 1 - ((i + 0.5) / n) * 2;
  const r = Math.sqrt(Math.max(0, 1 - y * y));
  const a = i * 2.399963;
  out[0] = Math.cos(a) * r; out[1] = y; out[2] = Math.sin(a) * r;
  return out;
}
