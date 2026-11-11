import type { DrivingStyle } from '../vehicles/gripLogic';

export type Quality = 'low' | 'medium' | 'high';
export type WeatherSetting = 'auto' | 'clear' | 'rain' | 'fog';

export interface Settings {
  /** effective preset used by the game (resolved from qualityMode at launch) */
  quality: Quality;
  /** what the player picked; 'auto' = detect from the device every launch */
  qualityMode: Quality | 'auto';
  /** lower the render resolution when FPS drops */
  dynamicResolution: boolean;
  mouseSensitivity: number; // 0.2 .. 3
  invertY: boolean;
  fov: number; // 55 .. 90
  volume: number; // 0 .. 1
  weather: WeatherSetting;
  timeScale: number; // game minutes per real second (1 = 24 min day)
  showFps: boolean;
  /** NPC lines spoken aloud (browser text-to-speech) */
  npcVoices: boolean;
  /** 'grip' = planted GTA-style handling (only the handbrake slides); 'drift' = loose */
  drivingStyle: DrivingStyle;
}

export const DEFAULT_SETTINGS: Settings = {
  quality: 'medium',
  qualityMode: 'auto',
  dynamicResolution: true,
  mouseSensitivity: 1,
  invertY: false,
  fov: 70,
  volume: 0.7,
  weather: 'auto',
  timeScale: 1,
  showFps: false,
  npcVoices: true,
  drivingStyle: 'grip',
};

export interface QualityProfile {
  pixelRatio: number;
  shadows: boolean;
  shadowMapSize: number;
  bloom: boolean;
  envReflections: boolean;
  pedCount: number;
  trafficCount: number;
  drawDistance: number;
}

export const QUALITY_PROFILES: Record<Quality, QualityProfile> = {
  low: { pixelRatio: 1, shadows: false, shadowMapSize: 512, bloom: false, envReflections: false, pedCount: 18, trafficCount: 6, drawDistance: 260 },
  medium: { pixelRatio: 1.25, shadows: true, shadowMapSize: 1024, bloom: true, envReflections: true, pedCount: 32, trafficCount: 10, drawDistance: 380 },
  high: { pixelRatio: 2, shadows: true, shadowMapSize: 2048, bloom: true, envReflections: true, pedCount: 48, trafficCount: 14, drawDistance: 520 },
};

const KEY = 'sastacity.settings.v1';

export function loadSettings(storage: Pick<Storage, 'getItem'> | null = safeStorage()): Settings {
  try {
    const raw = storage?.getItem(KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<Settings>;
    return sanitizeSettings({ ...DEFAULT_SETTINGS, ...parsed });
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(s: Settings, storage: Pick<Storage, 'setItem'> | null = safeStorage()): void {
  try {
    storage?.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage full or blocked: settings just won't persist */
  }
}

export function sanitizeSettings(s: Settings): Settings {
  const clamp = (v: unknown, lo: number, hi: number, d: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;
  return {
    quality: (['low', 'medium', 'high'] as const).includes(s.quality) ? s.quality : DEFAULT_SETTINGS.quality,
    qualityMode: (['auto', 'low', 'medium', 'high'] as const).includes(s.qualityMode) ? s.qualityMode : 'auto',
    dynamicResolution: s.dynamicResolution !== false,
    mouseSensitivity: clamp(s.mouseSensitivity, 0.2, 3, 1),
    invertY: !!s.invertY,
    fov: clamp(s.fov, 55, 90, 70),
    volume: clamp(s.volume, 0, 1, 0.7),
    weather: (['auto', 'clear', 'rain', 'fog'] as const).includes(s.weather) ? s.weather : 'auto',
    timeScale: clamp(s.timeScale, 0, 20, 1),
    showFps: !!s.showFps,
    npcVoices: s.npcVoices !== false,
    drivingStyle: s.drivingStyle === 'drift' ? 'drift' : 'grip',
  };
}

/** Resolves the effective preset: a manual pick wins, 'auto' uses the detected one. */
export function resolveQuality(s: Settings, detected: Quality): Settings {
  s.quality = s.qualityMode === 'auto' ? detected : s.qualityMode;
  return s;
}

export function safeStorage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}
