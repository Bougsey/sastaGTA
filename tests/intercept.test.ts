import { describe, expect, it } from 'vitest';
import { blockStillUseful, blockYaw, interceptNode } from '../src/ai/intercept';
import { generateCity } from '../src/world/CityGen';

// a simple grid: nodes every 80 m
const grid: { x: number; z: number }[] = [];
for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) grid.push({ x: i * 80, z: j * 80 });

describe('police intercept', () => {
  it('picks the first intersection ahead that the cop can beat the player to', () => {
    // player at (0, 0) heading +x at 25 m/s; cop waiting on a side street near (160, 80)
    const n = interceptNode(grid, 0, 0, 25, 0, 160, 70, 24);
    expect(grid[n]).toEqual({ x: 160, z: 0 });
  });

  it('skips nodes the player reaches first, and ones behind or off their line', () => {
    // cop far away: can only make the further intersections
    const n = interceptNode(grid, 0, 0, 25, 0, 400, 120, 24);
    expect(n === -1 || grid[n].x >= 240).toBe(true);
    for (let k = 0; k < grid.length; k++) {
      const m = interceptNode(grid, 200, 0, 25, 0, 240, 80, 24);
      if (m >= 0) expect(grid[m].x).toBeGreaterThan(200);
      if (m >= 0) expect(grid[m].z).toBe(0);
    }
  });

  it('does nothing when the player is slow or the node is taken', () => {
    expect(interceptNode(grid, 0, 0, 3, 0, 160, 70, 24)).toBe(-1);
    const first = interceptNode(grid, 0, 0, 25, 0, 160, 70, 24);
    const second = interceptNode(grid, 0, 0, 25, 0, 160, 70, 24, [first]);
    expect(second).not.toBe(first);
    if (second >= 0) expect(grid[second].x).toBeGreaterThan(grid[first].x);
  });

  it('works on the real city graph', () => {
    const L = generateCity();
    const a = L.nodes[0];
    // drive east along a row at 25 m/s with a cop waiting one block off the road, two blocks ahead
    const row = L.nodes.filter((n) => n.z === a.z).sort((p, q) => p.x - q.x);
    const start = row[1];
    const cop = L.nodes.find((n) => n.x === row[3].x && n.z === L.roadCenters[1])!;
    const k = interceptNode(L.nodes, start.x, start.z, 25, 0, cop.x, cop.z, 24);
    expect(L.nodes[k]?.x).toBe(row[3].x); // right where it crosses the cop's street
    expect(k).toBeGreaterThanOrEqual(0);
    expect(L.nodes[k].z).toBe(a.z);
    expect(L.nodes[k].x).toBeGreaterThan(start.x);
  });

  it('holds the block until the player passes or turns away', () => {
    const node = { x: 160, z: 0 };
    expect(blockStillUseful(node, 100, 0, 25, 0)).toBe(true); // coming at it
    expect(blockStillUseful(node, 190, 0, 25, 0)).toBe(false); // gone past
    expect(blockStillUseful(node, 100, 40, 0, 25)).toBe(false); // turned off
    expect(blockStillUseful(node, 140, 0, 0, 0)).toBe(true); // stopped in front of it
  });

  it('blocks broadside', () => {
    const yaw = blockYaw(25, 0); // player heading +x
    expect(Math.abs(Math.sin(yaw) * 25)).toBeLessThan(1e-9); // car's forward has no x part
    expect(Math.abs(Math.cos(yaw))).toBeCloseTo(1, 9);
  });
});
