import { describe, expect, it } from 'vitest';
import { cabinZone, occupantDamage, OCCUPANT_HP } from '../src/combat/windowLogic';

const sedan = { halfExtents: [0.95, 0.7, 2.3] as [number, number, number], cabinLength: 2.1, cabinOffsetZ: -0.15, open: false };
const bike = { ...sedan, halfExtents: [0.4, 0.6, 1.1] as [number, number, number], open: true };

describe('shooting into vehicles', () => {
  it('the glass is the upper cabin, not the doors or the bonnet', () => {
    expect(cabinZone(sedan, 0.9, 0.5, 0)).toBe('window');
    expect(cabinZone(sedan, 0.9, -0.3, 0)).toBe('body'); // door panel
    expect(cabinZone(sedan, 0, 0.5, 2)).toBe('body'); // bonnet
  });
  it('riders of open vehicles are exposed', () => {
    expect(cabinZone(bike, 0.2, 0.3, 0)).toBe('rider');
    expect(cabinZone(bike, 0.2, -0.5, 0)).toBe('body');
  });
  it('glass takes some sting out; a few shots kill the driver', () => {
    expect(occupantDamage(OCCUPANT_HP, 30, 'window')).toBeGreaterThan(OCCUPANT_HP - 30);
    expect(occupantDamage(OCCUPANT_HP, 30, 'body')).toBe(OCCUPANT_HP);
    let hp = OCCUPANT_HP, shots = 0;
    while (hp > 0 && shots < 20) { hp = occupantDamage(hp, 25, 'window'); shots++; }
    expect(shots).toBeLessThanOrEqual(4);
  });
});
