import { Voice } from '../audio/Voice';
import * as THREE from 'three';
import type { GameContext } from '../core/GameContext';
import { bubbleTime, canBark, createBarkState, noteBark, pickLine, poolFor, syllables, voicePitch, type PeoplePool, type Situation } from './dialogue';

/** bubbles on screen at once (DOM pool) */
const POOL = 4;
/** peds farther than this from the camera don't show bubbles (m) */
const VIEW = 40;
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();

interface Bubble {
  el: HTMLDivElement;
  ped: number;
  until: number;
  last: string;
}

/**
 * Talking NPCs: short lines in speech bubbles over peds' heads (a small pool of DOM labels,
 * only near the camera) with a synthesized murmur in the ped's voice. Lines come from
 * ai/dialogue (per people pool and situation); this system decides when peds speak:
 * greetings when you walk up, complaints when bumped, panic at a drawn gun, insults after
 * a crash, cop and soldier barks while they're after you.
 *
 * Hooks for other systems: `say(pedIndex, situation)` (rate limited, picks a line) and
 * `showBubble(pedIndex, text, seconds)` (any text, e.g. an AI conversation).
 */
export class Dialogue {
  /** debug toggle: automatic barks on/off (say/showBubble still work) */
  enabled = true;
  readonly voice = new Voice();
  readonly pool: PeoplePool;
  private root: HTMLDivElement;
  private bubbles: Bubble[] = [];
  private state = createBarkState();
  private scan = 0;
  private lastCarSpeed = 0;
  private crashAt = -99;
  private now = 0;
  /** ped slot → last line it said (avoid repeats) */
  private lastLine = new Map<number, string>();

  constructor(private ctx: GameContext, container: HTMLElement) {
    this.pool = poolFor(ctx.theme.people);
    this.root = document.createElement('div');
    this.root.className = 'barks';
    for (let k = 0; k < POOL; k++) {
      const el = document.createElement('div');
      el.className = 'bark';
      this.root.appendChild(el);
      this.bubbles.push({ el, ped: -1, until: 0, last: '' });
    }
    container.appendChild(this.root);
  }

  private get activeCount(): number {
    let n = 0;
    for (const b of this.bubbles) if (b.ped >= 0 && b.until > this.now) n++;
    return n;
  }

  /** A ped says a line for the situation (rate limited unless `force`). Returns the line, or null. */
  say(pedIndex: number, situation: Situation, force = false): string | null {
    const p = this.ctx.peds.peds[pedIndex];
    if (!p || !p.active || p.state === 'dead') return null;
    const urgent = situation !== 'greet';
    if (!force && !canBark(this.state, pedIndex, this.now, this.activeCount, urgent)) return null;
    const line = pickLine(this.pool, situation, p.seed + Math.floor(this.now * 7), this.lastLine.get(pedIndex));
    noteBark(this.state, pedIndex, this.now);
    this.lastLine.set(pedIndex, line);
    this.showBubble(pedIndex, line, bubbleTime(line), urgent);
    return line;
  }

  /** Show any text over a ped's head for `seconds` (plus the murmur). */
  showBubble(pedIndex: number, text: string, seconds: number, urgent = false): void {
    const p = this.ctx.peds.peds[pedIndex];
    if (!p || !p.active) return;
    // reuse this ped's bubble, else a free one, else the one closest to expiring
    let b = this.bubbles.find((x) => x.ped === pedIndex && x.until > this.now) ?? this.bubbles.find((x) => x.until <= this.now);
    if (!b) b = this.bubbles.reduce((a, c) => (c.until < a.until ? c : a));
    b.ped = pedIndex;
    b.until = this.now + Math.max(0.5, seconds);
    if (b.last !== text) {
      b.el.textContent = text;
      b.last = text;
    }
    b.el.classList.toggle('urgent', urgent);
    this.ctx.audio.murmur(_v.set(p.x, p.y + 1.6, p.z), voicePitch(p.seed), syllables(text), urgent);
    // spoken aloud (browser text-to-speech): the person you're talking to always, passers-by now and then
    const s = this.ctx.settings;
    if (s.npcVoices) {
      const pl = this.ctx.player.position;
      const talking = this.ctx.peds.talkIndex === pedIndex;
      this.voice.speak(text, this.ctx.theme.country, p.seed, Math.hypot(p.x - pl.x, p.z - pl.z), s.volume, this.now, talking);
    }
  }

  /** Fixed step: decide who speaks. */
  update(dt: number): void {
    this.now += dt;
    const ctx = this.ctx;
    const pl = ctx.player;
    // crash detection: the player's car loses a lot of speed in one go
    const car = pl.inVehicle ? pl.vehicle : null;
    const sp = car ? Math.abs(car.speed) : 0;
    if (car && this.lastCarSpeed - sp > 7 && this.lastCarSpeed > 9) this.crashAt = this.now;
    this.lastCarSpeed = sp;
    this.scan -= dt;
    if (this.scan > 0 || !this.enabled || ctx.interiors.inside || pl.mode === 'dead') return;
    this.scan = 0.2;
    const pp = car ? car.position : pl.position;
    const onFoot = pl.mode === 'onFoot';
    const gunOut = onFoot && !ctx.combat.melee && (pl.aiming || pl.firing);
    const crashed = this.now - this.crashAt < 0.6;
    let crashSaid = false;
    const peds = ctx.peds.peds;
    for (let i = 0; i < peds.length; i++) {
      const p = peds[i];
      if (!p.active || p.state === 'dead') continue;
      const d = Math.hypot(p.x - pp.x, p.z - pp.z);
      if (d > 60) continue;
      if (p.role === 'cop') {
        if (p.state === 'fight' && d < 40 && p.hasLos) this.say(i, 'cop');
        continue;
      }
      if (p.role === 'soldier') {
        if (p.state === 'fight' && d < 60) this.say(i, 'soldier');
        continue;
      }
      if (d > 25) continue;
      if (crashed && !crashSaid && d < 25) {
        crashSaid = this.say(i, 'crash') !== null;
        continue;
      }
      if (gunOut && d < 18) {
        this.say(i, 'gunDrawn');
        continue;
      }
      if (!onFoot) continue;
      if (d < 0.95 && pl.moveSpeed > 2) this.say(i, 'bumped');
      else if (d < 3.2 && (p.state === 'wander' || p.state === 'idle') && Math.random() < 0.12) this.say(i, 'greet');
    }
  }

  /** Render: place the bubbles over the speakers' heads. */
  render(alpha: number): void {
    const cam = this.ctx.camera;
    const w = window.innerWidth, h = window.innerHeight;
    for (const b of this.bubbles) {
      const p = b.ped >= 0 ? this.ctx.peds.peds[b.ped] : null;
      let show = !!p && p.active && p.state !== 'dead' && b.until > this.now && !this.ctx.interiors.inside;
      if (show && p) {
        _w.set(p.px + (p.x - p.px) * alpha, p.py + (p.y - p.py) * alpha + 2.15, p.pz + (p.z - p.pz) * alpha);
        show = _w.distanceToSquared(cam.position) < VIEW * VIEW;
        if (show) {
          _v.copy(_w).project(cam);
          show = _v.z > -1 && _v.z < 1 && Math.abs(_v.x) < 1.1 && Math.abs(_v.y) < 1.1;
          if (show) {
            const x = (_v.x * 0.5 + 0.5) * w, y = (-_v.y * 0.5 + 0.5) * h;
            b.el.style.transform = `translate(${x.toFixed(0)}px, ${y.toFixed(0)}px) translate(-50%, -100%)`;
          }
        }
      }
      b.el.style.display = show ? '' : 'none';
      if (!show && p && b.until <= this.now) b.ped = -1;
    }
  }

  /** Debug: the nearest ped says something (cycles situations), or a long arbitrary line. */
  debugTalk(k: number): void {
    const pp = this.ctx.player.position;
    let best = -1, bd = 30;
    this.ctx.peds.peds.forEach((p, i) => {
      if (!p.active || p.state === 'dead') return;
      const d = Math.hypot(p.x - pp.x, p.z - pp.z);
      if (d < bd) { bd = d; best = i; }
    });
    if (best < 0) {
      this.ctx.hud.toast('Nobody nearby to talk to', 'info');
      return;
    }
    const sits: Situation[] = ['greet', 'bumped', 'gunDrawn', 'crash', 'cop', 'soldier'];
    if (k % 7 === 6) this.showBubble(best, 'This bubble can show any text, e.g. a longer AI reply that wraps over a couple of lines.', 5);
    else this.say(best, sits[k % 7], true);
  }

  dispose(): void {
    this.voice.stop();
    this.root.remove();
  }
}
