/**
 * Google Analytics 4 (gtag.js), only when `VITE_GA_ID` ("G-XXXXXXXXXX") is set. Everything here is a
 * no-op otherwise. Loaded after the first paint; ad and analytics storage start denied in
 * the EEA, UK and Switzerland (Consent Mode v2), so no cookies are set there without a yes.
 */
type Params = Record<string, string | number | boolean | Record<string, string | number>[]>;
type W = Window & { dataLayer?: unknown[]; gtag?: (...a: unknown[]) => void };

const EEA = ['AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'IS', 'LI', 'NO', 'GB', 'CH'];

export function validGaId(v: unknown): string | null {
  return typeof v === 'string' && /^G-[A-Z0-9]{6,14}$/.test(v.trim()) ? v.trim() : null;
}

export function initAnalytics(id: string | null): void {
  const w = window as W;
  if (!id || w.gtag) return;
  w.dataLayer = w.dataLayer ?? [];
  w.gtag = function gtag() {
    // gtag.js reads the real `arguments` object, not an array
    // eslint-disable-next-line prefer-rest-params
    w.dataLayer!.push(arguments);
  };
  w.gtag('consent', 'default', { ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'denied', region: EEA });
  w.gtag('js', new Date());
  w.gtag('config', id);
  const s = document.createElement('script');
  s.async = true;
  s.src = `https://www.googletagmanager.com/gtag/js?id=${id}`;
  document.head.appendChild(s);
}

/** Send an event (GA4 recommended names where one exists). No-op without analytics. */
export function track(event: string, params: Params = {}): void {
  (typeof window === 'undefined' ? undefined : (window as W).gtag)?.('event', event, params);
}
