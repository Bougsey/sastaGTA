import { describe, expect, it } from 'vitest';
import {
  ARCS, arcFinishedBy, arcProgress, buildMissions, missionAvailable, currentObjective, missionEvent, missionPayout, objectiveText, startMission, tickMission,
  type MissionDef, type MissionSnapshot,
} from '../src/missions/missionLogic';
import { generateCity } from '../src/world/CityGen';
import { harborLayout } from '../src/world/harborLogic';
import { tallestTower } from '../src/world/helipadLogic';

const snap = (o: Partial<MissionSnapshot> = {}): MissionSnapshot => ({ x: 0, z: 0, inVehicle: false, stars: 0, dead: false, ...o });

const def: MissionDef = {
  id: 't', title: 'T', brief: '', giver: { x: 0, z: 0 }, reward: 100, timeLimit: 60, arc: 'street', requires: [],
  objectives: [
    { kind: 'enterVehicle', label: 'car' },
    { kind: 'goTo', x: 50, z: 0, radius: 5, needVehicle: true, label: 'go' },
    { kind: 'destroyVehicle', count: 2, label: 'boom' },
  ],
};

describe('missions', () => {
  it('advances through objectives and passes', () => {
    const r = startMission(def);
    expect(tickMission(r, 1 / 60, snap())).toBe(null);
    expect(tickMission(r, 1 / 60, snap({ inVehicle: true }))).toBe('advanced');
    expect(currentObjective(r)?.kind).toBe('goTo');
    expect(tickMission(r, 1 / 60, snap({ x: 48, inVehicle: false }))).toBe(null); // needs a vehicle
    expect(tickMission(r, 1 / 60, snap({ x: 48, inVehicle: true }))).toBe('advanced');
    missionEvent(r, 'pedKilled'); // wrong event type
    missionEvent(r, 'vehicleDestroyed');
    expect(objectiveText(r)).toBe('boom (1/2)');
    expect(tickMission(r, 1 / 60, snap())).toBe(null);
    missionEvent(r, 'vehicleDestroyed');
    expect(tickMission(r, 1 / 60, snap())).toBe('passed');
    expect(r.status).toBe('passed');
    expect(missionPayout(r)).toBeGreaterThan(100); // finished almost instantly
  });

  it('fails on timeout and on death', () => {
    const a = startMission(def);
    expect(tickMission(a, 61, snap())).toBe('failed');
    expect(a.failReason).toMatch(/time/i);
    expect(missionPayout(a)).toBe(0);
    const b = startMission(def);
    expect(tickMission(b, 0.1, snap({ dead: true }))).toBe('failed');
    expect(tickMission(b, 0.1, snap())).toBe(null); // stays failed
  });

  it('wanted objectives', () => {
    const r = startMission({ ...def, timeLimit: 0, objectives: [{ kind: 'getWanted', stars: 3, label: '' }, { kind: 'loseWanted', label: '' }] });
    expect(tickMission(r, 1, snap({ stars: 2 }))).toBe(null);
    expect(tickMission(r, 1, snap({ stars: 3 }))).toBe('advanced');
    expect(tickMission(r, 1000, snap({ stars: 1 }))).toBe(null); // untimed
    expect(tickMission(r, 1, snap({ stars: 0 }))).toBe('passed');
    expect(missionPayout(r)).toBe(100);
  });

  it('builds valid starter jobs for the real city', () => {
    const L = generateCity({ seed: 1337 });
    const ms = buildMissions(L);
    expect(ms.length).toBeGreaterThanOrEqual(4);
    expect(new Set(ms.map((m) => m.id)).size).toBe(ms.length);
    for (const m of ms) {
      expect(m.objectives.length).toBeGreaterThan(0);
      expect(Math.abs(m.giver.x)).toBeLessThan(L.half + 20);
      expect(Math.abs(m.giver.z)).toBeLessThan(L.half + 20);
      for (const o of m.objectives) if (o.kind === 'goTo') expect(Number.isFinite(o.x + o.z)).toBe(true);
    }
    // givers are spread out
    for (let i = 0; i < ms.length; i++)
      for (let j = i + 1; j < ms.length; j++)
        expect(Math.hypot(ms[i].giver.x - ms[j].giver.x, ms[i].giver.z - ms[j].giver.z)).toBeGreaterThan(10);
  });

  describe('arcs and new objectives', () => {
    const L = generateCity({ seed: 1337 });
    const H = harborLayout(L);
    const places = { piers: H.piers, island: H.island, tower: tallestTower(L) };
    const ms = buildMissions(L, places);
    const done = (...ids: string[]) => new Set(ids);

    it('chains jobs inside each arc, with a finale that needs every arc', () => {
      const ids = new Set(ms.map((m) => m.id));
      expect(ids.size).toBe(ms.length);
      for (const m of ms) for (const r of m.requires) expect(ids.has(r)).toBe(true);
      // first jobs of each arc are open from the start
      const open = ms.filter((m) => missionAvailable(m, done())).map((m) => m.id).sort();
      expect(open).toEqual(['delivery', 'race', 'scrap']);
      expect(missionAvailable(ms.find((m) => m.id === 'sideways')!, done('race'))).toBe(true);
      const fin = ms.find((m) => m.id === 'bigscore')!;
      expect(fin.arc).toBe('finale');
      expect(missionAvailable(fin, done('badge', 'coastguard'))).toBe(false);
      expect(missionAvailable(fin, done('badge', 'coastguard', 'laststand'))).toBe(true);
      // every arc has jobs
      for (const a of ARCS) expect(arcProgress(ms, done(), a.id).jobs.length).toBeGreaterThan(0);
    });

    it('reports an arc as finished only by its last outstanding job', () => {
      expect(arcFinishedBy(ms, done('race'), 'race')).toBeNull();
      expect(arcFinishedBy(ms, done('race', 'sideways', 'badge'), 'badge')?.id).toBe('street');
      expect(arcFinishedBy(ms, done('scrap', 'heat', 'laststand'), 'laststand')?.id).toBe('loud');
    });

    it('needs the right ride, height and drift', () => {
      const r = startMission({ ...def, timeLimit: 0, objectives: [
        { kind: 'enterVehicle', need: 'boat', label: '' },
        { kind: 'goTo', x: 0, z: 0, radius: 5, minY: 40, label: '' },
        { kind: 'drift', points: 1500, label: '' },
        { kind: 'survive', stars: 4, seconds: 3, label: 'hold' },
      ] });
      expect(tickMission(r, 0.1, snap({ inVehicle: true, ride: 'car' }))).toBe(null);
      expect(tickMission(r, 0.1, snap({ inVehicle: true, ride: 'boat' }))).toBe('advanced');
      expect(tickMission(r, 0.1, snap({ y: 10 }))).toBe(null); // street level under the roof
      expect(tickMission(r, 0.1, snap({ y: 45 }))).toBe('advanced');
      missionEvent(r, 'drift', 900);
      expect(tickMission(r, 0.1, snap())).toBe(null);
      missionEvent(r, 'drift', 1600);
      expect(tickMission(r, 0.1, snap())).toBe('advanced');
      expect(tickMission(r, 2, snap({ stars: 4 }))).toBe(null);
      expect(objectiveText(r)).toBe('hold (2/3 s)');
      expect(tickMission(r, 2, snap({ stars: 3 }))).toBe(null); // doesn't count below 4 stars
      expect(tickMission(r, 1.1, snap({ stars: 5 }))).toBe('passed');
    });

    it('puts harbor jobs by the piers and the finale on the tower roof', () => {
      const run = ms.find((m) => m.id === 'islandrun')!;
      expect(Math.abs(run.giver.x - H.piers[0].x)).toBeLessThan(10);
      const roof = ms.find((m) => m.id === 'bigscore')!.objectives.find((o) => o.kind === 'goTo' && o.minY !== undefined);
      expect(roof && roof.kind === 'goTo' && roof.minY! > 20).toBe(true);
      for (let i = 0; i < ms.length; i++)
        for (let j = i + 1; j < ms.length; j++)
          expect(Math.hypot(ms[i].giver.x - ms[j].giver.x, ms[i].giver.z - ms[j].giver.z)).toBeGreaterThan(10);
    });
  });
});
