import type { AdProvider } from './AdManager';
import type { AdKind, AdSlotName } from './slots';
import { adsenseScriptAttrs, h5BreakType, h5Completed, h5Shown } from './h5Logic';

/**
 * Google H5 Games Ads (AdSense for games) via the Ad Placement API. The script is only
 * added to the page when `VITE_ADSENSE_CLIENT` is set (see providers.ts), and gameplay
 * still only talks to AdManager. `adBreak` shows nothing when no ad is ready or the
 * frequency cap says no: the result then reports `shown: false`.
 */
interface PlacementInfo {
  breakType?: string;
  breakName?: string;
  breakFormat?: string;
  breakStatus?: string;
}
type AdBreakFn = (o: Record<string, unknown>) => void;
type W = Window & { adsbygoogle?: unknown[]; adBreak?: AdBreakFn; adConfig?: AdBreakFn };

/** if neither beforeAd/beforeReward nor adBreakDone arrives in this time, give up */
const NO_RESPONSE_MS = 8000;

export class AdSenseProvider implements AdProvider {
  readonly name = 'adsense-h5';
  onAdActive?: (on: boolean) => void;
  private ready = false;
  private failed = false;
  private busy = false;

  constructor(cfg: { client: string; test: boolean; frequencyHint: string }) {
    const w = window as W;
    if (!document.querySelector('script[data-sasta-adsense]')) {
      const s = document.createElement('script');
      s.async = true;
      for (const [k, v] of Object.entries(adsenseScriptAttrs(cfg))) s.setAttribute(k, v);
      s.setAttribute('data-sasta-adsense', '1');
      s.onerror = () => {
        this.failed = true; // ad blocker / offline: the game carries on without ads
      };
      document.head.appendChild(s);
    }
    // Google's documented bootstrap: calls queue up until the script has loaded
    w.adsbygoogle = w.adsbygoogle || [];
    const push: AdBreakFn = (o) => {
      (w.adsbygoogle as unknown[]).push(o);
    };
    w.adBreak = w.adBreak ?? push;
    w.adConfig = w.adConfig ?? push;
    w.adConfig({
      preloadAdBreaks: 'on',
      sound: 'on',
      onReady: () => {
        this.ready = true;
      },
    });
  }

  isAvailable(): boolean {
    return this.ready && !this.failed && !this.busy;
  }

  show(kind: AdKind, slot: AdSlotName): Promise<{ completed: boolean; shown: boolean }> {
    const w = window as W;
    return new Promise((resolve) => {
      let viewed = false;
      let done = false;
      let active = false;
      this.busy = true;
      const finish = (status: string | undefined) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        this.busy = false;
        if (active) this.onAdActive?.(false);
        active = false;
        resolve({ completed: h5Completed(kind, status, viewed), shown: h5Shown(status) || viewed });
      };
      const timer = setTimeout(() => finish('timeout'), NO_RESPONSE_MS);
      const o: Record<string, unknown> = {
        type: h5BreakType(slot, kind),
        name: slot,
        beforeAd: () => {
          clearTimeout(timer);
          active = true;
          this.onAdActive?.(true);
        },
        afterAd: () => {
          if (active) this.onAdActive?.(false);
          active = false;
        },
        adBreakDone: (info: PlacementInfo) => finish(info?.breakStatus),
      };
      if (kind === 'rewarded') {
        // the player already chose "watch an ad" in our UI, so start it straight away
        o.beforeReward = (showAdFn: () => void) => {
          clearTimeout(timer);
          showAdFn();
        };
        o.adViewed = () => {
          viewed = true;
        };
        o.adDismissed = () => {
          viewed = false;
        };
      }
      try {
        w.adBreak?.(o);
      } catch {
        finish('error');
      }
    });
  }
}
