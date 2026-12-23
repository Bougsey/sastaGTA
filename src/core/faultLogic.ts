/**
 * Pure rules for surviving errors (unit tested in tests/faults.test.ts).
 *
 * One broken system must never freeze the whole game. Every system runs behind a guard
 * (core/SystemGuard.ts): when it throws it is skipped for that step, after a few failures in a
 * row it is "benched" for a while and tried again, and only a system the game cannot live
 * without (player, vehicles, physics) that keeps failing ends the session, with the progress saved.
 */

/** failures in a row before a system is benched */
export const BENCH_AFTER = 3;
/** first bench time (s); doubles each time, up to the max */
export const BENCH_SECONDS = 4;
export const BENCH_MAX = 60;
/** failures in a row before a critical system ends the session (~1.5 s of fixed steps) */
export const FATAL_AFTER = 90;

/** frames in a row that may fail to draw (~1 s) before the session ends with a message */
export const DRAW_FATAL = 60;

export interface FaultState {
  /** failures in a row */
  streak: number;
  /** failures since launch */
  total: number;
  /** how many times it has been benched */
  benches: number;
  /** game clock (s) when it may run again */
  until: number;
}

export type FaultAction = 'skip' | 'bench' | 'fatal';

export const createFault = (): FaultState => ({ streak: 0, total: 0, benches: 0, until: 0 });

export const canRun = (f: FaultState, now: number): boolean => now >= f.until;

/** A physics-engine (WASM) panic poisons the whole world: nothing after it can be trusted. */
export function isPoisoned(message: string): boolean {
  return /unreachable|recursive use of an object|null pointer passed to rust|memory access out of bounds|table index is out of bounds/i.test(message);
}

export function recordFault(f: FaultState, now: number, critical: boolean, message = ''): FaultAction {
  f.streak++;
  f.total++;
  if (isPoisoned(message)) return 'fatal';
  if (critical) return f.streak >= FATAL_AFTER ? 'fatal' : 'skip';
  if (f.streak < BENCH_AFTER) return 'skip';
  f.until = now + Math.min(BENCH_MAX, BENCH_SECONDS * 2 ** f.benches);
  f.benches++;
  f.streak = 0;
  return 'bench';
}

export function recordOk(f: FaultState): void {
  f.streak = 0;
}

/** A lazy file that is gone (a new version was deployed while this tab was open) or never arrived. */
export function isStaleBuildError(message: string): boolean {
  return /dynamically imported module|importing a module script failed|unable to preload css|loading chunk .* failed|chunkloaderror/i.test(message);
}

/** Reload at most once per `gap` ms, so a build that is really broken can't loop forever. */
export function mayAutoReload(last: number | null, now: number, gap = 60_000): boolean {
  return last === null || !Number.isFinite(last) || now - last > gap || now < last;
}

/** What the player reads when the game can't start. */
export function startErrorText(message: string, online: boolean, webgl: boolean): string {
  if (!webgl) return 'Your browser has 3D graphics (WebGL) turned off. Turn on "Use graphics acceleration" in the browser settings, then restart the browser.';
  if (!online) return 'You seem to be offline. Check your connection and try again.';
  if (isStaleBuildError(message)) return 'A new version just came out, or the download was interrupted. Try again.';
  if (/out of memory|allocation failed|array buffer allocation/i.test(message)) return 'Your device ran out of memory. Close some tabs, pick Low graphics, and try again.';
  return 'Something went wrong while loading. Your saved game is safe.';
}

/** Is a position usable? Broken maths (NaN) or a fall out of the world must be repaired. */
export function badPosition(x: number, y: number, z: number, half: number): boolean {
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return true;
  return y < -40 || y > 2500 || Math.abs(x) > half * 12 + 6000 || Math.abs(z) > half * 12 + 6000;
}
