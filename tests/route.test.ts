import { describe, expect, it } from 'vitest';
import { closestNode, gpsRoute, routeLength, shortestPath } from '../src/world/routeLogic';
import { generateCity } from '../src/world/CityGen';
import { wheelSlot } from '../src/ui/WeaponWheel';

describe('GPS routing', () => {
  const L = generateCity({ seed: 1337 });
  const N = L.nodes;
  it('finds a Manhattan-length path across the grid', () => {
    const a = 0, b = N.length - 1; // opposite corners
    const path = shortestPath(N, a, b);
    expect(path[0]).toBe(a);
    expect(path[path.length - 1]).toBe(b);
    // consecutive nodes are neighbours
    for (let i = 1; i < path.length; i++) expect(N[path[i - 1]].neighbors).toContain(path[i]);
    const len = routeLength(path.map((i) => N[i]));
    const manhattan = Math.abs(N[b].x - N[a].x) + Math.abs(N[b].z - N[a].z);
    expect(len).toBeCloseTo(manhattan, 3);
  });
  it('trivial and invalid routes', () => {
    expect(shortestPath(N, 5, 5)).toEqual([5]);
    expect(shortestPath(N, -1, 5)).toEqual([]);
  });
  it('gps polyline starts at the player and ends at the waypoint', () => {
    const r = gpsRoute(N, 3, 4, 120, -90);
    expect(r[0]).toEqual({ x: 3, z: 4 });
    expect(r[r.length - 1]).toEqual({ x: 120, z: -90 });
    expect(closestNode(N, N[9].x + 2, N[9].z - 2)).toBe(9);
  });
});

describe('weapon wheel', () => {
  it('maps a mouse flick to a slot (0 at the top, clockwise)', () => {
    expect(wheelSlot(0, 0, 3)).toBe(-1); // inside the dead zone
    expect(wheelSlot(0, -80, 3)).toBe(0); // up
    expect(wheelSlot(70, 40, 3)).toBe(1); // lower right
    expect(wheelSlot(-70, 40, 3)).toBe(2); // lower left
  });
});
