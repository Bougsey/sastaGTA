/**
 * Pure helipad placement (unit tested). Two ground pads on the grass verge outside the
 * ring road (a helicopter waits on each) and a landing pad on the roof of the tallest
 * downtown tower (no helicopter: you have to fly there, and there's a secret on it).
 */

export interface PadDef {
  x: number;
  y: number;
  z: number;
  /** heading of a parked helicopter (faces the city) */
  yaw: number;
  /** rooftop landing pad (nothing spawns there) */
  roof: boolean;
}

export const PAD_RADIUS = 6;
/** must match City's curb height (building bases sit on the curb) */
const CURB = 0.18;

interface LayoutLike {
  half: number;
  lots: { kind: string; x: number; z: number; w: number; d: number; h: number }[];
}

/** The tallest tower (its roof gets the landing pad and no rooftop clutter). */
export function tallestTower(L: LayoutLike): LayoutLike['lots'][number] | null {
  let best: LayoutLike['lots'][number] | null = null;
  for (const l of L.lots) if (l.kind === 'tower' && (!best || l.h > best.h)) best = l;
  return best;
}

export function helipadLayout(L: LayoutLike): PadDef[] {
  const h = L.half;
  const pads: PadDef[] = [
    { x: -(h + 30), y: 0, z: -20, yaw: Math.PI / 2, roof: false },
    { x: h + 30, y: 0, z: 150, yaw: -Math.PI / 2, roof: false },
  ];
  const t = tallestTower(L);
  if (t) pads.push({ x: t.x, y: CURB + t.h, z: t.z, yaw: 0, roof: true });
  return pads;
}

/** True if (x, z) is on (or right next to) a ground pad: keeps trees off them. */
export function nearHelipad(pads: PadDef[], x: number, z: number, pad = 4): boolean {
  for (const p of pads) if (!p.roof && Math.hypot(x - p.x, z - p.z) < PAD_RADIUS + pad) return true;
  return false;
}
