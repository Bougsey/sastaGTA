# Research: arcade / semi-realistic vehicle handling without "too much drifting"

Target feel: **GTA V-style**. Cars are planted and forgiving and slide mainly when you **ask** for it (handbrake, or a big lift-off at speed in a powerful RWD car), then recover by themselves. Bikes are grippy and lean naturally.

Our stack: Rapier 0.21 `DynamicRayCastVehicleController` (a port of Bullet's `btRaycastVehicle`), plus custom assists in `src/vehicles/Vehicle.ts` (yaw assist, drift controller, downforce) and a pure bike grip model in `bikeLogic.ts`.

---

## 1. The theory you actually need (one page)

- **Slip angle α**: the angle between where a tyre points and where its contact patch is actually moving. Lateral force rises roughly linearly with α up to a **peak at about 6 to 10°** for road tyres, then falls a little. Past the peak the tyre is sliding. Per axle in a 2D model: `α_front = atan2(v_lat + ω·a, |v_long|) − δ·sign(v_long)` and `α_rear = atan2(v_lat − ω·b, |v_long|)`, where *a* and *b* are the CoG-to-axle distances, ω the yaw rate and δ the steer angle. ([Marco Monster, "Car Physics for Games"](http://www.asawicki.info/Mirror/Car%20Physics%20for%20Games/Car%20Physics%20for%20Games.html))
- **Slip ratio κ**: `(ω_wheel·r − v_long) / |v_long|`. Longitudinal force peaks at about 10 to 15% slip, so wheelspin and lockup sit past the peak.
- **Pacejka "Magic Formula"**: `F = D·sin(C·atan(B·x − E·(B·x − atan(B·x))))`. Here *x* is α or κ, *D* is the peak (μ·Fz), *C* is the shape, *B* is the stiffness and *E* is the curvature. ([Wikipedia: Hans B. Pacejka](https://en.wikipedia.org/wiki/Hans_B._Pacejka)) Simplified constant sets that are often quoted ([x-engineer.org](https://x-engineer.org/automotive-engineering/chassis/vehicle-dynamics/tire-model-for-longitudinal-forces/)):

  | Surface | B | C | D | E |
  |---|---|---|---|---|
  | Dry tarmac | 10 | 1.9 | 1.0 | 0.97 |
  | Wet tarmac | 12 | 2.3 | 0.82 | 1.0 |
  | Snow | 5 | 2.0 | 0.3 | 1.0 |
  | Ice | 4 | 2.0 | 0.1 | 1.0 |

  Use the D column directly as a **surface grip multiplier** (rain, monsoon water, dirt) on `frictionSlip`.
- **Friction circle (ellipse)**: one tyre has one grip budget: `√(Fx² + Fy²) ≤ μ·Fz`. Throttle or braking while cornering steals lateral grip. This is *the* reason RWD cars oversteer when you floor it mid-corner. ([Wikipedia: Circle of forces](https://en.wikipedia.org/wiki/Circle_of_forces))
- **Under- vs oversteer**: if the **front** axle saturates first, the car pushes wide (understeer). That is safe and is what GTA and most arcade games bias toward. If the **rear** saturates first, the car spins (oversteer). That is the "too much drifting" symptom.
- **Weight transfer**: braking moves load to the front, so the rear loses grip and the car tends to rotate (lift-off oversteer). Accelerating loads the rear. Lower CoG and longer wheelbase both mean less transfer.

---

## 2. How Rapier's raycast vehicle computes grip (read this before tuning)

From `src/control/ray_cast_vehicle_controller.rs` ([source](https://github.com/dimforge/rapier/blob/master/src/control/ray_cast_vehicle_controller.rs)), and the same in Bullet and cannon-es:

1. **Side impulse** = the impulse that would **fully cancel** the contact point's lateral velocity (`resolve_single_unilateral`), times `side_friction_stiffness`. There is **no slip-angle curve**: below the limit a wheel behaves like a rail with a "give" set by stiffness.
2. **Forward impulse** = `engine_force·dt`, or rolling and brake friction capped by `brake`.
3. **Per-wheel friction circle**: `max = suspension_force · dt · friction_slip`. If `√((0.5·fwd)² + side²) > max`, that wheel is "skidding" and **both** its impulses are scaled down to the circle. Note that forward counts at only **0.5 weight**.
4. Defaults: `friction_slip = 10.5`, `side_friction_stiffness = 1.0`.

Consequences for us:
- `frictionSlip` is effectively **μ (the grip budget)**, and `sideFriction` is **how stiffly a wheel resists sideways motion before reaching the budget**. Our configs use `frictionSlip` 2.0 to 2.9, which is far below the default of 10.5. That makes the circle easy to saturate, especially on the rear under throttle (engine force eats the budget) and under braking (the rear suspension force drops, so the budget shrinks).
- Grip is **binary-ish**: full rail until the cap, then a sudden breakaway. That reads as "snap" oversteer. Real tyres fade progressively past the Pacejka peak. We can emulate the curve by modulating per-wheel `sideFriction` from slip angle each step (§5.3).
- The API gives everything needed for assists without allocations: `wheelSideImpulse(i)`, `wheelForwardImpulse(i)`, `wheelSuspensionForce(i)`, `wheelIsInContact(i)`, and setters `setWheelFrictionSlip/SideFrictionStiffness/EngineForce/Brake(i, v)` (checked against `node_modules/@dimforge/rapier3d-compat/dist/control/ray_cast_vehicle_controller.d.ts`). A per-wheel **saturation ratio** is `sat_i = hypot(0.5·fwd_i, side_i) / max(ε, suspF_i·dt·frictionSlip_i)`. A value ≥ ~0.98 means the wheel is sliding. That's the input signal for traction control and ESC.

---

## 3. Open-source references

| Project | Link | Licence | Idea to borrow |
|---|---|---|---|
| **Arcade Car Physics** (Sergey Makeev, Unity) | https://github.com/SergeyMakeev/ArcadeCarPhysics | MIT | The closest match to "GTA-like". **Normalised lateral tyre friction** (grip independent of slip magnitude, so no snap), a **speed curve** instead of an engine model, **stabiliser (anti-roll) bar forces**, Ackermann steering, downforce, a handbrake that only cuts rear lateral grip, and **in-flight stabilisation** (auto-levels pitch and roll in the air). The README says it is designed for "GTA, Rocket League or Flatout". |
| **Randomation Vehicle Physics** (JustInvoke, Unity) | https://github.com/JustInvoke/Randomation-Vehicle-Physics | MIT (stated in README; no LICENSE file detected by GitHub) | Semi-realistic and general-purpose. Has separate **forward/sideways friction curves per tyre**, a **steering limiter by speed**, assist scripts (stunt/flip, drift assist, roll-over recovery) and a well-documented manual PDF. Good for the "assist toggles" structure. |
| **Arcade_Car_Physics** (Saarg, Unity) | https://github.com/Saarg/Arcade_Car_Physics | MIT | WheelCollider-based arcade cars with 4 example prefabs and per-wheel suspension scripts. A small, readable example of getting stable arcade handling from a standard wheel model (see its wiki for tuning values). |
| **Tork** (adrenak, Unity) | https://github.com/adrenak/tork | MIT | A simplified wheel with just 3 parameters (forward grip, sideways grip, rolling friction), plus **modular add-ons**: `CenterOfMassAssigner`, `AntiRoll`, `DownForceVsSpeed`, `MidAirStabilization` (counter-torque to land flat) and `MaxSteerAngleVsSpeed`. Copy that modular-assist structure: each assist is a small class with its own debug toggle. |
| **carphysics2d** (spacejack, JS) | https://github.com/spacejack/carphysics2d | MIT | A JS port of Marco Monster's 2D model with **per-axle slip angles**, weight transfer and a **"safe steer"** option that limits the steer angle by speed. A tiny reference for the bicycle model we already use in yaw assist. Note its defaults: `cornerStiffnessRear` 5.2 > `cornerStiffnessFront` 5.0, a built-in understeer bias. |
| **cannon-es RaycastVehicle** | https://github.com/pmndrs/cannon-es (`src/objects/RaycastVehicle.ts`) | MIT | The same Bullet algorithm in readable TS. Useful to diff against Rapier behaviour. |
| **Rapier `DynamicRayCastVehicleController`** | https://rapier.rs/javascript3d/classes/DynamicRayCastVehicleController.html, source above | Apache-2.0 | What we use. Read the friction section (§2). |
| **isaac-mason/sketches** (r3f + Rapier) | https://github.com/isaac-mason/sketches/tree/main/sketches/rapier | MIT | Four relevant sketches: `dynamic-raycast-vehicle-controller` (official controller usage), `custom-raycast-vehicle` (hand-written raycast suspension and tyres on Rapier, good if we ever replace the controller), `arcade-vehicle-controller` (sphere-based kart drift), `revolute-joint-vehicle`. |
| **aframe-rapier vehicle demo** | https://elettrotecnica.github.io/aframe-rapier-physics/examples/vehicle.html | (see repo) | A minimal working Rapier vehicle setup. |
| **Godot demo projects: Truck Town** | https://github.com/godotengine/godot-demo-projects (`3d/truck_town`) | MIT | The `VehicleBody3D` tuning reference: Godot's `wheel_friction_slip` and `wheel_roll_influence`. **Roll influence < 1** reduces roll torque from tyre forces, a cheap anti-flip trick we can emulate by applying lateral impulses at CoG height. |
| **GDCustomRaycastVehicle** (Tobalation, Godot) | https://github.com/Tobalation/GDCustomRaycastVehicle | MIT | Custom raycast wheel with a **lateral grip curve by slip**. A simple example of progressive grip. |
| **godot-raycast-vehicle** (jonri) | https://github.com/jonri/godot-raycast-vehicle | MIT | A drop-in VehicleBody replacement with clearer friction code. |
| **Space Dust Racing: UE4 arcade vehicle physics tour** | http://blog.spaceduststudios.com/space-dust-racing-unreal-engine-4-arcade-vehicle-physics-tour/ | Article | Spring raycasts plus "lateral velocity kill" grip, a classic arcade approach. |
| **Edy: anti-roll bars exposed** | http://www.edy.es/dev/2016/04/anti-roll-bars-exposed/ | Article | Formula: `F = (travelL − travelR)·k` applied up and down at each wheel. |

---

## 4. Diagnosis of current Sasta City handling (from `Vehicle.ts`)

What already helps: steering falloff by speed (`steerSpeedFalloff`), steering rate limit, downforce ∝ v², lowered CoM (`comDrop`), and a bicycle-model **yaw assist** clamped by lateral g (`aLat = 10 m/s²`).

Likely causes of unwanted drifting:
1. **"Linked" drift entry without the handbrake.** In `updateDrift`, `linked = sinceDrift < 0.6 && steer flipped && throttle > 0.5 && |steer| > 0.7` starts a new drift. Any S-bend taken at full throttle within 0.6 s of a slide chains into another one. **Gate this behind a "drift style" setting, or require the handbrake.**
2. **While `drifting`, the rear side friction is multiplied by `driftSideFriction · 0.3`** and the yaw rate is driven directly. The drift ends only on specific conditions, so a short handbrake tap can commit you to a long slide. Add an **exit when the handbrake is released, |slip| < 12° and steer is centred**, and **ramp side friction back over ~0.25 s** instead of holding it low.
3. **Same `frictionSlip` front and rear**, at a low value of 2.0 to 2.9. With RWD (`drive: 'rear'`), engine force consumes the rear circle, so the rear saturates first and you get power-oversteer. There is no rear-biased grip and no traction control.
4. **Rear suspension unloads under braking**, so the rear circle shrinks (lift-off and trail-braking oversteer), and there's no brake bias toward the front.
5. **Yaw assist is symmetric**: it pushes toward the desired yaw rate equally when under- or over-rotating. ESC should act **much more strongly against over-rotation** than it adds rotation.

---

## 5. Concrete tuning recipe: "GTA V grip"

All numbers are starting points. Expose each in the F3 debug panel (rule 5). Put any pure math in `vehicles/gripLogic.ts` with unit tests, and keep temp vectors at module level (rule 8).

### 5.1 Static setup (configs)
| Parameter | Recommendation | Why |
|---|---|---|
| `frictionSlip` | Split into `frictionSlipFront` and `frictionSlipRear`. Front 2.4 to 3.0, **rear = front × 1.25 (sedan) to 1.4 (RWD sports/muscle)**. Super/AWD use ×1.15. | Understeer bias: the front saturates first, so the car pushes wide instead of spinning. |
| `sideFriction` | Front 1.0, rear 1.0 at low speed (see the speed curve below) | Stays a rail until the cap |
| CoM | Keep `comDrop`. Target CoG height 0.35 to 0.45 m above ground for cars and ≤ 0.6 m for vans | Less weight transfer, less roll-over |
| Downforce | Keep `downforce·v²`, but **apply ~60% at the rear axle point and 40% at the front**, not just at the CoM | Adds rear stability at speed |
| Brake bias | Front 65 to 70%, rear 30 to 35% (now equal) | Stops lift-off and braking spins |
| Anti-roll | Add anti-roll forces from `wheelSuspensionLength` differences, with `k ≈ 0.5 × suspensionStiffness × mass / 4`, front stiffer than rear | Less body-roll weight transfer. A stiffer front also adds understeer. |
| Steering | Keep the falloff, but add a **slip-angle steering limiter** (§5.4) | Prevents asking the front for more than its peak |

### 5.2 Traction control (TC), applied before `updateVehicle`
Use the saturation ratio from the previous step:
```ts
// per driven wheel i, before setting engine force
const sat = this.lastSat[i];                         // from §2, previous step
const tc = sat > 0.85 ? Math.max(0.35, 1 - (sat - 0.85) * 4) : 1;
this.ctrl.setWheelEngineForce(i, perWheel * tc * this.tcEnabledScale);
```
Turn TC off (`tcEnabledScale = 1` and skip) when the **handbrake is held**, and in a "Drift" setting. Muscle cars can get a weaker TC floor (0.6) so burnouts still happen when stationary below 5 m/s.

### 5.3 Progressive breakaway (Pacejka-shaped side stiffness)
Compute each axle's slip angle α from the body velocity at the axle point (§1). Then scale side stiffness so grip **fades past the peak instead of snapping**:
```ts
// normalised Magic Formula (E = 0), peak = 1 exactly at ALPHA_PEAK.
// sin(C·atan(B·x)) peaks where atan(B·x) = π/(2C), so B = tan(π/(2C)) / ALPHA_PEAK.
const C = 1.9;
const ALPHA_PEAK = 8 * Math.PI / 180;                 // 8°
const B = Math.tan(Math.PI / (2 * C)) / ALPHA_PEAK;
export function mfNorm(alphaRad: number): number {    // 1.0 at 8°, ≈0.85 at 15°, ≈0.65 at 25°
  return Math.sin(C * Math.atan(B * Math.abs(alphaRad)));
}
// Rapier's side impulse already scales linearly with lateral velocity, so we only want the
// fall-off *past* the peak: 1 up to the peak, then the curve's drop.
const fade = (a: number) => (Math.abs(a) <= ALPHA_PEAK ? 1 : mfNorm(a));
// rear: never below 85% of peak grip unless the handbrake is held
const rearSide = cfg.sideFriction * (handbrake ? driftSide : Math.max(0.85, fade(alphaRear)));
const frontSide = cfg.sideFriction * Math.max(0.7, fade(alphaFront));   // front may fade more: understeer
```
This keeps a **rear grip floor**: without the handbrake the rear keeps at least 85% of its grip (the curve itself reaches 0.85 at about 15°), so it never fully lets go.

### 5.4 Steering limiter (what makes GTA feel "on rails")
Limit the steer angle so the front slip angle stays near peak (about 7°):
```ts
// ideal steer for the current yaw + velocity, plus the max useful slip angle
const vLong = Math.max(1, Math.abs(this.speed));
const ackermann = Math.atan(wheelbase * maxLatAccel / (vLong * vLong));   // maxLatAccel ≈ 9–11 m/s²
const limit = Math.min(cfg.maxSteer, ackermann + 0.12 /* ≈7° slip */ + Math.abs(alphaFrontNow) * 0.5);
target = THREE.MathUtils.clamp(target, -limit, limit);
```
Also add **counter-steer assist**: if the rear is sliding (`|α_rear| > 6°`) and the player isn't steering, auto-steer the front toward the travel direction by `k·α_rear` (k ≈ 0.6). GTA does this implicitly, and it removes most spins.

### 5.5 ESC-like yaw control (replace the symmetric yaw assist)
```ts
const err = av.y - desired;                          // desired = bicycle-model yaw rate, already computed
const over = Math.sign(err) === Math.sign(av.y) && Math.abs(av.y) > Math.abs(desired);
const k = over ? cfg.escGain /* 4–6 */ : cfg.yawAssist /* 0.5–1 */;
torque = -err * iy * k * dt;
// plus, when over-rotating hard (|err| > 0.4 rad/s): brake the outer front wheel
if (over && Math.abs(err) > 0.4) this.ctrl.setWheelBrake(outerFront, cfg.brakeForce * 0.3);
```
- Disable ESC while the handbrake is held and for **0.4 s after release**, so deliberate handbrake turns still work. Then fade it back in over 0.5 s.
- **Lateral velocity damping**, the "arcade grip" fallback used by Sergey Makeev and Space Dust: if `|α_rear| > 15°` and no handbrake, remove 2 to 4%/step of lateral velocity at the CoM with an impulse along the right vector. Cheap and very effective.

### 5.6 Handbrake: the only "slide" button
- While held, set rear `sideFriction ×= 0.35` and rear `frictionSlip ×= 0.6`, and turn ESC and TC off. Keep the existing drift controller only for this case.
- On release, **ramp** rear side friction from 0.35 back to 1 over 0.25 to 0.35 s (a smoothstep), not instantly. An instant restore causes a "grip snap" that flicks the car.
- Remove the throttle-only "linked" entry by default. Offer it as **Settings → Driving style: Grip (default) / Drift**. In Drift mode, use the current values (`driftSideFriction`, linked drifts, weaker ESC).

### 5.7 Speed-dependent side stiffness
Raise lateral stiffness slightly with speed so high-speed lane changes don't wobble:
`side = base × lerp(1.0, 1.15, clamp((v − 15) / 25, 0, 1))`. The combination with downforce makes highways feel planted, and the circle cap still limits total grip.

### 5.8 Surfaces and weather
Multiply `frictionSlip` by the surface D factor from §1: wet roads 0.82 (and 0.7 in monsoon puddles), dirt and grass 0.6, ice 0.1 (easter egg only). Lower the ESC threshold in the wet so it still feels safe.

### 5.9 Air and landing
- **In-flight stabilisation**: with < 2 wheels in contact for > 0.15 s, apply torque toward level pitch and roll (`k ≈ 2 rad/s²`). Players can still flip with stunt input. ArcadeCarPhysics and Tork both do this.
- **Landing**: clamp the yaw rate change on the first contact frame, so a wheel touching first doesn't spin the car.

### 5.10 Bikes (`bikeLogic.ts` already does braking)
- Lean angle from physics: `lean = atan(v² / (r·g))`, with `r = wheelbase / tan(steer)`. Limit it to 45 to 50°. Steering rate limit is higher at low speed and lower at high speed.
- Lateral grip: same friction-circle budget as braking (`BIKE_MU`). Above the lean limit, scale lateral force down instead of sliding. Reserve slides for the rear brake and handbrake (already done).
- Wheelie: throttle torque about the rear axle versus gravity torque. Auto-cut throttle at a pitch of 75° ("wheelie control" assist, toggleable).

---

## 6. Test plan (definition of done)
- Unit tests (`tests/gripLogic.test.ts`): `mfNorm()` peaks at 1.0 at 8° and decreases beyond it; the rear factor never drops below 0.85 without the handbrake. The steering limiter returns a smaller angle at higher speed. The TC scale stays in [floor, 1]. ESC gain is asymmetric.
- Scenario checks (`?scenario=drive-test&debug=1`), with telemetry on the debug overlay (|α_front|, |α_rear|, sat per wheel, ESC/TC activity):
  1. Full-throttle 90° turn at 60 km/h in the RWD muscle car: max |α_rear| < 8°, no spin.
  2. Slalom at 80 km/h: yaw-rate overshoot < 25%.
  3. Brake from 120 km/h while turning: car stays within 10° of heading.
  4. Handbrake turn at 50 km/h: rotates ≥ 90°, then recovers by itself within 1.5 s of release.
  5. Compare before and after with playtest screenshots and skid-mark lengths. Skid marks should only appear on handbrake and hard braking.
