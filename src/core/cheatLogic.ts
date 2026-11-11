/**
 * Pure cheat-code rules (unit tested). GTA-style: type a code during play and it fires.
 * Letters are kept in a short rolling buffer, so normal keys (WASD, F, R...) still do their
 * job while you type. Codes never use M, O, P, T or J: those open the map, photo mode, the
 * pause menu and the chat (which would swallow the rest of the code) and start a side job.
 *
 * Cheats only touch single-player state (money, health, weapons, wanted level, world). They
 * can never grant coins, the Sasta Pass or any premium flag: those are server-written (see
 * src/online), and nothing here knows about them. Using one marks the save `cheated`.
 */

export type CheatId =
  | 'devMenu' | 'money' | 'health' | 'weapons' | 'clearWanted' | 'maxWanted'
  | 'heli' | 'superCar' | 'bike' | 'weather' | 'timeSkip' | 'unlockProperties' | 'giveHouse';

export interface CheatDef {
  id: CheatId;
  /** what you type (A–Z only, no M/O/P/T) */
  code: string;
  name: string;
  /** one line for the Help / Cheats list */
  desc: string;
}

export const CHEATS: readonly CheatDef[] = [
  { id: 'devMenu', code: 'DEVBUG', name: 'Developer bug', desc: 'Opens the cheat list in the pause menu' },
  { id: 'money', code: 'KACHING', name: 'Ka-ching', desc: '+$100,000 (shown in local currency)' },
  { id: 'health', code: 'DAWAIDARU', name: 'Dawai-daru', desc: 'Full health and full body armour' },
  { id: 'weapons', code: 'BANDUKBAAZ', name: 'Banduk-baaz', desc: 'Every weapon, full ammo, knife included' },
  { id: 'clearWanted', code: 'SABCHANGA', name: 'Sab changa', desc: 'Clears your wanted level' },
  { id: 'maxWanted', code: 'FULLSIREN', name: 'Full siren', desc: 'Five stars, right now' },
  { id: 'heli', code: 'WHIRLYBIRD', name: 'Whirlybird', desc: 'Spawns a helicopter in front of you' },
  { id: 'superCar', code: 'GADDIRANI', name: 'Gaddi rani', desc: 'Spawns a super car in front of you' },
  { id: 'bike', code: 'BHAIBIKE', name: 'Bhai bike', desc: 'Spawns a motorbike in front of you' },
  { id: 'weather', code: 'BARISHAAYI', name: 'Barish aayi', desc: 'Cycles the weather: clear, rain, fog' },
  { id: 'timeSkip', code: 'GHADIBHAAG', name: 'Ghadi bhaag', desc: 'Skips the clock ahead 6 hours' },
  { id: 'unlockProperties', code: 'SABGHARKHULE', name: 'Sab ghar khule', desc: 'Every property can be bought at any level (still costs cash)' },
  { id: 'giveHouse', code: 'GHARCHAHIYE', name: 'Ghar chahiye', desc: 'Gives you this city’s starter home for free' },
];

/** letters a code may never contain (map, photo mode, pause, talk, side job) */
export const FORBIDDEN_LETTERS = 'MOPTJ';
/** rolling buffer length (longest code + slack) */
export const BUFFER_MAX = 16;
export const MONEY_GRANT = 100_000;
export const MONEY_CAP = 999_999_999;
export const TIME_SKIP_H = 6;

export function cheatById(id: CheatId): CheatDef {
  return CHEATS.find((c) => c.id === id)!;
}

/** KeyboardEvent.code → 'A'..'Z' (null for anything else). */
export function letterOf(code: string): string | null {
  return /^Key[A-Z]$/.test(code) ? code.charAt(3) : null;
}

/**
 * Feed one key (KeyboardEvent.code) into the rolling buffer. Non-letters are ignored (they
 * don't break a code: Shift or Space mid-code is fine). Returns the new buffer and the cheat
 * whose code the buffer now ends with (the buffer is cleared after a hit).
 */
export function pushCheatKey(buf: string, code: string): { buf: string; hit: CheatDef | null } {
  const l = letterOf(code);
  if (!l) return { buf, hit: null };
  let next = buf + l;
  if (next.length > BUFFER_MAX) next = next.slice(next.length - BUFFER_MAX);
  for (const c of CHEATS) if (next.endsWith(c.code)) return { buf: '', hit: c };
  return { buf: next, hit: null };
}

/** The pause-menu box: case, spaces and punctuation don't matter; the whole entry must be a code. */
export function matchCode(text: string): CheatDef | null {
  const t = text.toUpperCase().replace(/[^A-Z]/g, '');
  return CHEATS.find((c) => c.code === t) ?? null;
}

export type Weather = 'clear' | 'rain' | 'fog';
const WEATHER_CYCLE: readonly Weather[] = ['clear', 'rain', 'fog'];

/** The bits of game state a cheat changes directly. */
export interface CheatState {
  money: number;
  health: number;
  maxHealth: number;
  armor: number;
  stars: number;
  timeOfDay: number;
  weather: Weather;
}

/** Side effects the runtime carries out (spawning, menus...). No coin / premium effect exists. */
export type CheatEffect =
  | { kind: 'openCheatMenu' }
  | { kind: 'allWeapons' }
  | { kind: 'spawn'; vehicle: 'heli' | 'super' | 'bike' }
  | { kind: 'wanted'; stars: number }
  | { kind: 'weather'; weather: Weather }
  | { kind: 'unlockProperties' }
  | { kind: 'giveHouse' };

export interface CheatResult {
  state: CheatState;
  effects: CheatEffect[];
  toast: string;
  /** always true: any cheat marks the save */
  cheated: true;
}

/** Pure mapping: cheat + current state → new state, effects to run, and the toast. */
export function applyCheat(id: CheatId, s: CheatState): CheatResult {
  const st: CheatState = { ...s };
  const effects: CheatEffect[] = [];
  let toast = cheatById(id).name;
  switch (id) {
    case 'devMenu':
      effects.push({ kind: 'openCheatMenu' });
      toast = 'Developer bug found: cheat list unlocked';
      break;
    case 'money':
      st.money = Math.min(MONEY_CAP, Math.max(0, st.money) + MONEY_GRANT);
      toast = 'Ka-ching! Cash added';
      break;
    case 'health':
      st.health = st.maxHealth;
      st.armor = 100;
      toast = 'Full health and armour';
      break;
    case 'weapons':
      effects.push({ kind: 'allWeapons' });
      toast = 'All weapons, full ammo';
      break;
    case 'clearWanted':
      st.stars = 0;
      effects.push({ kind: 'wanted', stars: 0 });
      toast = 'Wanted level cleared';
      break;
    case 'maxWanted':
      st.stars = 5;
      effects.push({ kind: 'wanted', stars: 5 });
      toast = 'Full siren: five stars!';
      break;
    case 'heli':
      effects.push({ kind: 'spawn', vehicle: 'heli' });
      toast = 'Helicopter delivered';
      break;
    case 'superCar':
      effects.push({ kind: 'spawn', vehicle: 'super' });
      toast = 'Super car delivered';
      break;
    case 'bike':
      effects.push({ kind: 'spawn', vehicle: 'bike' });
      toast = 'Motorbike delivered';
      break;
    case 'weather': {
      const i = WEATHER_CYCLE.indexOf(st.weather);
      st.weather = WEATHER_CYCLE[(i + 1) % WEATHER_CYCLE.length];
      effects.push({ kind: 'weather', weather: st.weather });
      toast = `Weather: ${st.weather}`;
      break;
    }
    case 'timeSkip':
      st.timeOfDay = (((st.timeOfDay + TIME_SKIP_H) % 24) + 24) % 24;
      toast = `Clock skipped ${TIME_SKIP_H} hours`;
      break;
    case 'unlockProperties':
      effects.push({ kind: 'unlockProperties' });
      toast = 'Every property unlocked (any level)';
      break;
    case 'giveHouse':
      effects.push({ kind: 'giveHouse' });
      toast = 'A house of your own!';
      break;
  }
  return { state: st, effects, toast: `Cheat: ${toast}`, cheated: true };
}
