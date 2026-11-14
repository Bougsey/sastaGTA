/**
 * Near misses (pure, unit tested in tests/feel.test.ts): threading past moving traffic at speed
 * without touching it. Each nearby car is tracked while it's within range; when it drops out of
 * range we look at how close it came (body gap) and how fast you were closing. A crash while
 * passing cancels it. Chained misses build a combo for a few seconds.
 */

export const MISS_RANGE = 12;
/** body-to-body gap (m) that counts as a near miss */
export const MISS_GAP = 1.3;
/** closing speed (m/s) needed (~50 km/h relative) */
export const MISS_REL = 14;
export const COMBO_TIME = 4;

interface Track {
  best: number;
  rel: number;
  seen: boolean;
}

export interface NearMissState {
  tracks: Map<number, Track>;
  combo: number;
  comboT: number;
  /** ids of the cars just scraped past this step (they honk at you) */
  missed: number[];
}

export interface Nearby {
  id: number;
  /** body gap now (m, centre distance minus both half widths) */
  gap: number;
  /** closing speed (m/s) */
  rel: number;
}

export function createNearMiss(): NearMissState {
  return { tracks: new Map(), combo: 0, comboT: 0, missed: [] };
}

/** One step. Returns the combo count if a near miss just happened, else 0. */
export function nearMissStep(s: NearMissState, dt: number, crashed: boolean, nearby: readonly Nearby[]): number {
  if (s.comboT > 0) {
    s.comboT -= dt;
    if (s.comboT <= 0) s.combo = 0;
  }
  if (crashed) {
    s.tracks.clear();
    s.combo = 0;
    s.comboT = 0;
    return 0;
  }
  for (const t of s.tracks.values()) t.seen = false;
  for (const n of nearby) {
    const t = s.tracks.get(n.id);
    if (t) {
      t.seen = true;
      t.best = Math.min(t.best, n.gap);
      t.rel = Math.max(t.rel, n.rel);
    } else s.tracks.set(n.id, { best: n.gap, rel: n.rel, seen: true });
  }
  let got = 0;
  s.missed.length = 0;
  for (const [id, t] of s.tracks) {
    if (t.seen) continue;
    s.tracks.delete(id);
    if (t.best > 0.02 && t.best < MISS_GAP && t.rel >= MISS_REL) {
      got++;
      s.missed.push(id);
    }
  }
  if (got === 0) return 0;
  s.combo += got;
  s.comboT = COMBO_TIME;
  return s.combo;
}

/** Cash for a near miss at this combo step. */
export function nearMissCash(combo: number): number {
  return 10 + Math.min(10, combo) * 5;
}
