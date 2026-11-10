import * as THREE from 'three';
import type { GameContext } from '../core/GameContext';
import { formatMoney } from './travelLogic';
import {
  SAFEHOUSE_ID, canBuy, cityEntry, createProperties, isOwned, nearestSite, placeProperties, propertiesFor, starterProperty,
  validateProperties, type PropertiesState, type PropertyDef, type PropertySite,
} from './propertyLogic';
import './properties.css';

/** how close (m) to the door marker the F prompt shows */
const DOOR_R = 1.8;
const SALE_COLOR = '#ffd23e';
const OWNED_COLOR = '#3bff9a';

interface Blip { x: number; z: number; color: string; label?: string }

/**
 * Buyable properties (see propertyLogic for the catalogue and placement). Each one has a
 * For Sale sign and a door marker on the sidewalk; walk up and press F to buy it (level +
 * cash permitting). An owned property's door opens the property menu: sleep (save, heal,
 * skip 8 h). After a death you get back up at your nearest owned property.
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
      const mat = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.35, roughness: 0.8, side: THREE.DoubleSide });
      const board = new THREE.Mesh(boardGeo, mat);
      board.position.set(s.sign.x, s.sign.y + 1.75, s.sign.z);
      board.rotation.y = s.sign.yaw;
      this.group.add(post, board);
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
    const p = ctx.player;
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

  /** Extra menu sections (the garage slot list). */
  private menuSections(_s: PropertySite): string {
    return '';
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
    }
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
