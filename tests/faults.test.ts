import { describe, expect, it, vi } from 'vitest';
import {
  badPosition, BENCH_AFTER, BENCH_MAX, BENCH_SECONDS, canRun, createFault, FATAL_AFTER, isStaleBuildError, mayAutoReload, recordFault, recordOk, startErrorText,
} from '../src/core/faultLogic';
import { SystemGuard } from '../src/core/SystemGuard';

describe('fault rules', () => {
  it('benches a system that keeps failing, longer each time, and lets it back in', () => {
    const f = createFault();
    for (let i = 1; i < BENCH_AFTER; i++) expect(recordFault(f, 10, false)).toBe('skip');
    expect(recordFault(f, 10, false)).toBe('bench');
    expect(canRun(f, 10 + BENCH_SECONDS - 0.1)).toBe(false);
    expect(canRun(f, 10 + BENCH_SECONDS)).toBe(true);
    for (let k = 0; k < 10; k++) for (let i = 0; i < BENCH_AFTER; i++) recordFault(f, 100, false);
    expect(f.until).toBe(100 + BENCH_MAX);
  });
  it('one good step clears the streak', () => {
    const f = createFault();
    recordFault(f, 0, false);
    recordFault(f, 0, false);
    recordOk(f);
    expect(recordFault(f, 0, false)).toBe('skip');
  });
  it('critical systems are never benched but end the session if they stay broken', () => {
    const f = createFault();
    for (let i = 1; i < FATAL_AFTER; i++) expect(recordFault(f, 0, true)).toBe('skip');
    expect(recordFault(f, 0, true)).toBe('fatal');
  });
  it('a physics panic is fatal at once', () => {
    expect(recordFault(createFault(), 0, false, 'RuntimeError: unreachable')).toBe('fatal');
    expect(recordFault(createFault(), 0, false, 'recursive use of an object detected which would lead to unsafe aliasing in rust')).toBe('fatal');
  });
  it('recognises a file removed by a newer deploy, and only reloads once a minute', () => {
    expect(isStaleBuildError('Failed to fetch dynamically imported module: https://x/assets/Game-abc.js')).toBe(true);
    expect(isStaleBuildError('Importing a module script failed.')).toBe(true);
    expect(isStaleBuildError('x is not a function')).toBe(false);
    expect(mayAutoReload(null, 5)).toBe(true);
    expect(mayAutoReload(1000, 2000)).toBe(false);
    expect(mayAutoReload(1000, 70_000)).toBe(true);
  });
  it('explains start errors in plain words', () => {
    expect(startErrorText('', true, false)).toMatch(/WebGL/);
    expect(startErrorText('Failed to fetch dynamically imported module', false, true)).toMatch(/offline/);
    expect(startErrorText('Array buffer allocation failed', true, true)).toMatch(/memory/);
    expect(startErrorText('boom', true, true)).toMatch(/safe/);
  });
  it('spots a broken position', () => {
    expect(badPosition(NaN, 0, 0, 300)).toBe(true);
    expect(badPosition(0, -60, 0, 300)).toBe(true);
    expect(badPosition(10, 1.2, -300, 300)).toBe(false);
  });
});

describe('SystemGuard', () => {
  it('keeps the other systems running when one throws', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let ok = 0, faults = 0;
    const g = new SystemGuard([
      { name: 'bad', run: () => { throw new Error('nope'); } },
      { name: 'good', run: () => { ok++; } },
    ]);
    g.onFault = () => { faults++; };
    for (let i = 0; i < 30; i++) expect(g.run(1 / 60, i / 60)).toBe(true);
    expect(ok).toBe(30);
    expect(faults).toBe(1); // reported once, not 30 times
    expect(g.report()).toContain('bad×3'); // benched after three
  });
  it('stops on a fatal error and says which system', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let who = '', after = 0;
    const g = new SystemGuard([
      { name: 'physics', critical: true, run: () => { throw new Error('RuntimeError: unreachable'); } },
      { name: 'later', run: () => { after++; } },
    ]);
    g.onFatal = (n) => { who = n; };
    expect(g.run(1 / 60, 0)).toBe(false);
    expect(who).toBe('physics');
    expect(after).toBe(0);
  });
});
