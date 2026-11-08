/**
 * Pure safehouse-garage rules (unit tested). Park a car on the garage spot outside the
 * safehouse and it's saved (model + paint). The saved car waits there whenever you come
 * back, so a favourite stolen ride is never lost.
 */
import { VEHICLE_CONFIGS } from '../vehicles/configs';

export interface GarageSpot {
  x: number;
  z: number;
  /** parked heading (along the curb) */
  yaw: number;
}

export interface StoredCar {
  id: string;
  color: number;
}

interface LayoutLike {
  sidewalk: number;
  lots: { kind: string; door: { x: number; z: number; nx: number; nz: number; enterable: boolean } | null }[];
}

/** The garage spot: the kerbside parking lane in front of the first enterable safehouse. */
export function garageSpot(L: LayoutLike): GarageSpot | null {
  const lot = L.lots.find((l) => l.kind === 'house' && l.door?.enterable);
  if (!lot || !lot.door) return null;
  const d = lot.door;
  // lots sit (sidewalk + 1.5 m) in from the kerb; park 2.5 m out into the road
  const out = L.sidewalk + 1.5 + 2.5;
  return { x: d.x + d.nx * out, z: d.z + d.nz * out, yaw: Math.atan2(d.nz, -d.nx) };
}

/** Can this vehicle go in the garage? (Cars and bikes, not helicopters or police cars.) */
export function storable(id: string): boolean {
  const c = VEHICLE_CONFIGS[id];
  return !!c && !c.heli && c.body.style !== 'police';
}

/** Sanitises a saved garage entry. */
export function validateGarage(o: unknown): StoredCar | null {
  if (!o || typeof o !== 'object') return null;
  const r = o as Record<string, unknown>;
  if (typeof r.id !== 'string' || !storable(r.id)) return null;
  const color = typeof r.color === 'number' && Number.isFinite(r.color) ? Math.max(0, Math.min(0xffffff, Math.floor(r.color))) : 0xffffff;
  return { id: r.id, color };
}
