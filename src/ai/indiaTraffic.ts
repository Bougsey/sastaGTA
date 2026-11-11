/**
 * Pure rules for Indian-city traffic (unit tested). The chaos is emergent: every driver follows
 * a few simple local rules and the mess comes from them interacting, not from random crashes.
 *  - Two-wheelers are narrow (they "see" a gap where a car sees a wall) and filter: when the
 *    lane ahead is blocked they slide toward the centre line or the kerb and squeeze past.
 *  - Cars drift across the lane now and then (lane changes without indicating).
 *  - At unsignalled junctions nobody stops at a line; drivers nose in, and the bigger / bolder
 *    vehicle goes first while the other creeps (`junctionYield`).
 *  - Autos pull over without warning to pick up or drop off; buses stop at bus stops.
 *  - A few riders take the wrong side for a stretch.
 *  - Density follows the clock: jammed at the morning and evening peaks, quiet late at night.
 */
export type Kind = 'bike' | 'auto' | 'car' | 'bus' | 'truck';

export function kindOf(style: string, bike: boolean): Kind {
  if (bike) return 'bike';
  if (style === 'auto') return 'auto';
  if (style === 'bus') return 'bus';
  if (style === 'truck') return 'truck';
  return 'car';
}

export interface Traits {
  /** 0..1: how hard they push at junctions and how close they follow */
  bold: number;
  /** how much they wander across the lane (m) */
  weave: number;
  /** rides on the wrong side for a stretch (two-wheelers and autos, rare) */
  wrongSide: boolean;
}

export function driverTraits(kind: Kind, r: () => number): Traits {
  const bold = Math.min(1, r() * (kind === 'bike' || kind === 'auto' ? 1.2 : 0.9) + (kind === 'bus' ? 0.25 : 0));
  const weave = kind === 'bike' ? 0.8 : kind === 'auto' ? 0.6 : kind === 'car' ? 0.45 : 0.2;
  const wrongSide = (kind === 'bike' || kind === 'auto') && r() < 0.04;
  return { bold, weave, wrongSide };
}

/** size rank: the bigger vehicle tends to get its way */
export const SIZE_RANK: Record<Kind, number> = { bike: 0.6, auto: 0.8, car: 1.2, truck: 2.2, bus: 2.5 };

/**
 * Two vehicles converge on an unsignalled junction. Score = size + boldness + who is nearer
 * (whoever already has their nose in). Returns true if `me` should give way. Ties: the one
 * coming from the right (positive cross product) goes first, so two equals never deadlock.
 */
export function junctionYield(me: { kind: Kind; bold: number; dist: number }, other: { kind: Kind; bold: number; dist: number }, otherFromRight: boolean): boolean {
  const score = (o: { kind: Kind; bold: number; dist: number }) => SIZE_RANK[o.kind] + o.bold * 1.5 - Math.min(20, o.dist) * 0.12;
  const a = score(me), b = score(other);
  if (Math.abs(a - b) < 0.05) return otherFromRight;
  return b > a;
}

/** Speed (m/s) for the one giving way: it creeps forward to claim space instead of stopping dead. */
export function creepSpeed(distToBox: number): number {
  return distToBox > 3 ? Math.min(4, 1 + distToBox * 0.2) : 0.8;
}

/**
 * Lateral target (m from the road centre line, + = our kerb side) for a vehicle whose normal
 * lane centre is `lane`. Two-wheelers blocked ahead filter toward the centre line or the kerb
 * (`side` = -1 / +1); everyone drifts by `weave * drift` (drift in -1..1, changed now and then).
 * Never past the centre line unless riding the wrong side; never past the kerb.
 */
export function lateralTarget(kind: Kind, lane: number, halfRoad: number, t: Traits, drift: number, blocked: boolean, side: number, wrongSide: boolean): number {
  let off = lane + t.weave * drift * 0.5;
  if (blocked && kind === 'bike') off = side < 0 ? 0.6 : halfRoad - 0.7; // squeeze through
  else if (blocked && kind === 'auto') off = side < 0 ? lane - 0.9 : lane + 0.8;
  if (wrongSide) off = -lane - t.weave * 0.3;
  const kerb = halfRoad - (kind === 'bike' ? 0.5 : kind === 'bus' || kind === 'truck' ? 1.4 : 1.0);
  return Math.max(wrongSide ? -kerb : 0.35, Math.min(kerb, off));
}

/** obstacle-ray half width: two-wheelers and autos see the gaps cars can't use */
export function probeHalfWidth(kind: Kind): number {
  return kind === 'bike' ? 0.22 : kind === 'auto' ? 0.42 : kind === 'bus' || kind === 'truck' ? 0.9 : 0.6;
}

/** Following gap (m) kept to the obstacle ahead: bold riders sit right on your bumper. */
export function followGap(kind: Kind, bold: number): number {
  const base = kind === 'bike' ? 1.2 : kind === 'auto' ? 1.6 : kind === 'bus' || kind === 'truck' ? 3 : 2.2;
  return base * (1.2 - bold * 0.5);
}

/** chance per second an auto pulls over to pick up / drop off (when not turning) */
export const AUTO_STOP_RATE = 0.035;

/** A bus within this distance ahead of a stop on its side pulls in. */
export const BUS_STOP_REACH = 9;

/**
 * Is a bus stop (sx, sz) ahead of a vehicle at (x, z) heading (fx, fz), on its kerb side? (Traffic
 * puts the lane at +lane along (-fz, fx), so that is the kerb direction.) Returns the distance
 * along the road, or -1.
 */
export function busStopAhead(x: number, z: number, fx: number, fz: number, sx: number, sz: number, roadHalf: number, sidewalk: number): number {
  const dx = sx - x, dz = sz - z;
  const along = dx * fx + dz * fz;
  if (along < 0 || along > BUS_STOP_REACH) return -1;
  // lateral: + toward our kerb (the traffic lane offset direction is (-fz, fx))
  const lat = dx * -fz + dz * fx;
  if (lat < 0 || lat > roadHalf + sidewalk + 1) return -1;
  return along;
}

/**
 * Traffic / crowd density by hour of day (0..24): ~1 most of the day, peaking ~1.7 at 8-11
 * and 17-21, dropping to ~0.3 between midnight and 5.
 */
export function peakFactor(hour: number): number {
  const h = ((hour % 24) + 24) % 24;
  const bump = (c: number, w: number) => Math.exp(-(((h - c) / w) ** 2));
  const quiet = h < 5 ? 1 : h < 6.5 ? (6.5 - h) / 1.5 : h > 22 ? Math.min(1, (h - 22) / 1.5) : 0;
  return Math.max(0.3, 1 - 0.7 * quiet + 0.75 * bump(9.5, 1.4) + 0.75 * bump(19, 1.8));
}

/**
 * Where a pedestrian walks (m in from the block edge, < 0 = out on the road): footpaths are
 * full of stalls and parked bikes, so many walk at the kerb or along the edge of the road.
 */
export function pedLane(r: number, sidewalk: number): number {
  if (r < 0.3) return -0.6 - (r / 0.3) * 0.5; // on the road, 0.6-1.1 m out
  if (r < 0.55) return 0.5; // at the kerb
  if (r < 0.85) return sidewalk / 2;
  return sidewalk - 0.9; // squeezing past the shopfronts
}

/** is this hour a jam? (for the HUD / ambience) */
export function isPeak(hour: number): boolean {
  return peakFactor(hour) > 1.4;
}
