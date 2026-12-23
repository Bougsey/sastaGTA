import { defineConfig } from 'vitest/config';
import { loadEnv, type Plugin } from 'vite';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { GAME_DESC, GAME_LD, GAME_TITLE, pagesFor, renderPage, ROBOTS, shareTags, siteConfig, sitemap } from './site/pages';

/**
 * ads.txt for AdSense: generated into the build only when VITE_ADSENSE_CLIENT is set
 * ("google.com, pub-…, DIRECT, f08c47fec0942fa0"), so the owner never edits it by hand.
 */
function adsTxt(client: string): Plugin {
  return {
    name: 'sasta-ads-txt',
    apply: 'build',
    generateBundle() {
      const m = /^(?:ca-)?(pub-\d{10,20})$/.exec(client.trim());
      if (!m) return;
      this.emitFile({ type: 'asset', fileName: 'ads.txt', source: `google.com, ${m[1]}, DIRECT, f08c47fec0942fa0\n` });
    },
  };
}

/**
 * The pages around the game (site/pages.ts), sitemap, robots.txt and the game page's share tags.
 * Listed after the service worker plugin, so none of this lands in the offline cache.
 */
function sitePages(env: Record<string, string | undefined>): Plugin {
  const c = siteConfig(env);
  return {
    name: 'sasta-site',
    transformIndexHtml: (html) =>
      html
        .replace('<a href="/privacy">', c.payments ? '<a href="/pass">Sasta Pass</a><a href="/privacy">' : '<a href="/privacy">')
        .replace(/<title>[^<]*<\/title>/, `<title>${GAME_TITLE}</title>`)
        .replace(/<meta name="description"[^>]*>/, `<meta name="description" content="${GAME_DESC}" />\n    ${shareTags(GAME_TITLE, GAME_DESC, '', c)}\n    <script type="application/ld+json">${GAME_LD}</script>`),
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const p = pagesFor(c).find((x) => `/${x.slug}` === (req.url ?? '').split('?')[0]);
        if (!p) return next();
        res.setHeader('content-type', 'text/html; charset=utf-8');
        res.end(renderPage(p, c));
      });
    },
    generateBundle() {
      const emit = (fileName: string, source: string) => this.emitFile({ type: 'asset', fileName, source });
      for (const p of pagesFor(c)) emit(`${p.slug}.html`, renderPage(p, c));
      emit('sitemap.xml', sitemap(c));
      emit('robots.txt', ROBOTS);
    },
  };
}

/**
 * Offline / installable play (PWA): emits `sw.js` with the build's file list baked in.
 * The core (page, JS, CSS, icons) is cached when the service worker installs; everything else
 * (textures, models, sky) is cached the first time it loads, and an installed app asks for the
 * full set so it plays with no connection. See public/sw-template.js.
 */
function serviceWorker(): Plugin {
  const walk = (dir: string, base = ''): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? walk(join(dir, e.name), `${base}${e.name}/`) : [`${base}${e.name}`]);
  return {
    name: 'sasta-sw',
    apply: 'build',
    generateBundle(_o, bundle) {
      const built = Object.keys(bundle).filter((f) => !f.endsWith('.map'));
      const pub = walk('public').filter((f) => f !== 'sw-template.js' && !f.endsWith('.md'));
      const core = ['./', 'index.html', ...built.filter((f) => !/firebase|razorpay/i.test(f)), 'manifest.webmanifest', ...pub.filter((f) => f.startsWith('icons/'))];
      const all = [...new Set([...core, ...pub])];
      const version = createHash('sha1').update(all.join('|') + Object.values(bundle).map((b) => ('code' in b ? b.code.length : 0)).join(',')).digest('hex').slice(0, 10);
      const tpl = readFileSync('public/sw-template.js', 'utf8');
      const source = tpl.replace('__VERSION__', version).replace('__CORE__', JSON.stringify(core)).replace('__ALL__', JSON.stringify(all));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
    closeBundle() {
      // the template is only an input
      try {
        rmSync('dist/sw-template.js');
      } catch {
        /* not there */
      }
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const site = { ...process.env, ...env };
  // On Vercel the shop only opens once the server can take the money: no secret, no buy buttons.
  // (Only checks that the secret exists. The site's pages may already show prices: reviewers want them.)
  if (process.env.VERCEL && !process.env.RAZORPAY_KEY_SECRET) process.env.VITE_RAZORPAY_KEY_ID = '';
  return {
    base: './',
    plugins: [serviceWorker(), adsTxt(env.VITE_ADSENSE_CLIENT ?? process.env.VITE_ADSENSE_CLIENT ?? ''), sitePages(site)],
    build: {
      target: 'es2022',
      chunkSizeWarningLimit: 6000, // the lazily loaded Rapier chunk inlines its WASM as base64
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('@dimforge/rapier3d')) return 'rapier';
            if (id.includes('node_modules/three')) return 'three';
            // accounts SDK: a lazy chunk of its own (only loads when the account panel is used)
            if (id.includes('node_modules/firebase') || id.includes('node_modules/@firebase')) return 'firebase';
            return undefined;
          },
        },
      },
    },
    test: {
      include: ['tests/**/*.test.ts'],
      environment: 'node',
    },
  };
});
