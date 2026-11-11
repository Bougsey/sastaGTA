/**
 * Pure airport + ferry-terminal placement (unit tested in tests/travel.test.ts).
 *
 * The 60 m grass margin around the city is busy: the stunt park fills the west strip, the
 * north strip is a line of kickers, the east strip's north half is a gap jump, and there's a
 * helipad and a respray garage on the east side. The airport's landside (`area`: terminal,
 * forecourt, car park) takes the free south half of the east strip, between the east
 * helipad and the seawall, facing the ring road. Its airside (`field`) lies beyond the
 * margin, east of the city wall: apron with parked airliners, taxiway, a long north–south
 * runway (planes take off south, out over the bay), hangars, the tower and a perimeter
 * fence. The city wall opens between the two (see `City`).
 *
 * Coordinates: x east, z south (the sea is at +z). Yaw 0 = facing +z.
 */
import { CITY_MARGIN } from './harborLogic';

export interface Box2 { minX: number; maxX: number; minZ: number; maxZ: number }

export interface AirportLayout {
  /** landside in the city margin (terminal, forecourt, car park): trees and props kept out */
  area: Box2;
  /** airside beyond the margin (apron, taxiway, runway, hangars, tower), fenced */
  field: Box2;
  terminal: Box2 & { height: number };
  tower: { x: number; z: number; r: number; height: number };
  runway: { x: number; z0: number; z1: number; halfW: number };
  taxiway: { x: number; z0: number; z1: number; halfW: number };
  apron: Box2;
  /** landside car park south of the terminal */
  parking: Box2;
  hangars: (Box2 & { height: number })[];
  /** the airliner at Gate 1 (nose toward +z = the take-off direction) */
  plane: { x: number; z: number; yaw: number };
  /** more airliners parked on the apron (scenery) */
  stands: { x: number; z: number; yaw: number }[];
  /** a small aircraft parked on the apron (can be stolen) */
  lightPlane: { x: number; z: number; yaw: number };
  /** z range where the city's east boundary wall is open onto the field */
  wallGap: { z0: number; z1: number };
  /** ticket desk (glowing marker inside the hall, landside) */
  checkIn: { x: number; z: number };
  /** consulate counter (visas, amnesty), landside */
  consulate: { x: number; z: number };
  /** where you're put after landing (landside in the hall, facing the street doors) */
  arrival: { x: number; z: number; yaw: number };
  /** street doors in the hall's west (glass) wall: an opening `halfW` either side of z */
  entrance: { x: number; z: number; halfW: number };
  /** passport control: a barrier line across the hall at x, with one gate (gap) at z */
  security: { x: number; z: number; halfW: number };
  /** departure gate: an opening in the hall's east wall onto the apron */
  gate: { x: number; z: number; halfW: number };
  /** foot of the boarding stairs beside the airliner's front door */
  stairs: { x: number; z: number };
  /** canopy columns along the forecourt (x), clear of the ring road */
  canopyX: number;
  blip: { x: number; z: number };
}

interface LayoutLike {
  half: number;
}

/** keep clear of the east helipad (z 150) and the east respray garage (z 70) */
const NORTH_LIMIT = 175;
/** airside field: north edge (z) and width beyond the margin */
const FIELD_NORTH = 50;
const FIELD_WIDTH = 150;

export function airportLayout(L: LayoutLike): AirportLayout {
  const h = L.half;
  const z0 = NORTH_LIMIT;
  // stop just short of the seawall (wallZ = h + 10)
  const z1 = Math.max(z0 + 120, h + 4);
  const tMinZ = z0 + 8, tMaxZ = Math.min(z1 - 40, z0 + 86);
  const tMidZ = (tMinZ + tMaxZ) / 2;
  const T = { minX: h + 6, maxX: h + 40, minZ: tMinZ, maxZ: tMaxZ, height: 12 };
  const fx0 = h + CITY_MARGIN, fx1 = fx0 + FIELD_WIDTH;
  const runwayX = fx0 + 100, taxiX = fx0 + 68;
  const gateZ = tMinZ + 20;
  const plane = { x: fx0 + 6, z: gateZ - 6, yaw: 0 };
  const stands: AirportLayout['stands'] = [];
  for (let z = plane.z + 42; z < tMaxZ + 30 && z < z1 - 30; z += 42) stands.push({ x: plane.x, z, yaw: 0 });
  return {
    area: { minX: h + 1, maxX: h + CITY_MARGIN - 1, minZ: z0, maxZ: z1 },
    field: { minX: fx0, maxX: fx1, minZ: FIELD_NORTH, maxZ: h + 10 },
    terminal: T,
    tower: { x: fx0 + 40, z: FIELD_NORTH + 96, r: 2.6, height: 30 },
    runway: { x: runwayX, z0: FIELD_NORTH + 12, z1: h + 4, halfW: 16 },
    taxiway: { x: taxiX, z0: FIELD_NORTH + 12, z1: h + 2, halfW: 7 },
    apron: { minX: T.maxX, maxX: taxiX - 7, minZ: tMinZ - 16, maxZ: Math.min(z1 - 4, tMaxZ + 44) },
    parking: { minX: h + 6, maxX: h + 40, minZ: tMaxZ + 6, maxZ: Math.min(z1 - 2, tMaxZ + 34) },
    hangars: [
      { minX: fx0 + 6, maxX: fx0 + 36, minZ: FIELD_NORTH + 10, maxZ: FIELD_NORTH + 36, height: 12 },
      { minX: fx0 + 6, maxX: fx0 + 36, minZ: FIELD_NORTH + 44, maxZ: FIELD_NORTH + 70, height: 12 },
    ],
    plane,
    stands,
    lightPlane: { x: fx0 + 30, z: Math.min(z1 - 20, tMaxZ + 30), yaw: Math.PI },
    wallGap: { z0, z1: h + 10 },
    // inside the walk-through hall: landside (street doors, check-in, consulate) west of the
    // passport-control line, airside (lounge, departure gate) east of it
    checkIn: { x: h + 12, z: tMidZ - 14 },
    consulate: { x: h + 12, z: tMidZ + 14 },
    arrival: { x: h + 11, z: tMidZ + 5, yaw: -Math.PI / 2 },
    entrance: { x: h + 6, z: tMidZ, halfW: 3 },
    security: { x: h + 20, z: tMidZ, halfW: 1.0 },
    gate: { x: T.maxX, z: gateZ, halfW: 1.8 },
    stairs: { x: plane.x - 8.4, z: plane.z + 7 },
    canopyX: h + 1.2,
    blip: { x: h + 20, z: tMidZ },
  };
}

/** Inside the terminal hall (walls excluded). */
export function inHall(A: AirportLayout, x: number, z: number): boolean {
  return inBox(A.terminal, x, z, -0.3);
}

/**
 * Restricted (airside) ground: the hall east of passport control, or close to the boarding
 * stairs. Being here without clearing security is "sneaking past" it.
 */
export function inAirside(A: AirportLayout, x: number, z: number): boolean {
  if (inHall(A, x, z) && x > A.security.x + 0.4) return true;
  return Math.hypot(x - A.stairs.x, z - A.stairs.z) < 9;
}

export function inBox(b: Box2, x: number, z: number, pad = 0): boolean {
  return x > b.minX - pad && x < b.maxX + pad && z > b.minZ - pad && z < b.maxZ + pad;
}

export function boxesOverlap(a: Box2, b: Box2): boolean {
  return a.minX < b.maxX && b.minX < a.maxX && a.minZ < b.maxZ && b.minZ < a.maxZ;
}

/** True if (x, z) is on the airport, landside or airside (+ pad): keeps trees out. */
export function nearAirport(A: AirportLayout, x: number, z: number, pad = 3): boolean {
  return inBox(A.area, x, z, pad) || inBox(A.field, x, z, pad);
}

// ------------------------------------------------------------------ ferry
export interface FerryLayout {
  /** ticket booth on the promenade by the pier root */
  checkIn: { x: number; z: number };
  /** terminal kiosk building */
  kiosk: Box2 & { height: number };
  /** the ferry, moored broadside off the pier's end (yaw PI/2 = bow toward +x) */
  ship: { x: number; z: number; yaw: number; length: number; beam: number };
  arrival: { x: number; z: number; yaw: number };
  blip: { x: number; z: number };
}

interface PierLike { x: number; z0: number; z1: number; halfW: number }

/** Ferry terminal at the root of the east pier; the ferry docks off the pier end. */
export function ferryLayout(L: LayoutLike, piers: PierLike[]): FerryLayout | null {
  if (!piers.length) return null;
  const p = piers[piers.length - 1];
  const promZ = L.half + 5; // the promenade between the ring road and the seawall
  const kx = p.x + p.halfW + 9;
  return {
    checkIn: { x: kx - 4.5, z: promZ },
    kiosk: { minX: kx, maxX: kx + 9, minZ: promZ - 3, maxZ: promZ + 3.6, height: 4 },
    ship: { x: p.x, z: p.z1 + 9, yaw: Math.PI / 2, length: 34, beam: 9 },
    arrival: { x: kx - 4.5, z: promZ - 1.5, yaw: Math.PI },
    blip: { x: kx + 4.5, z: promZ },
  };
}

/** Smuggling run: in a boat this far south (past the island, near the bay's edge) you can sail away. */
export function atOpenSea(maxZ: number, z: number, margin = 45): boolean {
  return z > maxZ - margin;
}
