import type { GameContext } from '../core/GameContext';
import { policeBudget } from './wanted';
import { squadSpot } from './armyLogic';

/**
 * 6-7 stars: the army joins the hunt. Squads of soldiers are dropped in around the player
 * (out of sight, 45-70 m away) and engage on sight, up to the wanted level's budget.
 */
export class Army {
  private timer = 4;
  private announced = 0;

  constructor(private ctx: GameContext) {}

  update(dt: number): void {
    const ctx = this.ctx;
    const stars = ctx.wanted.stars;
    const budget = policeBudget(stars).soldiers;
    if (budget <= 0 || ctx.debug.noPolice) {
      this.announced = 0;
      return;
    }
    if (this.announced < stars) {
      this.announced = stars;
      ctx.hud.toast(stars >= 7 ? 'MARTIAL LAW: the army has orders to stop you at any cost' : 'The army has been called in', 'warn');
    }
    this.timer -= dt;
    if (this.timer > 0 || ctx.interiors.inside || ctx.player.mode === 'dead') return;
    this.timer = stars >= 7 ? 5 : 8;
    if (ctx.peds.soldierCount >= budget) return;
    const p = ctx.player.position;
    const spot = squadSpot(p.x, p.z, Math.random(), ctx.layout.half);
    for (let k = 0; k < 3 && ctx.peds.soldierCount < budget; k++) {
      const i = ctx.peds.spawnSoldier(spot.x + (k - 1) * 1.6, spot.z + (k % 2) * 1.4, Math.atan2(p.x - spot.x, p.z - spot.z));
      if (i >= 0) ctx.peds.alertSoldiers(spot.x, spot.z, 6);
    }
  }

  dispose(): void {
    /* nothing to free */
  }
}
