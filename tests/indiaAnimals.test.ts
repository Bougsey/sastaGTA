import { describe, expect, it } from 'vitest';
import { animalBudget, animalStep, createAnimal, knockDown, loungeChance, loungeDisturbed, preferredHaunt, type Senses } from '../src/ai/animalLogic';
import { CITIES } from '../src/world/theme';

const calm = (): Senses => ({ playerX: 100, playerZ: 100, playerSpeed: 1, carDist: Infinity, carX: 0, carZ: 0, noiseX: 0, noiseZ: 0, noiseAge: 99 });
const rnd = () => 0.5;

describe('India strays: lounging, haunts, budgets', () => {
  it('a lounging dog stays put until someone runs past or a gun goes off', () => {
    const a = createAnimal('dog', 0, 0);
    a.lounge = true;
    for (let i = 0; i < 600; i++) animalStep(a, calm(), 1 / 60, rnd);
    expect(a.lounge).toBe(true);
    expect(a.x).toBe(0);
    const run = { ...calm(), playerX: 3, playerZ: 0, playerSpeed: 6 };
    animalStep(a, run, 1 / 60, rnd);
    expect(a.lounge).toBe(false);
    const b = createAnimal('dog', 0, 0);
    b.lounge = true;
    animalStep(b, { ...calm(), noiseX: 5, noiseZ: 0, noiseAge: 0.05 }, 1 / 60, rnd);
    expect(b.lounge).toBe(false);
    expect(b.mode).toBe('flee');
  });

  it('a cat on a ledge jumps down when approached; a cow lying in the road ignores cars', () => {
    const c = createAnimal('cat', 0, 0);
    c.lounge = true;
    c.perchY = 3;
    expect(loungeDisturbed(c, { ...calm(), playerX: 8, playerZ: 0 }, 8)).toBe(false);
    animalStep(c, { ...calm(), playerX: 1.5, playerZ: 0 }, 1 / 60, rnd);
    expect(c.lounge).toBe(false);
    expect(c.perchY).toBe(0);
    const cow = createAnimal('cow', 0, 0);
    cow.lounge = true;
    expect(loungeDisturbed(cow, { ...calm(), carDist: 1, carX: 1, carZ: 0 }, 50)).toBe(false);
    knockDown(cow);
    expect(cow.lounge).toBe(false);
  });

  it('each species haunts its own kind of place', () => {
    const roll = (k: Parameters<typeof preferredHaunt>[0], night = 0) => new Set(Array.from({ length: 50 }, (_, i) => preferredHaunt(k, i / 50, night)));
    expect(roll('cat').has('perch')).toBe(true);
    expect(roll('dog').has('parkedCar')).toBe(true);
    expect(roll('cow').has('road') && roll('cow').has('stall')).toBe(true);
    expect([...roll('rat', 1)]).toEqual(['garbage']);
    expect(loungeChance('rat', 0)).toBe(0);
    expect(loungeChance('dog', 1)).toBeGreaterThan(loungeChance('dog', 0));
  });

  it('Indian cities keep plenty of strays around; the US city only a few', () => {
    const size = 11 * 52 + 12 * 9;
    const mum = animalBudget(CITIES.mumbai.animals, size);
    expect(mum.dog).toBeGreaterThanOrEqual(12);
    expect(mum.cat).toBeGreaterThanOrEqual(6);
    expect(mum.cow).toBeGreaterThanOrEqual(2);
    const us = animalBudget(CITIES.sasta.animals, 11 * 64 + 12 * 14);
    expect(us.cow).toBe(0);
    expect(us.dog).toBeLessThan(mum.dog / 4);
  });
});
