import { describe, expect, it } from 'vitest';
import { generateCity } from '../src/world/CityGen';
import {
  boatAutopilot, boatStep, buoyancyVy, distToLand, dryPoint, harborLayout, inSea, onIsland, onPier, waveHeight,
  type BoatConfig, type BoatInput, type BoatState,
} from '../src/world/harborLogic';

const L = generateCity();
const H = harborLayout(L);
const cfg: BoatConfig = { maxSpeed: 30, accel: 9, turnRate: 1.4, grip: 2.5, draft: 0.25 };
const idle: BoatInput = { throttle: 0, brake: 0, steer: 0, handbrake: false };

describe('harbor layout', () => {
  it('puts the piers on roads, south of the seawall, with boats beside them in open water', () => {
    expect(H.piers.length).toBe(2);
    for (const p of H.piers) {
      expect(L.roadCenters).toContain(p.x);
      expect(p.z0).toBe(H.wallZ);
      expect(p.z1).toBeGreaterThan(p.z0 + 20);
    }
    for (const m of H.moorings) {
      expect(inSea(H, m.x, m.z)).toBe(true);
      expect(onPier(H, m.x, m.z, 0.8)).toBeNull(); // hull clears the deck
      expect(distToLand(H, m.x, m.z)).toBeLessThan(3); // but you can step aboard
    }
  });

  it('knows land from sea', () => {
    const p = H.piers[0];
    expect(inSea(H, 0, H.wallZ - 5)).toBe(false); // the city
    expect(inSea(H, p.x, p.z0 + 10)).toBe(false); // on the pier
    expect(inSea(H, H.island.x, H.island.z)).toBe(false); // island
    expect(onIsland(H, H.island.x + H.island.r - 1, H.island.z)).toBe(true);
    expect(inSea(H, p.x + 40, H.wallZ + 60)).toBe(true);
    expect(distToLand(H, H.island.x, H.island.z - H.island.r - 10)).toBeCloseTo(10, 5);
  });

  it('finds a dry spot to climb out onto, and none far out at sea', () => {
    const p = H.piers[0];
    const d = dryPoint(H, p.x + p.halfW + 1, p.z0 + 20, 2.5)!;
    expect(d).not.toBeNull();
    expect(onPier(H, d.x, d.z)).not.toBeNull();
    expect(d.y).toBe(0);
    const q = dryPoint(H, 5, H.wallZ + 1, 2.5)!;
    expect(q.z).toBeLessThan(H.wallZ);
    const is = dryPoint(H, H.island.x, H.island.z + H.island.r + 1, 4)!;
    expect(onIsland(H, is.x, is.z)).toBe(true);
    expect(is.y).toBe(H.island.top);
    expect(dryPoint(H, H.island.x + 80, H.wallZ + 90, 4)).toBeNull();
    // reach counts to the shoreline, not to the spot you land on
    const shore = dryPoint(H, H.island.x, H.island.z - H.island.r - 1.2, 1.9)!;
    expect(shore).not.toBeNull();
    expect(onIsland(H, shore.x, shore.z, -1)).toBe(true);
  });

  it('keeps the swell small', () => {
    for (let t = 0; t < 20; t += 0.7) expect(Math.abs(waveHeight(t * 13, t * 7, t))).toBeLessThan(0.16);
  });
});

describe('boat model', () => {
  const fresh = (): BoatState => ({ yaw: 0, pitch: 0, roll: 0 });

  it('accelerates to (and not past) top speed along the bow', () => {
    const s = fresh();
    const v = { x: 0, z: 0 };
    let fwd = 0;
    for (let k = 0; k < 60 * 20; k++) fwd = boatStep(s, { ...idle, throttle: 1 }, 1 / 60, cfg, v);
    expect(fwd).toBeGreaterThan(cfg.maxSpeed * 0.9);
    expect(fwd).toBeLessThanOrEqual(cfg.maxSpeed);
    expect(Math.abs(v.x)).toBeLessThan(1e-6);
    expect(v.z).toBeCloseTo(fwd, 6);
    expect(s.pitch).toBeLessThan(0); // bow up
  });

  it('coasts to a stop, reverses slowly, and barely turns at a standstill', () => {
    const s = fresh();
    const v = { x: 0, z: 20 };
    for (let k = 0; k < 60 * 10; k++) boatStep(s, idle, 1 / 60, cfg, v);
    expect(Math.hypot(v.x, v.z)).toBeLessThan(1);
    const r = fresh();
    const w = { x: 0, z: 0 };
    let fwd = 0;
    for (let k = 0; k < 60 * 10; k++) fwd = boatStep(r, { ...idle, brake: 1 }, 1 / 60, cfg, w);
    expect(fwd).toBeLessThan(0);
    expect(fwd).toBeGreaterThanOrEqual(-cfg.maxSpeed * 0.3 - 1e-6);
    const t = fresh();
    boatStep(t, { ...idle, steer: 1 }, 1, cfg, { x: 0, z: 0 });
    expect(Math.abs(t.yaw)).toBeLessThan(cfg.turnRate * 0.25);
  });

  it('steers right with + steer and slides more with the handbrake', () => {
    const run = (hb: boolean) => {
      const s = fresh();
      const v = { x: 0, z: 25 };
      let maxSlip = 0;
      for (let k = 0; k < 60; k++) {
        boatStep(s, { throttle: 1, brake: 0, steer: 1, handbrake: hb }, 1 / 60, cfg, v);
        const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw);
        maxSlip = Math.max(maxSlip, Math.abs(v.x * fz - v.z * fx));
      }
      return { yaw: s.yaw, roll: s.roll, slip: maxSlip };
    };
    const grip = run(false), slide = run(true);
    expect(grip.yaw).toBeLessThan(0); // right turn lowers yaw (same as cars/heli)
    expect(grip.roll).toBeGreaterThan(0);
    expect(slide.slip).toBeGreaterThan(grip.slip * 1.5);
    expect(slide.yaw).toBeLessThan(grip.yaw);
  });

  it('floats back to the target height without overshooting wildly', () => {
    let y = -3, vy = 0, minY = y, maxY = y;
    for (let k = 0; k < 60 * 5; k++) {
      vy = buoyancyVy(y, vy, -0.35, 1 / 60);
      y += vy / 60;
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
    expect(y).toBeCloseTo(-0.35, 1);
    expect(maxY).toBeLessThan(0);
  });

  it('autopilot turns toward the target and eases off when close', () => {
    const o: BoatInput = { ...idle };
    boatAutopilot(0, 0, 0, 50, 50, o); // target to the front-left (+x)
    expect(o.steer).toBeLessThan(0);
    boatAutopilot(0, 0, 0, 0, 100, o);
    expect(o.throttle).toBeGreaterThan(0.9);
    boatAutopilot(0, 0, 0, 0, 5, o);
    expect(o.throttle).toBe(0);
  });
});
