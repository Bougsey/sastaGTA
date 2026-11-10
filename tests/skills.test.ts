import { describe, expect, it } from 'vitest';
import {
  BARBER_MENU, createSkills, dailyFade, meleeMultiplier, practice, sprintSeconds, validateSkills, WORKOUTS,
} from '../src/progress/skillsLogic';

describe('player skills', () => {
  it('practice raises a skill with diminishing returns, capped at 100', () => {
    const s = createSkills();
    const first = practice(s, 'stamina', 10);
    for (let k = 0; k < 40; k++) practice(s, 'stamina', 10);
    const late = practice(s, 'stamina', 10);
    expect(first).toBeGreaterThan(late);
    expect(s.stamina).toBeLessThanOrEqual(100);
  });
  it('training pays off in gameplay', () => {
    const s = createSkills();
    const sprint0 = sprintSeconds(s), punch0 = meleeMultiplier(s);
    for (let k = 0; k < 10; k++) practice(s, WORKOUTS.treadmill.skill, WORKOUTS.treadmill.gain);
    for (let k = 0; k < 10; k++) practice(s, WORKOUTS.akhada.skill, WORKOUTS.akhada.gain);
    expect(sprintSeconds(s)).toBeGreaterThan(sprint0 * 1.5);
    expect(meleeMultiplier(s)).toBeGreaterThan(punch0 * 1.2);
  });
  it('neglected skills fade slowly but never below the floor', () => {
    const s = createSkills();
    s.strength = 60;
    for (let d = 0; d < 3; d++) dailyFade(s);
    expect(s.strength).toBe(60); // a few days off is fine
    for (let d = 0; d < 100; d++) dailyFade(s);
    expect(s.strength).toBe(10);
  });
  it('validates saved skills', () => {
    expect(validateSkills({ stamina: 999, strength: -5, driving: 'x' })).toMatchObject({ stamina: 100, strength: 0, driving: 10 });
    expect(validateSkills(null).stamina).toBe(10);
  });
  it('has barber menus for both countries', () => {
    expect(BARBER_MENU.usa.length).toBeGreaterThan(2);
    expect(BARBER_MENU.india.length).toBeGreaterThan(2);
    for (const h of [...BARBER_MENU.usa, ...BARBER_MENU.india]) expect(h.price).toBeGreaterThan(0);
  });
});
