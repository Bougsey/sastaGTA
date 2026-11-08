/**
 * Street races (pure, unit tested): start spots, route building over the road graph,
 * checkpoint progress, live ranking, countdown, rubber-banding and the prize table.
 * `StreetRaces.ts` owns the world side (beacons, rival cars, HUD).
 */
import { mulberry32 } from '../world/CityGen';
import { shortestPath, type RouteNode } from '../world/routeLogic';

export interface Pt {
  x: number;
  z: number;
}

/** A race route: the node path the AI follows and the checkpoints the racers must pass. */
export interface RaceRoute {
  /** road-graph node indices from the start node to the finish */
  path: number[];
  /** checkpoints in order (the last one is the finish); `pathIdx` = index into `path` */
  checkpoints: (Pt & { pathIdx: number })[];
  /** straight-line length from checkpoint k to the finish (for ranking); legs[k] */
  legs: number[];
}

export interface RacerProgress {
  /** index of the next checkpoint to pass */
  cp: number;
  finished: boolean;
  /** race clock when they crossed the line (s) */
  finishTime: number;
  dnf: boolean;
}

/** seconds of 3-2-1 before GO */
export const COUNTDOWN = 3;
export const CHECKPOINT_RADIUS = 12;
export const PRIZES = [800, 300, 100] as const;
export const RACE_XP = [400, 200, 100, 50] as const;
/** abort if the player is out of a vehicle this long (s) */
export const OUT_OF_CAR_LIMIT = 10;
/** abort at this wanted level */
export const ABORT_STARS = 3;
/** rubber band: rival speed factor limits */
export const RUBBER_MIN = 0.8;
export const RUBBER_MAX = 1.15;

/**
 * Picks `count` race start nodes: junctions with 4 roads (inside the grid), at least `avoidR`
 * from every point in `avoid` (mission givers, garages, spawn) and `gap` apart from each other.
 */
export function pickRaceStarts(nodes: RouteNode[], avoid: Pt[], count: number, seed = 7, avoidR = 40, gap = 200): number[] {
  const rand = mulberry32(seed);
  const cand: number[] = [];
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (n.neighbors.length < 4) continue;
    if (avoid.some((a) => Math.hypot(a.x - n.x, a.z - n.z) < avoidR)) continue;
    cand.push(i);
  }
  // deterministic shuffle
  for (let i = cand.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [cand[i], cand[j]] = [cand[j], cand[i]];
  }
  const out: number[] = [];
  for (const c of cand) {
    if (out.length >= count) break;
    if (out.some((o) => Math.hypot(nodes[o].x - nodes[c].x, nodes[o].z - nodes[c].z) < gap)) continue;
    out.push(c);
  }
  return out;
}

/**
 * Builds a route from `start`: a self-avoiding walk over the road graph that prefers going
 * straight (with the odd turn), `checkpoints * every` edges long, a checkpoint every `every`
 * nodes. If the walk boxes itself in, it hops to the farthest unvisited node via `shortestPath`.
 */
export function buildRaceRoute(nodes: RouteNode[], start: number, checkpoints = 8, seed = 1, every = 2): RaceRoute {
  const rand = mulberry32(seed);
  const want = checkpoints * every;
  const path = [start];
  const used = new Set(path);
  let guard = 0;
  while (path.length - 1 < want && guard++ < want * 4) {
    const cur = path[path.length - 1];
    const prev = path.length > 1 ? path[path.length - 2] : -1;
    let opts = nodes[cur].neighbors.filter((n) => !used.has(n));
    // don't walk into a dead end (a node with no unvisited roads out) unless it's the last step
    const open = opts.filter((n) => nodes[n].neighbors.some((m) => m !== cur && !used.has(m)));
    if (open.length && path.length < want) opts = open;
    if (opts.length) {
      let next = opts[Math.floor(rand() * opts.length)];
      if (prev >= 0) {
        // keep going straight 55% of the time if we can
        const sx = nodes[cur].x * 2 - nodes[prev].x, sz = nodes[cur].z * 2 - nodes[prev].z;
        const straight = opts.find((n) => Math.hypot(nodes[n].x - sx, nodes[n].z - sz) < 1);
        if (straight !== undefined && rand() < 0.55) next = straight;
      }
      path.push(next);
      used.add(next);
      continue;
    }
    // boxed in: route to the farthest unvisited node (may pass a node twice)
    let far = -1, fd = -1;
    for (let i = 0; i < nodes.length; i++) {
      if (used.has(i)) continue;
      const d = Math.hypot(nodes[i].x - nodes[cur].x, nodes[i].z - nodes[cur].z);
      if (d > fd) { fd = d; far = i; }
    }
    const hop = far < 0 ? [] : shortestPath(nodes, cur, far);
    if (hop.length < 2) break;
    path.push(hop[1]);
    used.add(hop[1]);
  }
  const cps: (Pt & { pathIdx: number })[] = [];
  for (let k = every; k < path.length; k += every) cps.push({ x: nodes[path[k]].x, z: nodes[path[k]].z, pathIdx: k });
  const last = path.length - 1;
  if (last > 0 && (!cps.length || cps[cps.length - 1].pathIdx !== last)) cps.push({ x: nodes[path[last]].x, z: nodes[path[last]].z, pathIdx: last });
  const legs = new Array<number>(cps.length).fill(0);
  for (let k = cps.length - 2; k >= 0; k--) legs[k] = legs[k + 1] + Math.hypot(cps[k + 1].x - cps[k].x, cps[k + 1].z - cps[k].z);
  return { path, checkpoints: cps, legs };
}

export function createProgress(): RacerProgress {
  return { cp: 0, finished: false, finishTime: 0, dnf: false };
}

/**
 * Advances a racer through a checkpoint when (x, z) is inside it.
 * Returns 'checkpoint', 'finished' or null.
 */
export function passCheckpoint(p: RacerProgress, route: RaceRoute, x: number, z: number, time: number, radius = CHECKPOINT_RADIUS): 'checkpoint' | 'finished' | null {
  if (p.finished || p.dnf) return null;
  const c = route.checkpoints[p.cp];
  if (!c || (c.x - x) ** 2 + (c.z - z) ** 2 > radius * radius) return null;
  p.cp++;
  if (p.cp >= route.checkpoints.length) {
    p.finished = true;
    p.finishTime = time;
    return 'finished';
  }
  return 'checkpoint';
}

/** Distance left to the finish (straight lines through the remaining checkpoints). */
export function remainingDistance(p: RacerProgress, route: RaceRoute, x: number, z: number): number {
  if (p.finished) return 0;
  const c = route.checkpoints[p.cp];
  if (!c) return 0;
  return Math.hypot(c.x - x, c.z - z) + route.legs[p.cp];
}

export interface RankEntry {
  progress: RacerProgress;
  /** remainingDistance for unfinished racers */
  remaining: number;
}

/** Sort key: finished by finish time, then the rest by distance left, DNF last. */
function rankKey(e: RankEntry): number {
  return e.progress.dnf ? 2e9 : e.progress.finished ? e.progress.finishTime : 1e9 + e.remaining;
}

/**
 * Race order (indices into `entries`): finished racers by finish time, then the rest by
 * distance left; DNF racers last.
 */
export function rankRacers(entries: RankEntry[], out: number[] = []): number[] {
  out.length = 0;
  for (let i = 0; i < entries.length; i++) out.push(i);
  out.sort((a, b) => rankKey(entries[a]) - rankKey(entries[b]) || a - b);
  return out;
}

/** 1-based position of entry `i`. */
export function positionOf(entries: RankEntry[], i: number): number {
  const me = rankKey(entries[i]);
  let pos = 1;
  for (let j = 0; j < entries.length; j++) {
    if (j === i) continue;
    const o = rankKey(entries[j]);
    if (o < me || (o === me && j < i)) pos++;
  }
  return pos;
}

/** Cash for a finishing position (1-based). */
export function racePrize(position: number): number {
  return PRIZES[position - 1] ?? 0;
}

export function raceXp(position: number): number {
  return RACE_XP[position - 1] ?? RACE_XP[RACE_XP.length - 1];
}

export function ordinal(n: number): string {
  const s = n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return `${n}${s}`;
}

const COUNT_LABELS = ['GO!', '1', '2', '3'];
/** Countdown display for `t` seconds since the race was set up: '3', '2', '1', 'GO!' then ''. */
export function countdownLabel(t: number): string {
  if (t < COUNTDOWN) return COUNT_LABELS[Math.min(3, Math.ceil(COUNTDOWN - t))];
  return t < COUNTDOWN + 1 ? 'GO!' : '';
}

/** The lights are green: racers may go. */
export function countdownGo(t: number): boolean {
  return t >= COUNTDOWN;
}

/**
 * Rubber band: speed factor for a rival `gap` metres ahead of the player (negative = behind).
 * Leaders ease off, stragglers push harder, so the pack stays close.
 */
export function rubberBand(gap: number): number {
  const f = 1 - gap / 700;
  return Math.max(RUBBER_MIN, Math.min(RUBBER_MAX, f));
}

/**
 * Target speed into a junction: `corner` is the turn angle there (0 = straight, π/2 = right angle),
 * `dist` metres away. Brakes at `decel` m/s² so the car arrives at the corner speed.
 */
export function cornerSpeed(cruise: number, corner: number, dist: number, decel = 7): number {
  const t = Math.min(1, Math.abs(corner) / (Math.PI / 2));
  const vc = cruise + (11 - cruise) * t;
  return Math.min(cruise, Math.sqrt(vc * vc + 2 * decel * Math.max(0, dist)));
}

/** Turn angle (radians, unsigned) at path[k] between the incoming and outgoing edges. */
export function turnAngle(nodes: RouteNode[], path: number[], k: number): number {
  if (k <= 0 || k >= path.length - 1) return 0;
  const a = nodes[path[k - 1]], b = nodes[path[k]], c = nodes[path[k + 1]];
  const a1 = Math.atan2(b.x - a.x, b.z - a.z), a2 = Math.atan2(c.x - b.x, c.z - b.z);
  let d = a2 - a1;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return Math.abs(d);
}

/** "1:05.3" */
export function formatRaceTime(t: number): string {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}`;
}

/** Why a race should be called off right now (or null). */
export function abortReason(s: { outOfCar: number; stars: number; dead: boolean; missionActive: boolean }): string | null {
  if (s.dead) return 'You got knocked out';
  if (s.stars >= ABORT_STARS) return 'Too much heat: the racers scattered';
  if (s.outOfCar > OUT_OF_CAR_LIMIT) return 'You left your ride';
  if (s.missionActive) return 'You took a job instead';
  return null;
}
