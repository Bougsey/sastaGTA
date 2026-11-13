/**
 * Your dog (pure rules, unit tested). Pet a stray (F) and it adopts you: it trots after you,
 * keeps up when you run, sits when you stop, waits by the road while you drive and finds you
 * again when you get out. It goes for anyone squaring up to you (a quick bite, then back to
 * you) and barks at the police. Indian cities call it Sheru, Sasta City calls it Buddy.
 */
import type { CountryId } from '../world/theme';

export const PET_REACH = 2.2;
/** where it likes to be: just behind you */
export const HEEL = 1.8;
/** it gives up waiting and comes to find you beyond this (teleports when you're out of a car) */
export const LOST_DIST = 45;
export const THREAT_RADIUS = 12;
export const BITE_REACH = 1.1;
export const BITE_DAMAGE = 14;
export const BITE_COOLDOWN = 1.6;

export function petName(country: CountryId): string {
  return country === 'india' ? 'Sheru' : 'Buddy';
}

export interface PetMove { tx: number; tz: number; speed: number; sit: boolean }

/** where the dog heads this tick: the threat if there is one, else a spot at heel */
export function petMove(dx: number, dz: number, playerSpeed: number, threat: { x: number; z: number } | null, px: number, pz: number): PetMove {
  if (threat) return { tx: threat.x, tz: threat.z, speed: 7, sit: false };
  const d = Math.hypot(dx, dz); // dog → player
  // a little slack past heel distance, or it shuffles forever trying to land exactly on it
  if (d < HEEL + 0.35) return { tx: px, tz: pz, speed: 0, sit: playerSpeed < 0.3 };
  // close the gap: walk when near, sprint when you run off
  const speed = d > 8 ? 7.5 : Math.max(1.4, Math.min(7.5, playerSpeed + (d - HEEL) * 1.2));
  return { tx: px - (dx / d) * HEEL, tz: pz - (dz / d) * HEEL, speed, sit: false };
}
