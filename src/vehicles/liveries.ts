/**
 * Pure livery rules for the India content kit (unit tested). Some vehicles wear a city's
 * official paint (autos, cabs, city buses); others pick from the local colour mix (Indian
 * streets are mostly white, silver, grey and red hatchbacks; scooters come in every colour).
 * Returns null when a vehicle has no special livery here, so the default civilian colours apply
 * (the US-like city is unchanged).
 */
export const LIVERY = {
  yellow: 0xf2c200,
  black: 0x111111,
  autoGreen: 0x1e7b3a,
  busRed: 0xc1272d,
  busBlue: 0x2a6fb0,
  white: 0xf2f2ee,
  cream: 0xede3c8,
} as const;

/** small cars on Indian roads: white, silver, grey, red, a few dark blue / brown / black */
export const INDIA_CAR_COLORS = [0xf2f2ee, 0xf2f2ee, 0xf2f2ee, 0xc9ccd1, 0xc9ccd1, 0x7d8188, 0xb3262b, 0x1f3357, 0x6b4a33, 0x1a1a1a];
export const SCOOTER_COLORS = [0x2f6fd6, 0xd8262b, 0xf2f2ee, 0x1a1a1a, 0x8a8f96, 0x3fae6a, 0xe8c547, 0x6b2a8a, 0x9c5a3c];

export function liveryFor(configId: string, cityId: string, r: number): number | null {
  const pick = (a: readonly number[]) => a[Math.min(a.length - 1, Math.floor(r * a.length))];
  switch (configId) {
    // autos: black-and-yellow in Mayanagri (and as the default elsewhere), green-and-yellow
    // (the CNG livery) in Udyana Nagara
    case 'auto': return cityId === 'bengaluru' ? LIVERY.autoGreen : LIVERY.black;
    // the black-and-yellow cab: lower body black, roof yellow (added by the mesh)
    case 'taxi': return LIVERY.black;
    // city buses: red in Mayanagri, blue-and-white in Udyana Nagara
    case 'bus': return cityId === 'bengaluru' ? LIVERY.busBlue : LIVERY.busRed;
    case 'hatch': return cityId === 'sasta' ? null : pick(INDIA_CAR_COLORS);
    case 'scooter': return pick(SCOOTER_COLORS);
    default: return null;
  }
}

export interface AutoScheme {
  /** lower tub */
  lower: number;
  /** the band / cowl above it */
  upper: number;
  /** canvas canopy */
  canopy: number;
}

/** Two-tone autorickshaw paint derived from its body colour (so a respray still looks right). */
export function autoScheme(body: number): AutoScheme {
  if (body === LIVERY.black) return { lower: LIVERY.black, upper: LIVERY.yellow, canopy: LIVERY.yellow };
  if (body === LIVERY.autoGreen) return { lower: LIVERY.autoGreen, upper: LIVERY.yellow, canopy: LIVERY.black };
  return { lower: body, upper: LIVERY.yellow, canopy: LIVERY.black };
}

/** City bus: lower body colour, the band around the windows, and a thin waist stripe. */
export function busScheme(body: number): { lower: number; upper: number; stripe: number } {
  if (body === LIVERY.busBlue) return { lower: LIVERY.busBlue, upper: LIVERY.white, stripe: LIVERY.busBlue };
  return { lower: body, upper: body, stripe: LIVERY.cream };
}
