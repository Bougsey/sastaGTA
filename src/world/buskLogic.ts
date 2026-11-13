/**
 * Street dancing (pure rules, unit tested). Press B on foot to bust a move anywhere: people
 * within AUDIENCE_RADIUS stop to watch (some dance along) and now and then toss a tip. Tips per
 * dance are capped so it's a bit of fun, not a money printer. Nobody tips a wanted man.
 */
export const EMOTE_TIME = 7;
export const AUDIENCE_RADIUS = 14;
/** most tips one dance can earn */
export const MAX_TIPS = 5;

/** chance per second that someone in the crowd tips (more watchers, more tips) */
export function tipChancePerSec(watchers: number, wanted: number): number {
  if (wanted > 0 || watchers <= 0) return 0;
  return Math.min(0.7, 0.14 * watchers);
}

/** tip in internal dollars: usually 1, sometimes 2-3 */
export function tipAmount(r: number): number {
  return r < 0.65 ? 1 : r < 0.92 ? 2 : 3;
}

/** XP for a whole dance by crowd size */
export function danceXp(peakWatchers: number): number {
  return Math.min(60, 5 + peakWatchers * 8);
}
