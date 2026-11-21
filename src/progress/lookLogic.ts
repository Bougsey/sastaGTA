/**
 * Character creator (pure, unit tested): how your character looks, saved with the local
 * profile. Applied to the player model when the game loads (body type picks the man / woman
 * skinned model; the procedural model uses hair style), and live from the pause menu.
 * Shop outfits still override shirt / sleeves / trousers while equipped.
 */
export type Body = 'man' | 'woman';

export interface Look {
  body: Body;
  skin: number;
  hair: number;
  /** 0 short, 1 long, 2 shaved */
  hairStyle: 0 | 1 | 2;
  shirt: number;
  longSleeves: boolean;
  pants: number;
  shoes: number;
  /** 0 none, 1 cap, 2 beanie, 3 fedora, 4 straw hat, 5 bandana (accessories.ts) */
  hat: number;
  hatColor: number;
  shades: boolean;
}

export const LOOK_SKINS = [0xf1c8a5, 0xe0ac85, 0xc68a62, 0xa06a45, 0x7a4b2e, 0x5a3520];
export const LOOK_HAIRS = [0x101010, 0x2e2018, 0x4a3020, 0x7a5a3a, 0xb08850, 0x9a9a9a, 0x8a2a1a];
export const LOOK_SHIRTS = [0x2a2f38, 0xd94f4f, 0x4f7fd9, 0xe8c547, 0x55b06a, 0xf2f2f2, 0xa25fd0, 0xf08a3c, 0x3fb7c9, 0xd63fa4];
export const LOOK_PANTS = [0x34465e, 0x2b3a55, 0x3a3a3a, 0x5a4a3a, 0xc8b89a, 0x2e4a2e, 0x111111];
export const LOOK_SHOES = [0x1a1a1a, 0x3a2a1a, 0xe8e8e8, 0x8a1a1a];
export const LOOK_HAT_COLORS = [0x1a1a1a, 0xd94f4f, 0x2b4a8a, 0xe8c547, 0x3f7a4a, 0xf2f2f2, 0x7a5a3a];
export const HAT_NAMES = ['None', 'Cap', 'Beanie', 'Fedora', 'Straw hat', 'Bandana'] as const;
export const HAT_COUNT = HAT_NAMES.length;

export const DEFAULT_LOOK: Look = {
  body: 'man', skin: 0xc68a62, hair: 0x101010, hairStyle: 0, shirt: 0x2a2f38, longSleeves: false, pants: 0x34465e, shoes: 0x1a1a1a, hat: 0, hatColor: 0x1a1a1a, shades: false,
};

const oneOf = (v: unknown, list: number[], d: number): number => (typeof v === 'number' && list.includes(v) ? v : d);

export function validateLook(o: unknown): Look {
  if (!o || typeof o !== 'object') return { ...DEFAULT_LOOK };
  const r = o as Record<string, unknown>;
  return {
    body: r.body === 'woman' ? 'woman' : 'man',
    skin: oneOf(r.skin, LOOK_SKINS, DEFAULT_LOOK.skin),
    hair: oneOf(r.hair, LOOK_HAIRS, DEFAULT_LOOK.hair),
    hairStyle: r.hairStyle === 1 || r.hairStyle === 2 ? r.hairStyle : 0,
    shirt: oneOf(r.shirt, LOOK_SHIRTS, DEFAULT_LOOK.shirt),
    longSleeves: r.longSleeves === true,
    pants: oneOf(r.pants, LOOK_PANTS, DEFAULT_LOOK.pants),
    shoes: oneOf(r.shoes, LOOK_SHOES, DEFAULT_LOOK.shoes),
    hat: typeof r.hat === 'number' && Number.isInteger(r.hat) && r.hat >= 0 && r.hat < HAT_COUNT ? r.hat : 0,
    hatColor: oneOf(r.hatColor, LOOK_HAT_COLORS, DEFAULT_LOOK.hatColor),
    shades: r.shades === true,
  };
}

/** a random look (the 🎲 button) */
export function randomLook(r: () => number): Look {
  const pick = (l: number[]) => l[Math.floor(r() * l.length) % l.length];
  return {
    body: r() < 0.5 ? 'man' : 'woman', skin: pick(LOOK_SKINS), hair: pick(LOOK_HAIRS),
    hairStyle: (Math.floor(r() * 3) % 3) as 0 | 1 | 2, shirt: pick(LOOK_SHIRTS), longSleeves: r() < 0.4,
    pants: pick(LOOK_PANTS), shoes: pick(LOOK_SHOES),
    hat: r() < 0.35 ? 1 + (Math.floor(r() * (HAT_COUNT - 1)) % (HAT_COUNT - 1)) : 0, hatColor: pick(LOOK_HAT_COLORS), shades: r() < 0.3,
  };
}

export const hex = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;
