import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { GameContext } from '../core/GameContext';
import { G, groups } from '../core/Physics';
import { addCrime, noteSighting } from '../ai/wanted';
import { CITIES, COUNTRIES, type CityId, type CountryId } from './theme';
import { cityFeatures, cityTitle } from './themeHelpers';
import { airportLayout, atOpenSea, ferryLayout, type AirportLayout, type FerryLayout } from './airportLogic';
import { WATER_Y } from './harborLogic';
import {
  advanceDay, AMNESTY_FINE, BOARD_MESSAGES, buyVisa, canBoard, completeTrip, createTravel, formatMoney, grantAllVisas, hasValidVisa,
  payAmnesty, routesFrom, smuggleTarget, validateTravel, visaDaysLeft, visaNeeded, VISA_DAYS, VISA_PRICE,
  type ArrivalKind, type Route, type TravelMode, type TravelState,
} from './travelLogic';
import { buildAirliner, buildFerry, runwayTexture, signTexture } from './travelMeshes';

const _v = new THREE.Vector3();
const _look = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();

const DESK_RADIUS = 2.6;
const SECURITY_RADIUS = 22;
/** livery colour per country (tail, engines, ferry stripe) */
const LIVERY: Record<CountryId, number> = { usa: 0x1f5fbf, india: 0xe07a1f };

type Desk = 'flight' | 'ferry' | 'consulate';

interface Cinematic {
  kind: 'flight' | 'ferry' | 'boat';
  to: CityId;
  /** seconds since it started (render time) */
  t: number;
  length: number;
  /** fade-out started (real time) */
  leaving: number;
}

/**
 * Travel between cities: the airport (terminal, runway, an airliner, check-in desk and a
 * consulate counter), the ferry terminal in coastal cities with a ferry, and sailing off
 * in your own boat (no papers). Booking plays a short skippable cinematic, then
 * `onDepart` (set by Game) saves and reloads into the destination city.
 * Rules live in travelLogic.ts (pure, tested).
 */
export class Travel {
  state: TravelState = createTravel();
  readonly airport: AirportLayout | null;
  readonly ferry: FerryLayout | null;
  readonly blips: { x: number; z: number; color: string; label: string }[] = [];
  /** HUD prompt (empty = none) */
  prompt = '';
  /** booking / consulate panel is open (the game is frozen) */
  menuOpen = false;
  /** called (outside the frame) when the trip starts loading the destination */
  onDepart: ((to: CityId, how: ArrivalKind) => void) | null = null;
  /** true while the take-off / sail-away cinematic plays */
  get cinematicActive(): boolean {
    return this.cine !== null;
  }

  private group = new THREE.Group();
  private disposables: { dispose(): void }[] = [];
  private colliders: RAPIER.Collider[] = [];
  private planeColliders: RAPIER.Collider[] = [];
  private shipColliders: RAPIER.Collider[] = [];
  private plane: THREE.Group | null = null;
  private ship: THREE.Group | null = null;
  private markerMats: THREE.MeshBasicMaterial[] = [];
  private desk: Desk | null = null;
  private lastTod = -1;
  private flagged = false;
  private time = 0;
  private cine: Cinematic | null = null;
  private pendingStart: { route: Route } | null = null;
  private pendingBoat: CityId | null = null;
  private panel: HTMLDivElement;
  private overlay: HTMLDivElement;
  private card: HTMLDivElement;
  private cardTimer = 0;

  constructor(private ctx: GameContext) {
    const L = ctx.layout;
    const f = cityFeatures(ctx.theme);
    this.airport = f.airport ? airportLayout(L) : null;
    this.ferry = f.ferry ? ferryLayout(L, ctx.city.harbor.piers) : null;
    this.group.name = 'travel';
    if (this.airport) this.buildAirport(this.airport);
    if (this.ferry) this.buildFerryTerminal(this.ferry);
    ctx.scene.add(this.group);

    this.panel = document.createElement('div');
    this.panel.className = 'travel-panel';
    this.panel.addEventListener('click', this.onPanelClick);
    this.overlay = document.createElement('div');
    this.overlay.className = 'travel-cine';
    this.overlay.innerHTML = '<i class="bar top"></i><i class="bar bottom"></i><div class="cap"></div><div class="skip">Space / F: skip</div>';
    this.card = document.createElement('div');
    this.card.className = 'travel-card';
    const root = ctx.hud.root.parentElement ?? document.body;
    root.append(this.panel, this.overlay, this.card);
  }

  // ------------------------------------------------------------------ build
  private collider(desc: RAPIER.ColliderDesc, list = this.colliders): void {
    list.push(this.ctx.physics.world.createCollider(desc.setCollisionGroups(groups(G.STATIC, G.ALL)).setFriction(0.9)));
  }

  private box(mat: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number, solid: boolean, cast = true): THREE.Mesh {
    const geo = this.unitBox();
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.scale.set(sx, sy, sz);
    m.castShadow = cast;
    m.receiveShadow = true;
    this.group.add(m);
    if (solid) this.collider(this.ctx.physics.R.ColliderDesc.cuboid(sx / 2, sy / 2, sz / 2).setTranslation(x, y, z));
    return m;
  }

  private _box: THREE.BoxGeometry | null = null;
  private unitBox(): THREE.BoxGeometry {
    if (!this._box) {
      this._box = new THREE.BoxGeometry(1, 1, 1);
      this.disposables.push(this._box);
    }
    return this._box;
  }

  private sign(title: string, sub: string, w: number, h: number, x: number, y: number, z: number, yaw: number): void {
    const tex = signTexture(title, sub);
    const mat = new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.55, roughness: 0.6 });
    const geo = new THREE.PlaneGeometry(w, h);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.y = yaw;
    this.group.add(m);
    this.disposables.push(tex, mat, geo);
  }

  /** Glowing check-in beacon: a ground ring and a soft light column. */
  private marker(x: number, z: number, color: number): void {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    const ringMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, depthWrite: false, toneMapped: false });
    const col = new THREE.CylinderGeometry(1.2, 1.2, 3.2, 20, 1, true);
    const ring = new THREE.RingGeometry(1.05, 1.4, 28).rotateX(-Math.PI / 2);
    const a = new THREE.Mesh(col, mat);
    a.position.set(x, 1.6, z);
    const b = new THREE.Mesh(ring, ringMat);
    b.position.set(x, 0.05, z);
    this.group.add(a, b);
    this.markerMats.push(mat, ringMat);
    this.disposables.push(mat, ringMat, col, ring);
  }

  private buildAirport(A: AirportLayout): void {
    const ctx = this.ctx;
    const R = ctx.physics.R;
    const country = ctx.theme.country;
    const concrete = new THREE.MeshStandardMaterial({ color: 0x9a9c9e, roughness: 0.92 });
    const wall = new THREE.MeshStandardMaterial({ color: 0xd9dcdf, roughness: 0.6 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x5f87a6, roughness: 0.1, metalness: 0.8, emissive: 0x1e2b38, emissiveIntensity: 0.5 });
    const roof = new THREE.MeshStandardMaterial({ color: 0x5b6168, roughness: 0.5, metalness: 0.4 });
    const yellow = new THREE.MeshBasicMaterial({ color: 0xf2c230 });
    this.disposables.push(concrete, wall, glass, roof, yellow);

    // apron (between the terminal and the runway) and the runway itself
    const T = A.terminal;
    const apron = new THREE.Mesh(new THREE.PlaneGeometry(A.runway.x - A.runway.halfW - T.maxX + 1, T.maxZ - T.minZ + 30).rotateX(-Math.PI / 2), concrete);
    apron.position.set((T.maxX + A.runway.x - A.runway.halfW) / 2, 0.02, (T.minZ + T.maxZ) / 2);
    apron.receiveShadow = true;
    this.disposables.push(apron.geometry);
    const rwTex = runwayTexture();
    const rwMat = new THREE.MeshStandardMaterial({ map: rwTex, roughness: 0.85 });
    const rwLen = A.runway.z1 - A.runway.z0;
    const rw = new THREE.Mesh(new THREE.PlaneGeometry(A.runway.halfW * 2, rwLen).rotateX(-Math.PI / 2), rwMat);
    rw.position.set(A.runway.x, 0.03, (A.runway.z0 + A.runway.z1) / 2);
    rw.receiveShadow = true;
    this.group.add(apron, rw);
    this.disposables.push(rwTex, rwMat, rw.geometry);
    // taxi line from the apron onto the runway
    this.box(yellow, (T.maxX + A.runway.x) / 2, 0.04, A.plane.z, A.runway.x - T.maxX, 0.01, 0.3, false, false);

    // terminal: a long glass hall with a deep canopy over the forecourt
    const tw = T.maxX - T.minX, td = T.maxZ - T.minZ, cx = (T.minX + T.maxX) / 2, cz = (T.minZ + T.maxZ) / 2;
    this.box(wall, cx + 1.5, T.height / 2, cz, tw - 3, T.height, td, true);
    this.box(glass, T.minX + 0.75, T.height * 0.42, cz, 1.5, T.height * 0.84, td - 2, true);
    this.box(roof, cx - 2.2, T.height + 0.35, cz, tw + 4.4, 0.7, td + 3, false);
    // canopy over the forecourt on slim columns (desk markers sit under it)
    this.box(roof, T.minX - 3.2, 5.6, cz, 6.4, 0.35, td - 4, false);
    for (let z = T.minZ + 3; z <= T.maxZ - 3; z += 9) this.box(wall, T.minX - 6.0, 2.8, z, 0.35, 5.6, 0.35, true);
    // glass jet bridge stub toward the apron
    this.box(glass, T.maxX + 3, 4.2, A.plane.z, 6, 2.6, 2.6, false);
    this.sign(`${ctx.theme.name.toUpperCase()} INTERNATIONAL`, 'AIRPORT  ·  DEPARTURES  ·  CONSULATE', 22, 4.1, T.minX - 0.05, T.height - 1.6, cz, -Math.PI / 2);
    this.sign('CHECK-IN', 'flights', 4.2, 0.8, T.minX - 3.2, 5.0, A.checkIn.z, -Math.PI / 2);
    this.sign('CONSULATE', 'visas', 4.2, 0.8, T.minX - 3.2, 5.0, A.consulate.z, -Math.PI / 2);
    this.marker(A.checkIn.x, A.checkIn.z, 0x4fd2ff);
    this.marker(A.consulate.x, A.consulate.z, 0xffd166);

    // control tower
    const tower = A.tower;
    const shaft = new THREE.CylinderGeometry(tower.r * 0.7, tower.r, tower.height, 14);
    const cab = new THREE.CylinderGeometry(tower.r * 1.7, tower.r * 1.3, 3.2, 14);
    const cap = new THREE.CylinderGeometry(tower.r * 1.9, tower.r * 1.9, 0.5, 14);
    this.disposables.push(shaft, cab, cap);
    for (const [g, m, y] of [[shaft, wall, tower.height / 2], [cab, glass, tower.height + 1.6], [cap, roof, tower.height + 3.45]] as const) {
      const mesh = new THREE.Mesh(g, m);
      mesh.position.set(tower.x, y, tower.z);
      mesh.castShadow = true;
      this.group.add(mesh);
    }
    this.collider(R.ColliderDesc.cylinder(tower.height / 2, tower.r).setTranslation(tower.x, tower.height / 2, tower.z));

    // the airliner waiting at the runway's north end
    const pl = buildAirliner(LIVERY[country]);
    pl.group.position.set(A.plane.x, 0, A.plane.z);
    pl.group.rotation.y = A.plane.yaw;
    this.plane = pl.group;
    this.group.add(pl.group);
    this.disposables.push(...pl.disposables);
    this.collider(R.ColliderDesc.cuboid(1.9, 1.9, 13).setTranslation(A.plane.x, 3.1, A.plane.z), this.planeColliders);
    this.collider(R.ColliderDesc.cuboid(13.5, 0.25, 3).setTranslation(A.plane.x, 1.9, A.plane.z - 0.6), this.planeColliders);
    this.blips.push({ x: A.blip.x, z: A.blip.z, color: '#4fd2ff', label: 'AIRPORT' });
  }

  private buildFerryTerminal(F: FerryLayout): void {
    const ctx = this.ctx;
    const R = ctx.physics.R;
    const to = smuggleTarget(ctx.theme.id);
    const wall = new THREE.MeshStandardMaterial({ color: 0xe6e1d6, roughness: 0.7 });
    const roof = new THREE.MeshStandardMaterial({ color: 0x2b5d7c, roughness: 0.5 });
    this.disposables.push(wall, roof);
    const K = F.kiosk;
    const kx = (K.minX + K.maxX) / 2, kz = (K.minZ + K.maxZ) / 2;
    this.box(wall, kx, K.height / 2, kz, K.maxX - K.minX, K.height, K.maxZ - K.minZ, true);
    this.box(roof, kx - 1.5, K.height + 0.2, kz, K.maxX - K.minX + 3, 0.4, K.maxZ - K.minZ + 1, false);
    this.sign('FERRY', to ? `to ${CITIES[to].name}` : '', 6, 1.2, K.minX - 0.03, K.height - 0.9, kz, -Math.PI / 2);
    this.marker(F.checkIn.x, F.checkIn.z, 0x7dffb0);
    const sh = F.ship;
    const ship = buildFerry(sh.length, sh.beam, LIVERY[ctx.theme.country]);
    ship.group.position.set(sh.x, WATER_Y, sh.z);
    ship.group.rotation.y = sh.yaw;
    this.ship = ship.group;
    this.group.add(ship.group);
    this.disposables.push(...ship.disposables);
    _q.setFromEuler(_e.set(0, sh.yaw, 0));
    this.collider(R.ColliderDesc.cuboid(sh.beam / 2, 3, sh.length / 2).setTranslation(sh.x, WATER_Y + 1, sh.z).setRotation({ x: _q.x, y: _q.y, z: _q.z, w: _q.w }), this.shipColliders);
    this.blips.push({ x: F.blip.x, z: F.blip.z, color: '#7dffb0', label: 'FERRY' });
  }

  // ------------------------------------------------------------------ fixed step
  update(_dt: number): void {
    const ctx = this.ctx;
    // in-game days from the clock (visas expire at midnight)
    const tod = ctx.env.timeOfDay;
    if (this.lastTod >= 0) this.state.day = advanceDay(this.state.day, this.lastTod, tod);
    this.lastTod = tod;

    if (this.pendingStart) {
      const r = this.pendingStart.route;
      this.pendingStart = null;
      this.startCinematic(r.mode, r.to);
    }
    if (this.pendingBoat) {
      const to = this.pendingBoat;
      this.pendingBoat = null;
      this.startCinematic('boat', to);
    }
    this.prompt = '';
    this.desk = null;
    if (this.cine || this.menuOpen) return;
    const p = ctx.player;
    if (p.mode === 'dead' || ctx.interiors.inside) return;
    const x = p.position.x, z = p.position.z;
    const country = ctx.theme.country;
    const A = this.airport;

    // airport security: entered without papers → they recognise you
    if (A) {
      const d = Math.hypot(x - A.checkIn.x, z - A.checkIn.z);
      if (this.state.illegal[country] && d < SECURITY_RADIUS && !this.flagged && !ctx.debug.noPolice) {
        this.flagged = true;
        if (ctx.wanted.stars < 2) {
          addCrime(ctx.wanted, 'copAssault', 2.1);
          noteSighting(ctx.wanted, x, z);
          ctx.bus.emit('wantedChanged', { stars: ctx.wanted.stars });
        }
        ctx.hud.toast('Airport security: no entry stamp in your passport! Run!', 'warn');
      } else if (d > SECURITY_RADIUS * 3) this.flagged = false;
    }

    // smuggling: out at sea in your own boat
    const pv = p.mode === 'driving' ? p.vehicle : null;
    if (pv?.cfg.boat && this.ferry) {
      const to = smuggleTarget(ctx.theme.id);
      if (to && atOpenSea(ctx.city.harbor.maxZ, pv.position.z)) {
        const home = CITIES[to].country === this.state.home;
        this.prompt = `<kbd>F</kbd> Sail to ${CITIES[to].name}${home ? ' (home: no papers needed)' : ' (no papers: illegal entry!)'}`;
        if (ctx.input.consume('interact')) this.pendingBoat = to;
        return;
      }
    }
    if (p.mode !== 'onFoot') return;
    if (A && Math.hypot(x - A.checkIn.x, z - A.checkIn.z) < DESK_RADIUS) this.desk = 'flight';
    else if (A && Math.hypot(x - A.consulate.x, z - A.consulate.z) < DESK_RADIUS) this.desk = 'consulate';
    else if (this.ferry && Math.hypot(x - this.ferry.checkIn.x, z - this.ferry.checkIn.z) < DESK_RADIUS) this.desk = 'ferry';
    if (!this.desk) return;
    this.prompt = this.desk === 'flight' ? '<kbd>F</kbd> Check-in: book a flight' : this.desk === 'ferry' ? '<kbd>F</kbd> Ferry tickets' : '<kbd>F</kbd> Consulate: visas &amp; papers';
    if (ctx.input.consume('interact')) this.openMenu(this.desk);
  }

  // ------------------------------------------------------------------ booking panel
  private openMenu(desk: Desk): void {
    this.menuOpen = true;
    this.desk = desk;
    this.renderPanel(desk);
    this.panel.classList.add('show');
    if (document.pointerLockElement) document.exitPointerLock();
  }

  closeMenu(): void {
    if (!this.menuOpen) return;
    this.menuOpen = false;
    this.panel.classList.remove('show');
    this.ctx.input.clearLatched();
    this.ctx.input.requestPointerLock();
  }

  private money(amount: number, country: CountryId): string {
    const here = this.ctx.theme.country;
    return country === here ? formatMoney(amount, here) : `${formatMoney(amount, country)} <small>(${formatMoney(amount, here)})</small>`;
  }

  private renderPanel(desk: Desk): void {
    const ctx = this.ctx;
    const t = this.state;
    const here = ctx.theme.country;
    const cash = ctx.player.money;
    let body = '';
    if (desk === 'consulate') {
      const rows = (Object.keys(COUNTRIES) as CountryId[]).filter((c) => visaNeeded(t, c)).map((c) => {
        const left = visaDaysLeft(t, c);
        const status = hasValidVisa(t, c) ? `valid, ${left} day${left === 1 ? '' : 's'} left` : t.visas[c] !== undefined ? '<b class="bad">expired</b>' : 'none';
        const can = left <= 1;
        return `<li><div><b>${COUNTRIES[c].name}</b> tourist visa <span class="muted">(${VISA_DAYS} days)</span><br><span class="muted">Status: ${status}</span></div>
          <button data-visa="${c}" ${can ? '' : 'disabled'}>${left > 0 && can ? 'Renew' : 'Buy'} · ${this.money(VISA_PRICE, c)}</button></li>`;
      });
      if (t.illegal[here]) {
        rows.unshift(`<li class="warn"><div><b>No entry stamp</b> in ${COUNTRIES[here].name}<br><span class="muted">Pay the fine to regularise your papers (otherwise airport security arrests on sight)</span></div>
          <button data-amnesty>Pay fine · ${this.money(AMNESTY_FINE, here)}</button></li>`);
      }
      body = `<h2>Consulate</h2><p class="muted">Passport: ${COUNTRIES[t.home].name}. Visas are needed to enter any other country.</p><ul>${rows.join('') || '<li>No visas needed.</li>'}</ul>`;
    } else {
      const mode: TravelMode = desk === 'ferry' ? 'ferry' : 'flight';
      const routes = routesFrom(ctx.theme.id, mode);
      const rows = routes.map((r) => {
        const c = CITIES[r.to];
        const res = canBoard(t, { from: ctx.theme.id, to: r.to, mode, stars: ctx.wanted.stars, money: cash });
        const why = res === 'ok' ? '' : `<br><span class="bad">${BOARD_MESSAGES[res]}</span>`;
        return `<li><div><b>${c.name}</b> <span class="muted">· ${COUNTRIES[c.country].name} · ${r.duration}</span><br><i class="muted">"${c.tagline}"</i>${why}</div>
          <button data-go="${r.to}" ${res === 'ok' ? '' : 'disabled'}>${mode === 'ferry' ? 'Board' : 'Fly'} · ${this.money(r.price, c.country)}</button></li>`;
      });
      body = `<h2>${mode === 'ferry' ? 'Ferry terminal' : 'Departures'}</h2><p class="muted">${cityTitle(ctx.theme)}. ${mode === 'ferry' ? 'Cheaper than flying, and slower.' : 'Domestic flights are cheaper than international ones.'}</p><ul>${rows.join('') || '<li>No departures from here.</li>'}</ul>`;
    }
    this.panel.innerHTML = `<div class="travel-card-inner">${body}<p class="muted">Cash: ${formatMoney(cash, here)}</p><button class="close" data-close>Close (Esc)</button></div>`;
  }

  private onPanelClick = (e: MouseEvent) => {
    const b = (e.target as HTMLElement).closest('button');
    if (!b || b.disabled) return;
    const ctx = this.ctx;
    const here = ctx.theme.country;
    if (b.dataset.close !== undefined) return this.closeMenu();
    if (b.dataset.visa) {
      const c = b.dataset.visa as CountryId;
      const r = buyVisa(this.state, c, ctx.player.money);
      if (r.result === 'ok') {
        ctx.player.money -= r.cost;
        ctx.audio.pickup('cash');
        ctx.hud.toast(`Visa for ${COUNTRIES[c].name}: valid ${VISA_DAYS} days`, 'info');
      } else if (r.result === 'broke') ctx.hud.toast('Not enough cash for the visa', 'warn');
      this.renderPanel('consulate');
      return;
    }
    if (b.dataset.amnesty !== undefined) {
      const r = payAmnesty(this.state, here, ctx.player.money);
      if (r === 'ok') {
        ctx.player.money -= AMNESTY_FINE;
        ctx.hud.toast('Papers in order. Welcome (officially)', 'info');
      } else if (r === 'broke') ctx.hud.toast('Not enough cash for the fine', 'warn');
      this.renderPanel('consulate');
      return;
    }
    if (b.dataset.go) {
      const to = b.dataset.go as CityId;
      const mode: TravelMode = this.desk === 'ferry' ? 'ferry' : 'flight';
      const res = canBoard(this.state, { from: ctx.theme.id, to, mode, stars: ctx.wanted.stars, money: ctx.player.money });
      if (res !== 'ok') {
        ctx.hud.toast(BOARD_MESSAGES[res], 'warn');
        return;
      }
      const route = routesFrom(ctx.theme.id, mode).find((r) => r.to === to)!;
      ctx.player.money -= route.price;
      ctx.audio.pickup('cash');
      this.menuOpen = false;
      this.panel.classList.remove('show');
      this.pendingStart = { route };
    }
  };

  // ------------------------------------------------------------------ cinematic
  private startCinematic(kind: Cinematic['kind'], to: CityId): void {
    const ctx = this.ctx;
    // the airliner / ferry leaves: its colliders go (fixed step)
    const cols = kind === 'flight' ? this.planeColliders : kind === 'ferry' ? this.shipColliders : [];
    for (const c of cols) ctx.physics.world.removeCollider(c, false);
    cols.length = 0;
    this.cine = { kind, to, t: 0, length: kind === 'flight' ? 11 : kind === 'ferry' ? 9 : 2.2, leaving: -1 };
    ctx.input.enabled = false;
    ctx.input.clearLatched();
    ctx.hud.setHidden(true);
    const name = CITIES[to].name;
    this.overlay.querySelector('.cap')!.textContent = kind === 'flight' ? `Now departing: ${ctx.theme.name} → ${name}` : kind === 'ferry' ? `Ferry to ${name}. Mind the gap.` : `Into the open sea, heading for ${name}...`;
    this.overlay.classList.add('show');
    window.addEventListener('keydown', this.onSkip);
    if (kind === 'boat') this.leave();
  }

  private onSkip = (e: KeyboardEvent) => {
    if (e.code === 'Space' || e.code === 'KeyF' || e.code === 'Escape' || e.code === 'Enter') this.leave();
  };

  /** Fade to black, then hand over to Game (outside the frame: it disposes everything). */
  private leave(): void {
    const c = this.cine;
    if (!c || c.leaving >= 0) return;
    c.leaving = 0;
    window.removeEventListener('keydown', this.onSkip);
    this.overlay.classList.add('fading');
    const to = c.to;
    const how: ArrivalKind = c.kind === 'flight' ? 'airport' : c.kind === 'ferry' ? 'ferry' : 'boat';
    setTimeout(() => {
      completeTrip(this.state, this.ctx.theme.id, to, how);
      this.onDepart?.(to, how);
    }, c.kind === 'boat' ? 1800 : 750);
  }

  /** Render: pulse markers; drive the cinematic camera + vehicles (visual only). */
  render(dt: number): void {
    this.time += dt;
    for (let i = 0; i < this.markerMats.length; i += 2) this.markerMats[i].opacity = 0.22 + Math.sin(this.time * 3 + i) * 0.1;
    if (this.cardTimer > 0 && (this.cardTimer -= dt) <= 0) this.card.classList.remove('show');
    const c = this.cine;
    if (!c) return;
    c.t += Math.min(dt, 0.05);
    if (c.t >= c.length) this.leave();
    const cam = this.ctx.camera;
    if (c.kind === 'flight' && this.plane && this.airport) {
      const A = this.airport;
      const t = c.t;
      // roll: accelerate down the runway, rotate at ~55 m/s, climb out over the bay
      const tr = 5.4;
      const s = t < tr ? 4.6 * t * t * 0.5 : 4.6 * tr * tr * 0.5 + 4.6 * tr * (t - tr) + 2 * (t - tr) * (t - tr);
      const climb = t < tr ? 0 : (t - tr) * (t - tr) * 2.2 + (t - tr) * 3;
      const pitch = t < tr ? 0 : Math.min(0.24, (t - tr) * 0.12);
      this.plane.position.set(A.plane.x, climb, A.plane.z + s);
      this.plane.rotation.set(-pitch, A.plane.yaw, 0);
      const p = this.plane.position;
      if (t < 4.2) {
        // low, beside the runway near the terminal
        cam.position.set(A.runway.x - 16, 2.2, A.plane.z + 55);
        _look.set(p.x, p.y + 3, p.z);
      } else {
        // chase: behind, above and a little to the side
        cam.position.set(p.x - 14, p.y + 7, p.z - 32);
        _look.set(p.x, p.y + 3, p.z + 10);
      }
      cam.lookAt(_look);
    } else if (c.kind === 'ferry' && this.ship && this.ferry) {
      const F = this.ferry.ship;
      const t = c.t;
      // pull away along the bow (+x), then swing south out to sea
      const sp = Math.min(7, t * 1.2);
      const turn = Math.min(Math.PI / 2, Math.max(0, t - 2.5) * 0.3);
      const yaw = F.yaw - turn;
      const ship = this.ship;
      ship.position.x += Math.sin(yaw) * sp * Math.min(dt, 0.05);
      ship.position.z += Math.cos(yaw) * sp * Math.min(dt, 0.05);
      ship.rotation.y = yaw;
      ship.position.y = WATER_Y + Math.sin(this.time * 1.3) * 0.08;
      _v.copy(ship.position);
      cam.position.set(F.x - 26, 9, F.z - 24);
      _look.set(_v.x, _v.y + 4, _v.z);
      cam.lookAt(_look);
    }
  }

  /** Show the arrival title card ("Mayanagri — Maximum city, minimum space"). */
  showTitleCard(how: ArrivalKind | null): void {
    const th = this.ctx.theme;
    const sub = how === 'boat' && this.state.illegal[th.country] ? 'You slipped in by boat. No entry stamp: avoid airport security.' : COUNTRIES[th.country].name;
    this.card.innerHTML = `<h1>${th.name}</h1><p class="tag">${th.tagline}</p><p class="sub">${sub}</p>`;
    this.card.classList.add('show');
    this.cardTimer = 6;
  }

  // ------------------------------------------------------------------ world page
  renderWorldInto(panel: HTMLElement): void {
    const t = this.state;
    const here = this.ctx.theme.id;
    const cards = Object.values(CITIES).map((c) => {
      const co = COUNTRIES[c.country];
      const visa = !visaNeeded(t, c.country) ? 'home country' : hasValidVisa(t, c.country) ? `visa: ${visaDaysLeft(t, c.country)} days left` : t.visas[c.country] !== undefined ? 'visa expired' : 'visa needed';
      const how = [c.landmarks.airport ? 'airport' : '', c.landmarks.ferry ? 'ferry' : ''].filter(Boolean).join(' + ');
      return `<li class="${c.id === here ? 'here' : ''}"><b>${c.name}</b>${c.id === here ? ' <span class="pin">YOU ARE HERE</span>' : ''}<br>
        <span class="muted">${co.name} · ${co.currencySymbol} ${co.currency} · ${how}</span><br><i class="muted">"${c.tagline}"</i><br>
        <span>${visa}${t.illegal[c.country] ? ' · <b class="bad">no papers!</b>' : ''}${t.visited.includes(c.id) ? ' · visited' : ''}</span></li>`;
    });
    panel.innerHTML = `<div class="travel-world"><h3>The world</h3><ul>${cards.join('')}</ul>
      <h3>How to travel</h3>
      <p>Every city has an <b>airport</b> on the east grass strip (cyan blip): walk into the blue <b>check-in</b> beacon and press F. Domestic flights are cheaper than international ones. Prices show in the destination's currency.</p>
      <p>Your passport is from the ${COUNTRIES[t.home].name}. Abroad you need a <b>visa</b>: buy it at the yellow <b>consulate</b> beacon next to check-in (${VISA_DAYS} in-game days). Security won't let you fly while you're wanted.</p>
      <p><b>Ferry</b>: ${Object.values(CITIES).filter((c) => c.landmarks.ferry).map((c) => c.name).join(' ↔ ')} from the green beacon on the seawall promenade. Cheaper and slower.</p>
      <p><b>Smuggling</b>: take your own boat far out to sea and press F. No visa needed... but you'll have no entry stamp, and airport security arrests on sight until you pay the fine at the consulate (or sail home).</p></div>`;
  }

  // ------------------------------------------------------------------ save + debug
  serialize(): TravelState {
    return JSON.parse(JSON.stringify(this.state)) as TravelState;
  }

  load(o: unknown): void {
    this.state = validateTravel(o);
    if (!this.state.visited.includes(this.ctx.theme.id)) this.state.visited.push(this.ctx.theme.id);
  }

  debugGiveVisa(): void {
    grantAllVisas(this.state);
    this.ctx.hud.toast('Debug: visas for every country', 'info');
  }

  debugToggleIllegal(): void {
    const c = this.ctx.theme.country;
    if (this.state.illegal[c]) delete this.state.illegal[c];
    else this.state.illegal[c] = true;
    this.flagged = false;
    this.ctx.hud.toast(`Debug: no-papers status ${this.state.illegal[c] ? 'on' : 'off'}`, 'info');
  }

  /** Debug: skip payment and papers, fly now. */
  debugFlyTo(to: CityId): void {
    if (this.cine || to === this.ctx.theme.id) return;
    this.closeMenu();
    if (this.airport) this.startCinematic('flight', to);
    else {
      this.cine = { kind: 'boat', to, t: 0, length: 1, leaving: -1 };
      this.leave();
    }
  }

  /** Debug: stand at the check-in desk. Fixed step only. */
  debugGotoAirport(): void {
    const A = this.airport;
    if (!A || this.ctx.player.inVehicle) return;
    this.ctx.player.teleport(A.arrival.x, A.arrival.z);
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onSkip);
    this.ctx.scene.remove(this.group);
    const w = this.ctx.physics.world;
    for (const c of [...this.colliders, ...this.planeColliders, ...this.shipColliders]) w.removeCollider(c, false);
    for (const d of this.disposables) d.dispose();
    this.panel.removeEventListener('click', this.onPanelClick);
    this.panel.remove();
    this.overlay.remove();
    this.card.remove();
  }
}
