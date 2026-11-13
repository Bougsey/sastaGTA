import { describe, expect, it } from 'vitest';
import { acceptChance, bribeLine, bribePrice, tryBribe } from '../src/ai/bribeLogic';

describe('bribing cops', () => {
  it('costs more per star, and more in Sasta City', () => {
    expect(bribePrice(2, 'india')).toBeGreaterThan(bribePrice(1, 'india'));
    expect(bribePrice(1, 'usa')).toBeGreaterThan(bribePrice(1, 'india'));
  });
  it('Indian street cops take it more often', () => {
    expect(acceptChance(1, 'india')).toBeGreaterThan(acceptChance(1, 'usa'));
    expect(acceptChance(3, 'india')).toBe(0);
  });
  it('outcomes', () => {
    expect(tryBribe(3, 'india', 999, 0)).toBe('tooHot');
    expect(tryBribe(1, 'india', 0, 0)).toBe('broke');
    expect(tryBribe(1, 'india', 999, 0.1)).toBe('accepted');
    expect(tryBribe(1, 'india', 999, 0.99)).toBe('refused');
  });
  it('has lines', () => {
    expect(bribeLine('india', true, 0.5).length).toBeGreaterThan(5);
    expect(bribeLine('usa', false, 0.99).length).toBeGreaterThan(5);
  });
});
