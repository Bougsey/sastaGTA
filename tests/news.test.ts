import { describe, expect, it } from 'vitest';
import { channel, headline, priority, type NewsKind } from '../src/news/newsLogic';

describe('breaking news', () => {
  const kinds: NewsKind[] = ['escape', 'bribe', 'thief', 'cricket', 'wrecks', 'stunt', 'dance', 'copKilled', 'jacked', 'vigilante'];
  it('every story names the city, in both countries', () => {
    for (const k of kinds) for (const c of ['india', 'usa'] as const) for (const r of [0, 0.99]) {
      expect(headline({ kind: k, value: 4 }, 'Mayanagri', c, r)).toContain('Mayanagri');
    }
  });
  it('bigger stories win', () => {
    expect(priority('copKilled')).toBeGreaterThan(priority('escape'));
    expect(priority('escape')).toBeGreaterThan(priority('jacked'));
  });
  it('channels', () => {
    expect(channel('india')).not.toBe(channel('usa'));
  });
});
