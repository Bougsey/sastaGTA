import type { GameContext } from '../core/GameContext';
import { clearWanted, MAX_HEAT, noteSighting, ON_FOOT, STAR_THRESHOLDS } from './wanted';
import { BRIBE_COOLDOWN, BRIBE_REACH, bribeLine, bribePrice, MAX_BRIBE_STARS, tryBribe } from './bribeLogic';
import { formatMoney } from '../world/travelLogic';

/**
 * F next to a cop while you have 1-2 stars: offer a bribe (bribeLogic). Runs before the player
 * in the fixed step so it gets the F press first; shows its offer through `prompt`.
 */
export class Bribe {
  prompt = '';
  private cooldown = 0;

  constructor(private ctx: GameContext) {}

  /** a cop on foot within reach, or a stopped police car right next to you (the window rolls down) */
  private nearCop(): boolean {
    const ctx = this.ctx;
    const pl = ctx.player.position;
    for (const v of ctx.vehicles.list) {
      if (v.driver !== 'police' || v.exploded || v.cfg.heli || v.cfg.boat || Math.abs(v.speed) > 3) continue;
      if ((v.position.x - pl.x) ** 2 + (v.position.z - pl.z) ** 2 < 4.2 * 4.2) return true;
    }
    return this.nearFootCop() >= 0;
  }

  private nearFootCop(): number {
    const ctx = this.ctx;
    const pl = ctx.player.position;
    let best = -1, bd = BRIBE_REACH * BRIBE_REACH;
    const peds = ctx.peds.peds;
    for (let i = 0; i < peds.length; i++) {
      const p = peds[i];
      if (!p.active || p.role !== 'cop' || p.state === 'dead') continue;
      const d = (p.x - pl.x) ** 2 + (p.z - pl.z) ** 2;
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    return best;
  }

  update(dt: number): void {
    const ctx = this.ctx;
    this.prompt = '';
    this.cooldown = Math.max(0, this.cooldown - dt);
    const stars = ctx.wanted.stars;
    if (stars <= 0 || stars > MAX_BRIBE_STARS || ctx.player.mode !== 'onFoot' || this.cooldown > 0 || ctx.paused) return;
    if (!this.nearCop()) return;
    const country = ctx.theme.country;
    const price = bribePrice(stars, country);
    this.prompt = `<kbd>F</kbd> Bribe the officer (${formatMoney(price, country)})`;
    if (!ctx.input.consume('interact')) return;
    const outcome = tryBribe(stars, country, ctx.player.money, Math.random());
    if (outcome === 'broke') {
      ctx.hud.toast(`You can't afford it (${formatMoney(price, country)}).`, 'warn');
      this.cooldown = 2;
      return;
    }
    if (outcome === 'accepted') {
      ctx.player.money -= price;
      clearWanted(ctx.wanted);
      ctx.progress.forgetChase();
      ctx.bus.emit('wantedChanged', { stars: 0 });
      ctx.hud.toast(`${bribeLine(country, true, Math.random())} (−${formatMoney(price, country)}, wanted cleared)`, 'info');
      ctx.bus.emit('stat', { id: 'bribes' });
      this.cooldown = 3;
    } else {
      // one more star, and they know exactly where you are
      const w = ctx.wanted;
      w.stars = Math.min(5, stars + 1);
      w.heat = Math.min(MAX_HEAT, Math.max(w.heat, STAR_THRESHOLDS[w.stars] + 1));
      noteSighting(w, ctx.player.position.x, ctx.player.position.z);
      w.knownLook = ON_FOOT;
      ctx.bus.emit('wantedChanged', { stars: w.stars });
      ctx.hud.toast(bribeLine(country, false, Math.random()), 'warn');
      this.cooldown = BRIBE_COOLDOWN;
    }
  }

  dispose(): void {}
}
