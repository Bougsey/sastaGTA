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

const CONTROLS: [string, string][] = [
  ['Street dance (crowds tip)', 'B'],
  ['Bribe a cop (1-2 stars, stand next to one)', 'F'],
  ['Bat in a street cricket match (India: stand at the stumps)', 'F'],
  ['Vigilante (in a police car)', 'J'],
  ['Pet / adopt a street dog', 'F'],
  ['Move / Drive', 'W A S D  ·  Left stick'],
  ['Look', 'Mouse  ·  Right stick'],
  ['Sprint / Nitro (in a car)', 'Shift  ·  A'],
  ['Walk / jog toggle (on foot)', 'C  ·  Caps Lock'],
  ['Jump / Handbrake (tap + steer to drift)', 'Space  ·  B / X'],
  ['Camera view (incl. first person)', 'V  ·  R3'],
  ['Enter / exit vehicle, doors, start a job', 'F or E  ·  Y'],
  ['Aim (ADS), also from a car', 'Right mouse  ·  LT'],
  ['Fire, also from a car', 'Left mouse  ·  RT'],
  ['Reload', 'R  ·  RB'],
  ['Pistol / Rifle / Shotgun / Next', '1 / 2 / 3 / Q / mouse wheel  ·  LB'],
  ['Fists / Knife (tap left mouse to combo, right mouse blocks)', '0 / 4'],
  ['Weapon wheel (slow motion)', 'Hold Tab'],
  ['City map + waypoint', 'M'],
  ['Photo mode (free camera, filters, save PNG)', 'O'],
  ['Helicopter: steer (nose follows the camera)', 'Mouse'],
  ['Helicopter: forward / back · strafe left / right', 'W S  ·  A D'],
  ['Helicopter: up / down', 'Space  ·  Shift'],
  ['Bike: front + rear brake · rear brake (slide)', 'S  ·  Space'],
  ['Bike: wheelie (hold, balance with W / S) · in the air: flips / spins', 'X  ·  W S / A D'],
  ['Parachute (while falling from height)', 'Space'],
  ['Horn', 'H'],
  ['Side job (in a taxi / auto / cab, or on a scooter / bike): start · stop', 'J'],
  ['Talk to someone nearby (on foot) · close the chat', 'T  ·  Esc'],
  ['Ride a taxi / auto as a passenger (when one is stopped next to you)', 'G'],
  ['Radio station (in a car)', 'R'],
  ['Pause', 'Esc / P  ·  Start'],
  ['Debug overlay (dev)', 'F3 / `  ·  Select'],
];

/** The rules of the city (pause menu → How to play). */
const HELP: [string, string][] = [
  ['Getting around', 'Walk up to any car and press F to get in (you can pull drivers out, and take police cars once they have stopped). Helicopters wait on the helipads at the edge of town (cyan on the map). Press M for the city map: click to set a waypoint and follow the purple GPS line.'],
  ['Wanted level', 'Crimes give you stars: shooting, hurting people, stealing cars, hitting cops. More stars bring more police; at 4 stars a helicopter with a searchlight joins in, and roadblocks appear.'],
  ['Losing the cops', 'Police only chase you while they can see you. Once they lose sight of you they search the red zone on the minimap (where they last saw you). Leave that zone and the stars drop twice as fast.'],
  ['Switching rides', 'Police look for the car they last saw you in. Swap cars (or get out and walk) while nobody is watching and they keep hunting the old one. Up close, or after a long look, they still recognise you. The helicopter’s searchlight follows you no matter what you drive, so break line of sight: get under cover, go indoors, or outrun the spot.'],
  ['Your garage', 'The blue bay outside your safehouse (blue on the map) is your garage: stop any car or bike on it to keep it. It waits there whenever you come back.'],
  ['Buying property', 'Yellow FOR SALE blips are homes you can buy: walk to the ring by the door and press F. Each needs a level and the cash. Once it’s yours (green blip) it’s a save point (F at the door: sleep 8 h, save), and you wake up at your nearest home after a death.'],
  ['Garages, helipads, docks', 'Owned homes have slots: drive a car or bike onto the blue pad by the kerb, land a helicopter on the penthouse roof pad, or stop a boat in the dock ring off the seawall to store it (repaired, paint kept). Stored vehicles wait in their slot whenever you come home. F at the door opens the garage list: take one out, release it, or swap it for whatever is on the pad.'],
  ['Spray & Go', 'Drive into a Spray & Go garage (green on the map) while the cops can’t see you: new paint, full repair, and the wanted level is gone. $150 plus $100 per star.'],
  ['Jobs & story arcs', 'Orange beacons are jobs. They come in three stories (Street Cred, Harbor Business, Loud Money): finishing one job unlocks the next, and finishing a whole story pays a bonus. Finish all three to unlock The Big Score. The Jobs tab here lists everything and can set a waypoint to any open job.'],
  ['Emergency services', 'Explosions, burning cars and people down get a 911 call: a fire engine or an ambulance drives over with lights and sirens. Firefighters hose down burning cars and wrecks, paramedics get people back on their feet, and patch you up if you’re hurt and standing close. You can steal either one (it’s a crime).'],
  ['Street races', 'Teal beacons with a checkered band (teal on the map) are street races. Drive in with any car or bike, with no stars, and press F: you line up with three rivals, 3-2-1-GO, then hit the teal checkpoints in order (the GPS shows the way). 1st pays $800, 2nd $300, 3rd $100, plus XP. Leave your ride for over 10 s or pick up 3★ and the race is off.'],
  ['Police tactics','Some cruisers don’t chase you: they race down side streets to the next junction you’re heading for and park across it. Turn off early, or ram through (it hurts).'],
  ['Photo mode', 'Press O anywhere: the game freezes and you get a free camera. WASD + mouse to move, Q/E down/up, wheel to zoom, Z/X to tilt, F for filters, [ and ] for time of day, Space saves a PNG to your downloads.'],
  ['Boats & the harbor', 'South of the seawall is the bay. Two piers (white blips on the map) have speedboats moored beside them. Hold Space while turning to power-slide. Far out on the water the cops on shore lose you, but from 2★ a harbor patrol boat comes after you. Fall in and you swim: Space climbs out next to a pier, the seawall or the island. Cars that go off the end of a pier sink.'],
  ['Motorbike', 'There’s a bike next to your starting car. S squeezes both brakes (the nose dives, at the limit the rear lifts), Space is the rear brake: lock it with some steering and the back steps out into a slide, then feed the throttle to power out. Grip is shared between turning and braking: grab a fistful of front brake while leaned over and the front tucks, you go down and get thrown. Brake before the corner. Full throttle off the line pulls a wheelie. Get back on a fallen bike to pick it up.'],
  ['Bike stunts', 'Hold X to pull a wheelie: the throttle lifts the front, the brake drops it. Balance it and the distance pays out, but lean back too far and you loop it. Off a jump, hold W for a front flip, S (or X) for a backflip, A/D to spin. Land on your wheels to get paid; land on your head and you go flying. Crashes throw you clear: you tumble, lie there a moment and get back up.'],
  ['Parachute & big jumps', 'Falling from height (out of a helicopter, off the tallest tower)? Press Space to open your parachute: it slows you to a gentle sink, W glides faster, S flares, A/D steer. Launch anything off a ramp fast enough and time slows down for a moment mid-air.'],
  ['Stunt park & unique jumps', 'The stunt park (pink on the map) fills the grass strip north-west of town: kickers, a mega ramp over a gap, a half-pipe, a canyon gap, a table-top, a quarter-pipe and a banked turn linking the two lanes. Ramps with pink flags are unique stunt jumps (seven in all, some out on the other grass strips): hit one fast enough, fly, and land in the right spot (past the gap) for a cash and XP bonus. The flags turn green once done.'],
  ['Helicopter', 'The mouse flies it: the nose turns to wherever you look. W/S forward and back, A/D slide sideways, Space/Shift climb and descend. Altitude shows under the speedometer. Jumping out up high hurts: falls of more than about 3–4 m cost health, and much over 15 m is fatal.'],
  ['Damage', 'Cars wear down in stages: lights shatter, bumpers drop, the hood and trunk come loose and fly off. Smoke means the engine is struggling; fire means get out now.'],
  ['Melee', 'Press 0 for fists or 4 for the knife. Left click attacks: keep tapping for a jab, cross and a hook that knocks people down; the knife slashes hard. Hold right click to block punches. Some people will fight back, and hitting anyone (cops especially) is a crime.'],
  ['Weapons', 'Hold Tab for the weapon wheel (or use 1/2/3, 4 for the knife, 0 for fists, Q, the mouse wheel). Downed cops and armed people drop their guns: walk over them to grab them. Hold right mouse in a car to aim out of the window.'],
  ['XP, coins and secrets', 'Drifts, jumps, escapes, jobs and wrecks give XP. Each level pays coins for the Shop. There are 12 secret achievements and 10 hidden coin stashes: corners of the map, mid-air over the big jumps, and one on the tallest roof in town.'],
  ['Side jobs (steady money)', 'Get in the right ride and press J to go on duty. Sasta City: taxi fares in a cab or sedan, pizza delivery on a bike or scooter. Mayanagri: auto-rickshaw fares and dabba delivery on a scooter. Udyana Nagara: app-cab rides in a hatch, sedan or cab, food delivery on a scooter. Follow the GPS to the yellow beam, stop to pick up, then stop at the green beam. Fast trips earn tips, trips in a row build a streak bonus (every 5th pays extra), and pay grows with your level. Crashing with a passenger cuts the fare; late deliveries pay half. J again goes off duty.'],
  ['Street life', 'Press <b>B</b> to dance anywhere: people stop to watch and some toss tips (dance by a wedding baraat for a bonus). Press <b>F</b> next to a stray dog to adopt it: it follows you and goes for anyone who starts a fight with you. In the Indian cities, stand at the stumps of a street cricket match and press F to bat an over (press F as the ball reaches you). Sasta City has car meets: rows of fast cars parked up (orange blip).'],
  ['Stop, thief! & Vigilante', 'Now and then someone gets their bag snatched near you: catch the thief (red marker) for a reward. Hitting a thief is no crime. In a police car, press <b>J</b> for Vigilante: chase down fleeing criminals and stop them (wreck the car or box it in until they give up).'],
  ['Climbing, rope & parachute', 'Space at a wall climbs it (up to about 3 m), and Space again in mid-air grabs a ledge. With a grappling rope (gun shop or the courier), aim at a roof edge and press <b>Z</b> to get hauled up. You only have a parachute if you bought one or took the one under an aircraft seat; Space in the air opens it. No chute from up high is a bad day. Pressing F while driving fast makes you dive out: it hurts.'],
  ['Phone', 'Press <b>N</b> for your phone, then <b>1-4</b> to call: the mechanic fixes the car you are sitting in, the lawyer talks one wanted star away (up to 3 stars), the doctor patches you up, the courier brings a parachute or a grappling rope. Each costs money and needs a breather between calls.'],
  ['Bribes & tyres', 'At 1-2 stars, press <b>F</b> next to a cop on foot or a stopped police car to offer a bribe. Indian cops usually take it; Sasta City ones rarely do, and a refused bribe costs you a star. Shoot low over a wheel to burst a car’s tyres; at 3+ stars the police go for yours (fix them at a Spray & Go).'],
  ['Profile, phone & offline', 'The 👤 button (title screen) or the Profile tab: career stats, achievements, a daily streak (coins every day you play, more on a run), the Look tab (character creator) and a shareable stats card. On a phone you get touch controls. Install the game from the title screen to play offline in its own window.'],
  ['Cheat codes', `Type a code during play, no pause needed (movement keys keep working): ${CHEATS.map((c) => `<b>${c.code}</b> ${c.desc.toLowerCase()}`).join(' · ')}. Or enter one in the Cheats tab. Any cheat marks the save as cheated; cheats never give coins or the Sasta Pass.`],
  ['Jobs', 'Orange markers start jobs: races, deliveries, an insurance scam and a heat challenge. Cash rewards, with a bonus for being quick.'],
];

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
        <div class="menu-free">${FREE_STUFF.map((f) => `<button data-free="${f.slot}">▶ ${f.label}</button>`).join('')}</div>
        <div class="menu-flash"></div>`;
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
