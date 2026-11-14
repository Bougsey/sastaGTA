import type { GameContext } from '../core/GameContext';
import { channel, headline, NEWS_DELAY, NEWS_GAP, priority, type NewsItem, type NewsKind } from './newsLogic';

/**
 * Breaking-news ticker about the player's exploits (newsLogic). Listens to the bus, keeps the
 * most newsworthy story, and airs it as a banner a little later (at most one per NEWS_GAP s).
 */
export class NewsFlash {
  private pending: NewsItem | null = null;
  private delay = 0;
  private gap = 30;
  private show = 0;
  private el: HTMLDivElement;
  private offs: (() => void)[] = [];
  private peak = 0;
  private wrecks = 0;
  private jacks = 0;

  constructor(private ctx: GameContext, container: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'hud-news';
    this.el.style.cssText = 'position:absolute;left:50%;top:56px;transform:translate(-50%,-12px);max-width:min(760px,calc(100vw - 40px));background:rgba(150,10,20,.92);color:#fff;padding:6px 14px 7px;border-radius:4px;font-size:16px;font-weight:600;opacity:0;transition:opacity .4s,transform .4s;pointer-events:none;box-shadow:0 4px 18px rgba(0,0,0,.4)';
    container.appendChild(this.el);
    const bus = ctx.bus;
    this.offs.push(
      bus.on('stat', (e) => {
        if (e.id === 'bribes') this.report('bribe', 1);
        else if (e.id === 'thievesCaught') this.report('thief', 1);
        else if (e.id === 'bestOver' && (e.value ?? 0) >= 18) this.report('cricket', e.value ?? 0);
        else if (e.id === 'stuntJumps') this.report('stunt', 1);
        else if (e.id === 'vigilante' && (e.value ?? 0) >= 3) this.report('vigilante', e.value ?? 3);
        else if (e.id === 'carsJacked' && ++this.jacks % 5 === 0) this.report('jacked', this.jacks);
      }),
      bus.on('explosion', (e) => {
        if (e.byPlayer && ++this.wrecks >= 5) {
          this.report('wrecks', this.wrecks);
          this.wrecks = 0;
        }
      }),
      bus.on('pedKilled', (e) => {
        if (e.byPlayer && e.cop) this.report('copKilled', 1);
      }),
      bus.on('wantedChanged', (e) => {
        if (e.stars === 0 && this.peak >= 3 && ctx.player.mode !== 'dead') this.report('escape', this.peak);
        if (e.stars === 0) this.peak = 0;
      }),
    );
  }

  /** queue a story (the bigger one wins if one is already waiting) */
  report(kind: NewsKind, value: number): void {
    if (this.pending && priority(this.pending.kind) > priority(kind)) return;
    this.pending = { kind, value };
    this.delay = NEWS_DELAY;
  }

  update(dt: number): void {
    const ctx = this.ctx;
    this.peak = Math.max(this.peak, ctx.wanted.stars);
    this.gap -= dt;
    if (this.show > 0) {
      this.show -= dt;
      if (this.show <= 0) {
        this.el.style.opacity = '0';
        this.el.style.transform = 'translate(-50%,-12px)';
      }
    }
    if (!this.pending) return;
    this.delay -= dt;
    if (this.delay > 0 || this.gap > 0 || ctx.interiors.inside) return;
    const city = ctx.theme.name;
    const text = headline(this.pending, city, ctx.theme.country, Math.random());
    this.el.innerHTML = `<span style="background:#fff;color:#a00;padding:0 6px;margin-right:8px;border-radius:2px;font-size:13px;letter-spacing:.06em">${channel(ctx.theme.country)} · BREAKING</span>${text}`;
    // in a car: the radio reads it out (browser text-to-speech; "People speak aloud" setting)
    if (ctx.player.inVehicle && ctx.settings.npcVoices) this.speak(text);
    this.el.style.opacity = '1';
    this.el.style.transform = 'translate(-50%,0)';
    this.show = 9;
    this.gap = NEWS_GAP;
    this.pending = null;
  }

  private speak(text: string): void {
    try {
      const synth = window.speechSynthesis;
      if (!synth || synth.speaking) return;
      const u = new SpeechSynthesisUtterance(`Breaking news. ${text.replace(/"/g, '')}`);
      const india = this.ctx.theme.country === 'india';
      const voice = synth.getVoices().find((v) => v.lang === (india ? 'en-IN' : 'en-US')) ?? synth.getVoices().find((v) => v.lang.startsWith('en'));
      if (voice) u.voice = voice;
      u.rate = 1.08;
      u.pitch = 0.9;
      u.volume = Math.min(1, this.ctx.settings.volume + 0.2);
      synth.speak(u);
    } catch {
      /* no speech on this browser */
    }
  }

  dispose(): void {
    for (const o of this.offs) o();
    this.el.remove();
  }
}
