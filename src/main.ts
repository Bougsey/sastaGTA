/**
 * Entry point: title screen only. three.js, Rapier and every game system load
 * lazily when the player presses Play, so the first paint is a few KB.
 */
import './style.css';
import './ui/travel.css';
import { loadSettings, resolveQuality, safeStorage } from './core/Settings';
import { assetTier, detectQuality, probeDevice, probeNet } from './core/deviceProbe';
import { SaveSystem, type SaveData } from './save/SaveSystem';
import { CITIES, DEFAULT_CITY, START_CITIES, type CityId } from './world/theme';
import type { ArrivalKind } from './world/travelLogic';
import type { Game, Scenario } from './Game';
import { TitleMusic } from './audio/titleTheme';
import { OnlineHub } from './online/hub';
import { chooseSave } from './online/cloudSaveLogic';
import { initAnalytics, track, validGaId } from './online/analytics';
import { installErrorReporting, reportError } from './core/errorReport';
import { isStaleBuildError, mayAutoReload, startErrorText } from './core/faultLogic';
import { showCrash } from './ui/crashScreen';

const params = new URLSearchParams(location.search);
const scenario = (params.get('scenario') as Scenario) ?? null;
const debug = params.has('debug');
const autostart = params.has('autostart') || !!scenario;
const vehicle = params.get('vehicle') ?? undefined;
// ?world=<cityId> (dev): load that city directly
const worldParam = params.get('world');
const world: CityId | undefined = worldParam && worldParam in CITIES ? (worldParam as CityId) : undefined;

const app = document.getElementById('app')!;
const title = document.getElementById('title')!;
const loader = document.getElementById('loader')!;
const bar = loader.querySelector<HTMLDivElement>('.bar i')!;
const label = loader.querySelector<HTMLDivElement>('.label')!;
// travel screen (shown instead of the plain loader while flying / sailing to the next city)
const route = document.createElement('div');
route.className = 'travel-route';
loader.prepend(route);
const continueBtn = document.getElementById('btn-continue') as HTMLButtonElement;
const playBtn = document.getElementById('btn-play') as HTMLButtonElement;
const saves = new SaveSystem(safeStorage());
const cloudBtn = document.getElementById('btn-cloud') as HTMLButtonElement;

// Accounts / cloud saves / Sasta Pass: dormant unless the VITE_FIREBASE_* env vars are set.
// The Firebase SDK only loads when the player opens the account panel or was signed in before.
const online = new OnlineHub(safeStorage());
online.boot();

// Vercel Web Analytics + Speed Insights (production builds; enable both in the Vercel dashboard)
if (import.meta.env.PROD && online.cfg.analytics) {
  void import('@vercel/analytics').then((m) => m.inject()).catch(() => {});
  void import('@vercel/speed-insights').then((m) => m.injectSpeedInsights()).catch(() => {});
}

let game: Game | null = null;

installErrorReporting();
initAnalytics(import.meta.env.PROD ? validGaId(import.meta.env.VITE_GA_ID) : null);

// A new version was deployed while this tab was open: its old files are gone. Fetch the new
// page once and carry on from where the player was, instead of failing on Play.
const RELOAD_KEY = 'sasta.reloadedAt';
const RESUME_KEY = 'sasta.resume';
function reloadOnce(resume: 'new' | 'continue' | null): boolean {
  try {
    const last = sessionStorage.getItem(RELOAD_KEY);
    if (!navigator.onLine || !mayAutoReload(last === null ? null : Number(last), Date.now())) return false;
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
    if (resume) sessionStorage.setItem(RESUME_KEY, resume);
  } catch {
    return false; // no session storage: can't guard against a reload loop, so don't
  }
  location.reload();
  return true;
}
const hasWebGL = () => {
  try {
    return !!document.createElement('canvas').getContext('webgl2');
  } catch {
    return false;
  }
};

// Offline / installable (PWA): production builds only (the dev server serves source files)
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  void import('./pwa').then((m) => m.setupPwa(title)).catch(() => {});
}

// Title music: starts on the first click / key press (browsers block sound before that),
// mute is remembered, and it fades out when the game loads.
const store = safeStorage();
const MUTE_KEY = 'sasta.titleMusicMuted';
const music = new TitleMusic(store?.getItem(MUTE_KEY) === '1');
const muteBtn = document.createElement('button');
muteBtn.className = 'title-music';
const paintMute = () => {
  muteBtn.textContent = music.muted ? '♪ Music: off' : '♪ Music: on';
};
paintMute();
muteBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  music.muted = !music.muted;
  store?.setItem(MUTE_KEY, music.muted ? '1' : '0');
  if (music.muted) music.stop(0.4);
  else music.start();
  paintMute();
});
title.appendChild(muteBtn);
const gfxBtn = document.createElement('button');
gfxBtn.className = 'title-gfx';
gfxBtn.textContent = '⚙ Graphics';
gfxBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  void import('./ui/TitleGraphics').then((m) => m.openTitleGraphics());
});
title.appendChild(gfxBtn);
// phones: touch controls, not keyboard ones
if (matchMedia('(pointer: coarse)').matches) {
  const hint = title.querySelector('.hint');
  if (hint) hint.textContent = 'Left thumb: move / steer · drag right side: look · on-screen buttons: fire, jump, enter cars · play in landscape';
}
// What's new: a button, and the panel once after each update (not for scripted / autostart runs)
const newsBtn = document.createElement('button');
newsBtn.className = 'title-news';
newsBtn.textContent = "✨ What's new";
newsBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  void import('./ui/whatsNew').then((m) => m.openWhatsNew(store));
});
title.appendChild(newsBtn);
if (!params.has('autostart') && !scenario) {
  void import('./ui/whatsNew').then((m) => {
    if (m.shouldShowNews(store) && !title.classList.contains('hidden')) m.openWhatsNew(store);
  });
}

// Where a new game starts: two Indian cities. The US is another country: you fly there in the game.
const START_KEY = 'sasta.startCity';
let startCity: CityId = DEFAULT_CITY;
{
  const saved = store?.getItem(START_KEY) as CityId | null | undefined;
  if (saved && START_CITIES.includes(saved)) startCity = saved;
  const row = document.getElementById('title-start')!;
  const BLURB: Partial<Record<CityId, [string, string]>> = {
    mumbai: ['Mumbai style', 'Sea face, chawls, black-and-yellow taxis'],
    bengaluru: ['Bengaluru style', 'Rain trees, metro, tech parks, worse traffic'],
  };
  const paintStart = () => row.querySelectorAll<HTMLButtonElement>('button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.city === startCity)));
  for (const id of START_CITIES) {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.city = id;
    b.setAttribute('role', 'radio');
    b.innerHTML = `<b>${CITIES[id].name}</b><i>${BLURB[id]![0]}</i><small>${BLURB[id]![1]}</small>`;
    b.addEventListener('click', () => {
      startCity = id;
      store?.setItem(START_KEY, id);
      paintStart();
    });
    row.appendChild(b);
  }
  const abroad = document.createElement('p');
  abroad.textContent = `✈ ${CITIES.sasta.name}, USA: buy a visa and a ticket at the airport`;
  row.appendChild(abroad);
  paintStart();
}

let cloudSave: SaveData | null = null;
let cloudCheckedFor = '';
// Profile / dashboard button: always there (local profile + career stats); sign-in lives in
// its Account tab when accounts are configured. The dashboard itself is a lazy chunk.
{
  const acctBtn = document.createElement('button');
  acctBtn.className = 'title-account';
  const localName = () => {
    try {
      const p = JSON.parse(store?.getItem('sasta.profile.v1') ?? 'null') as { name?: unknown } | null;
      return typeof p?.name === 'string' ? p.name : '';
    } catch {
      return '';
    }
  };
  const paint = () => {
    const u = online.user;
    acctBtn.textContent = `👤 ${(u && (online.doc?.displayName || u.displayName)) || localName() || 'Profile'}${online.premium ? ' ★' : ''}`;
    if (!online.configured) return;
    // offer the cloud save once per signed-in account
    const uid = u?.uid ?? '';
    if (uid !== cloudCheckedFor) {
      cloudCheckedFor = uid;
      cloudSave = null;
      refreshTitle();
      if (uid) void online.cloudSave().then((s) => {
        if (online.user?.uid !== uid) return;
        cloudSave = s;
        refreshTitle();
      });
    }
  };
  paint();
  online.onChange(paint);
  acctBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    void import('./ui/ProfileDashboard').then((m) => {
      m.openDashboardModal({
        storage: store,
        online,
        allowImport: true,
        data: () => m.dataFromSave(saves.load()),
        onImported: refreshTitle,
      });
      // the dashboard may have created / renamed the local profile
      const mo = new MutationObserver(() => {
        if (!document.querySelector('.pd-modal')) {
          mo.disconnect();
          paint();
        }
      });
      mo.observe(document.body, { childList: true });
    });
  });
  title.appendChild(acctBtn);
}
const startMusic = () => {
  if (!game && !title.classList.contains('hidden')) music.start();
};
window.addEventListener('pointerdown', startMusic, { once: true });
window.addEventListener('keydown', startMusic, { once: true });

function refreshTitle(): void {
  const s = saves.load();
  continueBtn.hidden = !s;
  if (s) continueBtn.title = `Saved ${new Date(s.savedAt).toLocaleString()}`;
  // newest savedAt wins: only offer the cloud save when it's newer than this device's
  const useCloud = chooseSave(s, cloudSave) === 'cloud';
  cloudBtn.hidden = !useCloud;
  if (useCloud && cloudSave) cloudBtn.title = `Saved on another device ${new Date(cloudSave.savedAt).toLocaleString()}`;
}

async function launch(useSave: boolean, trip?: { save: SaveData; how: ArrivalKind }): Promise<void> {
  playBtn.disabled = continueBtn.disabled = cloudBtn.disabled = true;
  music.stop(1.5);
  title.classList.add('hidden');
  loader.classList.add('show');
  loader.classList.toggle('travel', !!trip);
  const card = route;
  if (trip) {
    const to = CITIES[trip.save.city ?? DEFAULT_CITY];
    card.innerHTML = `<span class="mode">${trip.how === 'airport' ? '✈' : '⛴'}</span><b>${to.name}</b><i>${trip.how === 'airport' ? 'In flight' : trip.how === 'ferry' ? 'At sea' : 'Sailing without papers'}...</i>`;
  }
  try {
    const { Game } = await import('./Game');
    const save = trip ? trip.save : useSave ? saves.load() : null;
    game = await Game.create(app, {
      settings: resolveQuality(loadSettings(), detectQuality(probeDevice())),
      save,
      scenario: trip ? null : scenario,
      debug,
      vehicle: trip ? undefined : vehicle,
      city: trip ? trip.save.city : save ? save.city : world ?? startCity,
      arrival: trip ? trip.how : null,
      onQuit: quit,
      onCrash: crashed,
      onTravel: (s, how) => {
        // called outside the frame: tear the old city down, then load the next behind the flight screen
        game?.dispose();
        game = null;
        void launch(true, { save: s, how });
      },
      online,
      onProgress: (p, l) => {
        performance.mark(`load:${l}`); // load-stage timings (DevTools Performance panel)
        bar.style.width = `${Math.round(p * 100)}%`;
        label.textContent = l;
      },
    });
    loader.classList.remove('show');
    track('level_start', { level_name: game.ctx.theme.id, returning: !!save });
    const cta = document.getElementById('click-to-play')!;
    const h2 = cta.querySelector('h2')!;
    const touch = matchMedia('(pointer: coarse)').matches;
    h2.textContent = trip ? `Welcome to ${CITIES[trip.save.city ?? DEFAULT_CITY].name}` : touch ? 'Tap to play' : 'Click to play';
    const sub = cta.querySelector('p');
    if (sub && touch) sub.textContent = 'Left thumb: move / steer · right side: look · buttons: fire, jump, enter cars. Landscape works best.';
    cta.classList.add('show');
    const go = () => {
      document.getElementById('click-to-play')!.classList.remove('show');
      // phones: fullscreen + landscape (hides the browser bars; Android honours the lock)
      if (touch && !document.fullscreenElement) {
        void document.documentElement.requestFullscreen?.({ navigationUI: 'hide' })
          .then(() => (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('landscape'))
          .catch(() => {});
      }
      game!.start();
      if (trip) void game!.ctx.ads.request('travel');
      else if (save) void game!.ctx.ads.request('resumeSession');
    };
    // A user gesture is needed for pointer lock + audio
    const overlay = document.getElementById('click-to-play')!;
    overlay.addEventListener('click', go, { once: true });
  } catch (err) {
    console.error(err);
    const msg = (err as Error)?.message ?? String(err);
    // tear down whatever was half built
    game?.dispose();
    game = null;
    app.replaceChildren();
    if (isStaleBuildError(msg) && !trip && reloadOnce(useSave ? 'continue' : 'new')) return;
    reportError(`start: ${msg}`, true);
    loader.classList.remove('show');
    showCrash("Couldn't start the game", startErrorText(msg, navigator.onLine, hasWebGL()), [
      { label: 'Try again', primary: true, run: () => void launch(useSave || !!trip) },
      { label: 'Back to title', run: quit },
    ]);
  }
}

/** The running game hit something it can't recover from (progress was saved first). */
function crashed(reason: 'fault' | 'graphics', detail: string): void {
  reportError(`crash ${reason}: ${detail}`, true);
  // tear down after this frame has unwound
  setTimeout(() => {
    try {
      game?.dispose();
    } catch (e) {
      console.error(e);
    }
    game = null;
    app.replaceChildren();
    showCrash(
      reason === 'graphics' ? 'Your graphics driver restarted' : 'The game hit a problem',
      reason === 'graphics' ? 'Your progress is saved. If this keeps happening, pick Low in the graphics settings.' : 'Your progress is saved. You can pick up right where you were.',
      [
        { label: 'Continue', primary: true, run: () => void launch(true) },
        { label: 'Back to title', run: quit },
      ],
    );
  }, 0);
}

function quit(): void {
  game?.dispose();
  game = null;
  refreshTitle();
  title.classList.remove('hidden');
  playBtn.disabled = continueBtn.disabled = cloudBtn.disabled = false;
}

playBtn.addEventListener('click', () => void launch(false));
continueBtn.addEventListener('click', () => void launch(true));
cloudBtn.addEventListener('click', () => {
  if (!cloudSave) return;
  // keep this device's save as a backup, then continue from the cloud one
  saves.backupCurrent();
  saves.save(cloudSave);
  cloudSave = null;
  void launch(true);
});
refreshTitle();
let resume: string | null = null;
try {
  resume = sessionStorage.getItem(RESUME_KEY);
  sessionStorage.removeItem(RESUME_KEY);
} catch {
  /* private mode */
}
if (autostart) void launch(false);
else if (resume) void launch(resume === 'continue');
else prefetchGame();

/**
 * While the player looks at the title screen, quietly download the game (code, physics engine,
 * textures) so pressing Play is near-instant. Skipped on Data Saver / 2G.
 */
function prefetchGame(): void {
  const tier = assetTier(resolveQuality(loadSettings(), detectQuality(probeDevice())).quality, probeNet());
  if (!tier.prefetch) return;
  const idle = (fn: () => void) => ('requestIdleCallback' in window ? requestIdleCallback(fn, { timeout: 3000 }) : setTimeout(fn, 1200));
  idle(() => {
    void import('./Game').catch(() => {});
    void import('@dimforge/rapier3d-compat').catch(() => {});
    const base = `${import.meta.env.BASE_URL}textures/`;
    const dir = tier.textures === 'half' ? 'half/' : '';
    const files = ['asphalt', 'paving', 'brick', 'roof', 'grass', 'concrete'].flatMap((n) => [`${dir}${n}_c.jpg`, `${n}_n.jpg`, `${n}_r.jpg`]);
    if (tier.hdrSky) files.push('sky_1k.hdr');
    for (const f of files) void fetch(base + f, { priority: 'low' } as RequestInit).catch(() => {});
  });
}
