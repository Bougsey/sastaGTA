/**
 * Entry point: title screen only. three.js, Rapier and every game system load
 * lazily when the player presses Play, so the first paint is a few KB.
 */
import './style.css';
import './ui/travel.css';
import { loadSettings, resolveQuality, safeStorage } from './core/Settings';
import { detectQuality, probeDevice } from './core/deviceProbe';
import { SaveSystem, type SaveData } from './save/SaveSystem';
import { CITIES, type CityId } from './world/theme';
import type { ArrivalKind } from './world/travelLogic';
import type { Game, Scenario } from './Game';
import { TitleMusic } from './audio/titleTheme';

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

let game: Game | null = null;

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
const startMusic = () => {
  if (!game && !title.classList.contains('hidden')) music.start();
};
window.addEventListener('pointerdown', startMusic, { once: true });
window.addEventListener('keydown', startMusic, { once: true });

function refreshTitle(): void {
  const s = saves.load();
  continueBtn.hidden = !s;
  if (s) continueBtn.title = `Saved ${new Date(s.savedAt).toLocaleString()}`;
}

async function launch(useSave: boolean, trip?: { save: SaveData; how: ArrivalKind }): Promise<void> {
  playBtn.disabled = continueBtn.disabled = true;
  music.stop(1.5);
  title.classList.add('hidden');
  loader.classList.add('show');
  loader.classList.toggle('travel', !!trip);
  const card = route;
  if (trip) {
    const to = CITIES[trip.save.city ?? 'sasta'];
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
      city: trip ? trip.save.city : save ? save.city : world,
      arrival: trip ? trip.how : null,
      onQuit: quit,
      onTravel: (s, how) => {
        // called outside the frame: tear the old city down, then load the next behind the flight screen
        game?.dispose();
        game = null;
        void launch(true, { save: s, how });
      },
      onProgress: (p, l) => {
        bar.style.width = `${Math.round(p * 100)}%`;
        label.textContent = l;
      },
    });
    loader.classList.remove('show');
    const cta = document.getElementById('click-to-play')!;
    const h2 = cta.querySelector('h2')!;
    h2.textContent = trip ? `Welcome to ${CITIES[trip.save.city ?? 'sasta'].name}` : 'Click to play';
    cta.classList.add('show');
    const go = () => {
      document.getElementById('click-to-play')!.classList.remove('show');
      game!.start();
      if (save) void game!.ctx.ads.request('resumeSession');
    };
    // A user gesture is needed for pointer lock + audio
    const overlay = document.getElementById('click-to-play')!;
    overlay.addEventListener('click', go, { once: true });
  } catch (err) {
    console.error(err);
    label.textContent = `Failed to start: ${(err as Error).message}`;
    label.classList.add('error');
  }
}

function quit(): void {
  game?.dispose();
  game = null;
  refreshTitle();
  title.classList.remove('hidden');
  playBtn.disabled = continueBtn.disabled = false;
}

playBtn.addEventListener('click', () => void launch(false));
continueBtn.addEventListener('click', () => void launch(true));
refreshTitle();
if (autostart) void launch(false);
