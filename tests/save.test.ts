import { describe, expect, it } from 'vitest';
import { SAVE_KEY, SAVE_VERSION, SaveSystem, validateSave, type SaveData } from '../src/save/SaveSystem';
import { loadSettings, saveSettings, DEFAULT_SETTINGS } from '../src/core/Settings';

class MemStorage {
  m = new Map<string, string>();
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, v);
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
}

const sample: SaveData = {
  version: SAVE_VERSION,
  savedAt: 123,
  player: { x: 1, y: 2, z: 3, yaw: 0.5, health: 80 },
  weapons: { pistol: { owned: true, mag: 10, reserve: 40 }, rifle: { owned: true, mag: 30, reserve: 90 }, shotgun: { owned: true, mag: 4, reserve: 12 }, smg: { owned: false, mag: 0, reserve: 0 }, sniper: { owned: false, mag: 0, reserve: 0 }, rpg: { owned: false, mag: 0, reserve: 0 } },
  currentWeapon: 'rifle',
  timeOfDay: 21.5,
  weather: 'rain',
  money: 50,
  missionsDone: ['race'],
  coins: 12,
  armor: 40,
  shop: { owned: ['paint-red'], equipped: { paint: 'paint-red' } },
  progress: { xp: 40, level: 2, stats: { bestDrift: 1200 }, achievements: ['badge'], stashes: [4] },
  garage: null,
  properties: {
    unlockAll: false,
    cities: {
      mumbai: {
        owned: ['mumbai-1bhk'],
        stored: {
          safehouse: { garage: [{ id: 'muscle', color: 1949578 }], heli: [], dock: [] },
          'mumbai-1bhk': { garage: [{ id: 'scooter', color: 255 }], heli: [], dock: [] },
        },
      },
    },
  },
  cheated: false,
  daily: null,
  city: 'mumbai',
  travel: { home: 'usa', visas: { india: 6 }, illegal: {}, day: 2.5, trips: 1, visited: ['sasta', 'mumbai'] },
};

describe('save system', () => {
  it('keeps the city (default Sasta City) and validates travel papers', () => {
    expect(validateSave(sample)!.city).toBe('mumbai');
    expect(validateSave({ ...sample, city: 'atlantis' })!.city).toBe('sasta');
    const { city: _c, travel: _t, ...old } = sample;
    const v = validateSave(old)!;
    expect(v.city).toBe('sasta');
    expect(v.travel!.home).toBe('usa');
    expect(v.travel!.visas).toEqual({});
  });
  it('loads older saves without a shotgun entry', () => {
    const old = { ...sample, currentWeapon: 'shotgun', weapons: { pistol: sample.weapons.pistol, rifle: sample.weapons.rifle } };
    const v = validateSave(old)!;
    expect(v.weapons.shotgun).toEqual({ owned: false, mag: 0, reserve: 0 });
    expect(v.currentWeapon).toBe('pistol'); // can't hold a gun you don't own
  });

  it('loads older saves without missionsDone', () => {
    const { missionsDone: _omit, ...old } = sample;
    expect(validateSave(old)?.missionsDone).toEqual([]);
    expect(validateSave({ ...sample, missionsDone: ['a', 3, null] })?.missionsDone).toEqual(['a']);
  });

  it('migrates a v1 save: the garage car moves into the safehouse slot of its city', () => {
    const v1 = { ...sample, version: 1, garage: { id: 'muscle', color: 1949578 }, properties: undefined, cheated: undefined };
    const v = validateSave(v1)!;
    expect(v.version).toBe(SAVE_VERSION);
    expect(v.garage).toBeNull();
    expect(v.cheated).toBe(false);
    expect(v.properties!.cities.mumbai!.stored.safehouse.garage[0]).toEqual({ id: 'muscle', color: 1949578 });
    expect(v.properties!.cities.mumbai!.owned).toEqual([]);
    // a v1 save with no garage car migrates to an empty property state
    const empty = validateSave({ ...v1, garage: null })!;
    expect(empty.properties!.cities).toEqual({});
  });
  it('rejects unknown save versions and keeps the cheated flag', () => {
    expect(validateSave({ ...sample, version: 3 })).toBeNull();
    expect(validateSave({ ...sample, version: 0 })).toBeNull();
    expect(validateSave({ ...sample, cheated: true })!.cheated).toBe(true);
    expect(validateSave({ ...sample, cheated: 'yes' })!.cheated).toBe(false);
  });
  it('round-trips', () => {
    const s = new SaveSystem(new MemStorage());
    expect(s.hasSave()).toBe(false);
    expect(s.save(sample)).toBe(true);
    expect(s.load()).toEqual(sample);
    s.clear();
    expect(s.load()).toBeNull();
  });

  it('rejects corrupt or wrong-version data', () => {
    const st = new MemStorage();
    st.setItem(SAVE_KEY, '{not json');
    expect(new SaveSystem(st).load()).toBeNull();
    expect(validateSave({ ...sample, version: 99 })).toBeNull();
    expect(validateSave({ ...sample, player: { x: 'a' } })).toBeNull();
    expect(validateSave(null)).toBeNull();
  });

  it('sanitizes out-of-range values', () => {
    const v = validateSave({ ...sample, timeOfDay: 50, player: { ...sample.player, health: 500 } })!;
    expect(v.timeOfDay).toBe(2);
    expect(v.player.health).toBe(100);
  });

  it('works without storage', () => {
    const s = new SaveSystem(null);
    expect(s.save(sample)).toBe(false);
    expect(s.load()).toBeNull();
  });
});

describe('settings', () => {
  it('defaults and clamps', () => {
    const st = new MemStorage();
    expect(loadSettings(st)).toEqual(DEFAULT_SETTINGS);
    saveSettings({ ...DEFAULT_SETTINGS, fov: 500, quality: 'ultra' as never }, st);
    const s = loadSettings(st);
    expect(s.fov).toBe(90);
    expect(s.quality).toBe('medium');
  });
});

import { detectQuality, DynamicRes } from '../src/core/deviceProbe';
import { resolveQuality, sanitizeSettings as sanitize2, DEFAULT_SETTINGS as D2 } from '../src/core/Settings';

describe('graphics auto-detect', () => {
  const dev = (o: Partial<Parameters<typeof detectQuality>[0]> = {}) => ({ memoryGB: 8, cores: 8, mobile: false, gpu: 'ANGLE (NVIDIA GeForce RTX 3060)', ...o });
  it('picks presets from device hints', () => {
    expect(detectQuality(dev())).toBe('high');
    expect(detectQuality(dev({ gpu: 'ANGLE (Intel(R) Iris(R) Xe Graphics)' }))).toBe('medium');
    expect(detectQuality(dev({ gpu: 'Intel(R) HD Graphics 520' }))).toBe('low');
    expect(detectQuality(dev({ memoryGB: 2 }))).toBe('low');
    expect(detectQuality(dev({ gpu: 'Google SwiftShader' }))).toBe('low');
    expect(detectQuality(dev({ mobile: true, memoryGB: 4, gpu: 'Adreno (TM) 619' }))).toBe('low');
    expect(detectQuality(dev({ mobile: true, memoryGB: 8, cores: 8, gpu: 'Adreno (TM) 740' }))).toBe('medium');
    expect(detectQuality({ memoryGB: null, cores: null, mobile: false, gpu: '' })).toBe('medium');
  });
  it('manual choice wins over auto', () => {
    expect(resolveQuality({ ...D2, qualityMode: 'auto' }, 'low').quality).toBe('low');
    expect(resolveQuality({ ...D2, qualityMode: 'high' }, 'low').quality).toBe('high');
    expect(sanitize2({ ...D2, qualityMode: 'ultra' as never }).qualityMode).toBe('auto');
  });
  it('dynamic resolution drops fast on low FPS and recovers slowly', () => {
    const r = new DynamicRes();
    for (let i = 0; i < 40; i++) r.update(1 / 30); // ~1.3 s at 30 fps
    expect(r.scale).toBeLessThan(1);
    const dropped = r.scale;
    for (let i = 0; i < 60 * 3; i++) r.update(1 / 60); // 3 s at 60 fps: not yet
    expect(r.scale).toBe(dropped);
    for (let i = 0; i < 60 * 6; i++) r.update(1 / 60);
    expect(r.scale).toBeGreaterThan(dropped);
    for (let i = 0; i < 60 * 60; i++) r.update(1 / 10); // terrible
    expect(r.scale).toBe(r.min);
  });
});

import { assetTier } from '../src/core/deviceProbe';
describe('asset tier', () => {
  it('weak devices and slow connections get light assets; Data Saver skips prefetch', () => {
    expect(assetTier('high', { saveData: false, effectiveType: '4g' })).toEqual({ textures: 'full', hdrSky: true, prefetch: true });
    expect(assetTier('low', { saveData: false, effectiveType: '4g' })).toMatchObject({ textures: 'half', hdrSky: false, prefetch: true });
    expect(assetTier('high', { saveData: false, effectiveType: '3g' })).toMatchObject({ textures: 'half', hdrSky: false });
    expect(assetTier('medium', { saveData: true, effectiveType: null }).prefetch).toBe(false);
    expect(assetTier('medium', { saveData: false, effectiveType: null }).textures).toBe('full');
  });
});

describe('integrated graphics', () => {
  it('plain Intel UHD gets the light settings (Iris Xe stays medium)', () => {
    const d = { memoryGB: 8, cores: 8, mobile: false };
    expect(detectQuality({ ...d, gpu: 'ANGLE (Intel, Intel(R) UHD Graphics (0x000046A3) Direct3D11 vs_5_0 ps_5_0, D3D11)' })).toBe('low');
    expect(detectQuality({ ...d, gpu: 'ANGLE (Intel(R) Iris(R) Xe Graphics)' })).toBe('medium');
    expect(detectQuality({ ...d, gpu: 'ANGLE (NVIDIA, NVIDIA GeForce GTX 1650 Direct3D11)' })).toBe('high');
  });
});
