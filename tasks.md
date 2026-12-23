# Claude's task log

My own backlog for Sasta City. The user's model and asset work lives in `my-task.md`, not here.
Status: `[ ]` todo · `[~]` in progress · `[x]` done (verified: typecheck + tests + browser).

## Done earlier
- [x] Milestones 1–7 (drive, city, enter/exit, shooting, reactions, visuals, save/menu/settings)
- [x] Procedural human rig (jointed limbs, faces, hair, varied looks)
- [x] Optional `.glb` character drop-in (`public/models/character.glb`)
- [x] Bug pass: exit transition, light recompiles, camera collision, drift spin-out, night brightness, shot-spam wanted escalation

## Batch 2 (2026-11-07)
- [x] **T1 Missions**: `src/missions/missionLogic.ts` (pure) + `MissionManager`
      - 4 jobs: Midnight Loop (checkpoint race), Hot Delivery (timed), Insurance Job (wreck 2 cars, then lose the cops), Turn Up the Heat (3★, then escape)
      - orange giver beacons + minimap blips, yellow target beacon + edge-clamped blip, HUD objective panel/timer, pass/fail banner
      - cash reward with a speed bonus, `missionComplete` interstitial slot, completed ids in the save (`missionsDone`, old saves still load)
      - debug row: start any job / skip objective / fail
      - verified in browser: race end-to-end ($589 with bonus), insurance job via real explosions, death fails a job, save contains ids
- [x] **T2 Shotgun**: 8 pellets, $350 at the Corner Store gun rack, key 3, Q cycles owned weapons only, own mesh and sound
      - one hitmarker sound per volley; save support (older saves without a shotgun load fine); confiscated on a no-ad respawn
      - verified: buying broke vs. with cash, 4/8 pellets hit at 7 m (kill), no console errors
- [x] **T3 Pickups**: `src/world/Pickups.ts` + pure `pickupLogic.ts`, instanced, bob/spin, blink before expiry
      - civilians drop cash/health, cops drop ammo, the park has a respawning health/ammo pickup
      - full health/ammo leaves the pickup on the ground; debug spawn buttons
- [x] **Bug found while testing**: entering any interior teleported you back to spawn. The fall-out-of-world check (`y < -30`) fired because rooms sit at y = −80. Now measured from the room floor.
- [x] Docs: README (controls, jobs, shotgun, pickups, layout), CLAUDE.md (missions dir, task logs), EXTENDING (how to add jobs)
- Tests: 65 passing (missions, pickups, shotgun/ownership/buying, save compatibility). Typecheck clean. Build: Game chunk 58 KB gzip.

## Batch 3: stunts, police, feel (in progress)
- [x] **Nitro**: Shift while driving, 3 s tank, refilled by stunts. FOV kick, exhaust flames, whoosh sound, HUD bar.
- [x] **Real drifting**: handbrake + steer starts a held slide (throttle keeps it going, counter-steer straightens out), with tire smoke.
      - Before this the cars only made grip turns: tire grip snapped the slide back instantly.
- [x] **Drift / airtime scoring**: live counter with combo x1–x5, cash on a clean finish, "DRIFT LOST" on a crash
- [x] **Stunt park**: 7 ramps on the grass strips outside the ring road, with clear lanes and no trees. Visible striped barriers replace the invisible boundary wall.
- [x] **Police roadblocks** at 3★+: `ai/roadblock.ts` (pure, tested), two cruisers across the road 14 m before the next intersection ahead, officers get out, cleared once you're past/far/no heat

## User wishlist (from feedback, 2026-11-07)
- [x] Breakable streetlights: no longer solid for cars. `world/Breakables.ts` knocks the pole over (hinged fall + bounce), with -4 HP, a little speed loss, sparks and a clang. Poles respawn after 45 s when you're away. Verified at 57 km/h.
- [x] Run-overs: peds are thrown forward and up, tumbling end over end with a sideways roll, plus a blood spray and a blood pool where they land (pooled decals that spread, then fade). Driving over a body bumps the car.
      - **Real bug fixed**: `Pedestrians.damage()` overwrote the car's forward vector (shared scratch `_v2`), so hit peds were launched along their world coordinates, often backwards at absurd speed.
      - Also fixed: the hit test ignored height, so the car "hit" bodies flying over its roof again. Long trucks also missed peds near their ends.
- [x] Camera angles: V / R3 cycles near chase → far chase → hood cam in cars, and shoulder → far on foot (with a short blend)
- [x] Auto graphics: `core/deviceProbe.ts` detectQuality (RAM, cores, mobile, GPU string, tested), "Auto" quality by default, dynamic resolution (drops render scale fast below 45 fps, recovers slowly)
- [x] Coins: 77 around the world (since replaced in Batch 5 by XP + 10 secret stashes, at the user's request)
- [ ] **Later**: online multiplayer (see notes below), single player first

## Multiplayer notes (future)
- Browser-only clients, so WebSocket (or WebRTC data channels) to a small Node room server; 10–20 Hz snapshots, client-side interpolation.
- Server-authoritative for money/coins/missions; clients authoritative for their own car/character physics (cheap version), with server sanity checks.
- Shared: player positions/rotations, vehicle state, shots/hits as events, chat. NPC traffic/peds stay local per client (cosmetic).
- Hosting: one room process per ~16 players. A shared world seed means everyone gets the same city for free.

## Batch 4 (2026-11-08): soak test, shop, radio
- [x] **Soak/regression run**: 130 s idle city plus a 4★ chase with erratic driving.
      - Stable vehicle/ped/geometry counts, heap 33–40 MB, about 10 ms/frame idle, AI traffic broke 0–1 streetlights, roadblock spawned.
- [x] **Bug: peds clipping into cars.** An armed ped was found standing inside the player's car. Added a pure `pushOutOfBox` (tested) and a separation pass against parked/slow cars (fast cars still use the hit/throw path).
- [x] **Coin shop** (pause menu → Shop): 7 paints (incl. Gold Chrome), 5 underglows (incl. Rainbow), 4 outfits.
      - `src/shop/shopLogic.ts` (pure, tested: buy/equip/toggle/validate) + `ShopSystem`. Paint applies to the car you drive, the underglow follows your car (brighter at night), outfits recolour the player.
      - Saved (validated). Debug: +100 coins.
- [x] **Car radio**: 3 live-synthesised stations (Neon FM synthwave, Lo-Fi Lounge, Bass Station techno) + off.
      - `audio/radioLogic.ts` (pure, tested: patterns, chord math, a look-ahead scheduler that never double-books) + `audio/Radio.ts`.
      - Auto-tunes on first car entry, R changes station, fades out on exit. Verified with an analyser: all stations audible and level-matched.
- [x] **Minimap coins**: gold dots within 110 m
- [x] Debug buttons: +100 coins, restore streetlights, next camera view, next radio station
- Tests: 96 passing. Game chunk 69 KB gzip.

## Batch 5 (2026-11-08): user feedback on cops, damage, coins, camera, guns
- [x] **Bug: instant death when a car hits you on foot.** Damage ran every physics step while the car overlapped you (about 60 hits/s). Now one hit per contact (1 s cooldown) with a capped curve (`carHitDamage`, tested). Verified: a 75 km/h hit takes 38 HP once.
- [x] **Bug: cop bullets hit the player's car twice** (car-body ray + "player hit" path). Fixed.
- [x] **Fewer cops, slower escalation**
      - Star thresholds raised; a cop kill = 2★ (was 3).
      - Budget: 1/1/2/3/4 cars by star; drive-bys only at 4★+; roadblocks at 4★+; lower accuracy.
      - Cruisers match your speed when ramming (one parked 30 s at 4★: was 19% car health left, now 89%).
- [x] **Escape**
      - Police only chase your real position while they can see you (plus a 2 s grace). After that they search around the last-seen position.
      - Red search zone on the minimap; leaving it doubles escape speed; escape meter under the stars.
      - A crime sets the search centre where it happened.
- [x] **Spray & Go garages** (`world/resprayLogic.ts` pure + tested, `Respray.ts`): 2 on the verge, green blips.
      - Enter while unseen to clear the wanted level, fully repair and repaint for $150 + $100/★. "Cops are watching" hint if seen.
      - Verified: 3★ cleared, $450, parts restored.
- [x] **Steal cop cars**: stopped police cars can be entered. The officer gets out to fight (+1★).
- [x] **Cars break apart in stages** (`vehicles/parts.ts` pure + tested, `fx/Debris.ts`)
      - 9 parts (bumpers, hood, trunk, door, 4 lights) loosen visibly (sag, lift, rattle, hang open) and then fly off as debris.
      - Crash damage reworked: 54 km/h head-on is 16% (was about 58%); the player's car takes 0.6×. Verified the stages in-browser: lights → bumper → hood.
- [x] **Coins reworked: XP and secrets instead of coins everywhere** (`progress/progressLogic.ts` pure + tested, `ProgressSystem.ts`)
      - XP from drifts, air, escapes, jobs, wrecks and snatched guns. Level-ups pay coins.
      - 12 secret achievements (hint until unlocked), shown in the pause-menu Progress tab.
      - 10 hidden stashes that never respawn and have no minimap blips; saved.
- [x] **First person**: on foot (gun viewmodel with bob/kick, body hidden) and from the driver's seat, via V.
- [x] **Gun switching + snatching**: mouse wheel next/prev. Cops and armed peds drop their gun (shotgun/rifle at higher stars); walk over to grab it or its ammo. Achievement "Five-Finger Discount".
- [x] **Drive-by shooting**: RMB to aim out of the window (the view stays where you aim), LMB to fire. Your own car is excluded from the ray; 1.6× spread. Verified: 4 pistol hits killed a ped beside the car, car undamaged.
- [x] Debug: repair car, smash front, go to respray, +500 XP, go to a stash, shotgun drop
- Tests: 114 passing. Game chunk 77 KB gzip. No console errors.

## Batch 6 (2026-11-08): helicopters, bigger city, map, recognition, roofs, drift
- [x] **House roofs fixed**
      - The roof slabs were tilted the wrong way (V-shaped "butterfly" roofs) and the gables were open.
      - Now a gable prism in the wall colour plus slope slabs with overhangs. Verified in a screenshot.
- [x] **Bigger city**: 7×7 blocks (was 5×5)
      - Two-column suburbs, an industrial corner, a downtown skyline that rises toward the centre, and a central park.
      - Race time limit scales with loop length; 26 parked cars.
- [x] **Helicopters** (`vehicles/heliLogic.ts` pure + tested, a `cfg.heli` branch in Vehicle, `buildHeliMesh`)
      - Arcade flight: rotor spin-up, stick sets target velocity, cosmetic pitch/roll, damaged engine sinks; unpowered helicopters fall.
      - Two helipads with a respawning helicopter, plus a rooftop pad on the tallest tower (and a stash there).
      - Verified: takeoff to 36 m, 148 km/h, banked turn, hover, soft landing.
- [x] **Police helicopter** at 4★+
      - Searchlight spot slews at 17 m/s (fast cars outrun it), sweeps the search zone, and locks on when it has line of sight; gunner at 5★.
      - Skyline-aware altitude with look-ahead. The first version crashed into towers twice; fixed and re-verified (no damage).
      - Beam is FrontSide so it doesn't wash out the view from inside.
- [x] **Police recognise your ride** (`recognizes`, `swapBonus` in wanted.ts, tested)
      - Units with line of sight only count it if it's the car they last saw (or close, or after a 2.5 s look).
      - An unseen swap gives escape progress once per sighting (a double-count bug found and fixed).
      - Witnesses report the getaway car.
- [x] **Full map (M)**: city, district labels, blips, click for a waypoint, right-click to clear. GPS route via Dijkstra (`world/routeLogic.ts`, tested), drawn on the minimap.
- [x] **Weapon wheel (hold Tab)**: mouse flick picks a gun, slow motion while open (`wheelSlot` tested).
- [x] **How to play** tab in the pause menu, with the rules (wanted, escaping, ride swaps, respray, damage, weapons, XP, jobs).
- [x] **Drift fixes** (measured with scripted inputs on a cleared test area)
      - Entry yaw kick (the slide used to take 0.5 s to build), and the direction follows an existing slide.
      - Hard counter-steer + throttle links straight into a drift the other way (flicks).
      - Brief throttle lifts no longer kill the slide; a centred stick now straightens the car out over about 1.5 s (before, it stayed at 22° forever).
- Tests: 127 passing. Game chunk 86 KB gzip. About 16 ms/frame at 4★ with the helicopter in the 7×7 city.

## Batch 7 (2026-11-08): realism pass + 9×9 city
- [x] **CC0 assets** (user approved): ambientCG Asphalt031, PavingStones138, Bricks105, RoofingTiles013A, Grass004, Concrete049 (1K) plus a Poly Haven sky HDRI.
      - Kept only color/normal/roughness, recompressed: 3.1 MB in `public/textures`, with CREDITS.md.
- [x] `world/textures.ts`: shared PBR sets and `useMetreUVs` (instance-scale-aware world-metre UVs, so stretched boxes tile correctly).
      - Roads, sidewalks, grass, parks and roof tiles use it. Building walls get brick/concrete in the window shader (`wall` option).
- [x] HDRI sky blended over the procedural sky by day (fades at dusk and in bad weather), also in the reflection bake.
- [x] **Cars**
      - `vehicles/bodyShape.ts` (pure, tested; caught a NaN for the degenerate heli profile): sculpted bodies merged for smooth shading.
      - Clear-coat MeshPhysicalMaterial paint, raked greenhouse cabin with a body-colour roof, lids that follow the hood/trunk slope.
      - Open tyres with sidewalls + 5-spoke rims, mirrors, grille, exhaust tips, wing/lip.
- [x] New original cars: Furia V12 (supercar, the spawn car) and Bruto RT (muscle). Declined real-brand replicas (trademarks/trade dress).
- [x] City 9×9 (half 358 m): two-column industrial east, suburbs west/north/south-west, downtown core, 3 parks.
      - About 17 ms/frame at 4★ in a steady state, 599 draw calls.
- [ ] Next: road wear decals, street furniture (hydrants, benches) from CC0 models, LOD/streaming for the 9×9 city (Milestone 8)

## Batch 8 (2026-11-08): performance, street life, motorbike, garage, dailies, sound, spikes
- [x] **Performance**: profiled first.
      - Render was 11.6 of 17 ms and CPU/draw-call bound; 885 of 1054 meshes were car parts.
      - Vehicle LOD: details off beyond 55 m, wheels/panels beyond 130 m, culled beyond 280 m (helicopters exempt).
      - Now about 10 ms idle and 14 ms in a 4★ chase, 287–384 calls.
- [x] **Street props** (`world/propLayout.ts` pure + tested, `StreetProps.ts`, instanced vertex-coloured procedural models).
      - Hydrants burst into a water jet (`Effects.water`, splash sound); benches and bins fly off as debris; bus shelters are solid.
      - Respawn after 60 s away. New secret "Public Water Feature".
- [x] **Motorbike** Saetta 600 (`cfg.bike`)
      - Narrow 4-raycast base held roll-free (`keepUpright`), 2 drawn wheels (`wheelMap`), visual lean from yaw rate × speed, rider mesh.
      - A crash with dv > 9 throws the player (`thrown` state, tested). Verified: leans ±46°, about 190 km/h, thrown at 72 km/h for 45 damage.
- [x] **Garage** (`world/garageLogic.ts` tested, `Garage.ts`): blue bay at the safehouse stores model + paint, respawns the car when you're away, saved.
      - Verified: store, destroy, return, and the car is back in the same paint.
- [x] **Daily challenges** (`progress/challengeLogic.ts` tested): three a day picked from the date, max/sum modes, saved per day, shown in the Progress tab.
- [x] **Engine audio** (`audio/engineLogic.ts` tested): per-model voices and a gearbox (shift drops in pitch verified), muscle lope LFO, screech loop, rotor thump.
- [x] **Spike strips** at roadblocks (`spikeStripFor`/`onSpikeStrip` tested)
      - `Vehicle.puncture`: half top speed, half grip, steering pull/wobble, squashed tyres, rim sparks. Fixed by repair or respray.
      - Verified at 240 km/h.
- Tests: 144 passing. Game chunk 94 KB gzip.

## Batch 9 (2026-11-08): harbor, boats, swimming, harbor patrol
- [x] `world/harborLogic.ts` (pure, tested): piers lined up with two roads, moorings, lighthouse island, `inSea`/`distToLand`/`dryPoint` (reach measured to the shoreline), swell, the `boatStep` hull model (momentum carries through turns, grip bleeds sideways slip, handbrake power-slide, planing bow rise, banking), `buoyancyVy`, `boatAutopilot`.
      - The test caught a real bug: velocity was turning with the hull, so boats could never slide.
- [x] City: seawall split around the piers and taken down to the sea floor; drive-on plank piers on pilings; sea floor + walls around the bay; island with rocks, palms and a striped lighthouse (rotating beam at night); scrolling procedural ripple normal map.
      - Fixed: the land grass plane covered the whole sea before, so the water was never visible.
- [x] Boats: Marlin 24 + Harbor Patrol (`cfg.boat`), sculpted V-hull mesh, console, pilot, outboard, T-top light bar; wake/bow spray/landing splash (`Effects.wake`/`splash`); outboard engine voices + hull rush sound.
- [x] Swimming (no shooting, slower), Space climbs out; boats exit on whichever side has land; re-board from the water. Land vehicles flood and sink (`Vehicle.flooded`); the driver bails out.
- [x] Police: shore units lose you >50 m offshore, cars stop at the quay instead of driving in, Harbor Patrol launch from 2★ (rams, officer fires at 3★+). Fixed: the police helicopter got random civilian paint.
- [x] Map: taller map image takes in the bay, piers, boats and the island; secrets Castaway + Davy Jones' Garage; 11th stash at the lighthouse.
- [x] `HarborSystem` keeps the moorings stocked (tows abandoned boats home while you're away). Debug: go to pier / go to island.
- Tests: 153 passing. Game chunk 101.6 KB gzip.

## Batch 10 (2026-11-08): police interceptors + photo mode
- [x] `ai/intercept.ts` (pure, tested): `interceptNode` picks the earliest junction on the player's line that a unit can reach with 1.2 s to spare (grid detour factor 1.3), skipping junctions other units/roadblocks hold; `blockStillUseful`; `blockYaw`.
- [x] Police: every second unit is an interceptor; replans every 1 s while the player is seen in a car; drives the grid to the junction, then pulls onto the player's actual lane and stops. One-time toast per chase. Debug flag `noIntercept`.
      - Browser check: interceptor 3.7 s early, first stopped on the junction centre line (player slipped past 1 m away), fixed to stop in the player's lane; player at 86 km/h hit it (speed 24 → 7, -11 health).
- [x] Photo mode (`ui/PhotoMode.ts`, `photoLogic.ts` tested): O toggles; frozen game, hidden HUD/XP bar, leashed free cam (WASD/QE/Shift, mouse, wheel FOV, Z/X roll), 7 filters with vignette, [ ] time of day, Space saves a PNG (filter + vignette + watermark baked in).
      - `toBlob` stalled in a background tab, so it uses a synchronous `toDataURL`. Verified a 1920×918 Noir PNG with a dark vignette corner.
      - Exiting restores the FOV and filter, and clears latched input so the wheel/F don't leak into the game.

## Batch 11 (2026-11-08): story arcs + Jobs tab
- [x] `missionLogic`: arcs (`ARCS`), `requires` unlocks, `missionAvailable`/`arcProgress`/`arcFinishedBy`; new objective kinds: `drift` (points), `survive` (seconds at N★); `need` ride (boat/heli/police) and `minY` (rooftops) on goTo/enterVehicle; snapshot carries `ride` and `y`. All tested.
- [x] 6 new jobs (10 total) across Street Cred / Harbor Business / Loud Money, plus the finale The Big Score (needs all three arcs).
- [x] MissionManager: locked jobs hidden from the world and map, arc bonus money + XP, "New job unlocked" toasts, drift scores fed from the stunt system.
- [x] Pause menu **Jobs** tab: arcs with done / open / locked jobs (locked ones show what to finish first), Set waypoint buttons. Menu tabs wrap now (7 tabs overflowed).
- Browser check: Island Run played through by boat (passed, unlocked Coast Guard Blues); Hot Property advanced on stealing a cruiser; the tower-roof step ignores street level and passes on the roof in a helicopter.

## Batch 12 (2026-11-08): render streaming + 11×11 city (Milestone 8)
- [x] Profiled first: 1.07 M triangles per frame. Pedestrians were about 560 k (all 62 drawn + shadowed, culling off, hidden ones as zero-size instances), street props about 225 k (one city-wide mesh per kind) and the shadow pass 436 k (giant bounds are always inside the shadow camera). The city buildings themselves were only about 175 k.
- [x] `world/chunks.ts` (pure partition + `ChunkedInstances`, tested): per-cell instanced meshes with tight bounding spheres + distance culling. Used by City (250 m cells) and StreetProps (180 m cells); hydrant model lightened.
- [x] Pedestrians: only near (170 m) + in-frustum peds are packed into the first instance slots (matrices + colours) and `count` is set to that.
- [x] Results (Playwright, 9×9 spawn): 1.07 M → 0.29 M triangles, frame 11.3 → 9.0 ms. Aerial whole-city view about the same (6.25 → 6.8 ms render), since nothing can be culled from up there.
- [x] City default 9×9 → **11×11** (half 436 m): idle 11.4 ms, 3★ chase 10.8 ms. District mix rebalanced for n ≥ 11 (two Harborside rows, three Ironworks columns, suburbs west + north, a 5×7 downtown, 4 parks). `?city=N` URL option.
- Tests: 170 passing.

## Batch 13 (2026-11-08): emergency services
- [x] `ai/emergencyLogic.ts` (pure, tested): incidents (fire / medical) merge within 40 m, 6 s response delay, oldest call first, 120 s TTL, `medicHeal`.
- [x] New vehicles: Lifeline Ambulance (box van, red crosses, red/white bar) and Engine 9 (ladder, hose reel, red/amber bar). Light bars take per-vehicle colours; engine voices added.
- [x] `ai/Emergency.ts`: dispatch from a node 110–260 m off (preferring out of the player's sight), grid navigation with lane keeping, final approach at the junction nearest the scene, work the scene (hose effect, `Vehicle.extinguish` puts out burning cars and stops wreck smoke, `Pedestrians.reviveNear` revives one person every 1.5 s, heals a hurt player within 6 m), leave and despawn out of range. Stealing one = carjack. Sirens in the audio mix. Debug buttons.
- Browser check: wreck + downed ped → both units sent at 6 s, on scene at about 18–21 s, 1 revived, 1 doused, both left.
      - Fixed along the way: the engine circled the block (approach only started within 26 m); units stuck nose-in on leaving (stuck check was after the obstacle clamp, and reverse didn't steer); a leaving unit could be removed in view.
- Also: the `favicon.ico` 404 console error is gone (empty data icon).

## Batch 14 (2026-11-08): feedback fixes (falls, heli, bike sound, bike physics)
- Researched first: friction circle and front-lock lowsides (motorcycle dynamics / SAE braking studies), fall impact speed vs injury (~7.7 m/s for 3 m, ~13 m/s for a 9.4 m fall with fractures), pulse-train + fixed-resonator engine synthesis.
- [x] Fall damage (`fallLogic.ts`, tested): drop height from impact speed + game gravity; 0 under 3.5 m, 100 at 16 m, stagger from 5.5 m. Browser: 4 m = 1, 12 m = 58, 25 m = dead.
- [x] Helicopter mouse flight (`heliLogic` yawTarget + strafe, tested; CameraRig absolute heli heading; HUD altitude). Browser: turned 90° to the camera, 30.7 m strafe in 2 s with no forward drift.
- [x] Bike braking (`bikeLogic.ts`, tested), applied as a direct deceleration instead of wheel brakes; rear-brake slide via the drift controller at 55% angle; `crashBike`/`standUp`; nose-dive/stoppie/wheelie pitch about the right wheel.
      - Before: 100→0 in 26.7 m (1.3 g, instant); rear brake alone 17 m/s². After: 38.3 m / 2.7 s.
      - Slide 25° holding, then a power slide back to 56 km/h; lowside at 71 km/h leaned 0.73 → 29 damage. Fixed: the sliding bike counted as a second car hit on its thrown rider.
- [x] Engine audio rebuilt on the pulse/resonator model (voices = real engine specs; test proves the brightness shift with revs ≥ 12% vs 0% for a pitch-shifted loop). Browser analyser: idle peak 94 Hz, low revs peaking on the 850 Hz resonance, redline peak about 300 Hz; no NaN/clipping.

## Batch 15 (2026-11-08): suspension, skid marks, braking tune, deploys
- [x] Deployed Batch 14 to https://sasta-city.vercel.app before starting.
- [x] Measured car performance: sedan 0–100 in 6.6 s / 100–0 in 34 m, super 3.6 s / 24.7 m (1.6 g, too much), van 35.4 m (too short for 2.6 t). Tuned super brake 85→66 and van 110→86.
- [x] `vehicles/bodyMotion.ts` (tested): pitch/roll damped springs per suspension type (road / sports / tall van); cars get a `sprung` group (everything but the wheels). Browser: squat 1.5°, dive 3.9°, settles to 0; corner roll 5.9° outward.
- [x] Skid marks (`fx/skidLogic.ts` tested, `SkidMarks.ts`): instanced ring buffer, placed at Rapier `wheelContactPoint` (at first they sat at road height and hid under raised pavements); debug "wipe skid marks".
- [x] Character model probe now reads `models/manifest.json` first: no more 404 console error on the live site when no .glb is installed.

## Batch 16 (2026-11-09): user feedback round 3
- [x] Crash ejection was broken: at 175 km/h into a wall the rider moved 0.5 m (the throw used the post-impact velocity, push friction applied mid-air, and touching the bike counted as grounded and cancelled the launch). Now: pre-impact velocity, up and over (or bounce off a wall), tumble about the hips, lie down 1.3 s, landing included in the crash damage (45 max). Measured: wall = 2.8 m up, 1.1 s air; car = 25.6 m flight.
- [x] Bike stunts (`bikeLogic` wheelie / trickResult / cleanLanding, tested): X wheelie balance (51 m wheelie paid $153), air flips/spins with landing check; landings no longer throw you (horizontal impacts only).
- [x] Engine sound v3 (peaking EQ, waveshaper drive, scream octave, jitter, nitro whine); `driveCurveData` tested. No CC0 multi-RPM motorbike set exists (searched OpenGameArt etc.); paid packs ruled out.
- [x] Parachute + big-jump slow motion (`fallLogic` canOpenChute / chuteVelY / bigJump, tested). Browser: 120 m jump → 213 m glide, full health; slow-mo 1.4 s real.
- Checked and ruled out: the helicopter doesn't drift on its own (2.8 m in 10 s) and survives one full-speed wall hit (−52 health).

## Batch 17 (2026-11-09): street races, stunt park, sirens (built with two parallel helper agents)
- [x] Street races (agent): `raceLogic.ts` (14 tests) + `StreetRaces.ts`, `DriverKind 'racer'`. Lead check in the browser: all 3 rivals finished the 1.1 km route in 47.0 / 51.2 / 52.6 s.
- [x] Stunt park + 7 unique stunt jumps (agent): `stuntParkLogic.ts` (18 tests) + `StuntPark.ts` (one merged mesh, 81 convex colliders), save field `stuntJumps`, "Stunt Double" achievement. Lead check: all 7 completed at speed with slow motion; the park renders. No loop-the-loop (vehicle up-vector assumptions).
- [x] Traffic yields to sirens (`yieldLogic.ts`, tested). Browser: a traffic car slowed 8.5 → 3.7 m/s and moved 0.7 m toward the kerb with an ambulance behind.
- [x] First git commit; pushed; deployed. `.playwright-mcp/` ignored.
- Racer cars now say "Steal" and count as a carjack. Known: a race overwrites your waypoint.

## Batch 18 (2026-11-10): feedback round 4 (heli, melee, handling, title music)
- [x] Helicopter deaths reproduced: on exit the controls held "brake", which flies a heli backwards over the player (11 dmg hit); an unpowered heli dropped onto people. Fixed (hover on exit, empty heli auto-lands, own vehicle ignored for 1.5 s). `landingVy`/`touchedDown` (tested): cushioned descent <10 m AGL, L auto-land (40 m in 10 s, touchdown <1.5 m/s). Controls card; F confirm when >6 m up.
- [x] Melee (worktree agent, merged): fists 0 / knife 4, `meleeLogic.ts` + 19 tests.
- [x] Handling: ESC (`escYawRate`) + Grip/Drift setting (`gripLogic.ts`): rear grip bias, 65/35 brakes, handbrake recovery ramp, slide damping, linked drifts only in Drift style.
- [x] Title theme (original, synthesized, tested); Ctrl/Num5 wheelie + fullscreen keyboard lock + leave-page guard; hydrant fountain 8 s / 90 m; `VehicleManager.remove` idempotent.
- [x] Research docs: `docs/research/india-cities.md`, `game-features.md`, `vehicle-physics.md`.
- [ ] NEXT (big): multi-country world (US-like / Mumbai-like / Bangalore-like) with flights, ferry, passports/visas; India content (slums vs. rich, temples/churches/mosques, dogs/cats/rats, autos, diverse clothing, Devanagari/Kannada signage, gun shops in the US-like city). Monetization: Vercel Analytics/Speed Insights, AdSense H5 games ads via AdManager, Razorpay checkout (user supplies keys in Vercel env).

## Ideas players would like (backlog, roughly by fun-per-effort)
- [x] Coin shop: spend coins on car paint, neon underglow, character outfits (cosmetic only, Roblox-style). Hats/sunglasses added in Batch 39 (creator Look tab).
- [x] Garage at the safehouse: save a car you stole and respawn it later (done; closed 2026-11-14)
- [x] Phone (N): mechanic / lawyer / doctor contacts (`ui/Phone.ts`, `phoneLogic.ts`, tested). Jobs/stats apps still to do.
- [x] Waypoint on the minimap (click the big map) with a GPS line along roads (done; closed 2026-11-14)
- [x] Daily challenges: "collect 30 coins", "2 s of air", "lose a 3★ chase" for bonus coins (done; closed 2026-11-14)
- [x] Motorbike + boats in the harbor (BMX/wheelies still to do)
- [x] Car radio: 3 synthesized stations (synthwave / lo-fi / techno), R to switch while driving
- [x] Police helicopter with a searchlight at 5★ (done; closed 2026-11-14)
- [x] Destructible fire hydrants (water fountain particle), bins, benches (done; closed 2026-11-14)
- [x] Photo mode (pause + free camera + filters)
- [x] Character creator before the first spawn (procedural rig params: skin, hair, height, clothes) (done; closed 2026-11-14)
- [ ] Online play (see the multiplayer notes above): free-roam lobby first, then races/stunt contests

## Next up
- [x] Polish: long-gun aim pose (Batch 39: two-bone arm IK)
- [x] Polish: the debug panel (F3) now opens on the right, clear of the mission panel
- [x] Mission chains / unlocks, plus a "Jobs" page in the pause menu (Batch 11)
- [x] Milestone 8: chunked city streaming (Batch 12)
- [x] Motorbike (lean model) (done; closed 2026-11-14)
- [ ] Mid-distance cheap ped LOD rig
- [ ] Re-verify everything once the user's `.glb` model lands (gun attach, clip mapping, ped perf at 90 m)

## Batch 19-21 (Nov 10-11, 2026): three cities, online, India realism
Done and deployed: travel between Sasta City / Mayanagri / Udyana Nagara (airports, ferry, visas, world map tab, GPS line), India content + realism passes 1-9 (packed lots, stalls, garbage, Daravi Street, narrow roads, traffic rules, crowds, road events, cows, police jeeps, buses), online (accounts, cloud saves, ads, Razorpay, AI chat; dormant until env vars are set), houses + garage storage + cheat codes + side jobs, bike fixes (no lowside, bumps aren't jumps), ledge climb + auto-vault + unstick, swimming/diving/air, parachute fixes, chase camera, daytime bloom/exposure, shootable crowd + animals, NPC text-to-speech, asset tiers + title-screen prefetch.

Backlog (owner requests not started or unfinished):
- Agents interrupted by the weekly limit (resume after Nov 15): `worktree-agent-a21ef57d30c5c3924` (stealable plane, bigger military base, clubs/pubs; uncommitted work in its worktree) and `worktree-agent-ad73350d738f7e24c` (eat/drink, hunger/energy + clinics, road types, non-grid Indian layouts, rentals + ride as passenger, animal death polish, enterable places of worship).
- Steal a tank and a military chopper from the base; more traffic on the roads; airliner doors you can open.
- Somewhere to land when flying out of the city (or turn the edge into travel).
- Different coast/islands per city (not square); people inside parks and temples, kids playing.
- Better character and vehicle models; police behaviour pass.
- Play-test in a browser: jobs (J), property purchase flow, India traffic at junctions, voices.

## Batch 22 (Nov 11, 2026)
Done and deployed: stealable light plane at every airport (W throttle, Space nose up, Shift nose down, A/D bank; fly out past the coast to reach the next city), drivable tanks at the military base (mouse aims the turret, left click fires), long vehicles can be boarded from anywhere along their side, shootable crowd + animals, Daravi cleared around the helipad, unstick logic, NPC text-to-speech, world map + GPS line.
Fixed: physics crash (the tank config spread an undefined base, NaN poisoned Rapier; `tests/plane.test.ts` now checks every vehicle config is complete).

## 3D asset pipeline (owner request, Nov 11, 2026): starts once the Blender MCP is connected
Setup
- [x] `uvx` installed (0.8.17); Blender is running with the MCP add-on listening on 127.0.0.1:9876.
- [x] `blender` server added to `.mcp.json` (`uvx mcp-for-blender`, the renamed ahujasid/blender-mcp).
- [x] Claude Code restarted; Blender 5.3 connected (add-on 1.8). Its asset libraries and AI generators are off, so models are built with bpy.
- [x] Add-on switches (Nov 11): Poly Haven ON (free CC0, usable). Hunyuan3D is set to LOCAL but there is no local server and this PC (GTX 1650 4 GB, 7.7 GB RAM) can't run one. Sketchfab, Poly Pizza, Tripo, Hyper3D, Meshy have no keys: the owner must add keys themselves (Claude can't sign in or create accounts). Never pay.
- [ ] Poly Haven props to bring in (decimate + 512 px texture first): trashbag, metal_trash_can, Barrel_01/02, plastic_crate_01-03, modular_electricity_poles, street_rat. Needs a textured-prop loader for the India street-life pieces.

Pipeline to build (reusable; run it whenever new assets are requested)
- [~] Folders under `public/assets3d/` (not `public/assets/`: Vercel caches `/assets/` for a year). `vehicles/` exists; add the others as they get content.
- [ ] `scripts/assets/`: fetch (Poly Haven + ambientCG APIs, CC0 only by default), optimise (glTF Transform: Meshopt/Draco, WebP/KTX2 textures, resize), validate (glTF Validator), LODs, thumbnails.
- [x] `public/assets3d/manifest.json` (file, triangles, source, author, licence) + `CREDITS.md`; Blender sources in `assets-src/`.
- [ ] Licence gate: CC0 / free-commercial only; Sketchfab and Fab models need a per-asset licence check and attribution; nothing unlicensed, no real brands.
- [x] Runtime loader for vehicles (`src/vehicles/vehicleModels.ts`): GLB meshes named by role (body/upper/canopy/glass/trim/chrome/seat/head/tail), procedural fallback. Still to do: buildings/props loader, LODs; keep the game chunk small and 60 fps (triangle and texture budgets per asset class).
- [ ] Consistent scale (1 unit = 1 m), +Z forward, origin on the ground, naming convention.
- Rules: don't randomly replace existing assets, don't break game systems, no needlessly high-poly models, everything hosted locally.

First asset batch (model in Blender via MCP, original designs)
- [~] Vehicles: auto-rickshaw DONE (4,436 tris, 90 KB, live); scooter, commuter motorbike, hatchback, city bus (Mumbai red, Bangalore blue/green), truck, Indian police jeep; then the US set.
- [ ] Characters: better pedestrian base meshes (male/female, a few body types) with the existing clothing variants.
- [ ] Buildings: Indian shopfront row, chawl, apartment block, slum shack kit, temple, mosque, church; US storefront, brownstone, tower.
- [ ] Street props: chai stall, pani puri cart, coconut stall, momo cart, electric pole with wires, garbage pile, bus stop, signboards.
- [~] Animals: cow DONE (Blender model in parts: body/head/leg/tail, vertex colours, keeps the walk animation; live). Dog and cat next.

Still open from earlier requests
- Clubs, pubs, house parties; eat/drink + hunger/energy + clinics; single-lane/dirt/broken roads; non-grid Indian layouts; rental scooters and riding as a passenger; enterable places of worship; different coasts/islands per city; more traffic; police pass.
- Interrupted agent branches to resume after Nov 15: `worktree-agent-ad73350d738f7e24c` (India round 3). The plane work from `worktree-agent-a21ef57d30c5c3924` is superseded (done in main), its base/club items are not.

## Batch 23 (Nov 12, 2026): real human models
Done and deployed: rigged CC0 man and woman (Quaternius) dressed in Blender, 12 shared animation clips, multi-model character loader (`public/models/manifest.json` -> `characters`), per-NPC shirt/trouser/shoe/hair/skin tints, player uses the man. High quality only; Intel UHD/HD now defaults to Low. Docs: `docs/ASSET_LICENSES.md`, `docs/ASSET_SOURCES.md`.
Not verified: pedestrians with the new bodies on the NVIDIA card (the test browser fell back to Intel graphics; only the player was seen). Frame rate with ~90 skinned pedestrians in the Indian cities is unmeasured.
Next for humans: Indian garments for the skinned models (saree, turban, burqa: the instanced people have them, the new ones don't yet), use the Punch / Drive / Sit / Swim / Talk clips in game, more body types, ambient crowd still uses the simple instanced people.
Owner asked for 50+ collected assets: 4 models + 12 animations so far. Next sources: Poly Haven props, Kenney and Quaternius kits, then Blender-built Indian assets.

## Batch 24 (Nov 12, 2026): asset library + US houses
Done and deployed: 463 CC0 Kenney models collected in `assets-library/kenney/` (car, city commercial / suburban / industrial / roads, food kits) with `assets-library/asset-manifest.json`; kit loader `src/world/kitModels.ts` (merged geometry, instanced, chunk-culled); US suburbs use 10 Kenney house models on Medium/High (seen on the live site); `.vercelignore` now skips `assets-src` and `assets-library`.
Ready to wire next from the library (same kit loader): commercial buildings and skyscrapers for US downtown, industrial buildings + shipping containers, electricity poles / street lights / dumpsters / construction barriers, US taxi / police / ambulance / pickup bodies, food items on the stalls.
Still to build in Blender (no free asset found): scooter, Indian city buses, hatchback, Indian police jeep, chawl / shopfront / slum kit, temple / mosque / church, chai / pani puri / coconut / momo stalls, saree / turban / burqa for the skinned humans, dog and cat.
Still open (gameplay): clubs and pubs, eat/drink + hunger + clinics, road types and non-grid Indian layouts, rentals and riding as a passenger, walk-in places of worship, different coasts per city, more traffic, police pass.

## Batch 25 (Nov 12, 2026)
Done and deployed: US shops and warehouses use Kenney commercial / industrial models (6 + 8 types, same kit loader as the houses; seen on the live site). Towers stay procedural for now: the kit skyscrapers have no lit windows at night, so swapping them needs a night-glow material first.
Notes for the next steps
- Kenney cars are single meshes with the wheels baked in: to use them as drivable vehicles the wheels must be split off in Blender (spin, steer) and the body named `body` for dents. Not a drop-in.
- The Indian stalls already have six detailed procedural types (chai, snack cart, pani puri, coconut, momo, fruit); replacing them with models is low value. Better Indian targets: building facades (largest screen area), then vehicles.

## Batch 26 (Nov 12, 2026): Indian facades
Done and deployed: `makeBuildingMaterial({ detail: 'india', shopFront })` draws lived-in facades in the fragment shader for the chawl / deco / shop wall materials: window frames, mullions, grills, curtains, closed wooden shutters, AC units, laundry, damp streaks, drain pipes, floor lines; rolling shutters, open shops (warm glow at night) and coloured name bands at street level. Seen on the live Mumbai-like city, no shader errors.
Next Indian targets: glass / office towers (still plain grids), vehicles in Blender (scooter, buses, police jeep), garments for the skinned humans.

## Batch 27 (Nov 12, 2026)
Done and deployed: Blender-made step-through scooter (`public/assets3d/vehicles/scooter.glb`, 4,144 tris, 80 KB) on the bike lean rig, procedural fallback kept; seen on the live Bangalore-like city.
Decided: the procedural city buses already have window bands, pillars, local-script destination boards, operator decals and door recesses, so a Blender rebuild is low value; skipped for now.
Remaining from the asset list: Indian police jeep, dog and cat in Blender; garments (saree, turban, burqa) for the skinned humans; Indian glass / office tower facades; US downtown towers (need a night-glow material); Kenney cars split into body + wheels.
Remaining gameplay (owner asked repeatedly): eat/drink + hunger/energy + clinics; single-lane / dirt / broken roads and non-grid Indian layouts; rental scooters and riding as a passenger; walk-in temples / mosques / churches; clubs and pubs; different coasts per city; more traffic; police pass.

## Batch 28: street food, hunger, clinics
- Done: `world/foodLogic.ts` (pure, tested in `tests/food.test.ts`) + `world/Food.ts`. Food meter (HUD bar shows under 60%), empties in ~25 min (faster sprinting/swimming, slower driving). Hungry = half regen, starving = no regen and a slow drain to 25 HP (never kills). Every Indian stall/cart sells city food (Mumbai: vada pav, pani puri, cutting chai, sugarcane juice, coconut; Bengaluru: dosa, idli vada, filter coffee, momos, juice); Sasta City gets hot dog / pretzel / taco / smoothie carts on corners. Drinks give 'refreshed' (faster running for 60-90 s). 3 clinics per city (green cross, map blip) heal to full for a fee. Saved in `hunger`. Debug: Food row (go to stall / clinic / hunger 10).

## Batch 29: passenger rides + rentals
- Done (verified live): `world/rideLogic.ts` (tested, `tests/rides.test.ts`) + `world/Rides.ts`. G next to a slow taxi / auto / yellow cab in traffic: ride along (camera behind the cab), Space or 5 s skips, fade, dropped at the kerb by your waypoint (or across town), meter fare. New Sasta City `cab` (yellow sedan) in traffic. 4 rental stands per city (yellow blips): F rents a scooter (India) / motorbike (US), flat fee, no crime, old rental returned. Debug: Rides row.
- Next: walk-in temples / mosques / churches with people inside; clubs and pubs; road variety (single-lane, dirt, broken); coasts per city.

## Batch 30: walk-in places of worship (done)
- Every temple / mosque / church / gurdwara in Mayanagri and Udyana Nagara has a street entrance (door marker + coloured map blip) at the building's real frontage (`worshipEntrance`, shared with the builder).
- Halls under the city (`world/Worship.ts`, registered with `Interiors.addRoom`): temple (sanctum, lamps, rangoli, bell rings on entry), mosque (mihrab, minbar, carpet rows), church (altar, cross, pews, stained glass, candle stand), gurdwara (palki, langar mats and pots).
- Congregations are four shared instanced meshes: standing, sitting cross-legged, in pews; head coverings in the gurdwara / mosque.
- Kindness per hall (`worshipLogic.ts`, tested): prasad, rest, a candle (₹80), free langar; 3 min cooldown. No weapons drawn or fired inside.
- Next: clubs and pubs; road variety; coasts per city; Sasta City churches (theme counts exist but the US kit builds none).

## Batch 31: clubs and pubs (done)
- `world/nightlifeLogic.ts` (tested): 2 clubs + 2 pubs per city (Mayanagri Nights, Sea Breeze Permit Room, Silicon Beats, Hoppy Hour Brewpub, Club Sasta, The Rusty Anchor…), hours (club 9 PM-4 AM, pub 11 AM-1 AM), bouncer (no entry while wanted), cover charge with a wrist stamp for the night, bar menus with a soft drink in each, tipsy that wears off in ~2.5 min.
- `world/Nightlife.ts`: shop doors spread over the map with neon signs + pink blips; club room (light-up floor, DJ booth, mirror ball, colour-cycling light, 18 dancers animated only while you're inside, bar, booths), pub room (taps, bottle shelf, tables of seated drinkers, TV with cricket / football).
- Music: the synth radio plays techno in the club and lo-fi in the pub; your car station comes back after.
- Dance floor: F to dance 8 s → +40 XP once a visit. Closing time shows you out.
- CameraRig sways when tipsy. Debug: Night row (go to club/pub, set 22:00, tipsy).
- Next: bar fights / bouncer reacting to guns; road variety (narrow, dirt, broken); coasts per city.

## Batch 32: car crime feel + controls (done)
- Controls: default on-foot pace 3.4 → 4.6 m/s (Shift sprints), stumble slowdown 0.2 → 0.45, faster turning; pointer-lock mouse spikes dropped (`mouseDeltaOk`, tested); car camera recentres after 2 s, gentler.
- Helicopter: rotor takes ~4 s to wind up (`rotorStep`, `liftFactor`), gentle first climb, "Rotor spinning up" hint.
- Hydrants: a burst fountain douses a burning car and lifts whatever's over it (`fountainLift`); on foot it shoves you back.
- Carjacking (`ai/jackLogic.ts`, tested): the owner is yanked out once the door opens (thrown, rolls), then flees for the pavement or fights (fists; some US owners pull a pistol). A fighter or a cop at your door while you're stopped drags you out after ~1.4 s; owners take the car back and drive off.
- Shooting into cars (`combat/windowLogic.ts`, tested): cabin hits shatter glass (shards + sound) and hurt the driver; a dead driver leaves the car rolling to a stop, horn blaring; the body comes out when you take it. Bike/scooter/auto riders are exposed.
- AI bikes rammed hard: rider launched with momentum, cartwheels, may die; the bike goes down.
- Next: per-car glass that actually breaks visually; cops shooting out tyres; road variety; coasts.

## Batch 33 (profile, graphics, offline, humans, animals)
- [x] Profile dashboard (title 👤 button + pause-menu Profile tab): local name/avatar, rank + play style, level bar, KPIs, career stats (time, distances, top speed, jacks, kills, accuracy, headshots, deaths, longest chase...), achievements with progress bars, Account & data tab (Firebase sign-in when configured; save download / restore-from-file). `progress/careerLogic.ts`, `ui/ProfileDashboard.ts`
- [x] 6 new achievements (Road Trip, Marathon, Aviator, Grand Theft Sasta, Deadeye, Speed Demon)
- [x] Advanced graphics: render resolution, FPS cap, shadows/bloom override, crowd density, view distance; device line (browser · GPU · cores) + recommended preset; title-screen ⚙ Graphics picker (`ui/TitleGraphics.ts`)
- [x] Installable offline PWA: manifest, icons, generated `sw.js` (core precache, runtime cache, cache-all for installed app), ⬇ Install button. Verified a full offline load on the live site
- [x] Realistic skinned player from Medium up (crowds skinned on High only); skinned clips now used: Sprint, Punch (melee/brawls), Swim, Dance, Talk
- [x] B = street dance anywhere: nearby people stop and watch, half dance along, tips (max 5) + XP; procedural dance pose for box-rig humans
- [x] Blender-made street dog + cat (assets-src/dog.blend, cat.blend) replace the box animals
- [ ] Next: Indian police jeep model; garments; cops shooting tyres; road variety

## Batch 34 (fun pass, overnight)
- [x] Shoot out tyres (wheel hit zone → puncture); police go for your tyres at 3+ stars (`combat/tyreLogic.ts`)
- [x] Bribe the cops at 1-2 stars: F next to an officer or a stopped police car (India mostly yes, Sasta rarely; refusal = +1 star); Chai-Paani achievement (`ai/bribeLogic.ts`, `ai/Bribe.ts`)
- [x] "Stop, thief!" event every few minutes: bag snatcher with a red marker + minimap blip; grab / knock down for a reward; hitting a thief is no crime; Neighbourhood Watch achievement (`ai/thiefLogic.ts`, `ai/Thief.ts`)
- [x] Night fireworks (India evenings, everywhere at midnight) with whistle + boom (`fx/fireworkLogic.ts`, `fx/Fireworks.ts`)
- [x] Gully cricket: bat an over at a street match (timing minigame), Gully Legend achievement (`world/cricketLogic.ts`, `world/GullyCricket.ts`)
- [x] Parked two-wheelers: real scooter/motorbike shapes; tinted curtain-wall glass on towers
- [x] Breaking-news ticker about your exploits (`news/newsLogic.ts`, `news/NewsFlash.ts`)
- [x] Vigilante (J in a police car): chase down fleeing criminals, levels, Long Arm of the Law (`missions/vigilanteLogic.ts`, `missions/Vigilante.ts`)
- [x] Character creator: Look tab (body, skin, hair, style, shirt, sleeves, trousers, shoes, random) applied to both player models (`progress/lookLogic.ts`, `progress/lookApply.ts`, `progress/profileStore.ts`)
- [x] Bouncers: gunfire inside a club/pub = thrown out + barred for the night
- [x] Adopt a street dog (F): follows at heel, sprints to keep up, finds you after drives, bites people picking a fight, barks at cops (`ai/petLogic.ts`, Animals.updatePet)
- [x] Thunderstorms (lightning + delayed thunder in heavy rain); dog saved with the game; baraat dance bonus; offline download progress
- [x] Blender bird (assets-src/bird.blend) for the crows/pigeons
- [x] Service worker: network-first for non-hashed files (deploys no longer serve stale manifests/models on first load)
- [x] Sasta City car meets (orange blip, row of loud fast cars) (`world/carMeetLogic.ts`, `world/CarMeet.ts`)
- [x] Blender rat (assets-src/rat.blend)
- [x] Touch controls for phones/tablets: floating stick, drag-look, action buttons, utility row; "Tap to play" (`ui/TouchControls.ts`, `ui/touchLogic.ts`). Verified walking, firing and driving in an emulated Android phone
- [x] Phones: fullscreen + landscape lock, rotate hint; daily play streak (coins, profile KPI); India view distances scale with the preset (Low Mumbai 805 → 735 calls, 1.2M → 0.93M tris)
- [ ] Perf idea: merge per-cell India piece buckets by material (fewer draw calls on phones)
- [x] Crowd cap follows the preset; Share-my-stats card (share sheet on phones, PNG on PC); What's new panel on the title screen (NEWS_ID in `ui/whatsNew.ts`: bump it with each batch of notes)
- [x] Touch button size, TALK/HORN touch buttons, horn reactions (people step aside, strays scatter, cows get up), auto haggling (H), full-map blips for live events, vigilante news, news read out on the car radio (TTS)
- [x] Waterlogging (monsoon puddles): deployed 06:35 and verified live (spray, 16.7 → 12.3 m/s through a puddle)
- [x] (deployed 06:35) achievements Bargain Hunter / Monsoon Rider / Street Performer; daily challenges tips / carjacks / thieves; profile Street life stats; name your dog; Vigilante fixes (jacking the suspect, 12 s out-of-car grace); thief run-down no crime; Odd Jobs arc (Wheelman, Wrecking Crew); README; vercel.json no develop previews

## Batch 35 (Nov 14)
- [x] In-game phone (N, 📱 on touch): call mechanic (repair stopped car, no cops), lawyer (−1 star, ≤3★), doctor (full health, ≤1★); fees + cooldowns; 1-3 keys pick while open. What's new entry added.

## Batch 36 (Nov 14, owner wishlist)
Done + deployed + live-checked:
- [x] Gear: parachute must be owned (gun shop / phone courier / under an aircraft seat); grappling rope (Z) hauls you onto roofs; climb up to 3.1 m + mid-air ledge grab
- [x] Diving out of a fast car (F above ~29 km/h): momentum + tumble + damage (66 km/h ≈ 34 hp)
- [x] Exits never wedge you (capsule-overlap clear spot) + on-foot unjam
- [x] Bikes: Space = rear brake lock → powerslide with squeal; wild slide throws you; rider hangs off / tucks / leans into wheelies
- [x] Bazooka (rockets, 7) + Marksman Rifle (6); gun shops in every city; toughness applies to bullets/blasts (tank: 30 rifle hits ≈ 4 hp, ~4 rockets)
- [x] Helicopter momentum: lift off first, ~9 s to top speed, drifts when released
- [x] Peds: aimed gun scares only those facing you; cops who see it engage; peds dive aside from your car, agile ones vault the bonnet and smash the windscreen
- [x] Up to 7 stars, army squads at 6-7; flying your own plane/heli into a country without a visa = arrive over the city at 6★ (checked: Mumbai, heli at 55 m, soldiers spawning)
- [x] Real-size doors (house 1.0×2.15, shop 1.6×2.35), houses 17% lower; traffic +30%
- [x] Stylish NPCs: bold fitted outfits, short skirts, heels, shades, quiffs, open jackets, gold chains (~22% of young adults in western wear)
Still open from the wishlist:
- [x] Car drift momentum: releasing the handbrake keeps ~83% of speed (was ~65%)
- [x] Safehouse: sleep till 7 am, fridge, weapon locker (daily), wardrobe, TV, furniture
- [x] Nightlife: DJ requests, VIP bottle service (XP), pub arm-wrestling bets, drunk-driving wobble
- [x] Player gait: heel strike, hip sway, sprint form, lean into turns/acceleration, idle weight shift + look-around

## Batch 37 (Nov 14, game feel, researched "juice": short hit-stop, scaled shake, layered feedback)
- [x] Hit-stop (≤110 ms, cooldown so sprays don't stall): your headshots and kills, blasts you set off within 45 m, crashes from dv ≥ 14 m/s
- [x] Drift cam (swings ≤20° toward the velocity in a slide), corner roll from lateral g, speed rumble above ~110 km/h
- [x] Near misses: pass moving traffic within 1.3 m at ≥14 m/s closing speed: cash + XP, combo within 4 s, a swoosh, and they honk
- [x] Damage direction arcs on the HUD (gunfire, punches, blasts), rotate with the camera
- [x] Kill marker (big red X); death plays out in slow motion while the screen greys
- [x] Settings → "Camera feel" turns all of it off
- [x] Street reverb: procedural impulse (facade slap-backs + tail) on a shared send; 6 probe rays around the camera set the level (open ≈ 0.06 → alley/room ≈ 0.6); shots, blasts, horns
- [x] Bullet whiz: enemy misses passing within 3 m crack past (closest-approach point, louder the closer) + a tiny flinch

## Batch 38 (Nov 21): on-foot feel + stuck fixes (owner: "walking running a lot of people complain, getting stuck")
- [x] Momentum: target velocity eased (18 m/s² up, 26 m/s² down/reverse, 4 m/s² air) instead of snapping; facing still follows input instantly
- [x] Walk toggle (C / Caps Lock, 2 m/s) so the walk clip actually plays on keyboard
- [x] Kerb step-up: Rapier autostep snagged the capsule on 18 cm kerbs (live build: 1 of 5 approach angles climbed). Manual probe (face ray at ankle height, down-ray for the top, headroom check) lifts you on; works when sliding along at an angle too
- [x] Ground de-penetration: capsule sunk ~1 cm into the road froze the controller entirely mid-street; lift back onto the surface each grounded step
- [x] Scan (22 street spots × 8 directions, 1 s run): 174/176 move freely (was 116/176)
- [x] Downtown towers: glass shopfront band (canvas texture, emissive at night), fascia ledge, cornice; brighter daytime hemisphere fill
- [x] Aiming on the move (skinned player): Aim clip's upper body (lower-body tracks stripped) layered at weight 8 over walk/run; spine bent to the camera pitch and counter-twisted against the hip turn (world-axis rotations, undone each frame before the mixer); hips turn into strafes, walk plays reversed when backpedalling. Live check: gun within 11° of the aim standing (pitch -0.35..0.5), 14-15° moving (was: aim pitch ignored, arms swinging while aiming on the move)
- [x] Ped LOD (Low 6 / Medium 10): nearest on-screen people within 32 m borrow pooled skinned visuals (half male / half female bodies, re-tinted per person via SkinnedCharacter.retint), 4 m hold hysteresis; the rest stay instanced. Live check (Low): 5 of 6 nearby peds skinned (the 6th: no free male body, stays instanced by design)
- [x] Police search cones: after losing you, cruisers only spot you within ±60° ahead (55 m) or 12 m all round; cones drawn on the minimap during the search (chase keeps 360° awareness)
- [x] Beached car nudge: player car upright, <2 wheels down, not moving, not falling, throttle/brake held 1.2 s → hop it 0.35 m up and push it off the way you are pushing

## Batch 39 (Nov 21): wider stuck scan + long-gun handling
- [x] Stuck scan on the live build, random sidewalk/lane spots: Sasta 109/112 free (3 = passing cars/people, all free on re-run), Mumbai 70/80 free + 9 real walls + 1 bench. Nothing left to fix there
- [x] Long guns (rifle/shotgun/SMG/sniper/bazooka) on the skinned model: two-bone IK on both arms (`armIkLogic.ts`, tested). Aimed: stock in the right shoulder, barrel along the aim, left hand on the foregrip (live: butt 7 cm from the shoulder joint, left hand 7 cm from the foregrip). Not aiming: low ready across the chest. Bazooka rests on the shoulder. Clip pose restored before each mixer update
- [x] Jump forgiveness: 0.12 s coyote time, 0.15 s landing buffer. Fixed: a Space press in mid-air stayed latched forever and fired a surprise jump on landing. Live: stale press → 1 jump (was 2), press 0.08 s before landing → rejump, press 0.06 s after leaving a car roof → jump
- [x] Long-gun reload: gun drops to low ready, support hand goes mag → belt → mag → foregrip (Combat sets `model.reload` progress). Live: sequence plays, mag refills, aim returns
- [x] Sprint FOV kick +5° on foot (eases in, Camera feel setting). Live: 70 → 74.9 → 70.1
- [x] Hats (cap, beanie, fedora, straw hat, bandana; 7 colours) + sunglasses in the Look tab (`accessories.ts`, validated in `lookLogic`, tested). Skinned model: head anchor made in the rest pose (top of the bbox, attached to the Head bone), live swap from the pause menu. Live: all five fit the head, shades at eye level

## Batch 40 (Dec 23): India first, music, street life, sturdier, ads (owner: "make India the default", "more India", "background music", "better error mechanisms", "make money")
- [x] New games start in Mumbai or Bengaluru (title picker); US by visa + ticket. Old US saves keep their US home
- [x] India look: kerbs, pavers, potholes, speed breakers, dust, avenue trees, metro viaduct + trains, shop shelves, pastel towers; Mumbai arch + sea link, Bengaluru assembly house; haze; sky fix on Low
- [x] Adaptive score (`scoreLogic.ts`, `Score.ts`): calm / uneasy / chase from stars and gunfire; two Indian radio stations; Music slider
- [x] Street life (`streetCrimeLogic.ts`, `StreetLife.ts`): US muggings, hold-ups, crew shootouts; India alms + the odd brawl. Crooks come from the same mixed crowd as everyone else (tested: the look changes clothes only)
- [x] System guards: a failing system is benched, critical ones and a dead renderer end with a message and the save kept; fall-out-of-map recovery; WebGL context loss; stale-build reload
- [x] Ads: 10 slots (6 the player's choice), double-pay offer (Y), free-stuff menu, sponsor card fallback, 18-26 billboards sold through `ads/sponsors.ts`, `ad_result` analytics event
- [x] Browser checks (silent): US events, alms, brawl, ad flow, crash paths. No console errors
- [x] Info pages (`site/pages.ts`: guide, about, privacy, terms, refunds; contact + advertise once `VITE_SUPPORT_EMAIL` is set), sitemap, robots, share picture + tags; title screen on a Mumbai street
- [x] Razorpay without accounts: signed receipts, restore by payment id, Sasta Pass window (`PassPanel.ts`). Server functions tested against a fake Razorpay (`guestCheckout.test.ts`). Not yet tried with real test keys
- [x] Dashboards: AdSense site added and sent for review; Google Analytics property live; Razorpay public key in place
- [x] Three vertical ad reels cut from real gameplay with the game's own music (kept outside the repo)
- [x] Found while filming: the boat driver's head floated above the body (fixed); crews no longer include grey-haired people (test: this doesn't change the mix of people cast)
- [x] High graphics: reused 3D people were never re-dressed (no masks, crew colours or police uniforms); now `pickBody` + `retint` on every spawn
- [x] Medium / High: the midday photo sky hid every sunset; it now warms and thins out as the sun sinks (`world/skyLogic.ts`)
- [x] India geometry: smaller cells, shared materials, merged shop signs, shadow-only batches: about 30% fewer triangles, same picture. The FPS gain is not proven: timings on the test laptop swing too much between runs of the same build
- [x] Clothes on the 3D bodies (`character/tailor.ts`): garments cut to each body's measurements and skinned to the same bones, one draw call per person; before, everyone near the camera wore a T-shirt and trousers. Also: women in hijabs or with short hair got a man's body; women's skin was tinted with the shirt colour
- [x] `tidyClothes`: straight sleeves, waist and hems on both models, cracks between pieces closed (player included)
- [x] First visit froze for about 13 s after Play (54 shaders compiled one by one on the first frame): `core/warmup.ts` compiles them in parallel while loading; no new shaders appear mid-game on Low
- [x] High: spare 3D bodies are kept instead of rebuilt (body change 49 ms worst -> 6 ms); people outside the picture aren't animated
- [x] People already on the pavements around you when the game opens (`Pedestrians.openingCrowd`); it used to start empty
- [x] Mumbai frame time on Low down 14 to 38% in four old/new pairs (Intel graphics, from about 55-67 ms to 40-47 ms): scenery that never moves is placed once (`stayPut`), Rapier's soft-body scan is skipped (`skipSoftBodyScan`), shadow-only batches cost nothing outside the shadow pass (`shadowOnlyPass`) and aren't built with shadows off, empty crowd batches are hidden
- [x] Medium/High started about 50% too bright for 3 seconds (reflections baked at load, before the sky had its colours); baked again on the first frame now
- [ ] Next for speed: fewer draw calls in Mumbai (about 750 on Low, the US has about 360)
- [ ] Owner: Razorpay ReKYC + website approval, `RAZORPAY_KEY_SECRET` and `VITE_SUPPORT_EMAIL` in Vercel, approve refund wording; then a real test payment
