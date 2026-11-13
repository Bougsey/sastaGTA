/**
 * Installable, offline-capable game (PWA). Registers dist/sw.js, shows an "Install game"
 * button on the title screen when the browser offers it (Chrome / Edge on PC and Android), and
 * once the game runs as an installed app downloads every file so it plays with no internet.
 */
type InstallEvent = Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> };

const FULL_KEY = 'sasta.offline.full';

function standalone(): boolean {
  return matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches
    || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

/** Ask the service worker to cache everything; `onProgress` gets (done, total). */
export async function cacheEverything(onProgress?: (done: number, total: number) => void): Promise<boolean> {
  const reg = await navigator.serviceWorker.ready;
  const sw = reg.active;
  if (!sw) return false;
  return new Promise((resolve) => {
    const ch = new MessageChannel();
    ch.port1.onmessage = (e: MessageEvent<{ type: string; done?: number; total: number }>) => {
      if (e.data.type === 'progress') onProgress?.(e.data.done ?? 0, e.data.total);
      if (e.data.type === 'done') {
        try {
          localStorage.setItem(FULL_KEY, '1');
        } catch {
          /* ignore */
        }
        onProgress?.(e.data.total, e.data.total);
        resolve(true);
      }
    };
    sw.postMessage({ type: 'cache-all' }, [ch.port2]);
  });
}

/** a small status line on the title screen while the offline copy downloads */
function offlineStatus(title: HTMLElement): (done: number, total: number) => void {
  let el: HTMLDivElement | null = null;
  return (done, total) => {
    if (!el) {
      el = document.createElement('div');
      el.className = 'title-offline';
      el.style.cssText = 'position:absolute;right:18px;top:62px;font-size:13px;opacity:.8';
      title.appendChild(el);
    }
    const pct = Math.round((done / Math.max(1, total)) * 100);
    el.textContent = pct >= 100 ? '✓ Ready to play offline' : `Downloading for offline play… ${pct}%`;
    if (pct >= 100) setTimeout(() => el?.remove(), 6000);
  };
}

export function setupPwa(title: HTMLElement): void {
  const progress = offlineStatus(title);
  const register = () => {
    navigator.serviceWorker.register('./sw.js').then(() => {
      // installed app: make sure everything is on disk for offline play
      let full = false;
      try {
        full = localStorage.getItem(FULL_KEY) === '1';
      } catch {
        /* ignore */
      }
      if (standalone() && !full) void cacheEverything(progress);
    }).catch((e) => console.warn('[pwa] service worker', e));
  };
  // this module loads lazily, often after the page's load event
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });

  let deferred: InstallEvent | null = null;
  const btn = document.createElement('button');
  btn.className = 'title-install';
  btn.textContent = '⬇ Install game';
  btn.title = 'Install Sasta City as an app: its own window, plays offline';
  btn.hidden = true;
  title.appendChild(btn);

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as InstallEvent;
    if (!standalone()) btn.hidden = false;
  });
  btn.addEventListener('click', async (e) => {
    e.stopPropagation();
    if (!deferred) return;
    await deferred.prompt();
    const choice = await deferred.userChoice.catch(() => ({ outcome: 'dismissed' }));
    deferred = null;
    btn.hidden = true;
    if (choice.outcome === 'accepted') void cacheEverything(progress);
  });
  window.addEventListener('appinstalled', () => {
    btn.hidden = true;
    void cacheEverything(progress);
  });
}
