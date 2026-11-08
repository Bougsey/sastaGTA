import { describe, expect, it } from 'vitest';
import {
  abortReason, buildRaceRoute, CHECKPOINT_RADIUS, cornerSpeed, countdownGo, countdownLabel, COUNTDOWN, createProgress, formatRaceTime, ordinal, OUT_OF_CAR_LIMIT,
  passCheckpoint, pickRaceStarts, positionOf, racePrize, rankRacers, remainingDistance, rubberBand, RUBBER_MAX, RUBBER_MIN, turnAngle, type RankEntry,
} from '../src/missions/raceLogic';
import { generateCity } from '../src/world/CityGen';

const city = generateCity({ seed: 42 });
const nodes = city.nodes;

describe('race starts', () => {
  it('picks 4-way junctions away from givers and apart from each other', () => {
    const avoid = [{ x: nodes[60].x, z: nodes[60].z }];
    const starts = pickRaceStarts(nodes, avoid, 4);
    expect(starts.length).toBe(4);
    for (const s of starts) {
      expect(nodes[s].neighbors.length).toBe(4);
      expect(Math.hypot(nodes[s].x - avoid[0].x, nodes[s].z - avoid[0].z)).toBeGreaterThanOrEqual(40);
      for (const o of starts) if (o !== s) expect(Math.hypot(nodes[s].x - nodes[o].x, nodes[s].z - nodes[o].z)).toBeGreaterThanOrEqual(200);
    }
    expect(pickRaceStarts(nodes, avoid, 4)).toEqual(starts);
  });
});

describe('race route', () => {
  const start = pickRaceStarts(nodes, [], 1)[0];
  const r = buildRaceRoute(nodes, start, 8, 3);

  it('is a connected, non-repeating walk with a checkpoint every 2 nodes', () => {
    expect(r.path[0]).toBe(start);
    expect(r.path.length).toBe(17);
    expect(new Set(r.path).size).toBe(r.path.length);
    for (let i = 1; i < r.path.length; i++) expect(nodes[r.path[i - 1]].neighbors).toContain(r.path[i]);
    expect(r.checkpoints.length).toBe(8);
    expect(r.checkpoints[7].pathIdx).toBe(16);
    expect(r.checkpoints[0].x).toBe(nodes[r.path[2]].x);
  });

  it('legs sum the distance to the finish', () => {
    expect(r.legs[7]).toBe(0);
    for (let k = 0; k < 7; k++) expect(r.legs[k]).toBeGreaterThan(r.legs[k + 1]);
  });

  it('is deterministic per seed and varies between seeds', () => {
    expect(buildRaceRoute(nodes, start, 8, 3).path).toEqual(r.path);
    const others = [4, 5, 6, 7].map((s) => buildRaceRoute(nodes, start, 8, s).path.join());
    expect(others.some((o) => o !== r.path.join())).toBe(true);
  });

  it('still builds a full route from a corner node', () => {
    const corner = nodes.findIndex((n) => n.neighbors.length === 2);
    const rc = buildRaceRoute(nodes, corner, 8, 9);
    expect(rc.checkpoints.length).toBe(8);
  });
});

describe('checkpoints and ranking', () => {
  const r = buildRaceRoute(nodes, pickRaceStarts(nodes, [], 1)[0], 3, 2);

  it('only advances inside the checkpoint, and finishes on the last one', () => {
    const p = createProgress();
    const c0 = r.checkpoints[0];
    expect(passCheckpoint(p, r, c0.x + CHECKPOINT_RADIUS + 1, c0.z, 1)).toBeNull();
    expect(passCheckpoint(p, r, c0.x + 2, c0.z, 1)).toBe('checkpoint');
    expect(p.cp).toBe(1);
    // skipping ahead doesn't count
    expect(passCheckpoint(p, r, r.checkpoints[2].x, r.checkpoints[2].z, 2)).toBeNull();
    passCheckpoint(p, r, r.checkpoints[1].x, r.checkpoints[1].z, 3);
    expect(passCheckpoint(p, r, r.checkpoints[2].x, r.checkpoints[2].z, 42)).toBe('finished');
    expect(p.finished).toBe(true);
    expect(p.finishTime).toBe(42);
    expect(passCheckpoint(p, r, r.checkpoints[2].x, r.checkpoints[2].z, 50)).toBeNull();
    expect(remainingDistance(p, r, 0, 0)).toBe(0);
  });

  it('ranks finished by time, then by distance left, DNF last', () => {
    const mk = (cp: number, rem: number, fin = 0, dnf = false): RankEntry => ({ progress: { cp, finished: fin > 0, finishTime: fin, dnf }, remaining: rem });
    const e = [mk(1, 300), mk(3, 0, 60), mk(2, 120), mk(0, 50, 0, true), mk(3, 0, 55)];
    expect(rankRacers(e)).toEqual([4, 1, 2, 0, 3]);
    expect(positionOf(e, 0)).toBe(4);
    expect(positionOf(e, 4)).toBe(1);
    expect(positionOf(e, 3)).toBe(5);
  });

  it('remaining distance shrinks toward the next checkpoint', () => {
    const p = createProgress();
    const c = r.checkpoints[0];
    expect(remainingDistance(p, r, c.x + 50, c.z)).toBeGreaterThan(remainingDistance(p, r, c.x + 10, c.z));
    expect(remainingDistance(p, r, c.x, c.z)).toBeCloseTo(r.legs[0]);
  });
});

describe('race rules', () => {
  it('pays by position', () => {
    expect([1, 2, 3, 4].map(racePrize)).toEqual([800, 300, 100, 0]);
    expect(ordinal(1)).toBe('1st');
    expect(ordinal(2)).toBe('2nd');
    expect(ordinal(3)).toBe('3rd');
    expect(ordinal(4)).toBe('4th');
    expect(ordinal(11)).toBe('11th');
  });

  it('counts down 3-2-1-GO', () => {
    expect(countdownLabel(0)).toBe('3');
    expect(countdownLabel(1.2)).toBe('2');
    expect(countdownLabel(2.5)).toBe('1');
    expect(countdownGo(2.99)).toBe(false);
    expect(countdownLabel(COUNTDOWN)).toBe('GO!');
    expect(countdownGo(COUNTDOWN)).toBe(true);
    expect(countdownLabel(COUNTDOWN + 2)).toBe('');
  });

  it('rubber-bands leaders down and stragglers up, within limits', () => {
    expect(rubberBand(0)).toBe(1);
    expect(rubberBand(100)).toBeLessThan(1);
    expect(rubberBand(-100)).toBeGreaterThan(1);
    expect(rubberBand(5000)).toBe(RUBBER_MIN);
    expect(rubberBand(-5000)).toBe(RUBBER_MAX);
  });

  it('slows for corners, not for straights', () => {
    expect(cornerSpeed(35, 0, 5)).toBe(35);
    expect(cornerSpeed(35, Math.PI / 2, 0)).toBeCloseTo(11);
    expect(cornerSpeed(35, Math.PI / 2, 30)).toBeGreaterThan(11);
    expect(cornerSpeed(35, Math.PI / 2, 500)).toBe(35);
    const r = buildRaceRoute(nodes, pickRaceStarts(nodes, [], 1)[0], 8, 3);
    for (let k = 1; k < r.path.length - 1; k++) {
      const a = turnAngle(nodes, r.path, k);
      expect(a < 0.01 || Math.abs(a - Math.PI / 2) < 0.01).toBe(true);
    }
  });

  it('aborts for heat, leaving the car, death or a job', () => {
    const ok = { outOfCar: 0, stars: 0, dead: false, missionActive: false };
    expect(abortReason(ok)).toBeNull();
    expect(abortReason({ ...ok, stars: 2 })).toBeNull();
    expect(abortReason({ ...ok, stars: 3 })).not.toBeNull();
    expect(abortReason({ ...ok, outOfCar: OUT_OF_CAR_LIMIT - 1 })).toBeNull();
    expect(abortReason({ ...ok, outOfCar: OUT_OF_CAR_LIMIT + 0.1 })).not.toBeNull();
    expect(abortReason({ ...ok, dead: true })).not.toBeNull();
    expect(abortReason({ ...ok, missionActive: true })).not.toBeNull();
  });

  it('formats the clock', () => {
    expect(formatRaceTime(65.34)).toBe('1:05.3');
    expect(formatRaceTime(3)).toBe('0:03.0');
  });
});
