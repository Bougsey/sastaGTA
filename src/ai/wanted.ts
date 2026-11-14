/**
 * Pure wanted-level logic. No three.js, no DOM, so it's fully unit-testable.
 *
 * Heat accumulates from crimes, and stars are derived from heat thresholds.
 * Stars never drop while police can see the player. Once out of sight for
 * escapeTime(stars) seconds, the level drops by one star and the timer restarts.
 */
export type CrimeType =
  | 'shotsFired'
  | 'pedAssault'
  | 'pedKilled'
  | 'copAssault'
  | 'copKilled'
  | 'carjack'
  | 'vehicleDestroyed'
  | 'hitPedWithCar'
  | 'witnessReport';

export const CRIME_HEAT: Record<CrimeType, number> = {
  shotsFired: 4,
  pedAssault: 8,
  pedKilled: 22,
  copAssault: 30,
  copKilled: 55,
  carjack: 6,
  vehicleDestroyed: 18,
  hitPedWithCar: 14,
  witnessReport: 12,
};

/** Heat needed to reach star N (index = stars). */
/** 6 and 7 stars are the army: an airspace violation, or a city-wide rampage */
export const STAR_THRESHOLDS = [0, 10, 60, 150, 300, 480, 720, 1000] as const;
export const MAX_STARS = 7;
export const MAX_HEAT = 1100;

export interface WantedState {
  heat: number;
  stars: number;
  /** seconds since police last had line of sight (only meaningful when stars > 0) */
  unseenTime: number;
  /** true while police currently see the player (HUD flashes stars) */
  seen: boolean;
  /** last known position: where police last saw the player (they search around it) */
  lkpX: number;
  lkpZ: number;
  /**
   * What the police are looking for: the id of the car they last saw you in, ON_FOOT, or
   * UNKNOWN_LOOK. Switch cars out of sight and they're still hunting the old one.
   */
  knownLook: number;
}

export const ON_FOOT = -1;
export const UNKNOWN_LOOK = 0;

/**
 * Does a unit with eyes on the player actually recognise them? Same car (or on foot as
 * reported): yes. A different car or a changed look: only up close, or after watching
 * the player for a while. `watch` = seconds of continuous line of sight.
 */
export function recognizes(knownLook: number, look: number, dist: number, watch: number): boolean {
  if (knownLook === UNKNOWN_LOOK || knownLook === look) return true;
  if (look === ON_FOOT) return dist < 20 || watch > 2;
  return dist < 12 || watch > 2.5;
}

/** Bonus escape progress for swapping rides (or getting out) while nobody is watching. */
export function swapBonus(stars: number): number {
  return escapeTime(stars) * 0.35;
}

export function createWanted(): WantedState {
  return { heat: 0, stars: 0, unseenTime: 0, seen: false, lkpX: 0, lkpZ: 0, knownLook: UNKNOWN_LOOK };
}

export function starsForHeat(heat: number): number {
  let s = 0;
  for (let i = 1; i <= MAX_STARS; i++) if (heat >= STAR_THRESHOLDS[i]) s = i;
  return s;
}

/** Applies a crime. Some crimes guarantee a minimum star level. Returns the new star count. */
export function addCrime(state: WantedState, crime: CrimeType, multiplier = 1): number {
  state.heat = Math.min(MAX_HEAT, state.heat + CRIME_HEAT[crime] * multiplier);
  let minStars = 0;
  if (crime === 'copKilled') minStars = 2;
  else if (crime === 'copAssault' || crime === 'pedKilled') minStars = 1;
  if (minStars > 0) state.heat = Math.max(state.heat, STAR_THRESHOLDS[minStars]);
  const s = starsForHeat(state.heat);
  // Stars only go up from crimes.
  if (s > state.stars) state.stars = s;
  state.unseenTime = 0;
  return state.stars;
}

/** How long the player must stay out of sight to shed one star. */
export function escapeTime(stars: number): number {
  return stars <= 0 ? 0 : 6 + stars * 3;
}

/** Radius (m) of the area police search around the last known position. */
export function searchRadius(stars: number): number {
  return stars <= 0 ? 0 : 35 + stars * 12;
}

/** Police spotted the player here. */
export function noteSighting(state: WantedState, x: number, z: number): void {
  state.lkpX = x;
  state.lkpZ = z;
}

/**
 * How fast the escape timer runs: normal inside the search area, double once you're
 * out of it, so leaving the zone is the real way to shake the cops.
 */
export function escapeRate(distFromLkp: number, stars: number): number {
  return distFromLkp > searchRadius(stars) ? 2 : 1;
}

/**
 * Advances the wanted state. Returns true if the star count changed this tick.
 */
export function updateWanted(state: WantedState, dt: number, seenByPolice: boolean, distFromLkp = 0): boolean {
  state.seen = seenByPolice && state.stars > 0;
  if (state.stars === 0) {
    // Minor heat (e.g. a few shots nobody reported) slowly cools off.
    state.heat = Math.max(0, state.heat - dt * 1.5);
    state.unseenTime = 0;
    return false;
  }
  if (seenByPolice) {
    state.unseenTime = 0;
    return false;
  }
  state.unseenTime += dt * escapeRate(distFromLkp, state.stars);
  if (state.unseenTime >= escapeTime(state.stars)) {
    state.stars -= 1;
    state.heat = STAR_THRESHOLDS[state.stars];
    state.unseenTime = 0;
    return true;
  }
  return false;
}

export function clearWanted(state: WantedState): void {
  state.lkpX = 0;
  state.lkpZ = 0;
  state.knownLook = UNKNOWN_LOOK;
  state.heat = 0;
  state.stars = 0;
  state.unseenTime = 0;
  state.seen = false;
}

export interface PoliceBudget {
  cars: number;
  officers: number;
  /** probability per shot that an officer's bullet connects */
  accuracy: number;
  /** officers start shooting on sight (vs. only chasing) */
  lethal: boolean;
  /** active roadblocks (only set up while the player is driving) */
  roadblocks: number;
  /** cruisers shoot from the car window */
  driveBy: boolean;
  /** police helicopter with a searchlight (its gunner opens fire at 5 stars) */
  heli: boolean;
  /** army soldiers hunting you on foot (6-7 stars) */
  soldiers: number;
}

export function policeBudget(stars: number): PoliceBudget {
  const s = Math.max(0, Math.min(MAX_STARS, Math.floor(stars)));
  return {
    cars: [0, 1, 1, 2, 3, 4, 5, 6][s],
    officers: [0, 2, 3, 4, 6, 8, 9, 10][s],
    accuracy: [0, 0.08, 0.12, 0.16, 0.2, 0.24, 0.26, 0.28][s],
    lethal: s >= 2,
    roadblocks: [0, 0, 0, 0, 1, 1, 2, 2][s],
    driveBy: s >= 4,
    heli: s >= 4,
    soldiers: [0, 0, 0, 0, 0, 0, 6, 10][s],
  };
}

/** Flying your own aircraft into a country you have no visa for: the army is scrambled. */
export const AIRSPACE_STARS = 6;
/** Heat that puts you at exactly `stars` (just over the threshold). */
export function heatFor(stars: number): number {
  const s = Math.max(0, Math.min(MAX_STARS, Math.floor(stars)));
  return s === 0 ? 0 : STAR_THRESHOLDS[s] + 1;
}
