import type { Quality } from './Settings';

/** What we can learn about the device from the browser (all optional; browsers hide some of it). */
export interface DeviceInfo {
  /** navigator.deviceMemory (GB, rounded down by the browser; Chromium only) */
  memoryGB: number | null;
  /** navigator.hardwareConcurrency */
  cores: number | null;
  mobile: boolean;
  /** unmasked WebGL renderer string, '' if unavailable */
  gpu: string;
}

const SOFTWARE_GPU = /swiftshader|llvmpipe|software|basic render|microsoft basic/i;
const WEAK_GPU = /mali-[4t]|adreno \(tm\) [3-5]\d\d|powervr|intel\(r\) (hd|uhd) graphics (2|3|4|5)\d\d\b|gma/i;
const STRONG_GPU = /nvidia|geforce|rtx|gtx|radeon (rx|pro)|apple m[1-9]|apple gpu|arc a/i;

/** Picks a starting quality preset from device hints. Pure, unit tested. */
export function detectQuality(d: DeviceInfo): Quality {
  const mem = d.memoryGB ?? (d.mobile ? 3 : 8);
  const cores = d.cores ?? 4;
  if (SOFTWARE_GPU.test(d.gpu)) return 'low';
  if (mem <= 2 || cores <= 2) return 'low';
  if (d.mobile) return mem >= 6 && cores >= 8 && !WEAK_GPU.test(d.gpu) ? 'medium' : 'low';
  if (WEAK_GPU.test(d.gpu)) return 'low';
  // plain Intel UHD / HD integrated graphics (the angle string reads "Intel(R) UHD Graphics (0x...)"): light settings
  if (/intel[^,]*(uhd|hd) graphics/i.test(d.gpu) && !/iris|arc/i.test(d.gpu)) return 'low';
  if (mem >= 8 && cores >= 8 && STRONG_GPU.test(d.gpu)) return 'high';
  return 'medium';
}

/** Reads device hints from the browser. Creates (and discards) a tiny WebGL context for the GPU name. */
export function probeDevice(): DeviceInfo {
  const nav = navigator as Navigator & { deviceMemory?: number; userAgentData?: { mobile?: boolean } };
  let gpu = '';
  try {
    const c = document.createElement('canvas');
    const gl = (c.getContext('webgl2') ?? c.getContext('webgl')) as WebGLRenderingContext | null;
    if (gl) {
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      gpu = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) || '';
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  } catch {
    /* no WebGL info */
  }
  return {
    memoryGB: typeof nav.deviceMemory === 'number' ? nav.deviceMemory : null,
    cores: typeof nav.hardwareConcurrency === 'number' ? nav.hardwareConcurrency : null,
    mobile: nav.userAgentData?.mobile ?? /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent),
    gpu,
  };
}

/**
 * Dynamic resolution: watches real frame times in half-second windows. Drops the render scale
 * quickly when FPS sags, and raises it slowly once there's headroom again.
 */
export class DynamicRes {
  scale = 1;
  private acc = 0;
  private frames = 0;
  private lowWindows = 0;
  private highWindows = 0;
  fps = 60;

  constructor(public min = 0.55, public max = 1, public lowFps = 45, public highFps = 57) {}

  /** Feed one real frame time (seconds). Returns true when `scale` changed. */
  update(dt: number): boolean {
    this.acc += dt;
    this.frames++;
    if (this.acc < 0.5) return false;
    this.fps = this.frames / this.acc;
    this.acc = 0;
    this.frames = 0;
    this.lowWindows = this.fps < this.lowFps ? this.lowWindows + 1 : 0;
    this.highWindows = this.fps > this.highFps ? this.highWindows + 1 : 0;
    if (this.lowWindows >= 2 && this.scale > this.min) {
      this.scale = Math.max(this.min, Math.round((this.scale - 0.1) * 100) / 100);
      this.lowWindows = 0;
      return true;
    }
    if (this.highWindows >= 8 && this.scale < this.max) {
      this.scale = Math.min(this.max, Math.round((this.scale + 0.05) * 100) / 100);
      this.highWindows = 0;
      return true;
    }
    return false;
  }
}

/** Network hints (Network Information API; Chromium only, absent elsewhere). */
export interface NetInfo {
  saveData: boolean;
  /** 'slow-2g' | '2g' | '3g' | '4g', or null when unknown */
  effectiveType: string | null;
}

export function probeNet(): NetInfo {
  const c = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  return { saveData: !!c?.saveData, effectiveType: typeof c?.effectiveType === 'string' ? c.effectiveType : null };
}

export interface AssetTier {
  /** 'half' = 512 px colour maps (a quarter of the download) */
  textures: 'full' | 'half';
  /** the 1 MB photographic sky (otherwise the procedural sky only) */
  hdrSky: boolean;
  /** download the game in the background while the title screen is up */
  prefetch: boolean;
}

/** What to download for this device and connection. Pure, unit tested. */
export function assetTier(q: Quality, net: NetInfo): AssetTier {
  const slow = net.saveData || net.effectiveType === 'slow-2g' || net.effectiveType === '2g' || net.effectiveType === '3g';
  const light = q === 'low' || slow;
  return { textures: light ? 'half' : 'full', hdrSky: !light, prefetch: !net.saveData && net.effectiveType !== 'slow-2g' && net.effectiveType !== '2g' };
}
