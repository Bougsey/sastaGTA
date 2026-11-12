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
  busGreen: 0x2e8b3a,
  busAc: 0xe9ecef,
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
    // Sasta City's yellow cab
    case 'cab': return 0xf2c200;
    // city buses: red in Mayanagri, blue-and-white in Udyana Nagara
    case 'bus': return cityId === 'bengaluru' ? LIVERY.busBlue : LIVERY.busRed;
    // Mayanagri's double-decker is red too; Udyana Nagara runs blue-and-white city buses, green
    // feeder buses and a premium AC coach
    case 'busDD': return LIVERY.busRed;
    case 'busKa': return r < 0.55 ? LIVERY.busBlue : r < 0.8 ? LIVERY.busGreen : LIVERY.busAc;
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

/** The patrol car the police drive in a city (Indian cities: the white jeep with the local decal). */
export function policeCarFor(cityId: string): string {
  if (cityId === 'mumbai') return 'policeJeep';
  if (cityId === 'bengaluru') return 'policeJeepKa';
  return 'police';
}

/** POLICE in the city's script for the jeep decal (English goes underneath). */
export const POLICE_DECAL: Record<'mr' | 'kn', { text: string; font: string }> = {
  mr: { text: 'पोलीस', font: 'SastaDeva' },
  kn: { text: 'ಪೊಲೀಸ್', font: 'SastaKannada' },
};

/** Police jeep livery: white body, a blue band over a thin red band along each side. */
export const POLICE_JEEP = { body: 0xf4f4f0, blue: 0x1f3f9a, red: 0xc8202a } as const;

/**
 * Bus destination boards (amber on black) in the city's script, with a route number, and the
 * invented operator painted on the side. Destinations are the game's own district / place names.
 */
export const BUS_BOARDS: Record<'mr' | 'kn', { font: string; operator: string; stops: string[] }> = {
  mr: { font: 'SastaDeva', operator: 'Mayanagri Nagar Parivahan', stops: ['सागर पॉइंट', 'चाळ नगर', 'सी फेस', 'स्टेशन', 'बंदर'] },
  kn: { font: 'SastaKannada', operator: 'Udyana Nagara Sarige', stops: ['ಕೆರೆ ಬದಿ', 'ಮಾರುಕಟ್ಟೆ', 'ನಿಲ್ದಾಣ', 'ಟೆಕ್ ಪಾರ್ಕ್', 'ವೃತ್ತ'] },
};

/** which script a bus's boards use: the Kannada fleet in Udyana Nagara, else Marathi */
export function busBoardLang(configId: string, body: number): 'mr' | 'kn' {
  return configId === 'busKa' || body === LIVERY.busBlue || body === LIVERY.busGreen || body === LIVERY.busAc ? 'kn' : 'mr';
}

/** City bus: lower body colour, the band around the windows, and a thin waist stripe. */
export function busScheme(body: number): { lower: number; upper: number; stripe: number } {
  if (body === LIVERY.busBlue) return { lower: LIVERY.busBlue, upper: LIVERY.white, stripe: LIVERY.busBlue };
  if (body === LIVERY.busGreen) return { lower: LIVERY.busGreen, upper: 0xd8e8c0, stripe: 0xf2c200 };
  if (body === LIVERY.busAc) return { lower: 0x2a2f3a, upper: LIVERY.busAc, stripe: 0xd2232a };
  return { lower: body, upper: body, stripe: LIVERY.cream };
}
