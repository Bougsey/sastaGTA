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
  /** background score, 0 = off */
  music: number;
  weather: WeatherSetting;
  timeScale: number; // game minutes per real second (1 = 24 min day)
  showFps: boolean;
  /** NPC lines spoken aloud (browser text-to-speech) */
  npcVoices: boolean;
  /** camera "feel": hit-stop on big hits, drift cam swing, corner roll, speed rumble */
  cameraFx: boolean;
  /** 'grip' = planted GTA-style handling (only the handbrake slides); 'drift' = loose */
  drivingStyle: DrivingStyle;
  // ---- advanced graphics (on top of the preset)
  /** render resolution × the preset's (0.5 .. 1.5) */
  renderScale: number;
  shadowsMode: Toggle;
  bloomMode: Toggle;
  /** people + traffic density × the preset's (0.5 .. 1.5) */
  crowd: number;
  /** view distance × the preset's (0.7 .. 1.6) */
  viewDistance: number;
  /** 0 = match the display */
  fpsCap: 0 | 30 | 60;
  /** on-screen touch button size (phones / tablets) */
  touchScale: number;
}

export type Toggle = 'auto' | 'on' | 'off';

export const DEFAULT_SETTINGS: Settings = {
  quality: 'medium',
  qualityMode: 'auto',
  dynamicResolution: true,
  mouseSensitivity: 1,
  invertY: false,
  fov: 70,
  volume: 0.7,
  music: 0.6,
  weather: 'auto',
  timeScale: 1,
  showFps: false,
  npcVoices: true,
  cameraFx: true,
  drivingStyle: 'grip',
  renderScale: 1,
  shadowsMode: 'auto',
  bloomMode: 'auto',
  crowd: 1,
  viewDistance: 1,
  fpsCap: 0,
  touchScale: 1,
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
  low: { pixelRatio: 1, shadows: false, shadowMapSize: 512, bloom: false, envReflections: false, pedCount: 18, trafficCount: 8, drawDistance: 260 },
  medium: { pixelRatio: 1.25, shadows: true, shadowMapSize: 1024, bloom: true, envReflections: true, pedCount: 32, trafficCount: 13, drawDistance: 380 },
  high: { pixelRatio: 2, shadows: true, shadowMapSize: 2048, bloom: true, envReflections: true, pedCount: 48, trafficCount: 18, drawDistance: 520 },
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
    music: clamp(s.music, 0, 1, 0.6),
    weather: (['auto', 'clear', 'rain', 'fog'] as const).includes(s.weather) ? s.weather : 'auto',
    timeScale: clamp(s.timeScale, 0, 20, 1),
    showFps: !!s.showFps,
    npcVoices: s.npcVoices !== false,
    cameraFx: s.cameraFx !== false,
    drivingStyle: s.drivingStyle === 'drift' ? 'drift' : 'grip',
    renderScale: clamp(s.renderScale, 0.5, 1.5, 1),
    shadowsMode: toggle(s.shadowsMode),
    bloomMode: toggle(s.bloomMode),
    crowd: clamp(s.crowd, 0.5, 1.5, 1),
    viewDistance: clamp(s.viewDistance, 0.7, 1.6, 1),
    fpsCap: s.fpsCap === 30 || s.fpsCap === 60 ? s.fpsCap : 0,
    touchScale: clamp(s.touchScale, 0.7, 1.5, 1),
  };
}

const toggle = (v: unknown): Toggle => (v === 'on' || v === 'off' ? v : 'auto');

/** The preset with the player's advanced overrides applied. Pure. */
export function effectiveProfile(s: Settings): QualityProfile {
  const base = QUALITY_PROFILES[s.quality];
  const pick = (m: Toggle, d: boolean) => (m === 'auto' ? d : m === 'on');
  return {
    pixelRatio: Math.round(base.pixelRatio * s.renderScale * 100) / 100,
    shadows: pick(s.shadowsMode, base.shadows),
    shadowMapSize: base.shadowMapSize,
    bloom: pick(s.bloomMode, base.bloom),
    envReflections: base.envReflections,
    pedCount: Math.round(base.pedCount * s.crowd),
    trafficCount: Math.max(3, Math.round(base.trafficCount * s.crowd)),
    drawDistance: Math.round(base.drawDistance * s.viewDistance),
  };
}

/** One line describing the device for the settings screen ("Chrome · NVIDIA GeForce RTX 3060 · 8 cores"). */
export function deviceLabel(ua: string, gpu: string, cores: number | null): string {
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox'
    : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const g = gpu.replace(/^ANGLE \((.*)\)$/, '$1').replace(/\s*\(0x[0-9a-f]+\)/gi, '').replace(/Direct3D.*$/i, '').replace(/,\s*$/, '').split(',').slice(-1)[0]?.trim() || 'unknown GPU';
  return [browser, g.slice(0, 48), cores ? `${cores} cores` : ''].filter(Boolean).join(' · ');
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
