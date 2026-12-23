/* Sasta City service worker (generated into dist/sw.js by vite.config.ts; don't edit dist/sw.js).
 * - core files are cached on install, so the title screen and game code open offline
 * - every other same-origin file (textures, models) is cached the first time it loads
 * - an installed app posts {type:'cache-all'} to fetch the rest for fully offline play
 * - hashed build files: cache first; pages and every other file: network first, cache when offline
 * - /api/ (online features) is never cached
 */
const VERSION = '__VERSION__';
const CORE = __CORE__;
const ALL = __ALL__;
const CACHE = `sasta-${VERSION}`;
const scope = self.registration.scope;
const abs = (p) => new URL(p, scope).href;

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE).then((c) => Promise.all(CORE.map((p) => c.add(abs(p)).catch(() => {})))).then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    // keep the version before this one too: a tab still open on it may yet need its files
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('sasta-') && k !== CACHE).slice(0, -1).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

async function cacheAll(port) {
  const c = await caches.open(CACHE);
  let done = 0;
  for (const p of ALL) {
    const url = abs(p);
    if (!(await c.match(url))) await c.add(url).catch(() => {});
    done++;
    if (port && (done % 8 === 0 || done === ALL.length)) port.postMessage({ type: 'progress', done, total: ALL.length });
  }
  port?.postMessage({ type: 'done', total: ALL.length });
}

self.addEventListener('message', (e) => {
  if (e.data?.type === 'cache-all') e.waitUntil(cacheAll(e.ports?.[0]));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const sameOrigin = url.origin === self.location.origin;
  const fonts = url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
  if (!sameOrigin && !fonts) return;
  if (sameOrigin && (url.pathname.startsWith('/api/') || url.pathname.startsWith('/_vercel/'))) return;

  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then((res) => {
          // only the game itself is the offline start page, not /privacy and friends
          if (res.ok && (url.pathname === '/' || url.pathname.endsWith('/index.html'))) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(abs('index.html'), copy)).catch(() => {});
          }
          return res;
        })
        .catch(async () => (await caches.match(abs('index.html'))) || (await caches.match(abs('./'))) || Response.error()),
    );
    return;
  }

  const store = (res) => {
    if (res.ok || res.type === 'opaque') {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
    }
    return res;
  };
  // hashed build files never change: cache first. Everything else (manifests, models,
  // textures) can change between deploys: network first (the browser's HTTP cache still
  // makes that cheap), the cached copy when offline.
  const hashed = fonts || (sameOrigin && /\/assets\/.+-[A-Za-z0-9_-]{8}\.(js|css)$/.test(url.pathname));
  if (hashed) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then(store)));
    return;
  }
  e.respondWith(
    fetch(req).then(store).catch(async () => (await caches.match(req, { ignoreSearch: true })) || Response.error()),
  );
});
