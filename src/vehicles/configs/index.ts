import type { BoatConfig } from '../../world/harborLogic';
/** Vehicle tuning data. Vehicle.ts reads everything from here, with no magic numbers in the controller. */
export interface VehicleConfig {
  id: string;
  name: string;
  /** chassis collider half-extents (m): x = half width, y = half height, z = half length */
  halfExtents: [number, number, number];
  mass: number;
  /** centre-of-mass drop below the chassis centre (m), lower = more stable */
  comDrop: number;
  engineForce: number;
  reverseForce: number;
  brakeForce: number;
  handbrakeForce: number;
  maxSpeed: number; // m/s
  maxSteer: number; // radians
  /** steering reduction at max speed (0..1) */
  steerSpeedFalloff: number;
  steerRate: number; // radians/s
  wheelRadius: number;
  wheelWidth: number;
  /** wheel positions relative to chassis center */
  wheelX: number;
  wheelFrontZ: number;
  wheelRearZ: number;
  wheelY: number;
  suspensionRest: number;
  suspensionStiffness: number;
  suspensionCompression: number;
  suspensionRelaxation: number;
  maxSuspensionTravel: number;
  frictionSlip: number;
  sideFriction: number;
  /** rear side-friction multiplier while the handbrake is held (drift) */
  driftSideFriction: number;
  /** extra downforce per (m/s)^2 */
  downforce: number;
  /** yaw-rate assist toward the steering intent, makes drifts controllable */
  yawAssist: number;
  drive: 'rear' | 'front' | 'all';
  toughness: number;
  /** body styling */
  body: { color: number; cabinColor: number; cabinLength: number; cabinHeight: number; cabinOffsetZ: number; style: 'sedan' | 'sports' | 'super' | 'muscle' | 'truck' | 'police' | 'heli' | 'bike' | 'boat' | 'auto' | 'taxi' | 'hatch' | 'scooter' | 'bus' | 'plane' | 'tank';
    /** India kit: the boxy white police SUV; the decal's script (Marathi or Kannada, + English) */
    jeep?: 'mr' | 'kn';
    /** India kit buses: livery + destination board script */
    bus?: 'mh-red' | 'mh-double' | 'ka-city' | 'ka-green' | 'ka-ac';
  };
  /** present = this is a helicopter (arcade flight model instead of wheels) */
  heli?: HeliConfig;
  /** present = this is an aeroplane (arcade flight model, see planeLogic) */
  plane?: PlaneConfig;
  /** battle tank: turret follows the camera, fire = main gun */
  tank?: boolean;
  /** motorbike: narrow physics base held upright, two visible wheels, leans into turns, throws its rider in a crash */
  bike?: boolean;
  /** present = this is a boat (floats on the harbor, arcade hull model, see harborLogic) */
  boat?: BoatConfig;
  /** emergency service vehicle (light bar, livery; dispatched by ai/Emergency) */
  service?: 'fire' | 'medical';
}

export interface PlaneConfig {
  /** top airspeed (m/s) */
  maxSpeed: number;
  /** thrust and brake acceleration (m/s2) */
  accel: number;
  brake: number;
  /** ground steering (rad/s) */
  taxiTurn: number;
  takeoffSpeed: number;
  stallSpeed: number;
  /** how fast the nose / bank follow the stick (1/s) and the turn rate at full bank (rad/s) */
  pitchRate: number;
  rollRate: number;
  turnRate: number;
}

export interface HeliConfig {
  /** top forward speed (m/s) */
  maxSpeed: number;
  /** climb / descent rate (m/s) */
  climb: number;
  /** yaw rate at full stick (rad/s) */
  yawRate: number;
  /** how fast velocity follows the stick (1/s) */
  response: number;
  /** police helicopter: light bar + searchlight */
  police?: boolean;
}

const base = {
  comDrop: 0.35,
  steerSpeedFalloff: 0.55,
  steerRate: 2.6,
  suspensionStiffness: 26,
  suspensionCompression: 2.3,
  suspensionRelaxation: 3.0,
  maxSuspensionTravel: 0.25,
  frictionSlip: 2.2,
  sideFriction: 1.0,
  driftSideFriction: 0.32,
  downforce: 1.2,
  yawAssist: 0.9,
};

export const VEHICLE_CONFIGS: Record<string, VehicleConfig> = {
  sedan: {
    ...base,
    id: 'sedan', name: 'Corvo Sedan',
    halfExtents: [0.92, 0.38, 2.15], mass: 1250,
    engineForce: 6200, reverseForce: 3200, brakeForce: 55, handbrakeForce: 70,
    maxSpeed: 44, maxSteer: 0.55,
    wheelRadius: 0.36, wheelWidth: 0.24, wheelX: 0.82, wheelFrontZ: 1.38, wheelRearZ: -1.32, wheelY: -0.18,
    suspensionRest: 0.32, drive: 'rear', toughness: 1,
    body: { color: 0x2f6fd6, cabinColor: 0x1b2a3a, cabinLength: 2.1, cabinHeight: 0.55, cabinOffsetZ: -0.15, style: 'sedan' },
  },
  sports: {
    ...base,
    id: 'sports', name: 'Vespera GT',
    halfExtents: [0.95, 0.32, 2.2], mass: 1150, comDrop: 0.4,
    engineForce: 8800, reverseForce: 3600, brakeForce: 70, handbrakeForce: 80,
    maxSpeed: 62, maxSteer: 0.5, steerRate: 3.2,
    wheelRadius: 0.35, wheelWidth: 0.3, wheelX: 0.85, wheelFrontZ: 1.42, wheelRearZ: -1.3, wheelY: -0.12,
    suspensionRest: 0.26, suspensionStiffness: 34, frictionSlip: 2.6, downforce: 2.2,
    drive: 'rear', toughness: 0.85,
    body: { color: 0xe23a2e, cabinColor: 0x151a20, cabinLength: 1.7, cabinHeight: 0.42, cabinOffsetZ: -0.3, style: 'sports' },
  },
  truck: {
    ...base,
    id: 'truck', name: 'Mulehaul Van',
    halfExtents: [1.1, 0.75, 2.7], mass: 2600, comDrop: 0.45,
    engineForce: 11000, reverseForce: 5200, brakeForce: 86, handbrakeForce: 120,
    maxSpeed: 32, maxSteer: 0.5, steerRate: 2.0,
    wheelRadius: 0.45, wheelWidth: 0.3, wheelX: 0.95, wheelFrontZ: 1.85, wheelRearZ: -1.75, wheelY: -0.5,
    suspensionRest: 0.35, suspensionStiffness: 30, frictionSlip: 2.0, driftSideFriction: 0.5, yawAssist: 0.5,
    drive: 'rear', toughness: 1.8,
    body: { color: 0xe8e2d0, cabinColor: 0x22303a, cabinLength: 1.3, cabinHeight: 0.6, cabinOffsetZ: 1.55, style: 'truck' },
  },
  police: {
    ...base,
    id: 'police', name: 'Patrol Interceptor',
    halfExtents: [0.95, 0.38, 2.25], mass: 1400,
    engineForce: 8200, reverseForce: 3800, brakeForce: 70, handbrakeForce: 80,
    maxSpeed: 52, maxSteer: 0.55, steerRate: 3.0,
    wheelRadius: 0.37, wheelWidth: 0.26, wheelX: 0.84, wheelFrontZ: 1.42, wheelRearZ: -1.35, wheelY: -0.18,
    suspensionRest: 0.3, suspensionStiffness: 30, frictionSlip: 2.5, downforce: 1.8,
    drive: 'all', toughness: 1.4,
    body: { color: 0x101418, cabinColor: 0xf2f2f2, cabinLength: 2.1, cabinHeight: 0.55, cabinOffsetZ: -0.15, style: 'police' },
  },
};

// Original designs (fictional makes), not replicas of real cars.
VEHICLE_CONFIGS.super = {
  ...base,
  id: 'super', name: 'Furia V12',
  halfExtents: [1.0, 0.3, 2.3], mass: 1350, comDrop: 0.45,
  engineForce: 11500, reverseForce: 3800, brakeForce: 66, handbrakeForce: 85,
  maxSpeed: 74, maxSteer: 0.48, steerRate: 3.4, steerSpeedFalloff: 0.6,
  wheelRadius: 0.36, wheelWidth: 0.34, wheelX: 0.88, wheelFrontZ: 1.45, wheelRearZ: -1.38, wheelY: -0.1,
  suspensionRest: 0.24, suspensionStiffness: 38, frictionSlip: 2.9, downforce: 3.0, driftSideFriction: 0.3,
  drive: 'all', toughness: 0.8,
  body: { color: 0xf2b705, cabinColor: 0x111111, cabinLength: 1.6, cabinHeight: 0.4, cabinOffsetZ: -0.1, style: 'super' },
};
VEHICLE_CONFIGS.muscle = {
  ...base,
  id: 'muscle', name: 'Bruto RT',
  halfExtents: [0.97, 0.4, 2.35], mass: 1500, comDrop: 0.35,
  engineForce: 9200, reverseForce: 3600, brakeForce: 60, handbrakeForce: 80,
  maxSpeed: 56, maxSteer: 0.52, steerRate: 2.6,
  wheelRadius: 0.38, wheelWidth: 0.3, wheelX: 0.85, wheelFrontZ: 1.5, wheelRearZ: -1.42, wheelY: -0.2,
  suspensionRest: 0.3, suspensionStiffness: 28, frictionSlip: 2.3, downforce: 1.4, driftSideFriction: 0.26, yawAssist: 1.0,
  drive: 'rear', toughness: 1.15,
  body: { color: 0x1d3f8a, cabinColor: 0x111111, cabinLength: 1.9, cabinHeight: 0.5, cabinOffsetZ: -0.35, style: 'muscle' },
};

VEHICLE_CONFIGS.bike = {
  ...base,
  id: 'bike', name: 'Saetta 600', bike: true,
  // physics uses a narrow 4-wheel base kept upright; only two wheels are drawn
  halfExtents: [0.32, 0.42, 1.05], mass: 280, comDrop: 0.45,
  engineForce: 2900, reverseForce: 900, brakeForce: 16, handbrakeForce: 20,
  maxSpeed: 58, maxSteer: 0.62, steerRate: 3.6, steerSpeedFalloff: 0.7,
  wheelRadius: 0.33, wheelWidth: 0.13, wheelX: 0.22, wheelFrontZ: 0.74, wheelRearZ: -0.72, wheelY: -0.22,
  suspensionRest: 0.24, suspensionStiffness: 30, frictionSlip: 2.5, sideFriction: 1.15, downforce: 0.5, yawAssist: 1.1,
  drive: 'rear', toughness: 0.6,
  body: { color: 0xd8262b, cabinColor: 0x111111, cabinLength: 0.6, cabinHeight: 0.3, cabinOffsetZ: -0.2, style: 'bike' },
};

const heliBase = {
  ...base,
  mass: 1600, comDrop: 0.3,
  engineForce: 0, reverseForce: 0, brakeForce: 0, handbrakeForce: 0, maxSteer: 0,
  wheelRadius: 0.3, wheelWidth: 0.2, wheelX: 0.9, wheelFrontZ: 1, wheelRearZ: -1, wheelY: -1, suspensionRest: 0.2,
  drive: 'all' as const, toughness: 1.3,
};

VEHICLE_CONFIGS.heli = {
  ...heliBase,
  id: 'heli', name: 'Skylark H2',
  // fuselage + skids (the tail boom and rotor are visual only)
  halfExtents: [1.05, 1.0, 2.3], maxSpeed: 44,
  body: { color: 0xf2f2f2, cabinColor: 0x1b2a3a, cabinLength: 1.6, cabinHeight: 0.6, cabinOffsetZ: 0.9, style: 'heli' },
  heli: { maxSpeed: 44, climb: 9, yawRate: 1.6, response: 1.3 },
};
VEHICLE_CONFIGS.policeHeli = {
  ...heliBase,
  id: 'policeHeli', name: 'Air Patrol', toughness: 1.6,
  halfExtents: [1.05, 1.0, 2.3], maxSpeed: 40,
  body: { color: 0x14223a, cabinColor: 0x1b2a3a, cabinLength: 1.6, cabinHeight: 0.6, cabinOffsetZ: 0.9, style: 'heli' },
  heli: { maxSpeed: 40, climb: 10, yawRate: 1.8, response: 1.5, police: true },
};

// A light propeller plane parked at every airport (steal it and fly; original design)
VEHICLE_CONFIGS.plane = {
  ...heliBase,
  id: 'plane', name: 'Kite 4 Skyhopper', mass: 1100, toughness: 1.1,
  halfExtents: [0.75, 1.1, 3.6], maxSpeed: 62,
  body: { color: 0xf4f2ea, cabinColor: 0x1b2a3a, cabinLength: 1.9, cabinHeight: 0.6, cabinOffsetZ: 1.0, style: 'plane' },
  plane: { maxSpeed: 62, accel: 9, brake: 12, taxiTurn: 1.1, takeoffSpeed: 24, stallSpeed: 17, pitchRate: 2.2, rollRate: 2.6, turnRate: 0.75 },
};
// Battle tank (military base): slow, nearly indestructible, crushes traffic, main gun on fire
VEHICLE_CONFIGS.tank = {
  ...VEHICLE_CONFIGS.truck,
  id: 'tank', name: 'Rhino MBT', service: undefined, tank: true,
  halfExtents: [1.75, 0.8, 3.3], mass: 16000, comDrop: 0.6,
  engineForce: 52000, reverseForce: 30000, brakeForce: 520, handbrakeForce: 600,
  maxSpeed: 17, maxSteer: 0.6, steerRate: 2.2, steerSpeedFalloff: 0.2,
  wheelRadius: 0.5, wheelX: 1.4, wheelFrontZ: 2.5, wheelRearZ: -2.5, wheelY: -0.45,
  drive: 'all', toughness: 14,
  body: { color: 0x4b5a3a, cabinColor: 0x1c1d1a, cabinLength: 1, cabinHeight: 0.5, cabinOffsetZ: 0, style: 'tank' },
};

// Emergency services (original liveries): a box ambulance and a ladder fire engine.
VEHICLE_CONFIGS.ambulance = {
  ...VEHICLE_CONFIGS.truck,
  id: 'ambulance', name: 'Lifeline Ambulance', service: 'medical',
  engineForce: 12000, maxSpeed: 38, toughness: 1.7,
  body: { color: 0xf4f4f0, cabinColor: 0x22303a, cabinLength: 1.3, cabinHeight: 0.6, cabinOffsetZ: 1.55, style: 'truck' },
};
VEHICLE_CONFIGS.firetruck = {
  ...VEHICLE_CONFIGS.truck,
  id: 'firetruck', name: 'Engine 9', service: 'fire',
  halfExtents: [1.2, 0.85, 3.5], mass: 5200, comDrop: 0.5,
  engineForce: 21000, reverseForce: 9000, brakeForce: 190, handbrakeForce: 200,
  maxSpeed: 31, maxSteer: 0.45, steerRate: 1.8,
  wheelRadius: 0.5, wheelX: 1.02, wheelFrontZ: 2.45, wheelRearZ: -2.3, wheelY: -0.55,
  toughness: 2.6,
  body: { color: 0xc4231b, cabinColor: 0x22303a, cabinLength: 1.4, cabinHeight: 0.7, cabinOffsetZ: 2.15, style: 'truck' },
};

const boatBase = {
  ...base,
  comDrop: 0.2,
  engineForce: 0, reverseForce: 0, brakeForce: 0, handbrakeForce: 0, maxSteer: 0,
  wheelRadius: 0.3, wheelWidth: 0.2, wheelX: 0.9, wheelFrontZ: 1, wheelRearZ: -1, wheelY: -1, suspensionRest: 0.2,
  drive: 'all' as const,
};
// Original designs: an open-deck speedboat and a harbor patrol launch.
VEHICLE_CONFIGS.boat = {
  ...boatBase,
  id: 'boat', name: 'Marlin 24', mass: 1100, toughness: 1.1,
  halfExtents: [1.15, 0.5, 3.0], maxSpeed: 32,
  body: { color: 0xf4f4f0, cabinColor: 0x1b2a3a, cabinLength: 1, cabinHeight: 0.5, cabinOffsetZ: 0.4, style: 'boat' },
  boat: { maxSpeed: 32, accel: 8.5, turnRate: 1.35, grip: 2.4, draft: 0.2 },
};
VEHICLE_CONFIGS.policeBoat = {
  ...boatBase,
  id: 'policeBoat', name: 'Harbor Patrol', mass: 1400, toughness: 1.5,
  halfExtents: [1.2, 0.55, 3.2], maxSpeed: 30,
  body: { color: 0x14223a, cabinColor: 0x1b2a3a, cabinLength: 1.2, cabinHeight: 0.7, cabinOffsetZ: 0.3, style: 'boat' },
  boat: { maxSpeed: 30, accel: 8, turnRate: 1.3, grip: 2.6, draft: 0.22, police: true },
};

// India content kit (original designs, no real makes): a three-wheel autorickshaw, a black-and-yellow
// cab, a small tall-boy hatchback, a step-through scooter (bike physics) and a single-decker city bus.
// Liveries per city come from vehicles/liveries.ts.
VEHICLE_CONFIGS.auto = {
  ...base,
  id: 'auto', name: 'Rikshaw Rani',
  // three wheels drawn (one in front, two at the back) on the usual 4-raycast base; a high centre
  // of mass on a narrow track makes it lean hard (and tip if you throw it into a turn)
  halfExtents: [0.66, 0.55, 1.32], mass: 380, comDrop: 0.08,
  engineForce: 1350, reverseForce: 650, brakeForce: 17, handbrakeForce: 20,
  maxSpeed: 16, maxSteer: 0.72, steerRate: 3.4, steerSpeedFalloff: 0.4,
  wheelRadius: 0.22, wheelWidth: 0.12, wheelX: 0.52, wheelFrontZ: 0.98, wheelRearZ: -0.62, wheelY: -0.3,
  suspensionRest: 0.2, suspensionStiffness: 26, frictionSlip: 2.0, sideFriction: 1.05, downforce: 0.2, yawAssist: 0.6, driftSideFriction: 0.45,
  drive: 'rear', toughness: 0.5,
  body: { color: 0x111111, cabinColor: 0xf2c200, cabinLength: 1.3, cabinHeight: 0.9, cabinOffsetZ: -0.2, style: 'auto' },
};
// Sasta City's yellow cab (a sedan in livery; hail it with G, see world/Rides)
VEHICLE_CONFIGS.cab = {
  ...VEHICLE_CONFIGS.sedan,
  id: 'cab', name: 'Checker Cab',
  maxSpeed: 40,
  body: { ...VEHICLE_CONFIGS.sedan.body, color: 0xf2c200 },
};
VEHICLE_CONFIGS.taxi = {
  ...base,
  id: 'taxi', name: 'Kaali-Peeli Cab',
  halfExtents: [0.8, 0.4, 1.85], mass: 950, comDrop: 0.3,
  engineForce: 4300, reverseForce: 2400, brakeForce: 42, handbrakeForce: 55,
  maxSpeed: 33, maxSteer: 0.58, steerRate: 2.6,
  wheelRadius: 0.3, wheelWidth: 0.2, wheelX: 0.7, wheelFrontZ: 1.2, wheelRearZ: -1.15, wheelY: -0.2,
  suspensionRest: 0.32, suspensionStiffness: 21, suspensionRelaxation: 2.6, frictionSlip: 2.0, downforce: 0.8,
  drive: 'rear', toughness: 0.95,
  body: { color: 0x111111, cabinColor: 0x1b2a3a, cabinLength: 1.85, cabinHeight: 0.55, cabinOffsetZ: -0.15, style: 'taxi' },
};
VEHICLE_CONFIGS.hatch = {
  ...base,
  id: 'hatch', name: 'Chhota Hatch',
  halfExtents: [0.8, 0.42, 1.78], mass: 900, comDrop: 0.3,
  engineForce: 4700, reverseForce: 2500, brakeForce: 42, handbrakeForce: 55,
  maxSpeed: 39, maxSteer: 0.6, steerRate: 3.0,
  wheelRadius: 0.3, wheelWidth: 0.2, wheelX: 0.7, wheelFrontZ: 1.15, wheelRearZ: -1.1, wheelY: -0.2,
  suspensionRest: 0.3, suspensionStiffness: 25, frictionSlip: 2.2, downforce: 0.9,
  drive: 'front', toughness: 0.9,
  body: { color: 0xe8e8e8, cabinColor: 0x1b2a3a, cabinLength: 2.15, cabinHeight: 0.66, cabinOffsetZ: -0.32, style: 'hatch' },
};
VEHICLE_CONFIGS.scooter = {
  ...base,
  id: 'scooter', name: 'Sakhi 110', bike: true,
  // step-through scooter on the bike physics path (narrow 4-raycast base held upright)
  halfExtents: [0.3, 0.38, 0.85], mass: 150, comDrop: 0.35,
  engineForce: 950, reverseForce: 380, brakeForce: 9, handbrakeForce: 11,
  maxSpeed: 24, maxSteer: 0.7, steerRate: 3.8, steerSpeedFalloff: 0.65,
  wheelRadius: 0.24, wheelWidth: 0.11, wheelX: 0.2, wheelFrontZ: 0.6, wheelRearZ: -0.55, wheelY: -0.2,
  suspensionRest: 0.2, suspensionStiffness: 28, frictionSlip: 2.3, sideFriction: 1.1, downforce: 0.3, yawAssist: 1.1,
  drive: 'rear', toughness: 0.5,
  body: { color: 0x2f6fd6, cabinColor: 0x111111, cabinLength: 0.6, cabinHeight: 0.3, cabinOffsetZ: -0.2, style: 'scooter' },
};
VEHICLE_CONFIGS.bus = {
  ...base,
  id: 'bus', name: 'Nagar Bus',
  halfExtents: [1.25, 1.3, 5.4], mass: 9000, comDrop: 0.55,
  engineForce: 32000, reverseForce: 12000, brakeForce: 330, handbrakeForce: 360,
  maxSpeed: 22, maxSteer: 0.5, steerRate: 1.5, steerSpeedFalloff: 0.5,
  wheelRadius: 0.52, wheelWidth: 0.32, wheelX: 1.05, wheelFrontZ: 3.6, wheelRearZ: -2.9, wheelY: -1.1,
  suspensionRest: 0.35, suspensionStiffness: 30, frictionSlip: 2.0, driftSideFriction: 0.6, yawAssist: 0.4, downforce: 0.6,
  drive: 'rear', toughness: 3,
  body: { color: 0xc1272d, cabinColor: 0x1b2a3a, cabinLength: 9, cabinHeight: 0.9, cabinOffsetZ: 3.8, style: 'bus' },
};

// City-specific buses: Mayanagri's red double-decker, Udyana Nagara's fleet (blue-and-white city
// buses, green feeders, a premium AC coach; colours from liveries.liveryFor('busKa')).
VEHICLE_CONFIGS.busDD = {
  ...VEHICLE_CONFIGS.bus,
  id: 'busDD', name: 'Nagar Double-Decker',
  halfExtents: [1.25, 1.95, 5.3], mass: 11500, comDrop: 0.9,
  wheelY: -1.75, maxSpeed: 19, steerRate: 1.3, toughness: 3.4,
  body: { ...VEHICLE_CONFIGS.bus.body, color: 0xc1272d, bus: 'mh-double' },
};
VEHICLE_CONFIGS.busKa = {
  ...VEHICLE_CONFIGS.bus,
  id: 'busKa', name: 'Nagara Sarige',
  body: { ...VEHICLE_CONFIGS.bus.body, color: 0x2a6fb0, bus: 'ka-city' },
};

// Indian police: a boxy white patrol SUV (original design) with a blue-and-red side stripe, a
// wide light bar and a POLICE decal in the city's script. Same AI / mission rules as the cruiser
// (body.style 'police'); Police.ts picks it by theme (vehicles/liveries.policeCarFor).
const policeJeep = (id: string, lang: 'mr' | 'kn'): VehicleConfig => ({
  ...base,
  id, name: lang === 'mr' ? 'Patrol Jeep (Mayanagri)' : 'Patrol Jeep (Udyana Nagara)',
  halfExtents: [0.92, 0.56, 2.1], mass: 1750, comDrop: 0.3,
  engineForce: 7600, reverseForce: 3600, brakeForce: 70, handbrakeForce: 80,
  maxSpeed: 42, maxSteer: 0.55, steerRate: 2.7,
  wheelRadius: 0.4, wheelWidth: 0.26, wheelX: 0.8, wheelFrontZ: 1.4, wheelRearZ: -1.3, wheelY: -0.3,
  suspensionRest: 0.34, suspensionStiffness: 26, frictionSlip: 2.3, downforce: 1.0, yawAssist: 0.7,
  drive: 'all', toughness: 1.6,
  body: { color: 0xf4f4f0, cabinColor: 0x1b2a3a, cabinLength: 2.4, cabinHeight: 0.62, cabinOffsetZ: -0.35, style: 'police', jeep: lang },
});
VEHICLE_CONFIGS.policeJeep = policeJeep('policeJeep', 'mr');
VEHICLE_CONFIGS.policeJeepKa = policeJeep('policeJeepKa', 'kn');

export const CIVILIAN_TYPES = ['sedan', 'sedan', 'sedan', 'sports', 'truck', 'muscle', 'sedan', 'super', 'bike'] as const;
export const CIVILIAN_COLORS = [0x2f6fd6, 0xe23a2e, 0xf2c14e, 0x3fae6a, 0xd9d9d9, 0x2b2b2b, 0x8a4fff, 0xff7a2f, 0x5ac8fa, 0x6b4f3a];
