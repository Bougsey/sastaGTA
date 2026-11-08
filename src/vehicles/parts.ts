/**
 * Pure per-part car damage (unit tested). Every impact is spread over the panels facing
 * it. Each panel loosens (sags, flaps, hangs open) as it takes damage, then breaks off
 * as debris. Cars now fall apart in stages instead of just going from fine to on fire.
 * Local frame matches VehicleMesh: +Z forward, +X = driver (left) side.
 */

export type PartId = 'bumperF' | 'bumperR' | 'hood' | 'trunk' | 'door' | 'headL' | 'headR' | 'tailL' | 'tailR';

export const PART_IDS: readonly PartId[] = ['bumperF', 'bumperR', 'hood', 'trunk', 'door', 'headL', 'headR', 'tailL', 'tailR'];

interface PartDef {
  /** hit points before it breaks off */
  hp: number;
  /** outward direction of the panel (local x, z), normalised */
  nx: number;
  nz: number;
  /** lights shatter (no debris), panels fly off */
  kind: 'panel' | 'light';
}

const n = (x: number, z: number) => {
  const l = Math.hypot(x, z) || 1;
  return { nx: x / l, nz: z / l };
};

export const PARTS: Record<PartId, PartDef> = {
  bumperF: { hp: 22, ...n(0, 1), kind: 'panel' },
  bumperR: { hp: 22, ...n(0, -1), kind: 'panel' },
  hood: { hp: 40, ...n(0, 1), kind: 'panel' },
  trunk: { hp: 40, ...n(0, -1), kind: 'panel' },
  door: { hp: 30, ...n(1, 0), kind: 'panel' },
  headL: { hp: 7, ...n(0.6, 1), kind: 'light' },
  headR: { hp: 7, ...n(-0.6, 1), kind: 'light' },
  tailL: { hp: 7, ...n(0.6, -1), kind: 'light' },
  tailR: { hp: 7, ...n(-0.6, -1), kind: 'light' },
};

export type PartsState = Record<PartId, number>;

export function createParts(): PartsState {
  const s = {} as PartsState;
  for (const id of PART_IDS) s[id] = PARTS[id].hp;
  return s;
}

/** Part health 0..1 (0 = gone). */
export function partHealth(s: PartsState, id: PartId): number {
  return Math.max(0, s[id] / PARTS[id].hp);
}

export function isAttached(s: PartsState, id: PartId): boolean {
  return s[id] > 0;
}

export function partsLost(s: PartsState): number {
  let k = 0;
  for (const id of PART_IDS) if (s[id] <= 0) k++;
  return k;
}

/**
 * Applies an impact arriving from local direction (dx, dz) (pointing from the car's
 * centre toward the contact). Parts facing it take the most damage (the full hit
 * for a panel square-on), so a few solid crashes knock things loose one by one.
 * Returns the parts that broke off.
 */
export function hitParts(s: PartsState, dx: number, dz: number, damage: number, out: PartId[] = []): PartId[] {
  out.length = 0;
  if (!(damage > 0)) return out;
  const l = Math.hypot(dx, dz);
  if (l < 1e-6) return out;
  dx /= l;
  dz /= l;
  for (const id of PART_IDS) {
    if (s[id] <= 0) continue;
    const p = PARTS[id];
    const dot = dx * p.nx + dz * p.nz;
    if (dot <= 0.35) continue; // only panels roughly facing the hit
    const w = (dot - 0.35) / 0.65;
    s[id] -= damage * w * w;
    if (s[id] <= 0) {
      s[id] = 0;
      out.push(id);
    }
  }
  return out;
}

/** Overall wear stage for the HUD and sound: 0 fine … 3 wrecked-looking. */
export function wearStage(health: number, s: PartsState): 0 | 1 | 2 | 3 {
  const lost = partsLost(s);
  if (health <= 25 || lost >= 6) return 3;
  if (health <= 50 || lost >= 3) return 2;
  if (health <= 80 || lost >= 1) return 1;
  return 0;
}
