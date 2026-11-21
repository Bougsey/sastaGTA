/**
 * Beached cars (pure, unit tested in tests/recover.test.ts): perched on a kerb, a median or a
 * prop with the drive wheels hanging in the air, the car is upright and not falling but the
 * throttle does nothing. After a moment of trying, the game gives it a nudge off whatever
 * it's sitting on, in the direction you're pushing.
 */

/** seconds of trying before the nudge */
export const BEACHED_TIME = 1.2;

/**
 * Is the car beached this step? `wheels` in contact, ground `speed` (m/s), `upY` = the car's
 * up vector's y (1 = level), `vy` vertical speed, `pushing` = throttle or brake held.
 */
export function isBeached(wheels: number, speed: number, upY: number, vy: number, pushing: boolean): boolean {
  return pushing && wheels < 2 && Math.abs(speed) < 1 && upY > 0.6 && Math.abs(vy) < 0.4;
}
