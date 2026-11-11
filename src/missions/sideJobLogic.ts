/**
 * Pure side-job rules (unit tested): GTA-style vehicle jobs, the steady way to earn money
 * for property. Get in the right vehicle, press J, and run trips back to back:
 *
 *   fare     : drive to the person hailing you, stop, then drive them to the GPS spot
 *   delivery : drive to the pickup (restaurant / dabba collection), stop, then deliver
 *              before the timer runs out
 *
 * Pay is internal dollars (formatMoney shows ₹ in the Indian cities): distance-based base
 * pay x a level multiplier, plus a speed tip, a streak bonus for trips in a row, minus a
 * cut for crashing the car (fares) or for being late (deliveries).
 */
import type { CityId } from '../world/theme';

export type JobKind = 'fare' | 'delivery';

export interface SideJobDef {
  id: string;
  /** "Taxi", "Auto fares"... */
  name: string;
  kind: JobKind;
  /** vehicle config ids that can do this job */
  vehicles: string[];
  /** what you carry: "passenger", "pizza", "dabba" */
  cargo: string;
  /** label for the pickup stop ("Pizza place", "Collection point") */
  pickupLabel: string;
  /** pay multiplier (on top of distance) */
  payMult: number;
}

export const SIDE_JOBS: Record<CityId, SideJobDef[]> = {
  sasta: [
    { id: 'taxi', name: 'Taxi fares', kind: 'fare', vehicles: ['taxi', 'sedan'], cargo: 'passenger', pickupLabel: 'Fare waiting', payMult: 1 },
    { id: 'pizza', name: 'Pizza delivery', kind: 'delivery', vehicles: ['bike', 'scooter'], cargo: 'pizza', pickupLabel: 'Pizza place', payMult: 0.9 },
  ],
  mumbai: [
    { id: 'auto', name: 'Auto-rickshaw fares', kind: 'fare', vehicles: ['auto'], cargo: 'passenger', pickupLabel: 'Fare waving you down', payMult: 0.85 },
    { id: 'dabba', name: 'Dabba delivery', kind: 'delivery', vehicles: ['scooter', 'bike'], cargo: 'dabba', pickupLabel: 'Dabba collection', payMult: 0.8 },
  ],
  bengaluru: [
    { id: 'appcab', name: 'App-cab rides', kind: 'fare', vehicles: ['hatch', 'sedan', 'taxi'], cargo: 'passenger', pickupLabel: 'Rider waiting', payMult: 0.95 },
    { id: 'food', name: 'Food delivery', kind: 'delivery', vehicles: ['scooter', 'bike'], cargo: 'food order', pickupLabel: 'Restaurant', payMult: 0.85 },
  ],
};

/** The job this vehicle can do in this city (null = none). */
export function jobForVehicle(city: CityId, vehicleId: string): SideJobDef | null {
  return SIDE_JOBS[city]?.find((j) => j.vehicles.includes(vehicleId)) ?? null;
}

// ------------------------------------------------------------------ pay
/** trip length bounds (straight-line metres) */
export const TRIP_MIN = 180;
export const TRIP_MAX = 650;
/** how close (m) and how slow (m/s) to count as stopped at a stop */
export const STOP_RADIUS = 7;
export const STOP_SPEED = 2.5;

/** Higher level, better-paying customers: +8% per level, capped at level 30. */
export function levelMult(level: number): number {
  return 1 + 0.08 * (Math.min(30, Math.max(1, Math.floor(level))) - 1);
}

/** Expected trip time (s): city driving ~10 m/s plus a little slack. */
export function parTime(dist: number): number {
  return 12 + Math.max(0, dist) / 10;
}

/** Delivery time limit (s). */
export function timeLimit(dist: number): number {
  return Math.round(parTime(dist) * 1.5);
}

/** Base pay for a trip (before level, tips, streaks, cuts). */
export function basePay(dist: number, def: Pick<SideJobDef, 'payMult'>): number {
  return Math.round((30 + Math.max(0, dist) * 0.2) * def.payMult);
}

/** Speed tip as a fraction of the fare: 50% at 60% of par or faster, sliding to 0 at par. */
export function speedTip(time: number, par: number): number {
  if (time >= par) return 0;
  const fast = par * 0.6;
  if (time <= fast) return 0.5;
  return 0.5 * ((par - time) / (par - fast));
}

/** Fare cut for crashing with a passenger aboard: 1.2% per hp of damage, up to 60%. */
export function crashCut(damage: number): number {
  return Math.min(0.6, Math.max(0, damage) * 0.012);
}

/** Streak bonus: +10% per trip already done in a row, up to +100%. */
export function streakBonus(streak: number): number {
  return Math.min(1, 0.1 * Math.max(0, Math.floor(streak)));
}

/** every 5th trip in a row pays a flat bonus on top */
export const MILESTONE_EVERY = 5;
export function milestoneBonus(streakAfter: number, level: number): number {
  return streakAfter > 0 && streakAfter % MILESTONE_EVERY === 0 ? Math.round(150 * levelMult(level)) : 0;
}

export interface TripResult {
  base: number;
  tip: number;
  /** fraction lost to crashes (fares) or lateness (deliveries) */
  cut: number;
  streak: number;
  bonus: number;
  total: number;
  late: boolean;
  /** the streak after this trip */
  nextStreak: number;
}

/**
 * Pay for one trip. `damage` = vehicle hp lost while carrying; `time` = seconds from pickup
 * to drop-off. A late delivery pays half, no tip, and breaks the streak; a fare with heavy
 * damage (cut of 30%+) also breaks it.
 */
export function tripPay(o: { def: Pick<SideJobDef, 'kind' | 'payMult'>; dist: number; time: number; damage: number; level: number; streak: number }): TripResult {
  const base = Math.round(basePay(o.dist, o.def) * levelMult(o.level));
  const late = o.def.kind === 'delivery' && o.time > timeLimit(o.dist);
  const tip = late ? 0 : speedTip(o.time, parTime(o.dist));
  const cut = late ? 0.5 : crashCut(o.damage);
  const keep = !late && cut < 0.3;
  const nextStreak = keep ? o.streak + 1 : 0;
  const streak = keep ? streakBonus(o.streak) : 0;
  const bonus = keep ? milestoneBonus(nextStreak, o.level) : 0;
  const total = Math.max(0, Math.round(base * (1 + tip + streak) * (1 - cut))) + bonus;
  return { base, tip, cut, streak, bonus, total, late, nextStreak };
}

// ------------------------------------------------------------------ stops
export interface NodeLike { x: number; z: number }

/**
 * Pick a road node between `min` and `max` metres (straight line) from (x, z), using r() in
 * [0, 1). Falls back to the farthest node in range order if nothing fits.
 */
export function pickStop(nodes: NodeLike[], x: number, z: number, min: number, max: number, r: () => number): number {
  const fit: number[] = [];
  for (let i = 0; i < nodes.length; i++) {
    const d = Math.hypot(nodes[i].x - x, nodes[i].z - z);
    if (d >= min && d <= max) fit.push(i);
  }
  if (fit.length) return fit[Math.min(fit.length - 1, Math.floor(r() * fit.length))];
  let best = 0, bd = -1;
  for (let i = 0; i < nodes.length; i++) {
    const d = Math.hypot(nodes[i].x - x, nodes[i].z - z);
    if (d <= max && d > bd) { bd = d; best = i; }
  }
  return best;
}

/** The kerbside spot at a junction node (corner sidewalk, where people wait). */
export function kerbAt(n: NodeLike, roadWidth: number): NodeLike {
  return { x: n.x + roadWidth / 2 + 1, z: n.z + roadWidth / 2 + 1 };
}
