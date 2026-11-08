# Extending Sasta City

## 1. From one city to a big streamed city
- **Done so far**: rendering is chunked. `world/chunks.ts` (`ChunkedInstances`) splits any instanced set into grid cells with tight bounds, so frustum and shadow culling work, and hides cells past a draw distance. City buildings/roofs/sidewalks/markings/poles/trees (250 m cells, about 600 m draw distance, less for small details) and street props (180 m cells, 230 m) use it. Pedestrians pack only the near + on-screen ones into their instance slots each frame. Result: the 11×11 city costs what the 9×9 used to, with roughly 70% fewer triangles. Try other sizes with `?city=N` (5–15).
- **Chunking**: `CityGen.generateCity` already produces a pure layout. Change it to generate per *chunk* (e.g. 4×4 blocks) from a seed + chunk coordinates, so neighbouring chunks agree on the roads at their borders.
- **Streaming**: `City.buildDistrict` builds one district's instanced meshes and colliders. Turn that into `buildChunk(cx, cz)` / `disposeChunk(cx, cz)`, keeping a ring of loaded chunks around the player (build ahead of the direction of travel, and spread the work over several frames). Store each chunk's colliders so they can be removed with `world.removeCollider`.
- **LOD**: towers beyond about 250 m can switch to a simplified material (no window shader) or merged far-field impostor boxes per chunk. Pedestrians beyond 90–200 m are already hidden. Add a cheaper 6-part ped rig for mid-distance.
- **Assets**: if you add glTF props or buildings, load them per district with dynamic `import()`/`GLTFLoader` when the chunk streams in.

## 2. Traffic and AI
- Traffic follows the intersection graph (`layout.nodes`) with lane offsets. For curved roads or highways, give each edge a polyline and drive along it with the same look-ahead logic (`ai/Traffic.ts → drive`).
- Lane changes and overtaking: raycast the adjacent lane before moving into it.
- Pedestrian navigation currently uses the sidewalk loops around each block plus corner crossings. For parks and plazas, add a small navmesh or waypoint graph per chunk.
- Police tactics: roadblocks (spawn parked police cars across a road ahead of the player), helicopters at 4★+ (a kinematic body with a spotlight), and spike strips. All of these should stay within `policeBudget(stars)` in `ai/wanted.ts`, so extend that function first (with tests).

## 3. Missions
The basics are in `src/missions/`. To add a job, append a `MissionDef` in `buildMissions` (`missionLogic.ts`).
Objectives are a list of `goTo` (optionally `needVehicle`), `enterVehicle`, `destroyVehicle`, `kill`, `getWanted` and `loseWanted`, with an optional overall `timeLimit`.
To add a new objective kind, extend the `Objective` union, handle it in `tickMission` (state) or `missionEvent` (events), and add a test in `tests/missions.test.ts`.
Next steps: mission chains (unlock one job after another), escort/follow objectives (feed a target position into the snapshot), and per-job cutscene text.

## 4. More content
- **Vehicles**: add a config in `src/vehicles/configs/index.ts` (see the `add-vehicle` skill). Motorbikes need a 2-wheel lean model, so add roll stabilization torque in `Vehicle.fixedUpdate`.
- **Weapons**: add a config in `src/combat/weapons/configs.ts` (see the `add-weapon` skill). Shotguns can fire N hitscans with spread. Rockets need a projectile entity.
- **Characters**: drop in `public/models/character.glb` (see `public/models/README.md`). For multiple outfits, load several glbs and pick one per pedestrian.
- **Audio**: everything is synthesized right now. Swapping to sampled audio means loading buffers lazily and replacing the bodies of `AudioSystem` methods.

## 5. Monetization (when you decide)
Only `src/ads/AdManager.ts` touches ads. Implement an `AdProvider` for your network, call `ads.setProvider(new MyProvider())` in `Game.create`, and keep the gameplay code unchanged. Placements and cooldowns live in `src/ads/slots.ts` and are covered by `tests/ads.test.ts`.
