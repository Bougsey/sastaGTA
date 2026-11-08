import type { WeaponConfig } from './configs';

/** Pure per-weapon ammo/cooldown/reload state. */
export interface WeaponState {
  mag: number;
  reserve: number;
  cooldown: number;
  reloading: boolean;
  reloadTimer: number;
  bloom: number;
}

export function createWeaponState(cfg: WeaponConfig, reserve = cfg.magSize * 4): WeaponState {
  return { mag: cfg.magSize, reserve: Math.min(cfg.maxReserve, reserve), cooldown: 0, reloading: false, reloadTimer: 0, bloom: 0 };
}

export function canFire(s: WeaponState): boolean {
  return !s.reloading && s.cooldown <= 0 && s.mag > 0;
}

/** Attempts to fire one round. Returns true if a shot was fired. Auto-starts reload on empty. */
export function tryFire(s: WeaponState, cfg: WeaponConfig, infiniteAmmo = false): boolean {
  if (!canFire(s)) {
    if (s.mag === 0 && !s.reloading) startReload(s, cfg);
    return false;
  }
  if (!infiniteAmmo) s.mag -= 1;
  s.cooldown = 1 / cfg.fireRate;
  s.bloom = Math.min(cfg.maxBloom, s.bloom + cfg.spreadPerShot);
  return true;
}

export function startReload(s: WeaponState, cfg: WeaponConfig): boolean {
  if (s.reloading || s.mag >= cfg.magSize || s.reserve <= 0) return false;
  s.reloading = true;
  s.reloadTimer = cfg.reloadTime;
  return true;
}

export function tickWeapon(s: WeaponState, cfg: WeaponConfig, dt: number): void {
  if (s.cooldown > 0) s.cooldown = Math.max(0, s.cooldown - dt);
  s.bloom = Math.max(0, s.bloom - cfg.bloomRecovery * dt);
  if (s.reloading) {
    s.reloadTimer -= dt;
    if (s.reloadTimer <= 0) {
      const need = cfg.magSize - s.mag;
      const take = Math.min(need, s.reserve);
      s.mag += take;
      s.reserve -= take;
      s.reloading = false;
      s.reloadTimer = 0;
    }
  }
}

export function cancelReload(s: WeaponState): void {
  s.reloading = false;
  s.reloadTimer = 0;
}

export function addAmmo(s: WeaponState, cfg: WeaponConfig, amount: number): void {
  s.reserve = Math.min(cfg.maxReserve, s.reserve + amount);
}

/** Next owned weapon after `current` in `order` (wraps). */
export function nextOwned<T extends string>(order: readonly T[], owned: Record<T, boolean>, current: T, step: 1 | -1 = 1): T {
  const i = order.indexOf(current);
  const n = order.length;
  for (let k = 1; k <= n; k++) {
    const id = order[(((i + k * step) % n) + n) % n];
    if (owned[id]) return id;
  }
  return current;
}

/** Buying a weapon: returns the money left, or -1 if it can't be bought. */
export function buyPrice(money: number, price: number, alreadyOwned: boolean): number {
  if (alreadyOwned || price <= 0 || money < price) return -1;
  return money - price;
}

/** Current spread cone for a shot. */
export function currentSpread(s: WeaponState, cfg: WeaponConfig, aiming: boolean, moving: boolean): number {
  const base = aiming ? cfg.adsSpread : cfg.spread;
  return base * (moving ? 1.8 : 1) + s.bloom * (aiming ? 0.5 : 1);
}

/** Damage for a hit, including headshot multiplier and range falloff past 60% of range. */
export function hitDamage(cfg: WeaponConfig, distance: number, headshot: boolean): number {
  const falloffStart = cfg.range * 0.6;
  let d = cfg.damage;
  if (distance > falloffStart) d *= Math.max(0.4, 1 - (distance - falloffStart) / (cfg.range - falloffStart) * 0.6);
  if (headshot) d *= cfg.headshotMultiplier;
  return d;
}
