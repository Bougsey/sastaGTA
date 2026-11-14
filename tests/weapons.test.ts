import { describe, expect, it } from 'vitest';
import { WEAPONS, WEAPON_ORDER } from '../src/combat/weapons/configs';
import { addAmmo, buyPrice, canFire, createWeaponState, currentSpread, hitDamage, nextOwned, startReload, tickWeapon, tryFire } from '../src/combat/weapons/WeaponState';

const pistol = WEAPONS.pistol;
const rifle = WEAPONS.rifle;

describe('weapon state', () => {
  it('fires and respects fire rate', () => {
    const s = createWeaponState(pistol);
    expect(tryFire(s, pistol)).toBe(true);
    expect(s.mag).toBe(pistol.magSize - 1);
    expect(tryFire(s, pistol)).toBe(false); // cooldown
    tickWeapon(s, pistol, 1 / pistol.fireRate + 0.001);
    expect(tryFire(s, pistol)).toBe(true);
  });

  it('auto-reloads on empty and moves ammo from reserve', () => {
    const s = createWeaponState(rifle, 40);
    s.mag = 0;
    expect(tryFire(s, rifle)).toBe(false);
    expect(s.reloading).toBe(true);
    tickWeapon(s, rifle, rifle.reloadTime + 0.01);
    expect(s.reloading).toBe(false);
    expect(s.mag).toBe(rifle.magSize);
    expect(s.reserve).toBe(40 - rifle.magSize);
  });

  it('partial reload when reserve is low', () => {
    const s = createWeaponState(pistol, 5);
    s.mag = 2;
    expect(startReload(s, pistol)).toBe(true);
    tickWeapon(s, pistol, 5);
    expect(s.mag).toBe(7);
    expect(s.reserve).toBe(0);
  });

  it('cannot reload a full mag or with no reserve', () => {
    const s = createWeaponState(pistol);
    expect(startReload(s, pistol)).toBe(false);
    s.mag = 1;
    s.reserve = 0;
    expect(startReload(s, pistol)).toBe(false);
  });

  it('cannot fire while reloading', () => {
    const s = createWeaponState(pistol);
    s.mag = 3;
    startReload(s, pistol);
    expect(canFire(s)).toBe(false);
  });

  it('reserve is capped', () => {
    const s = createWeaponState(pistol);
    addAmmo(s, pistol, 99999);
    expect(s.reserve).toBe(pistol.maxReserve);
  });

  it('infinite ammo does not consume the mag', () => {
    const s = createWeaponState(pistol);
    tryFire(s, pistol, true);
    expect(s.mag).toBe(pistol.magSize);
  });

  it('ADS is more accurate and bloom recovers', () => {
    const s = createWeaponState(rifle);
    expect(currentSpread(s, rifle, true, false)).toBeLessThan(currentSpread(s, rifle, false, false));
    tryFire(s, rifle);
    const bloomed = currentSpread(s, rifle, false, false);
    tickWeapon(s, rifle, 2);
    expect(currentSpread(s, rifle, false, false)).toBeLessThan(bloomed);
  });

  it('headshots and range falloff', () => {
    expect(hitDamage(pistol, 10, true)).toBeCloseTo(pistol.damage * pistol.headshotMultiplier);
    expect(hitDamage(pistol, pistol.range, false)).toBeLessThan(pistol.damage);
    expect(hitDamage(pistol, pistol.range, false)).toBeGreaterThan(0);
  });
});

describe('shotgun and weapon ownership', () => {
  const sg = WEAPONS.shotgun;
  it('a full point-blank volley outdamages a pistol shot but falls off with range', () => {
    const pellets = sg.pellets ?? 1;
    expect(pellets).toBeGreaterThan(1);
    expect(hitDamage(sg, 3, false) * pellets).toBeGreaterThan(hitDamage(WEAPONS.pistol, 3, false) * 3);
    expect(hitDamage(sg, sg.range, false)).toBeLessThan(hitDamage(sg, 3, false) * 0.5);
    expect(sg.range).toBeLessThan(WEAPONS.pistol.range);
  });

  it('cycles only through owned weapons', () => {
    const owned = { pistol: true, rifle: true, shotgun: false, smg: false, sniper: false, rpg: false };
    expect(nextOwned(WEAPON_ORDER, owned, 'pistol')).toBe('rifle');
    expect(nextOwned(WEAPON_ORDER, owned, 'rifle')).toBe('pistol');
    // backwards (mouse wheel up) wraps the other way and still skips unowned guns
    expect(nextOwned(WEAPON_ORDER, owned, 'pistol', -1)).toBe('rifle');
    expect(nextOwned(WEAPON_ORDER, { pistol: true, rifle: true, shotgun: true, smg: false, sniper: false, rpg: false }, 'pistol', -1)).toBe('shotgun');
    owned.shotgun = true;
    expect(nextOwned(WEAPON_ORDER, owned, 'rifle')).toBe('shotgun');
    expect(nextOwned(WEAPON_ORDER, owned, 'shotgun')).toBe('pistol');
    expect(nextOwned(WEAPON_ORDER, { ...owned, smg: true, sniper: false, rpg: false }, 'shotgun')).toBe('smg');
    expect(nextOwned(WEAPON_ORDER, { pistol: true, rifle: false, shotgun: false, smg: false, sniper: false, rpg: false }, 'pistol')).toBe('pistol');
  });

  it('buying', () => {
    expect(buyPrice(500, sg.price, false)).toBe(500 - sg.price);
    expect(buyPrice(sg.price - 1, sg.price, false)).toBe(-1);
    expect(buyPrice(9999, sg.price, true)).toBe(-1);
    expect(buyPrice(9999, 0, false)).toBe(-1);
  });

  it('every weapon has a positive muzzle offset and price >= 0', () => {
    for (const id of WEAPON_ORDER) {
      expect(WEAPONS[id].muzzleZ).toBeGreaterThan(0);
      expect(WEAPONS[id].price).toBeGreaterThanOrEqual(0);
    }
  });
});
