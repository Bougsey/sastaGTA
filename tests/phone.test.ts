import { describe, expect, it } from 'vitest';
import { quote, type PhoneSituation } from '../src/ui/phoneLogic';

const base: PhoneSituation = { inVehicle: true, carDamage: 0.5, flat: false, speed: 0, stars: 0, hurt: 0.5, money: 1000, cooldown: 0 };

describe('phone contacts', () => {
  it('mechanic needs a damaged, stopped car and no cops', () => {
    expect(quote('mechanic', base)).toMatchObject({ ok: true, price: 60 });
    expect(quote('mechanic', { ...base, inVehicle: false }).ok).toBe(false);
    expect(quote('mechanic', { ...base, speed: 20 }).ok).toBe(false);
    expect(quote('mechanic', { ...base, stars: 1 }).ok).toBe(false);
    expect(quote('mechanic', { ...base, carDamage: 0 }).ok).toBe(false);
    expect(quote('mechanic', { ...base, carDamage: 0, flat: true }).ok).toBe(true);
  });
  it('lawyer works up to three stars and costs more each star', () => {
    expect(quote('lawyer', base).ok).toBe(false);
    expect(quote('lawyer', { ...base, stars: 1 }).price).toBe(60);
    expect(quote('lawyer', { ...base, stars: 3 }).price).toBe(540);
    expect(quote('lawyer', { ...base, stars: 4, money: 1e6 }).ok).toBe(false);
  });
  it('doctor, cooldowns and empty pockets', () => {
    expect(quote('doctor', base)).toMatchObject({ ok: true, price: 40 });
    expect(quote('doctor', { ...base, hurt: 0 }).ok).toBe(false);
    expect(quote('doctor', { ...base, cooldown: 5 }).why).toContain('Busy');
    expect(quote('doctor', { ...base, money: 1 }).why).toBe('Not enough money');
  });
});
