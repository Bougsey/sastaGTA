/**
 * The background score (pure note data + rules, unit tested). It plays whenever the car radio
 * doesn't, thickens as trouble grows (calm, uneasy, chase) and belongs to the city you're in:
 * a Bhairavi drone with sitar and dhol in Mayanagri, a Mohanam groove with veena and mridangam
 * in Udyana Nagara, and a dusty boom-bap loop in Sasta City. Everything here is original.
 */
import { mulberry32 } from '../world/CityGen';
import type { CityId } from '../world/theme';

export type Voice = 'drone' | 'pluck' | 'lead' | 'bass' | 'keys' | 'dha' | 'na' | 'ge' | 'kick' | 'snare' | 'hat' | 'shaker' | 'stab';

export interface ScoreTheme {
  bpm: number;
  /** tonic (MIDI) and the scale in semitones above it */
  root: number;
  scale: number[];
  swing: number;
  /** drone notes above the root, or a chord per bar (loop-hop) */
  drone: number[] | null;
  chords: number[][] | null;
  /** 16-step bols / drums; which intensity (0..2) each comes in at */
  drums: { voice: Voice; steps: string; from: 0 | 1 | 2; vel: number }[];
  bass: { steps: (number | null)[]; from: 0 | 1 | 2 };
  /** melody instrument */
  tune: 'pluck' | 'lead' | 'keys';
}

export const SCORE: Record<CityId, ScoreTheme> = {
  mumbai: {
    bpm: 96, root: 50, scale: [0, 1, 3, 5, 7, 8, 10], swing: 0.08, drone: [0, 7, 12], chords: null, tune: 'pluck',
    drums: [
      { voice: 'dha', steps: 'x.....x...x.....', from: 0, vel: 0.55 },
      { voice: 'na', steps: '..x.x..x..x.x.xx', from: 0, vel: 0.35 },
      { voice: 'dha', steps: 'x..x..x.x..x..x.', from: 1, vel: 0.8 },
      { voice: 'na', steps: '.xx.xx.x.xx.xxxx', from: 1, vel: 0.5 },
      { voice: 'kick', steps: 'x...x...x...x...', from: 2, vel: 0.9 },
      { voice: 'shaker', steps: 'x.xxx.xxx.xxx.xx', from: 2, vel: 0.3 },
    ],
    bass: { steps: [0, null, null, null, null, null, 0, null, 3, null, null, null, 0, null, 1, null], from: 1 },
  },
  bengaluru: {
    bpm: 104, root: 48, scale: [0, 2, 4, 7, 9], swing: 0.04, drone: [0, 7, 12], chords: null, tune: 'pluck',
    drums: [
      { voice: 'ge', steps: 'x...x.....x.x...', from: 0, vel: 0.5 },
      { voice: 'na', steps: 'x.xx.xx.x.xx.xx.', from: 0, vel: 0.26 },
      { voice: 'dha', steps: 'x..x..x..x..x.x.', from: 1, vel: 0.75 },
      { voice: 'na', steps: 'xxx.xxx.xx.xxxxx', from: 1, vel: 0.42 },
      { voice: 'kick', steps: 'x...x...x...x..x', from: 2, vel: 0.85 },
      { voice: 'hat', steps: '..x...x...x...x.', from: 2, vel: 0.35 },
    ],
    bass: { steps: [0, null, null, 0, null, null, 2, null, 0, null, null, 3, null, null, 1, null], from: 1 },
  },
  sasta: {
    bpm: 88, root: 45, scale: [0, 3, 5, 7, 10], swing: 0.2, drone: null, tune: 'keys',
    chords: [[0, 3, 7, 10], [5, 8, 12, 15], [-2, 2, 5, 9], [7, 10, 14, 17]],
    drums: [
      { voice: 'kick', steps: 'x......x..x.....', from: 0, vel: 0.75 },
      { voice: 'snare', steps: '....x.......x...', from: 0, vel: 0.45 },
      { voice: 'hat', steps: 'x.x.x.x.x.x.x.xx', from: 0, vel: 0.22 },
      { voice: 'kick', steps: 'x..x..x...x..x..', from: 2, vel: 0.8 },
      { voice: 'shaker', steps: 'xxxxxxxxxxxxxxxx', from: 2, vel: 0.24 },
    ],
    bass: { steps: [0, null, null, 0, null, null, null, 3, 0, null, null, null, 1, null, 2, null], from: 0 },
  },
};

export type Mood = 0 | 1 | 2;

/** Calm, uneasy or chase: from wanted stars and how recently shots were fired near you. */
export function moodFor(stars: number, sinceShots: number): Mood {
  if (stars >= 3) return 2;
  if (stars >= 1 || sinceShots < 8) return 1;
  return 0;
}

/** Tempo lift per mood: a chase runs a little faster. */
export const moodBpm = (t: ScoreTheme, m: Mood) => t.bpm * (m === 2 ? 1.16 : m === 1 ? 1.05 : 1);

export interface ScoreNote { voice: Voice; midi: number; vel: number; /** length in 16ths */ len: number; /** glide up from this many semitones below */ slide?: number }

/** Bars per phrase; the tune rests on the last two bars of each, so it never nags. */
export const PHRASE = 8;

/** A generated phrase: a walk on the scale that starts and lands on the tonic or fifth. Deterministic. */
export function phrase(t: ScoreTheme, index: number): (ScoreNote | null)[] {
  const r = mulberry32(index * 977 + t.root * 31 + 5);
  const n = t.scale.length;
  const out: (ScoreNote | null)[] = new Array(PHRASE * 16).fill(null);
  let deg = r() < 0.6 ? 0 : Math.min(n - 1, 3);
  const motif = Array.from({ length: 6 }, () => [2, 3, 4, 6][Math.floor(r() * 4)]);
  let step = 0, k = 0;
  const end = (PHRASE - 2) * 16;
  while (step < end) {
    const len = motif[k % motif.length];
    if (r() < 0.8) {
      const oct = Math.floor(deg / n), d = ((deg % n) + n) % n;
      out[step] = { voice: t.tune, midi: t.root + 12 + t.scale[d] + 12 * oct, vel: 0.5 + r() * 0.35, len: len * (r() < 0.3 ? 1.6 : 1), slide: t.tune === 'pluck' && r() < 0.28 ? 1 + Math.floor(r() * 2) : undefined };
    }
    // mostly steps, a leap now and then, pulled back to the middle of the range
    deg += r() < 0.76 ? (r() < 0.5 ? 1 : -1) : (r() < 0.5 ? 3 : -2);
    if (deg > n + 2) deg -= 3;
    if (deg < -2) deg += 3;
    step += len;
    k++;
  }
  out[end] = { voice: t.tune, midi: t.root + 12, vel: 0.7, len: 14 };
  return out;
}

/** Everything that sounds on global 16th `k`. Pushes into `out` (cleared first). */
export function notesAt(t: ScoreTheme, k: number, mood: Mood, tune: readonly (ScoreNote | null)[], out: ScoreNote[]): ScoreNote[] {
  out.length = 0;
  const i = k % 16, bar = Math.floor(k / 16);
  for (const d of t.drums) {
    // the light patterns drop out where a heavier one for the same drum has come in
    if (d.from > mood || (d.from < mood && t.drums.some((e) => e.voice === d.voice && e.from <= mood && e.from > d.from))) continue;
    if (bar % PHRASE === PHRASE - 1 && i >= 12 && d.voice !== 'na' && d.voice !== 'hat') continue; // a breath before the phrase repeats
    if (d.steps[i] === 'x') out.push({ voice: d.voice, midi: 0, vel: d.vel * (i % 4 === 0 ? 1 : 0.8), len: 1 });
  }
  const b = t.bass.steps[i];
  if (b !== null && mood >= t.bass.from) {
    const base = t.chords ? t.chords[bar % t.chords.length][0] : 0;
    out.push({ voice: 'bass', midi: t.root - 12 + base + t.scale[b % t.scale.length], vel: 0.6 + mood * 0.12, len: 2.5 });
  }
  if (t.drone && i === 0) for (const d of t.drone) out.push({ voice: 'drone', midi: t.root - 12 + d, vel: 0.4, len: 18 });
  if (t.chords && (i === 0 || i === 10)) for (const c of t.chords[bar % t.chords.length]) out.push({ voice: 'keys', midi: t.root + 12 + c, vel: i ? 0.2 : 0.32, len: i ? 5 : 9 });
  // the chase: brass-like stabs on the off-beat
  if (mood === 2 && (i === 6 || i === 14) && bar % 2 === 1) out.push({ voice: 'stab', midi: t.root + (i === 6 ? 0 : t.scale[1]), vel: 0.5, len: 1.5 });
  const m = tune[k % tune.length];
  if (m) out.push(m);
  return out;
}
