import { GUN_SHOP_NAME } from '../shop/gunShopLogic';
import { hitIndicatorAngle } from '../core/feelLogic';
import { CONE_HALF, CONE_RANGE } from '../ai/searchLogic';
import { WORSHIP } from '../world/worshipLogic';
import type { GameContext } from '../core/GameContext';
import { districtAt, type DistrictId } from '../world/CityGen';
import { cityFeatures, districtName } from '../world/themeHelpers';
import { DARAVI_NAME, inDaravi } from '../world/india/daravi';
import { airportLayout, ferryLayout } from '../world/airportLogic';
import { escapeTime, MAX_STARS, searchRadius } from '../ai/wanted';
import { MELEE } from '../combat/meleeLogic';
import { formatMoney } from '../world/travelLogic';
import { BREATH_MAX } from '../character/swimLogic';
import { drawPlaneIcon } from './mapIcons';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent: HTMLElement, html = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  e.className = cls;
  if (html) e.innerHTML = html;
  parent.appendChild(e);
  return e;
};

export interface DeathChoice {
  keepGear: boolean;
}

/** DOM-based HUD. Reads game state every frame; never mutates gameplay except via callbacks. */
export class HUD {
  readonly root: HTMLDivElement;
  private crosshair: HTMLDivElement;
  private hitmarker: HTMLDivElement;
  private stars: HTMLSpanElement[] = [];
  private starsWrap: HTMLDivElement;
  private money: HTMLDivElement;
  private coins: HTMLDivElement;
  private evade: HTMLDivElement;
  private evadeLabel: HTMLSpanElement;
  private evadeFill: HTMLDivElement;
  private lastCoins = -1;
  private lastMoney = NaN;
  private health: HTMLDivElement;
  private healthFill: HTMLDivElement;
  private armorBar: HTMLDivElement;
  private armorFill: HTMLDivElement;
  private foodBar: HTMLDivElement;
  private foodFill: HTMLDivElement;
  private weapon: HTMLDivElement;
  private ammo: HTMLDivElement;
  private speedo: HTMLCanvasElement;
  /** on-screen control card for helicopters / bikes */
  private vehHelp: HTMLDivElement;
  private vehHelpKind = '';
  private vehHelpAt = -99;
  private breathEl: HTMLDivElement;
  private breathFill: HTMLElement;
  private speedoCtx: CanvasRenderingContext2D;
  private vehHealth: HTMLDivElement;
  private vehHealthFill: HTMLDivElement;
  private prompt: HTMLDivElement;
  private toasts: HTMLDivElement;
  private district: HTMLDivElement;
  private vignette: HTMLDivElement;
  private fadeEl: HTMLDivElement;
  private death: HTMLDivElement;
  private nitro: HTMLDivElement;
  private nitroFill: HTMLDivElement;
  private stunt: HTMLDivElement;
  private drift: HTMLDivElement;
  private lastStunt = '';
  private lastDrift = '';
  private mission: HTMLDivElement;
  private missionTitle: HTMLDivElement;
  private missionObj: HTMLDivElement;
  private missionTimer: HTMLDivElement;
  private missionResult: HTMLDivElement;
  private lastObj = '';
  private lastTimer = '';
  private lastResult = '';
  private minimap: HTMLCanvasElement;
  private mm: CanvasRenderingContext2D;
  private mapImage: HTMLCanvasElement;
  /** the pre-rendered city map (1 px per metre, MAP_PAD metres of margin) for the full map view */
  get cityMap(): HTMLCanvasElement {
    return this.mapImage;
  }
  private hitTimer = 0;
  private damageFlash = 0;
  /** damage direction arcs (pooled): shooter position + seconds left */
  private hitDirs: { el: HTMLDivElement; x: number; z: number; t: number }[] = [];
  private lastDistrict: DistrictId | null = null;
  /** Mayanagri: inside the Daravi Street settlement (its own name on the banner) */
  private inDaravi = false;
  private districtTimer = 0;
  private fadeTimer = 0;
  private fadeHold = 0;
  private fadeTotal = 0;
  private lastSpeedDraw = -1;
  private offs: (() => void)[] = [];
  onDeathChoice: ((c: DeathChoice) => void) | null = null;

  constructor(private ctx: GameContext, container: HTMLElement) {
    this.root = el('div', 'hud', container);
    this.vignette = el('div', 'hud-vignette', this.root);
    for (let i = 0; i < 4; i++) this.hitDirs.push({ el: el('div', 'hud-hitdir', this.root), x: 0, z: 0, t: 0 });
    this.crosshair = el('div', 'hud-crosshair', this.root, '<i></i><i></i><i></i><i></i><b></b>');
    this.hitmarker = el('div', 'hud-hitmarker', this.root, '<i></i><i></i><i></i><i></i>');
    const tr = el('div', 'hud-tr', this.root);
    this.starsWrap = el('div', 'hud-stars', tr);
    for (let i = 0; i < MAX_STARS; i++) this.stars.push(el('span', 'star', this.starsWrap, '★'));
    this.evade = el('div', 'hud-evade', tr, '<span></span><div class="bar"><div class="fill"></div></div>');
    this.evadeLabel = this.evade.querySelector('span')!;
    this.evadeFill = this.evade.querySelector('.fill')!;
    this.money = el('div', 'hud-money', tr, '$0');
    this.coins = el('div', 'hud-coins', tr, '<i></i><span>0</span>');

    const bl = el('div', 'hud-bl', this.root);
    this.minimap = el('canvas', 'hud-minimap', bl);
    this.minimap.width = this.minimap.height = 190;
    this.mm = this.minimap.getContext('2d')!;
    el('div', 'hud-maphint', bl, '<kbd>M</kbd> Map &amp; GPS');
    this.health = el('div', 'hud-bar hud-health', bl);
    this.healthFill = el('div', 'fill', this.health);
    this.armorBar = el('div', 'hud-bar hud-armor', bl);
    this.armorFill = el('div', 'fill', this.armorBar);
    // food meter: shows once you're below 60% (world/Food)
    this.foodBar = el('div', 'hud-bar hud-food', bl);
    this.foodFill = el('div', 'fill', this.foodBar);

    const br = el('div', 'hud-br', this.root);
    this.weapon = el('div', 'hud-weapon', br);
    this.ammo = el('div', 'hud-ammo', br);
    this.speedo = el('canvas', 'hud-speedo', br);
    this.vehHelp = el('div', 'hud-vehhelp', this.root);
    this.breathEl = el('div', 'hud-breath', this.root);
    this.breathEl.innerHTML = '<span>AIR</span><div><i></i></div>';
    this.breathFill = this.breathEl.querySelector('i')!;
    this.speedo.width = this.speedo.height = 170;
    this.speedoCtx = this.speedo.getContext('2d')!;
    this.vehHealth = el('div', 'hud-bar hud-vehhealth', br);
    this.vehHealthFill = el('div', 'fill', this.vehHealth);
    this.nitro = el('div', 'hud-bar hud-nitro', br);
    this.nitroFill = el('div', 'fill', this.nitro);

    this.stunt = el('div', 'hud-stunt', this.root);
    this.drift = el('div', 'hud-drift', this.root);
    this.mission = el('div', 'hud-mission', this.root);
    this.missionTitle = el('div', 'title', this.mission);
    this.missionObj = el('div', 'obj', this.mission);
    this.missionTimer = el('div', 'timer', this.mission);
    this.missionResult = el('div', 'hud-mission-result', this.root);
    this.prompt = el('div', 'hud-prompt', this.root);
    this.toasts = el('div', 'hud-toasts', this.root);
    this.district = el('div', 'hud-district', this.root);
    this.fadeEl = el('div', 'hud-fade', this.root);
    this.death = el('div', 'hud-death', this.root, `
      <h1>KNOCKED OUT</h1>
      <p>You were patched up at the clinic. Your weapons were confiscated.</p>
      <div class="row">
        <button data-c="ad">▶ Watch ad &middot; keep your gear</button>
        <button data-c="continue">Continue</button>
      </div>`);
    this.death.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (!b) return;
      this.death.classList.remove('show');
      this.onDeathChoice?.({ keepGear: b.dataset.c === 'ad' });
    });

    this.mapImage = this.renderMapImage();
    this.offs.push(
      ctx.bus.on('hit', (e) => {
        if (e.byPlayer && e.target !== 'world') {
          // shotgun pellets land in the same step: one sound per volley
          if (this.hitTimer < 0.12) ctx.audio.hitmarker();
          this.hitTimer = Math.max(this.hitTimer, 0.15);
          this.hitmarker.classList.toggle('head', !!e.headshot);
        }
      }),
      // a kill: the marker goes big and red and lingers a beat
      ctx.bus.on('pedKilled', (e) => {
        if (!e.byPlayer) return;
        this.hitTimer = 0.4;
        this.hitmarker.classList.add('kill');
      }),
      ctx.bus.on('playerDamaged', (e) => {
        this.damageFlash = Math.min(1, this.damageFlash + e.amount / 30);
        if (e.fromX !== undefined && e.fromZ !== undefined) {
          // reuse the arc already pointing near this shooter, else the oldest one
          let slot = this.hitDirs[0];
          for (const h of this.hitDirs) {
            if (h.t > 0 && Math.hypot(h.x - e.fromX, h.z - e.fromZ) < 4) { slot = h; break; }
            if (h.t < slot.t) slot = h;
          }
          slot.x = e.fromX;
          slot.z = e.fromZ;
          slot.t = 1.4;
        }
      }),
      ctx.bus.on('toast', (e) => this.toast(e.text, e.kind)),
    );
  }

  private renderMapImage(): HTMLCanvasElement {
    const L = this.ctx.layout;
    const pad = 70;
    const H = this.ctx.city.harbor;
    // the map reaches further south than the other sides, to take in the bay and the island
    const south = H.island.z + H.island.r + 25 - L.half;
    const size = Math.ceil(L.size + pad * 2);
    const c = document.createElement('canvas');
    c.width = size;
    c.height = Math.ceil(L.size + pad + south);
    const g = c.getContext('2d')!;
    const ox = L.half + pad;
    g.fillStyle = '#2c3d2a';
    g.fillRect(0, 0, size, c.height);
    g.fillStyle = '#16384f';
    g.fillRect(0, ox + H.wallZ, size, c.height);
    // piers + island
    g.fillStyle = '#8a6a4a';
    for (const p of H.piers) g.fillRect(ox + p.x - p.halfW, ox + p.z0, p.halfW * 2, p.z1 - p.z0);
    g.fillStyle = '#d9c690';
    g.beginPath();
    g.arc(ox + H.island.x, ox + H.island.z, H.island.r, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#5f8a4a';
    g.beginPath();
    g.arc(ox + H.island.x, ox + H.island.z, H.island.r * 0.7, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#c7302a';
    g.beginPath();
    g.arc(ox + H.island.x, ox + H.island.z, 3, 0, Math.PI * 2);
    g.fill();
    // airport (runway + apron + terminal) and the ferry, from the same pure layouts Travel uses
    const feat = cityFeatures(this.ctx.theme);
    if (feat.airport) {
      const A = airportLayout(L);
      g.fillStyle = '#8f9295';
      g.fillRect(ox + A.apron.minX, ox + A.apron.minZ, A.apron.maxX - A.apron.minX, A.apron.maxZ - A.apron.minZ);
      g.fillStyle = '#3a3c40';
      g.fillRect(ox + A.parking.minX, ox + A.parking.minZ, A.parking.maxX - A.parking.minX, A.parking.maxZ - A.parking.minZ);
      g.fillStyle = '#2b2d31';
      g.fillRect(ox + A.runway.x - A.runway.halfW, ox + A.runway.z0, A.runway.halfW * 2, A.runway.z1 - A.runway.z0);
      g.fillStyle = '#e9e9e4';
      for (let z = A.runway.z0 + 6; z < A.runway.z1 - 6; z += 14) g.fillRect(ox + A.runway.x - 0.6, ox + z, 1.2, 7);
      g.fillStyle = '#c9ced4';
      g.fillRect(ox + A.terminal.minX, ox + A.terminal.minZ, A.terminal.maxX - A.terminal.minX, A.terminal.maxZ - A.terminal.minZ);
    }
    if (feat.ferry) {
      const F = ferryLayout(L, H.piers);
      if (F) {
        g.fillStyle = '#e6e1d6';
        g.fillRect(ox + F.kiosk.minX, ox + F.kiosk.minZ, F.kiosk.maxX - F.kiosk.minX, F.kiosk.maxZ - F.kiosk.minZ);
        g.fillStyle = '#1d2c44';
        g.fillRect(ox + F.ship.x - F.ship.length / 2, ox + F.ship.z - F.ship.beam / 2, F.ship.length, F.ship.beam);
      }
    }
    g.fillStyle = '#4a4e55';
    g.fillRect(ox - L.half, ox - L.half, L.size, L.size);
    const colors: Record<DistrictId, string> = { downtown: '#8b8f99', suburbs: '#a59e8a', industrial: '#8a7f70', waterfront: '#8fa1a8' };
    for (const b of L.blocks) {
      g.fillStyle = '#6b6f75';
      g.fillRect(ox + b.minX, ox + b.minZ, b.maxX - b.minX, b.maxZ - b.minZ);
      for (const l of b.lots) {
        g.fillStyle = l.kind === 'park' ? '#4f7a3a' : colors[l.district];
        g.fillRect(ox + l.x - l.w / 2, ox + l.z - l.d / 2, l.w, l.d);
        if (l.door?.enterable) {
          g.fillStyle = '#66ffcc';
          g.beginPath();
          g.arc(ox + l.door.x, ox + l.door.z, 3, 0, Math.PI * 2);
          g.fill();
        }
      }
    }
    return c;
  }

  /** Hide the whole HUD (photo mode). */
  setHidden(h: boolean): void {
    this.root.style.display = h ? 'none' : '';
  }

  toast(text: string, kind: 'info' | 'district' | 'warn' = 'info'): void {
    if (kind === 'district') {
      this.district.textContent = text;
      this.district.classList.add('show');
      this.districtTimer = 3;
      return;
    }
    const t = el('div', `toast ${kind}`, this.toasts, '');
    t.textContent = text;
    setTimeout(() => t.classList.add('out'), 2600);
    setTimeout(() => t.remove(), 3200);
    while (this.toasts.children.length > 4) this.toasts.firstChild?.remove();
  }

  /** Fade to black over `inTime`, hold `hold` seconds, then fade back. */
  fade(inTime: number, hold: number): void {
    this.fadeTimer = 0;
    this.fadeHold = hold;
    this.fadeTotal = inTime;
    this.fadeEl.style.transition = `opacity ${inTime}s`;
    this.fadeEl.style.opacity = '1';
  }

  showDeath(show: boolean): void {
    this.death.classList.toggle('show', show);
  }

  setVisible(v: boolean): void {
    this.root.style.display = v ? '' : 'none';
  }

  update(dt: number): void {
    const ctx = this.ctx;
    const player = ctx.player;
    const combat = ctx.combat;
    const mode = player.mode;
    const onFoot = mode === 'onFoot';
    const v = player.inVehicle ? player.vehicle : null;

    // Fade
    if (this.fadeTotal > 0) {
      this.fadeTimer += dt;
      if (this.fadeTimer > this.fadeTotal + this.fadeHold) {
        this.fadeEl.style.opacity = '0';
        this.fadeTotal = 0;
      }
    }

    // Crosshair
    const showCross = (onFoot || player.mode === 'driving') && (player.aiming || player.firing) && !(onFoot && combat.melee);
    this.crosshair.style.display = showCross ? '' : 'none';
    if (showCross) {
      const px = 6 + (combat.spread / Math.tan((ctx.camera.fov * Math.PI) / 360)) * (innerHeight / 2);
      this.crosshair.style.setProperty('--gap', `${Math.min(60, px).toFixed(1)}px`);
    }
    this.hitTimer -= dt;
    this.hitmarker.style.opacity = this.hitTimer > 0 ? '1' : '0';
    if (this.hitTimer <= 0) this.hitmarker.classList.remove('kill');

    // Stars
    const stars = ctx.wanted.stars;
    const flashing = ctx.wanted.seen && Math.floor(performance.now() / 250) % 2 === 0;
    const hiding = stars > 0 && !ctx.wanted.seen;
    for (let i = 0; i < MAX_STARS; i++) {
      const s = this.stars[i];
      s.classList.toggle('on', i < stars);
      s.classList.toggle('flash', i < stars && flashing);
      s.classList.toggle('dim', i < stars && hiding && Math.floor(performance.now() / 600) % 2 === 0);
    }
    this.starsWrap.style.visibility = stars > 0 ? 'visible' : 'hidden';
    // escape meter: fills while you're out of sight; "LOSING THEM" tells you it's working
    const evading = stars > 0 && !ctx.wanted.seen && player.mode !== 'dead';
    this.evade.style.display = evading ? 'block' : 'none';
    if (evading) {
      const lkd = Math.hypot(player.position.x - ctx.wanted.lkpX, player.position.z - ctx.wanted.lkpZ);
      const out = lkd > searchRadius(stars);
      this.evadeFill.style.width = `${Math.min(100, (ctx.wanted.unseenTime / escapeTime(stars)) * 100)}%`;
      this.evadeLabel.textContent = out ? 'LOSING THEM ×2' : 'HIDING: get out of the red zone';
    }
    if (player.money !== this.lastMoney) {
      this.lastMoney = player.money;
      this.money.textContent = formatMoney(player.money, ctx.theme.country);
    }
    if (player.coins !== this.lastCoins) {
      if (this.lastCoins >= 0 && player.coins > this.lastCoins) {
        this.coins.classList.remove('pop');
        void this.coins.offsetWidth;
        this.coins.classList.add('pop');
      }
      this.lastCoins = player.coins;
      this.coins.lastElementChild!.textContent = player.coins.toLocaleString();
    }

    // Health
    this.healthFill.style.width = `${Math.max(0, player.health)}%`;
    this.health.classList.toggle('low', player.health < 30);
    // body armour (hidden without a vest)
    this.armorBar.style.display = player.armor > 0.5 ? '' : 'none';
    this.armorFill.style.width = `${Math.max(0, player.armor)}%`;
    this.foodBar.style.display = player.hunger < 60 ? '' : 'none';
    this.foodFill.style.width = `${Math.round(player.hunger)}%`;
    this.foodBar.classList.toggle('low', player.hunger < 25);
    this.foodBar.classList.toggle('refreshed', player.refreshed > 0);
    this.damageFlash = Math.max(0, this.damageFlash - dt * 1.2);
    const lowPulse = player.health < 30 && mode !== 'dead' ? 0.25 + Math.sin(performance.now() / 200) * 0.1 : 0;
    this.vignette.style.opacity = String(Math.min(1, this.damageFlash + lowPulse));
    // damage arcs follow the camera, so turning toward the shooter brings the arc to the top
    const camYaw = this.ctx.cameraRig.forwardYaw;
    for (const h of this.hitDirs) {
      if (h.t <= 0) continue;
      h.t = Math.max(0, h.t - dt);
      const ang = hitIndicatorAngle(camYaw, player.position.x, player.position.z, h.x, h.z);
      h.el.style.transform = `rotate(${ang.toFixed(3)}rad)`;
      h.el.style.opacity = h.t > 0 ? String(Math.min(1, h.t / 0.6)) : '0';
    }

    // Weapon / ammo
    const showGun = onFoot || (mode === 'driving' && (player.aiming || player.firing));
    this.weapon.style.display = showGun ? '' : 'none';
    this.ammo.style.display = showGun ? '' : 'none';
    if (showGun && combat.melee && onFoot) {
      // fists / knife: no ammo
      this.weapon.textContent = MELEE[combat.melee].name;
      this.ammo.innerHTML = combat.blocking ? '<span class="reload">BLOCKING</span>' : '<b>∞</b>';
    } else if (showGun) {
      const st = combat.currentState;
      this.weapon.textContent = combat.currentConfig.name;
      this.ammo.innerHTML = st.reloading ? '<span class="reload">RELOADING</span>' : `<b>${st.mag}</b> / ${st.reserve}`;
    }

    // Speedometer + vehicle health
    this.speedo.style.display = v ? '' : 'none';
    // air bar while diving (and while it refills)
    const air = player.breath / BREATH_MAX;
    this.breathEl.classList.toggle('show', player.underwater || air < 0.999);
    this.breathFill.style.width = `${Math.round(air * 100)}%`;
    this.breathEl.classList.toggle('low', air < 0.3);
    // controls card: shown for a few seconds when you get on (full list in Pause > Controls)
    const kind = !v ? '' : v.cfg.plane ? 'plane' : v.cfg.tank ? 'tank' : v.cfg.heli ? (v.autoLand ? 'heli-auto' : 'heli') : v.cfg.bike ? 'bike' : '';
    if (kind !== this.vehHelpKind) {
      this.vehHelpKind = kind;
      this.vehHelpAt = ctx.time;
      this.vehHelp.style.display = kind ? '' : 'none';
      if (kind === 'plane') {
        this.vehHelp.innerHTML = `<b>AEROPLANE</b>
          <span><kbd>W</kbd> throttle &middot; <kbd>S</kbd> brake / airbrake</span>
          <span><kbd>Space</kbd> nose up (take off above 85 km/h) &middot; <kbd>Shift</kbd> nose down</span>
          <span><kbd>A</kbd>/<kbd>D</kbd> bank and turn &middot; too slow = stall</span>
          <span>Land gently, wings level. Fly out past the coast to leave the city &middot; <kbd>F</kbd> bail out</span>`;
      } else if (kind === 'tank') {
        this.vehHelp.innerHTML = `<b>TANK</b>
          <span><kbd>Mouse</kbd> aims the turret &middot; <kbd>Left click</kbd> fires the main gun</span>
          <span><kbd>W</kbd>/<kbd>S</kbd>/<kbd>A</kbd>/<kbd>D</kbd> drive: it crushes almost anything</span>`;
      } else if (kind.startsWith('heli')) {
        this.vehHelp.innerHTML = `<b>HELICOPTER</b>${kind === 'heli-auto' ? '<em>AUTO-LANDING&hellip;</em>' : ''}
          <span><kbd>Mouse</kbd> turn (nose follows the camera)</span>
          <span><kbd>W</kbd>/<kbd>S</kbd> forward / back &middot; <kbd>A</kbd>/<kbd>D</kbd> slide</span>
          <span><kbd>Space</kbd> climb &middot; <kbd>Shift</kbd> descend (gentle near the ground)</span>
          <span><kbd>L</kbd> auto-land &middot; <kbd>F</kbd> get out</span>`;
      } else if (kind === 'bike') {
        this.vehHelp.innerHTML = `<b>BIKE</b>
          <span><kbd>S</kbd> brakes &middot; <kbd>Space</kbd> rear brake / slide</span>
          <span><kbd>Ctrl</kbd>/<kbd>X</kbd> wheelie (hold) &middot; <kbd>Shift</kbd> nitro</span>
          <span>In the air: <kbd>W</kbd>/<kbd>S</kbd> flip &middot; <kbd>A</kbd>/<kbd>D</kbd> spin</span>`;
      }
    }
    this.vehHelp.classList.toggle('faded', ctx.time - this.vehHelpAt > 8);
    this.vehHealth.style.display = v ? '' : 'none';
    if (v) {
      const kmh = Math.round(Math.abs(v.speed) * 3.6);
      // helicopters also show altitude above the ground (m)
      const alt = v.cfg.heli ? Math.max(0, Math.round(v.position.y - 1)) : -1;
      const key = kmh * 10000 + alt;
      if (key !== this.lastSpeedDraw) {
        this.drawSpeedo(kmh, (v.cfg.maxSpeed * 3.6) | 0, alt);
        this.lastSpeedDraw = key;
      }
      this.vehHealthFill.style.width = `${Math.max(0, v.health)}%`;
      this.vehHealth.classList.toggle('low', v.health < 40);
    }
    this.nitro.style.display = v ? '' : 'none';
    if (v) {
      const st = ctx.stunts.state;
      this.nitroFill.style.width = `${(st.nitro * 100).toFixed(1)}%`;
      this.nitro.classList.toggle('boost', st.boosting);
      this.nitro.classList.toggle('ready', st.nitro >= 0.1);
    }
    const sp = ctx.stunts.popupTimer > 0 ? ctx.stunts.popup : '';
    if (sp !== this.lastStunt) {
      this.lastStunt = sp;
      if (sp) this.stunt.innerHTML = sp;
      this.stunt.classList.toggle('bad', !ctx.stunts.popupGood);
    }
    this.stunt.classList.toggle('show', !!sp);
    const dr = v ? ctx.stunts.liveText : '';
    if (dr !== this.lastDrift) {
      this.lastDrift = dr;
      if (dr) this.drift.innerHTML = dr;
    }
    this.drift.classList.toggle('show', !!dr);

    // Prompt
    let prompt = '';
    const it = player.interaction;
    if (mode === 'onFoot' && it) {
      if (it.kind === 'vehicle') prompt = `<kbd>F</kbd> ${it.vehicle.driver === 'traffic' || it.vehicle.driver === 'service' || it.vehicle.driver === 'racer' ? 'Steal' : 'Enter'} ${it.vehicle.cfg.name}`;
      else if (it.kind === 'door') prompt = `<kbd>F</kbd> Enter ${it.door.interior === 'gunshop' ? GUN_SHOP_NAME : it.door.interior === 'shop' ? 'store' : it.door.interior === 'safehouse' ? 'safehouse' : it.door.name ?? (it.door.interior in WORSHIP ? WORSHIP[it.door.interior as keyof typeof WORSHIP].name : it.door.interior)}`;
      else prompt = `<kbd>F</kbd> ${it.label}`;
    } else if (mode === 'onFoot' && player.swimming) {
      prompt = player.climbOut ? '<kbd>Space</kbd> Climb out' : 'Swimming: head for a pier, the island or the seawall';
    }
    const ms = ctx.missions;
    if (ms.prompt) prompt = ms.prompt;
    if (ctx.races.prompt) prompt = ctx.races.prompt;
    if (ctx.travel?.prompt) prompt = ctx.travel.prompt;
    if (ctx.properties?.prompt) prompt = ctx.properties.prompt;
    if (ctx.sideJobs?.prompt && !prompt) prompt = ctx.sideJobs.prompt;
    if (ctx.street?.prompt) prompt = ctx.street.prompt;
    if (ctx.bribe?.prompt) prompt = ctx.bribe.prompt;
    if (ctx.cricket?.prompt) prompt = ctx.cricket.prompt;
    if (ctx.vigilante?.prompt && !prompt) prompt = ctx.vigilante.prompt;
    if (ctx.animals?.prompt && !prompt) prompt = ctx.animals.prompt;
    if (ctx.food?.prompt && !prompt) prompt = ctx.food.prompt;
    if (ctx.rides?.prompt && (!prompt || ctx.rides.trip)) prompt = ctx.rides.prompt;
    this.prompt.innerHTML = prompt;
    this.prompt.style.opacity = prompt ? '1' : '0';

    // District banner on change
    if (!ctx.interiors.inside) {
      const d = districtAt(ctx.layout, player.position.x, player.position.z);
      if (d !== this.lastDistrict) {
        if (this.lastDistrict !== null && !this.inDaravi) this.toast(districtName(ctx.theme, d), 'district');
        this.lastDistrict = d;
      }
      // Daravi Street has its own name (it straddles the airport land and the slum blocks)
      const dv = inDaravi(ctx.city.india?.daravi ?? null, player.position.x, player.position.z);
      if (dv !== this.inDaravi) {
        this.inDaravi = dv;
        this.toast(dv ? DARAVI_NAME : districtName(ctx.theme, d), 'district');
      }
    }
    this.districtTimer -= dt;
    if (this.districtTimer <= 0) this.district.classList.remove('show');

    this.updateMission();
    this.drawMinimap();
  }

  private updateMission(): void {
    const ms = this.ctx.missions;
    const obj = ms.objective;
    this.mission.classList.toggle('show', !!obj);
    if (obj !== this.lastObj) {
      this.lastObj = obj;
      this.missionTitle.textContent = ms.title;
      this.missionObj.textContent = obj;
      if (obj) {
        this.missionObj.classList.remove('flash');
        void this.missionObj.offsetWidth; // restart the CSS animation
        this.missionObj.classList.add('flash');
      }
    }
    const t = ms.timeLeft;
    const ts = t < 0 ? '' : `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
    if (ts !== this.lastTimer) {
      this.lastTimer = ts;
      this.missionTimer.textContent = ts;
      this.missionTimer.classList.toggle('low', t >= 0 && t < 15);
    }
    const res = ms.resultTimer > 0 ? ms.resultText : '';
    if (res !== this.lastResult) {
      this.lastResult = res;
      this.missionResult.innerHTML = res;
      this.missionResult.classList.toggle('pass', ms.resultPassed);
    }
    this.missionResult.classList.toggle('show', !!res);
  }

  private drawSpeedo(kmh: number, max: number, alt = -1): void {
    const g = this.speedoCtx;
    const c = 85;
    g.clearRect(0, 0, 170, 170);
    const a0 = Math.PI * 0.75, a1 = Math.PI * 2.25;
    g.lineCap = 'round';
    g.lineWidth = 10;
    g.strokeStyle = 'rgba(255,255,255,0.12)';
    g.beginPath();
    g.arc(c, c, 66, a0, a1);
    g.stroke();
    const t = Math.min(1, kmh / Math.max(1, max));
    const grad = g.createLinearGradient(0, 170, 170, 0);
    grad.addColorStop(0, '#3ef0c8');
    grad.addColorStop(0.7, '#ffd23e');
    grad.addColorStop(1, '#ff4a4a');
    g.strokeStyle = grad;
    g.beginPath();
    g.arc(c, c, 66, a0, a0 + (a1 - a0) * t);
    g.stroke();
    // ticks
    g.lineWidth = 2;
    g.strokeStyle = 'rgba(255,255,255,0.5)';
    for (let i = 0; i <= 10; i++) {
      const a = a0 + ((a1 - a0) * i) / 10;
      g.beginPath();
      g.moveTo(c + Math.cos(a) * 52, c + Math.sin(a) * 52);
      g.lineTo(c + Math.cos(a) * 58, c + Math.sin(a) * 58);
      g.stroke();
    }
    g.fillStyle = '#fff';
    g.font = '700 38px "Rajdhani", system-ui, sans-serif';
    g.textAlign = 'center';
    g.fillText(String(kmh), c, c + 10);
    g.font = '600 13px "Rajdhani", system-ui, sans-serif';
    g.fillStyle = 'rgba(255,255,255,0.65)';
    g.fillText('KM/H', c, c + 30);
    if (alt >= 0) {
      g.font = '700 15px "Rajdhani", system-ui, sans-serif';
      g.fillStyle = '#5ad8ff';
      g.fillText(`ALT ${alt} m`, c, c + 52);
    }
  }

  private drawMinimap(): void {
    const ctx = this.ctx;
    const g = this.mm;
    const S = 190, half = S / 2;
    const L = ctx.layout;
    const pad = 70;
    const p = ctx.player.position;
    const inside = !!ctx.interiors.inside;
    g.clearRect(0, 0, S, S);
    g.save();
    g.beginPath();
    g.arc(half, half, half - 2, 0, Math.PI * 2);
    g.clip();
    g.fillStyle = '#1b2430';
    g.fillRect(0, 0, S, S);
    if (!inside) {
      const v = ctx.player.vehicle;
      const zoom = v ? Math.max(0.55, 1.1 - Math.abs(v.speed) * 0.012) : 1.2;
      const yaw = ctx.cameraRig.forwardYaw;
      const rot = -Math.PI / 2 - Math.atan2(Math.cos(yaw), Math.sin(yaw));
      g.translate(half, half);
      g.rotate(rot);
      g.scale(zoom, zoom);
      const ox = L.half + pad;
      g.drawImage(this.mapImage, -(p.x + ox), -(p.z + ox));
      // police
      const pb = ctx.police.boat;
      if (pb) {
        g.fillStyle = Math.floor(performance.now() / 200) % 2 ? '#ff3b3b' : '#3b7bff';
        g.beginPath();
        g.arc(pb.v.position.x - p.x, pb.v.position.z - p.z, 5 / zoom, 0, Math.PI * 2);
        g.fill();
      }
      for (const pc of ctx.police.cars) {
        g.fillStyle = Math.floor(performance.now() / 200) % 2 ? '#ff3b3b' : '#3b7bff';
        g.beginPath();
        g.arc(pc.position.x - p.x, pc.position.z - p.z, 4 / zoom, 0, Math.PI * 2);
        g.fill();
      }
      for (const cop of ctx.peds.peds) {
        if (!cop.active || cop.role !== 'cop' || cop.state === 'dead') continue;
        g.fillStyle = '#4f8bff';
        g.fillRect(cop.x - p.x - 1.5 / zoom, cop.z - p.z - 1.5 / zoom, 3 / zoom, 3 / zoom);
      }
      // searching units' sight cones (keep out of them to slip away)
      if (ctx.wanted.stars > 0 && !ctx.wanted.seen) {
        g.fillStyle = 'rgba(255, 210, 90, 0.3)';
        g.strokeStyle = 'rgba(255, 210, 90, 0.75)';
        g.lineWidth = 1.2 / zoom;
        for (const pc of ctx.police.cars) {
          const cx = pc.position.x - p.x, cz = pc.position.z - p.z;
          if (cx * cx + cz * cz > 160 * 160) continue;
          const a = Math.atan2(Math.cos(pc.yaw), Math.sin(pc.yaw));
          g.beginPath();
          g.moveTo(cx, cz);
          g.arc(cx, cz, CONE_RANGE, a - CONE_HALF, a + CONE_HALF);
          g.closePath();
          g.fill();
          g.stroke();
        }
      }
      // police search area: where they last saw you (leave it to shake them twice as fast)
      if (ctx.wanted.stars > 0 && !ctx.wanted.seen) {
        g.fillStyle = 'rgba(255, 70, 70, 0.13)';
        g.strokeStyle = 'rgba(255, 90, 90, 0.55)';
        g.lineWidth = 1.5 / zoom;
        g.beginPath();
        g.arc(ctx.wanted.lkpX - p.x, ctx.wanted.lkpZ - p.z, searchRadius(ctx.wanted.stars), 0, Math.PI * 2);
        g.fill();
        g.stroke();
      }
      // dropped guns nearby (stashes stay secret: no blips)
      g.fillStyle = '#7fa0ff';
      const cr = 1.8 / zoom;
      for (const it of ctx.pickups.items) {
        if (!it.active || it.kind !== 'weapon') continue;
        const dx = it.x - p.x, dz = it.z - p.z;
        if (dx * dx + dz * dz > 80 * 80) continue;
        g.fillRect(dx - cr, dz - cr, cr * 2, cr * 2);
      }
      // respray garages (spray-can green)
      for (const b of ctx.respray.blips) this.blip(g, b.x - p.x, b.z - p.z, zoom, '#38ff8a', 5);
      // safehouse garage (blue)
      if (ctx.garage.spot) this.blip(g, ctx.garage.spot.x - p.x, ctx.garage.spot.z - p.z, zoom, '#3ba7ff', 5);
      // helipads (cyan)
      for (const b of ctx.helipads.blips) this.blip(g, b.x - p.x, b.z - p.z, zoom, '#5ad8ff', 5);
      // landmarks (gun shop, army base, ...)
      for (const b of ctx.landmarkBlips ?? []) this.blip(g, b.x - p.x, b.z - p.z, zoom, b.color, 5);
      // airport + ferry terminal
      if (ctx.travel) for (const b of ctx.travel.blips) {
        if (b.label === 'AIRPORT') drawPlaneIcon(g, b.x - p.x, b.z - p.z, 6.5 / zoom, '#ffffff', -rot, '#1b6fa8');
        else this.blip(g, b.x - p.x, b.z - p.z, zoom, b.color, 6);
      }
      // stunt park (pink)
      if (ctx.stuntPark?.enabled) this.blip(g, ctx.stuntPark.layout.blipX - p.x, ctx.stuntPark.layout.blipZ - p.z, zoom, '#ff3fb4', 6);
      // GPS route to the waypoint (purple), waypoint clamped to the minimap edge
      const route = ctx.map.route;
      if (route.length > 1) {
        g.strokeStyle = '#c77dff';
        g.lineWidth = 4 / zoom;
        g.lineJoin = 'round';
        g.beginPath();
        for (let i = 0; i < route.length; i++) {
          const x = route[i].x - p.x, z = route[i].z - p.z;
          if (i) g.lineTo(x, z);
          else g.moveTo(x, z);
        }
        g.stroke();
      }
      const wp = ctx.map.waypoint;
      if (wp) {
        let dx = wp.x - p.x, dz = wp.z - p.z;
        const maxR = (half - 10) / zoom;
        const r = Math.hypot(dx, dz);
        if (r > maxR) { dx *= maxR / r; dz *= maxR / r; }
        this.blip(g, dx, dz, zoom, '#c77dff', 6);
      }
      // job givers + objective target (the target is clamped to the minimap edge)
      for (const b of ctx.missions.giverBlips) {
        if (!b.active) continue;
        this.blip(g, b.x - p.x, b.z - p.z, zoom, b.color, 5);
      }
      const tb = ctx.missions.targetBlip;
      if (tb.active) {
        let dx = tb.x - p.x, dz = tb.z - p.z;
        const maxR = (half - 10) / zoom;
        const r = Math.hypot(dx, dz);
        if (r > maxR) { dx *= maxR / r; dz *= maxR / r; }
        this.blip(g, dx, dz, zoom, tb.color, 6);
      }
      // a fleeing bag snatcher (clamped to the edge)
      for (const thb of [ctx.thief?.blip, ctx.vigilante?.blip, ctx.carMeet?.blip, ...(ctx.street?.blips ?? [])]) {
        if (!thb?.active) continue;
        let dx = thb.x - p.x, dz = thb.z - p.z;
        const maxR = (half - 10) / zoom;
        const r = Math.hypot(dx, dz);
        if (r > maxR) { dx *= maxR / r; dz *= maxR / r; }
        this.blip(g, dx, dz, zoom, thb.color, 6);
      }
      // street races: start spots + the next checkpoint (clamped to the edge)
      for (const b of ctx.races.blips) if (b.active) this.blip(g, b.x - p.x, b.z - p.z, zoom, b.color, 5);
      const rb = ctx.races.targetBlip;
      if (rb.active) {
        let dx = rb.x - p.x, dz = rb.z - p.z;
        const maxR = (half - 10) / zoom;
        const r = Math.hypot(dx, dz);
        if (r > maxR) { dx *= maxR / r; dz *= maxR / r; }
        this.blip(g, dx, dz, zoom, rb.color, 6);
      }
      g.setTransform(1, 0, 0, 1, 0, 0);
    } else {
      g.fillStyle = 'rgba(255,255,255,0.5)';
      g.font = '600 13px system-ui';
      g.textAlign = 'center';
      g.fillText('INDOORS', half, half + 32);
    }
    g.restore();
    // player arrow (always points up = camera forward, rotated by facing relative to camera)
    const rel = (ctx.player.inVehicle && ctx.player.vehicle ? ctx.player.vehicle.yaw : ctx.player.yaw) - ctx.cameraRig.forwardYaw;
    g.save();
    g.translate(half, half);
    g.rotate(-rel);
    g.fillStyle = '#fff';
    g.strokeStyle = '#000';
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(0, -8);
    g.lineTo(6, 6);
    g.lineTo(0, 3);
    g.lineTo(-6, 6);
    g.closePath();
    g.fill();
    g.stroke();
    g.restore();
    // ring
    g.strokeStyle = ctx.wanted.stars > 0 ? (Math.floor(performance.now() / 250) % 2 ? '#ff3b3b' : '#3b7bff') : 'rgba(255,255,255,0.35)';
    g.lineWidth = 3;
    g.beginPath();
    g.arc(half, half, half - 2, 0, Math.PI * 2);
    g.stroke();
  }

  private blip(g: CanvasRenderingContext2D, x: number, z: number, zoom: number, color: string, r: number): void {
    g.fillStyle = color;
    g.strokeStyle = '#000';
    g.lineWidth = 1.5 / zoom;
    g.beginPath();
    g.arc(x, z, r / zoom, 0, Math.PI * 2);
    g.fill();
    g.stroke();
  }

  dispose(): void {
    for (const o of this.offs) o();
    this.root.remove();
  }
}
