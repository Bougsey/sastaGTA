import { mtof } from './radioLogic';
import { moodBpm, notesAt, phrase, PHRASE, SCORE, type Mood, type ScoreNote, type ScoreTheme } from './scoreLogic';
import type { CityId } from '../world/theme';

const LOOKAHEAD = 0.25;

/**
 * Plays the background score live (Web Audio, no files): tanpura-like drone, plucked string with
 * meend (slides), tabla / dhol / mridangam strokes made from pitched membranes, electric piano and
 * drums. Fades out under the car radio, in venues and when paused; ducks while people talk.
 */
export class Score {
  private out: GainNode;
  private echo: DelayNode;
  private theme: ScoreTheme;
  private step = 0;
  private nextAt = 0;
  private mood: Mood = 0;
  private notes: ScoreNote[] = [];
  private tune: (ScoreNote | null)[];
  private phraseNo = 0;
  private level = 0;
  /** 0..1 from settings */
  volume = 0.6;

  constructor(private ac: AudioContext, dest: AudioNode, private noise: AudioBuffer, city: CityId) {
    this.theme = SCORE[city];
    this.phraseNo = Math.floor(Math.random() * 40);
    this.tune = phrase(this.theme, this.phraseNo);
    this.out = ac.createGain();
    this.out.gain.value = 0;
    // a soft dotted-eighth echo gives the plucks some room
    this.echo = ac.createDelay(1);
    this.echo.delayTime.value = (60 / this.theme.bpm) * 0.75;
    const fb = ac.createGain(), damp = ac.createBiquadFilter();
    fb.gain.value = 0.26;
    damp.type = 'lowpass';
    damp.frequency.value = 2200;
    this.echo.connect(damp).connect(fb).connect(this.echo);
    damp.connect(this.out);
    this.out.connect(dest);
  }

  get playing(): boolean {
    return this.level > 0;
  }

  /** Per frame. `on` = nothing else is playing music; `duck` 0..1 lowers it under speech. */
  update(on: boolean, mood: Mood, duck = 0): void {
    const t = this.ac.currentTime;
    const want = on ? this.volume * (0.42 + mood * 0.09) * (1 - duck * 0.6) : 0;
    if (Math.abs(want - this.level) > 0.004) {
      this.out.gain.setTargetAtTime(want, t, on ? 0.9 : 0.25);
      this.level = want;
    }
    if (!on || this.volume <= 0) return;
    // moods change on the bar, going up at once and calming down at the end of a phrase
    if (this.step % 16 === 0 && (mood > this.mood || this.step % (PHRASE * 16) === 0)) this.mood = mood;
    if (this.nextAt < t) this.nextAt = t + 0.06; // just started, or the tab slept: no burst of old notes
    const d = 60 / moodBpm(this.theme, this.mood) / 4;
    while (this.nextAt < t + LOOKAHEAD) {
      const at = this.nextAt + (this.step % 2 ? this.theme.swing * d : 0);
      for (const n of notesAt(this.theme, this.step, this.mood, this.tune, this.notes)) this.play(n, at, d);
      this.step++;
      this.nextAt += d;
      if (this.step % (PHRASE * 16) === 0) {
        // each phrase twice, then a new one
        if ((this.step / (PHRASE * 16)) % 2 === 0) this.tune = phrase(this.theme, ++this.phraseNo);
      }
    }
  }

  private env(at: number, vol: number, dur: number, attack = 0.004): GainNode {
    const g = this.ac.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(vol, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0006, at + Math.max(attack + 0.03, dur));
    g.connect(this.out);
    return g;
  }

  private osc(type: OscillatorType, f: number, at: number, dur: number, to: AudioNode, detune = 0): OscillatorNode {
    const o = this.ac.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f, at);
    o.detune.value = detune;
    o.connect(to);
    o.start(at);
    o.stop(at + dur + 0.05);
    return o;
  }

  private filter(type: BiquadFilterType, f: number, to: AudioNode, q = 1): BiquadFilterNode {
    const b = this.ac.createBiquadFilter();
    b.type = type;
    b.frequency.value = f;
    b.Q.value = q;
    b.connect(to);
    return b;
  }

  /** a pitched drum skin: a falling sine plus a slap of noise */
  private skin(at: number, f0: number, f1: number, dur: number, vol: number, slap: number, slapHz: number): void {
    const g = this.env(at, vol, dur, 0.002);
    const o = this.osc('sine', f0, at, dur, g);
    o.frequency.exponentialRampToValueAtTime(f1, at + dur * 0.5);
    if (slap > 0) this.hiss(at, slap, 0.03, 'bandpass', slapHz);
  }

  private hiss(at: number, vol: number, dur: number, type: BiquadFilterType, f: number): void {
    const src = this.ac.createBufferSource();
    src.buffer = this.noise;
    src.connect(this.filter(type, f, this.env(at, vol, dur, 0.001), type === 'bandpass' ? 1.6 : 0.7));
    src.start(at, Math.random() * 1.5);
    src.stop(at + dur + 0.05);
  }

  private play(n: ScoreNote, at: number, d: number): void {
    const f = mtof(n.midi), dur = n.len * d, v = n.vel;
    switch (n.voice) {
      case 'drone': {
        const g = this.env(at, 0.05 * v, dur, 0.5);
        const lp = this.filter('lowpass', 700, g, 2);
        lp.frequency.linearRampToValueAtTime(1500, at + dur * 0.4);
        this.osc('sawtooth', f, at, dur, lp, -4);
        this.osc('sawtooth', f, at, dur, lp, 5);
        break;
      }
      case 'pluck': {
        // sitar / veena: a buzzy saw through a closing filter, sliding into some notes
        const g = this.env(at, 0.15 * v, Math.max(0.5, dur * 1.5));
        g.connect(this.echo);
        const lp = this.filter('lowpass', 4200, g, 5);
        lp.frequency.setValueAtTime(4200, at);
        lp.frequency.exponentialRampToValueAtTime(700, at + 0.35);
        const o = this.osc('sawtooth', f, at, dur * 1.5 + 0.5, lp);
        const o2 = this.osc('square', f * 2, at, dur * 1.5 + 0.5, lp, 6);
        if (n.slide) for (const [x, m] of [[o, 1], [o2, 2]] as const) {
          x.frequency.setValueAtTime(f * m * Math.pow(2, -n.slide / 12), at);
          x.frequency.setTargetAtTime(f * m, at + 0.05, 0.05);
        }
        break;
      }
      case 'lead': {
        const g = this.env(at, 0.09 * v, dur + 0.2, 0.03);
        g.connect(this.echo);
        this.osc('triangle', f, at, dur + 0.2, g);
        break;
      }
      case 'keys': {
        const g = this.env(at, 0.075 * v, dur + 0.5, 0.008);
        g.connect(this.echo);
        const lp = this.filter('lowpass', 1700, g);
        this.osc('triangle', f, at, dur + 0.5, lp);
        this.osc('sine', f * 2, at, dur + 0.5, lp, 4);
        break;
      }
      case 'bass': {
        const g = this.env(at, 0.3 * v, dur + 0.1, 0.008);
        const lp = this.filter('lowpass', 420, g);
        this.osc('triangle', f, at, dur + 0.1, lp);
        this.osc('sine', f, at, dur + 0.1, lp);
        break;
      }
      case 'stab': {
        const g = this.env(at, 0.08 * v, dur + 0.12, 0.006);
        const lp = this.filter('lowpass', 1500, g, 3);
        for (const m of [0, 7, 12]) this.osc('sawtooth', f * Math.pow(2, m / 12), at, dur + 0.12, lp, m - 6);
        break;
      }
      case 'dha': this.skin(at, 150, 68, 0.34, 0.5 * v, 0.16 * v, 900); break;
      case 'ge': this.skin(at, 92, 118, 0.3, 0.5 * v, 0, 0); break;
      case 'na': this.skin(at, 430, 395, 0.11, 0.2 * v, 0.14 * v, 2600); break;
      case 'kick': this.skin(at, 140, 44, 0.26, 0.6 * v, 0, 0); break;
      case 'snare': this.skin(at, 210, 170, 0.1, 0.2 * v, 0, 0); this.hiss(at, 0.32 * v, 0.17, 'bandpass', 1900); break;
      case 'hat': this.hiss(at, 0.16 * v, 0.045, 'highpass', 7500); break;
      case 'shaker': this.hiss(at, 0.12 * v, 0.06, 'bandpass', 5200); break;
    }
  }

  dispose(): void {
    this.out.disconnect();
    this.echo.disconnect();
  }
}
