import { onlineConfig } from '../online/config';
import { PlaceholderAdProvider, type AdProvider } from './AdManager';
import { AdSenseProvider } from './AdSenseProvider';

/**
 * The ad provider for this build: AdSense H5 Games Ads when `VITE_ADSENSE_CLIENT` is set,
 * otherwise the placeholder (logs only, as before). `skipLoad` (premium player at boot)
 * keeps the AdSense script off the page entirely.
 */
export function createAdProvider(skipLoad = false): AdProvider {
  const cfg = onlineConfig().adsense;
  if (cfg && !skipLoad && typeof document !== 'undefined') return new AdSenseProvider(cfg);
  return new PlaceholderAdProvider();
}
