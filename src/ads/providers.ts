import { onlineConfig } from '../online/config';
import { newAdClock, PlaceholderAdProvider, type AdProvider } from './AdManager';
import { AdSenseProvider } from './AdSenseProvider';
import { FallbackAdProvider, HouseAdProvider } from './HouseAdProvider';

/** one per page: Google's script is configured once, and gaps between ads survive a flight */
let shared: AdProvider | null = null;
export const adClock = newAdClock();

/**
 * The ad provider for this build. With `VITE_ADSENSE_CLIENT`: AdSense H5 Games Ads, falling back to
 * our own sponsor card. Without: the sponsor card (production) or the logging placeholder (dev).
 * `skipLoad` (premium player at boot) keeps the AdSense script off the page entirely.
 */
export function createAdProvider(skipLoad = false): AdProvider {
  if (shared) return shared;
  if (typeof document === 'undefined' || skipLoad) return new PlaceholderAdProvider();
  const cfg = onlineConfig().adsense;
  if (cfg) return (shared = new FallbackAdProvider(new AdSenseProvider(cfg), new HouseAdProvider()));
  return import.meta.env.DEV ? new PlaceholderAdProvider() : (shared = new HouseAdProvider());
}
