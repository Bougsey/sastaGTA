/**
 * Pure car-body sculpting (unit tested). The body starts as a subdivided box; these
 * functions bend it into a car: a hood that slopes down to the nose, a trunk that drops
 * at the tail, corners rounded in plan view, sides that lean in toward the top
 * (tumblehome) and a lifted chin. Original shapes per body style, not copies of real cars.
 */

export type BodyStyle = 'sedan' | 'sports' | 'super' | 'muscle' | 'truck' | 'police' | 'heli' | 'bike' | 'boat' | 'auto' | 'taxi' | 'hatch' | 'scooter' | 'bus' | 'plane' | 'tank';

export interface BodyProfile {
  /** how far the top drops at the nose (fraction of the half height) */
  noseDrop: number;
  /** where along the length (u = -1 rear .. 1 front) the hood starts sloping */
  hoodStart: number;
  /** drop at the tail (fraction of the half height) */
  tailDrop: number;
  /** where the trunk starts sloping (as -u) */
  tailStart: number;
  /** plan-view corner rounding (fraction of the half width at the very ends) */
  round: number;
  /** tumblehome: top edges pulled in (fraction of the half width) */
  tumble: number;
  /** wide rear haunches (fraction of the half width, rear half only) */
  haunch: number;
}

export const PROFILES: Record<BodyStyle, BodyProfile> = {
  sedan: { noseDrop: 0.42, hoodStart: 0.45, tailDrop: 0.28, tailStart: 0.6, round: 0.16, tumble: 0.07, haunch: 0 },
  police: { noseDrop: 0.42, hoodStart: 0.45, tailDrop: 0.28, tailStart: 0.6, round: 0.16, tumble: 0.07, haunch: 0 },
  sports: { noseDrop: 0.6, hoodStart: 0.25, tailDrop: 0.25, tailStart: 0.7, round: 0.2, tumble: 0.1, haunch: 0.05 },
  super: { noseDrop: 0.62, hoodStart: 0.05, tailDrop: 0.18, tailStart: 0.75, round: 0.24, tumble: 0.12, haunch: 0.08 },
  muscle: { noseDrop: 0.22, hoodStart: 0.5, tailDrop: 0.15, tailStart: 0.75, round: 0.1, tumble: 0.05, haunch: 0.04 },
  truck: { noseDrop: 0.18, hoodStart: 0.75, tailDrop: 0.05, tailStart: 0.9, round: 0.08, tumble: 0.03, haunch: 0 },
  heli: { noseDrop: 0, hoodStart: 1, tailDrop: 0, tailStart: 1, round: 0, tumble: 0, haunch: 0 },
  plane: { noseDrop: 0, hoodStart: 1, tailDrop: 0, tailStart: 1, round: 0, tumble: 0, haunch: 0 },
  tank: { noseDrop: 0, hoodStart: 1, tailDrop: 0, tailStart: 1, round: 0, tumble: 0, haunch: 0 },
  bike: { noseDrop: 0, hoodStart: 1, tailDrop: 0, tailStart: 1, round: 0, tumble: 0, haunch: 0 },
  boat: { noseDrop: 0, hoodStart: 1, tailDrop: 0, tailStart: 1, round: 0, tumble: 0, haunch: 0 },
  // India kit: a short-nosed tall-boy hatch, an upright 1960s-style cab with a proper boot,
  // and the custom-built shapes (auto, scooter, bus have their own mesh builders)
  hatch: { noseDrop: 0.5, hoodStart: 0.55, tailDrop: 0.12, tailStart: 0.88, round: 0.18, tumble: 0.05, haunch: 0 },
  taxi: { noseDrop: 0.3, hoodStart: 0.5, tailDrop: 0.25, tailStart: 0.62, round: 0.12, tumble: 0.05, haunch: 0 },
  auto: { noseDrop: 0, hoodStart: 1, tailDrop: 0, tailStart: 1, round: 0, tumble: 0, haunch: 0 },
  scooter: { noseDrop: 0, hoodStart: 1, tailDrop: 0, tailStart: 1, round: 0, tumble: 0, haunch: 0 },
  bus: { noseDrop: 0, hoodStart: 1, tailDrop: 0, tailStart: 1, round: 0, tumble: 0, haunch: 0 },
};

export const smoothstep = (a: number, b: number, x: number) => {
  if (b <= a) return x >= b ? 1 : 0; // degenerate edge (e.g. a profile with no slope)
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Height of the body's top surface at u (-1 rear .. 1 front), for a half height hy. */
export function topAt(p: BodyProfile, hy: number, u: number): number {
  return hy - p.noseDrop * 2 * hy * smoothstep(p.hoodStart, 1, u) * 0.5 - p.tailDrop * 2 * hy * smoothstep(p.tailStart, 1, -u) * 0.5;
}

/**
 * Sculpts box vertices in place (positions as x,y,z triples within ±hx, ±hy, ±hz).
 * The vertex → new-position map depends only on the input position, so vertices that
 * share a position stay welded.
 */
export function sculptBody(pos: Float32Array, _hx: number, hy: number, hz: number, p: BodyProfile): void {
  for (let i = 0; i < pos.length; i += 3) {
    let x = pos[i], y = pos[i + 1], z = pos[i + 2];
    const u = z / hz; // -1 rear .. 1 front
    const t = (y + hy) / (2 * hy); // 0 bottom .. 1 top
    const end = Math.abs(u);
    // plan-view rounding at both ends (more at the top), tumblehome, rear haunches
    let k = 1 - p.round * smoothstep(0.62, 1, end) * (0.45 + 0.55 * t);
    k *= 1 - p.tumble * t * t;
    k *= 1 + p.haunch * smoothstep(0.1, 0.55, -u) * (1 - smoothstep(0.75, 1, -u)) * (1 - Math.abs(t - 0.45));
    x *= k;
    // profile: lower the top surface along the hood / trunk (bottom stays flat)
    const top = topAt(p, hy, u);
    y = -hy + (y + hy) * ((top + hy) / (2 * hy));
    // lifted chin and tail (approach/departure angles) on the lowest vertices
    if (t < 0.3) y += 0.1 * hy * smoothstep(0.82, 1, end) * (1 - t / 0.3);
    // round the nose and tail in profile: pull the top edge back a little
    z *= 1 - 0.05 * smoothstep(0.85, 1, end) * t;
    pos[i] = x;
    pos[i + 1] = y;
    pos[i + 2] = z;
  }
}
