/**
 * Pure ped dialogue ("barks"): short lines per situation and per people pool, a seeded
 * picker, a voice pitch per ped and the rate limiter that keeps the streets from turning
 * into a choir. Unit tested in tests/dialogue.test.ts. No three.js, no DOM.
 *
 * Pools follow `CityTheme.people`: 'us' is English, 'india-west' mixes Hinglish, Hindi and
 * Marathi (Latin transliteration, a few in Devanagari), 'india-south' mixes Kannada and
 * English (transliteration, a few in Kannada script). Lines stay friendly / PG-13.
 */
export type PeoplePool = 'us' | 'india-west' | 'india-south';
export type Situation = 'greet' | 'bumped' | 'gunDrawn' | 'crash' | 'cop' | 'soldier';
export const SITUATIONS: Situation[] = ['greet', 'bumped', 'gunDrawn', 'crash', 'cop', 'soldier'];
export const POOLS: PeoplePool[] = ['us', 'india-west', 'india-south'];

export const LINES: Record<PeoplePool, Record<Situation, string[]>> = {
  us: {
    greet: ['Hey.', 'Morning!', "How's it going?", 'Nice day, huh?', 'Sup.', 'Evening.', 'Looking sharp!', "Don't see you around much."],
    bumped: ['Hey, watch it!', 'Excuse you!', "Ow! Look where you're going.", 'Personal space, buddy!', 'Do you mind?', 'Rude.'],
    gunDrawn: ['Whoa, put that away!', "He's got a gun!", "Please don't shoot!", "I'm out of here!", 'Not today, not today!', 'Somebody call the cops!'],
    crash: ['Learn to drive!', 'Who gave you a license?', 'Are you kidding me?!', 'Nice driving, genius!', 'Slow down, maniac!', 'My insurance is gonna hate you.'],
    cop: ['Freeze!', 'Drop it!', 'Hands where I can see them!', "Police! Don't move!", 'On the ground, now!', 'Suspect spotted!'],
    soldier: ['Restricted area!', 'Contact! Contact!', 'Intruder at the fence!', 'Hold the line!', 'Weapons free!', 'You picked the wrong base.'],
  },
  'india-west': {
    greet: ['Kya bolta, boss?', 'Namaste!', 'Kasa kay?', 'Sab badhiya?', 'नमस्ते!', 'Arre, kaise ho?', 'Chai piyega?', 'Bhau, kay chalu aahe?'],
    bumped: ['Arre, dekh ke chal!', 'Oye, dhakka mat de!', 'Dhyan kidhar hai?', 'Baju ho, baju!', 'Arre baba, aaram se!', 'देख के चलो!'],
    gunDrawn: ['Bhago! Bandook hai!', 'Arre baap re!', 'Police bulao!', 'Mat maaro, bhai!', 'Pala, pala!', 'बचाओ!'],
    crash: ['Gaadi chalana seekh le!', 'License kidhar se liya?', 'Arre, kya kar raha hai?!', 'Dhyan se chala, bhai!', 'Aai ga!', 'Ye kya tamasha hai?'],
    cop: ['Ruk ja!', 'Haath upar!', 'Bandook neeche daal!', 'Police! Hilna mat!', 'रुको!', 'Pakdo usko!'],
    soldier: ['Ruko! Restricted area!', 'Hilna mat!', 'Ghuspaithiya!', 'Position sambhalo!', 'Fire!', 'रुको! आगे मत आओ!'],
  },
  'india-south': {
    greet: ['Namaskara!', 'Hegiddira?', 'Oota aayta?', 'Chennagiddira?', 'Hi macha!', 'ನಮಸ್ಕಾರ!', 'Coffee kudiyona?', 'Yen samachara?'],
    bumped: ['Swalpa adjust maadi!', 'Nodkondu hogi!', 'Ayyo, enri idu?', 'Guru, line alli banni!', 'ನೋಡ್ಕೊಂಡು ಹೋಗಿ!', 'Yen guru, dhakka kodthiya?'],
    gunDrawn: ['Ayyo! Gun ide!', 'Odi! Odi!', 'Police ge call maadi!', 'Beda guru, please!', 'ಅಯ್ಯೋ!', 'Bidi, bidi!'],
    crash: ['Drive maadoke baralva?', 'License ellinda sikthu?', 'Ayyo, gaadi nodi!', 'Swalpa nidhaana guru!', 'Yen maadthidiya?!', 'Signal nodalva?'],
    cop: ['Nillu!', 'Kai melakke!', 'Gun kelage haaku!', 'Police! Allade nillu!', 'ನಿಲ್ಲು!', 'Hidiri avanna!'],
    soldier: ['Nillu! Restricted area!', 'Intruder!', 'Position hold maadi!', 'Fire!', 'ನಿಲ್ಲು! ಮುಂದೆ ಬರಬೇಡ!', 'Illi baroke permission illa!'],
  },
};

/** Normalise any theme people id to a pool (unknown → 'us'). */
export function poolFor(people: string | null | undefined): PeoplePool {
  return (POOLS as string[]).includes(people ?? '') ? (people as PeoplePool) : 'us';
}

/** Small integer hash (deterministic, well mixed). */
export function hash32(a: number, b = 0): number {
  let h = (Math.imul(a | 0, 0x9e3779b1) ^ Math.imul(b | 0, 0x85ebca77)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

/**
 * A line for this ped and situation. Same (pool, situation, seed) → same line; `avoid` skips
 * one line (the last thing this ped said) when there's an alternative.
 */
export function pickLine(pool: PeoplePool, situation: Situation, seed: number, avoid?: string): string {
  const lines = LINES[pool][situation];
  let i = hash32(seed, SITUATIONS.indexOf(situation) + 1) % lines.length;
  if (avoid !== undefined && lines.length > 1 && lines[i] === avoid) i = (i + 1) % lines.length;
  return lines[i];
}

/** Voice for a ped: base pitch (Hz) of the murmur, 95..255. Deterministic per seed. */
export function voicePitch(seed: number): number {
  const h = hash32(seed, 77);
  // two clusters (lower / higher voices) with some spread
  return (h & 1 ? 95 : 175) + ((h >>> 1) % 80);
}

/** Murmur syllable count for a line (a rough read of its length). */
export function syllables(text: string): number {
  return Math.max(1, Math.min(7, Math.round([...text].length / 5)));
}

/** How long a bubble stays up for a line (s). */
export function bubbleTime(text: string): number {
  return Math.min(4.5, 1.6 + [...text].length * 0.05);
}

// ------------------------------------------------------------------ rate limiting
export interface BarkLimits {
  /** most bubbles on screen at once */
  maxActive: number;
  /** a ped waits this long before talking again (s) */
  perPed: number;
  /** at most one new bark this often, city-wide (s) */
  global: number;
}

export const BARK_LIMITS: BarkLimits = { maxActive: 3, perPed: 9, global: 0.7 };

export interface BarkState {
  lastGlobal: number;
  /** ped slot → time it last spoke */
  lastPed: Map<number, number>;
}

export function createBarkState(): BarkState {
  return { lastGlobal: -99, lastPed: new Map() };
}

/**
 * May ped `i` start a bark at `now`? `urgent` (cops, soldiers, panic) skips the global gap
 * but not the per-ped one. Scripted / arbitrary lines bypass this entirely.
 */
export function canBark(s: BarkState, i: number, now: number, active: number, urgent = false, lim: BarkLimits = BARK_LIMITS): boolean {
  if (active >= lim.maxActive) return false;
  if (!urgent && now - s.lastGlobal < lim.global) return false;
  const last = s.lastPed.get(i);
  return last === undefined || now - last >= lim.perPed;
}

export function noteBark(s: BarkState, i: number, now: number): void {
  s.lastGlobal = now;
  s.lastPed.set(i, now);
}
