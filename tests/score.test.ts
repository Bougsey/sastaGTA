import { describe, expect, it } from 'vitest';
import { moodBpm, moodFor, notesAt, phrase, PHRASE, SCORE, type Mood, type ScoreNote } from '../src/audio/scoreLogic';
import { firstStation, STATIONS } from '../src/audio/radioLogic';

describe('background score', () => {
  it('patterns are one bar long and every city has its own scale and tempo', () => {
    for (const t of Object.values(SCORE)) {
      for (const d of t.drums) expect(d.steps).toMatch(/^[x.]{16}$/);
      expect(t.bass.steps.length).toBe(16);
    }
    expect(new Set(Object.values(SCORE).map((t) => t.scale.join())).size).toBe(3);
  });
  it('the tune stays in key, rests, and comes home', () => {
    for (const t of Object.values(SCORE)) for (let i = 0; i < 25; i++) {
      const p = phrase(t, i);
      expect(p.length).toBe(PHRASE * 16);
      const notes = p.filter((n): n is ScoreNote => !!n);
      expect(notes.length).toBeGreaterThan(12);
      expect(p.filter((n) => !n).length).toBeGreaterThan(p.length / 2);
      for (const n of notes) {
        expect(t.scale).toContain((((n.midi - t.root) % 12) + 12) % 12);
        expect(n.midi).toBeGreaterThan(t.root);
        expect(n.midi).toBeLessThan(t.root + 34);
      }
      expect((notes[notes.length - 1].midi - t.root) % 12).toBe(0);
      expect(phrase(t, i)).toEqual(p);
    }
  });
  it('gets busier and faster with trouble', () => {
    expect([moodFor(0, 100), moodFor(0, 2), moodFor(1, 100), moodFor(3, 100)]).toEqual([0, 1, 1, 2]);
    for (const t of Object.values(SCORE)) {
      const p = phrase(t, 1);
      const count = (m: Mood) => { let n = 0; for (let k = 0; k < 128; k++) n += notesAt(t, k, m, p, []).length; return n; };
      expect(count(1)).toBeGreaterThanOrEqual(count(0));
      expect(count(2)).toBeGreaterThan(count(1));
      expect(moodBpm(t, 2)).toBeGreaterThan(moodBpm(t, 0));
      // never a wall of sound: the audio thread stays cheap
      for (let k = 0; k < 128; k++) expect(notesAt(t, k, 2, p, []).length).toBeLessThan(14);
    }
  });
  it('cars tune to local stations first', () => {
    for (const r of [0, 0.4, 0.99]) {
      expect(STATIONS[firstStation('india', r)].home).toBe('india');
      expect(STATIONS[firstStation('usa', r)].home).toBeUndefined();
    }
  });
});
