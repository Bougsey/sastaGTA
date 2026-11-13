import { describe, expect, it } from 'vitest';
import { mouseDeltaOk } from '../src/core/Input';

describe('mouse spike filter', () => {
  it('keeps normal and fast flicks, drops sudden spikes', () => {
    expect(mouseDeltaOk(5, 2, 4, false)).toBe(true);
    expect(mouseDeltaOk(120, 0, 100, false)).toBe(true); // a fast, continuous flick
    expect(mouseDeltaOk(300, 0, 250, false)).toBe(true);
    expect(mouseDeltaOk(350, -200, 3, false)).toBe(false); // out of nowhere
    expect(mouseDeltaOk(900, 0, 800, false)).toBe(false);
  });
  it('ignores the jump right after locking', () => {
    expect(mouseDeltaOk(200, 50, 0, true)).toBe(false);
    expect(mouseDeltaOk(10, 3, 0, true)).toBe(true);
  });
});
