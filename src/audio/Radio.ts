import { chordNote, mtof, nextStation, STATIONS, stepDuration, stepsInWindow, type Station } from './radioLogic';

const LOOKAHEAD = 0.2; // seconds of notes booked ahead

/**
 * Car radio: synthesises the current station live (drums, bass, chords, lead) with a small
 * look-ahead scheduler. Plays only while you're driving; switching stations restarts the loop.
 */
export class Radio {
  station = -1;
  private out: GainNode;
  private filter: BiquadFilterNode;
  private t0 = 0;
  private scheduledTo = 0;
  private playing = false;

  constructor(private ac: AudioContext, dest: AudioNode, private noise: AudioBuffer) {
    this.filter = ac.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.frequency.value = 9000;
    this.out = ac.createGain();
    this.out.gain.value = 0;
    this.filter.connect(this.out).connect(dest);
  }

  get name(): string {
    return this.station < 0 ? 'Radio off' : STATIONS[this.station].name;
  }

  /** Next station (off → stations → off). Returns the new station's name. */
  next(): string {
    this.station = nextStation(this.station);
    this.restart();
    return this.name;
  }

  setStation(i: number): void {
    this.station = i;
    this.restart();
  }

  /** per-station loudness trim (the mellow lo-fi mix needs a lift) */
  private level(): number {
    return this.station >= 0 && STATIONS[this.station].style === 'lofi' ? 0.75 : 0.32;
  }

  private restart(): void {
    if (this.playing) this.out.gain.setTargetAtTime(this.level(), this.ac.currentTime, 0.2);
    const t = this.ac.currentTime + 0.05;
    this.t0 = t;
    this.scheduledTo = t;
  }

  /** Per frame. `on` = the player is in a car (radio audible). */
  update(on: boolean): void {
    const ac = this.ac;
    const t = ac.currentTime;
    const audible = on && this.station >= 0;
    if (audible !== this.playing) {
      this.playing = audible;
      this.out.gain.setTargetAtTime(audible ? this.level() : 0, t, audible ? 0.3 : 0.08);
      if (audible) this.restart();
    }
    if (!audible) return;
    const s = STATIONS[this.station];
    // muffle slightly at speed? keep it simple: lo-fi gets its warm low-pass
    this.filter.frequency.setTargetAtTime(s.style === 'lofi' ? 2600 : 9000, t, 0.2);
    const to = t + LOOKAHEAD;
    if (this.scheduledTo < t) this.scheduledTo = t; // tab was throttled: skip, don't burst
    for (const [k, at] of stepsInWindow(s, this.t0, this.scheduledTo, to)) this.playStep(s, k, at);
    this.scheduledTo = to;
  }

  private playStep(s: Station, k: number, at: number): void {
    const i = k % 16;
    const d = stepDuration(s.bpm);
    if (s.kick[i]) this.kick(at, s.style === 'techno' ? 1 : 0.8);
    if (s.snare[i]) this.snare(at, s.style === 'lofi' ? 0.35 : 0.5);
    if (s.hat[i]) this.hat(at, s.style === 'lofi' ? 0.12 : 0.16, s.style === 'techno' && i % 4 === 2);
    if (s.bass[i] >= 0) {
      const n = chordNote(s, k, s.bass[i], -1);
      this.tone(at, mtof(n), d * (s.style === 'techno' ? 0.9 : 1.8), s.style === 'techno' ? 'sawtooth' : 'triangle', s.style === 'lofi' ? 0.3 : 0.28,
        s.style === 'techno' ? 300 + 1600 * (0.5 + 0.5 * Math.sin(k * 0.19)) : 900);
    }
    if (s.lead[i] >= 0) {
      const n = chordNote(s, k, s.lead[i], s.style === 'lofi' ? 0 : 1);
      this.tone(at, mtof(n), d * (s.style === 'lofi' ? 3 : 1.6), s.style === 'synthwave' ? 'square' : s.style === 'lofi' ? 'sine' : 'sawtooth', s.style === 'lofi' ? 0.12 : 0.07, 3200);
    }
    // pads: a chord on each bar's downbeat
    if (i === 0) {
      for (let c = 0; c < Math.min(4, s.chord.length); c++) {
        const n = chordNote(s, k, c, 0);
        this.tone(at, mtof(n), d * 15, s.style === 'lofi' ? 'triangle' : 'sawtooth', s.style === 'techno' ? 0.015 : 0.03, s.style === 'lofi' ? 1400 : 1800, 0.25);
      }
    }
  }

  private tone(at: number, f: number, dur: number, type: OscillatorType, vol: number, cutoff: number, attack = 0.005): void {
    const ac = this.ac;
    const o = ac.createOscillator();
    o.type = type;
    o.frequency.value = f;
    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = cutoff;
    const g = ac.createGain();
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(vol, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0008, at + Math.max(attack + 0.02, dur));
    o.connect(lp).connect(g).connect(this.filter);
    o.start(at);
    o.stop(at + dur + 0.05);
  }

  private kick(at: number, vol: number): void {
    const ac = this.ac;
    const o = ac.createOscillator();
    o.frequency.setValueAtTime(140, at);
    o.frequency.exponentialRampToValueAtTime(42, at + 0.12);
    const g = ac.createGain();
    g.gain.setValueAtTime(vol, at);
    g.gain.exponentialRampToValueAtTime(0.001, at + 0.28);
    o.connect(g).connect(this.filter);
    o.start(at);
    o.stop(at + 0.3);
  }

  private noiseHit(at: number, vol: number, dur: number, type: BiquadFilterType, freq: number): void {
    const ac = this.ac;
    const src = ac.createBufferSource();
    src.buffer = this.noise;
    const f = ac.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    const g = ac.createGain();
    g.gain.setValueAtTime(vol, at);
    g.gain.exponentialRampToValueAtTime(0.001, at + dur);
    src.connect(f).connect(g).connect(this.filter);
    src.start(at, Math.random() * 1.5);
    src.stop(at + dur + 0.02);
  }

  private snare(at: number, vol: number): void {
    this.noiseHit(at, vol, 0.16, 'bandpass', 1800);
    const o = this.ac.createOscillator();
    o.frequency.value = 190;
    const g = this.ac.createGain();
    g.gain.setValueAtTime(vol * 0.5, at);
    g.gain.exponentialRampToValueAtTime(0.001, at + 0.1);
    o.connect(g).connect(this.filter);
    o.start(at);
    o.stop(at + 0.12);
  }

  private hat(at: number, vol: number, open: boolean): void {
    this.noiseHit(at, vol, open ? 0.18 : 0.04, 'highpass', 7000);
  }

  dispose(): void {
    this.out.disconnect();
  }
}
