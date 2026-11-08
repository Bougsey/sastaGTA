import { describe, expect, it } from 'vitest';
import { chordNote, mtof, nextStation, STATIONS, stepDuration, stepsInWindow } from '../src/audio/radioLogic';

describe('radio', () => {
  it('stations have well-formed 16-step patterns', () => {
    expect(STATIONS.length).toBeGreaterThanOrEqual(3);
    for (const s of STATIONS) {
      for (const p of [s.kick, s.snare, s.hat, s.bass, s.lead]) expect(p.length).toBe(16);
      expect(s.progression.length).toBe(4);
      expect(s.bpm).toBeGreaterThan(60);
    }
  });

  it('cycles off -> stations -> off', () => {
    let i = -1;
    const seen = [];
    for (let k = 0; k <= STATIONS.length; k++) {
      i = nextStation(i);
      seen.push(i);
    }
    expect(seen).toEqual([...STATIONS.map((_, k) => k), -1]);
  });

  it('pitch math', () => {
    expect(mtof(69)).toBeCloseTo(440);
    expect(mtof(81)).toBeCloseTo(880);
    const s = STATIONS[0];
    expect(chordNote(s, 0, 0)).toBe(s.root); // bar 0, root
    expect(chordNote(s, 16, 0)).toBe(s.root + s.progression[1]); // bar 1 chord root
    expect(chordNote(s, 0, s.chord.length)).toBe(s.root + 12); // wraps up an octave
    expect(chordNote(s, 64, 0)).toBe(s.root); // 4-bar loop repeats
  });

  it('scheduler returns each step exactly once across consecutive windows', () => {
    for (const s of STATIONS) {
      const d = stepDuration(s.bpm);
      const seen: number[] = [];
      for (let w = 0; w < 40; w++) for (const [k, t] of stepsInWindow(s, 10, 10 + w * 0.1, 10 + (w + 1) * 0.1)) {
        seen.push(k);
        expect(t).toBeGreaterThanOrEqual(10 + w * 0.1);
      }
      const expected = Math.floor(4 / d);
      expect(new Set(seen).size).toBe(seen.length); // no duplicates
      expect(Math.abs(seen.length - expected)).toBeLessThanOrEqual(1);
      expect(seen).toEqual([...seen].sort((a, b) => a - b));
    }
  });
});
