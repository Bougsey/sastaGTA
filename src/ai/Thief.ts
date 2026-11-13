import * as THREE from 'three';
import type { GameContext } from '../core/GameContext';
import {
  ESCAPE_DIST, ESCAPE_TIME, GRAB_DIST, nextGap, shoutLine, SNATCH_DIST, THIEF_SPEED, thiefReward, type CatchHow,
} from './thiefLogic';
import { formatMoney } from '../world/travelLogic';

/**
 * "Stop, thief!" (thiefLogic): now and then a nearby civilian snatches a bag and runs. A red
 * marker floats over them and a red blip shows on the minimap. Catch them for a reward.
 */
export class Thief {
  /** minimap target (HUD draws it when active) */
  readonly blip = { x: 0, z: 0, color: '#ff3b3b', active: false };
  private timer = nextGap(Math.random()) * 0.5;
  private index = -1;
  private t = 0;
  private hpAtStart = 0;
  private marker: THREE.Mesh;
  private time = 0;

  constructor(private ctx: GameContext) {
    this.marker = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.22, 0),
      new THREE.MeshStandardMaterial({ color: 0xff3030, emissive: 0xff1010, emissiveIntensity: 1.4, roughness: 0.4 }),
    );
    this.marker.visible = false;
    ctx.scene.add(this.marker);
  }

  get active(): boolean {
    return this.index >= 0;
  }

  /** debug / tests: start one now */
  trigger(): boolean {
    this.timer = 0;
    return this.start();
  }

  private start(): boolean {
    const ctx = this.ctx;
    const pl = ctx.player.position;
    let i = ctx.peds.pickThief(pl.x, pl.z, SNATCH_DIST[0], SNATCH_DIST[1]);
    if (i < 0) {
      // nobody suitable about (quiet street, or the crowd is all background): one steps out nearby
      const a = Math.random() * Math.PI * 2;
      const r = (SNATCH_DIST[0] + SNATCH_DIST[1]) / 2;
      i = ctx.peds.spawnOnPavement(pl.x + Math.cos(a) * r, pl.z + Math.sin(a) * r);
    }
    if (i < 0) return false;
    this.index = i;
    this.t = 0;
    this.hpAtStart = ctx.peds.pedAt(i)!.health;
    ctx.peds.runThief(i, pl.x, pl.z, THIEF_SPEED);
    const country = ctx.theme.country;
    ctx.hud.toast(`${shoutLine(country, Math.random())} A thief is running: catch him (red marker)!`, 'warn');
    return true;
  }

  private finish(how: CatchHow | 'escaped'): void {
    const ctx = this.ctx;
    const pl = ctx.player.position;
    ctx.peds.releaseThief(this.index, pl.x, pl.z);
    this.index = -1;
    this.blip.active = false;
    this.marker.visible = false;
    this.timer = nextGap(Math.random());
    if (how === 'escaped') {
      ctx.hud.toast('The thief got away.', 'info');
      return;
    }
    const r = thiefReward(how, ctx.theme.country);
    ctx.player.money += r.money;
    ctx.bus.emit('xp', { amount: r.xp, label: how === 'killed' ? 'Thief stopped' : 'Bag returned' });
    ctx.bus.emit('stat', { id: 'thievesCaught' });
    ctx.audio.pickup('cash');
    ctx.hud.toast(how === 'killed'
      ? `You stopped the thief… permanently. The owner takes the bag back, shaken (+${formatMoney(r.money, ctx.theme.country)}).`
      : `Bag returned! "Thank you, thank you!" (+${formatMoney(r.money, ctx.theme.country)} reward)`, 'info');
  }

  update(dt: number): void {
    const ctx = this.ctx;
    this.time += dt;
    if (this.index < 0) {
      if (ctx.interiors.inside || ctx.wanted.stars > 0 || ctx.player.mode === 'dead' || ctx.missions.active) return;
      this.timer -= dt;
      if (this.timer <= 0 && !this.start()) this.timer = 20; // nobody suitable around: try again soon
      return;
    }
    const p = ctx.peds.pedAt(this.index);
    const pl = ctx.player.position;
    this.t += dt;
    if (!p || !p.active) return this.finish('escaped');
    if (p.state === 'dead') return this.finish('killed');
    // knocked over (punched, shot, clipped by a car) or grabbed on foot
    if (p.health < this.hpAtStart || p.vy !== 0) return this.finish('knocked');
    const d = Math.hypot(p.x - pl.x, p.z - pl.z);
    if (ctx.player.mode === 'onFoot' && d < GRAB_DIST) return this.finish('grab');
    if (d > ESCAPE_DIST || this.t > ESCAPE_TIME || ctx.player.mode === 'dead') return this.finish('escaped');
    ctx.peds.runThief(this.index, pl.x, pl.z, THIEF_SPEED);
    this.blip.active = true;
    this.blip.x = p.x;
    this.blip.z = p.z;
  }

  render(): void {
    const p = this.index >= 0 ? this.ctx.peds.pedAt(this.index) : null;
    this.marker.visible = !!p && p.active;
    if (!p || !this.marker.visible) return;
    this.marker.position.set(p.x, p.y + 2.35 + Math.sin(this.time * 4) * 0.08, p.z);
    this.marker.rotation.y = this.time * 2.5;
  }

  dispose(): void {
    this.ctx.scene.remove(this.marker);
    this.marker.geometry.dispose();
    (this.marker.material as THREE.Material).dispose();
  }
}
