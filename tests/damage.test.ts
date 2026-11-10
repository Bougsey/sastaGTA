import { describe, expect, it } from 'vitest';
import { conditionFor, enginePowerFactor, explosionDamage, explosionImpulse, impactDamage, IMPACT_THRESHOLD, SMOKE_THRESHOLD } from '../src/vehicles/damage';

describe('vehicle damage', () => {
  it('ignores tiny bumps', () => {
    expect(impactDamage(IMPACT_THRESHOLD)).toBe(0);
    expect(impactDamage(1)).toBe(0);
  });
  it('grows superlinearly with impact speed', () => {
    const a = impactDamage(8), b = impactDamage(16);
    expect(a).toBeGreaterThan(0);
    expect(b).toBeGreaterThan(a * 2);
  });
  it('tougher vehicles take less damage', () => {
    expect(impactDamage(12, 2)).toBeLessThan(impactDamage(12, 1));
  });
  it('engine loses power only when damaged', () => {
    expect(enginePowerFactor(100)).toBe(1);
    expect(enginePowerFactor(SMOKE_THRESHOLD)).toBe(1);
    expect(enginePowerFactor(SMOKE_THRESHOLD / 2)).toBeLessThan(1);
    expect(enginePowerFactor(0)).toBe(0);
  });
  it('explosion damage falls off to zero at radius', () => {
    expect(explosionDamage(0, 8, 100)).toBe(100);
    expect(explosionDamage(4, 8, 100)).toBeLessThan(100);
    expect(explosionDamage(8, 8, 100)).toBe(0);
    expect(explosionImpulse(20, 8)).toBe(0);
  });
  it('condition progression', () => {
    expect(conditionFor(100, false)).toBe('ok');
    expect(conditionFor(20, false)).toBe('smoking');
    expect(conditionFor(0, false)).toBe('burning');
    expect(conditionFor(0, true)).toBe('wrecked');
  });
});

import { createParts, hitParts, isAttached, partHealth, partsLost, wearStage, PARTS } from '../src/vehicles/parts';

describe('car parts', () => {
  it('a head-on hit damages the front, not the back', () => {
    const s = createParts();
    hitParts(s, 0, 1, 10);
    expect(partHealth(s, 'bumperF')).toBeLessThan(1);
    expect(partHealth(s, 'hood')).toBeLessThan(1);
    expect(partHealth(s, 'bumperR')).toBe(1);
    expect(partHealth(s, 'trunk')).toBe(1);
    expect(partHealth(s, 'door')).toBe(1);
  });
  it('panels break off in stages: lights first, then bumper, then hood', () => {
    const s = createParts();
    const order: string[] = [];
    for (let k = 0; k < 20 && isAttached(s, 'hood'); k++) order.push(...hitParts(s, 0, 1, 6));
    expect(order.indexOf('headL')).toBeLessThan(order.indexOf('bumperF'));
    expect(order.indexOf('bumperF')).toBeLessThan(order.indexOf('hood'));
    expect(partsLost(s)).toBeGreaterThanOrEqual(4);
    // a broken part is reported once and never again
    expect(hitParts(s, 0, 1, 50)).not.toContain('hood');
  });
  it('side hits go to the door side only', () => {
    const s = createParts();
    hitParts(s, 1, 0, 50);
    expect(isAttached(s, 'door')).toBe(false);
    hitParts(s, -1, 0, 50); // passenger side has no breakable door
    expect(isAttached(s, 'bumperF')).toBe(true);
  });
  it('wear stage escalates with health and lost parts', () => {
    const s = createParts();
    expect(wearStage(100, s)).toBe(0);
    expect(wearStage(70, s)).toBe(1);
    expect(wearStage(45, s)).toBe(2);
    expect(wearStage(20, s)).toBe(3);
    hitParts(s, 0, 1, 1000);
    expect(wearStage(100, s)).toBeGreaterThanOrEqual(2);
  });
  it('a 50 km/h crash costs well under a quarter of a car', () => {
    expect(impactDamage(14)).toBeLessThan(25);
    expect(impactDamage(14)).toBeGreaterThan(5);
    expect(Object.keys(PARTS).length).toBe(9);
  });
});

import { escYawRate } from '../src/vehicles/damage';

describe('stability control (ESC)', () => {
  it('leaves a gripping car alone', () => {
    expect(escYawRate(0.5, 0.5, 0.02, 20, 1 / 60)).toBe(0.5);
    expect(escYawRate(0.5, 0.2, 0.3, 2, 1 / 60)).toBe(0.5); // parking speed
  });
  it('pulls a sliding car back in line', () => {
    // slip grows when yawRate > headingRate; ESC should push the yaw rate down
    let slip = 0.25, yaw = 0.8;
    const heading = 0.4;
    for (let k = 0; k < 60; k++) {
      yaw = escYawRate(yaw, heading, slip, 20, 1 / 60);
      slip += (yaw - heading) / 60;
    }
    expect(Math.abs(slip)).toBeLessThan(0.08);
  });
});
