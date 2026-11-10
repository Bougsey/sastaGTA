import { describe, expect, it } from 'vitest';
import { AdManager, PlaceholderAdProvider, type AdProvider } from '../src/ads/AdManager';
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

describe('AdManager premium + providers', () => {
  it('premium: interstitials skipped, rewarded slots pay out without an ad', async () => {
    const { ads, shows } = make();
    ads.isPremium = () => true;
    const i = await ads.request('respawn');
    expect(i).toMatchObject({ shown: false, rewarded: false, skippedReason: 'premium' });
    const r = await ads.request('refillAmmo');
    expect(r).toMatchObject({ shown: false, rewarded: true, skippedReason: 'premium' });
    expect(r.reward?.type).toBe('refillAmmo');
    expect(shows).toEqual([]);
  });

  it('no fill: not shown, no reward, no interstitial gap consumed', async () => {
    let t = 1000;
    const provider = { name: 'nofill', isAvailable: () => true, show: async () => ({ completed: false, shown: false }) };
    const ads = new AdManager(provider, () => t);
    const r = await ads.request('continueKeepGear');
    expect(r).toMatchObject({ shown: false, rewarded: false, skippedReason: 'noFill' });
    await ads.request('respawn');
    t += 1;
    expect(ads.canShow('missionComplete')).toBeNull();
  });

  it('forwards provider ad start/stop to onAdActive (for pausing audio)', async () => {
    const events: boolean[] = [];
    const provider: AdProvider = {
      name: 'fake',
      isAvailable: () => true,
      show: async () => {
        provider.onAdActive?.(true);
        provider.onAdActive?.(false);
        return { completed: true };
      },
    };
    const ads = new AdManager(provider, () => 0);
    ads.onAdActive = (on) => events.push(on);
    await ads.request('respawn');
    expect(events).toEqual([true, false]);
  });
});
