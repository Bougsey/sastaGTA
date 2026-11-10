/**
 * Pure player skills (unit tested), San-Andreas style: stamina, strength and driving go up
 * by doing things (and faster by training at a gym / akhada), and slowly fade if neglected.
 * Each skill is 0..100 and maps to a gameplay effect:
 *  - stamina  → how long you can sprint, how fast you swim
 *  - strength → melee damage, how hard you shove people, less knockback taken
 *  - driving  → steadier handling at the limit (smaller slides), better bike balance
 * Haircuts and gym memberships cost money; prices are in the city's currency.
 */

export type SkillId = 'stamina' | 'strength' | 'driving';

export interface Skills {
  stamina: number;
  strength: number;
  driving: number;
  /** game days since each was last trained (for the slow fade) */
  idle: Record<SkillId, number>;
}

export const SKILL_IDS: SkillId[] = ['stamina', 'strength', 'driving'];

export function createSkills(): Skills {
  return { stamina: 10, strength: 10, driving: 10, idle: { stamina: 0, strength: 0, driving: 0 } };
}

const clamp = (v: number) => Math.max(0, Math.min(100, v));

/** Practice: diminishing returns (the higher you are, the slower it climbs). */
export function practice(s: Skills, id: SkillId, amount: number): number {
  const before = s[id];
  s[id] = clamp(before + amount * (1 - before / 120));
  s.idle[id] = 0;
  return s[id] - before;
}

/** A gym session: a big focused gain (cash cost handled by the caller). */
export const WORKOUTS: Record<'treadmill' | 'weights' | 'bag' | 'akhada', { skill: SkillId; gain: number; seconds: number }> = {
  treadmill: { skill: 'stamina', gain: 6, seconds: 12 },
  weights: { skill: 'strength', gain: 6, seconds: 12 },
  bag: { skill: 'strength', gain: 4, seconds: 8 }, // punching bag (also a little stamina)
  akhada: { skill: 'strength', gain: 8, seconds: 15 }, // traditional wrestling pit (India)
};

/** End of an in-game day: skills not trained for 3+ days lose a little (never below 10). */
export function dailyFade(s: Skills): void {
  for (const id of SKILL_IDS) {
    s.idle[id] += 1;
    if (s.idle[id] > 3 && s[id] > 10) s[id] = Math.max(10, s[id] - 1.5);
  }
}

/** Gameplay effects. */
export const sprintSeconds = (s: Skills) => 6 + s.stamina * 0.24; // 8.4 s untrained → 30 s maxed
export const meleeMultiplier = (s: Skills) => 0.85 + s.strength * 0.006; // 0.91 → 1.45
export const knockbackTaken = (s: Skills) => 1 - s.strength * 0.004; // up to 40% less
export const swimSpeedMultiplier = (s: Skills) => 0.85 + s.stamina * 0.004;
export const gripBonus = (s: Skills) => s.driving * 0.0015; // up to +15% rear grip

/** Sanitise saved skills. */
export function validateSkills(o: unknown): Skills {
  const d = createSkills();
  if (!o || typeof o !== 'object') return d;
  const r = o as Partial<Skills>;
  for (const id of SKILL_IDS) {
    const v = r[id];
    if (typeof v === 'number' && Number.isFinite(v)) d[id] = clamp(v);
    const idle = r.idle?.[id];
    if (typeof idle === 'number' && Number.isFinite(idle) && idle >= 0) d.idle[id] = idle;
  }
  return d;
}

// ------------------------------------------------------------------ barber

export interface Haircut {
  id: string;
  name: string;
  /** maps onto the character rig's hair style index (0 short, 1 long, 2 bald, ...) */
  style: number;
  beard: 'none' | 'stubble' | 'moustache' | 'full';
  price: number;
}

/** Menus per country (the Indian "hair cutting saloon" has its own classics). */
export const BARBER_MENU: Record<'usa' | 'india', Haircut[]> = {
  usa: [
    { id: 'buzz', name: 'Buzz cut', style: 0, beard: 'none', price: 25 },
    { id: 'long', name: 'Long & loose', style: 1, beard: 'stubble', price: 40 },
    { id: 'clean', name: 'Clean shave head', style: 2, beard: 'none', price: 30 },
    { id: 'lumber', name: 'Lumberjack', style: 0, beard: 'full', price: 45 },
  ],
  india: [
    { id: 'side', name: 'Side parting + moustache', style: 0, beard: 'moustache', price: 120 },
    { id: 'hero', name: 'Film-hero puff', style: 1, beard: 'stubble', price: 250 },
    { id: 'tonsure', name: 'Tonsure (temple style)', style: 2, beard: 'none', price: 80 },
    { id: 'beard', name: 'Full beard trim', style: 0, beard: 'full', price: 150 },
  ],
};

export function canAfford(cash: number, price: number): boolean {
  return cash >= price;
}
