---
name: add-vehicle
description: Add a new drivable vehicle type with tuned handling, model, and damage model. Use when adding or tuning a car, bike, or truck.
---
1. Add a config entry in `src/vehicles/configs/` (mass, engine force, grip, brake, max steer, suspension). Register it in `VEHICLE_CONFIGS`.
2. The Rapier vehicle controller in `src/vehicles/Vehicle.ts` reads everything from the config. Do not hardcode numbers in the controller.
3. Placeholder meshes come from `src/vehicles/VehicleMesh.ts` (box body + cabin + wheels), driven by the config's `body` dimensions and colors, so a new type is testable before any art exists.
4. Add a test-drive entry to the debug spawner (`src/core/Debug.ts`, "Spawn" row). New configs show up there automatically.
5. Verify with Playwright: open `/?scenario=drive-test&vehicle=<id>&debug=1`, drive for 10s, take a screenshot, and check the console.
