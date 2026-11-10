import * as THREE from 'three';
import { XP } from '../progress/progressLogic';
import type { GameContext } from '../core/GameContext';
import {
  ARCS, arcFinishedBy, arcProgress, buildMissions, currentObjective, failMission, completeObjective, missionAvailable, missionEvent, missionPayout, objectiveText,
  startMission, tickMission, type MissionDef, type MissionRun, type MissionSnapshot,
} from './missionLogic';
import { districtNames } from '../world/themeHelpers';
import { tallestTower } from '../world/helipadLogic';

const GIVER_RADIUS = 3.2;
const GIVER_RADIUS_VEHICLE = 6;
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();
const _zero = new THREE.Matrix4().makeScale(0, 0, 0);

/** Minimap blip read by the HUD. */
export interface Blip {
  x: number;
  z: number;
  color: string;
  active: boolean;
}

/**
 * Jobs around the city: givers are glowing beacons. Stand in one and press F to start.
 * Objective logic is pure (`missionLogic.ts`); this class handles world markers, HUD text, rewards and events.
 */
export class MissionManager {
  readonly defs: MissionDef[];
  run: MissionRun | null = null;
  readonly completed = new Set<string>();
  /** prompt shown by the HUD when standing on a giver ("" = none) */
  prompt = '';
  /** id of the giver the player is standing on */
  private giverHere: MissionDef | null = null;
  /** seconds the result banner stays up */
  resultTimer = 0;
  resultText = '';
  resultPassed = false;
  readonly giverBlips: Blip[];
  readonly targetBlip: Blip = { x: 0, z: 0, color: '#ffd23e', active: false };
  private givers: THREE.InstancedMesh;
  private target: THREE.Mesh;
  private ring: THREE.Mesh;
  private beamGeo: THREE.CylinderGeometry;
  private ringGeo: THREE.RingGeometry;
  private giverMat: THREE.MeshBasicMaterial;
  private targetMat: THREE.MeshBasicMaterial;
  private ringMat: THREE.MeshBasicMaterial;
  private time = 0;
  private snap: MissionSnapshot = { x: 0, z: 0, inVehicle: false, stars: 0, dead: false };
  private offs: (() => void)[] = [];

  constructor(private ctx: GameContext) {
    const H = ctx.city.harbor;
    this.defs = buildMissions(ctx.layout, { piers: H.piers, island: H.island, tower: tallestTower(ctx.layout) }, districtNames(ctx.theme));
    this.giverBlips = this.defs.map((d) => ({ x: d.giver.x, z: d.giver.z, color: '#ffb02e', active: true }));

    this.beamGeo = new THREE.CylinderGeometry(1, 1, 1, 24, 1, true);
    this.beamGeo.translate(0, 0.5, 0);
    // fade to black (= transparent with additive blending) towards the top
    const pos = this.beamGeo.getAttribute('position');
    const col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) col.fill((1 - pos.getY(i)) ** 1.6, i * 3, i * 3 + 3);
    this.beamGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.ringGeo = new THREE.RingGeometry(0.82, 1, 40);
    this.ringGeo.rotateX(-Math.PI / 2);
    const beamMat = (color: number, opacity: number) =>
      new THREE.MeshBasicMaterial({ color, vertexColors: true, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false });
    this.giverMat = beamMat(0xff9a1e, 0.3);
    this.targetMat = beamMat(0xffc83e, 0.22);
    this.ringMat = new THREE.MeshBasicMaterial({ color: 0xffd23e, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false });

    this.givers = new THREE.InstancedMesh(this.beamGeo, this.giverMat, this.defs.length);
    this.givers.frustumCulled = false;
    this.givers.renderOrder = 5;
    ctx.scene.add(this.givers);
    this.target = new THREE.Mesh(this.beamGeo, this.targetMat);
    this.target.renderOrder = 5;
    this.target.visible = false;
    ctx.scene.add(this.target);
    this.ring = new THREE.Mesh(this.ringGeo, this.ringMat);
    this.ring.renderOrder = 5;
    this.ring.visible = false;
    ctx.scene.add(this.ring);

    this.offs.push(
      ctx.bus.on('explosion', (e) => {
        if (this.run && e.byPlayer) missionEvent(this.run, 'vehicleDestroyed');
      }),
      ctx.bus.on('pedKilled', (e) => {
        if (this.run && e.byPlayer) missionEvent(this.run, 'pedKilled');
      }),
      ctx.bus.on('stat', (e) => {
        if (this.run && e.id === 'bestDrift') missionEvent(this.run, 'drift', e.value ?? 0);
      }),
    );
  }

  get active(): boolean {
    return this.run?.status === 'active';
  }

  /** Fixed step. Must run before Player.update so F on a giver doesn't also enter/exit a car. */
  update(dt: number): void {
    const ctx = this.ctx;
    const p = ctx.player;
    const v = p.inVehicle ? p.vehicle : null;
    const pos = v ? v.position : p.position;
    const s = this.snap;
    s.x = pos.x;
    s.z = pos.z;
    s.inVehicle = !!v && p.mode === 'driving';
    s.y = pos.y;
    s.ride = !s.inVehicle || !v ? null : v.cfg.boat ? 'boat' : v.cfg.heli ? 'heli' : v.cfg.body.style === 'police' ? 'police' : v.cfg.bike ? 'bike' : 'car';
    s.stars = ctx.wanted.stars;
    s.dead = p.mode === 'dead';
    this.resultTimer = Math.max(0, this.resultTimer - dt);

    if (this.run && this.run.status === 'active') {
      const r = tickMission(this.run, dt, s);
      if (r === 'advanced') ctx.audio.click();
      if (r === 'passed') this.onPassed();
      else if (r === 'failed') this.onFailed();
    }

    // Givers: only while no mission is running
    this.giverHere = null;
    this.prompt = '';
    if (!this.active && !s.dead && !ctx.interiors.inside && (p.mode === 'onFoot' || p.mode === 'driving')) {
      const rad = s.inVehicle ? GIVER_RADIUS_VEHICLE : GIVER_RADIUS;
      for (const d of this.defs) {
        if (!missionAvailable(d, this.completed)) continue;
        if ((d.giver.x - s.x) ** 2 + (d.giver.z - s.z) ** 2 < rad * rad) {
          this.giverHere = d;
          break;
        }
      }
      if (this.giverHere) {
        const d = this.giverHere;
        this.prompt = `<kbd>F</kbd> Start job: ${d.title}${this.completed.has(d.id) ? ' (replay)' : ''} &middot; $${d.reward}`;
        if (ctx.input.consume('interact')) this.start(d.id);
      }
    }
  }

  start(id: string): boolean {
    const d = this.defs.find((m) => m.id === id);
    if (!d || this.active) return false;
    this.run = startMission(d);
    this.resultTimer = 0;
    this.ctx.hud.toast(`${d.title}: ${d.brief}`, 'info');
    this.ctx.audio.click();
    return true;
  }

  /** Debug: completes the current objective. */
  skipObjective(): void {
    if (!this.run || !this.active) return;
    if (completeObjective(this.run)) this.onPassed();
  }

  /** Debug / external: fails the current mission. */
  abort(reason = 'Job abandoned'): void {
    if (!this.run || !this.active) return;
    failMission(this.run, reason);
    this.onFailed();
  }

  private onPassed(): void {
    const run = this.run!;
    const pay = missionPayout(run);
    this.ctx.player.money += pay;
    const first = !this.completed.has(run.def.id);
    const before = this.defs.filter((d) => missionAvailable(d, this.completed)).map((d) => d.id);
    this.completed.add(run.def.id);
    if (first) {
      // arc finished: bonus; jobs it unlocked: say so
      const arc = arcFinishedBy(this.defs, this.completed, run.def.id);
      if (arc && arc.bonusMoney + arc.bonusXp > 0) {
        this.ctx.player.money += arc.bonusMoney;
        this.ctx.bus.emit('xp', { amount: arc.bonusXp, label: `${arc.name} complete` });
        this.ctx.hud.toast(`Story complete: ${arc.name}! Bonus $${arc.bonusMoney.toLocaleString()}`, 'info');
      }
      for (const d of this.defs) {
        if (!before.includes(d.id) && missionAvailable(d, this.completed)) this.ctx.hud.toast(`New job unlocked: ${d.title} (see Jobs in the pause menu)`, 'info');
      }
    }
    this.ctx.bus.emit('xp', { amount: XP.mission, label: 'Job complete' });
    this.ctx.bus.emit('stat', { id: 'missions' });
    this.resultText = `JOB COMPLETE<small>${run.def.title} &middot; +$${pay.toLocaleString()}</small>`;
    this.resultPassed = true;
    this.resultTimer = 4;
    this.ctx.audio.hitmarker();
    void this.ctx.ads.request('missionComplete');
  }

  private onFailed(): void {
    const run = this.run!;
    this.resultText = `JOB FAILED<small>${run.failReason}</small>`;
    this.resultPassed = false;
    this.resultTimer = 3.5;
  }

  /** HUD objective line ("" when idle). */
  get objective(): string {
    return this.run && this.active ? objectiveText(this.run) : '';
  }

  get timeLeft(): number {
    return this.run && this.active && this.run.def.timeLimit > 0 ? this.run.timeLeft : -1;
  }

  get title(): string {
    return this.run && this.active ? this.run.def.title : '';
  }

  /** Render-side: beacons + blips. */
  render(dt: number): void {
    this.time += dt;
    const pulse = 1 + Math.sin(this.time * 3) * 0.06;
    const showGivers = !this.active;
    for (let i = 0; i < this.defs.length; i++) {
      const g = this.defs[i].giver;
      const open = showGivers && missionAvailable(this.defs[i], this.completed);
      if (open) {
        _p.set(g.x, 0.02, g.z);
        _s.set(1.4 * pulse, 6, 1.4 * pulse);
        this.givers.setMatrixAt(i, _m.compose(_p, _q, _s));
      } else this.givers.setMatrixAt(i, _zero);
      this.giverBlips[i].active = open;
    }
    this.givers.instanceMatrix.needsUpdate = true;
    this.giverMat.opacity = 0.24 + Math.sin(this.time * 2.2) * 0.06;

    const o = this.run ? currentObjective(this.run) : null;
    const tgt = o?.kind === 'goTo' ? o : null;
    this.target.visible = this.ring.visible = !!tgt;
    this.targetBlip.active = !!tgt;
    if (tgt) {
      this.target.position.set(tgt.x, 0.02, tgt.z);
      this.target.scale.set(tgt.radius * 0.22, 30, tgt.radius * 0.22);
      this.ring.position.set(tgt.x, 0.06, tgt.z);
      this.ring.scale.setScalar(tgt.radius * pulse);
      this.targetBlip.x = tgt.x;
      this.targetBlip.z = tgt.z;
    }
  }

  /** Pause menu "Jobs" tab: every story arc, its jobs (done / open / locked), waypoint buttons. */
  renderInto(panel: HTMLElement): void {
    const c = this.completed;
    const title = (id: string) => this.defs.find((d) => d.id === id)?.title ?? id;
    const total = this.defs.length;
    panel.innerHTML = `<div class="jobs">
      <p class="jobs-sum">${c.size} / ${total} jobs done. Orange beacons in the world (and on the map) are jobs you can start.</p>
      ${ARCS.map((a) => {
        const { jobs, done } = arcProgress(this.defs, c, a.id);
        if (!jobs.length) return '';
        const bonus = a.bonusMoney ? ` &middot; finish it for a $${a.bonusMoney.toLocaleString()} bonus` : '';
        return `<section><h3>${a.name} <small>${done}/${jobs.length}</small></h3><p class="jobs-blurb">${a.blurb}${done < jobs.length ? bonus : ' &middot; complete!'}</p>
          ${jobs.map((d) => {
            const isDone = c.has(d.id);
            const open = missionAvailable(d, c);
            const state = isDone ? 'done' : open ? 'open' : 'locked';
            const note = isDone ? 'Done (replayable)' : open ? `$${d.reward.toLocaleString()}${d.timeLimit ? ` &middot; ${Math.round(d.timeLimit)} s limit` : ''}` : `Locked: finish ${d.requires.filter((r) => !c.has(r)).map(title).join(', ')}`;
            const btn = open ? `<button data-wp="${d.id}">${this.active && this.run?.def.id === d.id ? 'In progress' : 'Set waypoint'}</button>` : '';
            return `<div class="job ${state}"><div><b>${d.title}</b><small>${open || isDone ? d.brief : '???'}</small><em>${note}</em></div>${btn}</div>`;
          }).join('')}</section>`;
      }).join('')}
    </div>`;
    panel.querySelector('.jobs')!.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button');
      const d = b && this.defs.find((m) => m.id === b.dataset.wp);
      if (!b || !d) return;
      this.ctx.map.setWaypoint(d.giver.x, d.giver.z);
      b.textContent = 'Waypoint set ✓';
    });
  }

  /** Save support */
  serialize(): string[] {
    return [...this.completed];
  }
  load(ids: string[]): void {
    this.completed.clear();
    for (const id of ids) if (this.defs.some((d) => d.id === id)) this.completed.add(id);
    this.run = null;
  }

  dispose(): void {
    for (const o of this.offs) o();
    this.ctx.scene.remove(this.givers, this.target, this.ring);
    this.givers.dispose();
    this.beamGeo.dispose();
    this.ringGeo.dispose();
    this.giverMat.dispose();
    this.targetMat.dispose();
    this.ringMat.dispose();
  }
}
