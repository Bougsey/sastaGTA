import { describe, expect, it } from 'vitest';
import { GAME_LD, PAGES, pagesFor, renderPage, siteConfig, sitemap } from '../site/pages';
import { HELP } from '../src/ui/helpText';

const bare = siteConfig({});
const full = siteConfig({ VITE_SUPPORT_EMAIL: 'hello@example.com', VITE_ADSENSE_CLIENT: 'pub-1234567890123456', VITE_GA_ID: 'G-ABC1234567', VITE_RAZORPAY_KEY_ID: 'rzp_test_AbCdEf123456', VITE_FIREBASE_API_KEY: 'a', VITE_FIREBASE_PROJECT_ID: 'b', VITE_FIREBASE_APP_ID: 'c' });
const page = (slug: string, c = full) => renderPage(PAGES.find((p) => p.slug === slug)!, c);

describe('site pages', () => {
  it('names only the services this build uses', () => {
    const p = page('privacy', bare);
    for (const s of ['Google Analytics', 'Razorpay', 'Firebase', 'mailto:', 'adsbygoogle', 'googletagmanager']) expect(p).not.toContain(s);
    const q = page('privacy');
    for (const s of ['Google Analytics', 'Razorpay', 'Firebase', 'mailto:hello@example.com', 'ca-pub-1234567890123456', 'G-ABC1234567']) expect(q).toContain(s);
  });
  it('contact and advertise exist only with an address, and no page links to a missing one', () => {
    expect(pagesFor(bare).map((p) => p.slug)).not.toContain('contact');
    expect(pagesFor(bare).map((p) => p.slug)).not.toContain('pass');
    expect(pagesFor(full).map((p) => p.slug)).toContain('advertise');
    for (const c of [bare, full]) {
      const have = new Set(['', ...pagesFor(c).map((p) => p.slug)]);
      for (const p of pagesFor(c)) for (const m of renderPage(p, c).matchAll(/href="\/([a-z]*)(?:#[^"]*)?"/g)) expect(have.has(m[1]), `${p.slug} -> /${m[1]}`).toBe(true);
      expect(sitemap(c).match(/<loc>/g)!.length).toBe(have.size);
    }
  });
  it('rejects junk config instead of printing it', () => {
    const c = siteConfig({ VITE_SUPPORT_EMAIL: '"><script>', VITE_ADSENSE_CLIENT: 'x', VITE_GA_ID: "G-1');alert(1)", VITE_RAZORPAY_KEY_ID: 'my secret' });
    expect(c).toEqual({ email: null, adsense: null, ga: null, accounts: false, payments: false });
  });
  it('every page has its own title and description, and the prices match the shop', () => {
    expect(new Set(PAGES.map((p) => p.title)).size).toBe(PAGES.length);
    for (const p of PAGES) expect(p.desc.length).toBeGreaterThan(40);
    expect(page('terms')).toContain('₹99');
    expect(page('terms')).toContain('₹1,999');
    expect(JSON.parse(GAME_LD)['@type']).toBe('VideoGame');
  });
  it('the guide covers the help in the game (cheats stay in the game)', () => {
    const g = page('guide');
    const missing = HELP.map(([h]) => h).filter((h) => !g.includes(`<h3>${h}</h3>`));
    expect(missing.sort()).toEqual(['Cheat codes', 'Jobs']);
    expect(g).not.toMatch(/Debug overlay/);
  });
});
