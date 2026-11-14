# Sasta City

A lightweight open-world driving and action game that runs in the browser, built with **Three.js + Rapier (WASM physics) + Vite + TypeScript**.
Drive, bail out, walk, shoot, get chased, and lose the cops in a small procedurally built city.

## Quick start
```bash
npm install
npm run dev        # http://localhost:5173
```
Other commands: `npm run build` (production build to `dist/`), `npm run preview`, `npm test` (Vitest), `npm run typecheck`.

## Controls
| Action | Keyboard / mouse | Gamepad |
|---|---|---|
| Move / drive | W A S D | Left stick, RT / LT |
| Look | Mouse | Right stick |
| Sprint / nitro (in a car) | Shift | A |
| Jump / handbrake (tap + steer to drift) | Space | B / X |
| Camera view (chase, far, hood, first person / shoulder, far, first person) | V | R3 |
| Enter/exit vehicle, use doors, start a job | F or E | Y |
| Aim / fire (works from the driver's seat too) | Right / left mouse | LT / RT |
| Reload, switch weapon | R, 1 / 2 / 3 / Q / mouse wheel | RB, LB |
| Fists / knife (melee) | 0 / 4; LMB attack (tap for a jab, cross, hook combo), RMB block | |
| Weapon wheel (slow motion) | Hold Tab | |
| City map, click for a waypoint + GPS | M | |
| Photo mode (free cam, filters, Space saves a PNG) | O | |
| Helicopter: steer (nose follows camera), forward/back, strafe, up, down | Mouse, W/S, A/D, Space, Shift | |
| Bike: both brakes / rear brake (slide) | S / Space | |
| Bike: wheelie (hold) / air flips & spins | X / W S A D | |
| Parachute while falling | Space | |
| Horn | H | |
| Radio station (in a car) | R | |
| Street dance (crowds tip) | B | |
| Pet / adopt a stray dog, bribe a cop (1-2★), bat at a street cricket match | F | |
| Vigilante (in a police car), side jobs | J | |
| Hail a cab / auto; haggle with an auto driver | G; H | |
| Pause | Esc / P | Start |
| Debug overlay | F3 or `` ` `` (dev builds, or `?debug=1`) | Select |

## Phones, offline, profile
- **Phones / tablets**: touch controls appear automatically (floating stick on the left, drag on the right to look, action buttons; button size in Settings). Tap to play goes fullscreen and asks for landscape.
- **Install / offline**: Chrome and Edge show an **⬇ Install game** button on the title screen. The installed app opens in its own window and downloads everything so it plays with no connection (`public/sw-template.js`, generated into `dist/sw.js` by `vite.config.ts`).
- **Profile** (👤 on the title screen, Profile tab in the pause menu): career stats, achievements, daily streak, a character creator (Look tab), save backup / restore, and a shareable stats card. Accounts and cloud saves switch on when the Firebase env vars are set (`docs/ONLINE_SETUP.md`).
- **Graphics**: the ⚙ Graphics button on the title screen detects the device and offers presets plus advanced options (resolution, shadows, bloom, crowds, view distance, FPS limit).

## What's in the vertical slice
- **City**: an 11×11 block grid (≈870 m, try other sizes with `?size=N`; load another city with `?world=mumbai|bengaluru`) with four parks and a downtown skyline that rises toward the centre, in four districts: *Midtown* (towers, neon), *Maple Heights* (houses, park), *Ironworks* (warehouses) and *Harborside* (shops, seawall, water). Buildings, props, streetlights and traffic lights are all `InstancedMesh`, split into grid chunks (`world/chunks.ts`) so off-screen and far-away pieces aren't drawn. Building windows come from a shader, so there are no textures to download.
- **Driving**: a Rapier raycast-vehicle with arcade assists (yaw assist clamped to tire grip, downforce, speed-sensitive steering), a handbrake drift, collision damage that dents the bodywork and saps engine power, smoke, fire, and explosions with a damage radius and chain reactions. Four vehicle types.
- **Cars fall apart in stages**: headlights shatter first, then bumpers sag and drop off, the hood and trunk lift, rattle and fly off, and the driver door hangs open. The broken pieces stay on the road for a while. Your car is sturdier than traffic, and crashes cost far less health than before.
- **Drive-by**: hold right mouse in a car to aim out of the window and left mouse to shoot (less accurate than on foot).
- **Helicopters**: two wait on helipads at the edge of town (cyan blips). "Mouse flight": the nose turns toward where the camera looks, W/S forward/back, A/D strafe (banks into it), Space/Shift up/down, altitude under the speedometer; the rotor spins up first, and jumping out mid-air is a bad idea (fall damage). There's a landing pad (and a secret) on the tallest tower.
- **Police helicopter** at 4★+: sweeps a searchlight around where you were last seen and locks on when it finds you (its gunner fires at 5★). Outrun the spot, or break line of sight under cover or indoors. You can shoot it down.
- **Map + GPS**: M opens the city map; click to set a waypoint and a purple GPS line follows the roads on the minimap.
- **First person**: V cycles to a first-person view on foot (with a gun viewmodel) and from the driver's seat.
- **On foot**: a kinematic character controller, a procedural human (jointed limbs, face, hair, varied looks), a cinematic camera blend when entering/exiting cars (the door opens, the player walks to it), and enterable interiors (*Corner Store* refills ammo, *Safehouse* saves and heals and hides you from the police).
- **Combat**: pistol, rifle and a pump shotgun (8 pellets; buy it at the Corner Store for $350) with hitscan, aim-down-sights, spread/bloom, recoil, muzzle flash, tracers, hit markers, headshots, and ammo/reload.
- **AI**: pedestrians who walk the sidewalks and cross streets, then flee, fight back (some are armed) or phone the police. Traffic follows lanes and obeys lights, brakes for obstacles, and its drivers panic when shot at or carjacked. Police scale with the 0–5 ★ wanted level (gentler now: 1–4 cars, slower escalation), chase, bump, deploy officers and shoot.
- **Police remember your ride**: they hunt the car they last saw you in. Swap cars (or get out and walk) unseen and they keep looking for the old one; up close, or after staring for a couple of seconds, they recognise you anyway. Swapping unseen also speeds up the escape.
- **Escaping the cops**: once they lose sight of you, police only know your *last seen position*. They search the red zone around it on the minimap, and leaving that zone makes your stars drop twice as fast (the escape meter under the stars shows progress). Or drive into a **Spray & Go** garage (green blips, west and east edge of town) out of sight: the wanted level is cleared, the car repaired and repainted ($150 + $100/★). Stopped police cars can be stolen.
- **Stunts**: handbrake drifts you can hold (throttle keeps the slide going, counter-steer to straighten) with tire smoke, a live drift score with a combo, cash for clean drifts and big air, and nitro (Shift) charged by stunts. A stunt park of 7 ramps sits on the grass outside the ring road.
- **XP and secrets**: skills earn XP (drifts, airtime, escapes, jobs, wrecks, grabbing guns). Each level-up pays coins. There are 16 secret achievements (hints only until you unlock them) and 11 hidden coin stashes in odd corners, mid-air over the big jumps and out on the lighthouse island. See the pause menu's Progress tab.
- **Coin shop** (pause menu → Shop): spend coins on car paint (incl. Gold Chrome), neon underglow (incl. Rainbow) and outfits. Cosmetic only, and saved.
- **Car radio**: three stations synthesized live (synthwave, lo-fi, techno). It tunes in when you get in a car, and R switches stations.

- **Crashes that feel right**: streetlights snap off and topple instead of wrecking your car. People hit by cars are thrown, tumbling, with blood spray and a pool where they land. Driving over a body gives the car a bump.
- **Police roadblocks** at 4★+: two cruisers across the road at the next intersection ahead, with officers who get out.
- **Graphics auto-detect**: quality picks itself from your device (RAM, CPU cores, GPU, phone vs desktop), and dynamic resolution keeps FPS smooth on weaker machines.
- **Jobs**: four missions started from glowing orange beacons (also on the minimap): a checkpoint race, a timed delivery, an insurance job (wreck two cars, then lose the cops) and a heat challenge (reach 3★, then escape). There's an objective panel, a timer, a target beacon, cash rewards with a speed bonus, and completed jobs are saved.
- **Pickups**: dead pedestrians drop cash or health. Cops and armed people drop their gun: walk over it to grab it (or take its ammo if you already have one). Cops at 3★+ may carry shotguns. Drops blink, then expire after 40 s. The park has a respawning health/ammo pickup.
- **Motorbike** (Saetta 600, parked next to your starting car): leans into corners, has a visible rider, tops out around 200 km/h, and throws you off in a hard crash.
- **Street life**: 324 fire hydrants (clip one and a jet of water gushes for 25 s), 225 benches and 167 bins that go flying, and 55 bus shelters (solid).
- **Jobs in story arcs** (10 jobs): Street Cred (race → drift meet → deliver a stolen cruiser), Harbor Business (delivery → island boat run → lose a chase on the water), Loud Money (insurance job → 3★ → survive 45 s at 4★), then **The Big Score** (helicopter, tower-roof pickup, heist, fly to the island). Jobs unlock in order, each finished arc pays a bonus, and the pause menu has a **Jobs** tab with waypoints.
- **Emergency services** (`ai/Emergency.ts`, dispatch logic in `emergencyLogic.ts`, tested): explosions / burning cars → fire engine *Engine 9*, people down → *Lifeline Ambulance*. They respond after about 6 s from out of sight, drive the grid with sirens, work the scene (put out fires and hose down smoking wrecks, revive the injured, heal a hurt player nearby), then back out and leave. Both can be stolen. Debug: `911: fire call / medic call`.
- **Police interceptors**: every other cruiser plays interceptor. While someone has eyes on you and you're speeding, it predicts the next junction on your line it can beat you to (`ai/intercept.ts`, tested), takes the cross streets there and parks across your lane. Toggle off with `noIntercept` in the debug panel.
- **Photo mode (O)**: freezes the game, hides the HUD, free camera on a 45 m leash, zoom/tilt, 7 filters (CSS filters, baked into the saved PNG with a vignette), time-of-day keys.
- **Harbor & boats**: two piers stick out into the bay south of the city, each with Marlin 24 speedboats moored beside them (arcade hull model: carries momentum through turns, Space to power-slide, bow rises when planing, wake spray). Out on the water you can swim (Space climbs out by a pier, the seawall or the island). Cars driven off a pier flood and sink. More than 50 m offshore the shore police lose you, but from 2★ a Harbor Patrol launch hunts you (its officer shoots at 3★+). Out in the bay sits **Lighthouse Island** with a sweeping beam at night and a secret stash.
- **Your garage**: the blue bay outside the safehouse. Stop any car or bike on it and it's saved (model + paint) and waits there whenever you return.
- **Daily challenges**: three a day (drift, air, escapes, hydrants, wrecks, distance, bike top speed, gun grabs) for coins and XP; see the Progress tab.
- **Engine sounds per car** (`audio/engineLogic.ts`, tested): each vehicle is a real engine spec (cylinders, two/four-stroke, idle → redline rpm: the bike is a 600 cc four revving to 14,000). The sound is combustion pulses at the true firing frequency through three *fixed* exhaust resonances, so the character changes with the revs instead of a loop pitching up. Plus intake roar, load-dependent brightness, uneven firing for V8 lope, upshift dips, a rev limiter, and overrun pops/crackles when you lift off. Tyre screech and rotor thump as before.
- **Bike physics** (`vehicles/bikeLogic.ts`, tested): progressive brakes reaching about 1 g (100→0 in about 38 m), the friction circle shared between cornering and braking, a lowside crash if you over-brake the front while leaned, a rear-brake slide that becomes a power slide, nose dive / stoppie / wheelie.
- **Suspension body motion** (`vehicles/bodyMotion.ts`, tested): car bodies ride on damped springs. The nose dives under braking (about 4° in a hard stop), squats when you accelerate and leans out of corners (about 6° in a sedan, less in sports cars, more in vans). The wheels stay planted.
- **Skid marks** (`fx/SkidMarks.ts`, rules in `skidLogic.ts`, tested): rubber streaks behind sliding tyres (drifts, slides, locked rears, limit braking, a fallen bike scraping along), laid at the tyre's real contact point and darker the harder it scrubs. A fixed pool of 1,600 segments is recycled.
- **Handling: "Grip" style by default** (`vehicles/gripLogic.ts`, `escYawRate` in `damage.ts`, tested; from `docs/research/vehicle-physics.md`): rear tyres get 15–35% more grip than the front, brakes are 65/35 front-biased, there's an ESC-style stability assist, and only the handbrake breaks traction (grip returns smoothly over 0.3 s; stray slides are straightened). Braking into a corner now slides 7–11° (was 13°); the handbrake still drifts to about 50°. Settings → Driving style → Drift brings back the loose handling.
- **Helicopter help**: an on-screen controls card, a cushioned descent near the ground, L to auto-land, an empty helicopter lands itself, and F asks twice when you're high up.
- **Melee**: fists (0) and a knife (4), with a 3-hit punch combo, knife slashes, block on right mouse, and civilians who fight back.
- **Title music**: an original synthesized lo-fi loop (`audio/titleTheme.ts`) with a mute button.
- **Street races** (`missions/StreetRaces.ts`, logic in `raceLogic.ts`, tested): 4 race starts (teal beams and blips). Drive in, press F: 8 checkpoints over about 1.1 km of streets against 3 AI rivals (Teal Viper, Ghost, Big Rico) with a 3-2-1-GO countdown, live position, GPS to the next checkpoint and light rubber-banding. Prizes $800 / $300 / $100.
- **Stunt park + unique stunt jumps** (`world/StuntPark.ts`, `stuntParkLogic.ts`, tested): a west-edge park (pink blip) with three kickers, a mega ramp over a 22 m gap, a banked 180°, a half-pipe, a canyon gap, a table-top and a quarter-pipe. 7 GTA-style unique jumps (3 in the park, 4 around town) with flags at the lip: hit them fast enough, land in the zone, and get $500 + XP (saved, plus an achievement for all 7).
- **Traffic pulls over for sirens** (`ai/yieldLogic.ts`, tested): cars ease toward the kerb and slow right down when a police car, ambulance or fire engine with its siren on comes up behind them.
- **Bike stunts** (`bikeLogic.ts`, tested): hold X for a wheelie you balance with the throttle and brake (loop it and you crash); in the air W/S flip and A/D spin; a clean landing pays BACKFLIP / FRONTFLIP x2 / 360 / WHEELIE 51 m, landing on your head throws you. Crashes launch the rider up and over (or bounce them off a wall) with a tumble, then they lie down for a moment, survivably.
- **Parachute** (Space while falling from 6 m+): sinks at about 3 m/s, glides at about 8 m/s, steer with A/D; no fall damage. **Slow motion** (×0.3 for 1.4 s) on big, fast jumps.
- **Engine sound v3**: pulse + detuned saw + an octave "scream" layer near the redline, peaking EQ at the exhaust resonances, soft-clip drive, pitch jitter; nitro ("super mode") adds drive and a turbo whine. Measured on the bike: average pitch 188 Hz at idle → 777 Hz at the redline → 1,302 Hz on nitro.
- **Fall damage** (`character/fallLogic.ts`, tested): impact speed is converted back to the drop height (the game's gravity is 20 m/s²), then real-world thresholds apply: free under 3.5 m, ramps up, and a 16 m drop is fatal; big drops knock you down for a moment.
- **Spike strips** in front of police roadblocks: burst tyres slow you to half speed and pull the car sideways until you get them fixed at a Spray & Go.
- **Realism pass**: photo-scanned CC0 textures (asphalt, paving stones, brick, concrete, roof tiles, grass; see `public/textures/CREDITS.md`) tiled in real-world metres, and a photographed sky (HDRI) that blends in by day for real clouds and reflections. Cars have sculpted bodies (sloped hoods, rounded corners, tumblehome), clear-coat paint, 5-spoke alloys, mirrors, grilles and exhausts. New original cars: the **Furia V12** supercar (your starting car) and the **Bruto RT** muscle car.
- **Visuals**: dynamic time of day, sky with stars/moon, rain/fog weather, wet roads that become reflective, neon and lit windows at night, real headlights, bloom, soft shadows.
- **Meta**: pause menu, settings (quality, FOV, sensitivity, invert Y, volume, weather, day length), save/load and autosave (localStorage), death screen, and an **ad-slot stub** (`src/ads/AdManager.ts`) wired to respawn/continue/refill moments with placeholder implementations only.

## Realistic character models
The default humans are procedural. To use a realistic rigged model, drop `public/models/character.glb` in place. See `public/models/README.md` for free sources and the requirements.

## Project layout
```
src/
  main.ts            title screen (tiny); lazy-loads Game + three + rapier
  Game.ts            boot, fixed-step loop, wiring, save/load, scenarios
  core/              loop, input, event bus, physics wrapper, settings, debug overlay
  world/             CityGen (pure layout), City (meshes/colliders), Environment, Interiors, Pickups (+ pure pickupLogic)
  vehicles/          configs, Rapier vehicle, procedural mesh + dents, damage math
  character/         Player, PlayerState (pure), CameraRig, CharacterRig (procedural human), CharacterAssets (.glb)
  combat/            weapon configs, pure ammo math, hitscan (incl. shotgun pellets) + NPC fire
  missions/          missionLogic (pure objectives + starter jobs), MissionManager (beacons, HUD, rewards)
  ai/                wanted (pure), Pedestrians, Traffic, Police, AI driving helpers
  fx/ audio/ ui/ ads/ save/
tests/               Vitest unit tests for all pure logic
```

## Testing and dev scenarios
- `npm test` runs the unit tests (wanted level, damage, ammo/shotgun/ownership, state machine, city gen, traffic lights, ads, save, loop, missions, pickups).
- `/?scenario=drive-test|shoot-test|chase-test|night|rain&debug=1` jumps straight into a situation.
- In dev, `window.__game` exposes the game, and `__game.step(seconds)` advances it deterministically for scripted playtests (see `.claude/skills/playtest`).

## Performance notes
Initial download is ~3 KB gzipped (title screen). The game chunk (~50 KB), three.js (~126 KB) and Rapier (~1.6 MB, WASM inlined) load only when you press Play. All repeated geometry is instanced, and effects are pooled. The render loop doesn't allocate per frame. Quality presets control shadows, bloom, reflections, pixel ratio and crowd/traffic density.

See `docs/EXTENDING.md` for growing this into the full city.
