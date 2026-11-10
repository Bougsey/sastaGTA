/**
 * Title-screen theme: an original, gentle lo-fi loop, composed here as note data and
 * synthesized live with Web Audio (no audio files, no downloads). 82 BPM in A minor:
 * soft pad chords (Am9, Fmaj7, Cmaj7, G6), a warm bass, a plucked arpeggio and a few bell
 * notes on top, through a soft echo. Loops every 8 bars (~23 s). Quiet by design.
 */

export type ThemeVoice = 'pad' | 'bass' | 'pluck' | 'bell';

export interface ThemeEvent {
  /** start and length in beats */
  t: number;
  dur: number;
  midi: number;
  voice: ThemeVoice;
  vel: number;
}

export const THEME_BPM = 82;
export const THEME_BARS = 8;
export const THEME_BEATS = THEME_BARS * 4;

/** chord per 2 bars: [root midi for the bass, chord tones for pad / arpeggio] */
const CHORDS: [number, number[]][] = [
  [45, [57, 60, 64, 67, 71]], // Am9  (A C E G B)
  [41, [57, 60, 64, 65, 69]], // Fmaj7 (F A C E) voiced around A3
  [48, [55, 60, 64, 67, 71]], // Cmaj7 (C E G B)
  [43, [55, 59, 62, 64, 67]], // G6   (G B D E)
];

/** a short, singable bell phrase (A minor pentatonic), [beat in the 8 bars, midi, length] */
const BELLS: [number, number, number][] = [
  [2, 76, 1.5], [4, 79, 1], [5.5, 76, 2.5],
  [10, 74, 1.5], [12, 72, 3],
  [18, 76, 1.5], [20, 79, 1], [21.5, 81, 2.5],
  [26, 79, 1.5], [28, 76, 1], [29.5, 74, 2.5],
];

/** The whole loop as note events, sorted by start time. */
export function themeEvents(): ThemeEvent[] {
  const ev: ThemeEvent[] = [];
  CHORDS.forEach(([root, tones], i) => {
    const t0 = i * 8;
    // pad: the chord held across both bars
    for (const m of tones.slice(0, 4)) ev.push({ t: t0, dur: 8, midi: m, voice: 'pad', vel: 0.5 });
    // bass: root on 1 and the fifth on 3, each bar
    for (let bar = 0; bar < 2; bar++) {
      ev.push({ t: t0 + bar * 4, dur: 2, midi: root, voice: 'bass', vel: 0.8 });
      ev.push({ t: t0 + bar * 4 + 2, dur: 1.5, midi: root + 7, voice: 'bass', vel: 0.55 });
    }
    // arpeggio: eighth notes up and down the chord, softer on the off-beats
    const order = [0, 2, 4, 3, 1, 3, 2, 4];
    for (let k = 0; k < 16; k++) {
      const m = tones[order[k % order.length]] + 12;
      ev.push({ t: t0 + k * 0.5, dur: 0.45, midi: m, voice: 'pluck', vel: k % 2 ? 0.35 : 0.55 });
    }
  });
  for (const [t, midi, dur] of BELLS) ev.push({ t, dur, midi, voice: 'bell', vel: 0.45 });
  return ev.sort((a, b) => a.t - b.t);
}

export const midiHz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

/** Pitch classes of A natural minor (all the theme's notes belong to it). */
export const A_MINOR = new Set([9, 11, 0, 2, 4, 5, 7]);

/**
 * Plays the theme: a look-ahead scheduler queues the next notes a second ahead so timing
 * stays steady. `start` must follow a user gesture (browser autoplay rules).
 */
export class TitleMusic {
  private ac: AudioContext | null = null;
  private out: GainNode | null = null;
  private timer = 0;
  private loopStart = 0;
  private next = 0;
  private events = themeEvents();
  private readonly spb = 60 / THEME_BPM;
  muted: boolean;

  constructor(muted = false) {
    this.muted = muted;
  }

  get playing(): boolean {
    return !!this.ac;
  }

  start(): void {
    if (this.ac || this.muted) return;
    try {
      this.ac = new AudioContext();
    } catch {
      return;
    }
    const ac = this.ac;
    this.out = ac.createGain();
    this.out.gain.setValueAtTime(0, ac.currentTime);
    this.out.gain.linearRampToValueAtTime(0.16, ac.currentTime + 3); // fade in
    // soft echo for space
    const delay = ac.createDelay(1);
    delay.delayTime.value = this.spb * 0.75;
    const fb = ac.createGain();
    fb.gain.value = 0.28;
    const damp = ac.createBiquadFilter();
    damp.type = 'lowpass';
    damp.frequency.value = 1800;
    this.out.connect(ac.destination);
    this.out.connect(delay);
    delay.connect(damp).connect(fb).connect(delay);
    const wet = ac.createGain();
    wet.gain.value = 0.35;
    damp.connect(wet).connect(ac.destination);
    this.loopStart = ac.currentTime + 0.1;
    this.next = 0;
    this.timer = window.setInterval(() => this.schedule(), 120);
    this.schedule();
  }

  private schedule(): void {
    const ac = this.ac;
    if (!ac || !this.out) return;
    const loopLen = THEME_BEATS * this.spb;
    const horizon = ac.currentTime + 1.2;
    for (;;) {
      if (this.next >= this.events.length) {
        this.next = 0;
        this.loopStart += loopLen;
      }
      const e = this.events[this.next];
      const at = this.loopStart + e.t * this.spb;
      if (at > horizon) break;
      if (at >= ac.currentTime - 0.05) this.note(e, at);
      this.next++;
    }
  }

  private note(e: ThemeEvent, at: number): void {
    const ac = this.ac!;
    const f = midiHz(e.midi);
    const dur = e.dur * this.spb;
    const g = ac.createGain();
    g.connect(this.out!);
    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.connect(g);
    const osc = (type: OscillatorType, freq: number, detune = 0) => {
      const o = ac.createOscillator();
      o.type = type;
      o.frequency.value = freq;
      o.detune.value = detune;
      o.connect(lp);
      o.start(at);
      o.stop(at + dur + 1.6);
      return o;
    };
    const v = e.vel;
    if (e.voice === 'pad') {
      lp.frequency.value = 900;
      osc('sawtooth', f, -7);
      osc('sawtooth', f, 7);
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(0.035 * v, at + 1.4);
      g.gain.setValueAtTime(0.035 * v, at + dur - 0.2);
      g.gain.linearRampToValueAtTime(0, at + dur + 1.4);
    } else if (e.voice === 'bass') {
      lp.frequency.value = 400;
      osc('triangle', f);
      osc('sine', f / 2);
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(0.22 * v, at + 0.03);
      g.gain.exponentialRampToValueAtTime(0.001, at + dur + 0.3);
    } else if (e.voice === 'pluck') {
      lp.frequency.setValueAtTime(2600, at);
      lp.frequency.exponentialRampToValueAtTime(500, at + 0.4);
      osc('triangle', f);
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(0.09 * v, at + 0.008);
      g.gain.exponentialRampToValueAtTime(0.001, at + 0.9);
    } else {
      lp.frequency.value = 5000;
      osc('sine', f);
      osc('sine', f * 2.01).detune.value = 3; // a soft bell partial
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(0.07 * v, at + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, at + dur + 1.2);
    }
  }

  /** Fade out and release the audio device. */
  stop(fade = 1.2): void {
    const ac = this.ac;
    if (!ac || !this.out) return;
    window.clearInterval(this.timer);
    this.out.gain.cancelScheduledValues(ac.currentTime);
    this.out.gain.setValueAtTime(this.out.gain.value, ac.currentTime);
    this.out.gain.linearRampToValueAtTime(0, ac.currentTime + fade);
    this.ac = null;
    window.setTimeout(() => void ac.close(), (fade + 0.3) * 1000);
  }
}
