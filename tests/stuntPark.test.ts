import { describe, expect, it } from 'vitest';
import { generateCity } from '../src/world/CityGen';
import { inRampCorridor, rampLayout } from '../src/world/Ramps';
import { helipadLayout, nearHelipad } from '../src/world/helipadLogic';
import { garageLayout, nearGarage } from '../src/world/resprayLogic';
import { CITY_MARGIN } from '../src/world/harborLogic';
import { stashSpots } from '../src/world/coins';
import { validateSave } from '../src/save/SaveSystem';
import { ACHIEVEMENTS, createProgress, recordStat } from '../src/progress/progressLogic';
import {
  boundsOverlap, completeJump, createTracker, flightDistance, hullPoints, inStuntPark, inZone, lipSpeed, pieceBounds, pieceSurfaces,
  predictedLanding, stepJumps, stuntJumpDefs, stuntParkLayout, validateStuntJumps, STUNT_JUMP_COUNT,
  type JumpSample, type StuntJumpDef,
} from '../src/world/stuntParkLogic';

const L = generateCity();
const P = stuntParkLayout(L);
const ramps = rampLayout(L);
const defs = stuntJumpDefs(P, ramps);
const dt = 1 / 60;

describe('stunt park layout', () => {
  it('is deterministic and has every kind of piece', () => {
    expect(stuntParkLayout(L)).toEqual(P);
    const kinds = new Set(P.pieces.map((p) => p.kind));
    for (const k of ['wedge', 'deck', 'quarter', 'halfpipe', 'bank']) expect(kinds.has(k as never)).toBe(true);
    expect(P.pieces.filter((p) => p.kind === 'wedge').length).toBeGreaterThanOrEqual(6);
  });

  it('sits on the west grass strip, between the ring road and the wall, clear of everything else', () => {
    const wall = L.half + CITY_MARGIN - 1; // inner face of the boundary wall collider
    const pads = helipadLayout(L);
    const garages = garageLayout(L);
    const stashes = stashSpots(L, ramps);
    for (const p of P.pieces) {
      const b = pieceBounds(p);
      expect(b.maxX, p.name).toBeLessThan(-L.half - 2); // off the road
      expect(b.minX, p.name).toBeGreaterThan(-wall + 1);
      expect(b.minZ, p.name).toBeGreaterThan(-wall + 1);
      expect(b.maxZ, p.name).toBeLessThan(P.maxZ + 0.01);
      expect(b.maxY, p.name).toBeLessThan(10);
      // corners of the footprint stay off the helipad, the Spray & Go and the old ramp lanes
      for (const [x, z] of [[b.minX, b.minZ], [b.maxX, b.minZ], [b.minX, b.maxZ], [b.maxX, b.maxZ], [(b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2]]) {
        expect(nearHelipad(pads, x, z, 6), p.name).toBe(false);
        expect(nearGarage(garages, x, z, 6), p.name).toBe(false);
        expect(inRampCorridor(x, z, ramps), p.name).toBe(false);
        expect(inStuntPark(P, x, z)).toBe(true);
      }
    }
    // stashes on the ground aren't buried under a piece
    for (const s of stashes) for (const p of P.pieces) {
      if (p.kind === 'bank') {
        // the turn is an annulus: the corner stash sits outside its rim
        if (s.z < p.cz) expect(Math.hypot(s.x - p.cx, s.z - p.cz) > p.rOut + 1 || Math.hypot(s.x - p.cx, s.z - p.cz) < p.rIn - 1, `bank vs stash ${s.index}`).toBe(true);
        continue;
      }
      const b = pieceBounds(p);
      expect(s.x > b.minX - 1 && s.x < b.maxX + 1 && s.z > b.minZ - 1 && s.z < b.maxZ + 1 && s.y < 1, `${p.name} vs stash ${s.index}`).toBe(false);
    }
  });

  it('pieces never overlap each other', () => {
    for (let i = 0; i < P.pieces.length; i++) {
      for (let j = i + 1; j < P.pieces.length; j++) {
        expect(boundsOverlap(pieceBounds(P.pieces[i]), pieceBounds(P.pieces[j])), `${P.pieces[i].name} / ${P.pieces[j].name}`).toBe(false);
      }
    }
  });

  it('surfaces are finite quads and the hulls reach below the ground', () => {
    for (const p of P.pieces) {
      const s = pieceSurfaces(p);
      expect(s.solids.length).toBeGreaterThan(0);
      for (const q of [...s.solids, ...s.visuals]) {
        expect(q.pts.length).toBe(12);
        for (const v of q.pts) expect(Number.isFinite(v)).toBe(true);
      }
      const h = hullPoints(s.solids[0]);
      expect(h.length).toBe(24);
      expect(h[13]).toBeLessThan(0);
    }
  });

  it('the banked turn joins both lanes and leans outward', () => {
    const bank = P.pieces.find((p) => p.kind === 'bank')!;
    const s = pieceSurfaces(bank).solids;
    // first section starts flat on lane A, last ends flat on lane B
    const first = s[0].pts, last = s[s.length - 1].pts;
    expect(first[1]).toBe(0);
    expect(first[4]).toBeCloseTo(0, 5);
    expect((first[0] + first[3]) / 2).toBeCloseTo(P.laneA, 5);
    expect((last[6] + last[9]) / 2).toBeCloseTo(P.laneB, 5);
    expect(last[7]).toBeCloseTo(0, 5);
    // at the apex the outer edge is well above the inner one
    const mid = s[Math.floor(s.length / 2)].pts;
    expect(mid[4] - mid[1]).toBeGreaterThan(4);
  });

  it('the quarter-pipe rises nearly vertical at the coping', () => {
    const q = P.pieces.find((p) => p.kind === 'quarter')!;
    const s = pieceSurfaces(q).solids;
    const top = s[s.length - 2].pts; // last curve patch (the final one is the deck)
    const rise = top[10] - top[1], run = Math.abs(top[11] - top[2]);
    expect(rise / run).toBeGreaterThan(3);
  });
});

describe('unique stunt jumps', () => {
  it('there are STUNT_JUMP_COUNT with unique ids, and the achievement needs all of them', () => {
    expect(defs.length).toBe(STUNT_JUMP_COUNT);
    expect(defs.map((d) => d.id)).toEqual([...Array(STUNT_JUMP_COUNT).keys()]);
    const a = ACHIEVEMENTS.find((x) => x.stat === 'stuntJumps');
    expect(a?.need).toBe(STUNT_JUMP_COUNT);
    const p = createProgress();
    expect(recordStat(p, 'stuntJumps', STUNT_JUMP_COUNT - 1)).toEqual([]);
    expect(recordStat(p, 'stuntJumps', STUNT_JUMP_COUNT - 1)).toEqual([]); // a count, not a sum
    expect(recordStat(p, 'stuntJumps', STUNT_JUMP_COUNT).map((x) => x.id)).toEqual([a!.id]);
  });

  it('launch zones sit on their ramps; landings are ahead of them', () => {
    for (const d of defs) {
      const r = d.ramp;
      const s = Math.sin(r.yaw), c = Math.cos(r.yaw);
      // the ramp lip is in the launch zone, the bottom of the ramp isn't
      expect(inZone(d.launch, r.x + s * r.length, r.z + c * r.length), d.name).toBe(true);
      expect(inZone(d.launch, r.x - s * 2, r.z - c * 2), d.name).toBe(false);
      // landing zone centre is downrange
      const along = (d.landing.x - r.x) * s + (d.landing.z - r.z) * c;
      expect(along, d.name).toBeGreaterThan(r.length + 10);
      expect(inZone(d.landing, r.x + s * r.length, r.z + c * r.length)).toBe(false);
    }
  });

  it('at the minimum speed you clear the gap; a reasonable range lands in the zone', () => {
    for (const d of defs) {
      const r = d.ramp;
      if (d.gap > 0) {
        // the gap is cleared (by the time you reach the landing ramp you're still above it)
        const lip = lipSpeed(d.minSpeed, r.height);
        expect(flightDistance(lip, Math.atan2(r.height, r.length), r.height, d.landHeight), d.name).toBeGreaterThan(d.gap);
        // much slower falls into the gap
        expect(predictedLanding(d, d.minSpeed * 0.6), d.name).toBeLessThan(r.length + d.gap);
      }
      for (const k of [1, 1.3]) {
        const a = predictedLanding(d, d.minSpeed * k);
        const s = Math.sin(r.yaw), c = Math.cos(r.yaw);
        expect(inZone(d.landing, r.x + s * a, r.z + c * a), `${d.name} x${k} lands at ${a.toFixed(1)}`).toBe(true);
      }
    }
  });

  it('flight distance sanity', () => {
    // flat ground, 45°, 10 m/s: v²/g
    expect(flightDistance(10, Math.PI / 4, 0, 0)).toBeCloseTo(100 / 9.81, 5);
    expect(lipSpeed(10, 100)).toBe(0);
  });
});

/** Drives a sample through a jump: approach, ramp, flight, landing at `landAlong`. */
function fly(d: StuntJumpDef, speed: number, landAlong: number, airSteps = 60) {
  const t = createTracker();
  const r = d.ramp;
  const s = Math.sin(r.yaw), c = Math.cos(r.yaw);
  const at = (along: number, wheels: number): JumpSample => ({ x: r.x + s * along, z: r.z + c * along, vx: s * speed, vz: c * speed, wheels, ok: true });
  const evs = [];
  for (let a = -20; a <= r.length; a += 1) {
    const e = stepJumps(t, at(a, 4), defs, dt);
    if (e) evs.push(e);
  }
  for (let i = 0; i < airSteps; i++) {
    const e = stepJumps(t, at(r.length + ((landAlong - r.length) * i) / airSteps, 0), defs, dt);
    if (e) evs.push(e);
  }
  const e = stepJumps(t, at(landAlong, 4), defs, dt);
  if (e) evs.push(e);
  return { t, evs };
}

describe('jump tracker', () => {
  const d = defs[0];
  const good = predictedLanding(d, d.minSpeed * 1.1);

  it('a fast take-off and a landing in the zone completes the jump', () => {
    const { evs, t } = fly(d, d.minSpeed * 1.1, good);
    expect(evs).toEqual([{ kind: 'done', jump: 0 }]);
    expect(t.phase).toBe(0);
  });

  it('landing outside the zone is a miss', () => {
    const { evs } = fly(d, d.minSpeed * 1.1, d.ramp.length + 3);
    expect(evs).toEqual([{ kind: 'miss', jump: 0 }]);
  });

  it('too slow never arms (one hint per visit)', () => {
    const { evs } = fly(d, d.minSpeed * 0.7, good);
    expect(evs).toEqual([{ kind: 'slow', jump: 0 }]);
  });

  it('a hop at the lip is not a flight; leaving the zone on the ground disarms', () => {
    const t = createTracker();
    const r = d.ramp;
    const s = Math.sin(r.yaw), c = Math.cos(r.yaw);
    const v = d.minSpeed * 1.1;
    const smp = (along: number, wheels: number): JumpSample => ({ x: r.x + s * along, z: r.z + c * along, vx: s * v, vz: c * v, wheels, ok: true });
    stepJumps(t, smp(r.length * 0.8, 4), defs, dt);
    expect(t.phase).toBe(1);
    stepJumps(t, smp(r.length, 0), defs, dt);
    expect(t.phase).toBe(2);
    expect(stepJumps(t, smp(r.length + 0.5, 4), defs, dt)).toBeNull(); // 1 frame of air: a bump
    expect(t.phase).toBe(1);
    for (let i = 0; i < 60; i++) stepJumps(t, smp(r.length + 5, 4), defs, dt); // rolled off without flying
    expect(t.phase).toBe(0);
  });

  it('a too-long flight or getting out cancels it', () => {
    const t = createTracker();
    const r = d.ramp;
    const s = Math.sin(r.yaw), c = Math.cos(r.yaw);
    const v = d.minSpeed * 1.1;
    stepJumps(t, { x: r.x + s * r.length, z: r.z + c * r.length, vx: s * v, vz: c * v, wheels: 4, ok: true }, defs, dt);
    stepJumps(t, { x: r.x, z: r.z, vx: 0, vz: 0, wheels: 0, ok: true }, defs, dt);
    expect(t.phase).toBe(2);
    stepJumps(t, { x: 0, z: 0, vx: 0, vz: 0, wheels: 0, ok: false }, defs, dt);
    expect(t.phase).toBe(0);
  });
});

describe('stunt jump bookkeeping + saves', () => {
  it('completes each jump once', () => {
    const done: number[] = [];
    expect(completeJump(done, 2)).toBe(true);
    expect(completeJump(done, 2)).toBe(false);
    expect(completeJump(done, -1)).toBe(false);
    expect(completeJump(done, STUNT_JUMP_COUNT)).toBe(false);
    expect(completeJump(done, 1.5)).toBe(false);
    expect(done).toEqual([2]);
  });

  it('validates saved lists', () => {
    expect(validateStuntJumps(undefined)).toEqual([]);
    expect(validateStuntJumps('x')).toEqual([]);
    expect(validateStuntJumps([0, 0, 3, 99, -1, 'a', 2.5, null, 6])).toEqual([0, 3, 6]);
  });

  it('old saves without the field still load; new ones keep it', () => {
    const base = {
      version: 1, savedAt: 1, player: { x: 0, y: 0, z: 0, yaw: 0, health: 100 },
      weapons: { pistol: { owned: true, mag: 1, reserve: 1 }, rifle: { owned: true, mag: 1, reserve: 1 } },
      currentWeapon: 'pistol', timeOfDay: 12, weather: 'clear', money: 0,
    };
    expect(validateSave(base)?.stuntJumps).toBeUndefined();
    expect(validateSave({ ...base, stuntJumps: [1, 1, 'z', 4] })?.stuntJumps).toEqual([1, 4]);
  });
});
