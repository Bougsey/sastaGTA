/**
 * Vigilante (pure rules, unit tested): in a police car with no heat on you, press J to take
 * calls. A criminal speeds off somewhere ahead: chase them down and stop them (wreck the car,
 * shoot the tyres out, or box them in until they give up). Each catch raises the level:
 * faster cars, more pay. Lose them (too far, too long) and the shift ends.
 */
export const ESCAPE_DIST = 260;
export const CALL_TIME = 150;
/** stopped this long with you right there = they give up */
export const SURRENDER_TIME = 2.5;
export const SURRENDER_DIST = 9;
/** the target's car is done at or below this share of its health */
export const WRECKED_AT = 0.3;

export function targetCar(level: number, r: number): string {
  const pool = level <= 1 ? ['sedan', 'hatch', 'sedan'] : level <= 3 ? ['sedan', 'muscle', 'sports'] : ['sports', 'muscle', 'super'];
  return pool[Math.floor(r * pool.length) % pool.length];
}

/** how hard the criminal pushes (AI cruise speed, m/s) */
export function targetCruise(level: number): number {
  return Math.min(26, 14 + level * 2.5);
}

export function reward(level: number): { money: number; xp: number } {
  return { money: 15 + level * 10, xp: 50 + level * 20 };
}

export type CallEnd = 'wrecked' | 'surrendered' | 'escaped' | null;

export function callOutcome(o: { healthShare: number; exploded: boolean; stoppedFor: number; dist: number; time: number }): CallEnd {
  if (o.exploded || o.healthShare <= WRECKED_AT) return 'wrecked';
  if (o.stoppedFor >= SURRENDER_TIME && o.dist <= SURRENDER_DIST) return 'surrendered';
  if (o.dist > ESCAPE_DIST || o.time > CALL_TIME) return 'escaped';
  return null;
}
