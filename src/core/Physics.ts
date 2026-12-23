import type RAPIER_NS from '@dimforge/rapier3d-compat';

export type Rapier = typeof RAPIER_NS;
export type World = RAPIER_NS.World;
export type RigidBody = RAPIER_NS.RigidBody;
export type Collider = RAPIER_NS.Collider;

/** Collision membership bits (low 16 bits of InteractionGroups are the filter). */
export const G = {
  STATIC: 1 << 0,
  VEHICLE: 1 << 1,
  PLAYER: 1 << 2,
  DEBRIS: 1 << 3,
  ALL: 0xffff,
} as const;

export const groups = (membership: number, filter: number): number => ((membership & 0xffff) << 16) | (filter & 0xffff);

/**
 * After every step Rapier goes through all bodies and colliders (8,000 in Mumbai, over 1 ms) in
 * case a soft body tore into new ones. There are none here; everything else is added and removed
 * through the world, which keeps its lists up to date by itself.
 */
export function skipSoftBodyScan(world: World): void {
  const scan = world.mapNewSoftBodies.bind(world);
  world.mapNewSoftBodies = () => {
    if (world.softBodies.len() > 0) scan();
  };
}

/** Thin wrapper owning the Rapier world. Loaded lazily (the WASM is large). */
export class Physics {
  readonly ray: RAPIER_NS.Ray;
  /** collider handle -> owner object (Vehicle, etc.) for hit lookups */
  readonly owners = new Map<number, unknown>();

  private constructor(
    readonly R: Rapier,
    readonly world: World,
  ) {
    world.timestep = 1 / 60;
    this.ray = new R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
  }

  static async create(): Promise<Physics> {
    const mod = await import('@dimforge/rapier3d-compat');
    const R = mod.default;
    await R.init();
    const world = new R.World({ x: 0, y: -9.81, z: 0 });
    skipSoftBodyScan(world);
    return new Physics(R, world);
  }

  step(): void {
    this.world.step();
  }

  /**
   * Raycast that reuses one Ray object. Returns distance or -1. Writes the hit collider to `out.collider`.
   */
  castRay(
    ox: number, oy: number, oz: number,
    dx: number, dy: number, dz: number,
    maxDist: number,
    filter: number = groups(G.ALL, G.STATIC | G.VEHICLE),
    out?: { collider: Collider | null },
    excludeBody?: RigidBody,
  ): number {
    this.ray.origin.x = ox; this.ray.origin.y = oy; this.ray.origin.z = oz;
    this.ray.dir.x = dx; this.ray.dir.y = dy; this.ray.dir.z = dz;
    const hit = this.world.castRay(this.ray, maxDist, true, undefined, filter, undefined, excludeBody);
    if (out) out.collider = hit ? hit.collider : null;
    return hit ? hit.timeOfImpact : -1;
  }

  private capsules = new Map<string, RAPIER_NS.Capsule>();
  private static readonly ROT = { x: 0, y: 0, z: 0, w: 1 };

  /** Is an upright capsule (centre x,y,z) overlapping anything solid? */
  overlapsCapsule(x: number, y: number, z: number, halfH: number, radius: number, filter: number = groups(G.ALL, G.STATIC | G.VEHICLE), excludeBody?: RigidBody): boolean {
    const key = `${halfH}:${radius}`;
    let shape = this.capsules.get(key);
    if (!shape) {
      shape = new this.R.Capsule(halfH, radius);
      this.capsules.set(key, shape);
    }
    return this.world.intersectionWithShape({ x, y, z }, Physics.ROT, shape, undefined, filter, undefined, excludeBody) !== null;
  }

  dispose(): void {
    this.world.free();
  }
}
