# Research: features players love in GTA-like / open-world driving games

What Sasta City already has (from `tasks.md` and `src/`, Nov 2026): driving, bikes with wheelie/stoppie (X), boats in the harbour, helicopter with mouse flight and auto-land (L), parachute, shooting, wanted levels and police, emergency services, street races, a stunt park, a synth radio, photo mode, coin-shop cosmetics, missions and a save system.

Still open in the backlog: garage, phone menu, GPS waypoint, daily challenges, police heli at 5★, destructible props, character creator, online play.

This doc covers what is **missing**, ranked by value against effort, with extra detail on the three-country travel idea, helicopter controls, melee and bike lean keys.

---

## 1. Prioritised list

### Quick wins (≤ 1 to 2 days each)
| # | Feature | Why players care | Notes for us |
|---|---|---|---|
| 1 | **GPS waypoint + route line** (backlog) | The most-used QoL feature in any open world. Without it a bigger multi-city world is unusable. | A* on the road graph that `CityGen` already has. Draw it on the minimap plus small floor arrows at junctions. |
| 2 | **Melee (fists + bat/stick)** | Every GTA has it, and it is the fallback when out of ammo. Peds that "fight" need it too. | See §4. |
| 3 | **On-screen control hints per vehicle** | New vehicle types (heli, plane, boat, auto) confuse players. | Context panel bottom-left, shown 10 s after entering, toggleable. |
| 4 | **Taxi / auto fare side-job** | A classic GTA side-mission that fits the auto and black-and-yellow taxi perfectly. | Reuse `missionLogic`: pickup → drop-off → tip from time and damage. |
| 5 | **Fuel-less "vehicle condition" feedback** | Players love visible smoke, a flat tyre and a sputtering engine. | Already have damage. Add engine stutter audio below 25%. |
| 6 | **Destructible street props** (backlog) | Smashing through stalls and bins *sells* speed. | Instanced → swap to a pooled dynamic body on hit. Indian street stalls are ideal: fruit flies everywhere. |
| 7 | **Daily challenges** (backlog) | Retention loop for a browser game. | Pure logic, unit-testable. |
| 8 | **Police helicopter at 5★** (backlog) | Escalation fantasy. | Heli autopilot already exists (`heliLogic` steer mode). |
| 9 | **Cinematic cam / "look-back"** | Players use it constantly in GTA when driving fast. | A camera rig toggle. |
| 10 | **Horn variety + honk reactions** | Peds jump aside and cows stand up. Key for the Indian cities. | Audio + ped flee radius. |

### Medium (≈ 1 week)
| # | Feature | Notes |
|---|---|---|
| 11 | **Garage + saved cars** (backlog) | Top fan request across GTA wishlists, alongside "deeper car customisation". |
| 12 | **Phone menu** (backlog) | Hub for jobs, travel booking, contacts and the passport. |
| 13 | **Car customisation beyond paint** | Wheels, spoilers, stance and horn type. One of the most requested GTA 6 features in fan polls. |
| 14 | **Enterable interiors (a few, high quality)** | Fans keep asking for "more explorable interiors". Do a chai shop, a train station and an airport terminal. |
| 15 | **Planes (arcade)** | Needed for the travel feature anyway. Small prop plane plus an airliner flown by AI. |
| 16 | **Trains you can ride / steal** | Mumbai-like locals and the Bangalore-like metro. A ride works as fast travel inside a city. |
| 17 | **Ped "reactive world"** | Filming you on phones, arguing after a fender-bender, crowds gathering around crashes. |

### Big (multi-week)
| # | Feature | Notes |
|---|---|---|
| 18 | **Three countries + travel** | §2. Biggest content lift, but also the game's selling point. |
| 19 | **Story co-op / online free roam** | Most-upvoted request on fan wishlists ("story co-op"). Already in the backlog as online play. |
| 20 | **Smarter AI / police** | Flanking, roadblocks, spike strips. Repeatedly requested. |
| 21 | **Character creator** (backlog) | |
| 22 | **Property / businesses** | Buy a chai stall, a garage or a taxi company for passive income. A long-term loop. |

Sources for fan requests: [Inverse reader poll of 2,300+ (customisable cars, explorable interiors)](https://www.inverse.com/gaming/gta-6-release-date-1-next-gen-car-upgrade-that-fans-are-begging-for), [Inverse on interiors](https://www.inverse.com/gaming/gta-6-world-map-explorable-interiors), [EssentiallySports, most requested GTA 6 features (story co-op)](https://www.essentiallysports.com/gaming-news-most-requested-gta-6-gameplay-features-of-all-time/), [Sportskeeda wishlist (interactive restaurants, safehouses)](https://sportskeeda.com/gta/5-wanted-features-gta-6-fans), [TechRadar wishlist](https://techradar.com/gaming/gta-6-is-almost-here-here-are-7-features-im-desperately-hoping-for).

---

## 2. Travelling between "countries" (airports, ferries, passports)

### 2.1 How other games handle it
- **Classic GTA (III / Vice City / San Andreas)**: whole islands or cities are **locked behind story progress**. In San Andreas, entering a locked region early gives an instant high wanted level. This is effectively a "no visa" penalty, and it maps directly onto our idea. ([GTA: San Andreas overview](https://gta.fandom.com/wiki/Grand_Theft_Auto:_San_Andreas))
- **Discovery-based fast travel** is the most common pattern: you must physically reach a terminal or point once before you can travel there instantly. ([KitGuru: how to fix fast travel](https://www.kitguru.net/tech-news/mustafa-mahmoud/kitguru-games-how-to-fix-fast-travel/))
- **Criticism**: instant travel empties the world. Players miss events in between. ([Game Developer: "Fast Travel Sucks"](https://www.gamedeveloper.com/design/fast-travel-sucks)) The fix: **let the trip itself be playable but skippable**.
- **Loading disguised as travel** (elevators, long corridors, a cutscene in a plane cabin) is the standard trick. Players notice it, but accept it when the transition looks deliberate. Stylised loading screens beat progress bars. ([Push Square on disguised loading](https://www.pushsquare.com/news/2020/03/ps5_should_bring_an_end_to_disguised_loading_screens))
- **Papers, Please** shows that document checking itself can be gameplay: names, dates and photos must match, and visas expire. Its satisfying feel comes from the stamp thud, the rejection buzzer and time pressure. ([Game Developer: designing Papers, Please](https://www.gamedeveloper.com/design/designing-the-bleak-genius-of-i-papers-please-i-), [Wikipedia](https://en.wikipedia.org/wiki/Papers,_Please))

### 2.2 Recommended design for Sasta City
**World model**: three separate city maps (US-like, Mumbai-like, Bangalore-like), each its own `City` instance and seed. Only **one city is loaded at a time**. That fits the 1.5 MB chunk budget and memory, since each country is a lazy chunk with its palette, sign atlas and fonts. The "small world" is a **world map screen**, plus short playable transit segments.

**Travel modes**
| Mode | Route | Loading cover | Playable part |
|---|---|---|---|
| **Flight** | Any city ↔ any city | Plane-cabin cutscene: the window shows a sky shader and clouds, and a seatbelt chime plays. Load the next city behind it. Skip with a key after 3 s. | Optional: fly the plane yourself (prop plane) on a short "approach" leg into the destination airport, spawned 2 km out. |
| **Ferry / waterway** | Mumbai-like ↔ US-like (coastal), or a river and canal to Bangalore-like (fictional) | Ferry deck scene: open sea, other boats, the horizon. 30 to 60 s of free walking on deck with a skip option. | Steal a speedboat to "smuggle" yourself across instead (no passport needed, but a wanted level on arrival if the coastguard spots you). |
| **Drive (border crossing)** | Optional later: a highway to a border checkpoint | The checkpoint booth is a load trigger. | Queue, document check, gate opens. |

**Passport and visa mechanic (keep it light, it's an action game)**
- **Passport**: earned in an early mission ("get your papers from the Passport Office"). It unlocks the airport ticket desk.
- **Visa per country**: bought (coins or money) or earned from a mission chain. Types:
  - *Tourist visa*: 7 in-game days, renewable at the consulate.
  - *Work visa*: unlocked by a job chain in that city. Lets you take jobs there.
- **At the airport**: walk to check-in, then security (weapons are confiscated and returned on arrival, or carried in as *contraband* with a risk), then immigration. Immigration is a 10 to 20 s Papers-Please-lite mini-game *in reverse*: you answer 1 or 2 quick questions (purpose of visit), and the officer's suspicion rises with your wanted level, carried contraband and an expired visa.
- **Consequences**:
  - No or expired visa: immigration refuses entry and sends you back.
  - Sneaking in (boat smuggling): arrive with a **"No papers" status**. Police in that country give an instant 1★ on any ID check, and you can't use airports until you buy a forged passport from a fixer (a mission giver).
- **Wanted level does not travel**, but a **"flagged" status** does if you fled at 3★ or more. Police at the destination airport attempt an arrest, which works as an escape-the-airport mini-mission.
- **Currency flavour**: each country shows its own symbol ($, ₹), with one internal currency and a cosmetic conversion. Real FX math adds no fun.

**Implementation sketch**
- `src/travel/travelLogic.ts` (pure, tested): `canBoard(passport, visas, destination, now)`, `immigrationCheck(state) → 'pass' | 'question' | 'refuse' | 'arrest'`, visa expiry and contraband rules.
- `src/travel/TravelManager.ts`: a cutscene state machine, `dispose()` the current `City` and dynamic systems (traffic, peds, police), `await import()` the destination country chunk, build the spawn district first and stream the rest.
- Save: `country`, `passport`, `visas[{country, type, expiresDay}]`, `flagged[country]`.
- Debug: `?country=mumbai|bangalore|us`, plus "grant all visas" and "teleport to airport" buttons (rule 5).
- **Airports** are one generic generator reused per country: runway, taxiway, terminal box, control tower, parked planes. Each country restyles it with palette and signs.

---

## 3. Helicopter controls in arcade games

### 3.1 Reference control schemes
| Game | Keyboard + mouse defaults | Notes |
|---|---|---|
| **GTA V (PC)** | **W / S** = throttle up/down, **A / D** = yaw left/right, **Num 8 / Num 5** = pitch forward/back, **Num 4 / Num 6** = roll left/right. Holding a modifier lets the **mouse** steer instead (and LMB/RMB yaw). Gamepad: LB/RB (L1/R1) yaw. | Two-handed numpad layout, a common complaint. Helis are self-stabilising: let go and the craft levels and roughly hovers. ([gtaboom PC controls](https://www.gtaboom.com/gta-5-pc-keyboard-controls-guide/), [gta.cz keyboard reference](https://www.gta.cz/eng/gta5/article/gta-v-keyboard-controls/), [Sportskeeda heli on PC](https://www.sportskeeda.com/gta/how-fly-helicopter-gta-5-pc), [DotEsports](https://dotesports.com/gta/news/how-to-fly-aircrafts-in-gta-5)) |
| **Battlefield (BF6 / 2042)** | **W / S** = collective (lift), **A / D** = yaw, **mouse** = pitch/roll (bindable). Q/E sometimes used for roll. | An "auto-level" option exists and is often disabled by experts because it fights mouse input. Hovering needs active control. ([allthings.how BF6 heli](https://allthings.how/battlefield-6-helicopter-controls-keybinds-sensitivity-and-core-maneuvers/), [noping BF6 guide](https://noping.com/blog/beginner-battlefield-6-helicopter-control-guide-mouse-keyboard), [Gfinity BF2042](https://www.gfinityesports.com/battlefield-2042/how-to-fly-helicopters/)) |
| **Just Cause series** | Very arcade. Players report awkward mouse yaw on PC. | Treat as "don't copy". ([JC2 Steam thread](https://steamcommunity.com/app/8190/discussions/0/1642052612840507576)) |
| **Sasta City (now)** | Mouse = heading (nose follows camera), **W / S** = forward/back, **A / D** = strafe, **Space / Shift** = up/down, **L** = auto-land | Already the most approachable, "drone-like" scheme. Keep it as the default. |

### 3.2 Recommendations
1. **Keep the current "Easy (mouse flight)" scheme as the default** and add a **"Classic"** scheme as a settings option: W/S collective, A/D yaw, mouse pitch/roll (Battlefield-style). Don't copy the GTA numpad layout: laptops lack numpads.
2. **Assists, each a toggle in Settings and Debug**:
   - *Auto-hover*: with no input, target velocity → 0 and altitude hold. On by default in Easy. In Classic, collective neutral holds altitude.
   - *Auto-level*: pitch and roll return to 0 with a time constant of about 0.6 s when the stick is released.
   - *Landing assist* (already have L): below 8 m and under 5 m/s, cap descent at 2 m/s, level the airframe and snap the yaw to the slope's fall line. Show a ground-distance ring decal under the heli, which tells you exactly where you'll land.
   - *Ground-proximity warning*: a beep plus a red altitude readout below 10 m when descending faster than 6 m/s.
   - *Collision soft-guard*: rotor strikes on walls at < 4 m/s just bounce, instead of the instant explosion that frustrates new players. Explode only above about 10 m/s.
3. **On-screen hints**: a compact key strip on the first 3 entries (then on demand with F1). Example: `Mouse: turn · W/S: forward/back · A/D: sideways · Space/Shift: up/down · L: land`.
4. **Realistic mode** (optional, later): torque-based pitch and roll, no auto-hover, momentum carries. A badge or achievement for flying in it is the reward. Most players never turn it on, so don't spend much time here.
5. **Planes** (needed for travel): arcade scheme of W/S throttle, mouse = pitch/roll toward the cursor ("mouse aim" like War Thunder's arcade mode), A/D yaw (rudder). Auto-takeoff assist: hold W on the runway and it rotates at speed. Landing assist: glide-slope guide markers (floating rings) on approach.

---

## 4. Melee

Common open-world melee designs:
- **Light attack (fast), heavy attack (slow, knock-down), block or dodge, and a counter on a timing window.** Lock-on to the nearest hostile within 3 m in a 60° cone (GTA-style soft lock).
- **Takedown from behind** (stealth): one hit knocks down an unaware ped.
- **Weapons**: fists → bat/stick → knife. Contextual: grab a handcart pole, or a cricket-bat-like original "street bat" in the Indian cities.

**Recommended for us**
- Keys: **LMB = light punch / swing** (when no gun is equipped: weapon slot 0 = fists), **RMB = block (hold)**, **F near a stunned ped = takedown**, plus **Q** to cycle to the melee slot (already "nextWeapon").
- Pure logic `src/combat/meleeLogic.ts` (tested): combo window (0.35 s), stamina cost, hit cone test `hitCone(attacker, target, range, halfAngle)`, damage and knockback table, block reduction (80%) and guard break after 3 blocked heavies.
- Feedback: hit-stop of 40 to 60 ms (freeze the anim, not physics), a camera shake of 0.15, a synthesized "thump" (low sine with a pitch drop plus a noise click). Peds stagger with the existing `stagger` system.
- Peds that "fight" (already in `Pedestrians.brave`) should use melee first and guns only if armed.

---

## 5. Bike lean / wheelie keys (checked)

- **GTA V PC default**: **Lean / tilt forward = Left Shift (alt Num 8)**, **Lean / tilt back (wheelie) = Left Ctrl (alt Num 5)**. Wheelies are done by leaning back while accelerating. ([gtaboom PC controls](https://www.gtaboom.com/gta-5-pc-keyboard-controls-guide/), [WargXP hotkey list: "Lean fwd/back (motorcycles) Shift / Ctrl"](https://wargxp.com/hotkeys/gta-v-controls/)) Some guides describe a mouse-based alternative instead. ([Steam discussion](https://steamcommunity.com/app/271590/discussions/0/611703999964306085))
- **Browser warning**: **Ctrl + W closes the browser tab** in Chrome, Edge and Firefox, and pages cannot block it, except in fullscreen with the Chromium-only Keyboard Lock API (`navigator.keyboard.lock()`). Since our accelerate key is W, **copying GTA's Ctrl-to-lean-back is dangerous**. Recommendations:
  - Keep **X = wheelie / lean back** (already implemented), and add **Num 5 / Num 8** as alternates for GTA veterans.
  - If you want a GTA-like pair, use **Left Shift = lean back** on bikes (Shift is nitro/boost in cars, and bikes can map boost elsewhere) and **C or Z = lean forward**.
  - If you ever bind Ctrl, call `navigator.keyboard.lock(['KeyW', ...])` in fullscreen when it's available, and show a hint that it only works in fullscreen.

---

## 6. Other frequently requested / high-value features
- **Radio DJ chatter and ads**: fake, original jingles between songs, done with synthesized formant "voice" babble. This makes the world feel alive.
- **Weather that matters**: monsoon flooding and puddles that slow cars (fits the Mumbai-like city).
- **Collectibles with lore**: e.g. 30 hidden "chai cups" or "lost tiffins" per city, with a map counter at the end.
- **Stunt and race editor**: lets players place ramps. Big replay value for a browser game.
- **Rewarded "continue"** (through `AdManager` stubs only): continue a failed mission at a checkpoint.
- **Accessibility**: remappable keys (needed anyway for the above), a hold/toggle option for aim and sprint, and a colour-blind-safe minimap.
