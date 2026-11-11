import type { GameContext } from './GameContext';
import { CHEATS, applyCheat, matchCode, pushCheatKey, type CheatEffect, type CheatId, type Weather } from './cheatLogic';
import { WEAPONS, WEAPON_ORDER } from '../combat/weapons/configs';
import { MAX_HEAT, MAX_STARS, ON_FOOT, clearWanted, noteSighting } from '../ai/wanted';
import { formatMoney } from '../world/travelLogic';

/**
 * Cheat codes (see cheatLogic for the list and rules). Letters typed during play go into a
 * rolling buffer (Input.onRawKey), so movement keys keep working; a match fires on the next
 * fixed step. The pause menu has a Cheats tab with an entry box and the full list. Any cheat
 * sets `cheated` (saved, and badged in the pause menu). This file never reaches the online
 * services, coins or premium state (a test scans it): no Sasta Pass from a cheat.
 */
export class Cheats {
  /** a cheat has been used on this save */
  cheated = false;
  /** opens the pause menu on the Cheats tab (set by Game) */
  onOpenMenu: (() => void) | null = null;
  private buf = '';
  private queued: CheatId[] = [];
  private spawns: ('heli' | 'super' | 'bike')[] = [];

  constructor(private ctx: GameContext) {
    ctx.input.onRawKey = this.onKey;
  }

  private onKey = (code: string): void => {
    // a text box has the keyboard (chat, the pause-menu entry box): not a cheat
    const a = document.activeElement;
    if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA')) return;
    const r = pushCheatKey(this.buf, code);
    this.buf = r.buf;
    if (r.hit) this.queued.push(r.hit.id);
  };

  /** Fixed step: run typed cheats and pending spawns. */
  update(_dt: number): void {
    while (this.queued.length) this.apply(this.queued.shift()!);
    while (this.spawns.length) this.spawn(this.spawns.shift()!);
  }

  /** Apply a cheat now (spawns wait for the next fixed step). Returns the toast text. */
  apply(id: CheatId): string {
    const ctx = this.ctx;
    const p = ctx.player;
    const r = applyCheat(id, {
      money: p.money, health: p.health, maxHealth: p.maxHealth, armor: p.armor,
      stars: ctx.wanted.stars, timeOfDay: ctx.env.timeOfDay, weather: ctx.env.weather as Weather,
    });
    p.money = r.state.money;
    p.health = r.state.health;
    p.armor = r.state.armor;
    ctx.env.timeOfDay = r.state.timeOfDay;
    let toast = r.toast;
    for (const e of r.effects) toast = this.run(e) ?? toast;
    if (id === 'money') toast = `Cheat: Ka-ching! +${formatMoney(100_000, ctx.theme.country)}`;
    this.cheated = r.cheated;
    ctx.hud.toast(toast, 'info');
    ctx.audio.pickup('cash');
    return toast;
  }

  private run(e: CheatEffect): string | null {
    const ctx = this.ctx;
    switch (e.kind) {
      case 'openCheatMenu':
        this.onOpenMenu?.();
        return null;
      case 'allWeapons':
        for (const id of WEAPON_ORDER) {
          ctx.combat.owned[id] = true;
          ctx.combat.states[id].mag = WEAPONS[id].magSize;
          ctx.combat.states[id].reserve = WEAPONS[id].maxReserve;
        }
        ctx.combat.meleeOwned.knife = true;
        return null;
      case 'wanted': {
        const before = ctx.wanted.stars;
        if (e.stars <= 0) clearWanted(ctx.wanted);
        else {
          const w = ctx.wanted;
          w.heat = MAX_HEAT;
          w.stars = MAX_STARS;
          noteSighting(w, ctx.player.position.x, ctx.player.position.z);
          w.knownLook = ctx.player.inVehicle && ctx.player.vehicle ? ctx.player.vehicle.id : ON_FOOT;
        }
        if (ctx.wanted.stars !== before) ctx.bus.emit('wantedChanged', { stars: ctx.wanted.stars });
        return null;
      }
      case 'weather':
        ctx.settings.weather = e.weather;
        return null;
      case 'spawn':
        this.spawns.push(e.vehicle);
        return null;
      case 'unlockProperties':
        ctx.properties.unlockAll();
        return null;
      case 'giveHouse':
        return `Cheat: ${ctx.properties.giveStarter()}`;
    }
  }

  /** Fixed step only (creates physics bodies): drop the vehicle in front of the player. */
  private spawn(id: 'heli' | 'super' | 'bike'): void {
    const ctx = this.ctx;
    const pos = ctx.player.position;
    const yaw = ctx.cameraRig.yaw;
    const d = id === 'heli' ? 14 : ctx.player.inVehicle ? 9 : 6;
    ctx.vehicles.spawn(id, pos.x + Math.sin(yaw) * d, pos.z + Math.cos(yaw) * d, yaw + Math.PI / 2);
  }

  /** The pause menu's Cheats tab: entry box + the code list. */
  renderInto(panel: HTMLElement): void {
    const rows = CHEATS.map((c) => `<tr><td>${c.code}</td><td>${c.desc}</td><td><button data-cheat="${c.id}">Use</button></td></tr>`).join('');
    panel.innerHTML = `
      <div class="help">
        <p>Type a code any time during play (no need to pause), or enter it here. ${this.cheated ? '<span class="cheat-badge">CHEATED</span> This save has used cheats.' : 'Using one marks this save as <b>cheated</b>.'} Cheats never give coins or the Sasta Pass.</p>
        <form class="cheat-entry"><input name="code" autocomplete="off" spellcheck="false" placeholder="Type a code, e.g. DEVBUG" maxlength="20"><button type="submit">Enter</button></form>
        <div class="menu-flash"></div>
        <table class="menu-controls cheat-list">${rows}</table>
      </div>`;
    const flash = (msg: string) => {
      const f = panel.querySelector('.menu-flash');
      if (!f) return;
      f.textContent = msg;
      f.classList.add('show');
      setTimeout(() => f.classList.remove('show'), 1800);
    };
    const input = panel.querySelector('input')!;
    // the box owns the keyboard: keep P / Esc-free typing away from the game's Input
    input.addEventListener('keydown', (e) => {
      if (e.code !== 'Escape') e.stopPropagation();
    });
    panel.querySelector('form')!.addEventListener('submit', (e) => {
      e.preventDefault();
      const c = matchCode(input.value);
      input.value = '';
      if (!c) return flash('Nothing happens. Wrong code?');
      flash(this.apply(c.id));
      if (c.id !== 'devMenu') this.renderBadge(panel);
    });
    panel.querySelector('.cheat-list')!.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (!b?.dataset.cheat) return;
      flash(this.apply(b.dataset.cheat as CheatId));
      this.renderBadge(panel);
    });
  }

  private renderBadge(panel: HTMLElement): void {
    const p = panel.querySelector('.help > p');
    if (p && !p.querySelector('.cheat-badge')) p.innerHTML = p.innerHTML.replace('Using one marks this save as <b>cheated</b>.', '<span class="cheat-badge">CHEATED</span> This save has used cheats.');
  }

  serialize(): boolean {
    return this.cheated;
  }

  load(cheated: boolean | undefined): void {
    this.cheated = cheated === true;
  }

  dispose(): void {
    if (this.ctx.input.onRawKey === this.onKey) this.ctx.input.onRawKey = null;
  }
}
