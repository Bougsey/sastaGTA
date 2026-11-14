/**
 * Player profile + career dashboard rules (pure, unit tested).
 *
 * The profile works with no account: a display name, avatar colour and "playing since" date
 * live in localStorage (`sasta.profile.v1`); career numbers come from the save's progress stats
 * (so they travel with cloud saves too). When accounts are configured and the player signs in,
 * the account's name / colour take over.
 */
import { ACHIEVEMENTS, type Achievement, type ProgressState, type StatId } from './progressLogic';
import { AVATAR_COLORS, cleanDisplayName, isAvatarColor } from '../online/cloudSaveLogic';
import { DEFAULT_LOOK, validateLook, type Look } from './lookLogic';
import { NO_STREAK, validateStreak, type Streak } from './streakLogic';

export const PROFILE_KEY = 'sasta.profile.v1';

export interface LocalProfile {
  name: string;
  color: string;
  /** ms epoch the profile was created on this device */
  since: number;
  /** character creator (lookLogic) */
  look: Look;
  /** daily play streak (streakLogic) */
  streak: Streak;
  /** what your adopted dog is called ('' = the city default: Sheru / Buddy) */
  petName: string;
}

export function defaultProfile(now: number, rand = Math.random()): LocalProfile {
  const tags = ['Rider', 'Hustler', 'Driver', 'Wanderer', 'Rookie', 'Boss'];
  return {
    name: `Sasta ${tags[Math.floor(rand * tags.length) % tags.length]}`,
    color: AVATAR_COLORS[Math.floor(rand * 997) % AVATAR_COLORS.length],
    since: now,
    look: { ...DEFAULT_LOOK },
    streak: { ...NO_STREAK },
    petName: '',
  };
}

/** Validates a stored profile (untrusted: localStorage). Bad fields fall back to `fallback`'s. */
export function validateProfile(o: unknown, fallback: LocalProfile): LocalProfile {
  if (!o || typeof o !== 'object') return fallback;
  const r = o as Record<string, unknown>;
  return {
    name: cleanDisplayName(r.name) ?? fallback.name,
    color: isAvatarColor(r.color) ? r.color : fallback.color,
    since: typeof r.since === 'number' && Number.isFinite(r.since) && r.since > 0 ? r.since : fallback.since,
    look: r.look ? validateLook(r.look) : fallback.look,
    streak: r.streak ? validateStreak(r.streak) : fallback.streak,
    petName: r.petName === '' ? '' : cleanDisplayName(r.petName) ?? fallback.petName,
  };
}

// ------------------------------------------------------------------ formatting
export function fmtDistance(m: number): string {
  if (!(m > 0)) return '0 m';
  return m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(m < 100_000 ? 1 : 0)} km`;
}

export function fmtDuration(s: number): string {
  if (!(s > 0)) return '0m';
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m`;
  return `${Math.floor(s)}s`;
}

/** hit rate 0..100 (rounded), or null before the first shot */
export function accuracy(shots: number, hits: number): number | null {
  if (!(shots > 0)) return null;
  return Math.round(Math.min(1, Math.max(0, hits / shots)) * 100);
}

// ------------------------------------------------------------------ rank
const RANKS: [number, string][] = [
  [1, 'Street Rookie'],
  [3, 'Corner Hustler'],
  [6, 'Wheelman'],
  [10, 'Enforcer'],
  [15, 'Lieutenant'],
  [20, 'Underboss'],
  [30, 'Kingpin'],
  [45, 'Legend of the City'],
];

export function rankTitle(level: number): string {
  let t = RANKS[0][1];
  for (const [lv, name] of RANKS) if (level >= lv) t = name;
  return t;
}

/** "play style" tag from what the player does most (a bit of fun on the profile card) */
export function playStyle(stats: Partial<Record<StatId, number>>): string {
  const st = (id: StatId) => stats[id] ?? 0;
  const scores: [string, number][] = [
    ['Speed freak', st('distDriven') / 20_000 + st('bestDrift') / 4000],
    ['Pilot', st('distFlown') / 5000],
    ['Pedestrian at heart', st('distWalked') / 4000],
    ['Menace', st('kills') / 25 + st('carsWrecked') / 15],
    ['Escape artist', st('escapes') / 6],
    ['Car thief', st('carsJacked') / 10 + st('copCarStolen') / 2],
    ['Foodie', st('foodEaten') / 8],
    ['Stunt junkie', st('stuntJumps') / 3 + st('bestAir') / 5],
  ];
  scores.sort((a, b) => b[1] - a[1]);
  return scores[0][1] >= 0.5 ? scores[0][0] : 'Fresh in town';
}

// ------------------------------------------------------------------ dashboard rows
export interface StatRow { label: string; value: string }
export interface StatSection { title: string; rows: StatRow[] }

export function careerSections(p: ProgressState): StatSection[] {
  const st = (id: StatId) => p.stats[id] ?? 0;
  const acc = accuracy(st('shots'), st('shotsHit'));
  return [
    {
      title: 'Time & travel',
      rows: [
        { label: 'Time played', value: fmtDuration(st('playTime')) },
        { label: 'Driven', value: fmtDistance(st('distDriven')) },
        { label: 'On foot', value: fmtDistance(st('distWalked')) },
        { label: 'Flown', value: fmtDistance(st('distFlown')) },
        { label: 'Top speed', value: `${Math.round(st('topSpeed'))} km/h` },
        { label: 'Food eaten', value: String(st('foodEaten')) },
      ],
    },
    {
      title: 'Crime',
      rows: [
        { label: 'Cars jacked', value: String(st('carsJacked')) },
        { label: 'Cop cars stolen', value: String(st('copCarStolen')) },
        { label: 'Cars wrecked', value: String(st('carsWrecked')) },
        { label: 'Highest wanted', value: st('maxWanted') > 0 ? '★'.repeat(Math.min(5, st('maxWanted'))) : '—' },
        { label: 'Cops escaped', value: String(st('escapes')) },
        { label: 'Longest chase', value: fmtDuration(st('longestChase')) },
      ],
    },
    {
      title: 'Combat',
      rows: [
        { label: 'Takedowns', value: String(st('kills')) },
        { label: 'Cops down', value: String(st('copsKilled')) },
        { label: 'Shots fired', value: st('shots').toLocaleString('en-US') },
        { label: 'Accuracy', value: acc === null ? '—' : `${acc}%` },
        { label: 'Headshots', value: String(st('headshots')) },
        { label: 'Deaths', value: String(st('deaths')) },
      ],
    },
    {
      title: 'Skill',
      rows: [
        { label: 'Best drift', value: Math.round(st('bestDrift')).toLocaleString('en-US') },
        { label: 'Best airtime', value: `${st('bestAir').toFixed(1)} s` },
        { label: 'Stunt jumps', value: String(st('stuntJumps')) },
        { label: 'Hydrants burst', value: String(st('hydrants')) },
        { label: 'Jobs done', value: String(st('missions')) },
        { label: 'Stashes found', value: String(p.stashes.length) },
      ],
    },
    {
      title: 'Street life',
      rows: [
        { label: 'Best cricket over', value: `${st('bestOver')} runs` },
        { label: 'Vigilante level', value: String(st('vigilante')) },
        { label: 'Thieves caught', value: String(st('thievesCaught')) },
        { label: 'Dance tips', value: String(st('tips')) },
        { label: 'Fares haggled', value: String(st('haggles')) },
        { label: 'Cops bribed', value: String(st('bribes')) },
      ],
    },
  ];
}

export interface AchievementView { a: Achievement; got: boolean; progress: number }

/** Every achievement with 0..1 progress toward it (unlocked ones are 1). */
export function achievementViews(p: ProgressState): AchievementView[] {
  return ACHIEVEMENTS.map((a) => {
    const got = p.achievements.includes(a.id);
    const v = a.stat === 'stashes' ? p.stashes.length : p.stats[a.stat] ?? 0;
    return { a, got, progress: got ? 1 : Math.max(0, Math.min(1, v / a.need)) };
  });
}

// ------------------------------------------------------------------ save backup file
export const BACKUP_FILE_TAG = 'sasta-city-save';

export function backupFileName(now: Date): string {
  const d = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  return `sasta-city-save-${d}.json`;
}

/** wraps a save for download (so a random JSON file isn't mistaken for a save) */
export function wrapBackup(save: unknown, profile: LocalProfile): string {
  return JSON.stringify({ kind: BACKUP_FILE_TAG, v: 1, profile, save });
}

/** unwraps a downloaded backup; returns the raw save + profile (validate the save separately) */
export function unwrapBackup(text: string): { save: unknown; profile: unknown } | null {
  if (text.length > 400_000) return null;
  try {
    const o = JSON.parse(text) as Record<string, unknown>;
    if (!o || o.kind !== BACKUP_FILE_TAG || !o.save) return null;
    return { save: o.save, profile: o.profile ?? null };
  } catch {
    return null;
  }
}
