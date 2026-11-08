import { describe, expect, it } from 'vitest';
import { blockAt, districtAt, generateCity, insideBuilding, lightFor, LIGHT_CYCLE, LIGHT_GREEN, nearestNode } from '../src/world/CityGen';

describe('city generation', () => {
  const city = generateCity({ seed: 42 });

  it('is deterministic for a seed', () => {
    const again = generateCity({ seed: 42 });
    expect(again.lots.map((l) => [l.x, l.z, l.h])).toEqual(city.lots.map((l) => [l.x, l.z, l.h]));
  });

  it('has all four districts', () => {
    const ds = new Set(city.blocks.map((b) => b.district));
    expect(ds).toEqual(new Set(['downtown', 'suburbs', 'industrial', 'waterfront']));
  });

  it('keeps buildings off the roads and inside their blocks', () => {
    for (const b of city.blocks) {
      for (const l of b.lots) {
        expect(l.x - l.w / 2).toBeGreaterThanOrEqual(b.minX);
        expect(l.x + l.w / 2).toBeLessThanOrEqual(b.maxX);
        expect(l.z - l.d / 2).toBeGreaterThanOrEqual(b.minZ);
        expect(l.z + l.d / 2).toBeLessThanOrEqual(b.maxZ);
      }
    }
  });

  it('spawn point is on a road, not in a building', () => {
    expect(blockAt(city, city.spawn.x, city.spawn.z)).toBeNull();
    expect(insideBuilding(city, city.spawn.x, city.spawn.z)).toBeNull();
  });

  it('has some enterable doors', () => {
    expect(city.lots.filter((l) => l.door?.enterable).length).toBeGreaterThan(2);
  });

  it('node graph is a connected grid', () => {
    expect(city.nodes.length).toBe((city.n + 1) ** 2);
    expect(city.nodes[0].neighbors.length).toBe(2);
    const seen = new Set<number>([0]);
    const q = [0];
    while (q.length) {
      for (const nb of city.nodes[q.pop()!].neighbors) {
        if (!seen.has(nb)) {
          seen.add(nb);
          q.push(nb);
        }
      }
    }
    expect(seen.size).toBe(city.nodes.length);
    expect(nearestNode(city, city.nodes[7].x + 1, city.nodes[7].z - 1)).toBe(7);
  });

  it('districtAt agrees with block districts', () => {
    for (const b of city.blocks) expect(districtAt(city, (b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2)).toBe(b.district);
  });
});

describe('traffic lights', () => {
  it('never shows green on both axes', () => {
    for (let t = 0; t < LIGHT_CYCLE * 2; t += 0.25) {
      for (let n = 0; n < 5; n++) {
        const x = lightFor(t, n, 'x');
        const z = lightFor(t, n, 'z');
        expect(x === 'red' || z === 'red').toBe(true);
      }
    }
  });
  it('cycles through green for each axis', () => {
    expect(lightFor(0.1, 0, 'x')).toBe('green');
    expect(lightFor(LIGHT_GREEN + 0.5, 0, 'x')).toBe('yellow');
    expect(lightFor(LIGHT_CYCLE / 2 + 0.1, 0, 'z')).toBe('green');
  });
});
