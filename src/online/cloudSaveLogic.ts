/**
 * Cloud save rules (pure, unit tested). Firestore layout:
 *   saves/{uid} = { version, savedAt, json, backupJson?, backupSavedAt?, updatedAt }
 * `json` is the SaveSystem JSON as a string (no undefined-field issues, one field to size-check).
 *
 * Conflict rule: the save with the newest `savedAt` wins. The loser is never thrown away:
 * an overwritten cloud save moves to `backupJson`, an overwritten local save to the local
 * backup key (see SaveSystem.backup).
 */
import { validateSave, type SaveData } from '../save/SaveSystem';

/** Firestore rules cap the doc at this too (firestore.rules) */
export const MAX_SAVE_JSON = 200_000;

export interface CloudSaveDoc {
  version: number;
  savedAt: number;
  json: string;
  backupJson?: string;
  backupSavedAt?: number;
}

/** Parses + validates a cloud doc's save (untrusted: another device or an old version wrote it). */
export function parseCloudSave(doc: unknown): SaveData | null {
  if (!doc || typeof doc !== 'object') return null;
  const d = doc as Record<string, unknown>;
  if (typeof d.json !== 'string' || d.json.length > MAX_SAVE_JSON) return null;
  try {
    return validateSave(JSON.parse(d.json));
  } catch {
    return null;
  }
}

export type TitleChoice = 'local' | 'cloud' | 'none';

/** Which save "Continue" should use. Ties go to the local save (no download needed). */
export function chooseSave(local: SaveData | null, cloud: SaveData | null): TitleChoice {
  if (!local && !cloud) return 'none';
  if (!cloud) return 'local';
  if (!local) return 'cloud';
  return cloud.savedAt > local.savedAt ? 'cloud' : 'local';
}

export type UploadPlan =
  | { write: true; doc: CloudSaveDoc }
  | { write: false; reason: 'cloudNewer' | 'same' | 'tooBig' | 'invalid' };

/**
 * What to write to `saves/{uid}` for a local save, given the doc currently in the cloud
 * (or null). The previous cloud save becomes the backup.
 */
export function planUpload(local: SaveData, cloudDoc: unknown): UploadPlan {
  if (!validateSave(local)) return { write: false, reason: 'invalid' };
  const json = JSON.stringify(local);
  if (json.length > MAX_SAVE_JSON) return { write: false, reason: 'tooBig' };
  const cloud = parseCloudSave(cloudDoc);
  if (cloud && cloud.savedAt > local.savedAt) return { write: false, reason: 'cloudNewer' };
  if (cloud && cloud.savedAt === local.savedAt) return { write: false, reason: 'same' };
  const doc: CloudSaveDoc = { version: local.version, savedAt: local.savedAt, json };
  const prev = cloudDoc as Record<string, unknown> | null;
  if (cloud && prev && typeof prev.json === 'string') {
    doc.backupJson = prev.json;
    doc.backupSavedAt = cloud.savedAt;
  }
  return { write: true, doc };
}

/**
 * Debounces uploads: many saves in a row (autosave + manual + interior save points) become
 * one upload `delayMs` after the last one, but never later than `maxWaitMs` after the first.
 */
export class Debouncer<T> {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private firstAt = 0;
  private pending: T | null = null;

  constructor(
    private run: (v: T) => void,
    private delayMs: number,
    private maxWaitMs: number,
    private now: () => number = () => Date.now(),
    private set: (fn: () => void, ms: number) => ReturnType<typeof setTimeout> = (fn, ms) => setTimeout(fn, ms),
    private clear: (t: ReturnType<typeof setTimeout>) => void = (t) => clearTimeout(t),
  ) {}

  push(v: T): void {
    const t = this.now();
    if (this.pending === null) this.firstAt = t;
    this.pending = v;
    if (this.timer !== null) this.clear(this.timer);
    const wait = Math.max(0, Math.min(this.delayMs, this.firstAt + this.maxWaitMs - t));
    this.timer = this.set(() => this.flush(), wait);
  }

  /** Runs the pending value now (e.g. on page hide). */
  flush(): void {
    if (this.timer !== null) this.clear(this.timer);
    this.timer = null;
    const v = this.pending;
    this.pending = null;
    if (v !== null) this.run(v);
  }

  get hasPending(): boolean {
    return this.pending !== null;
  }

  cancel(): void {
    if (this.timer !== null) this.clear(this.timer);
    this.timer = null;
    this.pending = null;
  }
}

// ------------------------------------------------------------------ profile helpers

export interface StatsSummary {
  level: number;
  money: number;
  coins: number;
  jobs: number;
  achievements: number;
  stuntJumps: number;
}

export function statsSummary(s: SaveData | null): StatsSummary | null {
  if (!s) return null;
  return {
    level: s.progress?.level ?? 1,
    money: s.money,
    coins: s.coins ?? 0,
    jobs: s.missionsDone?.length ?? 0,
    achievements: s.progress?.achievements.length ?? 0,
    stuntJumps: s.stuntJumps?.length ?? 0,
  };
}

export const AVATAR_COLORS = ['#e23a2e', '#ff8a1f', '#f5c518', '#3ccf6e', '#1fb5a8', '#2f7cf6', '#7a4cf0', '#d63fa4', '#6b7280'];

/** "Manoj Kumar" → "MK", "sam@x.com" → "S", "" → "?" */
export function initials(name: string | null | undefined, email?: string | null): string {
  const src = (name ?? '').trim() || (email ?? '').split('@')[0] || '';
  const words = src.split(/[\s._-]+/).filter(Boolean);
  if (!words.length) return '?';
  const chars = words.length === 1 ? [...words[0]].slice(0, 1) : [[...words[0]][0], [...words[words.length - 1]][0]];
  return chars.join('').toUpperCase();
}

/** A stable default colour per user id (until they pick one). */
export function defaultAvatarColor(uid: string): string {
  let h = 2166136261;
  for (let i = 0; i < uid.length; i++) h = Math.imul(h ^ uid.charCodeAt(i), 16777619);
  return AVATAR_COLORS[(h >>> 0) % AVATAR_COLORS.length];
}

export function isAvatarColor(v: unknown): v is string {
  return typeof v === 'string' && AVATAR_COLORS.includes(v);
}

/** Display name shown in-game: trimmed, 1..24 chars of letters, digits, spaces and ._- */
export function cleanDisplayName(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.replace(/\s+/g, ' ').trim().slice(0, 24);
  return /^[\p{L}\p{N} ._-]{1,24}$/u.test(s) ? s : null;
}
