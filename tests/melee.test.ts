import { describe, expect, it } from 'vitest';
import {
  BLOCK_SCALE, blockedDamage, createMeleeState, isFinisher, MELEE, meleeHits, meleeProgress, pressAttack, resetMelee, strikeFraction, tickMelee,
  type MeleeConfig, type MeleeState, type MeleeTarget,
} from '../src/combat/meleeLogic';

const fists = MELEE.fists;
const knife = MELEE.knife;
const tgt = (x: number, z: number, alive = true, dy = 0): MeleeTarget => ({ x, z, dy, radius: 0.3, alive });

/** Steps the state at 60 Hz until the next strike; returns the move that landed. */
function runToStrike(s: MeleeState, cfg: MeleeConfig, maxSteps = 120): number {
  for (let i = 0; i < maxSteps; i++) if (tickMelee(s, cfg, 1 / 60) === 'strike') return s.move;
  throw new Error('no strike');
}
function runToIdle(s: MeleeState, cfg: MeleeConfig): void {
  for (let i = 0; i < 240 && s.phase !== 'idle'; i++) tickMelee(s, cfg, 1 / 60);
}

describe('meleeHits', () => {
  const out: number[] = [];
  it('hits a target in front within range', () => {
    // facing +Z (yaw 0)
    expect(meleeHits(0, 0, 0, [tgt(0, 1.2)], fists.range, fists.arc, 1, out)).toEqual([0]);
  });
  it('misses out of range (range + body radius)', () => {
    expect(meleeHits(0, 0, 0, [tgt(0, fists.range + 0.35)], fists.range, fists.arc, 1, out)).toEqual([]);
    expect(meleeHits(0, 0, 0, [tgt(0, fists.range + 0.25)], fists.range, fists.arc, 1, out)).toEqual([0]);
  });
  it('the knife reaches further than fists', () => {
    const t = [tgt(0, 2.0)];
    expect(meleeHits(0, 0, 0, t, fists.range, fists.arc, 1, out)).toEqual([]);
    expect(meleeHits(0, 0, 0, t, knife.range, knife.arc, 1, out)).toEqual([0]);
  });
  it('misses targets behind or beside you, outside the arc', () => {
    expect(meleeHits(0, 0, 0, [tgt(0, -1)], fists.range, fists.arc, 1, out)).toEqual([]);
    expect(meleeHits(0, 0, 0, [tgt(1.2, 0)], fists.range, 0.6, 1, out)).toEqual([]); // 90° off
    expect(meleeHits(0, 0, 0, [tgt(0.5, 1)], fists.range, 0.6, 1, out)).toEqual([0]); // ~27° off
  });
  it('respects yaw', () => {
    // facing +X
    expect(meleeHits(0, 0, Math.PI / 2, [tgt(1.2, 0)], fists.range, fists.arc, 1, out)).toEqual([0]);
    expect(meleeHits(0, 0, Math.PI / 2, [tgt(0, 1.2)], fists.range, fists.arc, 1, out)).toEqual([]);
  });
  it('a target right on top of you counts even if not in the cone', () => {
    expect(meleeHits(0, 0, 0, [tgt(0, -0.2)], fists.range, fists.arc, 1, out)).toEqual([0]);
  });
  it('skips dead targets and targets on another level', () => {
    expect(meleeHits(0, 0, 0, [tgt(0, 1, false)], fists.range, fists.arc, 1, out)).toEqual([]);
    expect(meleeHits(0, 0, 0, [tgt(0, 1, true, 3)], fists.range, fists.arc, 1, out)).toEqual([]);
  });
  it('returns the closest first, capped at max', () => {
    const t = [tgt(0, 1.5), tgt(0.1, 0.8), tgt(0, -1), tgt(-0.2, 1.1)];
    expect(meleeHits(0, 0, 0, t, 2, 0.9, 3, out)).toEqual([1, 3, 0]);
    expect(meleeHits(0, 0, 0, t, 2, 0.9, 1, out)).toEqual([1]);
    expect(meleeHits(0, 0, 0, t, knife.range, knife.arc, knife.maxTargets, out)).toEqual([1, 3]);
  });
  it('reuses the output array', () => {
    const o: number[] = [9, 9, 9];
    const r = meleeHits(0, 0, 0, [tgt(0, 1)], 2, 1, 2, o);
    expect(r).toBe(o);
    expect(o).toEqual([0]);
  });
});

describe('melee combo', () => {
  it('a press winds up, then strikes once after the windup', () => {
    const s = createMeleeState();
    expect(pressAttack(s, fists)).toBe(true);
    expect(s.phase).toBe('windup');
    let strikes = 0, steps = 0;
    for (let i = 0; i < 60; i++) {
      if (tickMelee(s, fists, 1 / 60) === 'strike') {
        strikes++;
        steps = steps || i + 1;
      }
    }
    expect(strikes).toBe(1);
    expect(steps / 60).toBeCloseTo(fists.moves[0].windup, 1);
    expect(s.phase).toBe('idle');
  });

  it('chains jab, cross, hook inside the combo window, then wraps', () => {
    const s = createMeleeState();
    const moves: number[] = [];
    for (let k = 0; k < 4; k++) {
      expect(pressAttack(s, fists)).toBe(true);
      moves.push(runToStrike(s, fists));
      runToIdle(s, fists);
    }
    expect(moves).toEqual([0, 1, 2, 0]);
  });

  it('the combo resets if you wait too long', () => {
    const s = createMeleeState();
    pressAttack(s, fists);
    runToStrike(s, fists);
    runToIdle(s, fists);
    for (let i = 0; i < Math.ceil(fists.comboWindow * 60) + 2; i++) tickMelee(s, fists, 1 / 60);
    pressAttack(s, fists);
    expect(s.move).toBe(0);
  });

  it('a press during the recovery is buffered and starts the next move', () => {
    const s = createMeleeState();
    pressAttack(s, fists);
    runToStrike(s, fists);
    expect(s.phase).toBe('recover');
    expect(pressAttack(s, fists)).toBe(false);
    expect(s.queued).toBe(true);
    let started = false;
    for (let i = 0; i < 60 && !started; i++) started = tickMelee(s, fists, 1 / 60) === 'start';
    expect(started).toBe(true);
    expect(s.move).toBe(1);
    expect(s.phase).toBe('windup');
  });

  it('mashing during the windup does nothing', () => {
    const s = createMeleeState();
    pressAttack(s, fists);
    expect(pressAttack(s, fists)).toBe(false);
    expect(s.queued).toBe(false);
  });

  it('the finisher hits hardest and knocks the target off their feet', () => {
    const m = fists.moves;
    expect(isFinisher(fists, 2)).toBe(true);
    expect(isFinisher(fists, 0)).toBe(false);
    expect(m[2].damage).toBeGreaterThan(m[1].damage);
    expect(m[1].damage).toBeGreaterThan(m[0].damage);
    expect(m[2].knockback).toBeGreaterThan(m[0].knockback * 3);
    expect(m[2].lift).toBeGreaterThan(0);
    expect(m[0].lift).toBe(0);
    // a full combo puts a 40 HP civilian down
    expect(m[0].damage + m[1].damage + m[2].damage).toBeGreaterThanOrEqual(40);
  });

  it('knife slashes are quick and deadly', () => {
    for (const mv of knife.moves) {
      expect(mv.damage).toBeGreaterThan(fists.moves[1].damage);
      expect(mv.windup).toBeLessThanOrEqual(0.1);
    }
    expect(knife.moves[0].damage + knife.moves[1].damage).toBeGreaterThanOrEqual(40);
  });

  it('progress runs 0..1 and the strike lands at strikeFraction', () => {
    const s = createMeleeState();
    expect(meleeProgress(s, fists)).toBe(-1);
    pressAttack(s, fists);
    expect(meleeProgress(s, fists)).toBe(0);
    runToStrike(s, fists);
    expect(meleeProgress(s, fists)).toBeGreaterThanOrEqual(strikeFraction(fists, 0) - 0.01);
    expect(meleeProgress(s, fists)).toBeLessThan(strikeFraction(fists, 0) + 0.06);
    runToIdle(s, fists);
    expect(meleeProgress(s, fists)).toBe(-1);
  });

  it('reset clears everything', () => {
    const s = createMeleeState();
    pressAttack(s, fists);
    resetMelee(s);
    expect(s).toEqual(createMeleeState());
  });
});

describe('blocking', () => {
  it('blocking takes most of the damage off', () => {
    expect(blockedDamage(10, false)).toBe(10);
    expect(blockedDamage(10, true)).toBeCloseTo(10 * BLOCK_SCALE);
    expect(BLOCK_SCALE).toBeLessThan(0.5);
  });
});
