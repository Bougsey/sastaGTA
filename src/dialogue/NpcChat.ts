import type { GameContext } from '../core/GameContext';
import { districtAt } from '../world/CityGen';
import { makePersona } from './persona';
import { greeting, scriptedReply } from './scripted';
import { MAX_HISTORY, MAX_MESSAGE, type ChatTurn, type Persona } from '../online/shared/npcPrompt';

/**
 * Talk to pedestrians (T, on foot, within a few metres). The ped stops and faces you, a
 * chat box opens; Esc or walking off closes it. Free players get scripted replies
 * (scripted.ts). Sasta Pass players get AI replies from `/api/npc-chat` (Gemini, server
 * side), falling back to the script whenever the AI is unavailable.
 */
const TALK_RADIUS = 3.5;
const BREAK_RADIUS = 7;

type Bubbles = { showBubble?(pedIndex: number, text: string, seconds: number): void };

const CSS = `
.npc-chat{position:fixed;left:50%;bottom:110px;transform:translateX(-50%);z-index:30;width:min(460px,calc(100vw - 32px));background:rgba(8,11,16,.9);border:1px solid rgba(255,255,255,.14);border-radius:10px;padding:10px 12px;color:#f2f5f8;font-family:var(--font,sans-serif);display:none}
.npc-chat.show{display:block}
.npc-chat header{display:flex;justify-content:space-between;align-items:baseline;gap:8px;margin-bottom:6px}
.npc-chat header b{font-size:18px}
.npc-chat header small{color:rgba(242,245,248,.6)}
.npc-chat .log{max-height:180px;overflow-y:auto;font-size:16px;line-height:1.3}
.npc-chat .log p{margin:4px 0}
.npc-chat .log .me{color:#3ef0c8;text-align:right}
.npc-chat .log .sys{color:rgba(242,245,248,.55);font-size:13px}
.npc-chat form{display:flex;gap:6px;margin-top:8px}
.npc-chat input{flex:1;padding:7px 9px;border-radius:6px;border:1px solid rgba(255,255,255,.2);background:rgba(255,255,255,.06);color:inherit;font:inherit;font-size:16px}
.npc-chat button{padding:6px 12px;border-radius:6px;border:1px solid rgba(255,255,255,.2);background:rgba(255,255,255,.08);color:inherit;font:inherit;cursor:pointer}
`;

export class NpcChat {
  readonly root: HTMLDivElement;
  private log: HTMLDivElement;
  private input: HTMLInputElement;
  private title: HTMLElement;
  private sub: HTMLElement;
  private pedIndex = -1;
  private persona: Persona | null = null;
  private history: ChatTurn[] = [];
  private turn = 0;
  private waiting = false;
  private closeAt = -1;
  /** ask Game to close next fixed step (DOM events aren't in the fixed step) */
  private wantClose = false;

  constructor(private ctx: GameContext, container: HTMLElement) {
    if (!document.getElementById('npc-chat-css')) {
      const s = document.createElement('style');
      s.id = 'npc-chat-css';
      s.textContent = CSS;
      document.head.appendChild(s);
    }
    this.root = document.createElement('div');
    this.root.className = 'npc-chat';
    this.root.innerHTML = `<header><div><b></b> <small></small></div><button data-x type="button">Esc ✕</button></header>
      <div class="log"></div>
      <form><input maxlength="${MAX_MESSAGE}" placeholder="Say something…" autocomplete="off"><button>Send</button></form>`;
    container.appendChild(this.root);
    this.log = this.root.querySelector('.log')!;
    this.input = this.root.querySelector('input')!;
    this.title = this.root.querySelector('header b')!;
    this.sub = this.root.querySelector('header small')!;
    // keys typed here must not drive the game (WASD, P = pause, Esc = pause)
    this.root.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') {
        e.preventDefault();
        this.wantClose = true;
      }
    });
    this.root.addEventListener('keyup', (e) => e.stopPropagation());
    this.root.querySelector('[data-x]')!.addEventListener('click', () => {
      this.wantClose = true;
    });
    this.root.querySelector('form')!.addEventListener('submit', (e) => {
      e.preventDefault();
      void this.send(this.input.value);
    });
  }

  get open(): boolean {
    return this.pedIndex >= 0;
  }

  /** Fixed step: T to start a conversation; end it when the ped or the player leaves. */
  update(dt: number): void {
    const ctx = this.ctx;
    if (this.open) {
      const p = ctx.player.position;
      if (this.closeAt >= 0) {
        this.closeAt -= dt;
        if (this.closeAt <= 0) this.wantClose = true;
      }
      if (this.wantClose || ctx.player.mode !== 'onFoot' || !ctx.peds.canTalk(this.pedIndex) || ctx.peds.distTo(this.pedIndex, p.x, p.z) > BREAK_RADIUS) this.close();
      return;
    }
    this.wantClose = false;
    if (!ctx.input.consume('talk') || ctx.paused || ctx.player.mode !== 'onFoot') return;
    const p = ctx.player.position;
    const i = ctx.peds.nearestTalkable(p.x, p.z, TALK_RADIUS);
    if (i < 0) {
      ctx.hud.toast('Nobody close enough to talk to', 'info');
      return;
    }
    this.start(i);
  }

  private start(i: number): void {
    const ctx = this.ctx;
    const p = ctx.player.position;
    const d = districtAt(ctx.layout, p.x, p.z);
    const persona = makePersona(ctx.peds.talkSeed(i), ctx.theme.id, ctx.theme.districts[d]?.name ?? '');
    this.pedIndex = i;
    this.persona = persona;
    this.history = [];
    this.turn = 0;
    this.closeAt = -1;
    this.wantClose = false;
    ctx.peds.talkIndex = i;
    ctx.input.releaseAll();
    ctx.input.enabled = false;
    if (document.pointerLockElement) document.exitPointerLock();
    this.title.textContent = persona.name;
    const ai = this.aiAvailable;
    this.sub.textContent = `${persona.job}${ai ? ' · AI chat (Sasta Pass)' : ''}`;
    this.log.innerHTML = '';
    if (!ai) this.line('sys', ctx.online?.configured ? 'Free chat uses scripted replies. Sasta Pass (Profile tab) unlocks real AI conversations.' : 'Scripted chat.');
    this.npcSays(greeting(persona));
    this.root.classList.add('show');
    this.input.value = '';
    setTimeout(() => this.input.focus(), 0);
  }

  private get aiAvailable(): boolean {
    const o = this.ctx.online;
    return !!o && o.configured && o.premium && !!o.user;
  }

  private line(cls: 'me' | 'npc' | 'sys', text: string): void {
    const el = document.createElement('p');
    el.className = cls;
    el.textContent = cls === 'npc' ? `${this.persona?.name ?? ''}: ${text}` : text;
    this.log.appendChild(el);
    this.log.scrollTop = this.log.scrollHeight;
  }

  private npcSays(text: string): void {
    this.line('npc', text);
    this.history.push({ role: 'npc', text });
    if (this.history.length > MAX_HISTORY) this.history.splice(0, this.history.length - MAX_HISTORY);
    (this.ctx as unknown as { dialogue?: Bubbles }).dialogue?.showBubble?.(this.pedIndex, text, Math.min(8, 2 + text.length / 18));
  }

  private async send(raw: string): Promise<void> {
    const msg = raw.trim().slice(0, MAX_MESSAGE);
    if (!msg || !this.persona || this.waiting) return;
    this.input.value = '';
    this.line('me', msg);
    const persona = this.persona;
    const history = this.history.slice();
    this.history.push({ role: 'player', text: msg });
    this.turn++;
    let reply: string | null = null;
    let ends = false;
    if (this.aiAvailable) {
      this.waiting = true;
      this.input.disabled = true;
      reply = await this.askAi(persona, history, msg);
      this.waiting = false;
      this.input.disabled = false;
      if (this.persona !== persona) return; // closed meanwhile
      this.input.focus();
    }
    if (!reply) {
      const r = scriptedReply(persona, msg, this.turn);
      reply = r.text;
      ends = r.ends;
    }
    this.npcSays(reply);
    if (ends) this.closeAt = 2.5;
  }

  private async askAi(persona: Persona, history: ChatTurn[], message: string): Promise<string | null> {
    const token = await this.ctx.online?.getIdToken();
    if (!token) return null;
    try {
      const res = await fetch('/api/npc-chat', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({ persona, history, message }),
      });
      const data = (await res.json().catch(() => ({}))) as { reply?: string; error?: string };
      if (res.ok && typeof data.reply === 'string' && data.reply) return data.reply;
      if (res.status === 429) this.line('sys', 'AI chat limit reached for this hour: scripted replies for now.');
      else this.line('sys', 'AI chat unavailable right now: scripted reply.');
    } catch {
      this.line('sys', 'Offline: scripted reply.');
    }
    return null;
  }

  close(): void {
    if (!this.open) return;
    this.pedIndex = -1;
    this.persona = null;
    this.wantClose = false;
    this.closeAt = -1;
    this.ctx.peds.talkIndex = -1;
    this.root.classList.remove('show');
    this.input.blur();
    this.ctx.input.releaseAll();
    this.ctx.input.enabled = !this.ctx.paused;
    if (!this.ctx.paused) this.ctx.input.requestPointerLock();
  }

  dispose(): void {
    this.root.remove();
  }
}
