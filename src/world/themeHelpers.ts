/**
 * Small theme-aware helpers (pure). Keeps theme.ts a plain data contract.
 */
import type { DistrictId } from './CityGen';
import { COUNTRIES, type CityTheme } from './theme';

/** Display name of a district role in this city ("industrial" → "Ironworks" / "Dharavi-pada"). */
export function districtName(theme: CityTheme, id: DistrictId): string {
  return theme.districts[id].name;
}

/** All four display names, keyed by role. */
export function districtNames(theme: CityTheme): Record<DistrictId, string> {
  return {
    downtown: theme.districts.downtown.name,
    suburbs: theme.districts.suburbs.name,
    industrial: theme.districts.industrial.name,
    waterfront: theme.districts.waterfront.name,
  };
}

/** "Sasta City · United Free States" */
export function cityTitle(theme: CityTheme): string {
  return `${theme.name} · ${COUNTRIES[theme.country].name}`;
}

/**
 * City-specific systems that aren't in the theme's landmark list. The stunt park and the
 * unique stunt jumps are a US-city thing; the ferry terminal (and sailing off to another
 * country in your own boat) needs `landmarks.ferry`.
 */
export interface CityFeatures {
  stuntPark: boolean;
  ferry: boolean;
  airport: boolean;
}

export function cityFeatures(theme: CityTheme): CityFeatures {
  return { stuntPark: theme.country === 'usa', ferry: theme.landmarks.ferry, airport: theme.landmarks.airport };
}

/** Layout parameters for a theme; `sizeOverride` is the dev `?size=N` grid size (5..15). */
export function layoutParams(theme: CityTheme, sizeOverride?: number | null): { seed: number; n: number; blockSize: number; roadWidth: number } {
  const n = sizeOverride != null && Number.isFinite(sizeOverride) && sizeOverride >= 5 && sizeOverride <= 15 ? Math.round(sizeOverride) : theme.n;
  return { seed: theme.seed, n, blockSize: theme.blockSize, roadWidth: theme.roadWidth };
}
