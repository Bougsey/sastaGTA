import { describe, expect, it } from 'vitest';
import { launchRate, pickShell, shellSpec, starDir } from '../src/fx/fireworkLogic';

describe('fireworks', () => {
  it('only at night; Indian evenings are busiest; a midnight show everywhere', () => {
    expect(launchRate(0.2, 21, 'india')).toBe(0);
    expect(launchRate(1, 21, 'india')).toBeGreaterThan(launchRate(1, 21, 'usa'));
    expect(launchRate(1, 0.1, 'usa')).toBeGreaterThan(1);
  });
  it('shell shapes', () => {
    expect(pickShell(0)).toBe('peony');
    expect(pickShell(0.99)).toBe('crackle');
    expect(shellSpec('willow').life).toBeGreaterThan(shellSpec('peony').life);
  });
  it('star directions are unit length', () => {
    const o: [number, number, number] = [0, 0, 0];
    for (const k of ['peony', 'ring'] as const) for (let i = 0; i < 20; i++) {
      starDir(k, i, 20, 0.5, o);
      expect(Math.hypot(...o)).toBeCloseTo(1, 5);
    }
  });
});
