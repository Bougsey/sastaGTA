import * as THREE from 'three';
import type { GameContext } from '../core/GameContext';
import type { Vehicle } from '../vehicles/Vehicle';
import { VEHICLE_CONFIGS, type VehicleConfig } from '../vehicles/configs';
import { formatMoney } from './travelLogic';
import { PAD_RADIUS } from './helipadLogic';
import {
  SAFEHOUSE_ID, SLOT_KINDS, canBuy, cityEntry, createProperties, freeSlot, isOwned, nearestSite, placeProperties, propertiesFor,
  slotKindFor, starterProperty, storeOf, validateProperties, type PropertiesState, type PropertyDef, type PropertySite, type SlotKind, type Spot,
} from './propertyLogic';
import './properties.css';

/** how close (m) to the door marker the F prompt shows */
const DOOR_R = 1.8;
const SALE_COLOR = '#ffd23e';
const OWNED_COLOR = '#3bff9a';

interface Blip { x: number; z: number; color: string; label?: string }

/** stored vehicles are kept in the world while you're within this range of home (m) */
const KEEP_R = 260;
/** ...and only (re)appear or get tidied back into their slot when you're at least this far from it */
const UNSEEN_R = 40;
const SLOT_LABEL: Record<SlotKind, string> = { garage: 'Garage', heli: 'Rooftop helipad', dock: 'Boat dock' };

/** body height a vehicle spawns at above the ground (matches the Vehicle constructor) */
function rideY(c: VehicleConfig): number {
  return c.suspensionRest + c.wheelRadius - c.wheelY + 0.15;
}

/**
 * Buyable properties (see propertyLogic for the catalogue and placement). Each one has a
 * For Sale sign and a door marker on the sidewalk; walk up and press F to buy it (level +
 * cash permitting). An owned property's door opens the property menu: sleep (save, heal,
 * skip 8 h) and its garage list. After a death you get back up at your nearest owned property.
 *
 * Garages: each property has N slots per kind (garage = cars + bikes on kerbside bays,
 * rooftop helipad = helicopters, dock = boats). Stop on the blue entrance pad (or land on
 * the roof pad, or stop in the dock ring) to store what you're in: model + paint, repaired.
 * A stored vehicle waits in its slot whenever you're near home; if it's wrecked or left
 * across town, it's back in its slot next time you come home. The free Safehouse is the
 * old one-car garage bay.
 */
export class Properties {
  readonly defs: PropertyDef[];
  readonly sites: PropertySite[];
  state: PropertiesState = createProperties();
  /** HUD prompt ("" = none) */
  prompt = '';
  menuOpen = false;
  /** saves the game (set by Game); returns success */
  onSave: (() => boolean) | null = null;
  private group = new THREE.Group();
  private disposables: { dispose(): void }[] = [];
  private signs = new Map<string, { tex: THREE.CanvasTexture; canvas: HTMLCanvasElement }>();
  private rings = new Map<string, THREE.Mesh>();
  private blips = new Map<string, Blip>();
  private ringSale: THREE.MeshBasicMaterial;
  private ringOwned: THREE.MeshBasicMaterial;
  private panel: HTMLDivElement;
  private body: HTMLDivElement;
  private queued: (() => void)[] = [];
  private menuSite: PropertySite | null = null;
  private time = 0;
  /** world instance of each stored vehicle (per site, per kind, per slot) */
  private live = new Map<string, Record<SlotKind, (Vehicle | null)[]>>();
  private pads = new Map<string, THREE.Mesh[]>();
  private padMat: THREE.MeshBasicMaterial;
  private cooldown = 0;
  private tidyTimer = 0;
  /** a just-stored car rolling into its bay behind a fade */
  private parking: { v: Vehicle; spot: Spot; t: number } | null = null;

  constructor(private ctx: GameContext, container: HTMLElement) {
    const city = ctx.theme.id;
    this.defs = propertiesFor(city);
    const avoid = [
      ...ctx.respray.defs.map((g) => ({ x: g.x, z: g.z })),
      ...ctx.missions.defs.map((m) => m.giver),
    ];
    this.sites = placeProperties(ctx.layout, ctx.city.harbor, this.defs, avoid);

    const ringGeo = new THREE.RingGeometry(0.55, 0.8, 32).rotateX(-Math.PI / 2);
    this.ringSale = new THREE.MeshBasicMaterial({ color: 0xffd23e, transparent: true, opacity: 0.7, depthWrite: false });
    this.ringOwned = new THREE.MeshBasicMaterial({ color: 0x3bff9a, transparent: true, opacity: 0.7, depthWrite: false });
    const postGeo = new THREE.CylinderGeometry(0.06, 0.06, 2.2, 6).translate(0, 1.1, 0);
    const postMat = new THREE.MeshStandardMaterial({ color: 0xe8e4da, roughness: 0.6 });
    const boardGeo = new THREE.PlaneGeometry(1.6, 0.8);
    this.disposables.push(ringGeo, this.ringSale, this.ringOwned, postGeo, postMat, boardGeo);
    // garage entrance pads (blue, like the old safehouse bay) and dock rings
    this.padMat = new THREE.MeshBasicMaterial({ color: 0x3ba7ff, transparent: true, opacity: 0.3, depthWrite: false });
    const padGeo = new THREE.PlaneGeometry(3, 5.6).rotateX(-Math.PI / 2);
    const dockGeo = new THREE.RingGeometry(3.2, 3.8, 40).rotateX(-Math.PI / 2);
    this.disposables.push(this.padMat, padGeo, dockGeo);
    for (const s of this.sites) {
      const def = this.def(s.id);
      this.live.set(s.id, { garage: new Array(def.slots.garage).fill(null), heli: new Array(def.slots.heli).fill(null), dock: new Array(def.slots.dock).fill(null) });
      const meshes: THREE.Mesh[] = [];
      if (s.entrance) {
        const m = new THREE.Mesh(padGeo, this.padMat);
        m.position.set(s.entrance.x, 0.05, s.entrance.z);
        m.rotation.y = s.entrance.yaw;
        meshes.push(m);
      }
      for (const d of s.slots.dock) {
        const m = new THREE.Mesh(dockGeo, this.padMat);
        m.position.set(d.x, 0.12, d.z);
        meshes.push(m);
      }
      for (const m of meshes) this.group.add(m);
      this.pads.set(s.id, meshes);
    }

    for (const s of this.sites) {
      const ring = new THREE.Mesh(ringGeo, this.ringSale);
      ring.position.set(s.door.x, s.door.y + 0.03, s.door.z);
      this.group.add(ring);
      this.rings.set(s.id, ring);
      if (s.id === SAFEHOUSE_ID) continue; // the safehouse has its own door + garage blip
      // For Sale sign: a post and a two-sided board facing the street
      const post = new THREE.Mesh(postGeo, postMat);
      post.position.set(s.sign.x, s.sign.y, s.sign.z);
      const canvas = document.createElement('canvas');
      canvas.width = 256;
      canvas.height = 128;
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      const mat = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.12, roughness: 0.8 });
      // two single-sided boards back to back, so the text reads correctly from both sides
      for (const flip of [0, Math.PI]) {
        const board = new THREE.Mesh(boardGeo, mat);
        board.position.set(s.sign.x, s.sign.y + 1.75, s.sign.z);
        board.rotation.y = s.sign.yaw + flip;
        this.group.add(board);
      }
      this.group.add(post);
      this.disposables.push(tex, mat);
      this.signs.set(s.id, { tex, canvas });
      const blip: Blip = { x: s.door.x, z: s.door.z, color: SALE_COLOR };
      (ctx.landmarkBlips ??= []).push(blip);
      this.blips.set(s.id, blip);
    }
    ctx.scene.add(this.group);

    this.panel = document.createElement('div');
    this.panel.className = 'prop-menu';
    this.panel.innerHTML = '<h2></h2><p class="prop-sub"></p><div class="prop-body"></div><button class="prop-close" data-close>Close (Esc)</button>';
    this.body = this.panel.querySelector('.prop-body')!;
    this.panel.addEventListener('click', this.onClick);
    container.appendChild(this.panel);
    this.refresh();
  }

  def(id: string): PropertyDef {
    return this.defs.find((d) => d.id === id)!;
  }

  site(id: string): PropertySite | null {
    return this.sites.find((s) => s.id === id) ?? null;
  }

  owned(id: string): boolean {
    return isOwned(this.state, this.ctx.theme.id, id);
  }

  price(def: PropertyDef): string {
    return formatMoney(def.price, this.ctx.theme.country);
  }

  /** Redraw signs, rings and blips after ownership changes. */
  private refresh(): void {
    for (const s of this.sites) {
      const own = this.owned(s.id);
      const ring = this.rings.get(s.id);
      if (ring) ring.material = own ? this.ringOwned : this.ringSale;
      for (const m of this.pads.get(s.id) ?? []) m.visible = own;
      const def = this.def(s.id);
      const blip = this.blips.get(s.id);
      if (blip) {
        blip.color = own ? OWNED_COLOR : SALE_COLOR;
        blip.label = own ? `HOME · ${def.name.toUpperCase()}` : `FOR SALE · ${this.price(def)} · LV ${def.level}`;
      }
      const sign = this.signs.get(s.id);
      if (sign) this.drawSign(sign.canvas, def, own), (sign.tex.needsUpdate = true);
    }
  }

  private drawSign(c: HTMLCanvasElement, def: PropertyDef, own: boolean): void {
    const g = c.getContext('2d')!;
    g.fillStyle = own ? '#1d6b45' : '#b3261e';
    g.fillRect(0, 0, 256, 128);
    g.fillStyle = '#ffffff';
    g.fillRect(6, 6, 244, 116);
    g.fillStyle = own ? '#1d6b45' : '#b3261e';
    g.textAlign = 'center';
    g.font = 'bold 34px system-ui, sans-serif';
    g.fillText(own ? 'SOLD' : 'FOR SALE', 128, 42);
    g.fillStyle = '#222';
    g.font = 'bold 19px system-ui, sans-serif';
    g.fillText(def.name, 128, 74, 236);
    g.font = '18px system-ui, sans-serif';
    g.fillText(own ? 'Welcome home' : `${this.price(def)}  ·  Level ${def.level}`, 128, 104, 236);
  }

  // ------------------------------------------------------------------ buying
  /** Buy (checks level + cash unless `free`). Returns a message. Fixed step only. */
  buy(id: string, free = false): { ok: boolean; msg: string } {
    const ctx = this.ctx;
    const def = this.defs.find((d) => d.id === id);
    if (!def || id === SAFEHOUSE_ID) return { ok: false, msg: 'Not for sale' };
    const p = ctx.player;
    if (!free) {
      const r = canBuy(def, ctx.progress.state.level, p.money, this.owned(id), this.state.unlockAll);
      if (!r.ok) {
        const msg = r.reason === 'owned' ? 'You already own this place' : r.reason === 'level' ? `${def.name}: reach level ${r.need} to buy it` : `${def.name}: you need ${formatMoney(r.need, ctx.theme.country)} more`;
        return { ok: false, msg };
      }
      p.money -= def.price;
    } else if (this.owned(id)) return { ok: false, msg: 'You already own this place' };
    cityEntry(this.state, ctx.theme.id).owned.push(id);
    this.refresh();
    ctx.audio.pickup('cash');
    ctx.bus.emit('xp', { amount: 100, label: 'New home' });
    this.onSave?.();
    return { ok: true, msg: `${def.name} is yours! Sleep there to save; your garage keeps vehicles.` };
  }

  /** "Give me a house" cheat: the city's starter property, free. */
  giveStarter(): string {
    const def = starterProperty(this.ctx.theme.id);
    return this.buy(def.id, true).msg;
  }

  /** "Unlock all properties" cheat: level requirements waived (still costs money). */
  unlockAll(): void {
    this.state.unlockAll = true;
    this.refresh();
  }

  /** Where to get back up after dying: the nearest owned property (not the safehouse). */
  respawnPoint(x: number, z: number): { x: number; z: number; yaw: number } | null {
    const s = nearestSite(this.sites, (id) => this.owned(id), x, z);
    return s ? { x: s.door.x, z: s.door.z, yaw: s.door.yaw } : null;
  }

  // ------------------------------------------------------------------ fixed step
  update(dt: number): void {
    const ctx = this.ctx;
    this.time += dt;
    while (this.queued.length) this.queued.shift()!();
    this.prompt = '';
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (this.parking && (this.parking.t -= dt) <= 0) {
      const { v, spot } = this.parking;
      this.parking = null;
      if (!v.exploded && ctx.vehicles.list.includes(v)) v.placeAt(spot.x, rideY(v.cfg), spot.z, spot.yaw);
    }
    if ((this.tidyTimer -= dt) <= 0) {
      this.tidyTimer = 0.5;
      this.tidy();
    }
    const p = ctx.player;
    if (p.mode === 'driving' && p.vehicle && !this.parking) this.tryStore(p.vehicle);
    if (this.menuOpen) {
      if (p.mode !== 'onFoot' || !this.menuSite || Math.hypot(p.position.x - this.menuSite.door.x, p.position.z - this.menuSite.door.z) > 4) this.closeMenu();
      return;
    }
    if (p.mode !== 'onFoot' || ctx.interiors.inside) return;
    for (const s of this.sites) {
      const d = Math.hypot(p.position.x - s.door.x, p.position.z - s.door.z);
      if (d > DOOR_R || Math.abs(p.position.y - s.door.y) > 3) continue;
      const def = this.def(s.id);
      if (this.owned(s.id)) {
        this.prompt = `<kbd>F</kbd> ${def.name}: sleep / garage`;
        if (ctx.input.consume('interact')) this.openMenu(s);
      } else {
        const r = canBuy(def, ctx.progress.state.level, p.money, false, this.state.unlockAll);
        const tag = r.ok ? '' : r.reason === 'level' ? ` (needs level ${def.level})` : ' (not enough cash)';
        this.prompt = `<kbd>F</kbd> Buy ${def.name} &middot; ${this.price(def)}${tag}`;
        if (ctx.input.consume('interact')) {
          const res = this.buy(s.id);
          ctx.hud.toast(res.msg, res.ok ? 'info' : 'warn');
        }
      }
      return;
    }
  }

  render(_dt: number): void {
    const a = 0.55 + Math.sin(this.time * 3) * 0.2;
    this.ringSale.opacity = a;
    this.ringOwned.opacity = a;
    this.padMat.opacity = 0.22 + Math.sin(this.time * 2.5) * 0.08;
  }

  // ------------------------------------------------------------------ menu
  private openMenu(s: PropertySite): void {
    if (this.menuOpen) return;
    const ctx = this.ctx;
    this.menuOpen = true;
    this.menuSite = s;
    ctx.input.enabled = false;
    this.renderMenu();
    this.panel.classList.add('show');
    window.addEventListener('keydown', this.onKey, true);
    if (document.pointerLockElement) document.exitPointerLock();
  }

  closeMenu(): void {
    if (!this.menuOpen) return;
    this.menuOpen = false;
    this.menuSite = null;
    this.panel.classList.remove('show');
    window.removeEventListener('keydown', this.onKey, true);
    this.ctx.input.enabled = true;
    this.ctx.input.clearLatched();
    this.ctx.input.requestPointerLock();
  }

  /** The garage slot list: take out / release / store or swap what's waiting on the pad. */
  private menuSections(s: PropertySite): string {
    const def = this.def(s.id);
    const store = storeOf(this.state, this.ctx.theme.id, def);
    let html = '';
    for (const k of SLOT_KINDS) {
      const n = def.slots[k];
      if (!n) continue;
      const cand = this.candidate(s, k);
      const used = store[k].filter(Boolean).length;
      html += `<h3>${SLOT_LABEL[k]} (${used}/${n})</h3><div class="prop-slots">`;
      for (let i = 0; i < n; i++) {
        const rec = store[k][i];
        if (rec) {
          const name = VEHICLE_CONFIGS[rec.id]?.name ?? rec.id;
          const col = `#${rec.color.toString(16).padStart(6, '0')}`;
          html += `<div class="prop-slot"><span><i style="background:${col}"></i>${name}</span><button data-act="out:${k}:${i}">Take out</button>`;
          if (cand) html += `<button data-act="swap:${k}:${i}">Swap for ${cand.cfg.name}</button>`;
          html += `<button data-act="release:${k}:${i}">Release</button></div>`;
        } else {
          html += `<div class="prop-slot"><span>Empty</span>${cand ? `<button data-act="swap:${k}:${i}">Store ${cand.cfg.name}</button>` : ''}</div>`;
        }
      }
      html += '</div>';
    }
    const how = [
      def.slots.garage ? 'Stop a car or bike on the blue pad by the kerb to store it.' : '',
      def.slots.heli ? 'Land a helicopter on the roof pad.' : '',
      def.slots.dock ? 'Stop a boat in the blue ring off the seawall.' : '',
    ].filter(Boolean).join(' ');
    return html + (how ? `<p class="prop-sub">${how}</p>` : '');
  }

  private renderMenu(): void {
    const s = this.menuSite;
    if (!s) return;
    const def = this.def(s.id);
    this.panel.querySelector('h2')!.textContent = def.name;
    this.panel.querySelector('.prop-sub')!.textContent = def.blurb;
    this.body.innerHTML = `<div class="prop-actions"><button data-act="sleep">Sleep 8 h (save game, full health)</button><button data-act="save">Save game</button></div>${this.menuSections(s)}`;
  }

  private flash(msg: string): void {
    this.panel.querySelector('.prop-sub')!.textContent = msg;
  }

  private onAction(act: string, _btn: HTMLElement): void {
    const ctx = this.ctx;
    if (act === 'sleep') {
      ctx.player.health = ctx.player.maxHealth;
      ctx.env.timeOfDay = (ctx.env.timeOfDay + 8) % 24;
      const ok = this.onSave?.() ?? false;
      ctx.hud.toast(ok ? 'You slept 8 hours. Game saved.' : 'You slept 8 hours (saving failed)', ok ? 'info' : 'warn');
      this.closeMenu();
    } else if (act === 'save') {
      const ok = this.onSave?.() ?? false;
      this.flash(ok ? 'Game saved.' : 'Could not save (storage unavailable)');
    } else {
      const [what, k, n] = act.split(':');
      const s = this.menuSite;
      if (!s || !SLOT_KINDS.includes(k as SlotKind)) return;
      const kind = k as SlotKind, i = Number(n);
      const store = storeOf(this.state, ctx.theme.id, this.def(s.id));
      if (!(i >= 0 && i < store[kind].length)) return;
      if (what === 'release') {
        const rec = store[kind][i];
        store[kind][i] = null;
        this.live.get(s.id)![kind][i] = null; // it stays where it is, just not yours any more
        this.flash(rec ? `${VEHICLE_CONFIGS[rec.id]?.name ?? rec.id} released` : 'Slot empty');
        this.onSave?.();
      } else if (what === 'swap') {
        const v = this.candidate(s, kind);
        if (!v) return this.flash('Nothing to store: park it on the pad first');
        const old = store[kind][i];
        this.live.get(s.id)![kind][i] = null; // the old one stays out on the street
        this.storeInto(s, kind, i, v, false);
        this.flash(old ? `Swapped: ${v.cfg.name} in, ${VEHICLE_CONFIGS[old.id]?.name ?? old.id} out` : `${v.cfg.name} stored`);
        this.onSave?.();
      } else if (what === 'out') {
        this.takeOut(s, kind, i);
      }
    }
  }

  // ------------------------------------------------------------------ garage
  /** Is this vehicle at a site's intake for its kind (entrance pad, roof pad, dock ring)? */
  private atIntake(s: PropertySite, kind: SlotKind, v: Vehicle): boolean {
    const x = v.position.x, z = v.position.z;
    if (kind === 'garage') return !!s.entrance && Math.hypot(x - s.entrance.x, z - s.entrance.z) < 3.2;
    for (const sp of s.slots[kind]) {
      const r = kind === 'heli' ? PAD_RADIUS : 5;
      if (Math.hypot(x - sp.x, z - sp.z) < r && (kind !== 'heli' || Math.abs(v.position.y - sp.y) < 3.5)) return true;
    }
    return false;
  }

  /** Which slot (if any) a vehicle is the world instance of. */
  private slotOf(v: Vehicle): { site: PropertySite; kind: SlotKind; i: number } | null {
    for (const s of this.sites) {
      const L = this.live.get(s.id)!;
      for (const k of SLOT_KINDS) {
        const i = L[k].indexOf(v);
        if (i >= 0) return { site: s, kind: k, i };
      }
    }
    return null;
  }

  /** An empty (or your own), storable vehicle waiting at a site's intake: the menu's Store / Swap. */
  private candidate(s: PropertySite, kind: SlotKind): Vehicle | null {
    const p = this.ctx.player;
    for (const v of this.ctx.vehicles.list) {
      if (!v.drivable || slotKindFor(v.cfg.id) !== kind) continue;
      if (v.driver !== 'none' && v !== p.vehicle) continue;
      if (this.slotOf(v)) continue;
      if (this.atIntake(s, kind, v)) return v;
    }
    return null;
  }

  /** Driving: stop on an owned property's intake to store the vehicle. */
  private tryStore(v: Vehicle): void {
    const ctx = this.ctx;
    if (this.cooldown > 0 || Math.abs(v.speed) > 2 || !v.drivable) return;
    const kind = slotKindFor(v.cfg.id);
    for (const s of this.sites) {
      if (!this.owned(s.id)) continue;
      // unstorable rides (police, ambulance...) get told off at the garage pad
      if (!this.atIntake(s, kind ?? 'garage', v)) continue;
      const def = this.def(s.id);
      if (!kind) {
        ctx.hud.toast('That one can’t go in your garage', 'warn');
        this.cooldown = 6;
        return;
      }
      const mine = this.slotOf(v);
      if (mine && mine.site === s) return; // already home
      const store = storeOf(this.state, ctx.theme.id, def);
      const i = store[kind].length ? freeSlot(store, kind) : -1;
      if (i < 0) {
        ctx.hud.toast(`${def.name}: ${SLOT_LABEL[kind].toLowerCase()} full. Get out and press F at the door to swap.`, 'warn');
        this.cooldown = 6;
        return;
      }
      this.storeInto(s, kind, i, v, true);
      this.cooldown = 4;
      this.onSave?.();
      return;
    }
  }

  private storeInto(s: PropertySite, kind: SlotKind, i: number, v: Vehicle, announce: boolean): void {
    const ctx = this.ctx;
    // a vehicle belongs to one slot: moving it from another home frees that slot
    const prev = this.slotOf(v);
    if (prev) {
      storeOf(this.state, ctx.theme.id, this.def(prev.site.id))[prev.kind][prev.i] = null;
      this.live.get(prev.site.id)![prev.kind][prev.i] = null;
    }
    const store = storeOf(this.state, ctx.theme.id, this.def(s.id));
    store[kind][i] = { id: v.cfg.id, color: v.parts.bodyMat.color.getHex() };
    this.live.get(s.id)![kind][i] = v;
    v.repair();
    const spot = s.slots[kind][i];
    if (kind === 'garage' && Math.hypot(v.position.x - spot.x, v.position.z - spot.z) > 1.5) {
      // roll it into its bay behind a quick fade
      ctx.hud.fade(0.3, 0.3);
      this.parking = { v, spot, t: 0.3 };
    }
    if (announce) {
      ctx.hud.toast(`${v.cfg.name} stored at ${this.def(s.id).name} (${SLOT_LABEL[kind].toLowerCase()} ${i + 1}). Repaired; it'll wait here for you.`, 'info');
      ctx.audio.pickup('cash');
    }
  }

  /** Menu: put the player in a stored vehicle (garage: on the entrance pad, ready to go). */
  private takeOut(s: PropertySite, kind: SlotKind, i: number): void {
    const ctx = this.ctx;
    if (!storeOf(this.state, ctx.theme.id, this.def(s.id))[kind][i]) return;
    let v = this.live.get(s.id)![kind][i];
    if (!v || !v.drivable || !ctx.vehicles.list.includes(v) || v.driver !== 'none') v = this.spawnStored(s, kind, i);
    if (!v) return;
    if (kind === 'garage' && s.entrance) v.placeAt(s.entrance.x, rideY(v.cfg), s.entrance.z, s.entrance.yaw);
    this.closeMenu();
    ctx.hud.fade(0.25, 0.3);
    // same as Game.putPlayerIn
    const p = ctx.player;
    p.vehicle = v;
    p.state = { mode: 'driving', timer: 0, progress: 1 };
    v.driver = 'player';
    p.collider.setEnabled(false);
    ctx.cameraRig.setMode('vehicle');
    ctx.cameraRig.yaw = v.yaw;
    this.cooldown = 4;
    ctx.hud.toast(`${v.cfg.name}: all yours`, 'info');
  }

  private spawnStored(s: PropertySite, kind: SlotKind, i: number): Vehicle | null {
    const ctx = this.ctx;
    const rec = storeOf(this.state, ctx.theme.id, this.def(s.id))[kind][i];
    if (!rec) return null;
    const sp = s.slots[kind][i];
    const v = ctx.vehicles.spawn(rec.id, sp.x, sp.z, sp.yaw, rec.color);
    // rooftop: lift it onto the pad (spawn puts it at street level)
    if (sp.y > 1) v.placeAt(sp.x, sp.y + rideY(v.cfg), sp.z, sp.yaw);
    this.live.get(s.id)![kind][i] = v;
    return v;
  }

  /** Keep stored vehicles parked in their slots near home; let them go when you're far away. */
  private tidy(): void {
    const ctx = this.ctx;
    const pp = ctx.player.position;
    const list = ctx.vehicles.list;
    for (const s of this.sites) {
      if (!this.owned(s.id)) continue;
      const near = Math.hypot(pp.x - s.door.x, pp.z - s.door.z) < KEEP_R;
      const store = storeOf(this.state, ctx.theme.id, this.def(s.id));
      const L = this.live.get(s.id)!;
      for (const k of SLOT_KINDS) {
        for (let i = 0; i < store[k].length; i++) {
          let v = L[k][i];
          if (v && (!list.includes(v) || !v.drivable)) v = L[k][i] = null;
          if (!store[k][i]) continue;
          const sp = s.slots[k][i];
          if (!near) {
            // far from home: let parked ones go (they come back when you do)
            if (v && v.driver === 'none' && Math.hypot(pp.x - v.position.x, pp.z - v.position.z) > KEEP_R) {
              ctx.vehicles.remove(v);
              L[k][i] = null;
            }
            continue;
          }
          if (Math.hypot(pp.x - sp.x, pp.z - sp.z) < UNSEEN_R) continue;
          if (!v) {
            // don't drop it onto something already sitting in the slot
            let blocked = false;
            for (const o of list) if (Math.hypot(o.position.x - sp.x, o.position.z - sp.z) < (k === 'heli' ? PAD_RADIUS : 3) && Math.abs(o.position.y - sp.y) < 4) blocked = true;
            if (!blocked) this.spawnStored(s, k, i);
          } else if (v.driver === 'none' && Math.hypot(v.position.x - sp.x, v.position.z - sp.z) > 4 && Math.hypot(pp.x - v.position.x, pp.z - v.position.z) > 60) {
            // left somewhere else: it's back home
            v.repair();
            v.placeAt(sp.x, sp.y + (k === 'dock' ? 0.3 : rideY(v.cfg)), sp.z, sp.yaw);
          }
        }
      }
    }
  }

  /** Stored vehicle count per site (debug / tests). */
  storedCount(id: string): number {
    const def = this.def(id);
    const st = storeOf(this.state, this.ctx.theme.id, def);
    return SLOT_KINDS.reduce((n, k) => n + st[k].filter(Boolean).length, 0);
  }

  /** Debug: stand on the roof next to the penthouse helipad. */
  debugGotoRoof(): void {
    const s = this.sites.find((x) => x.slots.heli.length);
    if (!s) return this.ctx.hud.toast('No rooftop helipad here', 'info');
    const sp = s.slots.heli[0];
    this.ctx.player.teleport(sp.x + PAD_RADIUS + 1.5, sp.z, sp.y + 0.2);
  }

  private onClick = (e: MouseEvent) => {
    const btn = (e.target as HTMLElement).closest('button');
    if (!btn) return;
    if (btn.dataset.close !== undefined) return this.closeMenu();
    const act = btn.dataset.act;
    // actions touch the game state: run them on the next fixed step
    if (act) this.queued.push(() => {
      this.onAction(act, btn);
      if (this.menuOpen) this.renderMenu();
    });
  };

  /** While open, the menu owns the keyboard (capture phase, before the game's Input). */
  private onKey = (e: KeyboardEvent) => {
    if (!this.menuOpen) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    if (e.repeat) return;
    if (e.code === 'Escape' || e.code === 'KeyF' || e.code === 'KeyE') this.closeMenu();
  };

  // ------------------------------------------------------------------ save
  serialize(): PropertiesState {
    return JSON.parse(JSON.stringify(this.state)) as PropertiesState;
  }

  load(o: unknown): void {
    this.state = validateProperties(o);
    // forget world instances: the tidy pass respawns what's stored
    for (const L of this.live.values()) for (const k of SLOT_KINDS) L[k].fill(null);
    this.refresh();
  }

  dispose(): void {
    this.closeMenu();
    this.panel.removeEventListener('click', this.onClick);
    this.panel.remove();
    this.ctx.scene.remove(this.group);
    for (const d of this.disposables) d.dispose();
    const lb = this.ctx.landmarkBlips;
    if (lb) for (const b of this.blips.values()) {
      const i = lb.indexOf(b);
      if (i >= 0) lb.splice(i, 1);
    }
  }
}
