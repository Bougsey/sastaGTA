import { describe, expect, it } from 'vitest';
import { driveCurveData, brightness, ENGINE_VOICES, engineRpm, engineVoice, firingHz, pulseHarmonics, rpmOf, screechLevel } from '../src/audio/engineLogic';
import { VEHICLE_CONFIGS } from '../src/vehicles/configs';

describe('engine sound model', () => {
  it('revs climb through a gear and drop at the upshift', () => {
    const top = 60, gears = 5, per = top / gears;
    const a = engineRpm(per * 0.2, top, gears, 0), b = engineRpm(per * 0.9, top, gears, 0);
    expect(a.gear).toBe(0);
    expect(b.rpm).toBeGreaterThan(a.rpm);
    const c = engineRpm(per * 1.05, top, gears, 0);
    expect(c.gear).toBe(1);
    expect(c.rpm).toBeLessThan(b.rpm); // the shift drops the revs
    expect(engineRpm(999, top, gears, 1).gear).toBe(gears - 1);
    for (let s = 0; s < 80; s += 3) {
      const r = engineRpm(s, top, gears, 1).rpm;
      expect(r).toBeGreaterThanOrEqual(0);
      expect(r).toBeLessThanOrEqual(1);
    }
  });
  it('every drivable car has a voice; the supercar screams higher than the muscle car', () => {
    for (const c of Object.values(VEHICLE_CONFIGS)) if (!c.heli) expect(engineVoice(c.id)).toBeDefined();
    expect(firingHz(1, ENGINE_VOICES.super)).toBeGreaterThan(firingHz(1, ENGINE_VOICES.muscle));
    expect(ENGINE_VOICES.muscle.roughness).toBeGreaterThan(ENGINE_VOICES.super.roughness);
    expect(engineVoice('nope')).toBe(ENGINE_VOICES.sedan);
  });
  it('tyres only screech when sliding at speed', () => {
    expect(screechLevel(0.05, 30, false)).toBe(0);
    expect(screechLevel(0.6, 2, true)).toBe(0);
    expect(screechLevel(0.6, 25, false)).toBeGreaterThan(0.5);
    expect(screechLevel(0.1, 25, true)).toBeGreaterThanOrEqual(0.45);
  });
  it('fires at the real rate for the engine', () => {
    const bike = ENGINE_VOICES.bike;
    expect(rpmOf(1, bike)).toBe(14000);
    // inline-four four-stroke at 14,000 rpm: 2 combustions per revolution
    expect(firingHz(1, bike)).toBeCloseTo((14000 / 60) * 2, 6);
    // two-stroke outboard fires every revolution
    expect(firingHz(0, ENGINE_VOICES.boat)).toBeCloseTo((800 / 60) * 3, 6);
    const h = pulseHarmonics(bike, 16);
    expect(h.real.length).toBe(17);
    expect(Math.hypot(h.real[1], h.imag[1])).toBeGreaterThan(Math.hypot(h.real[16], h.imag[16]));
  });

  it('changes character with the revs instead of just pitching up', () => {
    // a pitch-shifted sample keeps brightness exactly constant (0% change); fixed resonances
    // must move it audibly. Every revving engine shifts by at least 12% (the bike ~24%).
    for (const id of Object.keys(ENGINE_VOICES)) {
      const v = ENGINE_VOICES[id];
      if (v.redlineRpm < 4500) continue; // low-revving diesels barely sweep their range
      const lo = brightness(v, 0.15), hi = brightness(v, 0.95);
      expect(Math.abs(hi - lo) / Math.max(lo, hi)).toBeGreaterThan(0.12);
    }
    const bike = ENGINE_VOICES.bike;
    expect(Math.abs(brightness(bike, 0.95) - brightness(bike, 0.15)) / brightness(bike, 0.15)).toBeGreaterThan(0.2);
  });
  it('distortion is a smooth, symmetric soft clip that bites harder with more drive', () => {
    const soft = driveCurveData(0.1, 101), hard = driveCurveData(0.9, 101);
    expect(soft[0]).toBeCloseTo(-1, 6);
    expect(hard[100]).toBeCloseTo(1, 6);
    expect(soft[50]).toBeCloseTo(0, 6);
    expect(hard[75]).toBeGreaterThan(soft[75]); // squashes harder toward the rails
    for (let i = 1; i < 101; i++) expect(hard[i]).toBeGreaterThan(hard[i - 1]); // monotonic
    // the bike is the raspiest, screamiest voice
    expect(ENGINE_VOICES.bike.drive).toBeGreaterThan(ENGINE_VOICES.sedan.drive);
    expect(ENGINE_VOICES.bike.scream).toBeGreaterThanOrEqual(ENGINE_VOICES.super.scream);
  });
});
