import type { Appearance } from './CharacterRig';

/**
 * What a person wears on the full 3D bodies (pure, tests/tailor.test.ts). The far-away box
 * humans draw `Appearance.extras` themselves; on a 3D body the same outfit is cut to fit by
 * `tailor.ts` from this plan.
 */
export const PIECES = [
  'skirtLong', 'wrapLong', 'skirtShort', 'tunic', 'pallu', 'dupatta', 'panel', 'sleeves',
  'turban', 'hijab', 'skullcap', 'beard', 'moustache', 'bun', 'braid', 'bindi', 'tilak', 'sindoor',
  'pendant', 'chain', 'sunglasses',
] as const;
export type Piece = (typeof PIECES)[number];

export interface DressPlan {
  parts: { piece: Piece; color: number }[];
  /** colour of the body's own shirt (a jacket recolours it; the real shirt shows as a panel) */
  shirt: number;
  /** legs are fully inside a long skirt: not drawn, so a stride can't poke through */
  hideLegs: boolean;
  /** covered or shaved head */
  hideHair: boolean;
}

export function isWoman(a: Pick<Appearance, 'female' | 'hairStyle'>): boolean {
  return a.female ?? a.hairStyle === 1;
}

export function dressPlan(a: Appearance): DressPlan {
  const plan: DressPlan = { parts: [], shirt: a.shirt, hideLegs: false, hideHair: false };
  let sleeve = a.sleeve, cap = false;
  for (const { kind, color } of a.extras ?? []) {
    switch (kind) {
      case 'beard': // a full beard comes with its moustache
        plan.parts.push({ piece: 'beard', color }, { piece: 'moustache', color });
        break;
      case 'jacket':
        plan.parts.push({ piece: 'panel', color: a.shirt });
        plan.shirt = sleeve = color;
        break;
      case 'quiff': // the man's hair is already styled
      case 'balaclava': // crooks' masks and bandanas come from `hat` (accessories.ts)
      case 'bandana':
        break;
      case 'skirtLong':
      case 'wrapLong':
        plan.hideLegs = true;
        plan.parts.push({ piece: kind, color });
        break;
      case 'hijab':
      case 'turban':
        plan.hideHair = true;
        plan.parts.push({ piece: kind, color });
        break;
      case 'skullcap':
        cap = true;
        plan.parts.push({ piece: kind, color });
        break;
      default:
        plan.parts.push({ piece: kind, color });
    }
  }
  if (a.hairStyle === 2 && !cap) plan.hideHair = true;
  if (sleeve !== a.skin) plan.parts.push({ piece: 'sleeves', color: sleeve });
  return plan;
}

/**
 * Distance from the centre to the convex hull of 2D points, for `n` evenly spread angles
 * (0 = +x, a quarter turn = +y). `pts` is x, y, x, y...
 */
export function hullRadii(pts: ArrayLike<number>, n: number): number[] {
  const h = new Array<number>(n).fill(0);
  for (let a = 0; a < n; a++) {
    const c = Math.cos((a / n) * Math.PI * 2), s = Math.sin((a / n) * Math.PI * 2);
    for (let i = 0; i < pts.length; i += 2) h[a] = Math.max(h[a], pts[i] * c + pts[i + 1] * s);
  }
  return h.map((_, a) => {
    let r = Infinity;
    for (let b = 0; b < n; b++) {
      const c = Math.cos(((a - b) / n) * Math.PI * 2);
      if (c > 0.05) r = Math.min(r, h[b] / c);
    }
    return r;
  });
}

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * How cloth below the hips follows the legs: [pelvis, left thigh, left calf, right thigh,
 * right calf], adding up to 1. The left half goes with the left leg (+x), the front and back
 * middle is stretched between the two.
 */
export function skirtWeights(x: number, y: number, hipY: number, kneeY: number): [number, number, number, number, number] {
  const leg = 1 - smooth(hipY - 0.12, hipY + 0.06, y);
  const left = smooth(-0.065, 0.065, x);
  const calf = (1 - smooth(kneeY - 0.12, kneeY + 0.12, y)) * 0.8;
  return [1 - leg, leg * left * (1 - calf), leg * left * calf, leg * (1 - left) * (1 - calf), leg * (1 - left) * calf];
}
