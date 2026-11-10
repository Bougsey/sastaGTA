import { describe, expect, it } from 'vitest';
import { A_MINOR, midiHz, themeEvents, THEME_BEATS } from '../src/audio/titleTheme';

describe('title theme', () => {
  const ev = themeEvents();
  it('is one tidy loop: sorted, inside the 8 bars, soft velocities', () => {
    for (let i = 1; i < ev.length; i++) expect(ev[i].t).toBeGreaterThanOrEqual(ev[i - 1].t);
    for (const e of ev) {
      expect(e.t).toBeGreaterThanOrEqual(0);
      expect(e.t).toBeLessThan(THEME_BEATS);
      expect(e.vel).toBeGreaterThan(0);
      expect(e.vel).toBeLessThanOrEqual(0.8);
    }
    expect(new Set(ev.map((e) => e.voice))).toEqual(new Set(['pad', 'bass', 'pluck', 'bell']));
  });
  it('stays in key (A minor) and in a comfortable range', () => {
    for (const e of ev) {
      expect(A_MINOR.has(e.midi % 12)).toBe(true);
      expect(midiHz(e.midi)).toBeGreaterThan(80); // no rumble
      expect(midiHz(e.midi)).toBeLessThan(1400); // no shrill notes
    }
  });
  it('tunes A4 to 440 Hz', () => {
    expect(midiHz(69)).toBe(440);
  });
});
