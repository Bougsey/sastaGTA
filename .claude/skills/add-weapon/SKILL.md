---
name: add-weapon
description: Add a weapon with fire rate, recoil, ammo, spread, and hit feedback. Use when adding or changing guns.
---
1. Add a weapon config in `src/combat/weapons/configs.ts` (damage, fireRate, magSize, spread, recoil pattern, ADS FOV) and append it to `WEAPON_ORDER`.
2. Guns use a hitscan Rapier raycast (`Combat.fireHitscan`). Use a projectile entity only for rockets and grenades.
3. Recoil goes through `CameraRig.addRecoil()`, not the weapon mesh.
4. Emit a `hit` event on the event bus (`src/core/EventBus.ts`). The HUD and AI listen to it.
5. Unit test the damage and ammo math in `tests/weapons.test.ts`. Verify with Playwright via `/?scenario=shoot-test` by firing at a test target.
