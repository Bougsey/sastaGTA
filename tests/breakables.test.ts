import { describe, expect, it } from 'vitest';
import { propHit } from '../src/world/breakLogic';

describe('knock-over props', () => {
  // car facing +z, 1 m half width, 2.2 m half length
  const hit = (dx: number, dz: number, fx = 0, fz = 1) => propHit(dx, dz, fx, fz, 1, 2.2, 0.25);
  it('hits inside the footprint (+ pole radius) only', () => {
    expect(hit(0, 2.3)).toBe(true); // front bumper
    expect(hit(1.2, 0)).toBe(true); // side, within the pad
    expect(hit(1.4, 0)).toBe(false);
    expect(hit(0, 2.6)).toBe(false);
  });
  it('respects the car heading', () => {
    // car facing +x: the long axis is now x
    expect(propHit(2.3, 0, 1, 0, 1, 2.2, 0.25)).toBe(true);
    expect(propHit(0, 2.3, 1, 0, 1, 2.2, 0.25)).toBe(false);
  });
});

import { pushOutOfBox } from '../src/world/breakLogic';
describe('peds vs parked cars', () => {
  const out = { x: 0, z: 0 };
  it('pushes out along the shallowest side', () => {
    // car at origin facing +z, 1 m half width, 2.2 m half length, pad 0.35
    expect(pushOutOfBox(0.5, 0.2, 0, 0, 0, 1, 1, 2.2, 0.35, out)).toBe(true);
    expect(out.x).toBeCloseTo(1.35);
    expect(out.z).toBeCloseTo(0.2);
    expect(pushOutOfBox(0.1, 2.3, 0, 0, 0, 1, 1, 2.2, 0.35, out)).toBe(true); // near the bumper: out the front
    expect(out.z).toBeCloseTo(2.55);
    expect(pushOutOfBox(2, 0, 0, 0, 0, 1, 1, 2.2, 0.35, out)).toBe(false);
  });
  it('works for a rotated car', () => {
    // facing +x: long axis is x, so a point beside it at z = 0.5 goes out along z
    expect(pushOutOfBox(0.3, 0.5, 0, 0, 1, 0, 1, 2.2, 0.35, out)).toBe(true);
    expect(out.x).toBeCloseTo(0.3);
    expect(Math.abs(out.z)).toBeCloseTo(1.35);
    expect(Math.sign(out.z)).toBe(1);
  });
});

import { PROP_RADIUS, streetPropLayout } from '../src/world/propLayout';
import { generateCity as genCity2 } from '../src/world/CityGen';

describe('street furniture layout', () => {
  const L = genCity2({ seed: 1337 });
  const props = streetPropLayout(L);
  it('places every kind, deterministically', () => {
    expect(streetPropLayout(L)).toEqual(props);
    for (const k of ['hydrant', 'bench', 'bin', 'busStop']) expect(props.filter((p) => p.kind === k).length).toBeGreaterThan(5);
  });
  it('everything stands on a sidewalk, off the road', () => {
    for (const p of props) {
      const b = L.blocks.find((b) => p.x >= b.minX - 0.01 && p.x <= b.maxX + 0.01 && p.z >= b.minZ - 0.01 && p.z <= b.maxZ + 0.01);
      expect(b).toBeDefined();
      const edge = Math.min(p.x - b!.minX, b!.maxX - p.x, p.z - b!.minZ, b!.maxZ - p.z);
      expect(edge).toBeLessThanOrEqual(L.sidewalk); // within the sidewalk band
    }
  });
  it('props keep clear of streetlights and of each other', () => {
    for (const p of props) {
      for (const s of L.streetlights) expect(Math.hypot(s.x - p.x, s.z - p.z)).toBeGreaterThan(PROP_RADIUS[p.kind] + 0.79);
    }
    for (let i = 0; i < props.length; i++) for (let j = i + 1; j < props.length; j++) {
      const a = props[i], b = props[j];
      expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(PROP_RADIUS[a.kind] + PROP_RADIUS[b.kind] + 0.39);
    }
  });
});

import { FOUNTAIN_REACH, fountainLift } from '../src/world/breakLogic';
describe('hydrant fountain lift', () => {
  it('pushes hardest in the middle, nothing past the reach', () => {
    expect(fountainLift(0, 1)).toBeGreaterThan(9.8); // beats gravity right over the jet
    expect(fountainLift(FOUNTAIN_REACH / 2, 1)).toBeLessThan(fountainLift(0, 1));
    expect(fountainLift(FOUNTAIN_REACH, 1)).toBe(0);
    expect(fountainLift(0, 0)).toBe(0);
  });
});
