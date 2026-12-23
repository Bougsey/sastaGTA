import type { AdProvider } from './AdManager';
import type { AdKind, AdSlotName } from './slots';
import { activeSponsors, pickCard, today } from './sponsors';

/** seconds before a card can be closed with its reward */
const CARD_SEC = 5;

/**
 * Our own full-screen card: a directly sold sponsor, or a plug for the game. Used for rewarded
 * slots when Google has nothing to show (or isn't set up), so "watch an ad" always works. As an
 * interruption it only appears for a paying sponsor.
 */
export class HouseAdProvider implements AdProvider {
  readonly name = 'house';
  onAdActive?: (on: boolean) => void;
  private turn = Math.floor(Math.random() * 2);

  isAvailable(kind: AdKind): boolean {
    return typeof document !== 'undefined' && (kind === 'rewarded' || activeSponsors(today(), 'card').length > 0);
  }

  show(kind: AdKind, _slot: AdSlotName): Promise<{ completed: boolean; shown: boolean }> {
    const c = pickCard(today(), this.turn++, undefined, undefined, !!import.meta.env.VITE_SUPPORT_EMAIL);
    if (document.pointerLockElement) document.exitPointerLock();
    return new Promise((resolve) => {
      const root = document.createElement('div');
      root.className = 'house-ad';
      root.setAttribute('role', 'dialog');
      root.setAttribute('aria-label', c.sold ? 'Sponsor message' : 'Message from Sasta City');
      const card = root.appendChild(document.createElement('div'));
      card.className = 'house-ad-card';
      card.style.cssText = `background:${c.bg};color:${c.fg};--ad:${c.accent}`;
      const add = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text: string) => {
        const e = card.appendChild(document.createElement(tag));
        e.className = cls;
        e.textContent = text;
        return e;
      };
      add('span', 'tag', c.sold ? 'Sponsored' : 'From us');
      add('h2', '', c.name);
      add('p', '', c.line);
      const link = add('a', 'cta', c.cta);
      link.href = c.url;
      link.target = '_blank';
      link.rel = c.sold ? 'sponsored noopener' : 'noopener';
      const close = add('button', 'close', '');
      let left = CARD_SEC;
      const label = () => {
        close.textContent = left > 0 ? (kind === 'rewarded' ? `Skip (no reward) · ${left}` : `Continue in ${left}`) : kind === 'rewarded' ? 'Collect reward' : 'Continue';
        close.disabled = left > 0 && kind !== 'rewarded';
        close.classList.toggle('ready', left <= 0);
      };
      label();
      const timer = setInterval(() => {
        left--;
        label();
        if (left <= 0) clearInterval(timer);
      }, 1000);
      close.onclick = () => {
        clearInterval(timer);
        root.remove();
        this.onAdActive?.(false);
        resolve({ completed: left <= 0, shown: true });
      };
      document.body.appendChild(root);
      this.onAdActive?.(true);
      close.focus();
    });
  }
}

/** Google first; our own card when it has nothing. */
export class FallbackAdProvider implements AdProvider {
  constructor(private first: AdProvider, private second: AdProvider) {
    for (const p of [first, second]) p.onAdActive = (on) => this.onAdActive?.(on);
  }
  onAdActive?: (on: boolean) => void;
  get name(): string {
    return `${this.first.name}+${this.second.name}`;
  }
  isAvailable(kind: AdKind): boolean {
    return this.first.isAvailable(kind) || this.second.isAvailable(kind);
  }
  async show(kind: AdKind, slot: AdSlotName): Promise<{ completed: boolean; shown?: boolean }> {
    if (this.first.isAvailable(kind)) {
      const r = await this.first.show(kind, slot);
      if (r.shown !== false || !this.second.isAvailable(kind)) return r;
    }
    return this.second.show(kind, slot);
  }
}
