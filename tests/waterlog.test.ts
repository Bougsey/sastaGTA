import { describe, expect, it } from 'vitest';
import { floodLevel, inPuddle, puddleSpots, waterDrag } from '../src/world/waterlogLogic';

const nodes = [
  { x: 0, z: 0, neighbors: [1, 2] },
  { x: 0, z: 64, neighbors: [0] },
  { x: 64, z: 0, neighbors: [0] },
];

describe('monsoon waterlogging', () => {
  it('spots are deterministic and on road segments', () => {
    const a = puddleSpots(nodes, 2), b = puddleSpots(nodes, 2);
    expect(a).toEqual(b);
    expect(a).toHaveLength(2);
    for (const p of a) expect(p.x === 0 || p.z === 0).toBe(true);
  });
  it('dry roads, no puddles; soaked roads, full', () => {
    expect(floodLevel(0.3)).toBe(0);
    expect(floodLevel(1)).toBe(1);
  });
  it('inside the stretched puddle along the road', () => {
    const p = { x: 0, z: 0, r: 4, yaw: 0 };
    expect(inPuddle(p, 0, 5, 1)).toBe(true); // along the road (stretched)
    expect(inPuddle(p, 5, 0, 1)).toBe(false); // across
    expect(inPuddle(p, 0, 0, 0.1)).toBe(false); // not flooded yet
  });
  it('drags only when moving', () => {
    expect(waterDrag(1, 1)).toBe(0);
    expect(waterDrag(20, 1)).toBeGreaterThan(0);
  });
});
