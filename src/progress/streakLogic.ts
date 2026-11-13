/**
 * Daily play streak (pure, unit tested). The first session of each day counts: play on
 * consecutive days to grow the streak (missing a day starts it again). Each new day pays
 * coins, more the longer the streak (capped at a week's worth).
 */
export interface Streak { lastDay: number; count: number; best: number }

export const NO_STREAK: Streak = { lastDay: -1, count: 0, best: 0 };

/** local calendar day number */
export function dayNumber(d: Date): number {
  return Math.floor((d.getTime() - d.getTimezoneOffset() * 60_000) / 86_400_000);
}

export function streakReward(count: number): number {
  return 10 + Math.min(7, count) * 10;
}

/** today's visit: the new streak, and the coins it pays (0 if already counted today) */
export function visit(s: Streak, today: number): { streak: Streak; reward: number } {
  if (s.lastDay === today) return { streak: s, reward: 0 };
  const count = s.lastDay === today - 1 ? s.count + 1 : 1;
  return { streak: { lastDay: today, count, best: Math.max(s.best, count) }, reward: streakReward(count) };
}

export function validateStreak(o: unknown): Streak {
  if (!o || typeof o !== 'object') return { ...NO_STREAK };
  const r = o as Record<string, unknown>;
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.floor(v) : null);
  return { lastDay: n(r.lastDay) ?? -1, count: Math.max(0, n(r.count) ?? 0), best: Math.max(0, n(r.best) ?? 0) };
}
