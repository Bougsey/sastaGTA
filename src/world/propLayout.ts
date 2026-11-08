/**
 * Pure street-furniture placement (unit tested): fire hydrants near block corners, benches
 * and bins along busy sidewalks, and bus shelters on downtown/waterfront streets. Everything
 * sits on the sidewalk band at the curb, clear of streetlights and of each other.
 */
import { mulberry32 } from './CityGen';

export type PropKind = 'hydrant' | 'bench' | 'bin' | 'busStop';

export interface PropSpot {
  kind: PropKind;
  x: number;
  z: number;
  /** facing: the direction the prop faces (toward the road) */
  yaw: number;
}

interface LayoutLike {
  sidewalk: number;
  blocks: { minX: number; maxX: number; minZ: number; maxZ: number; district: string; lots: { kind: string }[] }[];
  streetlights: { x: number; z: number }[];
}

/** Distance in from the curb for each kind (m). */
const INSET: Record<PropKind, number> = { hydrant: 0.7, bench: 2.2, bin: 2.0, busStop: 2.3 };
/** Clearance radius (m) used to keep props apart (and off the streetlights). */
export const PROP_RADIUS: Record<PropKind, number> = { hydrant: 0.4, bench: 1.1, bin: 0.4, busStop: 2.2 };

export function streetPropLayout(L: LayoutLike, seed = 4711): PropSpot[] {
  const rnd = mulberry32(seed);
  const out: PropSpot[] = [];
  const clear = (x: number, z: number, r: number) => {
    for (const s of L.streetlights) if (Math.hypot(s.x - x, s.z - z) < r + 0.8) return false;
    for (const p of out) if (Math.hypot(p.x - x, p.z - z) < r + PROP_RADIUS[p.kind] + 0.4) return false;
    return true;
  };
  for (const b of L.blocks) {
    const park = b.lots.some((l) => l.kind === 'park');
    const busy = b.district === 'downtown' || b.district === 'waterfront' || park;
    // edges: [x0, z0, x1, z1, outward normal x, z] (normal points at the road)
    const edges: [number, number, number, number, number, number][] = [
      [b.minX, b.minZ, b.maxX, b.minZ, 0, -1],
      [b.minX, b.maxZ, b.maxX, b.maxZ, 0, 1],
      [b.minX, b.minZ, b.minX, b.maxZ, -1, 0],
      [b.maxX, b.minZ, b.maxX, b.maxZ, 1, 0],
    ];
    edges.forEach(([x0, z0, x1, z1, nx, nz], ei) => {
      const len = Math.hypot(x1 - x0, z1 - z0);
      const tx = (x1 - x0) / len, tz = (z1 - z0) / len;
      const yaw = Math.atan2(nx, nz);
      const at = (kind: PropKind, along: number) => {
        const inset = INSET[kind];
        const x = x0 + tx * along - nx * inset, z = z0 + tz * along - nz * inset;
        if (!clear(x, z, PROP_RADIUS[kind])) return false;
        out.push({ kind, x, z, yaw });
        return true;
      };
      // one hydrant per edge, near alternating corners
      const corner = (ei + Math.floor(rnd() * 2)) % 2 === 0 ? 4 + rnd() * 3 : len - 4 - rnd() * 3;
      at('hydrant', corner);
      if (!busy && rnd() < 0.6) return;
      // a bus shelter on some busy edges, then benches with a bin beside them
      if (busy && rnd() < 0.35) at('busStop', len * (0.35 + rnd() * 0.3));
      const benches = busy ? 2 : 1;
      for (let k = 0; k < benches; k++) {
        const a = len * ((k + 0.5) / benches) + (rnd() - 0.5) * 6;
        if (at('bench', a)) at('bin', a + 1.9);
      }
    });
  }
  return out;
}
