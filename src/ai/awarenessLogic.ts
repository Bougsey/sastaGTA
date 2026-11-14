/**
 * What pedestrians notice (pure, unit tested in tests/awareness.test.ts).
 *
 * - A gun pointed at someone only scares them if they can see you: you're in front of them
 *   (inside their field of view) and close enough. Back turned = blissfully unaware.
 * - A car coming at them: people who see it (or hear a loud, fast engine) jump left or
 *   right out of its path; a few agile ones vault onto the bonnet instead and roll over.
 */

/** half field of view (rad): about 150° in total */
export const PED_HALF_FOV = 1.3;
/** a pointed gun is noticed within this range (m) */
export const AIM_NOTICE_RANGE = 28;

/** Is (tx, tz) inside the field of view of someone at (px, pz) facing `yaw` (dir = sin, cos)? */
export function inView(px: number, pz: number, yaw: number, tx: number, tz: number, halfFov = PED_HALF_FOV): boolean {
  const dx = tx - px, dz = tz - pz;
  const d = Math.hypot(dx, dz);
  if (d < 1.2) return true; // right next to you: you feel it
  const cos = (dx * Math.sin(yaw) + dz * Math.cos(yaw)) / d;
  return cos >= Math.cos(halfFov);
}

/**
 * Is the gun at (sx, sz) aimed along (ax, az) (unit, flat) pointing at someone at (px, pz)?
 * Within a narrow cone far away, a wider one up close.
 */
export function aimedAt(sx: number, sz: number, ax: number, az: number, px: number, pz: number): boolean {
  const dx = px - sx, dz = pz - sz;
  const d = Math.hypot(dx, dz);
  if (d < 0.5 || d > AIM_NOTICE_RANGE) return false;
  const cos = (dx * ax + dz * az) / d;
  const cone = d < 8 ? 0.42 : 0.2; // ~24° up close, ~11° at range
  return cos >= Math.cos(cone);
}

export interface CarThreat {
  /** seconds until the car reaches the ped (Infinity = not coming at them) */
  tti: number;
  /** which side of the car's path the ped is on (+1 = car's left, -1 = right) */
  side: number;
}

/**
 * A car at (cx, cz) moving along (fx, fz) (unit) at `speed` m/s, `halfWidth` wide: is it on
 * course to hit someone at (px, pz), and when?
 */
export function carThreat(cx: number, cz: number, fx: number, fz: number, speed: number, halfWidth: number, px: number, pz: number): CarThreat {
  const dx = px - cx, dz = pz - cz;
  const along = dx * fx + dz * fz;
  const lat = dx * fz - dz * fx; // + = car's left (x right-handed with +z forward)
  const side = lat >= 0 ? 1 : -1;
  if (speed < 4 || along <= 0 || Math.abs(lat) > halfWidth + 0.9) return { tti: Infinity, side };
  return { tti: along / speed, side };
}

/** Did they notice the car? Seeing it, or hearing a fast one (engines roar). */
export function noticesCar(seesIt: boolean, speed: number, r: number): boolean {
  if (seesIt) return r < 0.92;
  return speed > 16 && r < 0.45;
}

/** what a ped in a car's path does once they notice it */
export type DodgeMove = 'dive' | 'vault' | 'freeze';

/**
 * Most dive aside; agile people at moderate speed vault the bonnet; some freeze (deer in the
 * headlights). `r` is a random 0..1.
 */
export function dodgeMove(agile: boolean, speed: number, r: number): DodgeMove {
  if (agile && speed > 7 && speed < 24 && r < 0.75) return 'vault';
  return r < 0.85 ? 'dive' : 'freeze';
}

/** damage (hp) for rolling over a bonnet at `speed` m/s: bruised, not flattened */
export function vaultDamage(speed: number): number {
  return Math.round(Math.min(60, 8 + speed * 2));
}
