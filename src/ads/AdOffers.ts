import type { GameContext } from '../core/GameContext';
import { clearWanted } from '../ai/wanted';
import { WEAPON_ORDER, WEAPONS } from '../combat/weapons/configs';
import { VEHICLE_MAX_HEALTH } from '../vehicles/damage';
import { formatMoney } from '../world/travelLogic';
import { afterJob, blockedReason, type FreeStuff, OFFER_SEC, waitText } from './offerLogic';

/**
 * Ads the player asks for: "double your pay" for a few seconds after a job (Y, or tap it) and the
 * free-stuff buttons in the pause menu. Talks only to AdManager.
 */
export class AdOffers {
  private el: HTMLButtonElement;
  private left = 0;
  private pay = 0;
  private ignored = false;
  private busy = false;

  constructor(private ctx: GameContext, container: HTMLElement) {
    this.el = document.createElement('button');
    this.el.className = 'hud-offer';
    this.el.onclick = () => this.take();
    container.appendChild(this.el);
  }

  /** a job just paid out */
  jobDone(pay: number): void {
    const { ads, theme } = this.ctx;
    const what = afterJob(pay, this.ignored, this.usable('doublePay'), ads.canShow('missionComplete') === null);
    if (what === 'break') {
      this.ignored = false;
      void ads.request('missionComplete');
    } else if (what === 'offer') {
      this.pay = pay;
      this.left = OFFER_SEC;
      this.ignored = true; // until they take it
      this.el.innerHTML = `<kbd>Y</kbd> <b>Double it</b> <span>+${formatMoney(pay, theme.country)} · ${ads.isPremium() ? 'Sasta Pass' : 'watch an ad'}</span><i></i>`;
      this.el.classList.add('show');
    }
  }

  private usable(slot: 'doublePay' | FreeStuff): boolean {
    const why = this.ctx.ads.canShow(slot);
    return why === null || why === 'premium';
  }

  private hide(): void {
    this.left = 0;
    this.el.classList.remove('show');
  }

  private take(): void {
    if (this.left <= 0 || this.busy) return;
    const ctx = this.ctx, pay = this.pay;
    this.hide();
    this.busy = true;
    this.ignored = false;
    void ctx.ads.request('doublePay').then((r) => {
      this.busy = false;
      if (r.rewarded) {
        ctx.player.money += pay;
        ctx.audio.pickup('cash');
        ctx.hud.toast(`Pay doubled: +${formatMoney(pay, ctx.theme.country)}`, 'info');
      } else ctx.hud.toast(r.shown ? 'Closed early: no bonus this time' : 'No ad available right now', 'info');
    });
  }

  /** pause menu: watch an ad for `slot`; resolves with what to tell the player */
  async claim(slot: FreeStuff): Promise<string> {
    const ctx = this.ctx;
    if (this.busy) return 'One at a time';
    const v = ctx.player.vehicle;
    const no = blockedReason(slot, { stars: ctx.wanted.stars, car: !!v, carDamaged: !!v && v.health < VEHICLE_MAX_HEALTH * 0.98, armed: WEAPON_ORDER.some((id) => ctx.combat.owned[id]) });
    if (no) return no;
    this.busy = true;
    const r = await ctx.ads.request(slot);
    this.busy = false;
    if (!r.rewarded) return r.skippedReason === 'cooldown' ? waitText(ctx.ads.cooldownLeft(slot)) : r.shown ? 'Closed early: no reward' : 'No ad available right now';
    const pass = r.skippedReason === 'premium' ? ' (Sasta Pass: no ad)' : '';
    switch (slot) {
      case 'refillAmmo':
        for (const id of WEAPON_ORDER) if (ctx.combat.owned[id]) ctx.combat.states[id].reserve = WEAPONS[id].maxReserve;
        return `Ammo refilled${pass}`;
      case 'freeCoins':
        ctx.player.coins += r.reward?.amount ?? 0;
        return `+${r.reward?.amount ?? 0} coins${pass}`;
      case 'repairCar':
        v?.repair();
        return `Good as new${pass}`;
      case 'loseHeat':
        clearWanted(ctx.wanted);
        return `The trail went cold${pass}`;
    }
  }

  update(dt: number): void {
    if (this.left <= 0) return;
    if (this.ctx.input.consume('adOffer')) return this.take();
    this.left -= dt;
    this.el.style.setProperty('--left', String(Math.max(0, this.left / OFFER_SEC)));
    if (this.left <= 0) this.hide();
  }

  dispose(): void {
    this.el.remove();
  }
}
