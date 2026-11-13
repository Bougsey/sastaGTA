import { describe, expect, it } from 'vitest';
import { honkReaches } from '../src/ai/animalLogic';
describe('honking', () => {
  it('reaches animals ahead of the car, not beside or behind', () => {
    expect(honkReaches(0, 10, 0, 0, 0, 1)).toBe(true);
    expect(honkReaches(0, -10, 0, 0, 0, 1)).toBe(false);
    expect(honkReaches(10, 0, 0, 0, 0, 1)).toBe(false);
    expect(honkReaches(1, -2, 0, 0, 0, 1)).toBe(true); // right next to the car
    expect(honkReaches(0, 30, 0, 0, 0, 1)).toBe(false);
  });
});
