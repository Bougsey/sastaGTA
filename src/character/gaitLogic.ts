/**
 * Whole-body lean for the player's walk / run (pure, unit tested in tests/gait.test.ts).
 * Runners bank into turns (more the faster they go), lean forward when speeding up and back
 * when pulling up, and the lean eases in and out so it never snaps.
 */
export interface GaitState {
  prevYaw: number;
  prevSpeed: number;
  /** roll (rad): + = leaning toward the character's left */
  bank: number;
  /** pitch (rad): + = leaning forward */
  lean: number;
  init: boolean;
}

export function createGait(): GaitState {
  return { prevYaw: 0, prevSpeed: 0, bank: 0, lean: 0, init: false };
}

export const MAX_BANK = 0.22;
export const MAX_LEAN = 0.2;

/** Step the lean for this frame from the facing (yaw) and ground speed. Returns the state. */
export function gaitStep(s: GaitState, yaw: number, speed: number, dt: number): GaitState {
  if (!s.init || dt <= 0) {
    s.prevYaw = yaw;
    s.prevSpeed = speed;
    s.init = true;
    return s;
  }
  const dy = Math.atan2(Math.sin(yaw - s.prevYaw), Math.cos(yaw - s.prevYaw));
  const yawRate = dy / dt; // + = turning left
  const accel = (speed - s.prevSpeed) / dt;
  s.prevYaw = yaw;
  s.prevSpeed = speed;
  // bank: centripetal lean ~ v·ω (only worth seeing when actually moving)
  const bankT = speed > 1.5 ? Math.max(-MAX_BANK, Math.min(MAX_BANK, yawRate * speed * 0.022)) : 0;
  // forward lean: a constant tilt when running, plus the push-off / pull-up
  const run = Math.max(0, Math.min(1, (speed - 3) / 4));
  const leanT = Math.max(-MAX_LEAN * 0.6, Math.min(MAX_LEAN, run * 0.06 + accel * 0.012));
  const k = 1 - Math.exp(-dt * 7);
  s.bank += (bankT - s.bank) * k;
  s.lean += (leanT - s.lean) * k;
  return s;
}
