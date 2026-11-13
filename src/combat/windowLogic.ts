/**
 * Pure rules for shooting at the people inside vehicles (unit tested).
 *
 * A bullet that lands on a car's greenhouse (the cabin above the beltline) goes through the
 * glass and can hit whoever is in the seat; open vehicles (bikes, scooters, autos) expose the
 * rider. Each vehicle tracks its occupant's health; at 0 the driver is dead: the car loses
 * its driver and rolls to a stop (and the body comes out when you open the door).
 */
export interface CabinShape {
  halfExtents: [number, number, number];
  cabinLength: number;
  cabinOffsetZ: number;
  open: boolean;
}

export type CabinZone = 'window' | 'rider' | 'body';

/** Where a hit at local (x, y, z) (vehicle space, origin at the body centre) landed. */
export function cabinZone(c: CabinShape, x: number, y: number, z: number): CabinZone {
  const [hx, hy] = c.halfExtents;
  if (c.open) return y > -hy * 0.1 && Math.abs(x) < hx + 0.2 ? 'rider' : 'body';
  const inCabin = Math.abs(z - c.cabinOffsetZ) < c.cabinLength / 2 + 0.1;
  return inCabin && y > hy * 0.25 ? 'window' : 'body';
}

/** health of whoever's in the seat */
export const OCCUPANT_HP = 60;
/** fraction of a bullet's damage that gets through the glass */
export const THROUGH_GLASS = 0.75;

export function occupantDamage(hp: number, bullet: number, zone: CabinZone): number {
  if (zone === 'body') return hp;
  return Math.max(0, hp - bullet * (zone === 'window' ? THROUGH_GLASS : 1));
}
