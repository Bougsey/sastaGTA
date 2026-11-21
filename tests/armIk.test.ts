import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { GUN_HOLD, elbowPosition } from '../src/character/armIkLogic';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

describe('two-bone arm IK', () => {
  it('puts the elbow where both bones fit, bent toward the pole', () => {
    const a = V(0, 1.4, 0), t = V(0, 1.3, 0.4), e = V();
    elbowPosition(a, t, 0.3, 0.27, V(0, -1, 0), e);
    expect(e.distanceTo(a)).toBeCloseTo(0.3, 5);
    expect(e.distanceTo(t)).toBeCloseTo(0.27, 5);
    // below the shoulder-hand line
    expect(e.y).toBeLessThan(1.3);
  });
  it('a target out of reach gives a straight arm toward it', () => {
    const a = V(0, 0, 0), e = V();
    elbowPosition(a, V(0, 0, 2), 0.3, 0.27, V(0, -1, 0), e);
    expect(e.x).toBeCloseTo(0, 3);
    expect(e.z).toBeCloseTo(0.3, 2);
  });
  it('copes with a pole along the reach', () => {
    const e = elbowPosition(V(0, 0, 0), V(0, -0.4, 0), 0.3, 0.27, V(0, -1, 0), V());
    expect(Number.isFinite(e.x + e.y + e.z)).toBe(true);
    expect(e.length()).toBeCloseTo(0.3, 5);
  });
  it('every long gun has a stock behind the grip and a foregrip ahead of it', () => {
    for (const h of Object.values(GUN_HOLD)) {
      expect(h!.butt).toBeLessThan(0);
      expect(h!.fore).toBeGreaterThan(0);
    }
    expect(GUN_HOLD.pistol).toBeUndefined();
  });
});
