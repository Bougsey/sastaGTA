/** Pure vehicle damage math. */

export const VEHICLE_MAX_HEALTH = 100;
/** Health at or below which the engine smokes and loses power */
export const SMOKE_THRESHOLD = 40;
/** Seconds a vehicle burns before exploding once health hits 0 */
export const BURN_TIME = 4.5;
/** Velocity change (m/s) in one physics step below which an impact is ignored */
export const IMPACT_THRESHOLD = 5;
/** The player's car is sturdier than traffic (arcade feel: crashes should knock parts off long before it burns). */
export const PLAYER_CAR_DAMAGE_SCALE = 0.6;

/**
 * Damage from a sudden velocity change (collision). `toughness` > 1 = sturdier vehicle.
 * Tuned so a 50 km/h wall hit costs about 15% and only a full-speed head-on is close to fatal.
 */
export function impactDamage(deltaV: number, toughness = 1): number {
  if (deltaV <= IMPACT_THRESHOLD) return 0;
  const over = deltaV - IMPACT_THRESHOLD;
  return (over * 1.5 + over * over * 0.06) / Math.max(0.1, toughness);
}

/** Engine power multiplier from remaining health: full above the smoke threshold, then tapering to 35%. */
export function enginePowerFactor(health: number): number {
  if (health >= SMOKE_THRESHOLD) return 1;
  if (health <= 0) return 0;
  return 0.35 + 0.65 * (health / SMOKE_THRESHOLD);
}

/** Explosion damage with linear falloff from the center. */
export function explosionDamage(distance: number, radius: number, maxDamage: number): number {
  if (distance >= radius) return 0;
  const t = 1 - distance / radius;
  return maxDamage * t * (0.4 + 0.6 * t);
}

/** Explosion impulse magnitude (N·s per kg) with falloff. */
export function explosionImpulse(distance: number, radius: number): number {
  if (distance >= radius * 1.5) return 0;
  return 9 * Math.max(0, 1 - distance / (radius * 1.5));
}

export type VehicleCondition = 'ok' | 'smoking' | 'burning' | 'wrecked';

export function conditionFor(health: number, exploded: boolean): VehicleCondition {
  if (exploded) return 'wrecked';
  if (health <= 0) return 'burning';
  if (health <= SMOKE_THRESHOLD) return 'smoking';
  return 'ok';
}

/** Seconds after being hit by a car before another car hit can hurt the player. */
export const CAR_HIT_COOLDOWN = 1;

/**
 * Damage to a person on foot struck by a car at `speed` m/s. One hit per CAR_HIT_COOLDOWN.
 * A slow nudge barely hurts, a 70 km/h hit takes about a third, and only a very fast
 * car is close to deadly (capped at 70 so a sideswipe never one-shots full health).
 */
export function carHitDamage(speed: number): number {
  const s = Math.abs(speed);
  if (s < 4) return 0;
  return Math.min(70, 4 + (s - 4) * 2);
}

// ------------------------------------------------------------------ stability control

/** slip angle (rad) the stability assist tolerates before it steps in */
export const ESC_THRESHOLD = 0.05;

/**
 * ESC-style stability assist (like a modern road car): when the car isn't meant to be
 * sliding (no handbrake, not in a drift), it nudges the yaw rate so the nose lines back up
 * with the direction of travel. d(slip)/dt = yawRate − headingRate, so the target yaw rate
 * is headingRate − slip·k. Returns the new yaw rate (rad/s).
 */
export function escYawRate(yawRate: number, headingRate: number, slip: number, speed: number, dt: number): number {
  if (Math.abs(slip) < ESC_THRESHOLD || Math.abs(speed) < 4) return yawRate;
  const target = headingRate - slip * 6;
  return yawRate + (target - yawRate) * Math.min(1, dt * 9);
}

export type DamageKind = 'raw' | 'bullet' | 'blast';

/**
 * How much of a hit a vehicle actually takes, by its toughness: bullets are stopped by armour
 * (a tank barely notices a rifle), blasts much less so (rockets and shells still wreck it).
 */
export function damageTaken(amount: number, toughness: number, kind: DamageKind): number {
  const t = Math.max(0.7, toughness);
  if (kind === 'bullet') return amount / Math.pow(t, 1.4);
  if (kind === 'blast') return amount / Math.pow(t, 0.4);
  return amount;
}
