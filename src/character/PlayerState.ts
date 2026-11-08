/**
 * Pure player state machine for on-foot / vehicle transitions.
 *
 *   onFoot --enterVehicle--> entering --timer--> driving
 *   driving --exitVehicle--> exiting --timer--> onFoot
 *   * --died--> dead --respawn--> onFoot
 *   driving|entering --vehicleDestroyed--> dead
 */
export type PlayerMode = 'onFoot' | 'entering' | 'driving' | 'exiting' | 'dead';

export type PlayerEvent =
  | { type: 'enterVehicle' }
  | { type: 'exitVehicle' }
  | { type: 'died' }
  | { type: 'respawn' }
  | { type: 'vehicleDestroyed' }
  /** thrown off a bike in a crash: straight back on foot, no exit animation */
  | { type: 'thrown' }
  | { type: 'tick'; dt: number };

export interface PlayerStateData {
  mode: PlayerMode;
  /** seconds remaining in the current transition (entering/exiting) */
  timer: number;
  /** 0..1 progress through the current transition, for animation */
  progress: number;
}

export const ENTER_TIME = 0.75;
export const EXIT_TIME = 0.55;

export function createPlayerState(): PlayerStateData {
  return { mode: 'onFoot', timer: 0, progress: 0 };
}

/** Returns the new state (does not mutate input). */
export function transition(s: PlayerStateData, e: PlayerEvent): PlayerStateData {
  if (e.type === 'died') return s.mode === 'dead' ? s : { mode: 'dead', timer: 0, progress: 0 };
  switch (s.mode) {
    case 'onFoot':
      if (e.type === 'enterVehicle') return { mode: 'entering', timer: ENTER_TIME, progress: 0 };
      return s;
    case 'entering':
      if (e.type === 'vehicleDestroyed') return { mode: 'dead', timer: 0, progress: 0 };
      if (e.type === 'tick') {
        const t = s.timer - e.dt;
        if (t <= 0) return { mode: 'driving', timer: 0, progress: 1 };
        return { mode: 'entering', timer: t, progress: 1 - t / ENTER_TIME };
      }
      return s;
    case 'driving':
      if (e.type === 'exitVehicle') return { mode: 'exiting', timer: EXIT_TIME, progress: 0 };
      if (e.type === 'thrown') return { mode: 'onFoot', timer: 0, progress: 0 };
      if (e.type === 'vehicleDestroyed') return { mode: 'dead', timer: 0, progress: 0 };
      return s;
    case 'exiting':
      if (e.type === 'tick') {
        const t = s.timer - e.dt;
        if (t <= 0) return { mode: 'onFoot', timer: 0, progress: 1 };
        return { mode: 'exiting', timer: t, progress: 1 - t / EXIT_TIME };
      }
      return s;
    case 'dead':
      if (e.type === 'respawn') return { mode: 'onFoot', timer: 0, progress: 0 };
      return s;
  }
}

export const isInVehicle = (m: PlayerMode): boolean => m === 'driving' || m === 'entering' || m === 'exiting';
