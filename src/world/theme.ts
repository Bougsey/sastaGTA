/**
 * City themes: the contract every "country" plugs into (pure data, unit tested).
 *
 * The world is a small one: three cities in two countries, linked by flights (airports)
 * and a ferry. Only one city is loaded at a time; the theme decides how it's generated
 * and dressed. Names are original (no real brands); places are "-like", not replicas.
 *
 * District *roles* stay the four ids the generator already knows (`DistrictId`); a theme
 * renames them and says how each one looks (e.g. 'suburbs' in the Mumbai-like city are
 * chawls and a slum belt, 'industrial' in the Bangalore-like city is a tech park).
 */
import type { DistrictId } from './CityGen';

export type CityId = 'sasta' | 'mumbai' | 'bengaluru';
export type CountryId = 'usa' | 'india';
export type SignLanguage = 'en' | 'hi' | 'mr' | 'kn';
/** how a district is built */
export type DistrictStyle =
  | 'us-downtown' | 'us-suburb' | 'us-industrial' | 'us-harbor'
  | 'in-highrise' | 'in-chawl' | 'in-slum' | 'in-oldcity' | 'in-seaface' | 'in-techpark' | 'in-bungalow' | 'in-market';

export interface Country {
  id: CountryId;
  /** in-game names (original) */
  name: string;
  currency: string;
  currencySymbol: string;
  /** what entering needs from a visitor: none / a visa bought at the consulate */
  visaRequired: boolean;
}

export interface CityTheme {
  id: CityId;
  name: string;
  /** a nickname shown on arrival */
  tagline: string;
  country: CountryId;
  /** generator parameters (see generateCity) */
  seed: number;
  n: number;
  blockSize: number;
  roadWidth: number;
  /** district role → display name and building style */
  districts: Record<DistrictId, { name: string; style: DistrictStyle }>;
  /** shop / street sign languages, most common first */
  signs: SignLanguage[];
  /** traffic mix: vehicle config id → relative weight */
  traffic: Record<string, number>;
  /** pedestrian look pool id (see the people module) and crowd density multiplier */
  people: 'us' | 'india-west' | 'india-south';
  crowd: number;
  /** stray animals per km² of streets */
  animals: { dog: number; cat: number; rat: number; cow: number };
  /** road surface wear: share of road tiles with potholes / broken patches */
  potholes: number;
  /** street garbage (heaps, scatter, overflowing bins): 0 = clean .. 1 = a lot; scaled per district style */
  garbage: number;
  /** honking per car per minute (ambient audio) */
  honk: number;
  /** places that exist in this city */
  landmarks: {
    gunShop: boolean;
    militaryBase: boolean;
    temples: number;
    mosques: number;
    churches: number;
    gurdwaras: number;
    airport: boolean;
    ferry: boolean;
    trainLine: boolean;
    hills: boolean;
  };
  /** sky / light mood */
  climate: 'temperate' | 'tropical-humid' | 'mild-highland';
}

export const COUNTRIES: Record<CountryId, Country> = {
  usa: { id: 'usa', name: 'United Free States', currency: 'dollar', currencySymbol: '$', visaRequired: true },
  india: { id: 'india', name: 'Indus Republic', currency: 'rupee', currencySymbol: '₹', visaRequired: true },
};

export const CITIES: Record<CityId, CityTheme> = {
  sasta: {
    id: 'sasta', name: 'Sasta City', tagline: 'The city that never brakes', country: 'usa',
    seed: 1337, n: 11, blockSize: 64, roadWidth: 14,
    districts: {
      downtown: { name: 'Midtown', style: 'us-downtown' },
      suburbs: { name: 'Maple Heights', style: 'us-suburb' },
      industrial: { name: 'Ironworks', style: 'us-industrial' },
      waterfront: { name: 'Harborside', style: 'us-harbor' },
    },
    signs: ['en'],
    traffic: { sedan: 4, cab: 1.2, sports: 1, truck: 1, muscle: 1, super: 0.5, bike: 0.7 },
    people: 'us', crowd: 1,
    animals: { dog: 2, cat: 1, rat: 1, cow: 0 },
    potholes: 0.02, garbage: 0, honk: 0.3,
    landmarks: { gunShop: true, militaryBase: true, temples: 0, mosques: 1, churches: 3, gurdwaras: 0, airport: true, ferry: true, trainLine: false, hills: false },
    climate: 'temperate',
  },
  mumbai: {
    id: 'mumbai', name: 'Mayanagri', tagline: 'Maximum city, minimum space', country: 'india',
    seed: 4022, n: 11, blockSize: 52, roadWidth: 9,
    districts: {
      downtown: { name: 'Sagar Point', style: 'in-highrise' },
      suburbs: { name: 'Chawl Nagar', style: 'in-chawl' },
      industrial: { name: 'Dharavi-pada', style: 'in-slum' },
      waterfront: { name: 'Sea Face', style: 'in-seaface' },
    },
    signs: ['hi', 'mr', 'en'],
    traffic: { auto: 4, taxi: 3, scooter: 4, hatch: 3, sedan: 1, bus: 0.45, busDD: 0.25, truck: 0.5, bike: 1 },
    people: 'india-west', crowd: 2.2,
    animals: { dog: 30, cat: 14, rat: 10, cow: 5 },
    potholes: 0.18, garbage: 1, honk: 4,
    landmarks: { gunShop: true, militaryBase: false, temples: 4, mosques: 3, churches: 2, gurdwaras: 1, airport: true, ferry: true, trainLine: true, hills: false },
    climate: 'tropical-humid',
  },
  bengaluru: {
    id: 'bengaluru', name: 'Udyana Nagara', tagline: 'Garden city, traffic jams included', country: 'india',
    seed: 5600, n: 11, blockSize: 58, roadWidth: 9,
    districts: {
      downtown: { name: 'MG Circle', style: 'in-market' },
      suburbs: { name: 'Malleshwaram-halli', style: 'in-bungalow' },
      industrial: { name: 'Electronic Park', style: 'in-techpark' },
      waterfront: { name: 'Kere Side', style: 'in-oldcity' },
    },
    signs: ['kn', 'en', 'hi'],
    traffic: { auto: 4, scooter: 5, hatch: 3, sedan: 2, busKa: 0.6, truck: 0.4, bike: 1.2 },
    people: 'india-south', crowd: 1.8,
    animals: { dog: 28, cat: 12, rat: 6, cow: 7 },
    potholes: 0.14, garbage: 0.3, honk: 3,
    landmarks: { gunShop: true, militaryBase: false, temples: 5, mosques: 2, churches: 2, gurdwaras: 0, airport: true, ferry: false, trainLine: true, hills: true },
    climate: 'mild-highland',
  },
};

/** Where a new game starts. The US-like city is reached from here: by plane or ferry, with a visa. */
export const DEFAULT_CITY: CityId = 'mumbai';
/** cities a new game may start in (the home country) */
export const START_CITIES: CityId[] = ['mumbai', 'bengaluru'];

export function cityTheme(id: string | null | undefined): CityTheme {
  return (id && (CITIES as Record<string, CityTheme>)[id]) || CITIES[DEFAULT_CITY];
}

export function countryOf(city: CityId): Country {
  return COUNTRIES[CITIES[city].country];
}

/** Pick a traffic vehicle id from the theme's weighted mix (r in [0,1)). */
export function pickTraffic(theme: CityTheme, r: number): string {
  const entries = Object.entries(theme.traffic);
  const total = entries.reduce((a, [, w]) => a + w, 0);
  let x = r * total;
  for (const [id, w] of entries) {
    if ((x -= w) < 0) return id;
  }
  return entries[entries.length - 1][0];
}
