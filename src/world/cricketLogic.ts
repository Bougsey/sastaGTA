/**
 * Gully cricket (pure rules, unit tested). Walk up to a street cricket match and press F to
 * ask for a bat: you face one over (6 balls). Each ball takes a moment to arrive; press F as
 * it reaches you. The closer your timing, the bigger the shot (a six off a perfect hit); swing
 * at nothing, or too late, and you might be bowled. Runs pay XP; a big over pays a little cash.
 */
export const BALLS_PER_OVER = 6;
/** seconds between balls (run-up) */
export const BALL_GAP = 2.2;
/** within this distance of the crease you can ask to bat / keep batting */
export const CREASE_REACH = 3.2;

export interface Shot { runs: 0 | 1 | 2 | 4 | 6; out: boolean; label: string }

/** how long a delivery takes to reach the batter (pace varies ball to ball) */
export function ballTime(r: number): number {
  return 0.85 + r * 0.45;
}

/**
 * The result of a swing `err` seconds off the arrival (negative = early). `r` is a 0..1 roll for
 * edges and catches. null err = never swung.
 */
export function shotFor(err: number | null, r: number): Shot {
  if (err === null) return r < 0.3 ? { runs: 0, out: true, label: 'BOWLED!' } : { runs: 0, out: false, label: 'Left it. Dot ball.' };
  const e = Math.abs(err);
  if (e < 0.05) return { runs: 6, out: false, label: 'SIX! Into the next lane!' };
  if (e < 0.1) return { runs: 4, out: false, label: 'FOUR!' };
  if (e < 0.16) return r < 0.15 ? { runs: 0, out: true, label: 'Caught! Top edge.' } : { runs: 2, out: false, label: 'Two runs.' };
  if (e < 0.24) return { runs: 1, out: false, label: 'Nudged for a single.' };
  return err < 0 && r < 0.25 ? { runs: 0, out: true, label: 'Too early. Caught at mid-on!' } : { runs: 0, out: false, label: 'Swing and a miss!' };
}

export function overXp(runs: number): number {
  return runs * 5 + (runs >= 24 ? 60 : 0);
}

/** internal dollars for the over (the kids are impressed; someone's uncle pays up) */
export function overCash(runs: number): number {
  return runs >= 24 ? 6 : runs >= 12 ? 2 : 0;
}
