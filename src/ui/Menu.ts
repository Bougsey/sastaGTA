import { CONTROLS, HELP } from './helpText';
import { FREE_STUFF, type FreeStuff } from '../ads/offerLogic';
import type { Settings } from '../core/Settings';
import { deviceLabel } from '../core/Settings';
import { detectQuality, probeDevice } from '../core/deviceProbe';
import { CHEATS } from '../core/cheatLogic';

export interface MenuCallbacks {
  resume(): void;
  save(): boolean;
  load(): boolean;
  quit(): void;
  /** resolves with a message to flash */
  /** free stuff for watching an ad: resolves with what to tell the player */
  claimFree(slot: FreeStuff): Promise<string>;
  /** only when payments are set up */
  openPass?(): void;
  /** fills the Profile tab (accounts configured only) */
  renderProfile?(panel: HTMLElement): void;
  settingsChanged(s: Settings, needsReload: boolean): void;
  /** fills the Shop tab */
  renderShop(panel: HTMLElement): void;
  /** fills the Progress tab */
  renderProgress(panel: HTMLElement): void;
  /** fills the Jobs tab */
  renderJobs(panel: HTMLElement): void;
  /** fills the World tab (cities, visas, how to travel) */
  renderWorld?(panel: HTMLElement): void;
  /** fills the Cheats tab (entry box + code list) */
  renderCheats?(panel: HTMLElement): void;
  /** this save has used a cheat (badge next to "Paused") */
  cheated?(): boolean;
}

type Tab = 'main' | 'jobs' | 'progress' | 'world' | 'help' | 'shop' | 'settings' | 'controls' | 'profile' | 'cheats';

/** Pause menu with Settings and Controls tabs. */
export class Menu {
  readonly root: HTMLDivElement;
  private panel: HTMLDivElement;
  private open = false;

  constructor(container: HTMLElement, private settings: Settings, private cb: MenuCallbacks) {
    this.root = document.createElement('div');
    this.root.className = 'menu';
    this.root.innerHTML = `
      <div class="menu-card">
        <h2>Paused</h2>
        <nav>
          <button data-tab="main" class="active">Game</button>
          <button data-tab="jobs">Jobs</button>
          <button data-tab="progress">Progress</button>
          <button data-tab="world">World</button>
          <button data-tab="help">How to play</button>
          <button data-tab="shop">Shop</button>
          <button data-tab="settings">Settings</button>
          <button data-tab="controls">Controls</button>
          ${cb.renderCheats ? '<button data-tab="cheats">Cheats</button>' : ''}
          ${cb.renderProfile ? '<button data-tab="profile">Profile</button>' : ''}
        </nav>
        <div class="menu-panel"></div>
      </div>`;
    container.appendChild(this.root);
    this.panel = this.root.querySelector('.menu-panel')!;
    this.root.querySelector('nav')!.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (!b) return;
      this.root.querySelectorAll('nav button').forEach((x) => x.classList.toggle('active', x === b));
      this.show(b.dataset.tab as Tab);
    });
    this.show('main');
  }

  get isOpen(): boolean {
    return this.open;
  }

  setOpen(o: boolean): void {
    this.open = o;
    this.root.classList.toggle('show', o);
    if (o) {
      this.root.querySelectorAll('nav button').forEach((x, i) => x.classList.toggle('active', i === 0));
      this.show('main');
      this.root.querySelector('h2')!.innerHTML = `Paused${this.cb.cheated?.() ? ' <span class="cheat-badge">CHEATED</span>' : ''}`;
    }
  }

  /** Switch to a tab (e.g. the DEVBUG cheat opens Cheats). */
  showTab(tab: Tab): void {
    this.root.querySelectorAll<HTMLButtonElement>('nav button').forEach((x) => x.classList.toggle('active', x.dataset.tab === tab));
    this.show(tab);
  }

  private flash(msg: string): void {
    const f = this.panel.querySelector('.menu-flash');
    if (f) {
      f.textContent = msg;
      f.classList.add('show');
      setTimeout(() => f.classList.remove('show'), 1600);
    }
  }

  private show(tab: Tab): void {
    if (tab === 'world') {
      if (this.cb.renderWorld) this.cb.renderWorld(this.panel);
      else this.panel.innerHTML = '';
      return;
    }
    const s = this.settings;
    if (tab === 'profile' && this.cb.renderProfile) {
      this.cb.renderProfile(this.panel);
      return;
    }
    if (tab === 'jobs') {
      this.cb.renderJobs(this.panel);
      return;
    }
    if (tab === 'cheats' && this.cb.renderCheats) {
      this.cb.renderCheats(this.panel);
      return;
    }
    if (tab === 'help') {
      this.panel.innerHTML = `<div class="help">${HELP.map(([h, p]) => `<h3>${h}</h3><p>${p}</p>`).join('')}</div>`;
      return;
    }
    if (tab === 'progress') {
      this.cb.renderProgress(this.panel);
      return;
    }
    if (tab === 'shop') {
      this.cb.renderShop(this.panel);
      return;
    }
    if (tab === 'main') {
      this.panel.innerHTML = `
        <div class="menu-buttons">
          <button data-a="resume" class="primary">Resume</button>
          <button data-a="save">Save game</button>
          <button data-a="load">Load last save</button>
          <button data-a="fs">Fullscreen (lets Ctrl work as a key)</button>
          <button data-a="quit">Quit to title</button>
        </div>
        <h3 class="menu-sub">Free stuff <small>watch a short ad</small></h3>
        ${this.cb.openPass ? '<button class="menu-pass">Sasta Pass: no ads, all of this free</button>' : ''}
        <div class="menu-free">${FREE_STUFF.map((f) => `<button data-free="${f.slot}">▶ ${f.label}</button>`).join('')}</div>
        <div class="menu-flash"></div>`;
      this.panel.querySelector('.menu-pass')?.addEventListener('click', () => this.cb.openPass?.());
      this.panel.querySelector('.menu-free')!.addEventListener('click', (e) => {
        const b = (e.target as HTMLElement).closest('button');
        if (b) void this.cb.claimFree(b.dataset.free as FreeStuff).then((m) => this.flash(m));
      });
      this.panel.querySelector('.menu-buttons')!.addEventListener('click', (e) => {
        const a = (e.target as HTMLElement).closest('button')?.dataset.a;
        if (a === 'resume') this.cb.resume();
        else if (a === 'save') this.flash(this.cb.save() ? 'Saved.' : 'Saving failed (storage blocked?)');
        else if (a === 'load') this.flash(this.cb.load() ? 'Loaded.' : 'No save found.');
        else if (a === 'fs') {
          // fullscreen + keyboard lock: browser shortcuts like Ctrl+W go to the game instead
          // of closing the tab (Chrome/Edge; elsewhere it's just fullscreen)
          void document.documentElement.requestFullscreen?.().then(() => {
            const kb = (navigator as Navigator & { keyboard?: { lock?(keys?: string[]): Promise<void> } }).keyboard;
            return kb?.lock?.(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'KeyR', 'KeyT', 'KeyN', 'ControlLeft']);
          }).then(() => this.flash('Fullscreen: Ctrl is safe to use now'), () => this.flash('Fullscreen not available here'));
        } else if (a === 'quit') this.cb.quit();
      });
    } else if (tab === 'settings') {
      this.panel.innerHTML = `
        <form class="menu-settings">
          <label>Graphics quality
            <select name="quality">
              <option value="auto">Auto (detect my device)</option>
              <option value="low">Low (fastest)</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
            </select>
          </label>
          <p class="hint" data-o="device"></p>
          <label class="check"><input type="checkbox" name="dynamicResolution"> Dynamic resolution (keeps FPS smooth)</label>
          <details class="menu-adv"><summary>Advanced graphics</summary>
            <label>Render resolution <span data-o="renderScale"></span><input type="range" name="renderScale" min="0.5" max="1.5" step="0.05"></label>
            <label>FPS limit
              <select name="fpsCap"><option value="0">Match display</option><option value="60">60</option><option value="30">30 (saves battery)</option></select>
            </label>
            <label>Shadows
              <select name="shadowsMode"><option value="auto">Preset</option><option value="on">On</option><option value="off">Off</option></select>
            </label>
            <label>Glow / bloom
              <select name="bloomMode"><option value="auto">Preset</option><option value="on">On</option><option value="off">Off</option></select>
            </label>
            <label>People &amp; traffic <span data-o="crowd"></span><input type="range" name="crowd" min="0.5" max="1.5" step="0.1"></label>
            <label>View distance <span data-o="viewDistance"></span><input type="range" name="viewDistance" min="0.7" max="1.6" step="0.1"></label>
            <p class="hint">Resolution and FPS limit apply right away; the rest after the city reloads.</p>
          </details>
          <label>Field of view <span data-o="fov"></span><input type="range" name="fov" min="55" max="90" step="1"></label>
          <label>Mouse sensitivity <span data-o="mouseSensitivity"></span><input type="range" name="mouseSensitivity" min="0.2" max="3" step="0.05"></label>
          <label class="check"><input type="checkbox" name="invertY"> Invert Y axis</label>
          <label>Volume <span data-o="volume"></span><input type="range" name="volume" min="0" max="1" step="0.05"></label>
          <label>Music <span data-o="music"></span><input type="range" name="music" min="0" max="1" step="0.05"></label>
          <label>Weather
            <select name="weather">
              <option value="auto">Dynamic</option><option value="clear">Clear</option><option value="rain">Rain</option><option value="fog">Fog</option>
            </select>
          </label>
          <label>Day length <span data-o="timeScale"></span><input type="range" name="timeScale" min="0" max="10" step="0.5"></label>
          <label>Driving style
            <select name="drivingStyle">
              <option value="grip">Grip (planted, like GTA; only the handbrake slides)</option>
              <option value="drift">Drift (loose, easy slides)</option>
            </select>
          </label>
          <label class="check"><input type="checkbox" name="npcVoices"> People speak aloud (voices)</label>
          <label class="check"><input type="checkbox" name="cameraFx"> Camera feel (impact freeze-frames, drift cam, speed rumble)</label>
          <label data-touch-only>Touch button size <span data-o="touchScale"></span><input type="range" name="touchScale" min="0.7" max="1.5" step="0.05"></label>
          <label class="check"><input type="checkbox" name="showFps"> Show FPS</label>
          <p class="hint">Quality changes apply after a reload of the city (the game restarts from your last save point).</p>
        </form>`;
      const form = this.panel.querySelector('form')!;
      const q = (n: string) => form.elements.namedItem(n) as HTMLInputElement | HTMLSelectElement;
      q('quality').value = s.qualityMode;
      (q('dynamicResolution') as HTMLInputElement).checked = s.dynamicResolution;
      q('fov').value = String(s.fov);
      q('mouseSensitivity').value = String(s.mouseSensitivity);
      (q('invertY') as HTMLInputElement).checked = s.invertY;
      q('volume').value = String(s.volume);
      q('music').value = String(s.music);
      q('weather').value = s.weather;
      q('timeScale').value = String(s.timeScale);
      (q('showFps') as HTMLInputElement).checked = s.showFps;
      (q('npcVoices') as HTMLInputElement).checked = s.npcVoices;
      (q('cameraFx') as HTMLInputElement).checked = s.cameraFx;
      q('drivingStyle').value = s.drivingStyle;
      q('renderScale').value = String(s.renderScale);
      q('touchScale').value = String(s.touchScale);
      if (!matchMedia('(pointer: coarse)').matches) form.querySelector<HTMLElement>('[data-touch-only]')!.style.display = 'none';
      q('fpsCap').value = String(s.fpsCap);
      q('shadowsMode').value = s.shadowsMode;
      q('bloomMode').value = s.bloomMode;
      q('crowd').value = String(s.crowd);
      q('viewDistance').value = String(s.viewDistance);
      {
        const dev = probeDevice();
        form.querySelector('[data-o="device"]')!.textContent = `Detected: ${deviceLabel(navigator.userAgent, dev.gpu, dev.cores)} · recommended ${detectQuality(dev)}${s.qualityMode === 'auto' ? '' : ` (you picked ${s.qualityMode})`}`;
      }
      const label = () => {
        form.querySelector('[data-o="renderScale"]')!.textContent = `${Math.round(s.renderScale * 100)}%`;
        form.querySelector('[data-o="touchScale"]')!.textContent = `${Math.round(s.touchScale * 100)}%`;
        form.querySelector('[data-o="crowd"]')!.textContent = `${Math.round(s.crowd * 100)}%`;
        form.querySelector('[data-o="viewDistance"]')!.textContent = `${Math.round(s.viewDistance * 100)}%`;
        form.querySelector('[data-o="fov"]')!.textContent = `${s.fov}°`;
        form.querySelector('[data-o="mouseSensitivity"]')!.textContent = s.mouseSensitivity.toFixed(2);
        form.querySelector('[data-o="volume"]')!.textContent = `${Math.round(s.volume * 100)}%`;
        form.querySelector('[data-o="music"]')!.textContent = s.music === 0 ? 'off' : `${Math.round(s.music * 100)}%`;
        form.querySelector('[data-o="timeScale"]')!.textContent = s.timeScale === 0 ? 'frozen' : `${Math.round(24 / s.timeScale)} min`;
      };
      label();
      form.addEventListener('input', () => {
        const prevQuality = s.qualityMode;
        s.qualityMode = q('quality').value as Settings['qualityMode'];
        s.dynamicResolution = (q('dynamicResolution') as HTMLInputElement).checked;
        s.fov = Number(q('fov').value);
        s.mouseSensitivity = Number(q('mouseSensitivity').value);
        s.invertY = (q('invertY') as HTMLInputElement).checked;
        s.volume = Number(q('volume').value);
        s.music = Number(q('music').value);
        s.weather = q('weather').value as Settings['weather'];
        s.timeScale = Number(q('timeScale').value);
        s.showFps = (q('showFps') as HTMLInputElement).checked;
        s.npcVoices = (q('npcVoices') as HTMLInputElement).checked;
        s.cameraFx = (q('cameraFx') as HTMLInputElement).checked;
        s.drivingStyle = q('drivingStyle').value === 'drift' ? 'drift' : 'grip';
        const prevAdv = `${s.shadowsMode}${s.bloomMode}${s.crowd}${s.viewDistance}`;
        s.renderScale = Number(q('renderScale').value);
        s.touchScale = Number(q('touchScale').value);
        const cap = Number(q('fpsCap').value);
        s.fpsCap = cap === 30 || cap === 60 ? cap : 0;
        s.shadowsMode = q('shadowsMode').value as Settings['shadowsMode'];
        s.bloomMode = q('bloomMode').value as Settings['bloomMode'];
        s.crowd = Number(q('crowd').value);
        s.viewDistance = Number(q('viewDistance').value);
        label();
        this.cb.settingsChanged(s, prevQuality !== s.qualityMode || prevAdv !== `${s.shadowsMode}${s.bloomMode}${s.crowd}${s.viewDistance}`);
      });
    } else {
      const cheats = CHEATS.map((c) => `<tr><td>Cheat: ${c.desc}</td><td>${c.code}</td></tr>`).join('');
      this.panel.innerHTML = `<table class="menu-controls">${CONTROLS.map(([a, k]) => `<tr><td>${a}</td><td>${k}</td></tr>`).join('')}<tr><td colspan="2"><b>Cheat codes</b>: type them during play (no pause), or use the Cheats tab. Using any marks the save as cheated.</td></tr>${cheats}</table>`;
    }
  }

  dispose(): void {
    this.root.remove();
  }
}
