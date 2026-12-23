/**
 * Advertising sold directly (no ad network): brands on the city's billboards and on the sponsor
 * card shown when Google has no ad to give. Pure data + rules, unit tested.
 *
 * To put a paying brand in the game, add an entry to SPONSORS and deploy. Everything else on the
 * boards is made up.
 */
import type { CityId, CountryId } from '../world/theme';

export interface Sponsor {
  id: string;
  /** big line on the board */
  name: string;
  /** small line under it */
  line: string;
  /** https:// link behind the sponsor card's button (boards aren't clickable) */
  url: string;
  bg: string;
  fg: string;
  accent: string;
  /** first and last day, YYYY-MM-DD */
  from: string;
  until: string;
  on: ('boards' | 'card')[];
  /** leave out for every city */
  cities?: CityId[];
}

export const SPONSORS: readonly Sponsor[] = [
  // { id: 'acme-2027', name: 'ACME CHAI', line: 'Two cutting, one price', url: 'https://example.com', bg: '#7a1f1f', fg: '#fff3d6', accent: '#ffb020', from: '2027-01-01', until: '2027-01-31', on: ['boards', 'card'] },
];

export function activeSponsors(day: string, on: 'boards' | 'card', city?: CityId, list: readonly Sponsor[] = SPONSORS): Sponsor[] {
  return list.filter((s) => s.on.includes(on) && s.from <= day && day <= s.until && /^https:\/\//.test(s.url) && (!s.cities || !city || s.cities.includes(city)));
}

export type BoardDesign = Pick<Sponsor, 'name' | 'line' | 'bg' | 'fg' | 'accent'> & { sold?: boolean };

const HOUSE: BoardDesign = { name: 'YOUR AD HERE', line: 'sasta-city.vercel.app/advertise', bg: '#101820', fg: '#ffffff', accent: '#3ef0c8' };

/** while there's no address to sell from */
const PLUG: BoardDesign = { name: 'SASTA CITY', line: 'You are here. Sorry', bg: '#101820', fg: '#ffffff', accent: '#3ef0c8' };

/** made-up brands and films */
const FILLER: Record<CountryId, BoardDesign[]> = {
  india: [
    { name: 'PHATAFAT NOODLES', line: 'Do minute? Ek minute!', bg: '#f2b90c', fg: '#a3160f', accent: '#a3160f' },
    { name: 'DIL KA DRIVER 2', line: 'Iss Diwali, brake fail. In cinemas now', bg: '#3b0d3f', fg: '#ffd76a', accent: '#ff4d6d' },
    { name: 'SHAADI PALACE', line: 'AC hall · 1,000 guests · free parking (no parking)', bg: '#8c1238', fg: '#ffe9c2', accent: '#ffc247' },
    { name: 'THANDA MASALA SODA', line: 'Garmi ko bolo bye', bg: '#0d6b4f', fg: '#ffffff', accent: '#ffe14d' },
    { name: 'TOPPER CLASSES', line: 'Ranks 1 to 9,999 are all our students', bg: '#123a8c', fg: '#ffffff', accent: '#ffcf33' },
    { name: 'SONA CHANDI JEWELLERS', line: 'Making charges: we will discuss', bg: '#2b1a06', fg: '#ffd36b', accent: '#ffd36b' },
    { name: 'GATI SCOOTERS', line: '62 km/l*   *downhill', bg: '#e85d1f', fg: '#ffffff', accent: '#1d1d1d' },
  ],
  usa: [
    { name: 'BIG HAL\'S USED CARS', line: 'Most of them start', bg: '#c4171d', fg: '#ffffff', accent: '#ffd02e' },
    { name: 'BURGER BARN', line: 'Now with 40% more bun', bg: '#f5a800', fg: '#5a1a00', accent: '#5a1a00' },
    { name: 'SECOND CHANCE BAIL', line: 'You call. We sigh. You\'re out', bg: '#14284b', fg: '#ffffff', accent: '#ff5a4d' },
    { name: 'NITRO FIZZ', line: 'Sleep is a subscription. Cancel it', bg: '#0b0f0c', fg: '#7dff4a', accent: '#7dff4a' },
    { name: 'SLICK MATTRESS CO', line: 'Closing down sale, 14th year', bg: '#1f7a8c', fg: '#ffffff', accent: '#ffe66d' },
    { name: 'FAST LANE 9', line: 'This time it\'s parallel parking', bg: '#240046', fg: '#ff9e00', accent: '#ff006e' },
    { name: 'DEWEY & HOWE LAW', line: 'Hurt in a chase? Not your fault', bg: '#e8e4d8', fg: '#1b2a41', accent: '#b23a48' },
  ],
};

export const BOARD_DESIGNS = 8;
/** The eight pictures up in a city: paying brands first, one house ad, made-up ones for the rest. `selling`: /advertise exists. */
export function boardDesigns(country: CountryId, day: string, city?: CityId, list: readonly Sponsor[] = SPONSORS, selling = true): BoardDesign[] {
  const paid = activeSponsors(day, 'boards', city, list).slice(0, BOARD_DESIGNS - 1).map((s) => ({ ...s, sold: true }));
  return [...paid, selling ? HOUSE : PLUG, ...FILLER[country]].slice(0, BOARD_DESIGNS);
}

/** Which design each board shows: every sold one gets twice the boards a made-up one does. */
export function assignBoards(n: number, designs: readonly BoardDesign[]): number[] {
  const deck = designs.flatMap((d, i) => (d.sold ? [i, i] : [i]));
  // step through the deck with a stride, so neighbours differ
  const stride = [5, 3, 7, 1].find((k) => gcd(k, deck.length) === 1)!;
  return Array.from({ length: n }, (_, k) => deck[(k * stride) % deck.length]);
}
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);

/** today as YYYY-MM-DD in the player's time zone */
export function today(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export interface SponsorCard { name: string; line: string; url: string; cta: string; bg: string; fg: string; accent: string; sold: boolean }

/** What the full-screen card shows: a paying sponsor if there is one (they take turns), else ours. */
export function pickCard(day: string, turn: number, city?: CityId, list: readonly Sponsor[] = SPONSORS, selling = true): SponsorCard {
  const s = activeSponsors(day, 'card', city, list);
  if (s.length) return { ...s[turn % s.length], cta: 'Visit sponsor', sold: true };
  return selling && turn % 2
    ? { name: 'Your brand, in the middle of the traffic', line: 'Billboards and this screen are for sale.', url: 'https://sasta-city.vercel.app/advertise', cta: 'Advertise here', bg: '#101820', fg: '#ffffff', accent: '#3ef0c8', sold: false }
    : { name: 'Know someone who drives like this?', line: 'Send them Sasta City. Free, in the browser, no download.', url: 'https://sasta-city.vercel.app/', cta: 'Open in a new tab', bg: '#3b0d3f', fg: '#ffd76a', accent: '#ff4d6d', sold: false };
}
