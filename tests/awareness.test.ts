import { describe, expect, it } from 'vitest';
import { aimedAt, carThreat, dodgeMove, inView, noticesCar, vaultDamage } from '../src/ai/awarenessLogic';

describe('who sees you', () => {
  it('someone facing you sees you; someone with their back turned does not', () => {
    // ped at origin facing +z (yaw 0)
    expect(inView(0, 0, 0, 0, 10)).toBe(true);
    expect(inView(0, 0, 0, 0, -10)).toBe(false);
    expect(inView(0, 0, Math.PI, 0, -10)).toBe(true);
    expect(inView(0, 0, 0, 0.5, -0.5)).toBe(true); // right behind your shoulder: you feel it
  });
  it('a gun points at someone only inside a narrow cone and range', () => {
    expect(aimedAt(0, 0, 0, 1, 0.3, 12)).toBe(true);
    expect(aimedAt(0, 0, 0, 1, 6, 12)).toBe(false);
    expect(aimedAt(0, 0, 0, 1, 0, 60)).toBe(false);
    expect(aimedAt(0, 0, 0, 1, 1.5, 4)).toBe(true); // wider cone up close
  });
});

describe('cars coming at people', () => {
  it('only a car on a collision course is a threat', () => {
    const t = carThreat(0, 0, 0, 1, 10, 1, 0.5, 20);
    expect(t.tti).toBeCloseTo(2);
    expect(carThreat(0, 0, 0, 1, 10, 1, 5, 20).tti).toBe(Infinity); // off to the side
    expect(carThreat(0, 0, 0, 1, 10, 1, 0, -5).tti).toBe(Infinity); // behind
    expect(carThreat(0, 0, 0, 1, 2, 1, 0, 5).tti).toBe(Infinity); // crawling
  });
  it('hearing a fast car counts, but less reliably than seeing it', () => {
    expect(noticesCar(true, 8, 0.5)).toBe(true);
    expect(noticesCar(false, 8, 0.1)).toBe(false);
    expect(noticesCar(false, 25, 0.3)).toBe(true);
  });
  it('agile people vault the bonnet, most dive, some freeze', () => {
    expect(dodgeMove(true, 12, 0.2)).toBe('vault');
    expect(dodgeMove(true, 30, 0.2)).toBe('dive'); // too fast to vault
    expect(dodgeMove(false, 12, 0.2)).toBe('dive');
    expect(dodgeMove(false, 12, 0.95)).toBe('freeze');
    expect(vaultDamage(15)).toBeLessThan(100);
  });
});
