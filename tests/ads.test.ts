import { describe, expect, it } from 'vitest';
import { AdManager, PlaceholderAdProvider } from '../src/ads/AdManager';
import { AD_SLOTS } from '../src/ads/slots';

function make() {
  let t = 1000;
  const now = () => t;
  const advance = (s: number) => {
    t += s;
  };
  const provider = new PlaceholderAdProvider();
  const shows: string[] = [];
  provider.onShow = (_kind, slot) => shows.push(slot);
  return { ads: new AdManager(provider, now), advance, shows };
}

describe('AdManager', () => {
  it('placeholder resolves immediately with a mock reward', async () => {
    const { ads } = make();
    const r = await ads.showRewardedAd('continueKeepGear');
    expect(r.shown).toBe(true);
    expect(r.rewarded).toBe(true);
    expect(r.reward?.type).toBe('keepWeapons');
  });

  it('interstitials do not grant rewards', async () => {
    const { ads } = make();
    const r = await ads.showInterstitial('respawn');
    expect(r.shown).toBe(true);
    expect(r.rewarded).toBe(false);
  });

  it('respects slot cooldown', async () => {
    const { ads, advance, shows } = make();
    await ads.request('refillAmmo');
    const second = await ads.request('refillAmmo');
    expect(second.shown).toBe(false);
    expect(second.skippedReason).toBe('cooldown');
    advance(AD_SLOTS.refillAmmo.cooldownSec + 1);
    expect((await ads.request('refillAmmo')).shown).toBe(true);
    expect(shows.length).toBe(2);
  });

  it('skips an interstitial if another was shown recently', async () => {
    const { ads, advance } = make();
    await ads.request('resumeSession');
    advance(10);
    const r = await ads.request('respawn');
    expect(r.skippedReason).toBe('interstitialGap');
    advance(AD_SLOTS.respawn.globalInterstitialGapSec);
    expect((await ads.request('respawn')).shown).toBe(true);
  });

  it('can be disabled', async () => {
    const { ads } = make();
    ads.enabled = false;
    expect((await ads.request('respawn')).skippedReason).toBe('disabled');
  });
});
