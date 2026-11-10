export type WeaponId = 'pistol' | 'rifle' | 'shotgun' | 'smg';

export interface WeaponConfig {
  id: WeaponId;
  name: string;
  damage: number;
  /** rounds per second */
  fireRate: number;
  automatic: boolean;
  magSize: number;
  maxReserve: number;
  reloadTime: number;
  /** spread cone half-angle (radians) hip-fire / ADS */
  spread: number;
  adsSpread: number;
  /** spread added per shot, recovered over time */
  spreadPerShot: number;
  maxBloom: number;
  bloomRecovery: number;
  /** camera kick per shot (radians) */
  recoilPitch: number;
  recoilYaw: number;
  range: number;
  adsFov: number;
  headshotMultiplier: number;
  /** how loud: peds within this radius react */
  noiseRadius: number;
  /** hitscans per shot (shotguns); default 1 */
  pellets?: number;
  /** store price; 0 = starting weapon */
  price: number;
  /** muzzle distance from the grip along the barrel (m) */
  muzzleZ: number;
  /** two-handed long gun (pose) */
  longGun: boolean;
}

export const WEAPONS: Record<WeaponId, WeaponConfig> = {
  pistol: {
    id: 'pistol', name: 'Pistol', damage: 26, fireRate: 4.5, automatic: false,
    magSize: 12, maxReserve: 96, reloadTime: 1.25,
    spread: 0.012, adsSpread: 0.003, spreadPerShot: 0.012, maxBloom: 0.05, bloomRecovery: 0.12,
    recoilPitch: 0.035, recoilYaw: 0.012, range: 140, adsFov: 52, headshotMultiplier: 2.5, noiseRadius: 45,
    price: 0, muzzleZ: 0.16, longGun: false,
  },
  rifle: {
    id: 'rifle', name: 'Assault Rifle', damage: 19, fireRate: 10, automatic: true,
    magSize: 30, maxReserve: 210, reloadTime: 2.1,
    spread: 0.03, adsSpread: 0.007, spreadPerShot: 0.006, maxBloom: 0.06, bloomRecovery: 0.18,
    recoilPitch: 0.016, recoilYaw: 0.009, range: 200, adsFov: 42, headshotMultiplier: 2, noiseRadius: 60,
    price: 0, muzzleZ: 0.52, longGun: true,
  },
  shotgun: {
    id: 'shotgun', name: 'Pump Shotgun', damage: 13, fireRate: 1.25, automatic: false,
    magSize: 6, maxReserve: 48, reloadTime: 2.4,
    spread: 0.075, adsSpread: 0.05, spreadPerShot: 0.01, maxBloom: 0.02, bloomRecovery: 0.1,
    recoilPitch: 0.075, recoilYaw: 0.02, range: 45, adsFov: 58, headshotMultiplier: 1.6, noiseRadius: 70,
    pellets: 8, price: 350, muzzleZ: 0.6, longGun: true,
  },
  // sold at the gun shop (US cities): fast and light, weak at range
  smg: {
    id: 'smg', name: 'Compact SMG', damage: 14, fireRate: 13, automatic: true,
    magSize: 32, maxReserve: 256, reloadTime: 1.6,
    spread: 0.038, adsSpread: 0.012, spreadPerShot: 0.005, maxBloom: 0.07, bloomRecovery: 0.22,
    recoilPitch: 0.012, recoilYaw: 0.011, range: 90, adsFov: 50, headshotMultiplier: 1.8, noiseRadius: 50,
    price: 600, muzzleZ: 0.3, longGun: false,
  },
};

export const WEAPON_ORDER: WeaponId[] = ['pistol', 'rifle', 'shotgun', 'smg'];
