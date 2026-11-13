/**
 * Tyres you (or the police) can shoot out (pure, unit tested).
 *
 * A bullet that lands low on a car's flank, over a wheel, bursts its tyres (Vehicle.puncture:
 * slower, less grip, pulls to one side until repaired). Police aim for your tyres once the
 * chase gets serious (3+ stars): a share of their hits on your car go into a tyre instead.
 */
export interface WheelShape {
  halfExtents: [number, number, number];
  wheelX: number;
  wheelY: number;
  wheelRadius: number;
  wheelFrontZ: number;
  wheelRearZ: number;
}

/** Does a hit at local (x, y, z) (vehicle space, body centre origin) land on a wheel? */
export function hitsWheel(w: WheelShape, x: number, y: number, z: number): boolean {
  const r = w.wheelRadius + 0.08;
  if (y > w.wheelY + r) return false;
  if (Math.abs(x) < w.wheelX - w.wheelRadius * 0.9) return false; // underneath the middle of the car
  return Math.abs(z - w.wheelFrontZ) < r || Math.abs(z - w.wheelRearZ) < r;
}

/** chance that a police hit on your car goes into a tyre */
export function copTyreChance(stars: number): number {
  return stars >= 5 ? 0.16 : stars >= 4 ? 0.11 : stars >= 3 ? 0.07 : 0;
}
