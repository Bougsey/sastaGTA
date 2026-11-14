import type { GameContext } from '../core/GameContext';
import { challengeEvent, dayIndex, loadChallenges, template, type ChallengeKind, type ChallengeState } from './challengeLogic';
import { stashSpots } from '../world/coins';
import {
  ACHIEVEMENTS, addXp, createProgress, findStash, levelReward, recordStat, STASH_COUNT, validateProgress, XP, xpToNext,
  type Achievement, type ProgressState, type StatId,
} from './progressLogic';

/**
 * XP, levels, secret achievements and hidden stashes. Listens to `xp` / `stat` /
 * `stashFound` events from the other systems, so they never touch progression directly.
 * Owns its own small HUD (level badge + XP bar + banners) and the pause-menu Progress tab.
 */
export class ProgressSystem {
  state: ProgressState = createProgress();
  private offs: (() => void)[] = [];
  private root: HTMLDivElement;
  private badge: HTMLDivElement;
  private fill: HTMLDivElement;
  private feed: HTMLDivElement;
  private banner: HTMLDivElement;
  private bannerQueue: string[] = [];
  private bannerTimer = 0;
  private fiveStarRun = 0;
  private peakStars = 0;

  constructor(private ctx: GameContext, container: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'hud-xp';
    this.root.innerHTML = '<div class="lvl">1</div><div class="bar"><div class="fill"></div></div><div class="xp-feed"></div>';
    container.appendChild(this.root);
    this.badge = this.root.querySelector('.lvl')!;
    this.fill = this.root.querySelector('.fill')!;
    this.feed = this.root.querySelector('.xp-feed')!;
    this.banner = document.createElement('div');
    this.banner.className = 'hud-achievement';
    container.appendChild(this.banner);

    const bus = ctx.bus;
    this.offs.push(
      bus.on('xp', (e) => this.gainXp(e.amount, e.label)),
      bus.on('stat', (e) => this.stat(e.id, e.value)),
      bus.on('stashFound', (e) => this.onStash(e.index)),
      bus.on('wantedChanged', (e) => this.onWanted(e.stars)),
      bus.on('shot', (e) => {
        if (!e.byPlayer) return;
        this.career.shots++;
        this.shotOpen = true;
      }),
      bus.on('hit', (e) => {
        if (!e.byPlayer || (e.target !== 'ped' && e.target !== 'vehicle')) return;
        // a shotgun's pellets count once per shot
        if (this.shotOpen) {
          this.career.shotsHit++;
          this.shotOpen = false;
        }
        if (e.headshot) this.stat('headshots');
      }),
      bus.on('pedKilled', (e) => {
        if (!e.byPlayer) return;
        this.stat('kills');
        if (e.cop) this.stat('copsKilled');
      }),
      bus.on('playerDied', () => this.stat('deaths')),
      bus.on('explosion', (e) => {
        if (e.byPlayer) {
          this.stat('carsWrecked');
          this.gainXp(XP.wreck, 'Wreck');
        }
      }),
    );
  }

  /** XP with a small "+N XP Label" line in the feed. */
  gainXp(amount: number, label: string): void {
    if (!(amount > 0)) return;
    const res = addXp(this.state, amount);
    this.pushFeed(`+${Math.round(amount)} XP <span>${label}</span>`);
    for (const lvl of res.levels) this.queueBanner(`<em>LEVEL UP</em><b>LEVEL ${lvl}</b><small>+${levelReward(lvl)} coins for the Shop</small>`, 'level');
    if (res.coins > 0) this.ctx.player.coins += res.coins;
    this.refreshBar();
  }

  stat(id: StatId, value = 1): void {
    for (const a of recordStat(this.state, id, value)) this.unlock(a);
    // daily challenges listen to the same stats
    const kind: ChallengeKind | null = id === 'bestDrift' ? 'drift' : id === 'bestAir' ? 'air' : id === 'escapeStars' ? 'escape'
      : id === 'hydrants' ? 'hydrant' : id === 'carsWrecked' ? 'wreck' : id === 'gunsSnatched' ? 'snatch'
      : id === 'tips' ? 'tips' : id === 'carsJacked' ? 'jack' : id === 'thievesCaught' ? 'thief' : null;
    if (kind) this.challenge(kind, value);
  }

  /** Daily challenges (three a day, saved). */
  daily: ChallengeState = loadChallenges(null, dayIndex(Date.now()));
  private distAcc = 0;
  private dayCheck = 0;
  /** career counters gathered every tick and flushed into stats once a second */
  private career = { time: 0, drive: 0, walk: 0, fly: 0, shots: 0, shotsHit: 0 };
  private careerT = 0;
  private shotOpen = false;
  private chaseT = 0;

  private flushCareer(): void {
    const c = this.career;
    if (c.time > 0) this.stat('playTime', c.time);
    if (c.drive > 0) this.stat('distDriven', c.drive);
    if (c.walk > 0) this.stat('distWalked', c.walk);
    if (c.fly > 0) this.stat('distFlown', c.fly);
    if (c.shots > 0) this.stat('shots', c.shots);
    if (c.shotsHit > 0) this.stat('shotsHit', c.shotsHit);
    c.time = c.drive = c.walk = c.fly = c.shots = c.shotsHit = 0;
  }

  private challenge(kind: ChallengeKind, value: number): void {
    for (const c of challengeEvent(this.daily, kind, value)) {
      const t = template(c.kind);
      this.ctx.player.coins += t.coins;
      this.queueBanner(`<em>DAILY CHALLENGE</em><b>${t.text(c.target)}</b><small>+${t.xp} XP &middot; +${t.coins} coins</small>`, 'stash');
      this.gainXp(t.xp, 'Daily');
    }
  }

  private unlock(a: Achievement): void {
    this.ctx.player.coins += a.coins;
    this.queueBanner(`<em>SECRET UNLOCKED</em><b>${a.name}</b><small>${a.desc} &middot; +${a.xp} XP${a.coins ? ` &middot; +${a.coins} coins` : ''}</small>`, 'ach');
    this.ctx.audio.hitmarker();
    this.gainXp(a.xp, a.name);
  }

  private onStash(index: number): void {
    if (!findStash(this.state, index)) return;
    const n = this.state.stashes.length;
    const spot = stashSpots(this.ctx.layout, this.ctx.ramps.defs)[index];

    this.queueBanner(`<em>SECRET STASH</em><b>${n} / ${STASH_COUNT}</b><small>+${spot?.value ?? 0} coins</small>`, 'stash');
    this.gainXp(XP.stash, 'Stash');
    this.stat('stashes');
  }

  /** the chase ended without an escape (a bribe): no getaway XP */
  forgetChase(): void {
    this.peakStars = 0;
  }

  private onWanted(stars: number): void {
    // reaching 0 stars while alive = a getaway (escape by hiding, or a respray).
    // peakStars is tracked every tick from the wanted state, so crimes from any source count.
    if (stars === 0 && this.peakStars > 0 && this.ctx.player.mode !== 'dead') {
      const s = this.peakStars;
      this.gainXp(XP.escapePerStar * s, `Escaped ${'★'.repeat(s)}`);
      this.stat('escapes');
      this.stat('escapeStars', s);
    }
    if (stars === 0) this.peakStars = 0;
  }

  update(dt: number): void {
    const ctx = this.ctx;
    const stars = ctx.wanted.stars;
    // distance driven (cars and bikes) and bike top speed feed the daily challenges
    const v = ctx.player.mode === 'driving' ? ctx.player.vehicle : null;
    // career: time, distance by mode, top speed, wanted peak and longest chase
    this.career.time += dt;
    if (v) {
      const sp = Math.abs(v.speed);
      if (v.cfg.heli || v.cfg.plane) this.career.fly += sp * dt;
      else {
        this.career.drive += sp * dt;
        if (!v.cfg.boat && sp * 3.6 > (this.state.stats.topSpeed ?? 0) + 1) this.stat('topSpeed', Math.round(sp * 3.6));
      }
    } else if (ctx.player.mode === 'onFoot') this.career.walk += Math.min(12, Math.abs(ctx.player.moveSpeed)) * dt;
    if (stars > (this.state.stats.maxWanted ?? 0)) this.stat('maxWanted', stars);
    if (stars > 0 && ctx.player.mode !== 'dead') this.chaseT += dt;
    else if (this.chaseT > 0) {
      this.stat('longestChase', Math.round(this.chaseT));
      this.chaseT = 0;
    }
    this.careerT += dt;
    if (this.careerT >= 1) {
      this.careerT = 0;
      this.flushCareer();
    }
    if (v && !v.cfg.heli) {
      this.distAcc += Math.abs(v.speed) * dt;
      if (this.distAcc > 50) {
        this.challenge('distance', this.distAcc);
        this.distAcc = 0;
      }
      if (v.cfg.bike) this.challenge('bikeSpeed', Math.abs(v.speed) * 3.6);
    }
    // a new day brings new challenges
    this.dayCheck -= dt;
    if (this.dayCheck <= 0) {
      this.dayCheck = 60;
      const today = dayIndex(Date.now());
      if (today !== this.daily.day) this.daily = loadChallenges(null, today);
    }
    // death or a silent clear (respawn, debug) ends the chase without a reward
    if (ctx.player.mode === 'dead' || stars === 0) this.peakStars = 0;
    else if (stars > this.peakStars) this.peakStars = stars;
    if (stars >= 5 && ctx.player.mode !== 'dead') {
      this.fiveStarRun += dt;
      if (Math.floor(this.fiveStarRun) % 5 === 0 && Math.floor(this.fiveStarRun) !== Math.floor(this.fiveStarRun - dt)) this.stat('fiveStarTime', this.fiveStarRun);
    } else this.fiveStarRun = 0;
  }

  render(dt: number): void {
    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) this.banner.classList.remove('show');
    } else if (this.bannerQueue.length) {
      this.banner.innerHTML = this.bannerQueue.shift()!;
      this.banner.className = 'hud-achievement show ' + (this.banner.firstElementChild?.getAttribute('data-k') ?? '');
      this.bannerTimer = 3.6;
    }
  }

  private queueBanner(html: string, kind: string): void {
    this.bannerQueue.push(`<div data-k="${kind}" class="ach-${kind}">${html}</div>`);
  }

  private pushFeed(html: string): void {
    const line = document.createElement('div');
    line.innerHTML = html;
    this.feed.appendChild(line);
    while (this.feed.childElementCount > 4) this.feed.firstElementChild!.remove();
    setTimeout(() => line.remove(), 2600);
  }

  private refreshBar(): void {
    this.badge.textContent = String(this.state.level);
    this.fill.style.width = `${Math.min(100, (this.state.xp / xpToNext(this.state.level)) * 100)}%`;
  }

  /** Pause-menu Progress tab: level, stats, stash count and the (mostly secret) achievement list. */
  renderInto(panel: HTMLElement): void {
    const s = this.state;
    const st = (id: StatId) => s.stats[id] ?? 0;
    const rows: [string, string][] = [
      ['Best drift', Math.round(st('bestDrift')).toLocaleString()],
      ['Best airtime', `${st('bestAir').toFixed(1)} s`],
      ['Cops escaped', String(st('escapes'))],
      ['Cars wrecked', String(st('carsWrecked'))],
      ['Guns snatched', String(st('gunsSnatched'))],
      ['Secret stashes', `${s.stashes.length} / ${STASH_COUNT}`],
      ['Unique stunt jumps', `${this.ctx.stuntPark.done.length} / ${this.ctx.stuntPark.defs.length}`],
    ];
    panel.innerHTML = `
      <div class="progress">
        <div class="pg-level"><b>Level ${s.level}</b><div class="bar"><div class="fill" style="width:${(s.xp / xpToNext(s.level)) * 100}%"></div></div><small>${s.xp} / ${xpToNext(s.level)} XP &middot; level-ups pay coins for the Shop</small></div>
        <table class="menu-controls">${rows.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join('')}</table>
        <h3>Today's challenges</h3>
        <div class="pg-ach">${this.daily.list.map((c) => {
          const t = template(c.kind);
          const pct = Math.min(100, (c.progress / c.target) * 100);
          return `<div class="${c.done ? 'got' : ''}"><b>${t.text(c.target)}</b><small>${c.done ? 'Done!' : `${Math.round(pct)}%`} &middot; ${t.coins} coins, ${t.xp} XP</small></div>`;
        }).join('')}</div>
        <h3>Secrets (${s.achievements.length} / ${ACHIEVEMENTS.length})</h3>
        <div class="pg-ach">${ACHIEVEMENTS.map((a) => {
          const got = s.achievements.includes(a.id);
          return `<div class="${got ? 'got' : ''}"><b>${got ? a.name : '???'}</b><small>${got ? a.desc : a.hint}</small></div>`;
        }).join('')}</div>
      </div>`;
  }

  serialize(): ProgressState {
    this.flushCareer();
    return JSON.parse(JSON.stringify(this.state)) as ProgressState;
  }

  loadDaily(data: unknown): void {
    this.daily = loadChallenges(data, dayIndex(Date.now()));
  }

  load(data: unknown): void {
    this.state = validateProgress(data);
    this.ctx.pickups.syncStashes(this.state.stashes);
    this.refreshBar();
  }

  dispose(): void {
    for (const o of this.offs) o();
    this.root.remove();
    this.banner.remove();
  }
}
