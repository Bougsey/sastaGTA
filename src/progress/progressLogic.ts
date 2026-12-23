/**
 * Pure progression rules (unit tested): XP from skills, levels that pay out coins,
 * and secret achievements. Coins are no longer scattered on every sidewalk. You earn
 * them by levelling up, unlocking achievements, and finding the few hidden stashes.
 */

export type StatId =
  | 'copCarStolen'
  | 'escapes'
  /** highest wanted level ever escaped from */
  | 'escapeStars'
  | 'bestDrift'
  | 'bestAir'
  | 'carsWrecked'
  | 'gunsSnatched'
  | 'stashes'
  | 'missions'
  /** seconds survived at 5 stars (best single run) */
  | 'fiveStarTime'
  /** most parts knocked off one car while you were driving it */
  | 'partsLost'
  /** fire hydrants burst */
  | 'hydrants'
  /** set foot on the lighthouse island */
  | 'island'
  /** cars you were driving that sank in the harbor */
  | 'carsSunk'
  /** unique stunt jumps completed (the count, not a running total) */
  | 'stuntJumps'
  /** street food bought */
  | 'foodEaten'
  // ---- career stats (profile dashboard); distances in metres, times in seconds
  | 'playTime'
  | 'distDriven'
  | 'distWalked'
  | 'distFlown'
  | 'carsJacked'
  | 'kills'
  | 'copsKilled'
  | 'deaths'
  | 'shots'
  | 'shotsHit'
  | 'headshots'
  /** highest wanted level reached */
  | 'maxWanted'
  /** fastest ground speed, km/h */
  | 'topSpeed'
  /** longest single wanted chase, seconds */
  | 'longestChase'
  /** cops successfully bribed */
  | 'bribes'
  /** bag snatchers caught */
  | 'thievesCaught'
  /** most runs in one over of gully cricket */
  | 'bestOver'
  /** highest vigilante level completed */
  | 'vigilante'
  /** stray dogs adopted */
  | 'dogsAdopted'
  /** auto fares haggled down */
  | 'haggles'
  /** puddles ploughed through */
  | 'splashes'
  /** street-dance tips collected */
  | 'tips';

/** Stats that keep the best value rather than adding up. */
export const MAX_STATS: ReadonlySet<StatId> = new Set<StatId>(['escapeStars', 'bestDrift', 'bestAir', 'fiveStarTime', 'partsLost', 'stuntJumps', 'maxWanted', 'topSpeed', 'longestChase', 'bestOver', 'vigilante']);

export interface ProgressState {
  xp: number;
  level: number;
  stats: Partial<Record<StatId, number>>;
  achievements: string[];
  /** indices of secret stashes already found */
  stashes: number[];
}

export interface Achievement {
  id: string;
  name: string;
  /** shown once unlocked */
  desc: string;
  /** shown while locked (a nudge, never the full answer) */
  hint: string;
  xp: number;
  coins: number;
  stat: StatId;
  need: number;
}

export const STASH_COUNT = 11;
/** unique stunt jumps (see world/stuntParkLogic.ts) */
export const STUNT_JUMP_COUNT = 7;

export const ACHIEVEMENTS: Achievement[] = [
  { id: 'badge', name: 'Borrowed Badge', desc: 'Steal a police cruiser.', hint: 'Their cars have keys too.', xp: 150, coins: 40, stat: 'copCarStolen', need: 1 },
  { id: 'getaway', name: 'Clean Getaway', desc: 'Lose a wanted level.', hint: 'Out of sight, out of mind.', xp: 80, coins: 20, stat: 'escapes', need: 1 },
  { id: 'ghost', name: 'Ghost', desc: 'Escape from 4 stars or more.', hint: 'Vanish when it really counts.', xp: 400, coins: 120, stat: 'escapeStars', need: 4 },
  { id: 'sensei', name: 'Sideways Sensei', desc: 'Bank a 2,000-point drift.', hint: 'Keep it sideways. Longer.', xp: 250, coins: 60, stat: 'bestDrift', need: 2000 },
  { id: 'flyer', name: 'Frequent Flyer', desc: 'Stay airborne for 3 seconds.', hint: 'The outer grass has launch pads.', xp: 250, coins: 60, stat: 'bestAir', need: 3 },
  { id: 'derby', name: 'Demolition Derby', desc: 'Wreck 10 cars.', hint: 'Things that go boom.', xp: 200, coins: 50, stat: 'carsWrecked', need: 10 },
  { id: 'fingers', name: 'Five-Finger Discount', desc: 'Grab a gun off a downed enemy.', hint: 'Waste not, want not.', xp: 120, coins: 30, stat: 'gunsSnatched', need: 1 },
  { id: 'hunter', name: 'Treasure Hunter', desc: 'Find 5 secret stashes.', hint: 'The city hides things in odd corners.', xp: 300, coins: 0, stat: 'stashes', need: 5 },
  { id: 'everycorner', name: 'Every Corner', desc: `Find all ${STASH_COUNT} secret stashes.`, hint: 'Leave no corner unturned.', xp: 800, coins: 250, stat: 'stashes', need: STASH_COUNT },
  { id: 'workaholic', name: 'Workaholic', desc: 'Finish 4 jobs.', hint: 'Orange markers pay well.', xp: 300, coins: 80, stat: 'missions', need: 4 },
  { id: 'mostwanted', name: 'Most Wanted', desc: 'Survive 60 seconds at 5 stars.', hint: 'Max heat. Hold on.', xp: 600, coins: 150, stat: 'fiveStarTime', need: 60 },
  { id: 'plumber', name: 'Public Water Feature', desc: 'Knock over 5 hydrants or street taps.', hint: 'By the kerb, short, and full of pressure.', xp: 120, coins: 30, stat: 'hydrants', need: 5 },
  { id: 'castaway', name: 'Castaway', desc: 'Set foot on the lighthouse island.', hint: 'Not everything is on the map’s land.', xp: 200, coins: 50, stat: 'island', need: 1 },
  { id: 'davyjones', name: 'Davy Jones’ Garage', desc: 'Sink a car in the harbor.', hint: 'The piers don’t have railings at the end.', xp: 150, coins: 40, stat: 'carsSunk', need: 1 },
  { id: 'tape', name: 'Held Together With Tape', desc: 'Keep driving a car that has lost 4 parts.', hint: 'Who needs bumpers?', xp: 150, coins: 40, stat: 'partsLost', need: 4 },
  { id: 'roadtrip', name: 'Road Trip', desc: 'Drive 100 km.', hint: 'Just keep driving.', xp: 400, coins: 100, stat: 'distDriven', need: 100_000 },
  { id: 'marathon', name: 'Marathon', desc: 'Walk or run 10 km.', hint: 'Cars are overrated.', xp: 300, coins: 80, stat: 'distWalked', need: 10_000 },
  { id: 'aviator', name: 'Aviator', desc: 'Fly 20 km in a helicopter.', hint: 'Look up. Way up.', xp: 400, coins: 100, stat: 'distFlown', need: 20_000 },
  { id: 'grandtheft', name: 'Grand Theft Sasta', desc: 'Pull 25 drivers out of their cars.', hint: 'Their car, your car.', xp: 300, coins: 80, stat: 'carsJacked', need: 25 },
  { id: 'deadeye', name: 'Deadeye', desc: 'Land 25 headshots.', hint: 'Aim a little higher.', xp: 300, coins: 80, stat: 'headshots', need: 25 },
  { id: 'speeddemon', name: 'Speed Demon', desc: 'Hit 200 km/h on the ground.', hint: 'Long straight, fast car, no brakes.', xp: 250, coins: 60, stat: 'topSpeed', need: 200 },
  { id: 'chaipaani', name: 'Chai-Paani', desc: 'Bribe 5 police officers.', hint: 'Everyone has a price. Some are cheap.', xp: 200, coins: 50, stat: 'bribes', need: 5 },
  { id: 'vigilante', name: 'Neighbourhood Watch', desc: 'Catch 5 bag snatchers.', hint: 'Listen for someone shouting for help.', xp: 300, coins: 80, stat: 'thievesCaught', need: 5 },
  { id: 'gullylegend', name: 'Gully Legend', desc: 'Score 24 runs in one over of street cricket.', hint: 'The kids on the side street need a batter.', xp: 300, coins: 80, stat: 'bestOver', need: 24 },
  { id: 'longarm', name: 'Long Arm of the Law', desc: 'Reach vigilante level 6.', hint: 'Police cars come with a radio. Press J.', xp: 400, coins: 100, stat: 'vigilante', need: 6 },
  { id: 'goodboy', name: 'Who\'s a Good Boy?', desc: 'Adopt a street dog.', hint: 'Some of the strays are friendlier than they look.', xp: 120, coins: 30, stat: 'dogsAdopted', need: 1 },
  { id: 'bargain', name: 'Bargain Hunter', desc: 'Haggle 5 auto fares down.', hint: 'Meter se? Not if you can help it.', xp: 150, coins: 40, stat: 'haggles', need: 5 },
  { id: 'monsoon', name: 'Monsoon Rider', desc: 'Plough through 25 flooded patches of road.', hint: 'When it pours, the roads fill up.', xp: 200, coins: 50, stat: 'splashes', need: 25 },
  { id: 'performer', name: 'Street Performer', desc: 'Collect 10 tips dancing in the street.', hint: 'Give the people a show.', xp: 200, coins: 50, stat: 'tips', need: 10 },
  { id: 'stuntdouble', name: 'Stunt Double', desc: `Complete all ${STUNT_JUMP_COUNT} unique stunt jumps.`, hint: 'Some ramps have flags. Hit them fast, land clean.', xp: 600, coins: 150, stat: 'stuntJumps', need: STUNT_JUMP_COUNT },
];

/** XP sources for skills (kept here so the balance is in one place). */
export const XP = {
  driftPer100: 4,
  airPerSecond: 30,
  escapePerStar: 40,
  mission: 150,
  stash: 60,
  wreck: 10,
  snatch: 15,
} as const;

export function createProgress(): ProgressState {
  return { xp: 0, level: 1, stats: {}, achievements: [], stashes: [] };
}

/** XP needed to go from `level` to `level + 1`. */
export function xpToNext(level: number): number {
  return 200 + (Math.max(1, level) - 1) * 120;
}

/** Coins paid out when reaching `level`. */
export function levelReward(level: number): number {
  return 20 + level * 10;
}

export interface XpResult {
  /** levels reached this call, in order */
  levels: number[];
  coins: number;
}

/** Adds XP and processes any level-ups. */
export function addXp(p: ProgressState, amount: number): XpResult {
  const res: XpResult = { levels: [], coins: 0 };
  if (!(amount > 0)) return res;
  p.xp += Math.round(amount);
  while (p.xp >= xpToNext(p.level)) {
    p.xp -= xpToNext(p.level);
    p.level++;
    res.levels.push(p.level);
    res.coins += levelReward(p.level);
  }
  return res;
}

/** Records a stat (adds, or keeps the max for MAX_STATS). Returns achievements newly unlocked by it. */
export function recordStat(p: ProgressState, id: StatId, value = 1): Achievement[] {
  const cur = p.stats[id] ?? 0;
  p.stats[id] = MAX_STATS.has(id) ? Math.max(cur, value) : cur + value;
  const out: Achievement[] = [];
  for (const a of ACHIEVEMENTS) {
    if (a.stat !== id || p.achievements.includes(a.id)) continue;
    if ((p.stats[id] ?? 0) >= a.need) {
      p.achievements.push(a.id);
      out.push(a);
    }
  }
  return out;
}

/** Marks a stash found. Returns false if it was already found. */
export function findStash(p: ProgressState, index: number): boolean {
  if (index < 0 || index >= STASH_COUNT || p.stashes.includes(index)) return false;
  p.stashes.push(index);
  return true;
}

/** Sanitises saved progress (anything malformed falls back to defaults). */
export function validateProgress(o: unknown): ProgressState {
  const d = createProgress();
  if (!o || typeof o !== 'object') return d;
  const r = o as Record<string, unknown>;
  const n = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
  if (n(r.level) && (r.level as number) >= 1) d.level = Math.floor(r.level as number);
  if (n(r.xp) && (r.xp as number) >= 0) d.xp = Math.floor(r.xp as number);
  if (r.stats && typeof r.stats === 'object') {
    for (const [k, v] of Object.entries(r.stats as Record<string, unknown>)) if (n(v)) d.stats[k as StatId] = v as number;
  }
  const ids = new Set(ACHIEVEMENTS.map((a) => a.id));
  if (Array.isArray(r.achievements)) d.achievements = [...new Set(r.achievements.filter((a): a is string => typeof a === 'string' && ids.has(a)))];
  if (Array.isArray(r.stashes)) d.stashes = [...new Set(r.stashes.filter((i): i is number => n(i) && i >= 0 && i < STASH_COUNT).map(Math.floor))];
  return d;
}
