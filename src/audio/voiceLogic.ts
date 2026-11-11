/**
 * Pure helpers for spoken NPC lines (unit tested). Speech itself uses the browser's built-in
 * text-to-speech (Web Speech API): free, no downloads, and it has Indian and American voices.
 */
import type { CountryId } from '../world/theme';

export interface VoiceLike {
  lang: string;
  name: string;
}

/** language tags to try, best first */
export function preferredLangs(country: CountryId): string[] {
  return country === 'india' ? ['en-IN', 'hi-IN', 'en-GB', 'en'] : ['en-US', 'en'];
}

/** Index of the voice to use for a speaker (stable per seed), or -1 if none fits. */
export function pickVoice(voices: readonly VoiceLike[], country: CountryId, seed: number): number {
  for (const tag of preferredLangs(country)) {
    const fit: number[] = [];
    for (let i = 0; i < voices.length; i++) {
      const l = voices[i].lang.replace('_', '-');
      if (l === tag || (tag.length === 2 && l.startsWith(tag))) fit.push(i);
    }
    if (fit.length) return fit[Math.abs(Math.floor(seed)) % fit.length];
  }
  return -1;
}

/** Each person sounds a little different: pitch and pace from their seed. */
export function voiceShape(seed: number): { pitch: number; rate: number } {
  const a = Math.abs(Math.sin(seed * 12.9898) * 43758.5453) % 1;
  const b = Math.abs(Math.sin(seed * 78.233) * 12543.123) % 1;
  return { pitch: 0.75 + a * 0.7, rate: 0.95 + b * 0.25 };
}

/** Quieter with distance; silent past `maxDist`. */
export function voiceVolume(dist: number, master: number, maxDist = 14): number {
  if (dist >= maxDist) return 0;
  return Math.max(0, Math.min(1, master * (1 - dist / maxDist) * 1.2));
}

/** Strip emoji and markup that a speech engine would read out oddly. */
export function speakable(text: string): string {
  return text.replace(/<[^>]*>/g, '').replace(/[^\p{L}\p{N}\p{P}\p{Zs}]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 160);
}
