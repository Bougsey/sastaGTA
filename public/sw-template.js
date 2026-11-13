/* Sasta City service worker (generated into dist/sw.js by vite.config.ts; don't edit dist/sw.js).
 * - core files are cached on install, so the title screen and game code open offline
 * - every other same-origin file (textures, models) is cached the first time it loads
 * - an installed app posts {type:'cache-all'} to fetch the rest for fully offline play
 * - pages: network first (updates arrive), cache when offline; hashed assets: cache first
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
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('sasta-') && k !== CACHE).map((k) => caches.delete(k))))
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
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(abs('index.html'), copy)).catch(() => {});
          return res;
        })
        .catch(async () => (await caches.match(abs('index.html'))) || (await caches.match(abs('./'))) || Response.error()),
    );
    return;
  }

  e.respondWith(
    caches.match(req, { ignoreSearch: sameOrigin }).then((hit) => {
      if (hit) return hit;
      return fetch(req).then((res) => {
        if (res.ok || res.type === 'opaque') {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      });
    }),
  );
});
