import { WEAPON_ORDER, type WeaponId } from '../combat/weapons/configs';
import { validateShop, type ShopState } from '../shop/shopLogic';
import { validateProgress, type ProgressState } from '../progress/progressLogic';
import { validateGarage, type StoredCar } from '../world/garageLogic';
import { validateStuntJumps } from '../world/stuntParkLogic';
import { CITIES, type CityId } from '../world/theme';
import { validateTravel, type TravelState } from '../world/travelLogic';
import { migrateLegacyGarage, validateProperties, type PropertiesState } from '../world/propertyLogic';

import { validHunger } from '../world/foodLogic';
export const SAVE_KEY = 'sastacity.save.v1';
/** v2: properties (owned homes + stored vehicles per city) replace the single garage car; `cheated` */
export const SAVE_VERSION = 2;
/** older versions validateSave still accepts (and migrates) */
const MIGRATABLE = [1, 2];
/** the save a cloud download replaced (cloud sync keeps the loser of a conflict) */
export const BACKUP_KEY = 'sastacity.save.backup.v1';

export interface SaveData {
  version: number;
  savedAt: number;
  player: { x: number; y: number; z: number; yaw: number; health: number };
  weapons: Record<WeaponId, { owned: boolean; mag: number; reserve: number }>;
  currentWeapon: WeaponId;
  timeOfDay: number;
  weather: 'clear' | 'rain' | 'fog';
  money: number;
  /** ids of completed jobs (optional: older saves don't have it) */
  missionsDone?: string[];
  /** collectible coins (optional: older saves don't have it) */
  coins?: number;
  /** coin-shop purchases (optional) */
  shop?: ShopState;
  /** XP, level, secret achievements, stashes found (optional) */
  progress?: ProgressState;
  /** the car stored in the safehouse garage (optional) */
  garage?: StoredCar | null;
  /** today's challenge progress (optional; re-validated against the date on load) */
  daily?: unknown;
  /** ids of completed unique stunt jumps (optional: older saves don't have it) */
  stuntJumps?: number[];
  /** body armour 0..100 (optional: older saves don't have it) */
  armor?: number;
  /** which city the player is in (optional: older saves are all Sasta City); `player` is a position in it */
  city?: CityId;
  /** passport, visas, no-papers flags, in-game day (optional) */
  travel?: TravelState;
  /** owned properties + stored vehicles, per city (optional: v1 saves are migrated) */
  properties?: PropertiesState;
  /** a cheat code was used on this save */
  cheated?: boolean;
  /** food meter 0..100 (optional: older saves start full) */
  hunger?: number;
  /** you had a dog following you (optional) */
  pet?: boolean;
  /** parachute / grappling rope owned */
  gear?: { chute: boolean; rope: boolean };
}

type KV = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Validates untrusted JSON (localStorage can be edited or corrupted). */
export function validateSave(obj: unknown): SaveData | null {
  if (!obj || typeof obj !== 'object') return null;
  const o = obj as Record<string, unknown>;
  if (typeof o.version !== 'number' || !MIGRATABLE.includes(o.version)) return null;
  const p = o.player as Record<string, unknown> | undefined;
  if (!p || !num(p.x) || !num(p.y) || !num(p.z) || !num(p.yaw) || !num(p.health)) return null;
  const w = o.weapons as Record<string, Record<string, unknown>> | undefined;
  if (!w) return null;
  const weapons = {} as SaveData['weapons'];
  for (const id of WEAPON_ORDER) {
    const e = w[id];
    // weapons added after v1 (shotgun) may be missing from older saves
    if (!e && id !== 'pistol' && id !== 'rifle') {
      weapons[id] = { owned: false, mag: 0, reserve: 0 };
      continue;
    }
    if (!e || !num(e.mag) || !num(e.reserve)) return null;
    weapons[id] = { owned: e.owned !== false, mag: Math.max(0, Math.floor(e.mag)), reserve: Math.max(0, Math.floor(e.reserve)) };
  }
  const cw: WeaponId = WEAPON_ORDER.includes(o.currentWeapon as WeaponId) && weapons[o.currentWeapon as WeaponId].owned ? (o.currentWeapon as WeaponId) : 'pistol';
  const weather = o.weather === 'rain' || o.weather === 'fog' ? o.weather : 'clear';
  const city: CityId = typeof o.city === 'string' && o.city in CITIES ? (o.city as CityId) : 'sasta';
  // v1 → v2: the safehouse garage's one car moves into the properties structure
  const properties = validateProperties(o.properties);
  migrateLegacyGarage(properties, city, validateGarage(o.garage));
  return {
    version: SAVE_VERSION,
    savedAt: num(o.savedAt) ? o.savedAt : 0,
    player: { x: p.x as number, y: p.y as number, z: p.z as number, yaw: p.yaw as number, health: Math.min(100, Math.max(1, p.health as number)) },
    weapons,
    currentWeapon: cw,
    timeOfDay: num(o.timeOfDay) ? ((o.timeOfDay % 24) + 24) % 24 : 12,
    weather,
    money: num(o.money) ? Math.max(0, Math.floor(o.money)) : 0,
    coins: num(o.coins) ? Math.max(0, Math.floor(o.coins)) : 0,
    armor: num(o.armor) ? Math.max(0, Math.min(100, o.armor)) : 0,
    shop: validateShop(o.shop),
    progress: validateProgress(o.progress),
    garage: null,
    properties,
    cheated: o.cheated === true,
    hunger: o.hunger === undefined ? undefined : validHunger(o.hunger),
    pet: o.pet === true ? true : undefined,
    gear: o.gear && typeof o.gear === 'object' ? { chute: (o.gear as { chute?: unknown }).chute === true, rope: (o.gear as { rope?: unknown }).rope === true } : undefined,
    daily: o.daily ?? null,
    stuntJumps: o.stuntJumps === undefined ? undefined : validateStuntJumps(o.stuntJumps),
    city,
    travel: validateTravel(o.travel, city),
    missionsDone: Array.isArray(o.missionsDone) ? o.missionsDone.filter((x): x is string => typeof x === 'string').slice(0, 64) : [],
  };
}

export class SaveSystem {
  constructor(private storage: KV | null) {}

  save(data: SaveData): boolean {
    try {
      this.storage?.setItem(SAVE_KEY, JSON.stringify(data));
      return !!this.storage;
    } catch {
      return false;
    }
  }

  load(): SaveData | null {
    try {
      const raw = this.storage?.getItem(SAVE_KEY);
      if (!raw) return null;
      return validateSave(JSON.parse(raw));
    } catch {
      return null;
    }
  }

  /** Keeps a copy of the current local save before something (a cloud save) replaces it. */
  backupCurrent(): boolean {
    const cur = this.load();
    if (!cur) return false;
    try {
      this.storage?.setItem(BACKUP_KEY, JSON.stringify(cur));
      return !!this.storage;
    } catch {
      return false;
    }
  }

  loadBackup(): SaveData | null {
    try {
      const raw = this.storage?.getItem(BACKUP_KEY);
      return raw ? validateSave(JSON.parse(raw)) : null;
    } catch {
      return null;
    }
  }

  hasSave(): boolean {
    return this.load() !== null;
  }

  clear(): void {
    try {
      this.storage?.removeItem(SAVE_KEY);
    } catch {
      /* ignore */
    }
  }
}
