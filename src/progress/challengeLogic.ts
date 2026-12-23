/**
 * Pure daily challenges (unit tested). Three a day, picked deterministically from the date
 * (everyone gets the same three on the same day), each with a target, a reward and saved
 * progress. Stats from the game feed them as events.
 */
import { mulberry32 } from '../world/CityGen';

export type ChallengeKind = 'drift' | 'air' | 'escape' | 'hydrant' | 'wreck' | 'distance' | 'bikeSpeed' | 'stash' | 'snatch' | 'tips' | 'jack' | 'thief';

interface Template {
  kind: ChallengeKind;
  /** possible targets (one is picked per day) */
  targets: number[];
  /** "max" = best single value counts; "sum" = adds up over the day */
  mode: 'max' | 'sum';
  text: (t: number) => string;
  coins: number;
  xp: number;
}

export const CHALLENGE_TEMPLATES: Template[] = [
  { kind: 'drift', targets: [1500, 2500, 4000], mode: 'max', text: (t) => `Bank a ${t.toLocaleString()}-point drift`, coins: 40, xp: 150 },
  { kind: 'air', targets: [1.5, 2.5, 3.5], mode: 'max', text: (t) => `Get ${t} s of airtime in one jump`, coins: 40, xp: 150 },
  { kind: 'escape', targets: [2, 3, 4], mode: 'max', text: (t) => `Escape from a ${t}★ wanted level`, coins: 60, xp: 200 },
  { kind: 'hydrant', targets: [3, 5, 8], mode: 'sum', text: (t) => `Knock over ${t} hydrants or street taps`, coins: 30, xp: 100 },
  { kind: 'wreck', targets: [3, 5, 8], mode: 'sum', text: (t) => `Wreck ${t} cars`, coins: 35, xp: 120 },
  { kind: 'distance', targets: [3000, 6000, 10000], mode: 'sum', text: (t) => `Drive ${(t / 1000).toFixed(0)} km`, coins: 30, xp: 100 },
  { kind: 'bikeSpeed', targets: [150, 180, 200], mode: 'max', text: (t) => `Hit ${t} km/h on a motorbike`, coins: 45, xp: 150 },
  { kind: 'snatch', targets: [2, 3, 5], mode: 'sum', text: (t) => `Grab ${t} guns off the street`, coins: 30, xp: 100 },
  { kind: 'tips', targets: [3, 5, 8], mode: 'sum', text: (t) => `Collect ${t} tips street-dancing (B)`, coins: 30, xp: 100 },
  { kind: 'jack', targets: [3, 5, 8], mode: 'sum', text: (t) => `Pull ${t} drivers out of their cars`, coins: 35, xp: 120 },
  { kind: 'thief', targets: [1, 2], mode: 'sum', text: (t) => `Stop ${t === 1 ? 'a street crook' : `${t} street crooks`}`, coins: 45, xp: 150 },
];

export interface Challenge {
  kind: ChallengeKind;
  target: number;
  progress: number;
  done: boolean;
}

export interface ChallengeState {
  day: number;
  list: Challenge[];
}

/** Day number (UTC) for a timestamp in ms. */
export const dayIndex = (ms: number) => Math.floor(ms / 86_400_000);

/** The day's three challenges: three different kinds, deterministic per day. */
export function dailyChallenges(day: number): ChallengeState {
  const rnd = mulberry32(day * 7919 + 17);
  const pool = [...CHALLENGE_TEMPLATES];
  const list: Challenge[] = [];
  while (list.length < 3 && pool.length) {
    const t = pool.splice(Math.floor(rnd() * pool.length), 1)[0];
    list.push({ kind: t.kind, target: t.targets[Math.floor(rnd() * t.targets.length)], progress: 0, done: false });
  }
  return { day, list };
}

export function template(kind: ChallengeKind): Template {
  return CHALLENGE_TEMPLATES.find((t) => t.kind === kind)!;
}

/** Feeds an event; returns the challenges completed by it. */
export function challengeEvent(s: ChallengeState, kind: ChallengeKind, value: number): Challenge[] {
  const done: Challenge[] = [];
  for (const c of s.list) {
    if (c.kind !== kind || c.done) continue;
    c.progress = template(kind).mode === 'max' ? Math.max(c.progress, value) : c.progress + value;
    if (c.progress >= c.target) {
      c.done = true;
      done.push(c);
    }
  }
  return done;
}

/** Saved state for today, or a fresh set when the day has changed / data is bad. */
export function loadChallenges(o: unknown, today: number): ChallengeState {
  const fresh = dailyChallenges(today);
  if (!o || typeof o !== 'object') return fresh;
  const r = o as Partial<ChallengeState>;
  if (r.day !== today || !Array.isArray(r.list)) return fresh;
  // keep progress only for the challenges that really are today's
  for (const c of fresh.list) {
    const old = r.list.find((x) => x && x.kind === c.kind && x.target === c.target);
    if (old && typeof old.progress === 'number' && Number.isFinite(old.progress)) {
      c.progress = Math.max(0, old.progress);
      c.done = !!old.done || c.progress >= c.target;
    }
  }
  return fresh;
}
