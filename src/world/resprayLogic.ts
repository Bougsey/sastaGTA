/**
 * Pure respray-garage rules (unit tested). Drive into a garage while the cops can't see
 * you: the wanted level is cleared, the car is fully repaired and gets new paint.
 * It's the reliable way to end a chase, and the reason to break line of sight first.
 */

export interface GarageDef {
  /** centre of the garage floor */
  x: number;
  z: number;
  /** direction the open side faces (radians, same convention as vehicle yaw) */
  yaw: number;
}

/** Inner half sizes of the garage box (m): width, height, depth. */
export const GARAGE_HALF = { w: 3.6, h: 2.4, d: 4.2 } as const;
export const RESPRAY_PRICE = 150;
/** price per wanted star on top of the base price */
export const RESPRAY_PER_STAR = 100;
export const RESPRAY_COOLDOWN = 20;

interface LayoutLike {
  half: number;
}

/** Two garages on the grass verge just off the outer ring road (west and east). */
export function garageLayout(L: LayoutLike): GarageDef[] {
  const off = L.half + 10;
  return [
    { x: -off, z: -60, yaw: Math.PI / 2 }, // open side faces east (toward the city)
    { x: off, z: 70, yaw: -Math.PI / 2 }, // open side faces west
  ];
}

/** True if (x, z) is inside the garage's floor area (with a small inset). */
export function inGarage(g: GarageDef, x: number, z: number, inset = 0.6): boolean {
  const s = Math.sin(g.yaw), c = Math.cos(g.yaw);
  const dx = x - g.x, dz = z - g.z;
  const along = dx * s + dz * c; // + toward the open side
  const across = dx * c - dz * s;
  return Math.abs(across) < GARAGE_HALF.w - inset && Math.abs(along) < GARAGE_HALF.d - inset;
}

/** True if (x, z) is inside the garage's footprint (keep trees/props out of it). */
export function nearGarage(gs: GarageDef[], x: number, z: number, pad = 4): boolean {
  for (const g of gs) {
    const s = Math.sin(g.yaw), c = Math.cos(g.yaw);
    const dx = x - g.x, dz = z - g.z;
    const along = dx * s + dz * c;
    const across = dx * c - dz * s;
    // footprint plus the driveway in front of the open side
    if (Math.abs(across) < GARAGE_HALF.w + pad && along > -GARAGE_HALF.d - pad && along < GARAGE_HALF.d + pad + 8) return true;
  }
  return false;
}

export function resprayPrice(stars: number): number {
  return RESPRAY_PRICE + Math.max(0, stars) * RESPRAY_PER_STAR;
}

export type ResprayResult = 'ok' | 'seen' | 'broke' | 'cooldown' | 'wrecked';

/**
 * Can the player use the garage now? Cops must not have eyes on you (police "sinceSeen"
 * at least `grace` seconds), you need the cash, and the car must still run.
 */
export function canRespray(o: { stars: number; sinceSeen: number; money: number; cooldown: number; carHealth: number }, grace = 1.5): ResprayResult {
  if (o.cooldown > 0) return 'cooldown';
  if (o.carHealth <= 0) return 'wrecked';
  if (o.stars > 0 && o.sinceSeen < grace) return 'seen';
  if (o.money < resprayPrice(o.stars)) return 'broke';
  return 'ok';
}
