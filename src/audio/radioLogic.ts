/**
 * Pure radio data + scheduling math (unit tested). The music is generated live from these
 * patterns by `Radio.ts`, so there are still no audio files.
 * Patterns are 16 sixteenth-note steps per bar; chords change per bar over a 4-bar loop.
 */

export interface Station {
  name: string;
  bpm: number;
  /** semitone offsets from the root for each bar's chord (4 bars) */
  progression: number[];
  /** root note as a MIDI number */
  root: number;
  /** chord shape (semitones above the bar's chord root) */
  chord: number[];
  /** 16-step drum patterns: 1 = hit, 0 = rest */
  kick: number[];
  snare: number[];
  hat: number[];
  /** 16-step bass: chord-tone index per step, -1 = rest */
  bass: number[];
  /** 16-step lead: chord-tone index (+7 = an octave up), -1 = rest */
  lead: number[];
  /** swing amount (0..0.3) applied to odd 16ths */
  swing: number;
  style: 'synthwave' | 'lofi' | 'techno' | 'bhangra';
  /** the country whose cars tune to it first (every station works everywhere) */
  home?: 'usa' | 'india';
}

export const STATIONS: Station[] = [
  {
    name: 'Neon FM', style: 'synthwave', bpm: 100, root: 45, // A minor
    progression: [0, 8, 3, 10], chord: [0, 3, 7, 10], swing: 0,
    kick:  [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
    snare: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
    hat:   [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 1],
    bass:  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 1],
    lead:  [7, -1, 9, -1, 8, 7, -1, 2, -1, 2, 3, -1, 2, -1, 1, -1],
  },
  {
    name: 'Lo-Fi Lounge', style: 'lofi', bpm: 78, root: 50, // D
    progression: [0, 5, 10, 3], chord: [0, 4, 7, 11, 14], swing: 0.22,
    kick:  [1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0],
    snare: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
    hat:   [1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 1],
    bass:  [0, -1, -1, -1, -1, -1, -1, 2, -1, -1, 0, -1, -1, -1, 1, -1],
    lead:  [-1, -1, 9, -1, -1, 8, -1, -1, 4, -1, -1, -1, 3, -1, -1, -1],
  },
  {
    name: 'Bass Station', style: 'techno', bpm: 128, root: 41, // F
    progression: [0, 0, 3, -2], chord: [0, 3, 7, 12], swing: 0,
    kick:  [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
    snare: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1],
    hat:   [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0],
    bass:  [0, 0, 3, 0, 0, 2, 0, 1, 0, 0, 3, 0, 1, 0, 2, 3],
    lead:  [-1, -1, -1, -1, -1, -1, 7, -1, -1, -1, -1, -1, -1, -1, 9, -1],
  },
  {
    name: 'Radio Mayanagri', style: 'bhangra', bpm: 104, root: 45, home: 'india', // dhol-driven party loop
    progression: [0, 0, 5, 1], chord: [0, 4, 7, 12], swing: 0.16,
    kick:  [1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 0, 1, 0],
    snare: [0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1, 0],
    hat:   [1, 0, 1, 1, 0, 1, 1, 0, 1, 0, 1, 1, 0, 1, 1, 1],
    bass:  [0, -1, -1, 0, -1, -1, 2, -1, 0, -1, -1, 0, -1, 1, -1, -1],
    lead:  [4, 5, 4, -1, 6, -1, 5, 4, -1, 5, 4, 3, -1, 2, 4, -1],
  },
  {
    name: 'Namma FM', style: 'lofi', bpm: 84, root: 48, home: 'india', // rainy-window filter-coffee beats
    progression: [0, 7, 9, 5], chord: [0, 4, 7, 9, 14], swing: 0.2,
    kick:  [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0],
    snare: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1],
    hat:   [1, 0, 1, 1, 1, 0, 1, 0, 1, 0, 1, 1, 1, 0, 1, 0],
    bass:  [0, -1, -1, -1, -1, -1, 2, -1, 0, -1, -1, 1, -1, -1, -1, -1],
    lead:  [-1, 5, -1, 7, -1, -1, 6, -1, 5, -1, -1, 3, -1, 4, -1, -1],
  },
];

/** The station a car is tuned to the first time you get in (r in [0,1)): local ones first. */
export function firstStation(country: 'usa' | 'india', r: number): number {
  const own = STATIONS.flatMap((s, i) => ((s.home ?? 'usa') === country ? [i] : []));
  return own[Math.min(own.length - 1, Math.floor(r * own.length))];
}

/** Seconds per 16th-note step. */
export const stepDuration = (bpm: number) => 60 / bpm / 4;

/** -1 = off. Cycles off → 0 → 1 → … → off. */
export function nextStation(current: number, count = STATIONS.length): number {
  return current + 1 >= count ? -1 : current + 1;
}

/** MIDI note → frequency (Hz). */
export const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

/** Note for a chord-tone index at a global step (bar = floor(step / 16) mod 4). */
export function chordNote(s: Station, step: number, tone: number, octave = 0): number {
  const bar = Math.floor(step / 16) % s.progression.length;
  const len = s.chord.length;
  const oct = Math.floor(tone / len);
  const idx = ((tone % len) + len) % len;
  return s.root + s.progression[bar] + s.chord[idx] + 12 * (oct + octave);
}

/**
 * Steps whose (swung) start time falls in [from, to): the scheduler books them ahead of time.
 * `t0` is when step 0 started. Returns [stepIndex, time] pairs.
 */
export function stepsInWindow(s: Station, t0: number, from: number, to: number): [number, number][] {
  const d = stepDuration(s.bpm);
  const out: [number, number][] = [];
  const first = Math.max(0, Math.floor((from - t0) / d) - 1);
  for (let k = first; ; k++) {
    const t = t0 + k * d + (k % 2 === 1 ? s.swing * d : 0);
    if (t >= to) {
      if (k * d + t0 >= to) break;
      continue;
    }
    if (t >= from) out.push([k, t]);
  }
  return out;
}
