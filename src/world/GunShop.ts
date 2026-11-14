import * as THREE from 'three';
import type { GameContext } from '../core/GameContext';
import type { DoorInfo } from './City';
import { WEAPONS } from '../combat/weapons/configs';
import { addAmmo } from '../combat/weapons/WeaponState';
import { addArmor } from '../combat/armorLogic';
import { BUY_MESSAGES, canBuy, GUN_SHOP_NAME, gunShopCatalog, gunShopLot, itemPrice, type Buyer, type GunShopItem } from '../shop/gunShopLogic';

const CURB = 0.18;
const BLIP_COLOR = '#ff5a3c';

/**
 * Liberty Arms, the gun store (only in cities whose theme has `landmarks.gunShop`).
 * One downtown shop gets a storefront sign, a door marker and a map blip; its door leads
 * to the 'gunshop' interior (world/Interiors). Talking to the clerk opens the counter:
 * guns, ammo packs and body armour, bought with the mouse or the number keys. No sales
 * while you're wanted (rules in shop/gunShopLogic).
 */
export class GunShop {
  readonly door: DoorInfo | null = null;
  readonly items: GunShopItem[] = gunShopCatalog();
  counterOpen = false;
  private group = new THREE.Group();
  private disposables: { dispose(): void }[] = [];
  private arrow: THREE.Mesh | null = null;
  private panel: HTMLDivElement;
  private list: HTMLDivElement;
  private status: HTMLDivElement;
  private queued: number[] = [];
  private t = 0;

  constructor(private ctx: GameContext, container: HTMLElement) {
    const lot = gunShopLot(ctx.layout);
    const door = lot ? ctx.city.doors.find((d) => d.lot === lot) ?? null : null;
    if (door && lot?.door) {
      door.enterable = true;
      door.interior = 'gunshop';
      lot.door.enterable = true;
      this.door = door;
      this.buildFront(door);
      (ctx.landmarkBlips ??= []).push({ x: door.position.x, z: door.position.z, color: BLIP_COLOR, label: GUN_SHOP_NAME.toUpperCase() });
    }
    ctx.scene.add(this.group);

    this.panel = document.createElement('div');
    this.panel.className = 'gunshop';
    this.panel.innerHTML = `<h2>${GUN_SHOP_NAME}</h2><p class="gunshop-sub">"Protect what's yours." Click an item or press its number.</p>
      <div class="gunshop-list"></div><div class="gunshop-status"></div>
      <button class="gunshop-close" data-close>Leave the counter <kbd>E</kbd></button>`;
    this.list = this.panel.querySelector('.gunshop-list')!;
    this.status = this.panel.querySelector('.gunshop-status')!;
    this.panel.addEventListener('click', this.onClick);
    container.appendChild(this.panel);
  }

  /** Storefront: a lit sign over the door and a door marker (red, so it stands out from the corner stores). */
  private buildFront(d: DoorInfo): void {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 128;
    const g = c.getContext('2d')!;
    g.fillStyle = '#1b1d22';
    g.fillRect(0, 0, 512, 128);
    g.strokeStyle = '#d9b44a';
    g.lineWidth = 6;
    g.strokeRect(6, 6, 500, 116);
    g.fillStyle = '#f2efe6';
    g.font = 'bold 64px Georgia, serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(GUN_SHOP_NAME.toUpperCase(), 256, 54);
    g.fillStyle = '#ff5a3c';
    g.font = '600 24px system-ui, sans-serif';
    g.fillText('GUNS  •  AMMO  •  ARMOR', 256, 100);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
    const geo = new THREE.PlaneGeometry(5.2, 1.3);
    const yaw = Math.atan2(d.normal.x, d.normal.z);
    const sign = new THREE.Mesh(geo, mat);
    // the door marker sits 0.9 m out from the facade; the sign hangs just off the wall
    sign.position.set(d.position.x - d.normal.x * 0.72, CURB + 4.3, d.position.z - d.normal.z * 0.72);
    sign.rotation.y = yaw;
    this.group.add(sign);
    const ringGeo = new THREE.TorusGeometry(0.55, 0.06, 6, 24).rotateX(Math.PI / 2);
    const glow = new THREE.MeshBasicMaterial({ color: 0xff6a3c, toneMapped: false, transparent: true, opacity: 0.85 });
    const ring = new THREE.Mesh(ringGeo, glow);
    ring.position.copy(d.position).y += 0.08;
    const arrowGeo = new THREE.ConeGeometry(0.25, 0.5, 4).rotateX(Math.PI);
    const arrow = new THREE.Mesh(arrowGeo, glow);
    arrow.position.copy(d.position).y += 2.9;
    this.arrow = arrow;
    this.group.add(ring, arrow);
    this.disposables.push(tex, mat, geo, ringGeo, glow, arrowGeo);
  }

  // ------------------------------------------------------------ counter UI
  private buyer(): Buyer {
    const { combat, player, wanted } = this.ctx;
    return {
      money: player.money,
      stars: wanted.stars,
      owned: combat.owned,
      reserve: { pistol: combat.states.pistol.reserve, rifle: combat.states.rifle.reserve, shotgun: combat.states.shotgun.reserve, smg: combat.states.smg.reserve, sniper: combat.states.sniper.reserve, rpg: combat.states.rpg.reserve },
      armor: player.armor,
      chute: player.hasChute,
      rope: player.hasRope,
    };
  }

  openCounter(): void {
    if (this.counterOpen) return;
    const ctx = this.ctx;
    this.counterOpen = true;
    ctx.input.enabled = false;
    this.renderList();
    this.status.textContent = ctx.wanted.stars > 0 ? BUY_MESSAGES.wanted : 'What can I get you?';
    this.panel.classList.add('show');
    window.addEventListener('keydown', this.onKey, true);
    if (document.pointerLockElement) document.exitPointerLock();
  }

  closeCounter(): void {
    if (!this.counterOpen) return;
    this.counterOpen = false;
    this.panel.classList.remove('show');
    window.removeEventListener('keydown', this.onKey, true);
    this.ctx.input.enabled = true;
    this.ctx.input.clearLatched();
    this.ctx.input.requestPointerLock();
  }

  private renderList(): void {
    const b = this.buyer();
    this.list.innerHTML = this.items
      .map((it, i) => {
        const r = canBuy(it, b);
        const tag = r === 'ok' ? `$${itemPrice(it, b)}` : r === 'owned' ? 'Owned' : r === 'full' ? 'Full' : `$${itemPrice(it, b)}`;
        const key = `<kbd>${i < 9 ? i + 1 : i === 9 ? 0 : i === 10 ? '-' : i === 11 ? '=' : ''}</kbd>`;
        return `<button data-i="${i}" class="${r === 'ok' ? '' : 'no'}">${key}<span>${it.label}</span><b>${tag}</b></button>`;
      })
      .join('');
  }

  private onClick = (e: MouseEvent) => {
    const btn = (e.target as HTMLElement).closest('button');
    if (!btn) return;
    if (btn.dataset.close !== undefined) return this.closeCounter();
    if (btn.dataset.i !== undefined) this.queued.push(Number(btn.dataset.i));
  };

  /** While the counter is open it owns the keyboard (capture phase, before the game's Input). */
  private onKey = (e: KeyboardEvent) => {
    if (!this.counterOpen) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    if (e.repeat) return;
    if (e.code === 'Escape' || e.code === 'KeyE' || e.code === 'KeyF' || e.code === 'Enter') return this.closeCounter();
    const m = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
    if (m) this.queued.push(Number(m[1]) - 1);
    else if (e.code === 'Digit0' || e.code === 'Numpad0') this.queued.push(9);
    else if (e.code === 'Minus' || e.code === 'NumpadSubtract') this.queued.push(10);
    else if (e.code === 'Equal' || e.code === 'NumpadAdd') this.queued.push(11);
  };

  /** Fixed step: apply queued purchases (UI clicks only queue them). */
  update(dt: number): void {
    this.t += dt;
    if (this.counterOpen && this.ctx.interiors.inside?.id !== 'gunshop') this.closeCounter();
    while (this.queued.length) this.buy(this.queued.shift()!);
  }

  private buy(i: number): void {
    const it = this.items[i];
    if (!it || !this.counterOpen) return;
    const ctx = this.ctx;
    const b = this.buyer();
    const r = canBuy(it, b);
    if (r !== 'ok') {
      this.status.textContent = BUY_MESSAGES[r];
      ctx.audio.dryFire();
      return;
    }
    ctx.player.money -= itemPrice(it, b);
    const { combat } = ctx;
    if (it.kind === 'gun' && it.weapon) {
      const w = it.weapon;
      combat.owned[w] = true;
      combat.states[w].mag = WEAPONS[w].magSize;
      addAmmo(combat.states[w], WEAPONS[w], it.amount);
      combat.switchTo(w);
      this.status.textContent = `${it.label}: good choice. It's loaded.`;
    } else if (it.kind === 'ammo' && it.weapon) {
      addAmmo(combat.states[it.weapon], WEAPONS[it.weapon], it.amount);
      this.status.textContent = `${it.amount} rounds of ${WEAPONS[it.weapon].name} ammo.`;
    } else if (it.kind === 'armor') {
      ctx.player.armor = addArmor(ctx.player.armor, it.amount);
      this.status.textContent = 'Vest on. Try not to test it.';
    } else if (it.id === 'gear:chute') {
      ctx.player.hasChute = true;
      this.status.textContent = 'Parachute packed. Space in the air pulls the cord.';
    } else if (it.id === 'gear:rope') {
      ctx.player.hasRope = true;
      this.status.textContent = 'Grappling rope. Aim at a roof edge and press Z.';
    }
    ctx.audio.reload();
    this.renderList();
  }

  /** Render: bob the door arrow. */
  render(_dt: number): void {
    if (this.arrow) this.arrow.position.y = (this.door?.position.y ?? 0) + 2.9 + Math.sin(this.t * 3) * 0.12;
  }

  /** Debug: stand outside the door. Fixed step only (teleports). */
  debugGoto(): void {
    const d = this.door;
    if (!d || this.ctx.player.inVehicle) return;
    this.ctx.interiors.reset();
    this.ctx.player.teleport(d.position.x + d.normal.x * 2.5, d.position.z + d.normal.z * 2.5);
    const yaw = Math.atan2(-d.normal.x, -d.normal.z);
    this.ctx.player.yaw = yaw;
    this.ctx.cameraRig.yaw = yaw;
  }

  dispose(): void {
    this.closeCounter();
    this.panel.remove();
    this.ctx.scene.remove(this.group);
    for (const d of this.disposables) d.dispose();
  }
}
