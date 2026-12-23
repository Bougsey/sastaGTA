import * as THREE from 'three';
import type { GameContext } from '../core/GameContext';
import { PLAYER_APPEARANCE } from '../character/CharacterRig';
import { radialTexture } from '../world/materials';
import type { Vehicle } from '../vehicles/Vehicle';
import { buyItem, createShop, equipItem, equippedItem, itemById, SHOP_ITEMS, validateShop, type ShopKind, type ShopState } from './shopLogic';

const KIND_TITLES: Record<ShopKind, string> = { paint: 'Car paint', underglow: 'Neon underglow', outfit: 'Outfits' };
const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;
const _c = new THREE.Color();
const _p = new THREE.Vector3();

/**
 * Coin shop (cosmetics): car paint for whatever you drive, an underglow under your car,
 * and outfit colours for your character. Pure rules live in `shopLogic.ts`.
 */
export class ShopSystem {
  state: ShopState = createShop();
  private painted = new WeakSet<Vehicle>();
  private paintedWith = new WeakMap<Vehicle, string>();
  private glow: THREE.Mesh;
  private glowTex: THREE.CanvasTexture;
  private glowMat: THREE.MeshBasicMaterial;
  private glowGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  private time = 0;
  private outfitApplied: string | undefined = 'unset';

  constructor(private ctx: GameContext) {
    this.glowTex = radialTexture(128);
    this.glowMat = new THREE.MeshBasicMaterial({ map: this.glowTex, color: 0x22e6ff, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    this.glow = new THREE.Mesh(this.glowGeo, this.glowMat);
    this.glow.renderOrder = 3;
    this.glow.visible = false;
    ctx.scene.add(this.glow);
  }

  /** Fixed step: apply paint to the car you're driving, outfit to the player. */
  update(_dt: number): void {
    const ctx = this.ctx;
    const p = ctx.player;
    const v = p.mode === 'driving' ? p.vehicle : null;
    const paint = equippedItem(this.state, 'paint');
    if (v && paint && v.cfg.id !== 'police' && this.paintedWith.get(v) !== paint.id) {
      const m = v.parts.bodyMat;
      m.color.setHex(paint.color);
      m.metalness = paint.metallic ? 0.95 : 0.55;
      m.roughness = paint.metallic ? 0.18 : 0.35;
      this.painted.add(v);
      this.paintedWith.set(v, paint.id);
    }
    const fit = this.state.equipped.outfit;
    if (fit !== this.outfitApplied) {
      this.outfitApplied = fit;
      const it = fit ? itemById(fit) : undefined;
      const m = p.model;
      m.recolor?.('shirt', it ? it.color : PLAYER_APPEARANCE.shirt);
      m.recolor?.('sleeve', it?.sleeve ?? (it ? it.color : PLAYER_APPEARANCE.sleeve));
      m.recolor?.('pants', it?.pants ?? PLAYER_APPEARANCE.pants);
    }
  }

  /** re-dress the player with the equipped outfit (after the character creator changed colours) */
  reapplyOutfit(): void {
    this.outfitApplied = 'unset';
  }

  /** Render: underglow follows the player's car on the ground. */
  render(dt: number): void {
    this.time += dt;
    const p = this.ctx.player;
    const v = p.mode === 'driving' || p.mode === 'entering' || p.mode === 'exiting' ? p.vehicle : null;
    const g = equippedItem(this.state, 'underglow');
    this.glow.visible = !!(v && g && !v.exploded);
    if (!this.glow.visible || !v || !g) return;
    v.parts.root.getWorldPosition(_p);
    this.glow.position.set(_p.x, Math.max(0.04, _p.y - v.cfg.halfExtents[1] - 0.35), _p.z);
    this.glow.rotation.y = Math.atan2(v.parts.root.matrixWorld.elements[8], v.parts.root.matrixWorld.elements[10]);
    const [hx, , hz] = v.cfg.halfExtents;
    this.glow.scale.set(hx * 3.6, 1, hz * 2.8);
    if (g.rainbow) this.glowMat.color.copy(_c.setHSL((this.time * 0.25) % 1, 1, 0.55));
    else this.glowMat.color.setHex(g.color);
    // brighter at night
    this.glowMat.opacity = 0.55 + this.ctx.env.night * 0.4;
  }

  buy(id: string): string {
    const r = buyItem(this.state, id, this.ctx.player.coins, !!this.ctx.online?.premium);
    if (r.ok) {
      this.ctx.player.coins = r.coins;
      this.ctx.audio.pickup('coin');
      return `Bought ${itemById(id)!.name}`;
    }
    return r.reason === 'poor' ? 'Not enough coins' : r.reason === 'owned' ? 'Already owned' : r.reason === 'premium' ? 'Sasta Pass only (Profile tab)' : 'Unknown item';
  }

  equip(id: string): void {
    equipItem(this.state, id);
  }

  /** Pause-menu Shop tab. */
  renderInto(panel: HTMLElement): void {
    const s = this.state;
    const coins = this.ctx.player.coins;
    const kinds: ShopKind[] = ['paint', 'underglow', 'outfit'];
    panel.innerHTML = `
      <div class="shop">
        <div class="shop-balance"><i></i> ${coins.toLocaleString()} coins <small>Earn coins by levelling up (XP from stunts, escapes and jobs), unlocking secrets and finding hidden stashes.</small>${this.ctx.online?.paymentsEnabled ? ' <button data-coins="1">Get coins</button>' : ''}</div>
        ${kinds.map((k) => `
          <h3>${KIND_TITLES[k]}</h3>
          <div class="shop-grid">
            ${SHOP_ITEMS.filter((i) => i.kind === k && (!i.premium || this.ctx.online?.configured || this.ctx.online?.paymentsEnabled)).map((i) => {
              const owned = s.owned.includes(i.id);
              const on = s.equipped[k] === i.id;
              const sw = i.rainbow ? 'linear-gradient(90deg,#f33,#fd3,#3f6,#3cf,#93f)' : i.kind === 'outfit' ? `linear-gradient(180deg,${hex(i.color)} 55%,${hex(i.pants ?? i.color)} 55%)` : hex(i.color);
              const btn = owned ? `<button data-equip="${i.id}" class="${on ? 'on' : ''}">${on ? 'Equipped' : 'Equip'}</button>`
                : i.premium ? `<button data-buy="${i.id}" ${this.ctx.online?.premium ? '' : 'disabled'}>★ Pass</button>`
                : `<button data-buy="${i.id}" ${coins < i.price ? 'disabled' : ''}><i></i> ${i.price}</button>`;
              return `<div class="shop-item${on ? ' on' : ''}"><span class="sw" style="background:${sw}"></span><b>${i.name}</b>${btn}</div>`;
            }).join('')}
          </div>`).join('')}
        <div class="menu-flash"></div>
      </div>`;
    panel.querySelector('.shop')!.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (!b) return;
      if (b.dataset.coins) return this.ctx.online?.openPass();
      let msg = '';
      if (b.dataset.buy) msg = this.buy(b.dataset.buy);
      else if (b.dataset.equip) this.equip(b.dataset.equip);
      this.renderInto(panel);
      if (msg) {
        const f = panel.querySelector('.menu-flash');
        if (f) {
          f.textContent = msg;
          f.classList.add('show');
          setTimeout(() => f.classList.remove('show'), 1600);
        }
      }
    });
  }

  serialize(): ShopState {
    return { owned: [...this.state.owned], equipped: { ...this.state.equipped } };
  }

  load(data: unknown): void {
    this.state = validateShop(data);
    this.outfitApplied = 'unset';
    this.paintedWith = new WeakMap();
  }

  dispose(): void {
    this.ctx.scene.remove(this.glow);
    this.glowGeo.dispose();
    this.glowMat.dispose();
    this.glowTex.dispose();
  }
}
