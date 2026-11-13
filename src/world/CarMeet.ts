import type { GameContext } from '../core/GameContext';
import type { Vehicle } from '../vehicles/Vehicle';
import { MEET_DIST, MEET_TIME, meetLineup, nextMeet } from './carMeetLogic';
import { districtName } from './themeHelpers';
import { districtAt } from './CityGen';

/**
 * A car meet now and then (carMeetLogic): a row of parked fast cars along a street near the
 * player with their owners around, a blip on the minimap. Cars nobody took are tidied away
 * when it ends (if you're not looking).
 */
export class CarMeet {
  readonly blip = { x: 0, z: 0, color: '#ff8a1f', active: false };
  private timer = nextMeet(Math.random()) * 0.4;
  private t = 0;
  private cars: Vehicle[] = [];

  constructor(private ctx: GameContext) {}

  /** debug: start one now */
  trigger(): boolean {
    this.end();
    return this.start();
  }

  private start(): boolean {
    const ctx = this.ctx;
    const L = ctx.layout;
    const pl = ctx.player.position;
    const cands = L.nodes.filter((n) => {
      const d = Math.hypot(n.x - pl.x, n.z - pl.z);
      return d > MEET_DIST[0] && d < MEET_DIST[1] && n.neighbors.length > 0;
    });
    if (!cands.length) return false;
    const n = cands[Math.floor(Math.random() * cands.length)];
    const nb = L.nodes[n.neighbors[Math.floor(Math.random() * n.neighbors.length)]];
    const len = Math.hypot(nb.x - n.x, nb.z - n.z) || 1;
    const ax = (nb.x - n.x) / len, az = (nb.z - n.z) / len;
    // along the kerb on one side, nose-to-tail, starting past the junction
    const lat = L.roadWidth / 2 - 1.4;
    const lx = -az * lat, lz = ax * lat;
    const yaw = Math.atan2(ax, az);
    const lineup = meetLineup(4 + Math.floor(Math.random() * 2), Math.random);
    lineup.forEach((c, i) => {
      const along = 14 + i * 6;
      const v = ctx.vehicles.spawn(c.id, n.x + ax * along + lx, n.z + az * along + lz, yaw, c.color);
      v.driver = 'none';
      this.cars.push(v);
    });
    // the owners, standing about on the pavement
    for (let k = 0; k < 4; k++) ctx.peds.spawnOnPavement(n.x + ax * (16 + k * 6) + lx * 1.5, n.z + az * (16 + k * 6) + lz * 1.5);
    const mid = 14 + lineup.length * 3;
    this.blip.x = n.x + ax * mid + lx;
    this.blip.z = n.z + az * mid + lz;
    this.blip.active = true;
    this.t = MEET_TIME;
    const d = districtAt(ctx.layout, this.blip.x, this.blip.z);
    ctx.hud.toast(`Car meet in ${districtName(ctx.theme, d)}: ${lineup.length} hot rides parked up (orange blip).`, 'info');
    return true;
  }

  private end(): void {
    const ctx = this.ctx;
    for (const v of this.cars) {
      if (v.driver !== 'none' || ctx.player.vehicle === v || v.exploded) continue;
      if (v.position.distanceTo(ctx.player.position) > 60) ctx.vehicles.remove(v);
    }
    this.cars = [];
    this.blip.active = false;
  }

  update(dt: number): void {
    const ctx = this.ctx;
    if (this.blip.active) {
      this.t -= dt;
      // the blip goes once you've taken one of the cars
      if (this.cars.some((v) => v === ctx.player.vehicle)) this.blip.active = false;
      if (this.t <= 0) this.end();
      return;
    }
    if (this.cars.length && this.t <= 0) this.end();
    if (this.cars.length) { this.t -= dt; return; }
    if (ctx.interiors.inside || ctx.missions.active || ctx.wanted.stars > 1) return;
    this.timer -= dt;
    if (this.timer > 0) return;
    this.timer = nextMeet(Math.random());
    this.start();
  }

  dispose(): void {}
}
