import type { GameContext } from '../core/GameContext';
import { WEAPONS, WEAPON_ORDER, type WeaponId } from '../combat/weapons/configs';

/** Which slot (index) a mouse flick at (dx, dy) picks on an n-slot wheel, slot 0 at the top, clockwise. -1 = no pick. */
export function wheelSlot(dx: number, dy: number, n: number, dead = 25): number {
  if (Math.hypot(dx, dy) < dead || n <= 0) return -1;
  // screen coords: +y is down; angle 0 = up, increasing clockwise
  const a = (Math.atan2(dx, -dy) + Math.PI * 2) % (Math.PI * 2);
  return Math.round(a / ((Math.PI * 2) / n)) % n;
}

/**
 * Weapon wheel: hold Tab, flick the mouse toward a gun, release to equip it. Time slows
 * while it's open (GTA style) and the camera doesn't turn. Guns you don't own yet are greyed out.
 */
export class WeaponWheel {
  open = false;
  private root: HTMLDivElement;
  private slots: HTMLDivElement[] = [];
  private dx = 0;
  private dy = 0;
  private pick = -1;

  constructor(private ctx: GameContext, container: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'wwheel';
    const n = WEAPON_ORDER.length;
    WEAPON_ORDER.forEach((id, i) => {
      const a = (i / n) * Math.PI * 2;
      const s = document.createElement('div');
      s.className = 'wwheel-slot';
      s.style.left = `${50 + Math.sin(a) * 34}%`;
      s.style.top = `${50 - Math.cos(a) * 34}%`;
      s.innerHTML = `<b>${WEAPONS[id].name}</b><small></small>`;
      this.root.appendChild(s);
      this.slots.push(s);
    });
    const hint = document.createElement('div');
    hint.className = 'wwheel-hint';
    hint.textContent = 'Move the mouse to choose, release Tab';
    this.root.appendChild(hint);
    container.appendChild(this.root);
  }

  /**
   * Per frame, before the camera reads mouse look. Returns the time scale to use
   * (slow motion while the wheel is open).
   */
  update(): number {
    const ctx = this.ctx;
    const p = ctx.player;
    const can = !ctx.paused && (p.mode === 'onFoot' || p.mode === 'driving');
    const held = can && ctx.input.isHeld('weaponWheel');
    if (held && !this.open) {
      this.open = true;
      this.dx = this.dy = 0;
      this.pick = WEAPON_ORDER.indexOf(ctx.combat.current);
      this.root.classList.add('show');
    }
    if (!this.open) return 1;
    if (!held) {
      // release: equip the highlighted gun
      this.open = false;
      this.root.classList.remove('show');
      const id = WEAPON_ORDER[this.pick] as WeaponId | undefined;
      if (id && ctx.combat.owned[id] && id !== ctx.combat.current) ctx.combat.switchTo(id);
      return 1;
    }
    const [mx, my] = ctx.input.consumeLook(); // the camera gets nothing while the wheel is up
    this.dx = Math.max(-120, Math.min(120, this.dx + mx));
    this.dy = Math.max(-120, Math.min(120, this.dy + my));
    const s = wheelSlot(this.dx, this.dy, WEAPON_ORDER.length);
    if (s >= 0) this.pick = s;
    WEAPON_ORDER.forEach((id, i) => {
      const el = this.slots[i];
      const owned = ctx.combat.owned[id];
      el.classList.toggle('on', i === this.pick);
      el.classList.toggle('locked', !owned);
      const st = ctx.combat.states[id];
      el.lastElementChild!.textContent = owned ? `${st.mag} / ${st.reserve}` : 'Not owned';
    });
    return 0.25;
  }

  dispose(): void {
    this.root.remove();
  }
}
