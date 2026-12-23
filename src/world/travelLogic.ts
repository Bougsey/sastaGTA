/**
 * Pure travel rules (unit tested in tests/travel.test.ts): tickets, passport + visas,
 * airport security and the "no papers" status you get from sneaking in by boat.
 *
 * Money is one internal number (the player's cash, in "dollars"); other countries just
 * show it converted to their currency (cosmetic, see EXCHANGE). In-game days come from the
 * day/night clock (see advanceDay), so a visa "valid 5 days" lasts five in-game midnights.
 */
import { CITIES, COUNTRIES, DEFAULT_CITY, type CityId, type CountryId } from './theme';

export type TravelMode = 'flight' | 'ferry';
/** how the player arrived in the current city (boat = smuggled in on your own boat) */
/** 'plane' / 'heli': you flew yourself in over the city (no passport control) */
export type ArrivalKind = 'airport' | 'ferry' | 'boat' | 'plane' | 'heli';

export interface TravelState {
  /** passport country */
  home: CountryId;
  /** visa expiry (in-game day number, exclusive) per country */
  visas: Partial<Record<CountryId, number>>;
  /** entered without papers (by your own boat): airport security arrests on sight */
  illegal: Partial<Record<CountryId, boolean>>;
  /** in-game day counter (fractional: day + timeOfDay / 24) */
  day: number;
  /** number of trips taken (stats / flavour) */
  trips: number;
  /** cities visited at least once */
  visited: CityId[];
}

/** units of local currency per internal dollar (cosmetic conversion) */
export const EXCHANGE: Record<CountryId, number> = { usa: 1, india: 80 };
export const VISA_PRICE = 250;
export const VISA_DAYS = 5;
/** "regularise your status" fine at the consulate (clears the no-papers flag) */
export const AMNESTY_FINE = 900;
export const FLIGHT_INTERNATIONAL = 420;
export const FLIGHT_DOMESTIC = 140;
export const FERRY_PRICE = 160;

/** A fresh passport. New games start in India; `start` is the city you begin in. */
export function createTravel(home: CountryId = CITIES[DEFAULT_CITY].country, start: CityId = home === 'usa' ? 'sasta' : DEFAULT_CITY): TravelState {
  return { home, visas: {}, illegal: {}, day: 0, trips: 0, visited: [start] };
}

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isCountry = (v: unknown): v is CountryId => typeof v === 'string' && v in COUNTRIES;
const isCity = (v: unknown): v is CityId => typeof v === 'string' && v in CITIES;

/** Validates untrusted save data (falls back to a fresh passport of the country the save is in). */
export function validateTravel(o: unknown, city: CityId = DEFAULT_CITY): TravelState {
  const t = createTravel(CITIES[city].country, city);
  if (!o || typeof o !== 'object') return t;
  const r = o as Record<string, unknown>;
  if (isCountry(r.home)) t.home = r.home;
  if (num(r.day) && r.day >= 0) t.day = r.day;
  if (num(r.trips) && r.trips >= 0) t.trips = Math.floor(r.trips);
  if (r.visas && typeof r.visas === 'object') {
    for (const [k, v] of Object.entries(r.visas as Record<string, unknown>)) if (isCountry(k) && num(v)) t.visas[k] = v;
  }
  if (r.illegal && typeof r.illegal === 'object') {
    for (const [k, v] of Object.entries(r.illegal as Record<string, unknown>)) if (isCountry(k) && v === true) t.illegal[k] = true;
  }
  if (Array.isArray(r.visited)) {
    const v = r.visited.filter(isCity);
    t.visited = v.length ? [...new Set(v)] : [city];
  }
  return t;
}

/**
 * Advance the in-game day from the clock: `prevTod` → `tod` (hours, 0..24). A big backwards
 * jump means the clock wrapped past midnight. Returns the new fractional day.
 */
export function advanceDay(day: number, prevTod: number, tod: number): number {
  const whole = Math.floor(day);
  if (tod < prevTod - 12) return whole + 1 + tod / 24;
  return whole + tod / 24;
}

// ------------------------------------------------------------------ money
export function toLocal(amount: number, country: CountryId): number {
  return Math.round(amount * EXCHANGE[country]);
}

/** "$1,250" / "₹1,00,000"-ish (plain grouping; it's flavour) */
export function formatMoney(amount: number, country: CountryId): string {
  const c = COUNTRIES[country];
  return `${c.currencySymbol}${toLocal(amount, country).toLocaleString('en-US')}`;
}

// ------------------------------------------------------------------ routes
export interface Route {
  to: CityId;
  mode: TravelMode;
  /** internal dollars */
  price: number;
  /** flavour text for the menu */
  duration: string;
}

export function sameCountry(a: CityId, b: CityId): boolean {
  return CITIES[a].country === CITIES[b].country;
}

/** The ferry links two coastal cities in different countries (both with `landmarks.ferry`). */
export function ferryPartner(city: CityId): CityId | null {
  if (!CITIES[city].landmarks.ferry) return null;
  for (const c of Object.values(CITIES)) if (c.id !== city && c.landmarks.ferry) return c.id;
  return null;
}

export function ticketPrice(from: CityId, to: CityId, mode: TravelMode): number {
  if (mode === 'ferry') return FERRY_PRICE;
  return sameCountry(from, to) ? FLIGHT_DOMESTIC : FLIGHT_INTERNATIONAL;
}

/** Everything you can book from `from` in this mode (flights: every other city with an airport). */
export function routesFrom(from: CityId, mode: TravelMode): Route[] {
  if (mode === 'ferry') {
    const to = ferryPartner(from);
    return to ? [{ to, mode, price: ticketPrice(from, to, mode), duration: 'about 9 hours at sea' }] : [];
  }
  if (!CITIES[from].landmarks.airport) return [];
  return Object.values(CITIES)
    .filter((c) => c.id !== from && c.landmarks.airport)
    .map((c) => ({ to: c.id, mode, price: ticketPrice(from, c.id, mode), duration: sameCountry(from, c.id) ? '1 h 50 min' : '16 h, one stop' }));
}

// ------------------------------------------------------------------ papers
export function visaNeeded(t: TravelState, country: CountryId): boolean {
  return country !== t.home && COUNTRIES[country].visaRequired;
}

export function hasValidVisa(t: TravelState, country: CountryId): boolean {
  const e = t.visas[country];
  return e !== undefined && t.day < e;
}

/** Whole in-game days left on a visa (0 = none / expired). */
export function visaDaysLeft(t: TravelState, country: CountryId): number {
  const e = t.visas[country];
  return e === undefined ? 0 : Math.max(0, Math.ceil(e - t.day));
}

export type VisaResult = 'ok' | 'notNeeded' | 'broke' | 'stillValid';

/** Buy (or renew) a visa: valid VISA_DAYS from now. Renewing is allowed on the last day. */
export function buyVisa(t: TravelState, country: CountryId, money: number): { result: VisaResult; cost: number } {
  if (!visaNeeded(t, country)) return { result: 'notNeeded', cost: 0 };
  if (visaDaysLeft(t, country) > 1) return { result: 'stillValid', cost: 0 };
  if (money < VISA_PRICE) return { result: 'broke', cost: 0 };
  t.visas[country] = Math.floor(t.day) + VISA_DAYS;
  return { result: 'ok', cost: VISA_PRICE };
}

/** Pay the fine at the consulate to clear the no-papers status in `country`. */
export function payAmnesty(t: TravelState, country: CountryId, money: number): 'ok' | 'notNeeded' | 'broke' {
  if (!t.illegal[country]) return 'notNeeded';
  if (money < AMNESTY_FINE) return 'broke';
  delete t.illegal[country];
  return 'ok';
}

export type BoardResult = 'ok' | 'sameCity' | 'noRoute' | 'wanted' | 'illegal' | 'noVisa' | 'visaExpired' | 'broke';

export interface BoardCheck {
  from: CityId;
  to: CityId;
  mode: TravelMode;
  stars: number;
  money: number;
}

/**
 * Can the player board? Order matters for the message: security (wanted, no papers) first,
 * then immigration at the destination (visa), then the ticket desk (cash).
 */
export function canBoard(t: TravelState, c: BoardCheck): BoardResult {
  if (c.from === c.to) return 'sameCity';
  if (!routesFrom(c.from, c.mode).some((r) => r.to === c.to)) return 'noRoute';
  if (c.stars >= 1) return 'wanted';
  if (t.illegal[CITIES[c.from].country]) return 'illegal';
  const dest = CITIES[c.to].country;
  if (visaNeeded(t, dest) && !hasValidVisa(t, dest)) return t.visas[dest] !== undefined ? 'visaExpired' : 'noVisa';
  if (c.money < ticketPrice(c.from, c.to, c.mode)) return 'broke';
  return 'ok';
}

export const BOARD_MESSAGES: Record<Exclude<BoardResult, 'ok'>, string> = {
  sameCity: 'You are already here',
  noRoute: 'No such route from here',
  wanted: 'Airport security: you are wanted. Lose the cops first',
  illegal: 'Airport security: no entry stamp in your passport!',
  noVisa: 'Immigration: you need a visa. Get one at the consulate counter',
  visaExpired: 'Immigration: your visa has expired. Renew it at the consulate counter',
  broke: 'Not enough cash for the ticket',
};

/**
 * The trip happened: update papers. Leaving a country by any means clears its no-papers
 * flag (you're gone); arriving by your own boat in a foreign country sets it.
 */
export function completeTrip(t: TravelState, from: CityId, to: CityId, how: ArrivalKind): void {
  const a = CITIES[from].country, b = CITIES[to].country;
  if (a !== b) delete t.illegal[a];
  if ((how === 'boat' || how === 'plane' || how === 'heli') && b !== t.home && a !== b && !hasValidVisa(t, b)) t.illegal[b] = true;
  t.trips++;
  if (!t.visited.includes(to)) t.visited.push(to);
}

/** Where a smuggling run by boat from `from` ends up (the ferry partner), or null. */
export function smuggleTarget(from: CityId): CityId | null {
  return ferryPartner(from);
}

/** Debug: a valid visa for every foreign country. */
export function grantAllVisas(t: TravelState): void {
  for (const c of Object.keys(COUNTRIES) as CountryId[]) if (visaNeeded(t, c)) t.visas[c] = Math.floor(t.day) + VISA_DAYS;
}

/** Flying yourself into `to` without a valid visa (and not coming home) is an airspace violation. */
export function airspaceViolation(t: TravelState, from: CityId, to: CityId): boolean {
  const a = CITIES[from].country, b = CITIES[to].country;
  return a !== b && b !== t.home && visaNeeded(t, b) && !hasValidVisa(t, b);
}
