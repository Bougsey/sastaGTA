import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, deviceLabel, effectiveProfile, QUALITY_PROFILES, sanitizeSettings, type Settings } from '../src/core/Settings';

describe('advanced graphics settings', () => {
  it('defaults leave the preset untouched', () => {
    const s: Settings = { ...DEFAULT_SETTINGS, quality: 'high' };
    expect(effectiveProfile(s)).toEqual(QUALITY_PROFILES.high);
  });
  it('overrides apply on top of the preset', () => {
    const s: Settings = { ...DEFAULT_SETTINGS, quality: 'low', shadowsMode: 'on', bloomMode: 'off', renderScale: 1.5, crowd: 0.5, viewDistance: 1.5 };
    const p = effectiveProfile(s);
    expect(p.shadows).toBe(true);
    expect(p.bloom).toBe(false);
    expect(p.pixelRatio).toBe(1.5);
    expect(p.pedCount).toBe(9);
    expect(p.trafficCount).toBe(3);
    expect(p.drawDistance).toBe(390);
  });
  it('sanitizes bad values', () => {
    const s = sanitizeSettings({ ...DEFAULT_SETTINGS, renderScale: 9, crowd: -1, fpsCap: 45 as 30, shadowsMode: 'x' as 'on' });
    expect(s.renderScale).toBe(1.5);
    expect(s.crowd).toBe(0.5);
    expect(s.fpsCap).toBe(0);
    expect(s.shadowsMode).toBe('auto');
  });
  it('describes the device from browser strings', () => {
    const ua = 'Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/131.0 Safari/537.36';
    expect(deviceLabel(ua, 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 (0x00002504) Direct3D11 vs_5_0 ps_5_0, D3D11)', 12)).toBe('Chrome · NVIDIA GeForce RTX 3060 · 12 cores');
    expect(deviceLabel(ua.replace('Safari/537.36', 'Safari/537.36 Edg/131.0'), '', null)).toBe('Edge · unknown GPU');
  });
});
