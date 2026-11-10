import type * as THREE from 'three';
import type { AudioSystem } from './AudioSystem';

/**
 * Short, quiet synthesized street sounds for the India kit and the strays (Web Audio, no
 * files): barks, meows, moos, rat squeaks, horns (car "peep-peep", scooter beep, a bus's
 * multi-tone horn), a temple bell (inharmonic partials) and a distant two-tone train horn.
 * All go through AudioSystem.synth (positional, budgeted).
 */

/** additive partials with exponential decay */
function partials(a: AudioSystem, pos: THREE.Vector3 | null, gain: number, f0: number, ratios: number[], decay: number, range = 120): void {
  const s = a.synth(pos, gain, range);
  if (!s) return;
  const { ac, out } = s;
  const t = ac.currentTime;
  ratios.forEach((r, i) => {
    const o = ac.createOscillator();
    o.frequency.value = f0 * r;
    const g = ac.createGain();
    const lvl = 1 / (1 + i * 0.8);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(lvl, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + decay / (1 + i * 0.35));
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + decay + 0.05);
  });
}

/** a pitched voice through a band-pass with a pitch contour (barks, meows, moos) */
function voice(a: AudioSystem, pos: THREE.Vector3 | null, gain: number, type: OscillatorType, f: number[], dur: number, bp: number, q: number, range = 70, delay = 0): void {
  const s = a.synth(pos, gain, range);
  if (!s) return;
  const { ac, out } = s;
  const t = ac.currentTime + delay;
  const o = ac.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f[0], t);
  for (let i = 1; i < f.length; i++) o.frequency.exponentialRampToValueAtTime(f[i], t + (dur * i) / (f.length - 1));
  const filt = ac.createBiquadFilter();
  filt.type = 'bandpass';
  filt.frequency.value = bp;
  filt.Q.value = q;
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(1, t + Math.min(0.03, dur * 0.2));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(filt).connect(g).connect(out);
  o.start(t);
  o.stop(t + dur + 0.05);
}

export function bark(a: AudioSystem, pos: THREE.Vector3): void {
  // one or two gruff "wuf"s: a falling saw burst through a throat formant + a noise bite
  const n = Math.random() < 0.5 ? 1 : 2;
  const f = 380 + Math.random() * 180;
  for (let i = 0; i < n; i++) voice(a, pos, 0.22, 'sawtooth', [f * 1.25, f, f * 0.7], 0.13, 900 + Math.random() * 300, 2.5, 70, i * 0.2);
}

export function meow(a: AudioSystem, pos: THREE.Vector3): void {
  const f = 600 + Math.random() * 200;
  voice(a, pos, 0.1, 'triangle', [f * 0.8, f * 1.3, f * 0.9], 0.5, 1400, 1.5, 40);
}

export function moo(a: AudioSystem, pos: THREE.Vector3): void {
  const f = 110 + Math.random() * 25;
  voice(a, pos, 0.25, 'sawtooth', [f * 0.9, f * 1.1, f * 1.05, f * 0.85], 1.4, 420, 1.2, 90);
}

export function squeak(a: AudioSystem, pos: THREE.Vector3): void {
  voice(a, pos, 0.06, 'sine', [3200, 4200, 3500], 0.09, 3800, 4, 25);
}

/** car "peep-peep", scooter beep, or a bus / truck's multi-tone horn */
export function honk(a: AudioSystem, pos: THREE.Vector3, kind: 'car' | 'scooter' | 'bus'): void {
  if (kind === 'scooter') {
    const n = Math.random() < 0.6 ? 2 : 1;
    for (let i = 0; i < n; i++) voice(a, pos, 0.1, 'square', [2400, 2400], 0.09, 2400, 3, 90, i * 0.14);
    return;
  }
  if (kind === 'bus') {
    // musical horn: a short rising run of square-wave notes
    const notes = [392, 494, 587, 494];
    notes.forEach((f, i) => voice(a, pos, 0.12, 'square', [f, f], 0.16, 900, 0.8, 140, i * 0.15));
    return;
  }
  const n = Math.random() < 0.55 ? 2 : 1;
  const f = 380 + Math.random() * 80;
  for (let i = 0; i < n; i++) {
    voice(a, pos, 0.12, 'sawtooth', [f, f], 0.16, 700, 0.9, 110, i * 0.2);
    voice(a, pos, 0.09, 'sawtooth', [f * 1.26, f * 1.26], 0.16, 900, 0.9, 110, i * 0.2);
  }
}

/** temple bell: inharmonic partials (1, 2.0, 2.76, 5.4, 8.9) ringing for a few seconds */
export function templeBell(a: AudioSystem, pos: THREE.Vector3): void {
  partials(a, pos, 0.16, 520 + Math.random() * 60, [1, 2.0, 2.76, 5.4, 8.9], 3.2, 140);
}

/** a distant two-tone electric train horn */
export function trainHorn(a: AudioSystem): void {
  voice(a, null, 0.035, 'sawtooth', [330, 330], 0.9, 600, 0.7, 1);
  voice(a, null, 0.03, 'sawtooth', [415, 415], 0.9, 700, 0.7, 1);
  voice(a, null, 0.035, 'sawtooth', [330, 330], 0.6, 600, 0.7, 1, 1.1);
}
