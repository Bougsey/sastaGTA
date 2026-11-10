/**
 * Pure engine-sound model (unit tested). Each vehicle has a "voice" that describes a real
 * engine: cylinders and stroke, idle and redline rpm, and the fixed resonances of its
 * exhaust. The sound is a train of combustion pulses at the firing frequency
 * (rpm / 60 × cylinders / 2 for a four-stroke) pushed through those resonances. Because the
 * resonances stay put while the pulses speed up, different harmonics light up as the revs
 * climb, so an engine changes character instead of just pitching up. (Same idea as
 * pulse-train + resonator engine synthesis in the literature.) AudioSystem builds the
 * Web Audio graph from this.
 */

export interface EngineVoice {
  cylinders: number;
  stroke: 2 | 4;
  idleRpm: number;
  redlineRpm: number;
  gears: number;
  /** fixed exhaust / body resonances: [centre Hz, Q, level] */
  formants: [number, number, number][];
  /** pulse sharpness 0..1: higher = more upper harmonics (raspier) */
  pulse: number;
  /** uneven firing (cross-plane V8 lope, single-pin burble) 0..1 */
  roughness: number;
  /** intake / induction roar level 0..1 */
  intake: number;
  /** overrun pops and crackles when you lift off at high revs, 0..1 */
  crackle: number;
  /** distortion (soft clipping) for exhaust rasp, 0..1 */
  drive: number;
  /** octave-up "scream" layer at high revs, 0..1 */
  scream: number;
  gain: number;
}

const V = (o: Partial<EngineVoice>): EngineVoice => ({
  cylinders: 4, stroke: 4, idleRpm: 800, redlineRpm: 6500, gears: 5,
  formants: [[120, 1.2, 1], [480, 2, 0.7], [1500, 2.5, 0.35]],
  pulse: 0.45, roughness: 0.12, intake: 0.25, crackle: 0, drive: 0.25, scream: 0.1, gain: 0.07, ...o,
});

export const ENGINE_VOICES: Record<string, EngineVoice> = {
  // 2.0 l inline-four
  sedan: V({}),
  // V8 interceptor
  police: V({ cylinders: 8, idleRpm: 700, redlineRpm: 6200, formants: [[95, 1, 1.1], [340, 1.8, 0.8], [1200, 2.5, 0.4]], roughness: 0.3, pulse: 0.5, intake: 0.3 }),
  // straight-six coupé
  sports: V({ cylinders: 6, idleRpm: 900, redlineRpm: 7600, gears: 6, formants: [[170, 1.4, 1], [650, 2.4, 0.85], [2100, 3, 0.45]], pulse: 0.62, intake: 0.35, crackle: 0.4, drive: 0.5, scream: 0.3 }),
  // V12 supercar: very high firing rate, bright and smooth
  super: V({ cylinders: 12, idleRpm: 950, redlineRpm: 8800, gears: 7, formants: [[260, 1.5, 1], [900, 2.5, 0.9], [2800, 3, 0.55]], pulse: 0.75, roughness: 0.04, intake: 0.45, crackle: 0.5, drive: 0.6, scream: 0.55, gain: 0.055 }),
  // cross-plane V8 muscle car: low, lumpy idle, deep resonances
  muscle: V({ cylinders: 8, idleRpm: 650, redlineRpm: 6200, gears: 4, formants: [[80, 1, 1.2], [300, 1.6, 0.9], [1400, 2.5, 0.55]], pulse: 0.45, roughness: 0.6, intake: 0.25, crackle: 0.6, drive: 0.55, scream: 0.15, gain: 0.075 }),
  // diesel van: low revs, sharp knocking pulses (clatter)
  truck: V({ cylinders: 6, idleRpm: 600, redlineRpm: 3000, formants: [[70, 1, 1], [220, 1.5, 0.7], [1800, 2, 0.55]], pulse: 0.9, roughness: 0.2, intake: 0.4, gain: 0.075 }),
  ambulance: V({ cylinders: 8, idleRpm: 650, redlineRpm: 4000, formants: [[75, 1, 1], [240, 1.5, 0.75], [1500, 2, 0.45]], pulse: 0.8, roughness: 0.2, intake: 0.35, gain: 0.075 }),
  firetruck: V({ cylinders: 6, idleRpm: 550, redlineRpm: 2600, gears: 6, formants: [[60, 1, 1.1], [190, 1.4, 0.8], [1600, 2, 0.6]], pulse: 0.92, roughness: 0.25, intake: 0.45, gain: 0.08 }),
  // 600 cc inline-four sport bike: revs to 14k, airbox howl, crackles on the overrun
  bike: V({ cylinders: 4, idleRpm: 1300, redlineRpm: 14000, gears: 6, formants: [[230, 1.4, 1], [1200, 1.8, 1], [3200, 2.5, 0.75]], pulse: 0.75, roughness: 0.08, intake: 0.65, crackle: 0.65, drive: 0.8, scream: 0.7, gain: 0.05 }),
  // India kit. Autorickshaw: a single-cylinder two-stroke putter ("tuk-tuk"): one bang per
  // revolution at 25-90 Hz, harsh harmonics through a ~300 Hz box resonance, very uneven
  auto: V({ cylinders: 1, stroke: 2, idleRpm: 1500, redlineRpm: 5400, gears: 4, formants: [[300, 1.6, 1.1], [850, 2.2, 0.7], [2400, 2.5, 0.35]], pulse: 0.85, roughness: 0.55, intake: 0.15, drive: 0.55, scream: 0, gain: 0.07 }),
  // scooter: small single four-stroke behind a CVT (one long "gear"), a buzzy saw-ish whine
  scooter: V({ cylinders: 1, stroke: 4, idleRpm: 1700, redlineRpm: 8500, gears: 1, formants: [[160, 1.4, 1], [700, 2.2, 0.8], [2600, 2.5, 0.45]], pulse: 0.7, roughness: 0.35, intake: 0.35, drive: 0.4, scream: 0.15, gain: 0.055 }),
  // small hatch / cab: 1.0-1.2 l inline-three and an old 1.1 l four (both mild)
  hatch: V({ cylinders: 3, idleRpm: 850, redlineRpm: 6200, formants: [[140, 1.3, 1], [560, 2.1, 0.75], [1700, 2.5, 0.35]], pulse: 0.5, roughness: 0.22, intake: 0.2, drive: 0.2, scream: 0.05, gain: 0.065 }),
  taxi: V({ cylinders: 4, idleRpm: 750, redlineRpm: 5200, gears: 4, formants: [[110, 1.1, 1], [420, 1.9, 0.7], [1300, 2.4, 0.35]], pulse: 0.5, roughness: 0.2, intake: 0.2, drive: 0.25, scream: 0, gain: 0.07 }),
  // city bus: big low-revving diesel
  bus: V({ cylinders: 6, idleRpm: 550, redlineRpm: 2500, gears: 5, formants: [[55, 1, 1.1], [180, 1.4, 0.8], [1500, 2, 0.5]], pulse: 0.92, roughness: 0.25, intake: 0.45, gain: 0.08 }),
  // outboard motors: two-strokes (fire every revolution), no gearbox
  boat: V({ cylinders: 3, stroke: 2, idleRpm: 800, redlineRpm: 6000, gears: 1, formants: [[150, 1.2, 1], [600, 2, 0.7], [2000, 2.5, 0.5]], pulse: 0.6, roughness: 0.3, intake: 0.2 }),
  policeBoat: V({ cylinders: 4, stroke: 2, idleRpm: 750, redlineRpm: 5800, gears: 1, formants: [[130, 1.2, 1], [520, 2, 0.75], [1800, 2.5, 0.5]], pulse: 0.6, roughness: 0.25, intake: 0.25 }),
};

export function engineVoice(id: string): EngineVoice {
  return ENGINE_VOICES[id] ?? ENGINE_VOICES.sedan;
}

/** Engine speed (rpm) for revs 0..1. */
export function rpmOf(rpm01: number, v: EngineVoice): number {
  return v.idleRpm + (v.redlineRpm - v.idleRpm) * Math.max(0, Math.min(1, rpm01));
}

/** Combustion events per second: a four-stroke fires each cylinder every other revolution. */
export function firingHz(rpm01: number, v: EngineVoice): number {
  return (rpmOf(rpm01, v) / 60) * (v.stroke === 4 ? v.cylinders / 2 : v.cylinders);
}

/**
 * Fourier coefficients of one combustion pulse (for a PeriodicWave): a sharp rise and a
 * decaying ring. Sharper pulses keep more upper harmonics. Index 0 is DC (unused).
 */
export function pulseHarmonics(v: EngineVoice, n = 48): { real: Float32Array; imag: Float32Array } {
  const real = new Float32Array(n + 1);
  const imag = new Float32Array(n + 1);
  const decay = 0.28 - 0.22 * v.pulse; // per-harmonic roll-off
  for (let k = 1; k <= n; k++) {
    const a = Math.exp(-decay * (k - 1)) / Math.sqrt(k);
    // a little phase scatter per harmonic so it isn't a pure sawtooth buzz
    const ph = k * 1.37 + (k % 3) * 0.9;
    real[k] = a * Math.cos(ph);
    imag[k] = a * Math.sin(ph);
  }
  return { real, imag };
}

/** Magnitude response of the voice's resonances at `hz` (sum of band-passes + a dry path). */
export function resonance(v: EngineVoice, hz: number): number {
  let r = 0.18;
  for (const [f0, q, g] of v.formants) {
    const x = (hz / f0 - f0 / hz) * q;
    r += g / Math.sqrt(1 + x * x);
  }
  return r;
}

/**
 * "Brightness" = spectral centroid ÷ fundamental of the pulse train through the
 * resonances. With fixed resonances this moves as the revs change (a pitch-shifted loop
 * would keep it constant): used by tests to prove the engine changes character.
 */
export function brightness(v: EngineVoice, rpm01: number, n = 40): number {
  const f = firingHz(rpm01, v);
  const { real, imag } = pulseHarmonics(v, n);
  let num = 0, den = 0;
  for (let k = 1; k <= n; k++) {
    const a = Math.hypot(real[k], imag[k]) * resonance(v, k * f);
    num += k * a;
    den += a;
  }
  return den > 0 ? num / den : 0;
}

/**
 * Revs (0..1) and gear for a speed. Each gear covers an equal slice of the top speed; the
 * revs climb through the slice and drop back at every upshift. Throttle adds a little
 * (blipping at a standstill); first gear starts from idle.
 */
export function engineRpm(speed: number, topSpeed: number, gears: number, throttle: number): { rpm: number; gear: number } {
  const s = Math.max(0, Math.abs(speed));
  const per = Math.max(1, topSpeed) / Math.max(1, gears);
  const gear = Math.min(gears - 1, Math.floor(s / per));
  const frac = Math.min(1, (s - gear * per) / per);
  // later gears start higher in the rev range (less of a drop per shift)
  const floor = gear === 0 ? 0.08 : 0.35 + 0.05 * gear;
  const rpm = Math.min(1, floor + (1 - floor) * frac * 0.92 + Math.max(0, Math.min(1, throttle)) * 0.08);
  return { rpm, gear };
}

/** Tire screech level 0..1 from slip angle (rad) and speed (m/s). */
export function screechLevel(slipAbs: number, speed: number, drifting: boolean): number {
  if (speed < 4) return 0;
  const s = Math.max(0, slipAbs - 0.12) / 0.5;
  const base = Math.min(1, s) * Math.min(1, (speed - 4) / 10);
  return Math.min(1, drifting ? Math.max(base, 0.45) : base);
}

/**
 * Soft-clipping transfer curve for the distortion stage (exhaust rasp): tanh(k·x)
 * normalised to ±1, harder with more `drive`. `n` samples over x = −1..1.
 */
export function driveCurveData(drive: number, n = 1024): number[] {
  const k = 1 + Math.max(0, Math.min(1, drive)) * 7;
  const norm = Math.tanh(k);
  const out: number[] = new Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    out[i] = Math.tanh(k * x) / norm;
  }
  return out;
}
