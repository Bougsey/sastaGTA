import { canRun, createFault, recordFault, recordOk, type FaultState } from './faultLogic';

export interface GuardedSystem {
  name: string;
  /** the game can't continue without it: never benched, ends the session if it keeps failing */
  critical?: boolean;
  run: (dt: number) => void;
}

interface Slot extends GuardedSystem {
  fault: FaultState;
  /** smoothed cost per run (ms), sampled for the debug panel */
  ms: number;
}

/**
 * Runs a fixed list of systems in order, each behind a try/catch (rules: faultLogic.ts).
 * The list is built once, so running it allocates nothing.
 */
export class SystemGuard {
  private slots: Slot[];
  private seen = new Set<string>();
  /** debug panel: time every system (off by default, performance.now() isn't free) */
  profile = false;
  onFault: ((name: string, error: Error, benched: boolean) => void) | null = null;
  onFatal: ((name: string, error: Error) => void) | null = null;

  constructor(systems: GuardedSystem[]) {
    this.slots = systems.map((s) => ({ ...s, fault: createFault(), ms: 0 }));
  }

  /** `now`: a clock in seconds that never goes back. Returns false when a fatal error stopped the run. */
  run(dt: number, now: number): boolean {
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      if (!canRun(s.fault, now)) continue;
      const t0 = this.profile ? performance.now() : 0;
      try {
        s.run(dt);
        if (s.fault.streak > 0) recordOk(s.fault);
      } catch (e) {
        if (!this.fail(s, e, now)) return false;
      }
      if (this.profile) s.ms += (performance.now() - t0 - s.ms) * 0.05;
    }
    return true;
  }

  private fail(s: Slot, e: unknown, now: number): boolean {
    const err = e instanceof Error ? e : new Error(String(e));
    const act = recordFault(s.fault, now, !!s.critical, err.message);
    // log each distinct error once: 60 copies a second would bury the console
    const key = `${s.name}:${err.message}`;
    if (!this.seen.has(key)) {
      this.seen.add(key);
      console.error(`[guard] ${s.name} failed`, err);
      this.onFault?.(s.name, err, act === 'bench');
    }
    if (act !== 'fatal') return true;
    this.onFatal?.(s.name, err);
    return false;
  }

  /** systems that failed at least once / the slowest ones (debug panel) */
  report(top = 5): string {
    const bad = this.slots.filter((s) => s.fault.total > 0).map((s) => `${s.name}×${s.fault.total}`);
    const slow = this.profile ? [...this.slots].sort((a, b) => b.ms - a.ms).slice(0, top).map((s) => `${s.name} ${s.ms.toFixed(2)}`) : [];
    return [bad.length ? `faults: ${bad.join(' ')}` : 'faults: none', slow.length ? `ms: ${slow.join(' · ')}` : ''].filter(Boolean).join('\n');
  }
}
