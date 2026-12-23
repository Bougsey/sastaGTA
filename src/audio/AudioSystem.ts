import * as THREE from 'three';
import type { GameContext } from '../core/GameContext';
import { Radio } from './Radio';
import { fillImpulse, reverbLevel, VERB_PROBE } from './reverbLogic';
import { G, groups } from '../core/Physics';
import { firstStation } from './radioLogic';
import { Score } from './Score';
import { moodFor, type Mood } from './scoreLogic';
import { driveCurveData, engineRpm, engineVoice, firingHz, pulseHarmonics, screechLevel } from './engineLogic';

/** Soft-clip curve for the engine's distortion stage (cached per drive amount). */
const curves = new Map<number, Float32Array<ArrayBuffer>>();
function driveCurve(drive: number): Float32Array<ArrayBuffer> {
  const key = Math.round(drive * 100);
  let c = curves.get(key);
  if (!c) {
    c = new Float32Array(driveCurveData(drive, 1024));
    curves.set(key, c);
  }
  return c;
}

/**
 * Fully synthesized audio (Web Audio API), with no asset downloads.
 * One-shots are positional (distance attenuation + stereo pan relative to the camera).
 * Loops: player engine, police siren, rain.
 */
export class AudioSystem {
  private ac: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  /**
   * Player engine: combustion-pulse oscillator (+ a half-order sub for uneven firing) →
   * three fixed exhaust resonances + a dry path → load low-pass → amp (lope / limiter /
   * shift dips) → gain. Intake roar is band-passed noise rising with revs and throttle.
   */
  private engine: {
    osc: OscillatorNode; saw: OscillatorNode; sawGain: GainNode; oct: OscillatorNode; octGain: GainNode;
    sub: OscillatorNode; subGain: GainNode;
    bands: BiquadFilterNode[]; shaper: WaveShaperNode; pre: GainNode;
    filter: BiquadFilterNode; amp: GainNode; gain: GainNode;
    lope: OscillatorNode; lopeDepth: GainNode;
    jitter: OscillatorNode; jitterDepth: GainNode;
    intakeF: BiquadFilterNode; intakeG: GainNode;
    whine: OscillatorNode; whineGain: GainNode;
  } | null = null;
  private lastGear = 0;
  private lastThrottle = 0;
  private crackleT = 0;
  private crackleLeft = 0;
  /** tyre screech (filtered noise loop) and helicopter rotor thump (noise, chopped by an LFO) */
  private screech: { gain: GainNode; filter: BiquadFilterNode } | null = null;
  private rotor: { gain: GainNode; chop: OscillatorNode; filter: BiquadFilterNode } | null = null;
  private voiceId = '';
  private siren: { osc: OscillatorNode; gain: GainNode } | null = null;
  private rain: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
  private budget = 0;
  /** car radio (created with the AudioContext) */
  radio: Radio | null = null;
  /** background score (on foot, or with the radio off) */
  score: Score | null = null;
  /** debug: force a mood (null = follow the game) */
  forceMood: Mood | null = null;
  private lastShot = -100;
  private wasDriving = false;
  /** the player picked a station (or off) themselves: don't auto-tune any more */
  private radioChosen = false;
  /** the car station to restore after leaving a club / pub */
  private carStation: number | null = null;
  private _v = new THREE.Vector3();
  private _r = new THREE.Vector3();

  constructor(private ctx: GameContext) {}

  /** Must be called from a user gesture. */
  unlock(): void {
    if (this.ac) {
      if (this.ac.state === 'suspended') void this.ac.resume();
      return;
    }
    try {
      this.ac = new AudioContext();
    } catch {
      return;
    }
    const ac = this.ac;
    this.master = ac.createGain();
    this.master.gain.value = this.ctx.settings.volume;
    this.master.connect(ac.destination);
    // street reverb: a shared send (level follows how enclosed the listener is) into a
    // procedural impulse response (slap-backs off the facades + a diffuse tail)
    try {
      const ir = ac.createBuffer(2, Math.floor(ac.sampleRate * 1.6), ac.sampleRate);
      fillImpulse(ir.getChannelData(0), ir.getChannelData(1), ac.sampleRate);
      const conv = ac.createConvolver();
      conv.buffer = ir;
      this.verbSend = ac.createGain();
      this.verbSend.gain.value = 0.2;
      this.verbSend.connect(conv).connect(this.master);
    } catch {
      this.verbSend = null;
    }
    // white noise buffer
    const len = ac.sampleRate * 2;
    this.noise = ac.createBuffer(1, len, ac.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    // Engine loop: pulse + detuned saw (+ octave scream) → serial peaking EQ at the exhaust
    // resonances → soft-clip drive → load low-pass → amp → gain. Intake roar, a half-order
    // sub for uneven firing, fast pitch jitter and a turbo whine for nitro ride along.
    {
      const osc = ac.createOscillator();
      osc.frequency.value = 40;
      const saw = ac.createOscillator();
      saw.type = 'sawtooth';
      saw.detune.value = 9;
      const sawGain = ac.createGain();
      sawGain.gain.value = 0.45;
      const oct = ac.createOscillator();
      oct.type = 'sawtooth';
      oct.detune.value = -6;
      const octGain = ac.createGain();
      octGain.gain.value = 0;
      const sub = ac.createOscillator();
      sub.type = 'sine';
      const subGain = ac.createGain();
      subGain.gain.value = 0;
      // combustion roughness: a fast wobble on the pitch (depth set per frame, in Hz)
      const jitter = ac.createOscillator();
      jitter.type = 'triangle';
      jitter.frequency.value = 23;
      const jitterDepth = ac.createGain();
      jitterDepth.gain.value = 0;
      jitter.connect(jitterDepth);
      jitterDepth.connect(osc.frequency);
      jitterDepth.connect(saw.frequency);
      const pre = ac.createGain();
      pre.gain.value = 0.8;
      osc.connect(pre);
      saw.connect(sawGain).connect(pre);
      oct.connect(octGain).connect(pre);
      sub.connect(subGain).connect(pre);
      // exhaust resonances as peaking EQ in series: boost those bands, keep the full sound
      const bands: BiquadFilterNode[] = [];
      let node: AudioNode = pre;
      for (let k = 0; k < 3; k++) {
        const f = ac.createBiquadFilter();
        f.type = 'peaking';
        node.connect(f);
        node = f;
        bands.push(f);
      }
      const shaper = ac.createWaveShaper();
      shaper.oversample = '2x';
      node.connect(shaper);
      const sum = ac.createGain();
      shaper.connect(sum);
      // turbo / nitro whine
      const whine = ac.createOscillator();
      whine.type = 'sine';
      whine.frequency.value = 2400;
      const whineGain = ac.createGain();
      whineGain.gain.value = 0;
      whine.connect(whineGain).connect(sum);
      // intake roar
      const nsrc = ac.createBufferSource();
      nsrc.buffer = this.noise;
      nsrc.loop = true;
      const intakeF = ac.createBiquadFilter();
      intakeF.type = 'bandpass';
      intakeF.Q.value = 1.4;
      const intakeG = ac.createGain();
      intakeG.gain.value = 0;
      nsrc.connect(intakeF).connect(intakeG).connect(sum);
      const filter = ac.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 1200;
      const amp = ac.createGain();
      amp.gain.value = 1;
      const lope = ac.createOscillator();
      lope.frequency.value = 6;
      const lopeDepth = ac.createGain();
      lopeDepth.gain.value = 0;
      lope.connect(lopeDepth).connect(amp.gain);
      const gain = ac.createGain();
      gain.gain.value = 0;
      sum.connect(filter).connect(amp).connect(gain).connect(this.master);
      for (const o of [osc, saw, oct, sub, lope, jitter, whine]) o.start();
      nsrc.start();
      this.engine = { osc, saw, sawGain, oct, octGain, sub, subGain, bands, shaper, pre, filter, amp, gain, lope, lopeDepth, jitter, jitterDepth, intakeF, intakeG, whine, whineGain };
    }

    // tyre screech: band-passed noise
    {
      const src = ac.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const f = ac.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 2300;
      f.Q.value = 4;
      const g = ac.createGain();
      g.gain.value = 0;
      src.connect(f).connect(g).connect(this.master);
      src.start();
      this.screech = { gain: g, filter: f };
    }
    // rotor: low noise, amplitude chopped at the blade rate
    {
      const src = ac.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const f = ac.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 380;
      const chopGain = ac.createGain();
      chopGain.gain.value = 0.5;
      const chop = ac.createOscillator();
      chop.type = 'square';
      chop.frequency.value = 11;
      const depth = ac.createGain();
      depth.gain.value = 0.5;
      chop.connect(depth).connect(chopGain.gain);
      const g = ac.createGain();
      g.gain.value = 0;
      src.connect(f).connect(chopGain).connect(g).connect(this.master);
      src.start();
      chop.start();
      this.rotor = { gain: g, chop, filter: f };
    }

    // Siren loop
    const so = ac.createOscillator();
    so.type = 'triangle';
    const sg = ac.createGain();
    sg.gain.value = 0;
    so.connect(sg).connect(this.master);
    so.start();
    this.siren = { osc: so, gain: sg };

    // Rain loop
    const rs = ac.createBufferSource();
    rs.buffer = this.noise;
    rs.loop = true;
    const rf = ac.createBiquadFilter();
    rf.type = 'highpass';
    rf.frequency.value = 1800;
    const rg = ac.createGain();
    rg.gain.value = 0;
    rs.connect(rf).connect(rg).connect(this.master);
    rs.start();
    this.rain = { src: rs, gain: rg };

    this.radio = new Radio(ac, this.master, this.noise);
    this.score = new Score(ac, this.master, this.noise, this.ctx.theme.id);
    this.score.volume = this.ctx.settings.music;
  }

  /** R while driving: next station. Returns the station name for the HUD. */
  radioNext(): string {
    this.radioChosen = true;
    return this.radio ? this.radio.next() : 'Radio unavailable';
  }

  setVolume(v: number, music = this.ctx.settings.music): void {
    if (this.master) this.master.gain.value = v;
    if (this.score) this.score.volume = music;
  }

  suspend(on: boolean): void {
    if (!this.ac) return;
    if (on) void this.ac.suspend();
    else void this.ac.resume();
  }

  /** returns [gain, pan] for a world position */
  private spatial(pos: THREE.Vector3 | null, range = 80): [number, number] {
    if (!pos) return [1, 0];
    const cam = this.ctx.camera;
    const d = cam.position.distanceTo(pos);
    if (d > range) return [0, 0];
    const g = 1 / (1 + (d / 8) ** 1.6);
    this._v.subVectors(pos, cam.position).normalize();
    this._r.set(1, 0, 0).applyQuaternion(cam.quaternion);
    return [g, Math.max(-1, Math.min(1, this._v.dot(this._r)))];
  }

  private out(gain: number, pan: number): AudioNode | null {
    if (!this.ac || !this.master || gain <= 0.005) return null;
    // cap the number of overlapping one-shots per frame
    if (this.budget > 12) return null;
    this.budget++;
    const g = this.ac.createGain();
    g.gain.value = gain;
    const p = this.ac.createStereoPanner();
    p.pan.value = pan;
    g.connect(p).connect(this.master);
    if (this.wetNow > 0 && this.verbSend) {
      const w = this.ac.createGain();
      w.gain.value = this.wetNow;
      p.connect(w).connect(this.verbSend);
    }
    return g;
  }

  /** reverb send for the one-shots being made right now (loud ones only: shots, blasts, horns) */
  private wetNow = 0;
  private verbSend: GainNode | null = null;
  private verbTimer = 0;
  private verbHits: number[] = [-1, -1, -1, -1, -1, -1];

  /** Re-probe the surroundings a few times a second and ease the reverb level to match. */
  private updateReverb(): void {
    if (!this.verbSend || !this.ac) return;
    const now = this.ac.currentTime;
    if (now < this.verbTimer) return;
    this.verbTimer = now + 0.3;
    const c = this.ctx.camera.position;
    const ph = this.ctx.physics;
    const n = this.verbHits.length;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      this.verbHits[i] = ph.castRay(c.x, Math.max(1.5, c.y), c.z, Math.sin(a), 0, Math.cos(a), VERB_PROBE, groups(G.ALL, G.STATIC));
    }
    this.verbSend.gain.setTargetAtTime(reverbLevel(this.verbHits), now, 0.4);
  }

  private noiseBurst(pos: THREE.Vector3 | null, opts: { gain: number; dur: number; type: BiquadFilterType; freq: number; q?: number; range?: number; sweepTo?: number }): void {
    if (!this.ac || !this.noise) return;
    const [g, pan] = this.spatial(pos, opts.range);
    const out = this.out(g * opts.gain, pan);
    if (!out) return;
    const ac = this.ac;
    const t = ac.currentTime;
    const src = ac.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ac.createBiquadFilter();
    f.type = opts.type;
    f.frequency.setValueAtTime(opts.freq, t);
    if (opts.sweepTo) f.frequency.exponentialRampToValueAtTime(opts.sweepTo, t + opts.dur);
    f.Q.value = opts.q ?? 1;
    const env = ac.createGain();
    env.gain.setValueAtTime(1, t);
    env.gain.exponentialRampToValueAtTime(0.001, t + opts.dur);
    src.connect(f).connect(env).connect(out);
    src.start(t, Math.random(), opts.dur + 0.05);
  }

  private tone(pos: THREE.Vector3 | null, freq: number, dur: number, gain: number, type: OscillatorType = 'sine', toFreq?: number): void {
    if (!this.ac) return;
    const [g, pan] = this.spatial(pos);
    const out = this.out(g * gain, pan);
    if (!out) return;
    const t = this.ac.currentTime;
    const o = this.ac.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (toFreq) o.frequency.exponentialRampToValueAtTime(toFreq, t + dur);
    const env = this.ac.createGain();
    env.gain.setValueAtTime(1, t);
    env.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(env).connect(out);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  /**
   * Low-level access for content kits (audio/ambientSounds.ts): a positional output node for a
   * one-shot at `pos` (scaled by `gain`), or null when silent / out of range / over budget.
   */
  synth(pos: THREE.Vector3 | null, gain: number, range = 80): { ac: AudioContext; out: AudioNode; noise: AudioBuffer } | null {
    if (!this.ac || !this.noise) return null;
    const [g, pan] = this.spatial(pos, range);
    const out = this.out(g * gain, pan);
    return out ? { ac: this.ac, out, noise: this.noise } : null;
  }

  gunshot(pos: THREE.Vector3, weapon: string, byPlayer: boolean): void {
    if (this.ac) this.lastShot = this.ac.currentTime; // the score tightens up
    this.wetNow = weapon === 'smg' ? 0.6 : 1;
    this.gunshotDry(pos, weapon, byPlayer);
    this.wetNow = 0;
  }

  private gunshotDry(pos: THREE.Vector3, weapon: string, byPlayer: boolean): void {
    if (weapon === 'shotgun') {
      this.noiseBurst(pos, { gain: byPlayer ? 1.15 : 0.9, dur: 0.42, type: 'lowpass', freq: 2600, sweepTo: 160, range: 190 });
      this.tone(pos, 75, 0.25, 0.8, 'square', 30);
      return;
    }
    if (weapon === 'rpg') {
      this.noiseBurst(pos, { gain: byPlayer ? 1.1 : 0.9, dur: 0.9, type: 'bandpass', freq: 900, sweepTo: 260, range: 220 });
      this.tone(pos, 55, 0.4, 0.9, 'sawtooth', 30);
      return;
    }
    if (weapon === 'sniper') {
      this.noiseBurst(pos, { gain: byPlayer ? 1.25 : 1, dur: 0.5, type: 'lowpass', freq: 7000, sweepTo: 200, range: 320 });
      this.tone(pos, 95, 0.3, 0.9, 'square', 28);
      return;
    }
    if (weapon === 'smg') {
      this.noiseBurst(pos, { gain: byPlayer ? 0.7 : 0.55, dur: 0.11, type: 'lowpass', freq: 6200, sweepTo: 420, range: 140 });
      this.tone(pos, 170, 0.07, 0.35, 'square', 60);
      return;
    }
    const rifle = weapon === 'rifle';
    this.noiseBurst(pos, { gain: byPlayer ? 0.9 : 0.7, dur: rifle ? 0.16 : 0.22, type: 'lowpass', freq: rifle ? 5200 : 3800, sweepTo: 300, range: 160 });
    this.tone(pos, rifle ? 140 : 110, 0.12, 0.5, 'square', 40);
  }
  explosion(pos: THREE.Vector3): void {
    this.wetNow = 1.2;
    this.noiseBurst(pos, { gain: 1.4, dur: 1.6, type: 'lowpass', freq: 1400, sweepTo: 60, range: 300 });
    this.tone(pos, 70, 0.9, 1, 'sine', 25);
    this.wetNow = 0;
  }
  /** thunder: a long low rumble (not positional) */
  thunder(gain: number): void {
    this.noiseBurst(null, { gain: 1.1 * gain, dur: 3.2, type: 'lowpass', freq: 320, sweepTo: 60 });
    this.noiseBurst(null, { gain: 0.6 * gain, dur: 0.5, type: 'lowpass', freq: 900, sweepTo: 200 });
  }
  /** a firework: the launch whistle, or the burst (a deep pop + crackle) */
  firework(pos: THREE.Vector3, burst: boolean): void {
    if (!burst) {
      this.tone(pos, 900, 0.9, 0.06, 'sine', 2400);
      return;
    }
    this.noiseBurst(pos, { gain: 0.9, dur: 0.7, type: 'lowpass', freq: 900, sweepTo: 80, range: 420 });
    this.noiseBurst(pos, { gain: 0.25, dur: 0.9, type: 'highpass', freq: 3000, range: 420 });
  }
  impact(pos: THREE.Vector3, strength: number): void {
    this.noiseBurst(pos, { gain: 0.3 + strength * 0.7, dur: 0.18 + strength * 0.2, type: 'lowpass', freq: 700, sweepTo: 120 });
    this.tone(pos, 90, 0.15, strength * 0.6, 'triangle', 50);
  }
  ricochet(pos: THREE.Vector3, metal: boolean): void {
    if (metal) this.tone(pos, 1800 + Math.random() * 800, 0.12, 0.15, 'sine', 900);
    else this.noiseBurst(pos, { gain: 0.15, dur: 0.06, type: 'bandpass', freq: 2500, q: 2 });
  }
  footstep(pos: THREE.Vector3, run: boolean): void {
    this.noiseBurst(pos, { gain: run ? 0.12 : 0.07, dur: 0.05, type: 'bandpass', freq: 900, q: 1.5, range: 20 });
  }
  /** A hydrant bursting, or something hitting the water: a hissy splash (+ a thump when big). */
  splash(pos: THREE.Vector3, strength = 1): void {
    this.noiseBurst(pos, { gain: 0.7 * strength, dur: 0.9, type: 'highpass', freq: 1800, sweepTo: 900, range: 60 });
    if (strength > 0.6) this.noiseBurst(pos, { gain: 0.5 * strength, dur: 0.5, type: 'lowpass', freq: 400, sweepTo: 120, range: 80 });
  }

  /** A car window shattering: a bright crunch and a tinkle of falling glass. */
  glass(pos: THREE.Vector3): void {
    this.noiseBurst(pos, { gain: 0.35, dur: 0.18, type: 'highpass', freq: 3500, range: 50 });
    this.tone(pos, 3200 + Math.random() * 900, 0.15, 0.06, 'sine', 2600);
    this.tone(pos, 4400 + Math.random() * 900, 0.2, 0.05, 'sine', 3800);
  }

  door(pos: THREE.Vector3): void {
    this.tone(pos, 220, 0.08, 0.25, 'square', 120);
    this.noiseBurst(pos, { gain: 0.15, dur: 0.1, type: 'lowpass', freq: 900 });
  }
  horn(pos: THREE.Vector3): void {
    this.wetNow = 0.5;
    this.tone(pos, 392, 0.4, 0.25, 'sawtooth');
    this.tone(pos, 494, 0.4, 0.2, 'sawtooth');
    this.wetNow = 0;
  }
  reload(): void {
    this.tone(null, 600, 0.05, 0.15, 'square', 300);
    setTimeout(() => this.tone(null, 900, 0.05, 0.15, 'square', 500), 160);
  }
  dryFire(): void {
    this.tone(null, 1200, 0.03, 0.12, 'square');
  }
  click(): void {
    this.tone(null, 800, 0.04, 0.1, 'square');
  }
  grunt(pos: THREE.Vector3, death: boolean): void {
    this.tone(pos, death ? 180 : 230, death ? 0.35 : 0.15, 0.25, 'sawtooth', death ? 70 : 150);
  }
  nitro(pos: THREE.Vector3): void {
    this.noiseBurst(pos, { gain: 0.7, dur: 0.9, type: 'bandpass', freq: 900, q: 0.8, sweepTo: 2400 });
    this.tone(pos, 90, 0.6, 0.3, 'sawtooth', 160);
  }

  /** a shop's burglar alarm ringing for a few seconds */
  alarm(pos: THREE.Vector3): void {
    const s = this.synth(pos, 0.5, 130);
    if (!s) return;
    const t = s.ac.currentTime, o = s.ac.createOscillator(), g = s.ac.createGain();
    o.type = 'square';
    for (let k = 0; k < 28; k++) o.frequency.setValueAtTime(k % 2 ? 1480 : 1170, t + k * 0.22);
    g.gain.setValueAtTime(0.12, t);
    g.gain.setValueAtTime(0.12, t + 5.4);
    g.gain.linearRampToValueAtTime(0, t + 6.1);
    o.connect(g).connect(s.out);
    o.start(t);
    o.stop(t + 6.2);
  }

  pickup(kind: 'cash' | 'health' | 'ammo' | 'coin'): void {
    if (kind === 'coin') {
      this.tone(null, 988, 0.07, 0.11, 'square');
      this.tone(null, 1319, 0.16, 0.1, 'square');
    } else if (kind === 'cash') {
      this.tone(null, 1320, 0.06, 0.12, 'square');
      this.tone(null, 1760, 0.12, 0.1, 'square');
    } else if (kind === 'health') this.tone(null, 660, 0.25, 0.15, 'sine', 990);
    else this.tone(null, 300, 0.08, 0.2, 'square', 200);
  }

  /**
   * A ped talking: a few voiced "syllables" (a buzzy oscillator through a moving formant
   * filter) around `pitch` Hz. Not words, just the murmur of a voice.
   */
  murmur(pos: THREE.Vector3, pitch: number, syllables: number, urgent = false): void {
    if (!this.ac) return;
    const [g, pan] = this.spatial(pos, 40);
    const out = this.out(g * (urgent ? 0.32 : 0.2), pan);
    if (!out) return;
    const ac = this.ac;
    const t0 = ac.currentTime + 0.02;
    const step = urgent ? 0.085 : 0.11;
    const o = ac.createOscillator();
    o.type = 'sawtooth';
    const f = ac.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 4;
    const env = ac.createGain();
    env.gain.setValueAtTime(0, t0);
    for (let k = 0; k < syllables; k++) {
      const t = t0 + k * step;
      const p = pitch * (0.88 + Math.random() * 0.3) * (urgent ? 1.2 : 1);
      o.frequency.setValueAtTime(p, t);
      o.frequency.linearRampToValueAtTime(p * (k === syllables - 1 ? 0.85 : 1.05), t + step * 0.8);
      f.frequency.setValueAtTime(500 + Math.random() * 1400, t);
      env.gain.linearRampToValueAtTime(1, t + step * 0.25);
      env.gain.linearRampToValueAtTime(0.15, t + step * 0.85);
    }
    const end = t0 + syllables * step;
    env.gain.linearRampToValueAtTime(0, end + 0.04);
    o.connect(f).connect(env).connect(out);
    o.start(t0);
    o.stop(end + 0.08);
  }

  hitmarker(): void {
    this.tone(null, 1500, 0.04, 0.12, 'sine');
  }

  /** Melee swing: an airy whoosh (a thinner, higher one for a blade). */
  whoosh(pos: THREE.Vector3 | null, blade: boolean): void {
    this.noiseBurst(pos, { gain: blade ? 0.22 : 0.16, dur: blade ? 0.16 : 0.2, type: 'bandpass', freq: blade ? 2400 : 900, q: blade ? 3 : 1.2, sweepTo: blade ? 5200 : 1800, range: 25 });
  }

  /** A round snapping past close by: a sharp supersonic crack and a falling zip. */
  whiz(pos: THREE.Vector3, closeness: number): void {
    const k = 0.4 + 0.6 * Math.max(0, Math.min(1, closeness));
    this.noiseBurst(pos, { gain: 0.5 * k, dur: 0.035, type: 'highpass', freq: 4500, range: 12 });
    this.noiseBurst(pos, { gain: 0.35 * k, dur: 0.16, type: 'bandpass', freq: 5200, q: 4, sweepTo: 1400, range: 12 });
  }

  /** A car rushing past inches away (near miss): a doppler-ish air swoosh, high to low. */
  passBy(): void {
    this.noiseBurst(null, { gain: 0.28, dur: 0.45, type: 'bandpass', freq: 2200, q: 1.4, sweepTo: 500, range: 30 });
  }

  /** A punch landing (heavy = combo finisher), or a knife cut. */
  punch(pos: THREE.Vector3, heavy: boolean, blade = false): void {
    if (blade) {
      this.noiseBurst(pos, { gain: 0.35, dur: 0.09, type: 'highpass', freq: 3000, sweepTo: 1200, range: 30 });
      this.noiseBurst(pos, { gain: 0.3, dur: 0.12, type: 'lowpass', freq: 600, sweepTo: 150, range: 30 });
      return;
    }
    this.noiseBurst(pos, { gain: heavy ? 0.75 : 0.5, dur: heavy ? 0.16 : 0.1, type: 'lowpass', freq: heavy ? 900 : 1300, sweepTo: 90, range: 35 });
    this.tone(pos, heavy ? 95 : 130, heavy ? 0.14 : 0.08, heavy ? 0.45 : 0.3, 'sine', 50);
  }

  /** Per-frame: engine/siren/rain loops. */
  update(): void {
    this.budget = 0;
    this.updateReverb();
    if (!this.ac || !this.engine || !this.siren || !this.rain) return;
    const ctx = this.ctx;
    const t = this.ac.currentTime;
    const v = ctx.player.inVehicle ? ctx.player.vehicle : null;
    const car = v && !v.exploded && !v.cfg.heli ? v : null;
    if (car) {
      const e = this.engine;
      const vid = car.cfg.body.style === 'police' ? 'police' : car.cfg.id;
      const voice = engineVoice(vid);
      if (this.voiceId !== vid) {
        this.voiceId = vid;
        const h = pulseHarmonics(voice, 48);
        e.osc.setPeriodicWave(this.ac.createPeriodicWave(h.real, h.imag, { disableNormalization: false }));
        voice.formants.forEach(([f0, q, g], k) => {
          e.bands[k].frequency.setValueAtTime(f0, t);
          e.bands[k].Q.setValueAtTime(q, t);
          e.bands[k].gain.setValueAtTime(3 + g * 8, t); // dB
        });
        e.shaper.curve = driveCurve(voice.drive);
        this.lastGear = 0;
      }
      const thr = car.controls.throttle;
      const boost = car.boost ? 1 : 0;
      const { rpm, gear } = engineRpm(car.speed, car.cfg.maxSpeed * (car.boost ? 1.2 : 1), voice.gears, thr);
      const fire = firingHz(rpm, voice);
      e.osc.frequency.setTargetAtTime(fire, t, 0.035);
      e.saw.frequency.setTargetAtTime(fire, t, 0.035);
      e.oct.frequency.setTargetAtTime(fire * 2, t, 0.035);
      // the scream opens up in the top third of the rev range (fully on nitro)
      const screamAmt = voice.scream * Math.max(0, (rpm - 0.55) / 0.45) * (0.5 + 0.5 * thr) + boost * voice.scream * 0.5;
      e.octGain.gain.setTargetAtTime(Math.min(0.8, screamAmt * 0.6), t, 0.08);
      e.sawGain.gain.setTargetAtTime(0.3 + voice.drive * 0.35, t, 0.1);
      e.jitterDepth.gain.setTargetAtTime(fire * (0.004 + voice.roughness * 0.01), t, 0.05);
      // drive harder on load and on nitro
      e.pre.gain.setTargetAtTime(0.55 + 0.45 * thr + boost * 0.6, t, 0.06);
      e.whine.frequency.setTargetAtTime(1800 + rpm * 2600, t, 0.06);
      e.whineGain.gain.setTargetAtTime(boost * 0.04 + rpm * thr * voice.scream * 0.006, t, 0.1);
      // half-order component: the uneven "lope" of a cross-plane V8 / single-pin burble
      e.sub.frequency.setTargetAtTime(fire / 2, t, 0.035);
      e.subGain.gain.setTargetAtTime(voice.roughness * 0.5 * (1 - 0.6 * rpm), t, 0.1);
      e.lope.frequency.setTargetAtTime(fire / Math.max(2, voice.cylinders), t, 0.05);
      e.lopeDepth.gain.setTargetAtTime(voice.roughness * 0.45 * (1 - rpm), t, 0.1);
      // load: on throttle the engine opens up (brighter); off throttle it's muffled
      e.filter.frequency.setTargetAtTime(500 + rpm * 3800 * (0.35 + 0.65 * thr) + voice.pulse * 600, t, 0.08);
      // intake roar rises with revs and throttle (the bike's airbox howl)
      e.intakeF.frequency.setTargetAtTime(700 + rpm * 2600, t, 0.08);
      e.intakeG.gain.setTargetAtTime(voice.intake * (0.15 + 0.85 * rpm) * (0.3 + 0.7 * thr) * 0.5, t, 0.08);
      // rev limiter: bouncing off the redline at full throttle
      const limiter = rpm > 0.97 && thr > 0.9 ? (Math.floor(t * 16) % 2 ? 0.35 : 1) : 1;
      e.gain.gain.setTargetAtTime(voice.gain * (0.55 + 0.45 * thr) * (0.7 + 0.6 * rpm) * limiter, t, limiter < 1 ? 0.005 : 0.08);
      // upshift: a quick dip in the sound as the clutch goes in
      if (gear > this.lastGear && thr > 0.3) {
        e.amp.gain.cancelScheduledValues(t);
        e.amp.gain.setValueAtTime(1, t);
        e.amp.gain.linearRampToValueAtTime(0.35, t + 0.05);
        e.amp.gain.linearRampToValueAtTime(1, t + 0.16);
      }
      this.lastGear = gear;
      // overrun: lifting off at high revs pops and crackles for a moment
      if (this.lastThrottle > 0.6 && thr < 0.1 && rpm > 0.45 && voice.crackle > 0) this.crackleLeft = 0.5 + rpm * 0.6;
      this.lastThrottle = thr;
      if (this.crackleLeft > 0) {
        const dtA = 1 / 60;
        this.crackleLeft -= dtA;
        this.crackleT -= dtA;
        if (this.crackleT <= 0 && thr < 0.1) {
          this.crackleT = 0.03 + Math.random() * 0.12;
          if (Math.random() < voice.crackle) this.noiseBurst(null, { gain: 0.2 + Math.random() * 0.25, dur: 0.035 + Math.random() * 0.04, type: 'lowpass', freq: 900 + Math.random() * 1600 });
        }
      }
      if (car.cfg.boat) {
        // boats: the same noise loop, low-passed, is the hull rushing through the water
        const w = car.afloat ? Math.min(1, Math.abs(car.speed) / car.cfg.boat.maxSpeed + Math.abs(car.slip) * 0.8) : 0;
        this.screech!.gain.gain.setTargetAtTime(w * 0.07, t, 0.15);
        this.screech!.filter.frequency.setTargetAtTime(500 + w * 700, t, 0.2);
      } else {
        const sc = Math.max(screechLevel(Math.abs(car.slip), Math.abs(car.speed), car.drifting) * (car.wheelsInContact >= 2 ? 1 : 0), car.cfg.bike ? car.skidLevel : 0);
        this.screech!.gain.gain.setTargetAtTime(sc * 0.09, t, 0.06);
        this.screech!.filter.frequency.setTargetAtTime(1800 + sc * 900, t, 0.1);
      }
    } else {
      this.engine.gain.gain.setTargetAtTime(0, t, 0.15);
      this.screech!.gain.gain.setTargetAtTime(0, t, 0.1);
    }
    // rotor thump: your own helicopter, or the loudest one around (police helicopter overhead)
    let rotorVol = 0, rotorRate = 11;
    const cam = ctx.camera.position;
    for (const h of ctx.vehicles.list) {
      if (!h.cfg.heli || h.rotor < 0.05) continue;
      const own = h === v;
      const vol = (own ? 0.16 : 0.22 / (1 + h.position.distanceTo(cam) / 30)) * h.rotor;
      if (vol > rotorVol) {
        rotorVol = vol;
        rotorRate = 4 + h.rotor * 9;
      }
    }
    this.rotor!.gain.gain.setTargetAtTime(rotorVol, t, 0.15);
    this.rotor!.chop.frequency.setTargetAtTime(rotorRate, t, 0.2);

    // siren from the nearest police car with lights on
    let nearest = Infinity;
    for (const pc of ctx.police.cars) if (pc.sirenOn) nearest = Math.min(nearest, pc.position.distanceTo(ctx.camera.position));
    // ambulances and fire engines on a call
    for (const u of ctx.emergency.units) if (u.v.sirenOn) nearest = Math.min(nearest, u.v.position.distanceTo(ctx.camera.position));
    if (nearest < 150) {
      const wail = 650 + Math.sin(t * 3.2) * 250;
      this.siren.osc.frequency.setTargetAtTime(wail, t, 0.02);
      this.siren.gain.gain.setTargetAtTime(0.09 / (1 + nearest / 25), t, 0.1);
    } else this.siren.gain.gain.setTargetAtTime(0, t, 0.2);

    // radio: tune to a random station the first time you get in a car (until you pick one)
    const driving = ctx.player.mode === 'driving';
    // inside a club / pub the venue's music plays (the car's station comes back after)
    const venue = ctx.nightlife?.musicStation ?? -1;
    if (this.radio && venue >= 0) {
      if (this.radio.station !== venue) {
        if (this.carStation === null) this.carStation = this.radio.station;
        this.radio.setStation(venue);
      }
      this.radio.update(!ctx.paused);
    } else if (this.radio) {
      if (this.carStation !== null) {
        this.radio.setStation(this.carStation);
        this.carStation = null;
      }
      if (driving && !this.wasDriving) {
        if (!this.radioChosen && this.radio.station < 0) this.radio.setStation(firstStation(ctx.theme.country, Math.random()));
        if (this.radio.station >= 0) ctx.bus.emit('toast', { text: `Radio: ${this.radio.name}  (R to change)`, kind: 'info' });
      }
      this.radio.update(driving && !ctx.paused);
    }
    this.wasDriving = driving;
    // the score: whenever no radio or venue is playing; it ducks while someone is speaking
    const radioOn = venue >= 0 || (driving && (this.radio?.station ?? -1) >= 0);
    const talking = typeof speechSynthesis !== 'undefined' && speechSynthesis.speaking;
    this.score?.update(!radioOn && !ctx.paused, this.forceMood ?? moodFor(ctx.wanted.stars, t - this.lastShot), talking ? 1 : 0);

    const rainG = ctx.interiors.inside ? 0 : ctx.env.rain * 0.08;
    this.rain.gain.gain.setTargetAtTime(rainG, t, 0.3);
  }

  dispose(): void {
    this.radio?.dispose();
    this.score?.dispose();
    void this.ac?.close();
    this.ac = null;
  }
}
