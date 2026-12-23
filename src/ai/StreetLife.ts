import * as THREE from 'three';
import type { GameContext } from '../core/GameContext';
import { insideBuilding } from '../world/CityGen';
import { junctionControl } from '../world/india/density';
import { formatMoney } from '../world/travelLogic';
import {
  ALMS, almsSpots, blessing, BLESSING_HEAL, BRAWL_TIME, brawlLine, COPS_ARRIVE, COVER_TIME, CREWS, crookLook, GIVE_UP_DIST, MUG_TIME, NOTICE_DIST,
  greying, pickTrouble, RUN_TIME, scuffler, SHOOT_BACK, SHOOTOUT_TIME, START_DIST, streetAim, troubleGap, troubleReward, type AlmsSpot, type TroubleKind,
} from './streetCrimeLogic';
import { THIEF_SPEED } from './thiefLogic';

/** someone in the current event: ped slot, the person in it (slots get reused), side and part */
interface Actor {
  i: number;
  seed: number;
  side: 0 | 1;
  part: 'crook' | 'victim' | 'cop' | 'fighter';
  hp: number;
  fire: number;
  running: boolean;
  done: boolean;
}

const _from = new THREE.Vector3();
const _to = new THREE.Vector3();
const _dir = new THREE.Vector3();
const MAX_BLIPS = 6;

/**
 * Directs street trouble (muggings, hold-ups, crew shootouts; a brawl now and then in India) and
 * the people asking for alms, using ordinary pedestrians told what to do (`Ped.act`). Rules, odds
 * and looks live in streetCrimeLogic.ts. Runs before the player in the fixed step, so F reaches
 * the person in front of you first.
 */
export class StreetLife {
  prompt = '';
  /** minimap: crooks (red) */
  readonly blips = Array.from({ length: MAX_BLIPS }, () => ({ x: 0, z: 0, color: '#ff3b3b', active: false }));
  /** debug toggle */
  enabled = true;
  kind: TroubleKind | null = null;
  private cast: Actor[] = [];
  private t = 0;
  private timer: number;
  private panicT = 0;
  private copsIn = false;
  private x = 0;
  private z = 0;
  private caught = 0;
  private alms: AlmsSpot[] = [];
  private asking = new Map<number, { i: number; seed: number; thanked: number }>();
  private almsT = 0;

  constructor(private ctx: GameContext) {
    this.timer = troubleGap(ctx.theme.country, Math.random()) * 0.6;
    const india = ctx.city.india;
    if (india) {
      const corners: { x: number; z: number; yaw: number }[] = [];
      const L = ctx.layout, off = L.roadWidth / 2 + 1.1;
      L.nodes.forEach((n, k) => {
        if (k % 3 === 0 && junctionControl(ctx.theme, n.i, n.j) === 'signal' && n.i > 0 && n.j > 0) corners.push({ x: n.x + off + 1.4, z: n.z + off, yaw: Math.PI });
      });
      this.alms = almsSpots(india.worshipSpots, corners).filter((s) => !insideBuilding(L, s.x, s.z, 0.2));
    }
  }

  get active(): boolean {
    return this.kind !== null;
  }

  /** debug / tests: start one now, near the player */
  trigger(kind?: TroubleKind): boolean {
    this.end();
    return this.start(kind ?? pickTrouble(this.ctx.theme.country, Math.random()));
  }

  private ped(a: Actor) {
    const p = this.ctx.peds.pedAt(a.i);
    return p && p.active && p.seed === a.seed ? p : null;
  }

  private add(x: number, z: number, side: 0 | 1, part: Actor['part'], crew = -1): Actor | null {
    const { peds } = this.ctx;
    const i = part === 'cop' ? peds.spawnCop(x, z) : peds.spawnOnPavement(x, z);
    if (i < 0) return null;
    const p = peds.pedAt(i)!;
    p.x = p.px = x;
    p.z = p.pz = z;
    if (part === 'crook') {
      for (let k = 0; k < 12 && greying(p.app); k++) peds.redress(i);
      peds.dress(i, crookLook(p.app, Math.random(), crew));
      p.armed = p.brave = true;
      p.thief = true; // dealing with them is no crime
      p.health = 45;
    } else if (part !== 'cop') p.armed = false;
    // a scuffle is between two grown men, not whoever happened to be passing
    if (part === 'fighter') for (let k = 0; k < 12 && !scuffler(p.app); k++) peds.redress(i);
    p.reportTimer = -1;
    const a: Actor = { i, seed: p.seed, side, part, hp: p.health, fire: 0.4 + Math.random(), running: false, done: false };
    this.cast.push(a);
    return a;
  }

  private place(minD: number, maxD: number): { x: number; z: number; tx: number; tz: number } | null {
    // a spot on a pavement near the player, with the direction the pavement runs
    const L = this.ctx.layout, pl = this.ctx.player.position;
    for (let k = 0; k < 14; k++) {
      const a = Math.random() * Math.PI * 2, d = minD + Math.random() * (maxD - minD);
      const x = pl.x + Math.cos(a) * d, z = pl.z + Math.sin(a) * d;
      let best = Infinity, out = null as { x: number; z: number; tx: number; tz: number } | null;
      for (const b of L.blocks) {
        const cx = Math.max(b.minX + 6, Math.min(b.maxX - 6, x)), cz = Math.max(b.minZ + 6, Math.min(b.maxZ - 6, z));
        for (const [ex, ez, tx, tz] of [[cx, b.minZ + 1.1, 1, 0], [cx, b.maxZ - 1.1, 1, 0], [b.minX + 1.1, cz, 0, 1], [b.maxX - 1.1, cz, 0, 1]]) {
          const q = (ex - x) ** 2 + (ez - z) ** 2;
          if (q < best) { best = q; out = { x: ex, z: ez, tx, tz }; }
        }
      }
      if (!out || insideBuilding(L, out.x, out.z, 0.3)) continue;
      const dp = Math.hypot(out.x - pl.x, out.z - pl.z);
      if (dp >= minD * 0.7 && dp <= maxD * 1.2) return out;
    }
    return null;
  }

  private start(kind: TroubleKind): boolean {
    const ctx = this.ctx, pl = ctx.player.position;
    let s = this.place(START_DIST[0], START_DIST[1]);
    if (kind === 'robbery') {
      // out of a real shop door
      let bd = 95;
      s = null;
      for (const d of ctx.city.doors) {
        const q = Math.hypot(d.position.x - pl.x, d.position.z - pl.z);
        if (d.interior === 'shop' && q > 16 && q < bd) { bd = q; s = { x: d.position.x, z: d.position.z, tx: -d.normal.z, tz: d.normal.x }; }
      }
    }
    if (!s) return false;
    this.cast.length = 0;
    this.kind = kind;
    this.t = this.panicT = this.caught = 0;
    this.copsIn = false;
    this.x = s.x;
    this.z = s.z;
    const { tx, tz } = s;
    if (kind === 'mugging') {
      this.add(s.x, s.z, 0, 'crook');
      this.add(s.x + tx * 1.7, s.z + tz * 1.7, 1, 'victim');
    } else if (kind === 'robbery') {
      this.add(s.x + tx * 1, s.z + tz * 1, 0, 'crook');
      this.add(s.x - tx * 1, s.z - tz * 1, 0, 'crook');
      ctx.audio.alarm(_from.set(s.x, 3, s.z));
    } else if (kind === 'shootout') {
      const n = ctx.quality.pedCount < 24 ? 2 : 3;
      for (let k = 0; k < n; k++) for (const side of [0, 1] as const) {
        const d = (side ? 1 : -1) * (7 + k * 1.6);
        this.add(s.x + tx * d + tz * (k - 1) * 0.8, s.z + tz * d + tx * (k - 1) * 0.8, side, 'crook', side);
      }
    } else {
      this.add(s.x, s.z, 0, 'fighter');
      this.add(s.x + tx * 1.05, s.z + tz * 1.05, 1, 'fighter');
    }
    if (this.cast.length < 2) {
      this.end();
      return false;
    }
    const where = kind === 'robbery' ? 'Hold-up at a shop nearby! Two armed robbers (red on the map). Stop them for a reward.'
      : kind === 'mugging' ? 'Someone is being mugged nearby (red on the map). Step in for a reward.'
        : kind === 'shootout' ? `Shots fired! ${CREWS[0].name} against ${CREWS[1].name}. Join in, or stay well back.`
          : brawlLine('start', Math.random());
    ctx.hud.toast(where, kind === 'brawl' ? 'info' : 'warn');
    return true;
  }

  private end(): void {
    const pl = this.ctx.player.position;
    for (const a of this.cast) {
      const p = this.ped(a);
      if (!p) continue;
      p.act = null;
      p.thief = false;
      if (p.state === 'dead') continue;
      if (a.part === 'crook') {
        p.armed = p.brave = false;
        this.ctx.peds.releaseThief(a.i, pl.x, pl.z);
      }
    }
    this.cast.length = 0;
    this.kind = null;
    this.ctx.peds.lawless = null;
    for (const b of this.blips) b.active = false;
    this.timer = troubleGap(this.ctx.theme.country, Math.random());
  }

  private pay(a: Actor, alive: boolean): void {
    const ctx = this.ctx;
    a.done = true;
    const r = troubleReward(this.kind!, alive);
    ctx.player.money += r.money;
    this.caught++;
    ctx.bus.emit('xp', { amount: r.xp, label: alive ? 'Crook caught' : 'Crook stopped' });
    ctx.bus.emit('stat', { id: 'thievesCaught' });
    ctx.audio.pickup('cash');
    ctx.hud.toast(`${alive ? 'Caught one!' : 'One down.'} +${formatMoney(r.money, ctx.theme.country)}`, 'info');
  }

  /** fire at the nearest living enemy of `a` */
  private shoot(a: Actor): void {
    const p = this.ped(a)!;
    let foe: Actor | null = null, fd = 45;
    for (const o of this.cast) {
      if (o.side === a.side || o.part === 'victim') continue;
      const q = this.ped(o);
      if (!q || q.state === 'dead') continue;
      const d = Math.hypot(q.x - p.x, q.z - p.z);
      if (d < fd) { fd = d; foe = o; }
    }
    if (!foe) return;
    const q = this.ped(foe)!;
    p.actX = q.x;
    p.actZ = q.z;
    const ctx = this.ctx;
    _from.set(p.x + Math.sin(p.yaw) * 0.55, p.y + 1.38, p.z + Math.cos(p.yaw) * 0.55);
    const hit = Math.random() < streetAim(fd, a.part === 'cop');
    _to.set(q.x + (hit ? 0 : (Math.random() - 0.5) * 2.4), q.y + 1.2 + (hit ? 0 : Math.random() - 0.3), q.z + (hit ? 0 : (Math.random() - 0.5) * 2.4));
    _dir.subVectors(_to, _from).normalize();
    ctx.effects.muzzleFlash(_from, _dir);
    ctx.audio.gunshot(_from, 'pistol', false);
    ctx.effects.tracer(_from, _to, 0xffb070);
    if (hit) ctx.peds.damage(foe.i, 13, _dir, false);
  }

  update(dt: number): void {
    const ctx = this.ctx;
    this.prompt = '';
    this.updateAlms(dt);
    if (!this.kind) {
      if (!this.enabled || ctx.interiors.inside || ctx.wanted.stars > 1 || ctx.player.mode === 'dead' || ctx.missions.active || ctx.thief.active || ctx.travel?.cinematicActive) return;
      this.timer -= dt;
      if (this.timer <= 0 && !this.start(pickTrouble(ctx.theme.country, Math.random()))) this.timer = 12;
      return;
    }
    this.t += dt;
    const pl = ctx.player.position, onFoot = ctx.player.mode === 'onFoot';
    ctx.peds.lawless = { x: this.x, z: this.z, r: 60 };
    // cops turn up at a hold-up and trade fire with the robbers
    if (this.kind === 'robbery' && !this.copsIn && this.t > COPS_ARRIVE && ctx.wanted.stars === 0) {
      this.copsIn = true;
      const lead = this.cast.map((a) => this.ped(a)).find((p) => p && p.state !== 'dead');
      if (lead) for (const s of [-1, 1]) this.add(lead.x + 14 * s, lead.z + 9, 1, 'cop');
    }
    const gunfight = this.kind === 'shootout' || (this.copsIn && this.t < COPS_ARRIVE + 14);
    this.panicT -= dt;
    if (this.panicT <= 0 && (gunfight || this.t < 1)) {
      this.panicT = 2.5;
      if (this.kind !== 'brawl') ctx.peds.scare(this.x, this.z, 30);
    }

    let live = 0, b = 0;
    for (const a of this.cast) {
      if (a.done) continue;
      const p = this.ped(a);
      if (!p) { a.done = true; continue; }
      if (p.state === 'dead') {
        if (a.part === 'crook' && ctx.peds.killedByPlayer(a.i)) this.pay(a, false);
        a.done = true;
        continue;
      }
      const dpl = Math.hypot(p.x - pl.x, p.z - pl.z);
      if (a.part === 'crook') {
        live++;
        if (b < MAX_BLIPS) {
          const q = this.blips[b++];
          q.active = true;
          q.x = p.x;
          q.z = p.z;
        }
        // on foot next to a running crook: got them
        if (a.running && onFoot && dpl < 1.4 && p.vy === 0) {
          this.pay(a, true);
          p.act = null;
          p.armed = p.brave = false;
          ctx.peds.releaseThief(a.i, pl.x, pl.z);
          continue;
        }
        if (dpl > GIVE_UP_DIST) { a.done = true; p.act = null; continue; }
        if (p.state === 'fight') continue; // they've turned on you: the ordinary fight AI has them
        if (a.running) {
          ctx.peds.runThief(a.i, pl.x, pl.z, THIEF_SPEED - 0.3);
          continue;
        }
        if (this.kind !== 'shootout' && onFoot && dpl < NOTICE_DIST) {
          if (Math.random() < SHOOT_BACK) this.turnOnPlayer(a);
          else this.bolt(a);
          continue;
        }
      }
      if (a.part === 'victim') {
        const crook = this.ped(this.cast[0]);
        if (!crook || crook.state !== 'wander' || crook.act !== 'aim') {
          p.act = null;
          a.done = true;
          ctx.peds.releaseThief(a.i, this.x, this.z);
          continue;
        }
        p.act = 'handsUp';
        p.actX = crook.x;
        p.actZ = crook.z;
      } else if (a.part === 'fighter') {
        live++;
        const o = this.ped(this.cast[1 - this.cast.indexOf(a)]);
        if (!o || o.state === 'dead' || o.act !== 'punch' && this.t > 0.5) { a.done = true; p.act = null; continue; }
        p.act = 'punch';
        p.actX = o.x;
        p.actZ = o.z;
        if (onFoot && dpl < 2.6 && p.state !== 'fight') this.prompt = '<kbd>F</kbd> Break it up';
      } else {
        p.act = 'aim';
        if (this.kind === 'mugging') {
          const v = this.ped(this.cast[1]);
          if (v) { p.actX = v.x; p.actZ = v.z; }
        } else if (gunfight) {
          a.fire -= dt;
          if (a.fire <= 0) {
            a.fire = 0.5 + Math.random() * 1.1;
            this.shoot(a);
          }
        } else {
          p.actX = p.x + (p.x - this.x) * 5;
          p.actZ = p.z + (p.z - this.z) * 5;
        }
        if (a.part === 'crook' && ((this.kind === 'mugging' && this.t > MUG_TIME) || (this.kind === 'robbery' && this.t > COVER_TIME))) this.bolt(a);
      }
    }
    for (; b < MAX_BLIPS; b++) this.blips[b].active = false;

    if (this.prompt && ctx.input.consume('interact')) {
      this.prompt = '';
      ctx.hud.toast(brawlLine('stop', Math.random()), 'info');
      ctx.bus.emit('xp', { amount: troubleReward('brawl', true).xp, label: 'Peacemaker' });
      return this.end();
    }
    const limit = this.kind === 'mugging' ? MUG_TIME + RUN_TIME : this.kind === 'robbery' ? COVER_TIME + RUN_TIME : this.kind === 'shootout' ? SHOOTOUT_TIME : BRAWL_TIME;
    if (!live || this.t > limit) {
      if (this.kind === 'robbery' && this.caught >= 2) ctx.hud.toast('Both robbers stopped. The shopkeeper owes you one.', 'info');
      this.end();
    }
  }

  private bolt(a: Actor): void {
    const p = this.ped(a), pl = this.ctx.player.position;
    if (!p) return;
    p.act = null;
    a.running = true;
    this.ctx.peds.runThief(a.i, pl.x, pl.z, THIEF_SPEED - 0.3);
  }

  private turnOnPlayer(a: Actor): void {
    const p = this.ped(a);
    if (!p) return;
    p.act = null;
    p.state = 'fight';
    p.timer = 18;
    p.fireCd = 0.7 + Math.random() * 0.6;
  }

  // ------------------------------------------------------------------ asking for alms
  private updateAlms(dt: number): void {
    const ctx = this.ctx;
    if (!this.alms.length) return;
    const pl = ctx.player.position;
    this.almsT -= dt;
    if (this.almsT <= 0) {
      this.almsT = 1;
      for (const [k, who] of this.asking) {
        const p = ctx.peds.pedAt(who.i);
        const s = this.alms[k];
        if (!p || !p.active || p.seed !== who.seed || p.state === 'dead' || p.state === 'flee') { this.asking.delete(k); continue; }
        if (Math.hypot(s.x - pl.x, s.z - pl.z) > 75) { p.active = false; this.asking.delete(k); }
      }
      const night = ctx.env.night > 0.6;
      for (let k = 0; k < this.alms.length && this.asking.size < 3; k++) {
        const s = this.alms[k], d = Math.hypot(s.x - pl.x, s.z - pl.z);
        if (this.asking.has(k) || d > 60 || d < 14 || night) continue;
        const i = ctx.peds.spawnOnPavement(s.x, s.z);
        if (i < 0) break;
        const p = ctx.peds.pedAt(i)!;
        p.x = p.px = s.x;
        p.z = p.pz = s.z;
        p.armed = p.brave = p.fists = false;
        p.act = s.where === 'temple' ? 'sit' : 'ask';
        p.actX = s.x + Math.sin(s.yaw) * 5;
        p.actZ = s.z + Math.cos(s.yaw) * 5;
        this.asking.set(k, { i, seed: p.seed, thanked: 0 });
      }
    }
    for (const [k, who] of this.asking) {
      const p = ctx.peds.pedAt(who.i);
      if (!p || p.seed !== who.seed || !p.act) continue;
      who.thanked = Math.max(0, who.thanked - dt);
      const d = Math.hypot(p.x - pl.x, p.z - pl.z);
      const s = this.alms[k];
      // they turn to whoever comes close
      p.actX = d < 6 ? pl.x : s.x + Math.sin(s.yaw) * 5;
      p.actZ = d < 6 ? pl.z : s.z + Math.cos(s.yaw) * 5;
      if (d > 2 || ctx.player.mode !== 'onFoot' || who.thanked > 0) continue;
      this.prompt = `<kbd>F</kbd> Give ${formatMoney(ALMS, ctx.theme.country)}`;
      if (!ctx.input.consume('interact')) continue;
      this.prompt = '';
      if (ctx.player.money < ALMS) {
        ctx.hud.toast('You turn out your pockets: nothing today.', 'info');
        who.thanked = 4;
        continue;
      }
      ctx.player.money -= ALMS;
      ctx.player.health = Math.min(100, ctx.player.health + BLESSING_HEAL);
      who.thanked = 90;
      ctx.bus.emit('xp', { amount: 8, label: 'Kindness' });
      ctx.audio.pickup('cash');
      ctx.hud.toast(blessing(ctx.theme.id === 'bengaluru' ? 'south' : 'west', Math.random()), 'info');
    }
  }

  dispose(): void {
    this.cast.length = 0;
    this.asking.clear();
  }
}
