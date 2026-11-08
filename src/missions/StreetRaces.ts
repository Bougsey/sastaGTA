import * as THREE from 'three';
import type { GameContext } from '../core/GameContext';
import type { Vehicle } from '../vehicles/Vehicle';
import { obstacleAhead, speedTo, steerTo } from '../ai/aiDriving';
import type { Blip } from './MissionManager';
import {
  abortReason, buildRaceRoute, CHECKPOINT_RADIUS, cornerSpeed, countdownGo, countdownLabel, createProgress, formatRaceTime, ordinal, passCheckpoint, pickRaceStarts,
  positionOf, racePrize, raceXp, remainingDistance, rubberBand, turnAngle, type RaceRoute, type RacerProgress, type RankEntry,
} from './raceLogic';

/** rival line-up: fast configs, distinct colours, names for the result toast */
const RIVALS: { cfg: string; color: number; name: string }[] = [
  { cfg: 'sports', color: 0x22d3c5, name: 'Teal Viper' },
  { cfg: 'super', color: 0xf2f2f2, name: 'Ghost' },
  { cfg: 'muscle', color: 0xff7a1a, name: 'Big Rico' },
];
const START_RADIUS = 7;
const CHECKPOINTS = 8;
/** rivals cut corners a little: they count a checkpoint from a bit further out */
const RIVAL_CP_RADIUS = 16;
/** give up a race that drags on this long (s) */
const MAX_RACE_TIME = 300;
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();
const _d = new THREE.Vector3();
const _zero = new THREE.Matrix4().makeScale(0, 0, 0);

interface Rival {
  v: Vehicle;
  name: string;
  prog: RacerProgress;
  /** index into route.path of the node being driven to */
  pathIdx: number;
  /** lateral offset from the road centre (m, + = right) */
  lane: number;
  /** extra sidestep around something in the way */
  dodge: number;
  dodgeT: number;
  skill: number;
  scan: number;
  obstacle: number;
  stuck: number;
  reverse: number;
  /** seconds without reaching a new node (recovery teleport when out of sight) */
  noProg: number;
}

type Phase = 'idle' | 'countdown' | 'racing';

/**
 * Street races: teal/checkered beacons at a few junctions. Drive into one and press F to race
 * three AI rivals over a checkpoint route (3-2-1-GO, live position, GPS to the next checkpoint,
 * cash + XP by finishing position). Logic is pure in `raceLogic.ts`.
 */
export class StreetRaces {
  /** road-graph nodes with a race start */
  readonly starts: number[];
  readonly blips: Blip[];
  readonly targetBlip: Blip = { x: 0, z: 0, color: '#2ee6c8', active: false };
  /** HUD prompt ("" = none) */
  prompt = '';
  phase: Phase = 'idle';
  route: RaceRoute | null = null;
  readonly player: RacerProgress = createProgress();
  readonly rivals: Rival[] = [];
  /** race clock (s since GO) */
  raceTime = 0;
  /** player's current position (1-based) */
  position = 1;
  /** stats for the debug overlay */
  races = 0;
  wins = 0;
  private countT = 0;
  private outOfCar = 0;
  private seed = 1;
  private leftovers: { v: Vehicle; t: number }[] = [];
  private entries: RankEntry[] = [];
  private wp: { x: number; z: number } | null = null;
  private time = 0;
  // world markers
  private beamGeo: THREE.CylinderGeometry;
  private bandGeo: THREE.CylinderGeometry;
  private ringGeo: THREE.RingGeometry;
  private beamMat: THREE.MeshBasicMaterial;
  private bandMat: THREE.MeshBasicMaterial;
  private ringMat: THREE.MeshBasicMaterial;
  private checker: THREE.CanvasTexture;
  private startBeams: THREE.InstancedMesh;
  private startBands: THREE.InstancedMesh;
  private cpBeam: THREE.Mesh;
  private cpRing: THREE.Mesh;
  private cpBand: THREE.Mesh;
  // HUD
  private panel: HTMLDivElement;
  private panelPos: HTMLDivElement;
  private panelInfo: HTMLDivElement;
  private count: HTMLDivElement;
  private lastPanel = -1;
  private lastCount = '';

  constructor(private ctx: GameContext) {
    const L = ctx.layout;
    const avoid: { x: number; z: number }[] = [
      ...ctx.missions.defs.map((d) => d.giver),
      ...ctx.respray.blips,
      ...ctx.helipads.blips,
      { x: L.spawn.x, z: L.spawn.z },
    ];
    if (ctx.garage.spot) avoid.push(ctx.garage.spot);
    this.starts = pickRaceStarts(L.nodes, avoid, 4, 11);
    this.blips = this.starts.map((i) => ({ x: L.nodes[i].x, z: L.nodes[i].z, color: '#2ee6c8', active: true }));

    // markers: a teal beam (fades upward, like the job beacons) with a checkered band at its foot
    this.beamGeo = new THREE.CylinderGeometry(1, 1, 1, 24, 1, true);
    this.beamGeo.translate(0, 0.5, 0);
    const pos = this.beamGeo.getAttribute('position');
    const col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) col.fill((1 - pos.getY(i)) ** 1.6, i * 3, i * 3 + 3);
    this.beamGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.bandGeo = new THREE.CylinderGeometry(1, 1, 1, 32, 1, true);
    this.bandGeo.translate(0, 0.5, 0);
    this.ringGeo = new THREE.RingGeometry(0.85, 1, 40);
    this.ringGeo.rotateX(-Math.PI / 2);
    const cv = document.createElement('canvas');
    cv.width = 128;
    cv.height = 16;
    const g = cv.getContext('2d')!;
    for (let x = 0; x < 16; x++) for (let y = 0; y < 2; y++) {
      g.fillStyle = (x + y) % 2 ? '#111' : '#fff';
      g.fillRect(x * 8, y * 8, 8, 8);
    }
    this.checker = new THREE.CanvasTexture(cv);
    this.checker.wrapS = THREE.RepeatWrapping;
    this.checker.repeat.set(3, 1);
    this.checker.colorSpace = THREE.SRGBColorSpace;
    this.beamMat = new THREE.MeshBasicMaterial({ color: 0x2ee6c8, vertexColors: true, transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false });
    this.bandMat = new THREE.MeshBasicMaterial({ map: this.checker, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false, fog: false });
    this.ringMat = new THREE.MeshBasicMaterial({ color: 0x2ee6c8, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false });

    this.startBeams = new THREE.InstancedMesh(this.beamGeo, this.beamMat, Math.max(1, this.starts.length));
    this.startBands = new THREE.InstancedMesh(this.bandGeo, this.bandMat, Math.max(1, this.starts.length));
    for (const m of [this.startBeams, this.startBands]) {
      for (let i = 0; i < m.count; i++) m.setMatrixAt(i, _zero);
      m.frustumCulled = false;
      m.renderOrder = 5;
      ctx.scene.add(m);
    }
    this.cpBeam = new THREE.Mesh(this.beamGeo, this.beamMat);
    this.cpRing = new THREE.Mesh(this.ringGeo, this.ringMat);
    this.cpBand = new THREE.Mesh(this.bandGeo, this.bandMat);
    for (const m of [this.cpBeam, this.cpRing, this.cpBand]) {
      m.renderOrder = 5;
      m.visible = false;
      ctx.scene.add(m);
    }

    // HUD: reuses the job panel / result banner styles
    const root = ctx.hud.root;
    this.panel = document.createElement('div');
    this.panel.className = 'hud-mission hud-race';
    this.panel.style.borderLeftColor = '#2ee6c8';
    this.panel.innerHTML = '<div class="title" style="color:#2ee6c8">Street race</div><div class="obj"></div><div class="timer"></div>';
    this.panelPos = this.panel.querySelector('.obj')!;
    this.panelInfo = this.panel.querySelector('.timer')!;
    this.panelInfo.style.fontSize = '20px';
    root.appendChild(this.panel);
    this.count = document.createElement('div');
    this.count.className = 'hud-mission-result pass hud-race-count';
    this.count.style.color = '#2ee6c8';
    this.count.style.fontSize = '96px';
    root.appendChild(this.count);
  }

  get active(): boolean {
    return this.phase !== 'idle';
  }

  /** Fixed step. Runs before Player.update so F on a start spot doesn't also exit the car. */
  update(dt: number): void {
    const ctx = this.ctx;
    this.cleanup(dt);
    this.prompt = '';
    if (this.phase === 'idle') {
      this.checkStart();
      return;
    }
    const p = ctx.player;
    const pv = p.inVehicle && p.mode === 'driving' ? p.vehicle : null;
    this.outOfCar = pv ? 0 : this.outOfCar + dt;
    const why = abortReason({ outOfCar: this.outOfCar, stars: ctx.wanted.stars, dead: p.mode === 'dead', missionActive: ctx.missions.active })
      ?? (this.raceTime > MAX_RACE_TIME ? 'Out of time' : null);
    if (why) {
      this.end(false, why);
      return;
    }
    if (!pv && this.outOfCar > 0.5) this.prompt = `Get back in a car! Race forfeits in ${Math.ceil(10 - this.outOfCar)} s`;

    if (this.phase === 'countdown') {
      this.countT += dt;
      // hold everyone on the grid: rivals on the handbrake, the player's car pinned in place
      for (const r of this.rivals) {
        r.v.controls.throttle = 0;
        r.v.controls.brake = 1;
        r.v.controls.handbrake = true;
      }
      if (pv) {
        const lv = pv.body.linvel();
        pv.body.setLinvel({ x: 0, y: Math.min(0, lv.y), z: 0 }, true);
        pv.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      }
      const c = countdownLabel(this.countT);
      if (c !== this.lastCountTick) {
        this.lastCountTick = c;
        if (c) ctx.audio.click();
      }
      if (countdownGo(this.countT)) {
        this.phase = 'racing';
        this.raceTime = 0;
        ctx.audio.hitmarker();
      }
      return;
    }

    // racing
    this.raceTime += dt;
    this.countT += dt;
    const route = this.route!;
    if (pv) {
      const r = passCheckpoint(this.player, route, pv.position.x, pv.position.z, this.raceTime);
      if (r === 'finished') {
        this.computePositions();
        this.end(true, '');
        return;
      }
      if (r === 'checkpoint') {
        ctx.audio.pickup('coin');
        this.aimWaypoint();
      }
    }
    // switch the GPS to the next checkpoint a little early (MapView clears a waypoint it reaches)
    const cp = route.checkpoints[this.player.cp];
    const pp = pv ? pv.position : p.position;
    if (cp && this.wp && Math.hypot(cp.x - pp.x, cp.z - pp.z) < 20) {
      const nx = route.checkpoints[this.player.cp + 1];
      if (nx) this.setWp(nx.x, nx.z);
      else this.clearWp();
    }
    const playerLeft = remainingDistance(this.player, route, pp.x, pp.z);
    for (let i = this.rivals.length - 1; i >= 0; i--) {
      const rv = this.rivals[i];
      const v = rv.v;
      if (rv.prog.dnf) continue;
      if (v.exploded || v.driver !== 'racer' || !ctx.vehicles.list.includes(v)) {
        rv.prog.dnf = true;
        continue;
      }
      if (rv.prog.finished) {
        speedTo(v, 0);
        v.controls.steer = 0;
        continue;
      }
      const res = passCheckpoint(rv.prog, route, v.position.x, v.position.z, this.raceTime, RIVAL_CP_RADIUS);
      if (res === 'finished') {
        if (!this.rivals.some((o) => o !== rv && o.prog.finished)) ctx.hud.toast(`${rv.name} crossed the line first!`, 'warn');
        continue;
      }
      const gap = playerLeft - remainingDistance(rv.prog, route, v.position.x, v.position.z);
      this.drive(rv, dt, rubberBand(gap));
    }
    this.computePositions();
  }

  private lastCountTick = '';

  private computePositions(): void {
    const route = this.route;
    if (!route) return;
    const e = this.entries;
    const p = this.ctx.player;
    const pp = p.inVehicle && p.vehicle ? p.vehicle.position : p.position;
    e.length = this.rivals.length + 1;
    e[0] = e[0] ?? { progress: this.player, remaining: 0 };
    e[0].progress = this.player;
    e[0].remaining = remainingDistance(this.player, route, pp.x, pp.z);
    for (let i = 0; i < this.rivals.length; i++) {
      const r = this.rivals[i];
      const en = e[i + 1] ?? (e[i + 1] = { progress: r.prog, remaining: 0 });
      en.progress = r.prog;
      en.remaining = remainingDistance(r.prog, route, r.v.position.x, r.v.position.z);
    }
    this.position = positionOf(e, 0);
  }

  private checkStart(): void {
    const ctx = this.ctx;
    const p = ctx.player;
    if (ctx.missions.active || ctx.missions.prompt || ctx.interiors.inside) return;
    if (p.mode !== 'driving' && p.mode !== 'onFoot') return;
    const pos = p.inVehicle && p.vehicle ? p.vehicle.position : p.position;
    const L = ctx.layout;
    let here = -1;
    for (const s of this.starts) {
      const n = L.nodes[s];
      if ((n.x - pos.x) ** 2 + (n.z - pos.z) ** 2 < START_RADIUS * START_RADIUS) { here = s; break; }
    }
    if (here < 0) return;
    const v = p.mode === 'driving' ? p.vehicle : null;
    if (!v || v.cfg.heli || v.cfg.boat) {
      this.prompt = 'Street race: bring a car or bike';
      return;
    }
    if (ctx.wanted.stars > 0) {
      this.prompt = 'Street race: lose the cops first';
      return;
    }
    this.prompt = `<kbd>F</kbd> Start street race &middot; 1st $${racePrize(1)}`;
    if (ctx.input.consume('interact')) this.start(here);
  }

  /** Debug: race from the start spot nearest the player (must be in a car). */
  debugStart(): void {
    const ctx = this.ctx;
    const p = ctx.player;
    if (this.active) this.end(false, 'Restarted');
    const v = p.mode === 'driving' ? p.vehicle : null;
    if (!v || v.cfg.heli || v.cfg.boat) {
      ctx.hud.toast('Get in a car or bike first', 'warn');
      return;
    }
    let best = this.starts[0], bd = Infinity;
    for (const s of this.starts) {
      const n = ctx.layout.nodes[s];
      const d = Math.hypot(n.x - v.position.x, n.z - v.position.z);
      if (d < bd) { bd = d; best = s; }
    }
    if (best !== undefined) this.start(best);
  }

  /** Debug: abandon the current race. */
  debugAbort(): void {
    if (this.active) this.end(false, 'Race abandoned');
  }

  start(node: number): void {
    const ctx = this.ctx;
    const pv = ctx.player.vehicle;
    if (!pv || this.active) return;
    const L = ctx.layout;
    this.route = buildRaceRoute(L.nodes, node, CHECKPOINTS, this.seed++ * 7919 + node);
    const route = this.route;
    const a = L.nodes[route.path[0]], b = L.nodes[route.path[1]];
    const dl = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const dx = (b.x - a.x) / dl, dz = (b.z - a.z) / dl;
    // right-hand vector for travel direction (dx, dz)
    const rx = -dz, rz = dx;
    const yaw = Math.atan2(dx, dz);
    // 2×2 grid just past the junction: player front-right, rivals front-left and the row behind
    const slots = [
      { along: 11, side: 3.2 },
      { along: 11, side: -3.2 },
      { along: 19, side: 3.2 },
      { along: 19, side: -3.2 },
    ];
    const place = (k: number) => {
      const s = slots[k];
      let along = s.along;
      for (let tries = 0; tries < 4; tries++) {
        const x = a.x + dx * along + rx * s.side, z = a.z + dz * along + rz * s.side;
        if (!ctx.vehicles.list.some((o) => o !== pv && Math.hypot(o.position.x - x, o.position.z - z) < 3.6)) return { x, z };
        along += 8;
      }
      return { x: a.x + dx * along + rx * s.side, z: a.z + dz * along + rz * s.side };
    };
    const ps = place(0);
    pv.placeAt(ps.x, 1.2, ps.z, yaw);
    this.rivals.length = 0;
    for (let i = 0; i < RIVALS.length; i++) {
      const def = RIVALS[i];
      const s = place(i + 1);
      const v = ctx.vehicles.spawn(def.cfg, s.x, s.z, yaw, def.color);
      v.driver = 'racer';
      this.rivals.push({
        v, name: def.name, prog: createProgress(), pathIdx: 1, lane: 1 + i * 1.2, dodge: 0, dodgeT: 0,
        skill: 0.95 + i * 0.025, scan: 0, obstacle: Infinity, stuck: 0, reverse: 0, noProg: 0,
      });
    }
    Object.assign(this.player, createProgress());
    this.phase = 'countdown';
    this.countT = 0;
    this.raceTime = 0;
    this.outOfCar = 0;
    this.position = RIVALS.length + 1;
    this.lastCountTick = '';
    this.races++;
    this.aimWaypoint();
    ctx.hud.toast(`Street race: ${route.checkpoints.length} checkpoints, follow the teal beacons`, 'info');
  }

  private aimWaypoint(): void {
    const cp = this.route?.checkpoints[this.player.cp];
    if (cp) this.setWp(cp.x, cp.z);
  }

  private setWp(x: number, z: number): void {
    this.ctx.map.setWaypoint(x, z);
    this.wp = this.ctx.map.waypoint;
  }

  private clearWp(): void {
    if (this.wp && this.ctx.map.waypoint === this.wp) this.ctx.map.clear();
    this.wp = null;
  }

  private end(finished: boolean, reason: string): void {
    const ctx = this.ctx;
    const ms = ctx.missions;
    if (finished) {
      const pos = this.position;
      const prize = racePrize(pos);
      ctx.player.money += prize;
      ctx.bus.emit('xp', { amount: raceXp(pos), label: 'Race' });
      if (pos === 1) this.wins++;
      ms.resultText = `${pos === 1 ? 'YOU WIN!' : `${ordinal(pos).toUpperCase()} PLACE`}<small>${formatRaceTime(this.player.finishTime)}${prize ? ` &middot; +$${prize}` : ''}</small>`;
      ms.resultPassed = pos <= 3;
      ms.resultTimer = 4;
      if (prize) ctx.audio.pickup('cash');
    } else {
      ms.resultText = `RACE OVER<small>${reason}</small>`;
      ms.resultPassed = false;
      ms.resultTimer = 3;
    }
    for (const r of this.rivals) this.leftovers.push({ v: r.v, t: 0 });
    this.rivals.length = 0;
    this.phase = 'idle';
    this.route = null;
    this.clearWp();
  }

  /** Rivals that are done: pull over, vanish once out of sight. */
  private cleanup(dt: number): void {
    const ctx = this.ctx;
    for (let i = this.leftovers.length - 1; i >= 0; i--) {
      const l = this.leftovers[i];
      l.t += dt;
      const v = l.v;
      if (v.driver !== 'racer' || !ctx.vehicles.list.includes(v)) {
        this.leftovers.splice(i, 1);
        continue;
      }
      if (v.exploded) {
        // wrecks are left for VehicleManager's wreck cleanup
        v.driver = 'none';
        this.leftovers.splice(i, 1);
        continue;
      }
      speedTo(v, 0);
      v.controls.steer = 0;
      const d = v.position.distanceTo(ctx.player.position);
      if ((l.t > 3 && (d > 70 || !this.inView(v.position))) || l.t > 45) {
        this.leftovers.splice(i, 1);
        ctx.vehicles.remove(v);
      }
    }
  }

  private inView(p: THREE.Vector3): boolean {
    const cam = this.ctx.camera;
    cam.getWorldDirection(_d);
    _p.subVectors(p, cam.position);
    return _p.dot(_d) > 0;
  }

  /** Route driving: aim through the path nodes, brake for corners, dodge traffic, back out when stuck. */
  private drive(r: Rival, dt: number, band: number): void {
    const ctx = this.ctx;
    const L = ctx.layout;
    const route = this.route!;
    const v = r.v;
    const path = route.path;
    let t = L.nodes[path[r.pathIdx]];
    let dist = Math.hypot(t.x - v.currPos.x, t.z - v.currPos.z);
    let turn = turnAngle(L.nodes, path, r.pathIdx);
    if (dist < (turn > 0.1 ? 9 : 18) && r.pathIdx < path.length - 1) {
      r.pathIdx++;
      r.noProg = 0;
      t = L.nodes[path[r.pathIdx]];
      dist = Math.hypot(t.x - v.currPos.x, t.z - v.currPos.z);
      turn = turnAngle(L.nodes, path, r.pathIdx);
    }
    r.noProg += dt;
    const from = L.nodes[path[r.pathIdx - 1]];
    if (r.reverse > 0) {
      r.reverse -= dt;
      steerTo(v, t.x, t.z, 3);
      if (v.speed > -0.5) v.controls.steer = -v.controls.steer;
      v.controls.throttle = 0;
      v.controls.brake = 0.8;
      v.controls.handbrake = false;
      return;
    }
    // stuck for ages (wedged, flipped, lost): pop back onto the route once nobody's looking
    if (r.noProg > 14 && v.position.distanceTo(ctx.player.position) > 35 && !this.inView(v.position)) {
      r.noProg = 0;
      v.placeAt(from.x, 1.2, from.z, Math.atan2(t.x - from.x, t.z - from.z));
      return;
    }
    // aim at the node, offset into this rival's line (relative to the road we're on)
    const ex = t.x - from.x, ez = t.z - from.z;
    const el = Math.hypot(ex, ez) || 1;
    const lat = r.lane + r.dodge;
    const err = Math.abs(steerTo(v, t.x - (ez / el) * lat, t.z + (ex / el) * lat, 2.2));
    const cruise = Math.min(v.cfg.maxSpeed * 0.85, 40) * r.skill * band;
    let desired = cornerSpeed(cruise, turn, dist - 6);
    desired -= Math.min(desired * 0.5, err * 12);
    r.scan -= dt;
    if (r.scan <= 0) {
      r.scan = 0.15;
      r.obstacle = obstacleAhead(ctx, v, 6 + Math.abs(v.speed) * 0.8);
      if (r.obstacle < Infinity && r.dodge === 0) {
        // sidestep toward the centre line or the curb, whichever side has more room
        r.dodge = lat > 2 ? -3 : 3;
        r.dodgeT = 1.6;
      }
    }
    if (r.dodge !== 0) {
      r.dodgeT -= dt;
      if (r.dodgeT <= 0) r.dodge = 0;
    }
    const wanted = desired;
    if (r.obstacle < Infinity) desired = Math.min(desired, r.obstacle < 6 ? Math.max(0, (r.obstacle - 2.5) * 0.8) : Math.max(6, r.obstacle * 1.1));
    speedTo(v, desired);
    if (Math.abs(v.speed) < 0.8 && wanted > 3) {
      r.stuck += dt;
      if (r.stuck > 2.5) {
        r.stuck = 0;
        r.reverse = 1.8;
      }
    } else r.stuck = 0;
  }

  /** Render-side: start beacons, next checkpoint, blips, HUD panel + countdown. */
  render(dt: number): void {
    this.time += dt;
    const L = this.ctx.layout;
    const pulse = 1 + Math.sin(this.time * 3) * 0.06;
    const idle = this.phase === 'idle';
    for (let i = 0; i < this.starts.length; i++) {
      const n = L.nodes[this.starts[i]];
      if (idle) {
        _p.set(n.x, 0.02, n.z);
        _s.set(START_RADIUS * 0.5 * pulse, 7, START_RADIUS * 0.5 * pulse);
        this.startBeams.setMatrixAt(i, _m.compose(_p, _q, _s));
        _s.set(START_RADIUS * 0.5, 0.7, START_RADIUS * 0.5);
        this.startBands.setMatrixAt(i, _m.compose(_p, _q, _s));
      } else {
        this.startBeams.setMatrixAt(i, _zero);
        this.startBands.setMatrixAt(i, _zero);
      }
      this.blips[i].active = idle;
    }
    this.startBeams.instanceMatrix.needsUpdate = true;
    this.startBands.instanceMatrix.needsUpdate = true;
    this.beamMat.opacity = 0.26 + Math.sin(this.time * 2.2) * 0.06;
    this.checker.offset.x = (this.time * 0.15) % 1;

    const route = this.route;
    const cp = route && !this.player.finished ? route.checkpoints[this.player.cp] : null;
    const isFinish = !!route && this.player.cp === route.checkpoints.length - 1;
    this.cpBeam.visible = this.cpRing.visible = !!cp;
    this.cpBand.visible = !!cp && isFinish;
    this.targetBlip.active = !!cp;
    if (cp) {
      const r = CHECKPOINT_RADIUS;
      this.cpBeam.position.set(cp.x, 0.02, cp.z);
      this.cpBeam.scale.set(r * 0.3, 30, r * 0.3);
      this.cpRing.position.set(cp.x, 0.06, cp.z);
      this.cpRing.scale.setScalar(r * pulse);
      this.cpBand.position.set(cp.x, 0.02, cp.z);
      this.cpBand.scale.set(r * 0.6, 1.4, r * 0.6);
      this.targetBlip.x = cp.x;
      this.targetBlip.z = cp.z;
    }

    // HUD
    // rebuild the text only when something shown changes (position, checkpoint, tenths)
    const key = route ? this.position * 1e7 + this.player.cp * 1e5 + Math.floor((this.phase === 'racing' ? this.raceTime : 0) * 10) : -1;
    if (key !== this.lastPanel) {
      this.lastPanel = key;
      if (route) {
        const n = route.checkpoints.length;
        this.panelPos.textContent = `${ordinal(this.position)} / ${this.rivals.length + 1}`;
        this.panelInfo.innerHTML = `CP ${Math.min(this.player.cp + 1, n)}/${n} &middot; ${formatRaceTime(this.phase === 'racing' ? this.raceTime : 0)}`;
      }
      this.panel.classList.toggle('show', !!route);
    }
    const c = route ? countdownLabel(this.countT) : '';
    if (c !== this.lastCount) {
      this.lastCount = c;
      if (c) this.count.textContent = c;
      this.count.classList.toggle('show', !!c);
    }
  }

  dispose(): void {
    const ctx = this.ctx;
    ctx.scene.remove(this.startBeams, this.startBands, this.cpBeam, this.cpRing, this.cpBand);
    this.startBeams.dispose();
    this.startBands.dispose();
    this.beamGeo.dispose();
    this.bandGeo.dispose();
    this.ringGeo.dispose();
    this.beamMat.dispose();
    this.bandMat.dispose();
    this.ringMat.dispose();
    this.checker.dispose();
    this.panel.remove();
    this.count.remove();
    this.rivals.length = 0;
    this.leftovers.length = 0;
  }
}
