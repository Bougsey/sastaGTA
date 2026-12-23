/**
 * Pure mapping between our ad slots and Google's H5 Games Ads (Ad Placement API:
 * `adBreak()` / `adConfig()`), unit tested.
 * https://developers.google.com/ad-placement/apis
 */
import type { AdKind, AdSlotName } from './slots';

/** adBreak placement types */
export type H5BreakType = 'start' | 'pause' | 'next' | 'browse' | 'reward';
/** placementInfo.breakStatus values passed to adBreakDone */
export type H5BreakStatus = 'notReady' | 'timeout' | 'error' | 'noAdPreloaded' | 'frequencyCapped' | 'ignored' | 'other' | 'dismissed' | 'viewed' | 'invalid';

export function h5BreakType(slot: AdSlotName, kind: AdKind): H5BreakType {
  if (kind === 'rewarded') return 'reward';
  if (slot === 'resumeSession' || slot === 'travel') return 'start';
  // respawn and mission complete are "between levels" moments
  return 'next';
}

/** Whether an ad actually played for this break status. */
export function h5Shown(status: H5BreakStatus | string | undefined): boolean {
  return status === 'viewed' || status === 'dismissed';
}

/** Rewarded: earned only if the player watched it to the end (adViewed / status viewed). */
export function h5Completed(kind: AdKind, status: H5BreakStatus | string | undefined, viewedCallback: boolean): boolean {
  if (kind === 'interstitial') return h5Shown(status);
  return viewedCallback || status === 'viewed';
}

/** <script> attributes for adsbygoogle.js (data-* names as in Google's docs). */
export function adsenseScriptAttrs(cfg: { client: string; test: boolean; frequencyHint: string }): Record<string, string> {
  const a: Record<string, string> = {
    src: `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(cfg.client)}`,
    crossorigin: 'anonymous',
    'data-ad-client': cfg.client,
    'data-ad-frequency-hint': cfg.frequencyHint,
  };
  if (cfg.test) a['data-adbreak-test'] = 'on';
  return a;
}
