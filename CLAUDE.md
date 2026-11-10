# Sasta City (browser open-world driving & action game): project rules

## Stack
- Three.js 0.170 (rendering) + Rapier 0.21 (`@dimforge/rapier3d-compat`, physics in WASM) + Vite 5 (dev server/bundler)
- Plain TypeScript (strict), ES modules. No frameworks for the game loop.
- Audio is synthesized with the Web Audio API (`src/audio/`). There are no audio files.
- All geometry is procedural for now. The only runtime downloads are the lazy JS chunks and a few CC0 photo textures plus a sky HDRI in `public/textures/` (about 3 MB, credits in `public/textures/CREDITS.md`). Keep new assets CC0 and compressed, and list them in CREDITS. No real-world car brands or replicas: vehicles are original designs.

## Architecture
- `src/main.ts`      : title screen only. Lazily imports `src/Game.ts` (+ three + rapier) when the player hits Play.
- `src/core/`        : game loop (fixed 60 Hz step + render interpolation), input manager, event bus, physics wrapper, settings, debug overlay, scenarios
- `src/world/`       : city layout generation (pure `CityGen.ts`), districts, roads, buildings (instanced), props, traffic lights, interiors, environment (time of day/weather)
- `src/vehicles/`    : vehicle configs, Rapier raycast vehicle, mesh builder, damage math, explosions
- `src/character/`   : on-foot controller, enter/exit vehicle state machine (`PlayerState.ts`, pure), camera rig, character mesh
- `src/combat/`      : weapons (configs + pure ammo math), hitscan, recoil, hit feedback
- `src/ai/`          : traffic, pedestrians, police, wanted-level logic (`wanted.ts`, pure)
- `src/missions/`    : jobs: pure objective logic (`missionLogic.ts`) + `MissionManager` (givers, beacons, HUD, rewards)
- `src/ui/`          : HUD, minimap, pause menu, settings
- `src/fx/`          : pooled particles, tracers, muzzle flashes, rain
- `src/ads/`         : ad-slot abstraction (`AdManager.ts`, `slots.ts`) + providers: placeholder (default) and AdSense H5 Games Ads (`AdSenseProvider.ts`, only when `VITE_ADSENSE_CLIENT` is set)
- `src/online/`      : accounts (Firebase Auth, lazy chunk), cloud saves, Sasta Pass / coin packs (Razorpay). `hub.ts` is the small title-screen side; `shared/` is pure code also imported by `/api`
- `src/dialogue/`    : T-to-talk pedestrian chat: personas + scripted replies (pure) and `NpcChat.ts`
- `api/`             : Vercel serverless functions (Node, TypeScript): Razorpay order/verify/webhook, `npc-chat` (Gemini). Server secrets live only here. Never import `api/` from `src/`
- `src/save/`        : localStorage save/load
- `tests/`           : unit tests for pure logic (wanted levels, damage math, ammo, state machines, city gen, ads, save)

## Rules
1. Physics runs on a fixed timestep (60 Hz). Rendering interpolates. Never move physics bodies from render code. Gameplay logic runs inside `fixedUpdate`, and render code only reads.
2. Every gameplay system exposes `update(dt)` (fixed step) and `dispose()`. There are no hidden globals. Systems get what they need through the `GameContext` object.
3. Use instancing (`InstancedMesh`) for repeated geometry: buildings, pedestrians, props, streetlights, traffic lights.
   Vehicles are an exception: each car has its own cloned body geometry so it can dent. Geometry and materials are shared everywhere else.
4. Content builds lazily by district (`City.buildDistrict`). The initial bundle (title screen) must stay tiny, and the game chunk stays under 1.5 MB gzipped, not counting the Rapier WASM chunk.
5. Every new feature ships with a dev-only debug toggle (`src/core/Debug.ts`, `?debug=1` or F3) and at least one unit test if it contains logic.
6. Ads go through `src/ads/AdManager.ts` only (gameplay never calls an ad SDK). The real network is AdSense H5 Games Ads as an `AdProvider`, active only when `VITE_ADSENSE_CLIENT` is set; with no env var the placeholder provider is used. Sasta Pass players get no ads.
6b. Online features (accounts, cloud saves, payments, AI chat, ads, analytics) are configured only by env vars (see `docs/ONLINE_SETUP.md`) and must stay dormant/no-op when those are absent. Only public ids go in `VITE_*`; secrets stay in `/api`. Big SDKs (Firebase, Razorpay checkout, adsbygoogle) load lazily, never in the title-screen bundle.
7. Before using any three.js, Rapier or Vite API, check the current docs via Context7 or the `.d.ts` files in `node_modules`. Do not rely on memory for signatures. (Rapier 0.21 note: ray hits expose `timeOfImpact`, not `toi`.)
8. Keep the frame budget in mind: no allocations inside the per-frame loop. Reuse module-level temp vectors and quaternions.

## Definition of done for a feature
- Runs in the dev server with no console errors (verify with Playwright MCP + a screenshot; see the `playtest` skill).
- Typecheck passes (`npm run typecheck`).
- Tests pass (`npm test`).
- A feature toggle or debug panel entry exists if the system is tunable.

## Commands
- `npm run dev`        : start the Vite dev server
- `npm run build`      : production build
- `npm run typecheck`  : tsc --noEmit (client) + tsc -p tsconfig.api.json (serverless functions)
- `npm test`           : vitest

## Scenario URLs (dev)
`?scenario=drive-test|shoot-test|chase-test|night|rain`, `&debug=1` for the overlay, `&autostart=1` to skip the title screen, `&vehicle=<configId>`.

## Task logs
- `tasks.md`: Claude's own backlog and progress log. Keep it updated when picking up or finishing work.
- `my-task.md`: the user's own tasks (models/assets). Don't edit it unless asked.

## Milestones (work in this order)
1. [x] Drive: car physics, camera follow, speedometer HUD
2. [x] City block: roads, buildings (instanced), traffic lights
3. [x] Enter/exit vehicle: interaction prompt, door transition, on-foot controller
4. [x] Shooting: pistol + rifle, aim-down-sights, crosshair, hit feedback, ammo
5. [x] Reactions: pedestrians flee or fight, police spawn, wanted stars
6. [x] Visuals pass: day/night, weather, bloom, wet-road reflections
7. [x] Save/load, pause menu, settings
8. [x] Expand city districts and render streaming: 11×11 city, chunked instancing with distance/frustum/shadow culling (`world/chunks.ts`). Build-time chunk loading isn't needed at this size; see `docs/EXTENDING.md` if the city grows much further.
