/**
 * Pure, deterministic pedestrian look generator per people pool (unit tested).
 *
 * 'us' is the existing diverse pool. 'india-west' (Mumbai-like) and 'india-south'
 * (Bengaluru-like) use a realistic South-Asian skin range, mostly black hair (grey for
 * elders), and a clothing mix: saree (skirt + pallu), salwar kameez + dupatta, kurta-pyjama,
 * lungi / mundu (south), burqa / hijab, Sikh turban, and western wear. Small details: bindi,
 * tilak, sindoor, a cross pendant, a skullcap, beards and moustaches. Generic and respectful:
 * no garment is tied to a role or behaviour.
 */
import type { Appearance } from './CharacterRig';
import type { Extra } from './extraKinds';

export type PeoplePool = 'us' | 'india-west' | 'india-south';
export type Outfit =
  | 'western' | 'saree' | 'salwar' | 'burqa' | 'kurta' | 'lungi' | 'turban';

const US_SKINS = [0xf1c8a5, 0xe0ac85, 0xc68a62, 0xa06a45, 0x7a4b2e, 0x5a3520];
const US_HAIRS = [0x1a1410, 0x2e2018, 0x4a3020, 0x7a5a3a, 0xb08850, 0x9a9a9a, 0x101010];
const US_SHIRTS = [0xd94f4f, 0x4f7fd9, 0xe8c547, 0x55b06a, 0xe8e8e8, 0x2d2d2d, 0xa25fd0, 0xf08a3c, 0x3fb7c9, 0x8b5a3c, 0xf2f2f2, 0x274060];
const US_PANTS = [0x2b3a55, 0x3a3a3a, 0x5a4a3a, 0x1f2a3a, 0x6b6b6b, 0x2e4a2e, 0xc8b89a, 0x111111];
const SHOES = [0x1a1a1a, 0x3a2a1a, 0x5a3a22, 0x6b4a33];

/** South-Asian skin tones, light to deep */
export const INDIA_SKINS = [0xe3b48c, 0xd6a27b, 0xc89068, 0xb87f58, 0xa66e4a, 0x93603f, 0x7e5034, 0x6a422b, 0x553423];
const INDIA_HAIR = [0x0f0c0a, 0x15100c, 0x1c1510, 0x261c14];
const GREY_HAIR = [0x8e8a86, 0xb8b4ae, 0xdcd8d0];
const SAREE = [0xc2185b, 0xe65100, 0x2e7d32, 0x1565c0, 0x6a1b9a, 0xf9a825, 0xad1457, 0x00838f, 0xd84315, 0x8e24aa, 0xff8f00, 0x7b1e1e, 0x0d7a5f];
const KAMEEZ = [0xf48fb1, 0x81d4fa, 0xfff59d, 0xa5d6a7, 0xce93d8, 0xffcc80, 0xe57373, 0x4db6ac, 0xf06292, 0x9fa8da, 0xffffff];
const SALWAR = [0xf5f0e6, 0xeee5d3, 0x2b2b30, 0x5d4037];
const DUPATTA = [0xffffff, 0xe91e63, 0xffc107, 0x3f51b5, 0xff7043, 0x26a69a];
const KURTA = [0xf5f0e6, 0xfaf7f0, 0xe8dcc0, 0xbcd4e6, 0xff9933, 0xc5a880, 0x7a8b99];
const PYJAMA = [0xf5f0e6, 0xfaf7f0, 0xe8e2d4];
const LUNGI = [0x2a5d8a, 0x2e6b3f, 0x7a2430, 0x5b3a7a, 0x3d4f6a, 0x8a6a2a];
const MUNDU = [0xf6f1e4, 0xefe6cf];
const MEN_SHIRTS = [0xf2f2f2, 0xdfe8f2, 0xb8c9de, 0x6f8fb0, 0xe8dcc8, 0x9a3b3b, 0x3f6b4a, 0x2d2d30, 0xc49a6c, 0x5a6e8a];
const MEN_PANTS = [0x2b2f38, 0x4a4a52, 0x2b3a55, 0x6b5a45, 0xc8b89a, 0x1f2a3a];
const TOPS = [0xe91e63, 0xffffff, 0x212121, 0x3f51b5, 0xffeb3b, 0x009688, 0xff5722, 0x9c27b0];
const JEANS = [0x2b3a55, 0x1f2a3a, 0x3a4a6a, 0x111111];
const TURBANS = [0xff9933, 0x1a237e, 0xffffff, 0x000000, 0xc62828, 0xf9a825, 0x00695c];
const BURQA = [0x111111, 0x161618, 0x1c1c2a];
const HIJAB = [0x111111, 0x1c1c2a, 0x3e2723, 0x37474f, 0x4a148c];
const BINDI = [0xb0102a, 0x8a0c22, 0xc2185b];
const TILAK = [0xe25822, 0xd2232a, 0xf0ece0];
const CROSS = 0xd4af37;
const RED_SINDOOR = 0xc0142a;

interface PoolWeights {
  women: [Outfit, number][];
  men: [Outfit, number][];
  /** extra weight toward deeper skin tones (0 = even) */
  deep: number;
}

const POOLS: Record<'india-west' | 'india-south', PoolWeights> = {
  'india-west': {
    women: [['saree', 34], ['salwar', 34], ['western', 22], ['burqa', 10]],
    men: [['western', 62], ['kurta', 22], ['turban', 5], ['lungi', 2]],
    deep: 0.15,
  },
  'india-south': {
    women: [['saree', 46], ['salwar', 28], ['western', 18], ['burqa', 8]],
    men: [['western', 52], ['lungi', 24], ['kurta', 16], ['turban', 2]],
    deep: 0.4,
  },
};

type Rand = () => number;
const pickFrom = <T,>(r: Rand, a: readonly T[]): T => a[Math.min(a.length - 1, Math.floor(r() * a.length))];
function weighted<T>(r: Rand, list: [T, number][]): T {
  const total = list.reduce((s, [, w]) => s + w, 0);
  let x = r() * total;
  for (const [v, w] of list) if ((x -= w) < 0) return v;
  return list[list.length - 1][0];
}

/** The existing US look (same ranges as CharacterRig.randomAppearance), seeded. */
function usAppearance(r: Rand): Appearance {
  const skin = pickFrom(r, US_SKINS);
  const shirt = pickFrom(r, US_SHIRTS);
  return {
    skin, shirt, sleeve: r() < 0.55 ? skin : shirt, pants: pickFrom(r, US_PANTS), shoes: pickFrom(r, [0x1a1a1a, 0x3a2a1a, 0xe8e8e8, 0x5a1a1a]),
    hair: pickFrom(r, US_HAIRS), eyes: 0x1a1a1a,
    height: 0.92 + r() * 0.14, width: 0.9 + r() * 0.2,
    hairStyle: r() < 0.12 ? 2 : r() < 0.3 ? 1 : 0,
  };
}

const GLAM_TOPS = [0xd81b60, 0x111111, 0xffffff, 0xc62828, 0x6a1b9a, 0xff6f00, 0x00897b, 0xf8bbd0];
const GLAM_SKIRTS = [0x111111, 0x1a237e, 0x880e4f, 0xf5f5f5, 0x3e2723];
const JACKETS = [0x111111, 0x263238, 0x4e342e, 0x1a237e, 0x8d6e63, 0xeeeeee, 0x37474f];
const GOLD = 0xd4af37;

/**
 * Street style for young adults in western wear: fitted, bold colours, shades. Women: a bold
 * top, a short skirt or slim jeans, heels, a gold chain; men: a styled quiff, an open jacket,
 * a slimmer build. Mutates `a`.
 */
export function applyGlam(a: Appearance, female: boolean, r: Rand): void {
  const extras = (a.extras ??= []);
  if (female) {
    a.shirt = pickFrom(r, GLAM_TOPS);
    a.sleeve = r() < 0.7 ? a.skin : a.shirt;
    a.hairStyle = 1;
    a.height = 0.95 + r() * 0.06;
    a.width = 0.84 + r() * 0.06;
    a.shoes = r() < 0.5 ? 0x111111 : 0xb71c1c;
    if (r() < 0.55) {
      const c = pickFrom(r, GLAM_SKIRTS);
      a.pants = a.skin; // bare legs below the skirt
      extras.push({ kind: 'skirtShort', color: c });
    } else a.pants = pickFrom(r, [0x111111, 0x1f2a3a, 0x2b3a55]);
    if (r() < 0.6) extras.push({ kind: 'chain', color: GOLD });
  } else {
    a.shirt = pickFrom(r, [0xffffff, 0x111111, 0x1a237e, 0x263238, 0xb0bec5]);
    a.sleeve = a.shirt;
    a.pants = pickFrom(r, [0x111111, 0x1f2a3a, 0x37474f, 0xc8b89a]);
    a.height = 1.0 + r() * 0.06;
    a.width = 0.98 + r() * 0.08;
    a.hairStyle = 0;
    for (let i = extras.length - 1; i >= 0; i--) if (extras[i].kind === 'moustache' || extras[i].kind === 'tilak') extras.splice(i, 1);
    extras.push({ kind: 'quiff', color: a.hair });
    if (r() < 0.7) extras.push({ kind: 'jacket', color: pickFrom(r, JACKETS) });
    if (r() < 0.25) extras.push({ kind: 'chain', color: GOLD });
  }
  if (r() < 0.5) extras.push({ kind: 'sunglasses', color: 0x0c0c0c });
}

/** about this share of young adults in western wear dress up */
export const GLAM_SHARE = 0.22;

/** Pick a look from a pool; `r` is a [0,1) random source (e.g. mulberry32) so it's reproducible. */
export function generateAppearance(pool: PeoplePool, r: Rand): Appearance & { outfit?: Outfit; female?: boolean } {
  if (pool === 'us') {
    const a = usAppearance(r);
    const female = a.hairStyle === 1;
    if (r() < GLAM_SHARE) applyGlam(a, female, r);
    return a;
  }
  const P = POOLS[pool];
  const female = r() < 0.5;
  // skew toward the deeper end of the range by `deep`
  const u = Math.min(0.9999, Math.pow(r(), 1 - P.deep * 0.6));
  const skin = INDIA_SKINS[Math.floor(u * INDIA_SKINS.length)];
  const elder = r() < 0.14;
  const hair = elder ? pickFrom(r, GREY_HAIR) : pickFrom(r, INDIA_HAIR);
  const outfit = weighted(r, female ? P.women : P.men);
  const extras: Extra[] = [];
  const a: Appearance & { outfit: Outfit; female: boolean } = {
    skin, shirt: 0xffffff, sleeve: skin, pants: 0x333333, shoes: pickFrom(r, SHOES), hair, eyes: 0x15100c,
    height: female ? 0.9 + r() * 0.09 : 0.94 + r() * 0.1,
    width: female ? 0.86 + r() * 0.14 : 0.9 + r() * 0.18,
    hairStyle: female ? 1 : r() < (elder ? 0.25 : 0.05) ? 2 : 0,
    extras, outfit, female,
  };
  const south = pool === 'india-south';
  switch (outfit) {
    case 'saree': {
      const c = pickFrom(r, SAREE);
      a.shirt = r() < 0.5 ? c : pickFrom(r, SAREE); // blouse (choli)
      a.sleeve = skin; // short sleeves
      a.pants = c;
      extras.push({ kind: 'skirtLong', color: c }, { kind: 'pallu', color: c });
      break;
    }
    case 'salwar': {
      a.shirt = pickFrom(r, KAMEEZ);
      a.sleeve = r() < 0.7 ? a.shirt : skin;
      a.pants = r() < 0.6 ? pickFrom(r, SALWAR) : a.shirt;
      extras.push({ kind: 'tunic', color: a.shirt });
      if (r() < 0.12) {
        a.hairStyle = 2;
        extras.push({ kind: 'hijab', color: pickFrom(r, HIJAB) });
      } else if (r() < 0.75) extras.push({ kind: 'dupatta', color: pickFrom(r, DUPATTA) });
      break;
    }
    case 'burqa': {
      const c = pickFrom(r, BURQA);
      a.shirt = a.sleeve = a.pants = c;
      a.hairStyle = 2;
      extras.push({ kind: 'skirtLong', color: c }, { kind: 'hijab', color: c });
      break;
    }
    case 'kurta': {
      a.shirt = a.sleeve = pickFrom(r, KURTA);
      a.pants = pickFrom(r, PYJAMA);
      extras.push({ kind: 'tunic', color: a.shirt });
      if (r() < 0.3) {
        a.hairStyle = 2;
        extras.push({ kind: 'skullcap', color: 0xf4f2ec });
        extras.push({ kind: 'beard', color: hair });
      }
      break;
    }
    case 'lungi': {
      a.shirt = pickFrom(r, MEN_SHIRTS);
      a.sleeve = r() < 0.5 ? skin : a.shirt;
      const c = south && r() < 0.5 ? pickFrom(r, MUNDU) : pickFrom(r, LUNGI);
      a.pants = c;
      a.shoes = 0x5a3a22; // chappals
      extras.push({ kind: 'wrapLong', color: c });
      break;
    }
    case 'turban': {
      a.shirt = pickFrom(r, r() < 0.4 ? KURTA : MEN_SHIRTS);
      a.sleeve = a.shirt;
      a.pants = pickFrom(r, MEN_PANTS);
      a.hairStyle = 2;
      extras.push({ kind: 'turban', color: pickFrom(r, TURBANS) }, { kind: 'beard', color: hair });
      break;
    }
    case 'western':
    default: {
      if (female) {
        a.shirt = pickFrom(r, TOPS);
        a.sleeve = r() < 0.5 ? skin : a.shirt;
        a.pants = pickFrom(r, JEANS);
        if (r() < 0.25) a.hairStyle = 0; // shorter hair
      } else {
        a.shirt = pickFrom(r, MEN_SHIRTS);
        a.sleeve = r() < 0.55 ? skin : a.shirt;
        a.pants = pickFrom(r, MEN_PANTS);
      }
      break;
    }
  }
  // hair and face details
  if (female && a.hairStyle !== 2 && outfit !== 'western') extras.push({ kind: r() < 0.5 ? 'braid' : 'bun', color: hair });
  if (female && (outfit === 'saree' || outfit === 'salwar')) {
    if (r() < 0.6) extras.push({ kind: 'bindi', color: pickFrom(r, BINDI) });
    if (outfit === 'saree' && r() < (south ? 0.25 : 0.45)) extras.push({ kind: 'sindoor', color: RED_SINDOOR });
  }
  if (!female && outfit !== 'turban' && !extras.some((e) => e.kind === 'beard')) {
    if (r() < 0.45) extras.push({ kind: 'moustache', color: hair });
    else if (r() < 0.2) extras.push({ kind: 'beard', color: hair });
  }
  if ((outfit === 'western' || outfit === 'kurta' || outfit === 'lungi') && !female && r() < (south ? 0.14 : 0.1)) {
    if (!extras.some((e) => e.kind === 'skullcap')) extras.push({ kind: 'tilak', color: pickFrom(r, TILAK) });
  }
  if (outfit !== 'burqa' && r() < 0.05) extras.push({ kind: 'pendant', color: CROSS });
  if (outfit === 'western' && !elder && r() < GLAM_SHARE * 1.4) applyGlam(a, female, r);
  return a;
}

/** Police uniform: navy in the US-like city, khaki in the Indian cities. */
export function copLook(pool: PeoplePool, r: Rand): Appearance {
  if (pool === 'us') {
    const skin = pickFrom(r, US_SKINS);
    return { skin, shirt: 0x1f3a6b, sleeve: 0x1f3a6b, pants: 0x111a2a, shoes: 0x0a0a0a, hair: pickFrom(r, US_HAIRS), eyes: 0x1a1a1a, height: 1, width: 1.05, hairStyle: 0 };
  }
  const skin = INDIA_SKINS[Math.floor(r() * INDIA_SKINS.length)];
  const hair = pickFrom(r, INDIA_HAIR);
  const extras: Extra[] = [{ kind: 'moustache', color: hair }];
  return { skin, shirt: 0xb39b6b, sleeve: 0xb39b6b, pants: 0xa88f5f, shoes: 0x2a1a10, hair, eyes: 0x15100c, height: 1, width: 1.05, hairStyle: 0, extras };
}
