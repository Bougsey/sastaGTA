/**
 * Street trouble and street life (pure rules, unit tested; ai/StreetLife.ts runs them).
 *
 * Sasta City (US) is rough: muggings, armed hold-ups and crew shootouts break out around you all
 * the time, and stepping in pays. The Indian cities are mostly noise: now and then two people come
 * to blows over a dented scooter and you can pull them apart; people beg outside temples and at
 * signals, and you can give.
 *
 * Who does what is never about how someone looks: the crooks, victims, cops and bystanders all come
 * out of the same mixed crowd (`crookLook` changes clothes only), and only masks, hoodies and crew
 * colours mark a crook.
 */
import type { Appearance } from '../character/CharacterRig';
import type { CountryId } from '../world/theme';

export type TroubleKind = 'mugging' | 'robbery' | 'shootout' | 'brawl';

/** seconds between events (random in this range) */
export const TROUBLE_GAP: Record<CountryId, [number, number]> = { usa: [24, 55], india: [110, 210] };

const WEIGHTS: Record<CountryId, [TroubleKind, number][]> = {
  usa: [['mugging', 42], ['robbery', 33], ['shootout', 25]],
  india: [['brawl', 100]],
};

export function pickTrouble(country: CountryId, r: number): TroubleKind {
  const list = WEIGHTS[country];
  let x = r * list.reduce((s, [, w]) => s + w, 0);
  for (const [k, w] of list) if ((x -= w) < 0) return k;
  return list[0][0];
}

export function troubleGap(country: CountryId, r: number): number {
  const [a, b] = TROUBLE_GAP[country];
  return a + r * (b - a);
}

/** how far from the player it starts, and when it's written off */
export const START_DIST: [number, number] = [22, 60];
export const GIVE_UP_DIST = 130;
export const MUG_TIME = 13;
/** robbers come out of the shop, cover the door this long, then run */
export const COVER_TIME = 6;
export const COPS_ARRIVE = 9;
export const RUN_TIME = 40;
export const SHOOTOUT_TIME = 32;
export const BRAWL_TIME = 40;
/** a crook who sees you this close on foot decides: shoot or run */
export const NOTICE_DIST = 9;
export const SHOOT_BACK = 0.55;

/** reward (internal dollars) + XP per crook dealt with; taking them alive pays more */
export function troubleReward(kind: TroubleKind, alive: boolean): { money: number; xp: number } {
  if (kind === 'brawl') return { money: 0, xp: 40 };
  const base = kind === 'robbery' ? 70 : kind === 'mugging' ? 45 : 30;
  return { money: alive ? Math.round(base * 1.3) : base, xp: (kind === 'robbery' ? 60 : 45) + (alive ? 20 : 0) };
}

/** hit chance of a street shooter at `d` metres: wild, so gunfights last */
export function streetAim(d: number, cop: boolean): number {
  return Math.max(0.05, (cop ? 0.34 : 0.22) * (1 - d / 60));
}

/** grey or white hair: grandparents don't run with a crew */
export function greying(a: Appearance): boolean {
  const c = [a.hair >> 16, (a.hair >> 8) & 255, a.hair & 255];
  return Math.min(...c) > 110 && Math.max(...c) - Math.min(...c) < 40;
}

/** who gets cast in a brawl: short hair, not grey, no skirt or saree */
export function scuffler(a: Appearance): boolean {
  return a.hairStyle !== 1 && !greying(a) && !(a.extras ?? []).some((e) => /saree|skirt|hijab|dupatta|kurti|bindi|sindoor/i.test(e.kind));
}

const HOODIES = [0x1b1d22, 0x2f3338, 0x3a2430, 0x23303d, 0x40382c];
/** two rival crews, told apart by bandana and shirt */
export const CREWS = [
  { name: 'Eastside Vipers', color: 0x2f9e58 },
  { name: 'Dockyard Kings', color: 0x7a3fc4 },
] as const;

/** Dresses anyone as a crook: mask and dark hoodie, or crew colours. Skin, hair and build stay theirs. */
export function crookLook(a: Appearance, r: number, crew = -1): Appearance {
  const hood = HOODIES[Math.floor(r * HOODIES.length) % HOODIES.length];
  const extras = (a.extras ?? []).filter((e) => e.kind !== 'sunglasses' && e.kind !== 'skirtShort');
  if (crew >= 0) {
    const c = CREWS[crew % CREWS.length].color;
    return { ...a, shirt: c, sleeve: r < 0.5 ? c : a.skin, pants: 0x1f2329, hat: 5, hatColor: c, extras: [...extras, { kind: 'bandana', color: c }] };
  }
  return { ...a, shirt: hood, sleeve: hood, pants: 0x22262d, shoes: 0x111111, hat: 6, hatColor: 0x141518, extras: [...extras, { kind: 'balaclava', color: 0x141518 }] };
}

// ------------------------------------------------------------------ giving
export interface AlmsSpot { x: number; z: number; yaw: number; where: 'temple' | 'signal' }

/** People ask for help beside places of worship and at a few signals; never two in the same spot. */
export function almsSpots(worship: readonly { entry: { x: number; z: number; nx: number; nz: number } }[], corners: readonly { x: number; z: number; yaw: number }[]): AlmsSpot[] {
  const out: AlmsSpot[] = [];
  const add = (s: AlmsSpot) => {
    if (out.every((o) => Math.hypot(o.x - s.x, o.z - s.z) > 1.6)) out.push(s);
  };
  for (const w of worship) {
    const { x, z, nx, nz } = w.entry;
    // sitting along the wall either side of the gate, facing whoever walks out
    for (const side of [-1, 1]) add({ x: x + nz * side * 2.6 + nx * 0.7, z: z - nx * side * 2.6 + nz * 0.7, yaw: Math.atan2(nx, nz), where: 'temple' });
  }
  for (const c of corners) add({ ...c, where: 'signal' });
  return out;
}

/** what giving costs (internal dollars ≈ ₹10-20) and what it does for you */
export const ALMS = 0.25;
export const BLESSING_HEAL = 6;

const BLESSINGS: Record<'west' | 'south', string[]> = {
  west: ['"Bhagwan tumhara bhala kare, beta."', '"Khush raho, saheb."', '"Allah salamat rakhe."', '"Dhanyavaad, dada. Dev bhala karo."'],
  south: ['"Devaru olleyadu madli, maga."', '"Thumba thanks, saar. Chennagiri."', '"God bless you, ma."', '"Dhanyavadagalu, anna."'],
};
export function blessing(region: 'west' | 'south', r: number): string {
  const l = BLESSINGS[region];
  return l[Math.floor(r * l.length) % l.length];
}

const FIGHT_LINES = {
  start: ['"Dekh ke nahi chalata kya?!" Two drivers are at each other.', '"Mera scooter! Mera naya scooter!" A fight breaks out.', 'A queue-jumper meets a man who was first. Fists fly.'],
  stop: ['"Arre chhodo bhai, chhodo!" You pull them apart. The crowd loses interest.', '"Theek hai, theek hai…" They walk off in opposite directions, still muttering.'],
};
export const brawlLine = (when: 'start' | 'stop', r: number) => FIGHT_LINES[when][Math.floor(r * FIGHT_LINES[when].length) % FIGHT_LINES[when].length];
