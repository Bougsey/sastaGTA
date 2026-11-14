/**
 * Breaking news about you (pure, unit tested). Notable things you do become tongue-in-cheek
 * headlines a little later ("the news catches up"): big escapes, bribes, catching thieves,
 * cricket heroics, wrecking sprees, stunt jumps, dance crowds. Indian cities get desi
 * channel flavour; Sasta City gets cable-news hype. At most one headline every NEWS_GAP s.
 */
import type { CountryId } from '../world/theme';

export type NewsKind = 'escape' | 'bribe' | 'thief' | 'cricket' | 'wrecks' | 'stunt' | 'dance' | 'copKilled' | 'jacked' | 'vigilante';

export const NEWS_GAP = 75;
/** how long after the event the story airs */
export const NEWS_DELAY = 12;

export interface NewsItem { kind: NewsKind; value: number }

const CH: Record<CountryId, string> = { india: 'KHABAR FATAFAT 24x7', usa: 'SASTA 24/7' };

export function channel(country: CountryId): string {
  return CH[country];
}

export function headline(item: NewsItem, city: string, country: CountryId, r: number): string {
  const v = item.value;
  const pick = (l: string[]) => l[Math.floor(r * l.length) % l.length];
  const desi = country === 'india';
  switch (item.kind) {
    case 'escape': return pick([
      `${v}-star chase ends with suspect vanishing into ${city} traffic. Police "examining all angles".`,
      desi ? `Police chase in ${city}: suspect escapes, officers blame potholes.` : `Police lose ${v}-star suspect in ${city}. "He was right there," says sergeant.`,
    ]);
    case 'bribe': return desi
      ? pick([`Sources: "chai-paani" culture alive and well in ${city} traffic police.`, `Wanted man walks free after "friendly chat" with ${city} constable.`])
      : pick([`Internal affairs probes officer's sudden new watch. ${city} PD "deeply concerned".`]);
    case 'thief': return pick([
      `Good Samaritan tackles bag snatcher in ${city}. Victim: "I'll name my son after him."`,
      desi ? `"Chor pakda gaya!" Passer-by stops purse thief in ${city}.` : `Local hero chases down purse thief in ${city}. Crowd applauds.`,
    ]);
    case 'cricket': return `${v} runs in one over! Stranger stuns gully cricket match in ${city}. Selectors "watching closely".`;
    case 'wrecks': return pick([`${v} cars wrecked in a single day. ${city} insurers ask "who is this guy?"`, `Scrapyards in ${city} report record week. Residents advised to park indoors.`]);
    case 'stunt': return pick([`Daredevil jump stuns ${city}. Physics teachers "furious".`, `Car seen flying over ${city}. "Not a bird, not a plane," confirms witness.`]);
    case 'dance': return desi ? `Street dancer draws crowd of ${v} in ${city}. "Better than the hero of my favourite film."` : `Viral street dancer draws ${v} onlookers in ${city}. Influencers "threatened".`;
    case 'copKilled': return `${city} police on high alert after officer down. Commissioner vows swift justice.`;
    case 'vigilante': return desi ? `Masked "driver" in a police jeep stops ${v} getaway cars in ${city}. Police: "Not one of ours."` : `Mystery driver in a squad car busts ${v} fleeing suspects in ${city}. Department "investigating".`;
    case 'jacked': return desi ? `Car-jackings on the rise in ${city}. Owners told: "lock it, and maybe don't stop at signals".` : `Carjacking spree in ${city}. Experts recommend "just walking".`;
  }
}

/** keeps the most newsworthy pending story (bigger events win) */
export function priority(k: NewsKind): number {
  return { copKilled: 9, escape: 7, cricket: 6, vigilante: 6, thief: 5, stunt: 5, bribe: 4, wrecks: 4, dance: 3, jacked: 2 }[k];
}
