/** Local profile storage (localStorage `sasta.profile.v1`), shared by the dashboard and the game. */
import { defaultProfile, PROFILE_KEY, validateProfile, type LocalProfile } from './careerLogic';

type KV = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function loadProfile(storage: KV | null): LocalProfile {
  let raw: unknown = null;
  try {
    raw = JSON.parse(storage?.getItem(PROFILE_KEY) ?? 'null');
  } catch {
    raw = null;
  }
  const p = validateProfile(raw, defaultProfile(Date.now()));
  if (!raw) saveProfile(storage, p);
  return p;
}

export function saveProfile(storage: KV | null, p: LocalProfile): void {
  try {
    storage?.setItem(PROFILE_KEY, JSON.stringify(p));
  } catch {
    /* storage blocked */
  }
}
