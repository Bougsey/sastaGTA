import type { CountryId } from '../world/theme';
import { pickVoice, speakable, voiceShape, voiceVolume } from './voiceLogic';

/**
 * Spoken NPC lines through the browser's text-to-speech. One line at a time (a new urgent
 * line interrupts), rate-limited so a busy street doesn't babble. No-op where unsupported.
 */
export class Voice {
  enabled = true;
  private lastAt = -99;
  private synth: SpeechSynthesis | null = typeof speechSynthesis !== 'undefined' ? speechSynthesis : null;

  /** `now` in seconds (game time is fine), `dist` from the listener in metres */
  speak(text: string, country: CountryId, seed: number, dist: number, master: number, now: number, urgent = false): void {
    const s = this.synth;
    if (!s || !this.enabled) return;
    const vol = voiceVolume(dist, master);
    const line = speakable(text);
    if (vol <= 0.02 || !line) return;
    if (!urgent && (s.speaking || now - this.lastAt < 2.5)) return;
    if (urgent) s.cancel();
    const u = new SpeechSynthesisUtterance(line);
    const voices = s.getVoices();
    const vi = pickVoice(voices, country, seed);
    if (vi >= 0) {
      u.voice = voices[vi];
      u.lang = voices[vi].lang;
    } else u.lang = country === 'india' ? 'en-IN' : 'en-US';
    const shape = voiceShape(seed);
    u.pitch = shape.pitch;
    u.rate = shape.rate;
    u.volume = vol;
    this.lastAt = now;
    s.speak(u);
  }

  stop(): void {
    this.synth?.cancel();
  }
}
