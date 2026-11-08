import { describe, expect, it } from 'vitest';
import { FixedLoop } from '../src/core/FixedLoop';

describe('FixedLoop', () => {
  it('runs a whole number of steps and returns alpha', () => {
    const loop = new FixedLoop(1 / 60);
    let steps = 0;
    const a = loop.advance(2.5 / 60, () => steps++);
    expect(steps).toBe(2);
    expect(a).toBeCloseTo(0.5);
  });

  it('caps steps per frame and drops backlog', () => {
    const loop = new FixedLoop(1 / 60, 5);
    let steps = 0;
    loop.advance(1, () => steps++);
    expect(steps).toBe(5);
    steps = 0;
    loop.advance(0, () => steps++);
    expect(steps).toBe(0);
  });
});
