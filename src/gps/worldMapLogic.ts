/**
 * Pure world-map data and rules (unit tested in tests/gps.test.ts): where the countries
 * and cities sit on the stylised world map, the routes between them, and what the player
 * needs to get from one city to another (ticket price, visa status).
 * The map is an original, made-up world: 1000 × 600 units, x east, y south.
 */
import { CITIES, type CityId, type CountryId } from '../world/theme';
import { ferryPartner, hasValidVisa, routesFrom, ticketPrice, visaDaysLeft, visaNeeded, VISA_DAYS, type TravelMode, type TravelState } from '../world/travelLogic';

export const WORLD_W = 1000;
export const WORLD_H = 600;

export const WORLD_CITIES: Record<CityId, { x: number; y: number }> = {
  sasta: { x: 262, y: 318 },
  mumbai: { x: 668, y: 322 },
  bengaluru: { x: 760, y: 428 },
};

/** country outlines (original shapes) */
export const WORLD_COUNTRIES: Record<CountryId, { label: { x: number; y: number }; shape: [number, number][] }> = {
  usa: {
    label: { x: 170, y: 190 },
    shape: [[40, 150], [110, 96], [210, 82], [300, 110], [330, 170], [300, 230], [318, 290], [270, 336], [262, 400], [210, 452], [140, 430], [96, 370], [60, 300], [30, 230]],
  },
  india: {
    label: { x: 800, y: 210 },
    shape: [[650, 150], [720, 100], [820, 92], [920, 130], [960, 210], [930, 290], [880, 330], [850, 420], [800, 520], [770, 540], [740, 480], [690, 400], [660, 330], [640, 250]],
  },
};

export function pointInPolygon(x: number, y: number, poly: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function cityAt(x: number, y: number, r = 22): CityId | null {
  let best: CityId | null = null, bd = r;
  for (const id of Object.keys(WORLD_CITIES) as CityId[]) {
    const d = Math.hypot(WORLD_CITIES[id].x - x, WORLD_CITIES[id].y - y);
    if (d < bd) { bd = d; best = id; }
  }
  return best;
}

export function countryAt(x: number, y: number): CountryId | null {
  for (const id of Object.keys(WORLD_COUNTRIES) as CountryId[]) if (pointInPolygon(x, y, WORLD_COUNTRIES[id].shape)) return id;
  return null;
}

export interface WorldRoute { a: CityId; b: CityId; mode: TravelMode; price: number }

/** Every link on the world map, each pair once per mode. */
export function worldRoutes(): WorldRoute[] {
  const out: WorldRoute[] = [];
  const ids = Object.keys(CITIES) as CityId[];
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      const a = ids[i], b = ids[j];
      if (routesFrom(a, 'flight').some((r) => r.to === b)) out.push({ a, b, mode: 'flight', price: ticketPrice(a, b, 'flight') });
      if (ferryPartner(a) === b) out.push({ a, b, mode: 'ferry', price: ticketPrice(a, b, 'ferry') });
    }
  }
  return out;
}

export type VisaStatus = 'home' | 'valid' | 'expired' | 'needed';

export function visaStatus(t: TravelState, country: CountryId): VisaStatus {
  if (!visaNeeded(t, country)) return 'home';
  if (hasValidVisa(t, country)) return 'valid';
  return t.visas[country] !== undefined ? 'expired' : 'needed';
}

export function visaText(t: TravelState, country: CountryId): string {
  const s = visaStatus(t, country);
  if (s === 'home') return 'Your passport country: no visa needed';
  if (s === 'valid') return `Visa valid: ${visaDaysLeft(t, country)} day(s) left`;
  return s === 'expired' ? 'Visa expired: renew it at the consulate counter' : `Visa needed: buy it at the consulate counter (valid ${VISA_DAYS} days)`;
}

export interface TripInfo {
  to: CityId;
  country: CountryId;
  /** ticket prices (internal dollars), null = no such route */
  flight: number | null;
  ferry: number | null;
  visa: VisaStatus;
  /** papers in order for this trip (cash is checked at the desk) */
  papersOk: boolean;
}

/** What it takes to get from `from` to `to`. */
export function tripInfo(t: TravelState, from: CityId, to: CityId): TripInfo {
  const country = CITIES[to].country;
  const flight = from !== to && routesFrom(from, 'flight').some((r) => r.to === to) ? ticketPrice(from, to, 'flight') : null;
  const ferry = from !== to && ferryPartner(from) === to ? ticketPrice(from, to, 'ferry') : null;
  const visa = visaStatus(t, country);
  return { to, country, flight, ferry, visa, papersOk: visa === 'home' || visa === 'valid' };
}

export function countryCities(c: CountryId): CityId[] {
  return (Object.keys(CITIES) as CityId[]).filter((id) => CITIES[id].country === c);
}
