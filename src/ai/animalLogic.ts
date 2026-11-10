/**
 * Pure stray-animal behaviour (unit tested). Stray dogs roam in packs, bark at and briefly
 * chase a running player, and scatter from cars and gunshots. Cats dart away from people,
 * rats scurry (night only), cows amble about and stand in the road (traffic stops for them;
 * they don't startle much). Animals.ts owns the meshes, spawning and car hits.
 */
export type Species = 'dog' | 'cat' | 'rat' | 'cow';
export const SPECIES: Species[] = ['dog', 'cat', 'rat', 'cow'];

export type AnimalMode = 'wander' | 'idle' | 'flee' | 'chase' | 'down';

export interface SpeciesDef {
  walk: number;
  run: number;
  /** a person within this distance makes it flee (0 = never) */
  shyRadius: number;
  /** a moving car within this distance makes it flee (0 = ignores cars) */
  carRadius: number;
  /** a gunshot within this distance makes it flee */
  noiseRadius: number;
  /** wander radius around home (m) */
  roam: number;
  /** body length (m), for hit tests */
  length: number;
  /** hit by a car: heavy animals stop the car instead of flying */
  heavy: boolean;
}

export const SPECIES_DEF: Record<Species, SpeciesDef> = {
  dog: { walk: 1.3, run: 6.5, shyRadius: 0, carRadius: 7, noiseRadius: 45, roam: 22, length: 0.75, heavy: false },
  cat: { walk: 0.9, run: 6, shyRadius: 5, carRadius: 6, noiseRadius: 40, roam: 14, length: 0.45, heavy: false },
  rat: { walk: 1.2, run: 4.5, shyRadius: 3.5, carRadius: 4, noiseRadius: 30, roam: 8, length: 0.25, heavy: false },
  cow: { walk: 0.55, run: 1.6, shyRadius: 0, carRadius: 0, noiseRadius: 18, roam: 18, length: 2.1, heavy: true },
};

/** a running player within this distance gets chased by dogs, for at most CHASE_TIME s */
export const CHASE_RADIUS = 12;
export const CHASE_TIME = 4.5;
export const RUN_SPEED = 4.5;

export interface Animal {
  kind: Species;
  x: number; z: number; yaw: number;
  mode: AnimalMode;
  speed: number;
  timer: number;
  tx: number; tz: number;
  homeX: number; homeZ: number;
  /** dogs: index of the pack leader (-1 = leads itself) */
  leader: number;
  /** seconds until it may bark / meow / moo again */
  voiceCd: number;
  /** cooldown after a chase so a dog doesn't chase forever */
  chaseCd: number;
}

export interface Senses {
  playerX: number; playerZ: number;
  /** horizontal speed of the player on foot (m/s); -1 when in a vehicle */
  playerSpeed: number;
  /** nearest moving car (Infinity if none) */
  carDist: number; carX: number; carZ: number;
  /** most recent gunshot / explosion and how long ago (s) */
  noiseX: number; noiseZ: number; noiseAge: number;
  /** leader position for pack members */
  leaderX?: number; leaderZ?: number;
}

export type AnimalEvent = 'bark' | 'meow' | 'moo' | 'squeak' | null;

export function createAnimal(kind: Species, x: number, z: number, leader = -1): Animal {
  return { kind, x, z, yaw: 0, mode: 'idle', speed: 0, timer: 0.5, tx: x, tz: z, homeX: x, homeZ: z, leader, voiceCd: 2, chaseCd: 0 };
}

function fleeFrom(a: Animal, fx: number, fz: number, time: number, r: () => number): void {
  const def = SPECIES_DEF[a.kind];
  let dx = a.x - fx, dz = a.z - fz;
  const d = Math.hypot(dx, dz) || 1;
  dx /= d; dz /= d;
  // a little sideways scatter so a pack splits up
  const s = (r() - 0.5) * 0.8;
  const ex = dx * Math.cos(s) - dz * Math.sin(s), ez = dx * Math.sin(s) + dz * Math.cos(s);
  a.mode = 'flee';
  a.timer = time;
  a.speed = def.run;
  a.tx = a.x + ex * def.run * time;
  a.tz = a.z + ez * def.run * time;
}

/**
 * One fixed step of decision making + movement. Returns a sound to play (or null).
 * `r` is a random source in [0,1).
 */
export function animalStep(a: Animal, s: Senses, dt: number, r: () => number): AnimalEvent {
  const def = SPECIES_DEF[a.kind];
  a.voiceCd -= dt;
  a.chaseCd = Math.max(0, a.chaseCd - dt);
  let ev: AnimalEvent = null;
  if (a.mode === 'down') {
    a.timer -= dt;
    a.speed = 0;
    if (a.timer <= 0) {
      if (a.kind === 'cow') { a.mode = 'idle'; a.timer = 2; }
      else fleeFrom(a, s.carX, s.carZ, 2.5, r);
    }
    return null;
  }
  const dPlayer = Math.hypot(a.x - s.playerX, a.z - s.playerZ);
  // threats, most urgent first
  if (s.noiseAge < 0.2 && Math.hypot(a.x - s.noiseX, a.z - s.noiseZ) < def.noiseRadius && a.mode !== 'flee') {
    fleeFrom(a, s.noiseX, s.noiseZ, a.kind === 'cow' ? 4 : 3 + r() * 2, r);
    if (a.kind === 'dog' && a.voiceCd <= 0) { ev = 'bark'; a.voiceCd = 1.5; }
    if (a.kind === 'cow' && a.voiceCd <= 0) { ev = 'moo'; a.voiceCd = 6; }
  } else if (def.carRadius > 0 && s.carDist < def.carRadius && a.mode !== 'flee') {
    fleeFrom(a, s.carX, s.carZ, 1.5 + r(), r);
    if (a.kind === 'cat' && a.voiceCd <= 0 && r() < 0.5) { ev = 'meow'; a.voiceCd = 4; }
  } else if (def.shyRadius > 0 && s.playerSpeed >= 0 && dPlayer < def.shyRadius && a.mode !== 'flee') {
    fleeFrom(a, s.playerX, s.playerZ, 1.5 + r(), r);
    if (a.kind === 'cat' && a.voiceCd <= 0 && r() < 0.4) { ev = 'meow'; a.voiceCd = 5; }
    if (a.kind === 'rat' && a.voiceCd <= 0 && r() < 0.5) { ev = 'squeak'; a.voiceCd = 3; }
  } else if (a.kind === 'dog' && a.mode !== 'flee' && a.mode !== 'chase' && a.chaseCd <= 0 && s.playerSpeed > RUN_SPEED && dPlayer < CHASE_RADIUS) {
    a.mode = 'chase';
    a.timer = CHASE_TIME;
  }

  switch (a.mode) {
    case 'flee':
      a.timer -= dt;
      if (a.timer <= 0) { a.mode = 'idle'; a.timer = 1 + r() * 2; a.speed = 0; a.homeX = a.x; a.homeZ = a.z; }
      break;
    case 'chase': {
      a.timer -= dt;
      a.speed = def.run * 0.85;
      // nip at the heels: keep ~1.5 m behind the player
      const dx = s.playerX - a.x, dz = s.playerZ - a.z;
      const d = Math.hypot(dx, dz) || 1;
      a.tx = s.playerX - (dx / d) * 1.5;
      a.tz = s.playerZ - (dz / d) * 1.5;
      if (a.voiceCd <= 0) { ev = 'bark'; a.voiceCd = 0.5 + r() * 0.6; }
      if (a.timer <= 0 || s.playerSpeed < 0 || d > CHASE_RADIUS * 2) {
        a.mode = 'idle';
        a.timer = 1.5;
        a.speed = 0;
        a.chaseCd = 8;
        a.homeX = a.x; a.homeZ = a.z;
      }
      break;
    }
    case 'idle':
      a.speed = 0;
      a.timer -= dt;
      // dogs grumble at someone close by; cows moo now and then
      if (a.kind === 'dog' && dPlayer < 7 && s.playerSpeed >= 0 && a.voiceCd <= 0 && r() < 0.02) { ev = 'bark'; a.voiceCd = 3; }
      if (a.kind === 'cow' && a.voiceCd <= 0 && r() < 0.004) { ev = 'moo'; a.voiceCd = 12; }
      if (a.timer <= 0) {
        a.mode = 'wander';
        if (a.leader >= 0 && s.leaderX !== undefined && s.leaderZ !== undefined) {
          a.tx = s.leaderX + (r() - 0.5) * 4;
          a.tz = s.leaderZ + (r() - 0.5) * 4;
        } else {
          a.tx = a.homeX + (r() - 0.5) * 2 * def.roam;
          a.tz = a.homeZ + (r() - 0.5) * 2 * def.roam;
        }
        a.speed = def.walk * (0.8 + r() * 0.4);
        a.timer = 12;
      }
      break;
    case 'wander':
      a.timer -= dt;
      if (Math.hypot(a.tx - a.x, a.tz - a.z) < 0.4 || a.timer <= 0) {
        a.mode = 'idle';
        // cows stand around for a long time (often right in the road)
        a.timer = a.kind === 'cow' ? 8 + r() * 20 : 1 + r() * 4;
      }
      break;
  }
  // move toward the target
  if (a.speed > 0) {
    const dx = a.tx - a.x, dz = a.tz - a.z;
    const d = Math.hypot(dx, dz);
    if (d > 0.05) {
      const step = Math.min(d, a.speed * dt);
      a.x += (dx / d) * step;
      a.z += (dz / d) * step;
      const target = Math.atan2(dx, dz);
      const dy = Math.atan2(Math.sin(target - a.yaw), Math.cos(target - a.yaw));
      a.yaw += dy * Math.min(1, dt * (a.kind === 'cow' ? 2 : 9));
    }
  }
  return ev;
}

/** A car hit: light animals are knocked flying (and get up later), a cow stays put. */
export function knockDown(a: Animal): number {
  a.mode = 'down';
  a.timer = a.kind === 'cow' ? 1.2 : 2 + (a.kind === 'dog' ? 1.5 : 0.5);
  a.speed = 0;
  return a.timer;
}

/** How many of each species to keep around: theme density (per km²) × the city's area. */
export function animalBudget(density: Record<Species, number>, citySizeM: number): Record<Species, number> {
  const km2 = (citySizeM / 1000) ** 2;
  const out = {} as Record<Species, number>;
  for (const k of SPECIES) {
    const v = density[k] * km2;
    out[k] = v <= 0 ? 0 : Math.max(1, Math.round(v));
  }
  return out;
}
