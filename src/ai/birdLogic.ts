/**
 * Pure bird behaviour (unit tested): crows and pigeons sit on the overhead cables and roof
 * edges; a gunshot, a running person or a fast car close by sends them all up at once
 * (flapping, climbing away), and a while later they drift back to a perch.
 */
export type BirdMode = 'perched' | 'flying' | 'gone';

export interface Bird {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  yaw: number;
  mode: BirdMode;
  /** seconds left in this mode */
  timer: number;
  /** perch it will return to */
  hx: number; hy: number; hz: number;
}

export interface BirdThreat {
  /** a gunshot / explosion within the last moment */
  noise: boolean; noiseX: number; noiseZ: number;
  playerX: number; playerZ: number; playerSpeed: number;
  carX: number; carZ: number; carSpeed: number;
}

export const SCARE = { noise: 45, run: 7, car: 9, runSpeed: 4.5, carSpeed: 8 } as const;

export function makeBird(x: number, y: number, z: number, r: () => number): Bird {
  return { x, y, z, vx: 0, vy: 0, vz: 0, yaw: r() * Math.PI * 2, mode: 'perched', timer: 0, hx: x, hy: y, hz: z };
}

export function scared(b: Bird, t: BirdThreat): boolean {
  if (t.noise && Math.hypot(b.x - t.noiseX, b.z - t.noiseZ) < SCARE.noise) return true;
  if (t.playerSpeed > SCARE.runSpeed && Math.hypot(b.x - t.playerX, b.z - t.playerZ) < SCARE.run + b.y * 0.4) return true;
  if (t.carSpeed > SCARE.carSpeed && Math.hypot(b.x - t.carX, b.z - t.carZ) < SCARE.car && b.y < 9) return true;
  return false;
}

/** one fixed step; returns true when the bird just took off (for the flutter sound / flock) */
export function birdStep(b: Bird, t: BirdThreat, dt: number, r: () => number): boolean {
  switch (b.mode) {
    case 'perched':
      if (scared(b, t)) {
        // up and away from the threat, scattering
        const fx = b.x - (t.noise ? t.noiseX : t.playerX), fz = b.z - (t.noise ? t.noiseZ : t.playerZ);
        const d = Math.hypot(fx, fz) || 1;
        const a = Math.atan2(fx / d, fz / d) + (r() - 0.5) * 1.4;
        const sp = 6 + r() * 4;
        b.vx = Math.sin(a) * sp; b.vz = Math.cos(a) * sp; b.vy = 3 + r() * 3;
        b.yaw = a;
        b.mode = 'flying';
        b.timer = 4 + r() * 3;
        return true;
      }
      return false;
    case 'flying':
      b.timer -= dt;
      b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
      b.vy = Math.max(0.5, b.vy - 0.6 * dt);
      if (b.timer <= 0) { b.mode = 'gone'; b.timer = 10 + r() * 15; }
      return false;
    case 'gone':
      b.timer -= dt;
      if (b.timer <= 0) { b.x = b.hx; b.y = b.hy; b.z = b.hz; b.mode = 'perched'; b.vx = b.vy = b.vz = 0; }
      return false;
  }
}
