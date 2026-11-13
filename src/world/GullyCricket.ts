import * as THREE from 'three';
import type { GameContext } from '../core/GameContext';
import { BALL_GAP, BALLS_PER_OVER, ballTime, CREASE_REACH, overCash, overXp, shotFor } from './cricketLogic';
import { formatMoney } from './travelLogic';

type Phase = 'idle' | 'runup' | 'flight' | 'hit';

/**
 * Join a street cricket match (cricketLogic). Stand at the batting end of a match (a road event
 * in the Indian cities) and press F to bat one over: a ball comes down the street, press F as it
 * reaches you. Runs → XP (and a little cash for a big over). Walk off and the kids carry on.
 */
export class GullyCricket {
  prompt = '';
  private playing = false;
  private phase: Phase = 'idle';
  private t = 0;
  private arrive = 1;
  private swing: number | null = null;
  private ball = 0;
  private runs = 0;
  private site = { cx: 0, cz: 0, bx: 0, bz: 0 };
  private ballMesh: THREE.Mesh;
  private hud: HTMLDivElement;
  private hitDir = new THREE.Vector3();
  private lastLabel = '';

  constructor(private ctx: GameContext, container: HTMLElement) {
    this.ballMesh = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.5 }));
    this.ballMesh.visible = false;
    ctx.scene.add(this.ballMesh);
    this.hud = document.createElement('div');
    this.hud.className = 'hud-cricket';
    this.hud.style.cssText = 'position:absolute;left:50%;top:18%;transform:translateX(-50%);background:var(--panel);padding:8px 18px;border-radius:6px;font-size:20px;font-weight:600;text-align:center;display:none;pointer-events:none';
    container.appendChild(this.hud);
  }

  get active(): boolean {
    return this.playing;
  }

  private paint(): void {
    const overs = `${Math.floor(this.ball / BALLS_PER_OVER)}.${this.ball % BALLS_PER_OVER}`;
    this.hud.style.display = this.playing ? 'block' : 'none';
    this.hud.innerHTML = `🏏 Gully cricket · ${this.runs} runs · ${overs} ov<br><small style="font-weight:400;opacity:.85">${this.lastLabel || 'Press <kbd>F</kbd> as the ball reaches you'}</small>`;
  }

  private begin(s: { cx: number; cz: number; bx: number; bz: number }): void {
    this.playing = true;
    this.site = { ...s };
    this.ball = 0;
    this.runs = 0;
    this.lastLabel = '';
    this.phase = 'runup';
    this.t = 0;
    this.ctx.hud.toast('"Aao bhaiya, ek over khelo!" Bat an over: press F as the ball arrives.', 'info');
    this.paint();
  }

  private end(walkedOff: boolean): void {
    const ctx = this.ctx;
    this.playing = false;
    // let the last shot's ball finish its flight (update keeps the clock running)
    if (this.phase !== 'hit') {
      this.phase = 'idle';
      this.ballMesh.visible = false;
    }
    this.hud.style.display = 'none';
    if (walkedOff && this.ball === 0) return;
    const xp = overXp(this.runs);
    const cash = overCash(this.runs);
    if (xp > 0) ctx.bus.emit('xp', { amount: xp, label: `${this.runs} off the over` });
    if (cash > 0) ctx.player.money += cash;
    ctx.bus.emit('stat', { id: 'bestOver', value: this.runs });
    ctx.hud.toast(`${this.runs} runs${cash ? ` (+${formatMoney(cash, ctx.theme.country)} from an uncle who was watching)` : ''}. ${this.runs >= 24 ? '"Bhai tu toh Sachin hai!"' : this.runs >= 10 ? '"Nice batting, bhaiya!"' : '"Arre, next time."'}`, 'info');
  }

  update(dt: number): void {
    const ctx = this.ctx;
    this.prompt = '';
    const pl = ctx.player.position;
    if (!this.playing && this.phase === 'hit') {
      this.t += dt;
      if (this.t > 1.2) {
        this.phase = 'idle';
        this.ballMesh.visible = false;
      }
    }
    if (!this.playing) {
      if (ctx.player.mode !== 'onFoot' || !ctx.roadEvents) return;
      const s = ctx.roadEvents.cricketNear(pl.x, pl.z, CREASE_REACH);
      if (!s) return;
      this.prompt = '<kbd>F</kbd> Ask for a bat (one over of gully cricket)';
      if (ctx.input.consume('interact')) this.begin(s);
      return;
    }
    // walked off / got in a car / the match packed up
    if (ctx.player.mode !== 'onFoot' || Math.hypot(pl.x - this.site.cx, pl.z - this.site.cz) > CREASE_REACH + 2 || ctx.wanted.stars > 0) return this.end(true);
    const swingNow = ctx.input.consume('interact');
    this.t += dt;
    if (this.phase === 'runup') {
      if (this.t >= BALL_GAP) {
        this.phase = 'flight';
        this.t = 0;
        this.arrive = ballTime(Math.random());
        this.swing = null;
      }
    } else if (this.phase === 'flight') {
      if (swingNow && this.swing === null) this.swing = this.t - this.arrive;
      // decided once swung, or just after it passes
      if (this.swing !== null || this.t > this.arrive + 0.3) {
        const shot = shotFor(this.swing, Math.random());
        this.ball++;
        this.runs += shot.runs;
        this.lastLabel = shot.label;
        if (shot.runs >= 4) ctx.audio.pickup('cash');
        else ctx.audio.impact(this.ballMesh.position, 0.2);
        // where the ball goes after the shot
        const ax = this.site.bx - this.site.cx, az = this.site.bz - this.site.cz;
        const l = Math.hypot(ax, az) || 1;
        const side = (Math.random() - 0.5) * 2.4;
        this.hitDir.set((ax / l) * Math.cos(side) - (az / l) * Math.sin(side), shot.runs === 6 ? 0.9 : 0.25, (az / l) * Math.cos(side) + (ax / l) * Math.sin(side)).multiplyScalar(shot.runs ? 8 + shot.runs * 3 : 0);
        this.phase = 'hit';
        this.t = 0;
        this.paint();
        if (shot.out || this.ball >= BALLS_PER_OVER) this.end(false);
      }
    } else if (this.phase === 'hit' && this.t > 1.2) {
      this.phase = 'runup';
      this.t = 0;
    }
  }

  render(): void {
    if (!this.playing && this.phase === 'idle') return;
    const m = this.ballMesh;
    const { cx, cz, bx, bz } = this.site;
    if (this.phase === 'flight') {
      // release at shoulder height, bounce two-thirds of the way, arrive at bat height
      const k = Math.min(1.3, this.t / this.arrive);
      const x = bx + (cx - bx) * k, z = bz + (cz - bz) * k;
      const y = k < 0.66 ? 2.0 - (2.0 - 0.05) * (k / 0.66) ** 2 : 0.05 + 0.75 * Math.sin(((k - 0.66) / 0.34) * Math.PI * 0.5);
      m.position.set(x, y, z);
      m.visible = true;
    } else if (this.phase === 'hit') {
      const t = this.t;
      m.position.set(cx + this.hitDir.x * t, Math.max(0.06, 0.8 + this.hitDir.y * 10 * t - 4.9 * t * t), cz + this.hitDir.z * t);
    } else if (this.phase === 'runup') m.visible = false;
  }

  dispose(): void {
    this.ctx.scene.remove(this.ballMesh);
    this.ballMesh.geometry.dispose();
    (this.ballMesh.material as THREE.Material).dispose();
    this.hud.remove();
  }
}
