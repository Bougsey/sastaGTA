/**
 * Entry point: title screen only. three.js, Rapier and every game system load
 * lazily when the player presses Play, so the first paint is a few KB.
 */
import './style.css';
import { loadSettings, resolveQuality, safeStorage } from './core/Settings';
import { detectQuality, probeDevice } from './core/deviceProbe';
import { SaveSystem } from './save/SaveSystem';
import type { Game, Scenario } from './Game';
import { TitleMusic } from './audio/titleTheme';
import { OnlineHub } from './online/hub';
import { chooseSave } from './online/cloudSaveLogic';
import type { SaveData } from './save/SaveSystem';

const params = new URLSearchParams(location.search);
const scenario = (params.get('scenario') as Scenario) ?? null;
const debug = params.has('debug');
const autostart = params.has('autostart') || !!scenario;
const vehicle = params.get('vehicle') ?? undefined;

const app = document.getElementById('app')!;
const title = document.getElementById('title')!;
const loader = document.getElementById('loader')!;
const bar = loader.querySelector<HTMLDivElement>('.bar i')!;
const label = loader.querySelector<HTMLDivElement>('.label')!;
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

let cloudSave: SaveData | null = null;
let cloudCheckedFor = '';
if (online.configured) {
  const acctBtn = document.createElement('button');
  acctBtn.className = 'title-account';
  const paint = () => {
    const u = online.user;
    acctBtn.textContent = u ? `👤 ${online.doc?.displayName || u.displayName || 'Profile'}${online.premium ? ' ★' : ''}` : '👤 Sign in';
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
    online.openPanel();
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

async function launch(useSave: boolean): Promise<void> {
  playBtn.disabled = continueBtn.disabled = cloudBtn.disabled = true;
  music.stop(1.5);
  title.classList.add('hidden');
  loader.classList.add('show');
  try {
    const { Game } = await import('./Game');
    const save = useSave ? saves.load() : null;
    game = await Game.create(app, {
      settings: resolveQuality(loadSettings(), detectQuality(probeDevice())),
      save,
      scenario,
      debug,
      vehicle,
      onQuit: quit,
      online,
      onProgress: (p, l) => {
        bar.style.width = `${Math.round(p * 100)}%`;
        label.textContent = l;
      },
    });
    loader.classList.remove('show');
    document.getElementById('click-to-play')!.classList.add('show');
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
if (autostart) void launch(false);
