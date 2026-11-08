import type { GameContext } from '../core/GameContext';
import type { Vehicle } from '../vehicles/Vehicle';
import { onIsland } from './harborLogic';

const BOAT_COLORS = [0xf4f4f0, 0xf4f4f0, 0x1f4e8c, 0xc8282c, 0x1c1c1c, 0x2a8c7a];
const AWAY = 70;

/**
 * Harbor upkeep: keeps a speedboat moored at each mooring (respawned while you're away,
 * like the garage), and reports harbor secrets (landing on the island, sinking a car).
 */
export class HarborSystem {
  private boats: (Vehicle | null)[];
  private timer = 0;
  private wasOnIsland = false;

  constructor(private ctx: GameContext) {
    this.boats = ctx.city.harbor.moorings.map(() => null);
    this.restock(true);
  }

  private restock(initial: boolean): void {
    const ctx = this.ctx;
    const p = ctx.player.position;
    ctx.city.harbor.moorings.forEach((m, i) => {
      const b = this.boats[i];
      const alive = b && ctx.vehicles.list.includes(b) && !b.exploded;
      const dm = Math.hypot(p.x - m.x, p.z - m.z);
      if (!initial && dm < AWAY) return;
      if (alive) {
        // left somewhere else, nobody near it: tow it home
        const away = Math.hypot(b.position.x - m.x, b.position.z - m.z);
        const playerOn = ctx.player.vehicle === b;
        if (away < 8 || playerOn || b.position.distanceTo(p) < 150) return;
        ctx.vehicles.remove(b);
      }
      if (ctx.vehicles.list.some((o) => Math.hypot(o.position.x - m.x, o.position.z - m.z) < 5)) return;
      this.boats[i] = ctx.vehicles.spawn('boat', m.x, m.z, m.yaw, BOAT_COLORS[i % BOAT_COLORS.length]);
    });
  }

  /** Fixed step. */
  update(dt: number): void {
    const ctx = this.ctx;
    this.timer -= dt;
    if (this.timer <= 0) {
      this.timer = 2;
      this.restock(false);
    }
    // secret: set foot on the lighthouse island
    const p = ctx.player.position;
    const on = ctx.player.mode === 'onFoot' && onIsland(ctx.city.harbor, p.x, p.z) && p.y > 0.5;
    if (on && !this.wasOnIsland) ctx.bus.emit('stat', { id: 'island' });
    this.wasOnIsland = on;
  }

  dispose(): void {
    this.boats.length = 0;
  }
}
