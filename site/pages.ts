/**
 * The site around the game: guide, about, privacy, terms, refunds, contact, advertise. Turned into
 * static files at build time (vite.config.ts), with only what this build actually uses: the
 * privacy page names a service only if it's switched on, and contact details come from
 * VITE_SUPPORT_EMAIL. Pure (unit tested in tests/pages.test.ts).
 */
import { CONTROLS, HELP } from '../src/ui/helpText';
import { formatRupees, PLAN_IDS, PLANS } from '../src/online/shared/plans';

export const SITE = 'https://sasta-city.vercel.app';
export const UPDATED = '23 December 2026';

export interface SiteConfig {
  email: string | null;
  /** "ca-pub-…" */
  adsense: string | null;
  /** "G-…" */
  ga: string | null;
  accounts: boolean;
  payments: boolean;
}

export function siteConfig(env: Record<string, string | undefined>): SiteConfig {
  const v = (k: string) => (env[k] ?? '').trim();
  const pub = /^(?:ca-)?(pub-\d{10,20})$/.exec(v('VITE_ADSENSE_CLIENT'));
  return {
    email: /^[^\s@<>"]+@[^\s@<>"]+\.[a-z]{2,}$/i.test(v('VITE_SUPPORT_EMAIL')) ? v('VITE_SUPPORT_EMAIL') : null,
    adsense: pub ? `ca-${pub[1]}` : null,
    ga: /^G-[A-Z0-9]{6,14}$/.test(v('VITE_GA_ID')) ? v('VITE_GA_ID') : null,
    accounts: !!v('VITE_FIREBASE_API_KEY') && !!v('VITE_FIREBASE_PROJECT_ID') && !!v('VITE_FIREBASE_APP_ID'),
    payments: /^rzp_(test|live)_[A-Za-z0-9]{6,}$/.test(v('VITE_RAZORPAY_KEY_ID')),
  };
}

interface Page {
  slug: string;
  title: string;
  /** search result text */
  desc: string;
  body: (c: SiteConfig) => string;
  /** leave the page out of this build */
  when?: (c: SiteConfig) => boolean;
}

const mail = (c: SiteConfig, subject = '') => `<a href="mailto:${c.email}${subject ? `?subject=${encodeURIComponent(subject)}` : ''}">${c.email}</a>`;
const slugify = (s: string) => s.toLowerCase().replace(/<[^>]+>/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** guide order: what a new player needs first */
const GUIDE: [string, string[]][] = [
  ['Start here', ['Where you start, and the US', 'Getting around', 'Jobs & story arcs', 'Side jobs (steady money)', 'Free stuff']],
  ['Cops and crooks', ['Wanted level', 'Losing the cops', 'Switching rides', 'Bribes & tyres', 'Police tactics', 'Street trouble', 'Stop, thief! & Vigilante']],
  ['Life in the city', ['Street life', 'Asking for help', 'Phone', 'Buying property', 'Garages, helipads, docks', 'Your garage', 'Spray & Go', 'Emergency services']],
  ['Wheels, wings and boats', ['Motorbike', 'Bike stunts', 'Street races', 'Stunt park & unique jumps', 'Helicopter', 'Boats & the harbor', 'Parachute & big jumps', 'Damage']],
  ['Fighting and moving', ['Weapons', 'Melee', 'Climbing, rope & parachute']],
  ['Everything else', ['XP, coins and secrets', 'Photo mode', 'Profile, phone & offline']],
];

export const PAGES: Page[] = [
  {
    slug: 'guide',
    title: 'How to play Sasta City: the full guide',
    desc: 'Controls, wanted levels, how to lose the police, jobs, property, bikes, helicopters, and how to get from India to the US in Sasta City.',
    body: () => {
      const text = new Map(HELP);
      const nav = GUIDE.map(([h]) => `<a href="#${slugify(h)}">${h}</a>`).join('');
      const parts = GUIDE.map(([h, items]) => `<h2 id="${slugify(h)}">${h}</h2>${items.filter((i) => text.has(i)).map((i) => `<h3>${i}</h3><p>${text.get(i)}</p>`).join('')}`).join('');
      return `<p class="lead">Sasta City runs in your browser. Open it, pick a city, and you are standing on a street in India with nobody telling you what to do. This is everything the game does not explain out loud.</p>
      <nav class="toc" aria-label="On this page">${nav}<a href="#controls">Controls</a></nav>${parts}
      <h2 id="controls">Controls</h2><p>Keyboard and mouse first, then gamepad. Phones and tablets get touch buttons on screen.</p>
      <div class="scroll"><table>${CONTROLS.filter(([a]) => !/debug/i.test(a)).map(([a, k]) => `<tr><td>${a}</td><td>${k}</td></tr>`).join('')}</table></div>`;
    },
  },
  {
    slug: 'about',
    title: 'About Sasta City',
    desc: 'Sasta City is a free open-world driving and action game set in India, made to run in a browser tab.',
    body: () => `<p class="lead">Sasta City is a free open-world driving and action game set in India. There is nothing to download: it runs in a browser tab, on a cheap laptop or a phone.</p>
      <h2>Two Indian cities, and one a flight away</h2>
      <p><b>Mayanagri</b> is our Mumbai: a sea face, a stone arch on the water, chawls, dabba deliveries, black-and-yellow taxis and a bridge across the bay. <b>Udyana Nagara</b> is our Bengaluru: rain trees, a grand assembly house, tech parks, and traffic that has given up. The metro runs over the main avenue in both, shops are stacked to the ceiling, and the potholes have water in them.</p>
      <p><b>Sasta City, USA</b> is the third. You cannot just pick it. You need a visa, a ticket and a flight or a ferry, or a stolen helicopter and a talent for avoiding the army. It is louder and rougher, with hold-ups and crew shootouts in the street.</p>
      <h2>What you do there</h2>
      <p>Drive autos, scooters, buses, supercars, boats, planes and helicopters. Take jobs, or make a living from fares and deliveries. Buy a flat. Bat an over in a street cricket match. Adopt a stray dog. Outrun up to seven stars of police, then get your car resprayed and pretend it was someone else.</p>
      <h2>How it is made</h2>
      <p>The cities are generated by code each time you load them, so the whole game is a small download. The music is made live too: it follows what you are doing. Every brand, film and political party on the signs is invented. Any likeness to a real one is a coincidence, or a compliment.</p>
      <p>The people are a mixed crowd everywhere, and who turns out to be a crook has nothing to do with how they look. Masks and crew colours are what give them away.</p>
      <p><a class="btn" href="/">Play Sasta City</a></p>`,
  },
  {
    slug: 'pass',
    title: 'Sasta Pass and coins',
    desc: 'What the Sasta Pass gives you, what it costs in rupees, and how to get it in Sasta City.',
    when: (c) => c.payments,
    body: () => `<p class="lead">The whole game is free. The Sasta Pass takes the ads out, and gives you for nothing what other players watch one for.</p>
      <h2>What you get</h2>
      <ul><li>No ads anywhere in the game.</li><li>Double pay after jobs, ammo refills, car repairs, free coins and losing the cops, all without an ad.</li><li>Pass Gold paint for every car.</li></ul>
      <h2>Prices</h2>
      <div class="scroll"><table>${PLAN_IDS.map((i) => `<tr><td>${PLANS[i].name}</td><td>${formatRupees(PLANS[i].amount)}</td></tr>`).join('')}</table></div>
      <p>One payment each time. Nothing renews by itself. Coins buy car paint, underglow and outfits in the in-game shop. They are for looks: nothing you can buy makes you stronger.</p>
      <h2>How to get it</h2>
      <p>Start the game, press Esc and choose Sasta Pass. Payments go through Razorpay (UPI, cards and more). It is active within a minute, on the device you bought it on, and a pass can be moved to another device with its payment id. No account needed.</p>
      <p>If something goes wrong, see <a href="/refunds">refunds and delivery</a>.</p>
      <p><a class="btn" href="/">Play Sasta City</a></p>`,
  },
  {
    slug: 'privacy',
    title: 'Privacy',
    desc: 'What Sasta City stores, what leaves your browser, and how to delete it.',
    body: (c) => `<p class="lead">You can play without telling us who you are. Your saves, settings and purchases are kept in your own browser.</p>
      <h2>On your device</h2>
      <p>The game keeps your save, settings, profile name and look, daily streak and any purchase receipts in your browser's storage. Clearing this site's data in your browser deletes all of it, so note down the payment id of anything you bought first.</p>
      <h2>What leaves your browser</h2>
      <ul>
        <li><b>Hosting and visit counts.</b> The site runs on Vercel, which handles your IP address to deliver pages and gives us anonymous totals: visits, countries, devices, loading speed.</li>
        <li><b>Fonts.</b> The lettering comes from Google Fonts, so Google sees a request from your IP address.</li>
        ${c.ga ? '<li><b>Google Analytics.</b> Tells us which parts of the game people use and which errors they hit. It uses cookies and a random id, and never your name. In the EEA, the UK and Switzerland it does not set cookies unless you agree.</li>' : ''}
        ${c.adsense ? '<li><b>Google ads.</b> Google and its partners use cookies to show ads, and may base them on your earlier visits to this and other sites. You can turn personalised ads off in <a href="https://adssettings.google.com" rel="noopener">Google Ads Settings</a> or at <a href="https://www.aboutads.info" rel="noopener">aboutads.info</a>. <a href="https://policies.google.com/technologies/partner-sites" rel="noopener">How Google uses data from sites like this one</a>.</li>' : ''}
        ${c.payments ? '<li><b>Payments.</b> Razorpay takes the payment and handles your card, UPI and contact details under <a href="https://razorpay.com/privacy/" rel="noopener">its own policy</a>. We never see your card or bank details. We can see that a payment was made, for what, and the email address and phone number given to Razorpay, and use them only for refunds and support.</li>' : ''}
        ${c.accounts ? '<li><b>Accounts.</b> If you choose to sign in, Google Firebase stores your email address, display name and cloud save. You can play and buy without an account.</li>' : ''}
      </ul>
      <p>We do not sell your data.</p>
      <h2>Children</h2>
      <p>Sasta City has cartoon crime and violence and is meant for people aged 13 and over. We do not knowingly collect personal details from younger children.</p>
      ${c.email ? `<h2>Your data</h2><p>To see, correct or delete anything we hold about you, write to ${mail(c, 'My data')}. We answer within 30 days.</p>` : ''}
      <h2>Changes</h2><p>If this page changes, the date at the top changes with it.</p>`,
  },
  {
    slug: 'terms',
    title: 'Terms of use',
    desc: 'The short rules for playing Sasta City and buying the Sasta Pass.',
    body: (c) => `<p class="lead">By playing Sasta City you agree to these terms. They are short.</p>
      <h2>The game</h2>
      <ul><li>It is free to play, for your own enjoyment. You may record it, stream it and post it, and earn from those videos.</li>
      <li>Do not try to break the service, get around payments, or copy the game and publish it as yours.</li>
      <li>It is fiction. Nothing in it is advice, least of all the driving.</li>
      <li>It is provided as it is. We fix problems when we find them, but cannot promise it will always be available or that a save will never be lost.</li></ul>
      <h2>Buying things</h2>
      <ul><li>The Sasta Pass removes ads for the time you paid for. It is one payment and never renews by itself.</li>
      <li>Coins are used inside the game. They are not money, cannot be sold or swapped, and have no value outside it.</li>
      <li>Purchases made without an account belong to the device you bought them on. A pass can be moved to another device with its payment id.</li>
      ${c.payments ? `<li>Prices, in Indian rupees: ${PLAN_IDS.map((i) => `${PLANS[i].name.replace('Sasta Pass · ', 'pass for ').replace('pass for Lifetime', 'lifetime pass')} ${formatRupees(PLANS[i].amount)}`).join(', ')}.</li>` : ''}
      <li>If you are under 18, ask a parent or guardian before you buy.</li></ul>
      <p>See also <a href="/refunds">refunds and delivery</a>.</p>
      <h2>Law</h2><p>These terms are governed by the laws of India. Nothing here takes away rights that consumer law gives you.</p>`,
  },
  {
    slug: 'refunds',
    title: 'Refunds and delivery',
    desc: 'How purchases in Sasta City are delivered, and when you get your money back.',
    body: (c) => `<p class="lead">If you paid and did not get what you paid for, you get your money back.</p>
      <h2>Delivery</h2><p>Everything is digital. The pass or the coins appear in the game within a minute of the payment going through. Nothing is shipped. If a pass has not appeared, open Sasta Pass in the pause menu and enter your payment id under "Already paid?".</p>
      <h2>Refunds</h2>
      <ul><li><b>It did not arrive, or does not work:</b> write within 7 days of paying and we refund you in full.</li>
      <li><b>You were charged twice:</b> the extra payment is refunded in full.</li>
      <li><b>You changed your mind:</b> a pass can be refunded within 7 days of paying. Coins cannot be refunded once they are spent.</li></ul>
      <p>Refunds go back to the card, bank or UPI account you paid from, usually within 5 to 7 working days. A refunded pass stops working.</p>
      <h2>Cancelling</h2><p>There is nothing to cancel. Every purchase is a single payment.</p>
      ${c.email ? `<h2>How to ask</h2><p>Write to ${mail(c, 'Refund')} with your payment id (it starts with <code>pay_</code> and is in the message from Razorpay). We reply within 2 working days.</p>` : ''}`,
  },
  {
    slug: 'contact',
    title: 'Contact',
    desc: 'How to reach the people who make Sasta City.',
    when: (c) => !!c.email,
    body: (c) => `<p class="lead">Write to ${mail(c)}. A person reads it, and answers within 2 working days.</p>
      <ul><li><b>A payment problem:</b> include your payment id, which starts with <code>pay_</code>.</li>
      <li><b>A bug:</b> say what you were doing, and which phone or computer and browser you use. A screenshot helps.</li>
      <li><b>Advertising:</b> see <a href="/advertise">billboards and sponsor cards</a>.</li>
      <li><b>Making a video:</b> go ahead, you do not need permission. Send us the link, we would love to see it.</li></ul>`,
  },
  {
    slug: 'advertise',
    title: 'Put your brand in Sasta City',
    desc: 'Billboards on the streets of Sasta City and full-screen sponsor cards, sold directly.',
    when: (c) => !!c.email,
    body: (c) => `<p class="lead">Your name on a billboard over the traffic, in a game people play for the traffic.</p>
      <h2>Billboards</h2><p>Up to 26 roadside boards stand in each city, lit at night. A paying brand gets twice as many boards as our invented ones, in every city or only the one you choose. Players drive past them in all weather, some of them several times while being chased.</p>
      <h2>Sponsor cards</h2><p>When a player asks to double their pay or refill their ammo, your card fills the screen for five seconds, with a link to your site. They asked to see it, so they are looking.</p>
      <h2>What we need from you</h2>
      <ul><li>Your name as it should appear, and one short line (about 40 characters).</li><li>Two or three brand colours.</li><li>The page to send people to.</li><li>The dates, and which cities.</li></ul>
      <p>We draw the board and send you a picture of it in the game before it goes up. Sponsored cards are labelled as sponsored. We do not take gambling, tobacco, alcohol, adult or political ads.</p>
      <p>${mail(c, 'Advertising in Sasta City').replace('<a ', '<a class="btn" ').replace(`>${c.email}<`, `>Ask for a price: ${c.email}<`)}</p>`,
  },
];

export const pagesFor = (c: SiteConfig): Page[] => PAGES.filter((p) => !p.when || p.when(c));

const CSS = `
:root{--ink:#17130f;--paper:#fbf6ec;--soft:#6a6055;--rule:#ddd2bf;--link:#a3230f}
*{box-sizing:border-box}
body{margin:0;background:var(--paper);color:var(--ink);font:17px/1.6 system-ui,-apple-system,"Segoe UI",sans-serif}
/* the painted kerb from the streets of the game */
.kerb{height:14px;background:repeating-linear-gradient(90deg,#17130f 0 56px,#e8b90f 56px 112px)}
header,main,footer{width:min(720px,100% - 40px);margin-inline:auto}
header{display:flex;flex-wrap:wrap;align-items:baseline;gap:8px 22px;padding:20px 0}
header .name{font:700 26px/1 Rajdhani,system-ui,sans-serif;color:var(--ink);text-decoration:none;margin-right:auto}
header a{color:var(--ink)}
h1{font:700 clamp(36px,7vw,56px)/1.02 Rajdhani,system-ui,sans-serif;margin:34px 0 6px;text-wrap:balance}
h2{font:700 29px/1.15 Rajdhani,system-ui,sans-serif;margin:46px 0 8px;scroll-margin-top:16px}
h3{font:700 20px/1.25 Rajdhani,system-ui,sans-serif;margin:26px 0 4px}
p{margin:0 0 16px}
.lead{font-size:21px;line-height:1.45;margin:14px 0 24px}
.date{color:var(--soft);font-size:15px;margin:0}
a{color:var(--link)}
ul{padding-left:22px;margin:0 0 18px}li{margin-bottom:8px}
code{font-size:.93em;background:#efe6d4;padding:1px 5px;border-radius:3px}
.btn{display:inline-block;padding:12px 22px;background:#17130f;color:#ffd23c;border-radius:4px;text-decoration:none;font-weight:600;overflow-wrap:anywhere}
.toc{display:flex;flex-wrap:wrap;gap:6px 20px;padding:14px 0;border-block:1px solid var(--rule)}
.scroll{overflow-x:auto}
table{border-collapse:collapse;width:100%}td{padding:9px 14px 9px 0;border-bottom:1px solid var(--rule);vertical-align:top}td:last-child{white-space:nowrap}
footer{margin-top:70px;padding:22px 0 44px;border-top:1px solid var(--rule);display:flex;flex-wrap:wrap;gap:6px 20px;font-size:15px}
@media(max-width:560px){td:last-child{white-space:normal}}`;

const LABELS: Record<string, string> = { guide: 'How to play', about: 'About', pass: 'Sasta Pass', privacy: 'Privacy', terms: 'Terms', refunds: 'Refunds', contact: 'Contact', advertise: 'Advertise' };

/** <head> tags shared by the game page and the pages here: share cards, site checks */
export function shareTags(title: string, desc: string, path: string, c: SiteConfig): string {
  const url = `${SITE}/${path}`;
  return [
    `<link rel="canonical" href="${url}">`,
    `<meta property="og:type" content="website"><meta property="og:site_name" content="Sasta City">`,
    `<meta property="og:title" content="${title}"><meta property="og:description" content="${desc}">`,
    `<meta property="og:url" content="${url}"><meta property="og:image" content="${SITE}/share.jpg">`,
    `<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    c.adsense ? `<meta name="google-adsense-account" content="${c.adsense}">` : '',
  ].filter(Boolean).join('\n    ');
}

const EEA = "['AT','BE','BG','HR','CY','CZ','DK','EE','FI','FR','DE','GR','HU','IE','IT','LV','LT','LU','MT','NL','PL','PT','RO','SK','SI','ES','SE','IS','LI','NO','GB','CH']";

export function renderPage(p: Page, c: SiteConfig): string {
  const links = pagesFor(c);
  const dated = ['privacy', 'terms', 'refunds'].includes(p.slug);
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${p.title}${p.title.includes('Sasta City') ? '' : ' | Sasta City'}</title>
    <meta name="description" content="${p.desc}">
    ${shareTags(p.title, p.desc, p.slug, c)}
    <link rel="icon" type="image/png" href="/icons/favicon-32.png">
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Rajdhani:wght@600;700&display=swap">
    <style>${CSS}</style>
    ${c.ga ? `<script>window.dataLayer=[];function gtag(){dataLayer.push(arguments)}gtag('consent','default',{ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied',analytics_storage:'denied',region:${EEA}});gtag('js',new Date());gtag('config','${c.ga}')</script><script async src="https://www.googletagmanager.com/gtag/js?id=${c.ga}"></script>` : ''}
    ${c.adsense ? `<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${c.adsense}" crossorigin="anonymous"></script>` : ''}
  </head>
  <body>
    <div class="kerb"></div>
    <header><a class="name" href="/">Sasta City</a><a href="/guide">How to play</a><a href="/">Play</a></header>
    <main>
      <h1>${p.title}</h1>
      ${dated ? `<p class="date">Last changed ${UPDATED}</p>` : ''}
      ${p.body(c)}
    </main>
    <footer>${links.map((l) => `<a href="/${l.slug}">${LABELS[l.slug]}</a>`).join('')}</footer>
  </body>
</html>
`;
}

export function sitemap(c: SiteConfig): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${['', ...pagesFor(c).map((p) => p.slug)].map((s) => `  <url><loc>${SITE}/${s}</loc></url>`).join('\n')}\n</urlset>\n`;
}
export const ROBOTS = `User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: ${SITE}/sitemap.xml\n`;

export const GAME_TITLE = 'Sasta City: open-world India in your browser';
export const GAME_DESC = 'Free open-world driving game set in India. Autos, scooters, potholes, police chases and a visa to the US. Plays in your browser, nothing to download.';
/** what the game page tells search engines */
export const GAME_LD = JSON.stringify({
  '@context': 'https://schema.org', '@type': 'VideoGame', name: 'Sasta City', url: `${SITE}/`, image: `${SITE}/share.jpg`, description: GAME_DESC,
  genre: ['Action', 'Driving', 'Open world'], gamePlatform: 'Web browser', applicationCategory: 'Game', operatingSystem: 'Any',
  offers: { '@type': 'Offer', price: '0', priceCurrency: 'INR' },
});
