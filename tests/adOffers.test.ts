import { describe, expect, it } from 'vitest';
import { AdManager, newAdClock, type AdProvider } from '../src/ads/AdManager';
import { FallbackAdProvider } from '../src/ads/HouseAdProvider';
import { AD_SLOTS } from '../src/ads/slots';
import { afterJob, blockedReason, FREE_STUFF, waitText } from '../src/ads/offerLogic';
import { activeSponsors, assignBoards, BOARD_DESIGNS, boardDesigns, pickCard, type Sponsor, today } from '../src/ads/sponsors';
import { BOARD_W, boardSpots } from '../src/world/boardLogic';
import { generateCity } from '../src/world/CityGen';

const brand = (over: Partial<Sponsor> = {}): Sponsor => ({ id: 'a', name: 'A', line: 'b', url: 'https://a.example', bg: '#000000', fg: '#ffffff', accent: '#ff0000', from: '2027-01-01', until: '2027-01-31', on: ['boards', 'card'], ...over });
const provider = (name: string, avail: boolean, shown: boolean): AdProvider & { calls: number } => ({ name, calls: 0, isAvailable: () => avail, async show() { this.calls++; return { completed: shown, shown }; } });

describe('ad offers', () => {
  it('offers double pay, breaks only for someone who ignored the last one, never both', () => {
    expect(afterJob(200, false, true, true)).toBe('offer');
    expect(afterJob(200, true, true, true)).toBe('break');
    expect(afterJob(200, true, true, false)).toBe('offer');
    expect(afterJob(5, false, true, false)).toBe('none');
  });
  it('checks a reward makes sense before playing an ad for it', () => {
    const s = { stars: 0, car: false, carDamaged: false, armed: true };
    expect(blockedReason('repairCar', s)).toMatch(/car/);
    expect(blockedReason('loseHeat', { ...s, stars: 2 })).toBeNull();
    expect(blockedReason('loseHeat', { ...s, stars: 5 })).not.toBeNull();
    expect(blockedReason('freeCoins', s)).toBeNull();
    for (const f of FREE_STUFF) expect(AD_SLOTS[f.slot].kind).toBe('rewarded');
    expect(waitText(240)).toBe('Back in 4 minutes');
    expect(waitText(20)).toBe('Back in 20 seconds');
  });
  it('a no-show costs no cooldown; a crash in the ad code costs nothing', async () => {
    const t = 1000;
    const none = new AdManager(provider('x', true, false), () => t);
    expect((await none.request('freeCoins')).skippedReason).toBe('noFill');
    expect(none.canShow('freeCoins')).toBeNull();
    const broken = new AdManager({ name: 'b', isAvailable: () => true, show: () => Promise.reject(new Error('boom')) }, () => t);
    expect((await broken.request('respawn')).shown).toBe(false);
    expect(broken.showing).toBe(false);
  });
  it('gaps between ads survive a new game (flying to another city)', async () => {
    const clock = newAdClock();
    await new AdManager(provider('x', true, true), () => 1000, AD_SLOTS, clock).request('respawn');
    expect(new AdManager(provider('x', true, true), () => 1010, AD_SLOTS, clock).canShow('travel')).toBe('interstitialGap');
  });
  it('falls back to our own card only when Google has nothing', async () => {
    const a = provider('g', true, true), b = provider('h', true, true);
    await new FallbackAdProvider(a, b).show('rewarded', 'freeCoins');
    expect([a.calls, b.calls]).toEqual([1, 0]);
    const c = provider('g', true, false);
    expect((await new FallbackAdProvider(c, b).show('rewarded', 'freeCoins')).completed).toBe(true);
    expect([c.calls, b.calls]).toEqual([1, 1]);
  });
});

describe('sponsors and billboards', () => {
  it('runs a paid ad only on its days, places and cities', () => {
    const l = [brand()];
    expect(activeSponsors('2027-01-15', 'boards', 'mumbai', l).length).toBe(1);
    expect(activeSponsors('2027-02-01', 'boards', 'mumbai', l).length).toBe(0);
    expect(activeSponsors('2027-01-15', 'card', 'mumbai', [brand({ on: ['boards'] })]).length).toBe(0);
    expect(activeSponsors('2027-01-15', 'boards', 'mumbai', [brand({ cities: ['bengaluru'] })]).length).toBe(0);
    expect(activeSponsors('2027-01-15', 'boards', 'mumbai', [brand({ url: 'javascript:alert(1)' })]).length).toBe(0);
    expect(today(new Date(2027, 0, 5))).toBe('2027-01-05');
  });
  it('paid brands go up first and get double the boards; cards are labelled', () => {
    const d = boardDesigns('india', '2027-01-15', 'mumbai', [brand()]);
    expect(d.length).toBe(BOARD_DESIGNS);
    expect(d[0].sold).toBe(true);
    const n = assignBoards(18, d);
    expect(n.filter((k) => k === 0).length).toBe(4);
    for (let i = 1; i < n.length; i++) expect(n[i]).not.toBe(n[i - 1]);
    expect(pickCard('2027-01-15', 0, 'mumbai', [brand()]).sold).toBe(true);
    expect(pickCard('2027-02-15', 0, 'mumbai', [brand()]).sold).toBe(false);
  });
  it('boards stand apart, off the metro avenue, clear of poles', () => {
    const L = generateCity({ n: 11, seed: 5 });
    const lamps = L.streetlights.map((s) => ({ x: s.x, z: s.z, r: 1 }));
    const railZ = L.roadCenters[5];
    const s = boardSpots(L, 5, lamps, railZ);
    expect(s.length).toBeGreaterThan(12);
    expect(boardSpots(L, 5, lamps, railZ)).toEqual(s);
    for (let i = 0; i < s.length; i++) {
      expect(Math.abs(s[i].z - railZ)).toBeGreaterThan(L.roadWidth);
      expect(BOARD_W).toBeLessThan(L.roadWidth);
      for (let j = 0; j < i; j++) expect(Math.hypot(s[i].x - s[j].x, s[i].z - s[j].z)).toBeGreaterThan(50);
      for (const l of lamps) expect(Math.hypot(s[i].x - l.x, s[i].z - l.z)).toBeGreaterThan(1.5);
    }
  });
});
