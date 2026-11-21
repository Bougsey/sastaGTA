import { policeCarFor } from '../vehicles/liveries';
import * as THREE from 'three';
import type { GameContext } from '../core/GameContext';
import { G, groups } from '../core/Physics';
import type { Vehicle } from '../vehicles/Vehicle';
import { nearestNode } from '../world/CityGen';
import { obstacleAhead, speedTo, steerTo } from './aiDriving';
import { noteSighting, ON_FOOT, policeBudget, recognizes, searchRadius, swapBonus, updateWanted } from './wanted';
import { heliAutopilot } from '../vehicles/heliLogic';
import { onSpikeStrip, pickRoadblock, spikeStripFor } from './roadblock';
import { copCanSee } from './searchLogic';
import { boatAutopilot, distToLand, inSea } from '../world/harborLogic';
import { blockStillUseful, interceptNode } from './intercept';

/** a patrol boat that comes after you on the water (2 stars and up) */
interface BoatUnit {
  v: Vehicle;
  fireCd: number;
  los: boolean;
  losTimer: number;
}
/** beyond this far from any land, cars and officers on shore can't keep track of you */
const OFFSHORE = 50;

interface PoliceAI {
  target: number;
  prev: number;
  deployed: boolean;
  officersOut: number;
  stuck: number;
  reverse: number;
  losTimer: number;
  sees: boolean;
  fireCd: number;
  idle: number;
  obstacle: number;
  scan: number;
  /** current search point around the last known position */
  sx: number;
  sz: number;
  /** interceptor role: tries to get ahead of the player and block an intersection */
  cut: boolean;
  /** intersection it's heading for / holding (-1 = none) */
  icNode: number;
  icTimer: number;
  /** seconds spent holding a block */
  blockT: number;
}

interface Roadblock {
  cars: Vehicle[];
  x: number;
  z: number;
  age: number;
  deployed: boolean;
  /** closest the player has come (to detect "driven past") */
  minDist: number;
  /** spike strip across the approach road */
  spike: { x: number; z: number; yaw: number; mesh: THREE.Mesh };
}

const _v = new THREE.Vector3();
const _m = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _qq = new THREE.Quaternion();
const Y_UP = new THREE.Vector3(0, 1, 0);
/** police helicopter cruise height above the ground (m) */
const HELI_ALT = 38;
/** how fast the searchlight spot can slew across the ground (m/s): fast cars can outrun it */
const SPOT_SPEED = 17;
/** spot radius on the ground (m) */
const SPOT_R = 9;

interface HeliUnit {
  v: Vehicle;
  /** searchlight spot on the ground */
  spotX: number;
  spotZ: number;
  /** the spot is on the player right now */
  onTarget: boolean;
  /** search point while the player is lost */
  sx: number;
  sz: number;
  fireCd: number;
  losTimer: number;
  los: boolean;
  /** leaving (stars dropped): fly off and despawn */
  leaving: boolean;
  /** cruise altitude (clears the local skyline) */
  alt: number;
  altTimer: number;
}

/** Spawns and drives police cars, deploys officers, and owns wanted-level decay. */
export class Police {
  readonly cars: Vehicle[] = [];
  readonly roadblocks: Roadblock[] = [];
  private spawnTimer = 0;
  private roadblockTimer = 6;
  seen = false;
  /** seconds since anyone saw the player (police "know" where you are for a short grace) */
  sinceSeen = 0;
  /** police helicopter (4 stars and up) */
  heli: HeliUnit | null = null;
  /** seconds a unit has had line of sight without recognising the player's new ride */
  private watch = 0;
  private lastLook = ON_FOOT;
  private swapUsed = false;
  private heliTimer = 0;
  private cutWarned = false;
  /** harbor patrol boat (only while you're on the water) */
  boat: BoatUnit | null = null;
  private boatTimer = 0;
  // searchlight visuals (created once; hidden while there's no helicopter)
  private beam: THREE.Mesh;
  private spot: THREE.Mesh;
  private beamMat: THREE.MeshBasicMaterial;
  private spotMat: THREE.MeshBasicMaterial;
  private spotTex: THREE.CanvasTexture;
  // spike strip visuals: a studded belt (unit length across the road, scaled per strip)
  private spikeGeo = new THREE.BoxGeometry(1, 0.08, 0.35);
  private spikeMat = new THREE.MeshStandardMaterial({ color: 0x2a2c30, roughness: 0.5, metalness: 0.6, emissive: 0x2a2400, emissiveIntensity: 0.4 });

  constructor(private ctx: GameContext) {
    this.beamMat = new THREE.MeshBasicMaterial({ color: 0xfff6d8, transparent: true, opacity: 0.08, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.FrontSide }); // FrontSide: invisible from inside the cone
    // unit cone: apex at y=1, base (radius 1) at y=0
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 1, 1, 24, 1, true).translate(0, 0.5, 0), this.beamMat);
    this.beam.frustumCulled = false;
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, 'rgba(255,250,230,1)');
    grd.addColorStop(0.6, 'rgba(255,250,230,0.55)');
    grd.addColorStop(1, 'rgba(255,250,230,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 64, 64);
    this.spotTex = new THREE.CanvasTexture(c);
    this.spotMat = new THREE.MeshBasicMaterial({ map: this.spotTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.5 });
    this.spot = new THREE.Mesh(new THREE.CircleGeometry(1, 32).rotateX(-Math.PI / 2), this.spotMat);
    this.beam.visible = this.spot.visible = false;
    ctx.scene.add(this.beam, this.spot);
  }

  /** What the player looks like to the police right now: their car's id, or on foot. */
  private get look(): number {
    const p = this.ctx.player;
    return p.inVehicle && p.vehicle ? p.vehicle.id : ON_FOOT;
  }

  private ai(v: Vehicle): PoliceAI {
    return v.ai as PoliceAI;
  }

  update(dt: number): void {
    const ctx = this.ctx;
    const L = ctx.layout;
    const stars = ctx.wanted.stars;
    const budget = policeBudget(ctx.debug.noPolice ? 0 : stars);
    const player = ctx.player;
    const pl = player.position;
    const hidden = ctx.interiors.inside || player.mode === 'dead';
    if (stars === 0) this.cutWarned = false;

    // Remove destroyed/stolen/far cars
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const v = this.cars[i];
      const d = v.position.distanceTo(pl);
      if (v.exploded || v.driver !== 'police') {
        this.cars.splice(i, 1);
        continue;
      }
      const ai = this.ai(v);
      if (stars === 0) ai.idle += dt;
      if (d > 220 || (stars === 0 && ai.idle > 25 && d > 60) || this.cars.length > budget.cars + 1 && d > 90) {
        this.cars.splice(i, 1);
        ctx.vehicles.remove(v);
      }
    }

    // Spawn up to budget, on a road node out of sight-ish
    this.spawnTimer -= dt;
    if (this.cars.length < budget.cars && this.spawnTimer <= 0 && !hidden) {
      this.spawnTimer = 2.5;
      // reinforcements come in around where you were last seen, not where you are now
      const w = ctx.wanted;
      const fresh = this.sinceSeen < 2;
      const cx = fresh ? pl.x : w.lkpX, cz = fresh ? pl.z : w.lkpZ;
      const candidates = L.nodes
        .map((n, idx) => ({ idx, d: Math.hypot(n.x - pl.x, n.z - pl.z), c: Math.hypot(n.x - cx, n.z - cz) }))
        .filter((c) => c.d > 75 && c.d < 160 && c.c < 150)
        .sort(() => Math.random() - 0.5);
      for (const c of candidates) {
        const nd = L.nodes[c.idx];
        if (ctx.vehicles.list.some((o) => Math.hypot(o.position.x - nd.x, o.position.z - nd.z) < 10)) continue;
        const toward = nd.neighbors.reduce((best, n) => {
          const a = L.nodes[n], b = L.nodes[best];
          return Math.hypot(a.x - cx, a.z - cz) < Math.hypot(b.x - cx, b.z - cz) ? n : best;
        }, nd.neighbors[0]);
        const tn = L.nodes[toward];
        const v = ctx.vehicles.spawn(policeCarFor(ctx.theme.id), nd.x, nd.z, Math.atan2(tn.x - nd.x, tn.z - nd.z));
        v.driver = 'police';
        v.sirenOn = true;
        // every second unit (and the third) plays interceptor instead of tailing you
        const cut = this.cars.length % 2 === 1;
        const ai: PoliceAI = { target: toward, prev: c.idx, deployed: false, officersOut: 0, stuck: 0, reverse: 0, losTimer: 0, sees: false, fireCd: 2, idle: 0, obstacle: Infinity, scan: 0, sx: cx, sz: cz, cut, icNode: -1, icTimer: 0, blockT: 0 };
        v.ai = ai;
        this.cars.push(v);
        break;
      }
    }

    // Drive. Units report raw line of sight; whether they *recognise* the player is decided below.
    let rawSeen = false;
    let rawDist = Infinity;
    const recent = this.sinceSeen < 0.5; // recognised them a moment ago: keep chasing/shooting
    for (const v of this.cars) {
      const ai = this.ai(v);
      v.sirenOn = stars > 0;
      const d = v.position.distanceTo(pl);
      // line of sight
      ai.losTimer -= dt;
      if (ai.losTimer <= 0) {
        ai.losTimer = 0.3;
        _v.set(pl.x - v.currPos.x, pl.y + 1.2 - (v.currPos.y + 0.8), pl.z - v.currPos.z);
        const len = _v.length();
        _v.divideScalar(len);
        const hit = ctx.physics.castRay(v.currPos.x, v.currPos.y + 0.8, v.currPos.z, _v.x, _v.y, _v.z, len, groups(G.ALL, G.STATIC), undefined, v.body);
        // searching (lost you): only what's in the cone ahead of the car, or right up close
        ai.sees = !hidden && hit < 0 && copCanSee(pl.x - v.currPos.x, pl.z - v.currPos.z, v.yaw, !recent);
      }
      if (ai.sees && stars > 0) {
        rawSeen = true;
        rawDist = Math.min(rawDist, d);
      }

      if (stars === 0 || hidden) {
        // cruise back to patrol: stop where you are
        speedTo(v, 0);
        v.controls.steer = 0;
        continue;
      }
      if (ai.deployed) {
        speedTo(v, 0);
        // officers return to the car if the player drives off
        if (d > 60) ai.deployed = false;
        continue;
      }
      this.chase(v, ai, dt, d);

      // Deploy officers when close and the player is on foot
      const officers = ctx.peds.copCount;
      if (d < 24 && !player.inVehicle && officers < budget.officers && Math.abs(v.speed) < 6) {
        ai.deployed = true;
        for (const side of [1, -1]) {
          if (ctx.peds.copCount >= budget.officers) break;
          _m.set(side * (v.cfg.halfExtents[0] + 0.7), 0, 0.3).applyQuaternion(v.currQuat).add(v.currPos);
          ctx.peds.spawnCop(_m.x, _m.z);
          ai.officersOut++;
        }
      }

      // Drive-by fire at higher wanted levels
      ai.fireCd -= dt;
      if (budget.driveBy && ai.sees && recent && d < 35 && ai.fireCd <= 0) {
        ai.fireCd = 1.4 + Math.random();
        _m.set(v.cfg.halfExtents[0] + 0.2, 0.6, 0.4).applyQuaternion(v.currQuat).add(v.currPos);
        ctx.combat.npcShoot(_m, budget.accuracy * 0.7, 8, 'pistol', v);
      }
    }

    this.updateRoadblocks(dt, budget.roadblocks, stars, !!hidden);
    for (const rb of this.roadblocks) {
      if (!rb.deployed || rb.minDist >= 60) continue;
      rawSeen = true;
      rawDist = Math.min(rawDist, Math.hypot(rb.x - pl.x, rb.z - pl.z));
    }
    if (ctx.peds.copsSeePlayer) {
      rawSeen = true;
      for (const p of ctx.peds.peds) {
        if (p.active && p.role === 'cop' && p.state !== 'dead') rawDist = Math.min(rawDist, Math.hypot(p.x - pl.x, p.z - pl.z));
      }
    }
    // far out on the water the shore units lose you; only the boat and the helicopter can follow
    const harbor = ctx.city.harbor;
    if (pl.z > harbor.wallZ && distToLand(harbor, pl.x, pl.z) > OFFSHORE) {
      rawSeen = false;
      rawDist = Infinity;
    }
    const boatDist = this.updateBoat(dt, stars, !!hidden, budget.accuracy);
    if (boatDist < Infinity) {
      rawSeen = true;
      rawDist = Math.min(rawDist, boatDist);
    }
    const heliSees = this.updateHeli(dt, budget.heli && stars > 0 && !hidden, stars, !!hidden);

    // Recognition: units with eyes on the player only count it if they recognise the ride
    // (the car they last saw you in). The helicopter's spotlight tracks you regardless.
    const w = ctx.wanted;
    const look = this.look;
    if (rawSeen && rawDist < 45) this.watch += dt;
    else this.watch = 0;
    const recognised = rawSeen && recognizes(w.knownLook, look, rawDist, this.watch);
    this.seen = (recognised || heliSees) && !hidden && stars > 0;
    if (this.seen) {
      this.sinceSeen = 0;
      noteSighting(w, pl.x, pl.z);
      w.knownLook = look;
      this.swapUsed = false;
    } else {
      this.sinceSeen += dt;
      // switched cars (or got out) while nobody was watching: they keep hunting the old ride
      // (once per sighting: getting out and into another car is one swap, not two)
      if (look !== this.lastLook && stars > 0 && this.sinceSeen > 0.5 && w.knownLook !== look && !this.swapUsed) {
        this.swapUsed = true;
        w.unseenTime += swapBonus(stars);
        ctx.hud.toast(look === ON_FOOT ? 'Out of the car unseen. They\'re still looking for it' : 'New ride, unseen. Cops are still hunting your old one', 'info');
      }
    }
    this.lastLook = look;
    const dl = Math.hypot(pl.x - ctx.wanted.lkpX, pl.z - ctx.wanted.lkpZ);
    const changed = updateWanted(ctx.wanted, dt, this.seen, dl);
    if (changed) ctx.bus.emit('wantedChanged', { stars: ctx.wanted.stars });
  }

  /** Intersections other interceptors are already heading for. */
  private takenNodes(self: PoliceAI): number[] {
    const out: number[] = [];
    for (const c of this.cars) {
      const a = c.ai as PoliceAI | null;
      if (a && a !== self && a.icNode >= 0) out.push(a.icNode);
    }
    // intersections with a roadblock on them are already shut
    const L = this.ctx.layout;
    for (const rb of this.roadblocks) {
      for (let i = 0; i < L.nodes.length; i++) if (Math.hypot(L.nodes[i].x - rb.x, L.nodes[i].z - rb.z) < 20) out.push(i);
    }
    return out;
  }

  /**
   * Interceptor units: while the player is seen speeding along in a car, race (by the cross
   * streets) to an intersection ahead of them and stop in it. Returns true if this unit is
   * busy intercepting this tick (it set its own controls).
   */
  private intercept(v: Vehicle, ai: PoliceAI, dt: number, dist: number): boolean {
    const ctx = this.ctx;
    const L = ctx.layout;
    const player = ctx.player;
    const pv = player.inVehicle ? player.vehicle : null;
    const fresh = this.sinceSeen < 1.5;
    if (!ai.cut || !pv || pv.cfg.heli || pv.cfg.boat || !fresh || ctx.debug.noIntercept) {
      ai.icNode = -1;
      return false;
    }
    const lv = pv.body.linvel();
    const pl = player.position;
    // (re)plan once a second
    ai.icTimer -= dt;
    if (ai.icTimer <= 0) {
      ai.icTimer = 1;
      if (ai.icNode >= 0 && !blockStillUseful(L.nodes[ai.icNode], pl.x, pl.z, lv.x, lv.z)) {
        ai.icNode = -1;
        ai.blockT = 0;
      }
      if (ai.icNode < 0 && dist > 35) {
        ai.icNode = interceptNode(L.nodes, pl.x, pl.z, lv.x, lv.z, v.currPos.x, v.currPos.z, 24, this.takenNodes(ai));
        if (ai.icNode >= 0) {
          ai.blockT = 0;
          // first time it happens in a chase, tell the player what's going on
          if (!this.cutWarned) {
            this.cutWarned = true;
            ctx.hud.toast('Cops are trying to cut you off ahead!', 'warn');
          }
        }
      }
    }
    if (ai.icNode < 0) return false;
    const node = L.nodes[ai.icNode];
    const dn = Math.hypot(node.x - v.currPos.x, node.z - v.currPos.z);
    if (dn < 18) {
      // in the junction: pull onto the player's actual line (their lane), stop across it, wait
      const ps = Math.hypot(lv.x, lv.z);
      let bx = node.x, bz = node.z;
      if (ps > 3) {
        const dx = lv.x / ps, dz = lv.z / ps;
        const along = (node.x - pl.x) * dx + (node.z - pl.z) * dz;
        bx = pl.x + dx * along;
        bz = pl.z + dz * along;
      }
      const db = Math.hypot(bx - v.currPos.x, bz - v.currPos.z);
      if (db > 1.2 && ai.blockT === 0) {
        steerTo(v, bx, bz, 2.6);
        speedTo(v, Math.min(8, db * 1.5));
        return true;
      }
      ai.blockT += dt;
      speedTo(v, 0);
      v.controls.steer = 0;
      if (ai.blockT > 9) {
        ai.icNode = -1;
        ai.blockT = 0;
      }
      return true;
    }
    // drive there through the street grid
    const nd = L.nodes[ai.target];
    if (Math.hypot(nd.x - v.currPos.x, nd.z - v.currPos.z) < 9) {
      const options = nd.neighbors.filter((n) => n !== ai.prev || nd.neighbors.length === 1);
      let best = options[0];
      let bd = Infinity;
      for (const n of options) {
        const c = L.nodes[n];
        const dd = n === ai.icNode ? -1 : Math.hypot(c.x - node.x, c.z - node.z);
        if (dd < bd) { bd = dd; best = n; }
      }
      ai.prev = ai.target;
      ai.target = best;
    }
    const t = L.nodes[ai.target];
    const err = Math.abs(steerTo(v, t.x, t.z, 2.6));
    // flat out, but slow for corners and brake into the junction itself
    let desired = 30 - Math.min(14, err * 22);
    if (ai.target === ai.icNode) desired = Math.min(desired, Math.max(4, dn * 0.9));
    ai.scan -= dt;
    if (ai.scan <= 0) {
      ai.scan = 0.15;
      ai.obstacle = obstacleAhead(ctx, v, 4 + Math.abs(v.speed) * 0.8);
    }
    if (ai.obstacle < Infinity) desired = Math.min(desired, Math.max(0, (ai.obstacle - 2) * 0.9));
    speedTo(v, desired);
    return true;
  }

  /** The player takes a stopped cruiser: whoever is still inside gets out to fight. */
  stealCar(v: Vehicle): void {
    const ai = v.ai as PoliceAI | null;
    const occupied = !ai || !ai.deployed;
    const i = this.cars.indexOf(v);
    if (i >= 0) this.cars.splice(i, 1);
    for (const rb of this.roadblocks) {
      const k = rb.cars.indexOf(v);
      if (k >= 0) rb.cars.splice(k, 1);
    }
    v.driver = 'none';
    v.ai = null;
    v.sirenOn = false;
    v.controls.handbrake = false;
    if (occupied) {
      _m.set(-(v.cfg.halfExtents[0] + 0.9), 0, 0.3).applyQuaternion(v.currQuat).add(v.currPos);
      this.ctx.peds.spawnCop(_m.x, _m.z);
    }
  }

  /** Parked cruisers across the road ahead of a fleeing driver (3 stars and up). */
  private updateRoadblocks(dt: number, max: number, stars: number, hidden: boolean): void {
    const ctx = this.ctx;
    const player = ctx.player;
    const pl = player.position;
    for (let i = this.roadblocks.length - 1; i >= 0; i--) {
      const rb = this.roadblocks[i];
      rb.age += dt;
      const d = Math.hypot(rb.x - pl.x, rb.z - pl.z);
      rb.minDist = Math.min(rb.minDist, d);
      const passed = rb.minDist < 40 && d > rb.minDist + 60;
      const alive = rb.cars.filter((c) => !c.exploded && c.driver === 'police');
      if (stars === 0 || hidden || d > 200 || passed || rb.age > 75 || alive.length === 0) {
        for (const c of alive) if (c.position.distanceTo(pl) > 50 || stars === 0) ctx.vehicles.remove(c);
        ctx.scene.remove(rb.spike.mesh);
        this.roadblocks.splice(i, 1);
        continue;
      }
      // spike strip: bursts the tyres of anything (but police) that drives over it
      const half = ctx.layout.roadWidth / 2 - 0.5;
      for (const v of ctx.vehicles.list) {
        if (v.flat || v.driver === 'police' || v.cfg.heli || v.exploded) continue;
        if (Math.abs(v.speed) > 2 && onSpikeStrip(v.position.x, v.position.z, rb.spike, half)) {
          v.puncture();
          if (v.driver === 'player') ctx.hud.toast('Spike strip! Tyres burst. Get them fixed at a Spray & Go', 'warn');
        }
      }
      for (const c of alive) {
        c.sirenOn = true;
        c.controls.throttle = 0;
        c.controls.steer = 0;
        c.controls.brake = 0;
        c.controls.handbrake = true;
      }
      // officers step out behind the cars when the player is closing in
      if (!rb.deployed && d < 45) {
        rb.deployed = true;
        for (const c of alive) {
          if (ctx.peds.copCount >= policeBudget(stars).officers + 2) break;
          _m.set(0, 0, -3.2).applyQuaternion(c.currQuat).add(c.currPos);
          ctx.peds.spawnCop(_m.x, _m.z);
        }
      }
    }

    this.roadblockTimer -= dt;
    if (this.roadblocks.length >= max || this.roadblockTimer > 0 || hidden || player.mode !== 'driving' || !player.vehicle) return;
    this.roadblockTimer = 1; // retry soon if nothing fits right now
    const lv = player.vehicle.body.linvel();
    const spot = pickRoadblock(ctx.layout.nodes, pl.x, pl.z, lv.x, lv.z);
    if (!spot) return;
    if (this.roadblocks.some((r) => Math.hypot(r.x - spot.x, r.z - spot.z) < 30)) return;
    if (ctx.vehicles.list.some((o) => Math.hypot(o.position.x - spot.x, o.position.z - spot.z) < 9)) return;
    this.roadblockTimer = 14;
    // two cruisers nose-to-nose across the road, leaving no clean gap
    const across = spot.roadYaw + Math.PI / 2;
    const ax = Math.sin(across), az = Math.cos(across);
    const cars: Vehicle[] = [];
    for (const side of [-1, 1]) {
      const x = spot.x + ax * side * 2.6, z = spot.z + az * side * 2.6;
      const v = ctx.vehicles.spawn(policeCarFor(ctx.theme.id), x, z, across + (side > 0 ? 0.25 : Math.PI - 0.25));
      v.driver = 'police';
      v.sirenOn = true;
      cars.push(v);
    }
    const st = spikeStripFor(spot);
    const mesh = new THREE.Mesh(this.spikeGeo, this.spikeMat);
    mesh.position.set(st.x, 0.04, st.z);
    mesh.rotation.y = st.yaw;
    mesh.scale.x = ctx.layout.roadWidth - 1;
    ctx.scene.add(mesh);
    this.roadblocks.push({ cars, x: spot.x, z: spot.z, age: 0, deployed: false, minDist: Infinity, spike: { ...st, mesh } });
    ctx.hud.toast('Roadblock ahead!', 'warn');
  }

  private chase(v: Vehicle, ai: PoliceAI, dt: number, dist: number): void {
    const ctx = this.ctx;
    const L = ctx.layout;
    const player = ctx.player;
    const pl = player.position;
    if (ai.reverse > 0) {
      ai.reverse -= dt;
      v.controls.throttle = 0;
      v.controls.brake = 0.8;
      v.controls.steer = -0.7;
      v.controls.handbrake = false;
      return;
    }
    let tx: number, tz: number;
    let desired: number;
    if (this.intercept(v, ai, dt, dist)) return;
    if (dist < 45 && ai.sees && this.sinceSeen < 0.5) {
      // direct pursuit / ram
      tx = pl.x;
      tz = pl.z;
      // in a car: match the player's speed plus a bit, so they bump and box you in instead of
      // T-boning a stopped car at 100+ km/h (that alone could wreck you in seconds)
      const ps = player.vehicle ? Math.abs(player.vehicle.speed) : 0;
      desired = player.inVehicle ? Math.min(30, ps + (dist > 15 ? 12 : 5)) : Math.max(0, (dist - 10) * 0.8);
      // on the water: pull up on the quay instead of driving into the sea
      const wz = ctx.city.harbor.wallZ;
      if (pl.z > wz - 2) {
        tz = wz - 6;
        desired = Math.min(desired, Math.max(0, (Math.hypot(tx - v.currPos.x, tz - v.currPos.z) - 5) * 0.7));
      }
    } else {
      // Where do we think the player is? Their real position only while someone has eyes on
      // them (plus a 2 s grace); after that, random points around the last known position.
      let gx = pl.x, gz = pl.z;
      if (this.sinceSeen > 2) {
        const w = ctx.wanted;
        if (Math.hypot(ai.sx - v.currPos.x, ai.sz - v.currPos.z) < 14 || Math.hypot(ai.sx - w.lkpX, ai.sz - w.lkpZ) > searchRadius(ctx.wanted.stars)) {
          const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * searchRadius(ctx.wanted.stars);
          ai.sx = w.lkpX + Math.cos(a) * r;
          ai.sz = w.lkpZ + Math.sin(a) * r;
        }
        gx = ai.sx;
        gz = ai.sz;
      }
      // graph navigation: head to the neighbor node closest to the goal
      const nd = L.nodes[ai.target];
      if (Math.hypot(nd.x - v.currPos.x, nd.z - v.currPos.z) < 9) {
        const near = nearestNode(L, gx, gz);
        const options = nd.neighbors.filter((n) => n !== ai.prev || nd.neighbors.length === 1);
        let best = options[0];
        let bd = Infinity;
        for (const n of options) {
          const c = L.nodes[n];
          const dd = n === near ? -1 : Math.hypot(c.x - gx, c.z - gz);
          if (dd < bd) { bd = dd; best = n; }
        }
        ai.prev = ai.target;
        ai.target = best;
      }
      const t = L.nodes[ai.target];
      tx = t.x;
      tz = t.z;
      const err = Math.abs(steerTo(v, tx, tz));
      desired = (this.sinceSeen > 2 ? 17 : 26) - Math.min(12, err * 20);
    }
    const err = Math.abs(steerTo(v, tx, tz, 2.6));
    if (err > 0.9 && Math.abs(v.speed) > 12) desired = Math.min(desired, 12);
    ai.scan -= dt;
    if (ai.scan <= 0) {
      ai.scan = 0.15;
      ai.obstacle = obstacleAhead(ctx, v, 4 + Math.abs(v.speed) * 0.8);
    }
    // don't brake for the player's car when ramming
    if (ai.obstacle < Infinity && !(player.inVehicle && dist < 15)) desired = Math.min(desired, Math.max(0, (ai.obstacle - 2) * 0.9));
    speedTo(v, desired);
    if (desired > 3 && Math.abs(v.speed) < 0.5) {
      ai.stuck += dt;
      if (ai.stuck > 2.5) {
        ai.reverse = 1.3;
        ai.stuck = 0;
      }
    } else ai.stuck = 0;
  }

  /**
   * Police helicopter: keeps a searchlight on the player while it can, otherwise sweeps
   * around the last known position. Fast cars and cover (roofs, interiors) shake it off.
   * Returns true if the spotlight is on the player this tick.
   */
  private updateHeli(dt: number, wanted: boolean, stars: number, hidden: boolean): boolean {
    const ctx = this.ctx;
    const pl = ctx.player.position;
    let h = this.heli;
    if (h && (h.v.exploded || h.v.driver !== 'police' || !ctx.vehicles.list.includes(h.v))) {
      this.heli = h = null; // shot down or gone
      this.heliTimer = 25; // a while before another one shows up
    }
    this.heliTimer -= dt;
    if (!h) {
      if (!wanted || this.heliTimer > 0) return false;
      // arrive from a distance, already airborne
      const a = Math.random() * Math.PI * 2;
      const x = pl.x + Math.cos(a) * 160, z = pl.z + Math.sin(a) * 160;
      const v = ctx.vehicles.spawn('policeHeli', x, z, Math.atan2(pl.x - x, pl.z - z));
      // arrive high (above the tallest towers) and come down to cruise height
      let top = HELI_ALT;
      for (const l of ctx.layout.lots) top = Math.max(top, l.h + 25);
      v.placeAt(x, top, z, Math.atan2(pl.x - x, pl.z - z));
      v.heliState.yaw = Math.atan2(pl.x - x, pl.z - z);
      v.driver = 'police';
      v.rotor = 1;
      v.sirenOn = true;
      h = this.heli = { v, spotX: ctx.wanted.lkpX, spotZ: ctx.wanted.lkpZ, onTarget: false, sx: ctx.wanted.lkpX, sz: ctx.wanted.lkpZ, fireCd: 3, losTimer: 0, los: false, leaving: false, alt: HELI_ALT, altTimer: 0 };
      ctx.hud.toast('Police helicopter inbound!', 'warn');
    }
    const v = h.v;
    h.leaving = !wanted;
    if (h.leaving) {
      // fly away from the player and despawn out of sight
      _a.set(v.position.x - pl.x, 0, v.position.z - pl.z).normalize().multiplyScalar(400).add(pl);
      heliAutopilot(v.position.x, v.position.y, v.position.z, v.heliState.yaw, _a.x, HELI_ALT + 20, _a.z, v.controls);
      h.onTarget = false;
      if (v.position.distanceTo(pl) > 260) {
        ctx.vehicles.remove(v);
        this.heli = null;
      }
      return false;
    }
    // line of sight from the helicopter to the player (rooftops / interiors block it)
    h.losTimer -= dt;
    if (h.losTimer <= 0) {
      h.losTimer = 0.25;
      _v.set(pl.x - v.currPos.x, pl.y + 1 - v.currPos.y, pl.z - v.currPos.z);
      const len = _v.length();
      _v.divideScalar(len);
      const hit = ctx.physics.castRay(v.currPos.x, v.currPos.y - 1.2, v.currPos.z, _v.x, _v.y, _v.z, len, groups(G.ALL, G.STATIC), undefined, v.body);
      h.los = !hidden && hit < 0 && len < 120;
    }
    // the spot chases the player while it's on them; otherwise it sweeps the search area
    const onPlayer = Math.hypot(h.spotX - pl.x, h.spotZ - pl.z) < SPOT_R;
    h.onTarget = onPlayer && h.los;
    let tx: number, tz: number;
    if (h.onTarget || this.sinceSeen < 1.5) {
      tx = pl.x;
      tz = pl.z;
    } else {
      const w = ctx.wanted;
      if (Math.hypot(h.sx - h.spotX, h.sz - h.spotZ) < 4) {
        const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * searchRadius(stars);
        h.sx = w.lkpX + Math.cos(a) * r;
        h.sz = w.lkpZ + Math.sin(a) * r;
      }
      tx = h.sx;
      tz = h.sz;
    }
    const dx = tx - h.spotX, dz = tz - h.spotZ;
    const dd = Math.hypot(dx, dz);
    const step = Math.min(dd, SPOT_SPEED * dt);
    if (dd > 1e-3) {
      h.spotX += (dx / dd) * step;
      h.spotZ += (dz / dd) * step;
    }
    // hold position a little behind the spot so the beam slants (looks better, harder to hide from)
    // fly above the skyline around here (downtown towers are tall)
    h.altTimer -= dt;
    if (h.altTimer <= 0) {
      h.altTimer = 0.5;
      // clear everything near the helicopter and along the way to the spot (look-ahead)
      h.alt = HELI_ALT;
      const ax = v.position.x, az = v.position.z;
      const bx = ax + (h.spotX - ax) * 0.5, bz = az + (h.spotZ - az) * 0.5;
      for (const l of ctx.layout.lots) {
        const near = (x: number, z: number) => Math.abs(l.x - x) < l.w / 2 + 35 && Math.abs(l.z - z) < l.d / 2 + 35;
        if (near(ax, az) || near(bx, bz) || near(h.spotX, h.spotZ)) h.alt = Math.max(h.alt, l.h + 20);
      }
    }
    heliAutopilot(v.position.x, v.position.y, v.position.z, v.heliState.yaw, h.spotX, h.alt, h.spotZ - 6, v.controls);
    // gunner at 5 stars
    h.fireCd -= dt;
    if (stars >= 5 && h.onTarget && h.fireCd <= 0) {
      h.fireCd = 1.8 + Math.random() * 1.5;
      _m.set(0.9, -0.6, 0.8).applyQuaternion(v.currQuat).add(v.currPos);
      ctx.combat.npcShoot(_m, 0.12, 10, 'rifle', v);
    }
    return h.onTarget;
  }

  /**
   * Harbor patrol: a police launch that hunts you while you're on the water (2★+), rams,
   * and has an officer shooting from it at 3★+. It leaves when you're ashore or clean.
   * Returns the distance to the player if it has eyes on them, else Infinity.
   */
  private updateBoat(dt: number, stars: number, hidden: boolean, accuracy: number): number {
    const ctx = this.ctx;
    const h = ctx.city.harbor;
    const pl = ctx.player.position;
    let b = this.boat;
    if (b && (b.v.exploded || b.v.driver !== 'police' || !ctx.vehicles.list.includes(b.v))) {
      this.boat = b = null; // sunk, stolen or gone
      this.boatTimer = 20;
    }
    this.boatTimer -= dt;
    const want = stars >= 2 && !hidden && pl.z > h.wallZ && !ctx.debug.noPolice;
    if (!b) {
      if (!want || this.boatTimer > 0) return Infinity;
      for (let k = 0; k < 10 && !b; k++) {
        const a = Math.random() * Math.PI * 2;
        const x = THREE.MathUtils.clamp(pl.x + Math.cos(a) * 110, h.minX + 20, h.maxX - 20);
        const z = THREE.MathUtils.clamp(pl.z + Math.sin(a) * 110, h.wallZ + 15, h.maxZ - 20);
        if (!inSea(h, x, z) || distToLand(h, x, z) < 8) continue;
        const v = ctx.vehicles.spawn('policeBoat', x, z, Math.atan2(pl.x - x, pl.z - z));
        v.driver = 'police';
        v.sirenOn = true;
        b = this.boat = { v, fireCd: 3, los: false, losTimer: 0 };
        ctx.hud.toast('Harbor patrol is after you!', 'warn');
      }
      this.boatTimer = 3;
      if (!b) return Infinity;
    }
    const v = b.v;
    const d = v.position.distanceTo(pl);
    v.sirenOn = stars > 0;
    if (!want) {
      // head back out and disappear once far enough away
      boatAutopilot(v.position.x, v.position.z, v.boatState.yaw, v.position.x, h.maxZ - 10, v.controls);
      v.controls.throttle *= 0.6;
      if (d > 200 || (stars === 0 && d > 110)) {
        ctx.vehicles.remove(v);
        this.boat = null;
      }
      return Infinity;
    }
    // aim a little ahead of where the player is heading
    let tx = pl.x, tz = pl.z;
    const pv = ctx.player.inVehicle ? ctx.player.vehicle : null;
    if (pv) {
      const lv = pv.body.linvel();
      tx += lv.x * 0.7;
      tz += lv.z * 0.7;
    }
    // ashore (on a pier/the island): wait just off the edge
    if (!inSea(h, pl.x, pl.z)) tz = Math.max(tz, h.wallZ + 6);
    boatAutopilot(v.position.x, v.position.z, v.boatState.yaw, tx, tz, v.controls);
    // don't ram at full speed: match the player's speed plus a bit
    const ps = pv ? Math.abs(pv.speed) : 0;
    if (Math.abs(v.speed) > ps + 10 && d < 30) v.controls.throttle = 0;
    // line of sight (the island / lighthouse can hide you)
    b.losTimer -= dt;
    if (b.losTimer <= 0) {
      b.losTimer = 0.3;
      _v.set(pl.x - v.currPos.x, pl.y + 1 - (v.currPos.y + 1.2), pl.z - v.currPos.z);
      const len = _v.length();
      _v.divideScalar(len);
      const hit = ctx.physics.castRay(v.currPos.x, v.currPos.y + 1.2, v.currPos.z, _v.x, _v.y, _v.z, len, groups(G.ALL, G.STATIC), undefined, v.body);
      b.los = hit < 0 && len < 75;
    }
    b.fireCd -= dt;
    if (stars >= 3 && b.los && d < 40 && b.fireCd <= 0) {
      b.fireCd = 1.5 + Math.random();
      _m.set(0.9, 1.3, 0.4).applyQuaternion(v.currQuat).add(v.currPos);
      ctx.combat.npcShoot(_m, accuracy * 0.75, 8, 'pistol', v);
    }
    return b.los ? d : Infinity;
  }

  /** Render: searchlight beam + ground spot (visual only). */
  render(): void {
    const h = this.heli;
    const show = !!h && !h.leaving && !h.v.exploded;
    this.beam.visible = this.spot.visible = show;
    if (!h || !show) return;
    const night = this.ctx.env.night;
    const ground = h.onTarget ? Math.max(0, this.ctx.player.position.y) : 0;
    h.v.parts.root.getWorldPosition(_a);
    _a.y -= 0.6;
    _b.set(h.spotX, ground + 0.06, h.spotZ);
    const len = _a.distanceTo(_b);
    this.beam.position.copy(_b);
    this.beam.scale.set(SPOT_R * 0.6, len, SPOT_R * 0.6);
    _v.subVectors(_a, _b).normalize();
    this.beam.quaternion.copy(_qq.setFromUnitVectors(Y_UP, _v));
    this.beamMat.opacity = 0.015 + 0.07 * night;
    this.spot.position.copy(_b);
    this.spot.scale.setScalar(SPOT_R);
    this.spotMat.opacity = (0.15 + 0.6 * night) * (h.onTarget ? 1.2 : 1);
  }

  dispose(): void {
    for (const rb of this.roadblocks) this.ctx.scene.remove(rb.spike.mesh);
    this.cars.length = 0;
    this.roadblocks.length = 0;
    this.ctx.scene.remove(this.beam, this.spot);
    this.beam.geometry.dispose();
    this.spot.geometry.dispose();
    this.beamMat.dispose();
    this.spotMat.dispose();
    this.spikeGeo.dispose();
    this.spikeMat.dispose();
    this.spotTex.dispose();
  }
}
