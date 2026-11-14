/**
 * Street reverb (pure, unit tested in tests/feel.test.ts). Gunshots, blasts and horns get an echo
 * whose strength follows how boxed-in the listener is: a narrow street between tall walls
 * slaps back hard and quick, an open park or the sea barely answers.
 */

/** Horizontal probe ray length (m). */
export const VERB_PROBE = 40;

/**
 * Wet send level from probe-ray hit distances (m, < 0 = no hit within VERB_PROBE).
 * More walls and closer walls = more echo. Range ~0.06 (open) .. 0.6 (alley / room).
 */
export function reverbLevel(hits: readonly number[]): number {
  if (hits.length === 0) return 0.06;
  let s = 0;
  for (const d of hits) if (d >= 0) s += 1 - Math.min(1, d / VERB_PROBE) * 0.6;
  const enclosed = s / hits.length; // 0..1
  return 0.06 + enclosed * 0.54;
}

/**
 * Fill a stereo impulse response: a couple of discrete slap-backs (the facades across the
 * street) then a diffuse tail. `rand` is injectable for tests.
 */
export function fillImpulse(left: Float32Array, right: Float32Array, sampleRate: number, rand: () => number = Math.random): void {
  const n = left.length;
  const decay = 2.6; // tail falls ~23 dB per second of length
  for (let i = 0; i < n; i++) {
    const t = i / sampleRate;
    const env = Math.exp(-t * decay) * Math.min(1, t / 0.02);
    left[i] = (rand() * 2 - 1) * env * 0.5;
    right[i] = (rand() * 2 - 1) * env * 0.5;
  }
  // early reflections (different per ear for width)
  const slaps: [number, number, number][] = [[0.07, 0.9, 0.5], [0.11, 0.5, 0.85], [0.19, 0.45, 0.35], [0.27, 0.25, 0.3]];
  for (const [t, gl, gr] of slaps) {
    const i = Math.floor(t * sampleRate);
    for (let k = 0; k < 90 && i + k < n; k++) {
      const e = 1 - k / 90;
      left[i + k] += (rand() * 2 - 1) * gl * e;
      right[i + k] += (rand() * 2 - 1) * gr * e;
    }
  }
}
