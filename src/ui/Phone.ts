import type { GameContext } from '../core/GameContext';
import { clearWanted, STAR_THRESHOLDS } from '../ai/wanted';
import { VEHICLE_MAX_HEALTH } from '../vehicles/damage';
import { formatMoney } from '../world/travelLogic';
import { courierItem } from '../character/gearLogic';
import { CONTACTS, PHONE_COOLDOWN, quote, type ContactId, type PhoneSituation } from './phoneLogic';

/**
 * In-game phone (N): call the mechanic, the lawyer or the doctor (phoneLogic). The game keeps
 * running while it's open; 1-4 pick a contact (or tap the row on a touch screen).
 */
export class Phone {
  open = false;
  private el: HTMLDivElement;
  private cd: Record<ContactId, number> = { mechanic: 0, lawyer: 0, doctor: 0, courier: 0 };
  private redraw = 0;
  private tapped: ContactId | null = null;

  constructor(private ctx: GameContext, container: HTMLElement) {
    this.el = document.createElement('div');
    this.el.style.cssText = 'position:absolute;right:16px;bottom:150px;width:230px;background:#11151c;border:2px solid #2c3442;border-radius:18px;padding:12px 10px 10px;color:#e8edf5;font-size:14px;display:none;box-shadow:0 8px 28px rgba(0,0,0,.5);pointer-events:auto;z-index:6';
    this.el.addEventListener('pointerdown', (e) => {
      const row = (e.target as HTMLElement).closest('[data-c]') as HTMLElement | null;
      if (row) this.tapped = row.dataset.c as ContactId;
    });
    container.appendChild(this.el);
  }

  toggle(): void {
    this.open = !this.open;
    this.el.style.display = this.open ? 'block' : 'none';
    this.redraw = 0.25;
    if (this.open) this.draw();
  }

  private situation(id: ContactId): PhoneSituation {
    const p = this.ctx.player;
    const v = p.vehicle;
    return {
      inVehicle: !!v && !v.exploded,
      carDamage: v ? 1 - v.health / VEHICLE_MAX_HEALTH : 0,
      flat: !!v?.flat,
      speed: v ? v.speed : 0,
      stars: this.ctx.wanted.stars,
      hurt: 1 - p.health / p.maxHealth,
      money: p.money,
      cooldown: this.cd[id],
      hasChute: p.hasChute,
      hasRope: p.hasRope,
    };
  }

  update(dt: number): void {
    const ctx = this.ctx;
    for (const c of CONTACTS) this.cd[c.id] = Math.max(0, this.cd[c.id] - dt);
    if (ctx.input.consume('phone') && !ctx.paused && ctx.player.mode !== 'dead' && !ctx.interiors.inside) this.toggle();
    if (!this.open) return;
    if (ctx.player.mode === 'dead') return this.toggle();
    let pick: ContactId | null = this.tapped;
    this.tapped = null;
    if (ctx.input.consume('weapon1')) pick = 'mechanic';
    if (ctx.input.consume('weapon2')) pick = 'lawyer';
    if (ctx.input.consume('weapon3')) pick = 'doctor';
    if (ctx.input.consume('weapon4')) pick = 'courier';
    if (pick) this.call(pick);
    this.redraw -= dt;
    if (this.redraw <= 0) {
      this.redraw = 0.25;
      this.draw();
    }
  }

  private call(id: ContactId): void {
    const ctx = this.ctx;
    const q = quote(id, this.situation(id));
    const country = ctx.theme.country;
    if (!q.ok) {
      ctx.hud.toast(`${CONTACTS.find((c) => c.id === id)!.name}: ${q.why}.`, 'warn');
      return;
    }
    ctx.player.money -= q.price;
    this.cd[id] = PHONE_COOLDOWN[id];
    const cost = formatMoney(q.price, country);
    if (id === 'mechanic') {
      ctx.player.vehicle?.repair();
      ctx.hud.toast(`Mechanic: good as new (−${cost}).`, 'info');
    } else if (id === 'lawyer') {
      const w = ctx.wanted;
      const stars = w.stars - 1;
      if (stars <= 0) {
        clearWanted(w);
        ctx.progress.forgetChase();
      } else {
        w.stars = stars;
        w.heat = STAR_THRESHOLDS[stars] + 1;
      }
      ctx.bus.emit('wantedChanged', { stars: w.stars });
      ctx.hud.toast(`Lawyer: "A misunderstanding, officer." One star gone (−${cost}).`, 'info');
    } else if (id === 'courier') {
      const item = courierItem(ctx.player.hasChute, ctx.player.hasRope);
      if (item === 'chute') ctx.player.hasChute = true;
      else ctx.player.hasRope = true;
      ctx.hud.toast(item === 'chute' ? `Courier: one parachute, packed (−${cost}). Space in the air pulls the cord.` : `Courier: grappling rope (−${cost}). Aim at a roof edge and press Z.`, 'info');
    } else {
      ctx.player.health = ctx.player.maxHealth;
      ctx.hud.toast(`Doctor: patched up (−${cost}).`, 'info');
    }
    this.redraw = 0;
  }

  private draw(): void {
    const country = this.ctx.theme.country;
    let html = '<div style="text-align:center;font-weight:700;letter-spacing:.08em;margin-bottom:8px;opacity:.8">📱 CONTACTS</div>';
    CONTACTS.forEach((c, i) => {
      const q = quote(c.id, this.situation(c.id));
      html += `<div data-c="${c.id}" style="display:flex;align-items:center;gap:8px;padding:8px;margin-top:4px;border-radius:10px;background:${q.ok ? '#1d2735' : '#161b23'};opacity:${q.ok ? 1 : 0.6};cursor:pointer"><kbd>${i + 1}</kbd><span style="font-size:18px">${c.icon}</span><span style="flex:1"><b>${c.id === 'courier' ? (courierItem(this.ctx.player.hasChute, this.ctx.player.hasRope) === 'rope' ? 'Courier: rope' : 'Courier: parachute') : c.name}</b><br><span style="font-size:12px;opacity:.75">${q.ok ? formatMoney(q.price, country) : q.why}</span></span></div>`;
    });
    html += '<div style="text-align:center;font-size:12px;opacity:.6;margin-top:8px"><kbd>N</kbd> put away</div>';
    this.el.innerHTML = html;
  }

  dispose(): void {
    this.el.remove();
  }
}
