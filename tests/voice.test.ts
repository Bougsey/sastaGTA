import { describe, expect, it } from 'vitest';
import { pickVoice, speakable, voiceShape, voiceVolume } from '../src/audio/voiceLogic';

const VOICES = [
  { lang: 'en-US', name: 'A' }, { lang: 'en-US', name: 'B' }, { lang: 'en-IN', name: 'C' }, { lang: 'hi-IN', name: 'D' }, { lang: 'fr-FR', name: 'E' },
];

describe('npc voices', () => {
  it('Indian cities get an Indian voice, the US city an American one', () => {
    expect(VOICES[pickVoice(VOICES, 'india', 3)].lang).toBe('en-IN');
    expect(VOICES[pickVoice(VOICES, 'usa', 0)].lang).toBe('en-US');
    expect(pickVoice(VOICES, 'usa', 0)).not.toBe(pickVoice(VOICES, 'usa', 1)); // different people, different voices
    expect(pickVoice([{ lang: 'fr-FR', name: 'E' }], 'usa', 0)).toBe(-1);
    expect(VOICES[pickVoice([VOICES[3], VOICES[4]], 'india', 0)]).toBeDefined();
  });
  it('shapes stay in a natural range and far voices are silent', () => {
    for (let s = 0; s < 50; s++) {
      const v = voiceShape(s);
      expect(v.pitch).toBeGreaterThanOrEqual(0.75);
      expect(v.pitch).toBeLessThanOrEqual(1.45);
      expect(v.rate).toBeLessThanOrEqual(1.2);
    }
    expect(voiceVolume(20, 1)).toBe(0);
    expect(voiceVolume(1, 1)).toBeGreaterThan(voiceVolume(10, 1));
    expect(voiceVolume(1, 0)).toBe(0);
  });
  it('cleans text for speech', () => {
    expect(speakable('Hello <b>maga</b> 😀  what happened?')).toBe('Hello maga what happened?');
  });
});
