import { describe, expect, it } from 'vitest';
import { bailDamage, BAIL_MIN_SPEED, courierItem, ropeDuration } from '../src/character/gearLogic';
import { canBuy, gunShopCatalog, type Buyer } from '../src/shop/gunShopLogic';

describe('bailing out of a moving vehicle', () => {
  it('is free at walking pace and hurts more the faster you go', () => {
    expect(bailDamage(BAIL_MIN_SPEED - 0.1)).toBe(0);
    expect(bailDamage(10)).toBeGreaterThan(0);
    expect(bailDamage(25)).toBeGreaterThan(bailDamage(12));
    expect(bailDamage(-25)).toBe(bailDamage(25));
    expect(bailDamage(200)).toBeLessThan(100); // never instant death on its own
  });
});

describe('gear', () => {
  it('rope haul takes longer for longer ropes', () => {
    expect(ropeDuration(40)).toBeGreaterThan(ropeDuration(5));
  });
  it('the courier brings a parachute first, then the rope', () => {
    expect(courierItem(false, false)).toBe('chute');
    expect(courierItem(true, false)).toBe('rope');
    expect(courierItem(true, true)).toBeNull();
  });
  it('the gun shop sells each piece of gear once', () => {
    const items = gunShopCatalog();
    const chute = items.find((i) => i.id === 'gear:chute')!;
    const rope = items.find((i) => i.id === 'gear:rope')!;
    const b: Buyer = { money: 5000, stars: 0, owned: { pistol: true, rifle: false, shotgun: false, smg: false, sniper: false, rpg: false }, reserve: { pistol: 0, rifle: 0, shotgun: 0, smg: 0, sniper: 0, rpg: 0 }, armor: 0, chute: false, rope: false };
    expect(canBuy(chute, b)).toBe('ok');
    expect(canBuy(chute, { ...b, chute: true })).toBe('owned');
    expect(canBuy(rope, { ...b, rope: true })).toBe('owned');
  });
});

import { rearSkidLevel, riderPose, slideCrash } from '../src/vehicles/bikeLogic';
describe('bike rear brake', () => {
  it('a locked rear skids audibly at speed, not when stopped', () => {
    expect(rearSkidLevel(1, 0.5)).toBe(0);
    expect(rearSkidLevel(0.3, 20)).toBe(0);
    expect(rearSkidLevel(1, 20)).toBeGreaterThan(0.5);
  });
  it('only a long, wild slide at speed throws the rider', () => {
    const s = { slideOver: 0 };
    expect(slideCrash(s, true, 0.6, 20, 1)).toBe(false); // controlled powerslide
    let crashed = false;
    for (let i = 0; i < 40 && !crashed; i++) crashed = slideCrash(s, true, 1.3, 20, 1 / 60);
    expect(crashed).toBe(true);
    const slow = { slideOver: 0 };
    for (let i = 0; i < 120; i++) expect(slideCrash(slow, true, 1.5, 5, 1 / 60)).toBe(false);
  });
  it('rider hangs into the turn and leans forward on a wheelie', () => {
    const right = riderPose(0.5, 0, 15, 0, 0, false);
    expect(right.roll).toBeGreaterThan(0);
    expect(right.hang).toBeGreaterThan(0);
    expect(riderPose(0, 0.5, 8, 0, 0, false).pitch).toBeGreaterThan(riderPose(0, 0, 8, 0, 0, false).pitch);
  });
});

import { damageTaken } from '../src/vehicles/damage';
import { WEAPONS } from '../src/combat/weapons/configs';
describe('vehicle toughness', () => {
  it('a tank shrugs off bullets but rockets still hurt it', () => {
    expect(damageTaken(10, 14, 'bullet')).toBeLessThan(0.3);
    expect(damageTaken(100, 14, 'blast')).toBeGreaterThan(20);
    expect(damageTaken(10, 1, 'bullet')).toBe(10);
    expect(damageTaken(10, 14, 'raw')).toBe(10);
  });
  it('the bazooka fires rockets, the marksman rifle zooms deep', () => {
    expect(WEAPONS.rpg.explosive?.damage).toBeGreaterThan(100);
    expect(WEAPONS.sniper.adsFov).toBeLessThan(25);
  });
});

import { groundEffect, heliApproach, HELI_ACCEL } from '../src/vehicles/heliLogic';
describe('helicopter momentum', () => {
  it('takes seconds to reach top speed and coasts when the stick is released', () => {
    const v = { x: 0, z: 0 };
    let t = 0;
    while (Math.hypot(v.x, v.z) < 40 && t < 20) {
      heliApproach(v.x, v.z, 0, 44, 0.05, 1 / 60, v);
      t += 1 / 60;
    }
    expect(t).toBeGreaterThan(40 / HELI_ACCEL * 0.95);
    heliApproach(0, 40, 0, 0, 0.5, 1 / 60, v);
    expect(v.z).toBeGreaterThan(39.9); // can't stop on a dime
  });
  it('no forward flight on the skids', () => {
    expect(groundEffect(0)).toBe(0);
    expect(groundEffect(5)).toBe(1);
  });
});

import { driftCarry } from '../src/vehicles/gripLogic';
describe('drift momentum', () => {
  it('gives back most tyre-scrubbed speed in a slide, not braking or crashes', () => {
    expect(driftCarry(17, 16.5, 0.7, false)).toBeGreaterThan(16.85);
    expect(driftCarry(17, 16.5, 0.7, true)).toBe(16.5); // braking
    expect(driftCarry(17, 12, 0.7, false)).toBe(12); // hit something
    expect(driftCarry(17, 16.5, 0.02, false)).toBe(16.5); // not sliding
  });
});
