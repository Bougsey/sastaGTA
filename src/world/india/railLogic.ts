/**
 * The elevated railway over one of the main avenues (pure, unit tested): Bengaluru's metro and
 * Mumbai's too. Portal piers stand on both footpaths, clear of the junctions, so traffic and people
 * pass underneath. Trains shuttle end to end and stop at the station.
 */
import type { CityLayout } from '../CityGen';
import type { CityTheme } from '../theme';

export const DECK_Y = 9.8;
export const DECK_W = 8.4;
export const TRACK = 2.05;
export const CAR_LEN = 15;
export const CAR_GAP = 0.7;
export const CARS = 4;
const SPEED = 17;
const ACCEL = 2.2;
export const DWELL = 9;
/** how far inside the footpath the pier columns stand (m from the kerb) */
export const PIER_INSET = 0.75;

export interface RailLine {
  /** the avenue's centre line (runs along x) */
  z: number;
  x0: number; x1: number;
  station: { x: number; len: number };
  piers: { x: number; z: number }[];
  /** body, stripe and pier paint */
  livery: { body: number; stripe: number; pier: number };
  name: string;
}

export function railLine(L: CityLayout, theme: CityTheme): RailLine | null {
  if (theme.country !== 'india' || !theme.landmarks.trainLine) return null;
  const mid = Math.floor(L.n / 2);
  const z = L.roadCenters[mid];
  const piers: RailLine['piers'] = [];
  const off = L.roadWidth / 2 + PIER_INSET;
  for (let seg = 0; seg < L.n; seg++) {
    const a = L.roadCenters[seg] + L.roadWidth / 2, b = L.roadCenters[seg + 1] - L.roadWidth / 2;
    for (const t of [0.22, 0.78]) for (const s of [-1, 1]) piers.push({ x: a + (b - a) * t, z: z + s * off });
  }
  const sx = (L.roadCenters[mid + 1] + L.roadCenters[mid + 2]) / 2;
  const blr = theme.id === 'bengaluru';
  return {
    z, x0: -L.half + 2, x1: L.half - 2, station: { x: sx, len: 44 }, piers,
    livery: blr ? { body: 0xe9ebee, stripe: 0x6b2d90, pier: 0xb9b4ab } : { body: 0xe4e6e8, stripe: 0xc8102e, pier: 0xc2b8a8 },
    name: blr ? 'NAMMA METRO STATION' : 'MAYANAGRI METRO',
  };
}

/** seconds to cover `d` metres from a stop to a stop */
function legTime(d: number): number {
  const ramp = SPEED / ACCEL;
  const rampD = SPEED * ramp; // both ramps together
  return d >= rampD ? 2 * ramp + (d - rampD) / SPEED : 2 * Math.sqrt(d / ACCEL);
}
/** distance covered `t` seconds into a stop-to-stop leg of `d` metres */
function legPos(d: number, t: number): number {
  const T = legTime(d);
  const c = Math.min(T, Math.max(0, t));
  const ramp = Math.min(SPEED / ACCEL, T / 2);
  if (c < ramp) return 0.5 * ACCEL * c * c;
  if (c > T - ramp) return d - 0.5 * ACCEL * (T - c) ** 2;
  return 0.5 * ACCEL * ramp * ramp + ACCEL * ramp * (c - ramp);
}

export interface TrainState { x: number; dir: 1 | -1; moving: boolean }

/** Where a train's centre is at time `t`: end → station → end → station → … Writes to `out`. */
export function trainAt(line: RailLine, t: number, out: TrainState): TrainState {
  const half = (CARS * CAR_LEN + (CARS - 1) * CAR_GAP) / 2;
  const a = line.x0 + half, b = line.x1 - half, s = Math.min(b, Math.max(a, line.station.x));
  const l1 = s - a, l2 = b - s;
  const t1 = legTime(l1), t2 = legTime(l2);
  const loop = 2 * (t1 + t2) + 4 * DWELL;
  let k = ((t % loop) + loop) % loop;
  // [distance from, to, duration]
  if ((k -= DWELL) < 0) return set(out, a, 1, false);
  if (k < t1) return set(out, a + legPos(l1, k), 1, true);
  if ((k -= t1 + DWELL) < 0) return set(out, s, 1, false);
  if (k < t2) return set(out, s + legPos(l2, k), 1, true);
  if ((k -= t2 + DWELL) < 0) return set(out, b, -1, false);
  if (k < t2) return set(out, b - legPos(l2, k), -1, true);
  if ((k -= t2 + DWELL) < 0) return set(out, s, -1, false);
  return set(out, s - legPos(l1, k), -1, true);
}

function set(o: TrainState, x: number, dir: 1 | -1, moving: boolean): TrainState {
  o.x = x; o.dir = dir; o.moving = moving;
  return o;
}
