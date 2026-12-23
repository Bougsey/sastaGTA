import { describe, expect, it } from 'vitest';
import { parseOnlineConfig } from '../src/online/config';
import { chooseSave, cleanDisplayName, Debouncer, defaultAvatarColor, initials, AVATAR_COLORS, MAX_SAVE_JSON, parseCloudSave, planUpload, statsSummary } from '../src/online/cloudSaveLogic';
import { SAVE_VERSION, SaveSystem, type SaveData } from '../src/save/SaveSystem';
import { rateLimitStep } from '../src/online/shared/rateLimit';

function save(savedAt: number, money = 100): SaveData {
  return {
    version: SAVE_VERSION,
    savedAt,
    player: { x: 1, y: 0, z: 2, yaw: 0, health: 100 },
    weapons: { pistol: { owned: true, mag: 12, reserve: 24 }, rifle: { owned: false, mag: 0, reserve: 0 } } as SaveData['weapons'],
    currentWeapon: 'pistol',
    timeOfDay: 12,
    weather: 'clear',
    money,
  };
}
const doc = (s: SaveData) => ({ version: s.version, savedAt: s.savedAt, json: JSON.stringify(s) });

describe('online config', () => {
  it('everything is off with no env vars', () => {
    const c = parseOnlineConfig({});
    expect(c.firebase).toBeNull();
    expect(c.adsense).toBeNull();
    expect(c.razorpay).toBeNull();
    expect(c.aiChat).toBe(false);
  });

  it('reads Firebase, AdSense and Razorpay public config', () => {
    const c = parseOnlineConfig({
      VITE_FIREBASE_API_KEY: 'AIzaX', VITE_FIREBASE_PROJECT_ID: 'sasta-city', VITE_FIREBASE_APP_ID: '1:2:web:3',
      VITE_ADSENSE_CLIENT: 'pub-1234567890123456', VITE_ADSENSE_TEST: '1',
      VITE_RAZORPAY_KEY_ID: 'rzp_test_AbCdEf123456',
    });
    expect(c.firebase?.authDomain).toBe('sasta-city.firebaseapp.com');
    expect(c.adsense).toEqual({ client: 'ca-pub-1234567890123456', test: true, frequencyHint: '120s' });
    expect(c.razorpay?.keyId).toBe('rzp_test_AbCdEf123456');
    expect(c.aiChat).toBe(true);
  });

  it('rejects malformed ids; payments work without accounts', () => {
    const c = parseOnlineConfig({ VITE_ADSENSE_CLIENT: 'ca-pub-12', VITE_RAZORPAY_KEY_ID: 'rzp_test_AbCdEf123456' });
    expect(c.adsense).toBeNull();
    expect(c.razorpay?.keyId).toBe('rzp_test_AbCdEf123456');
    // a secret pasted by mistake into a VITE_ var is not a key id
    expect(parseOnlineConfig({ VITE_FIREBASE_API_KEY: 'a', VITE_FIREBASE_PROJECT_ID: 'b', VITE_FIREBASE_APP_ID: 'c', VITE_RAZORPAY_KEY_ID: 'secret-thing' }).razorpay).toBeNull();
  });
});

describe('cloud save merge', () => {
  it('newest savedAt wins, ties stay local', () => {
    expect(chooseSave(null, null)).toBe('none');
    expect(chooseSave(save(5), null)).toBe('local');
    expect(chooseSave(null, save(5))).toBe('cloud');
    expect(chooseSave(save(5), save(9))).toBe('cloud');
    expect(chooseSave(save(9), save(5))).toBe('local');
    expect(chooseSave(save(5), save(5))).toBe('local');
  });

  it('parses and validates cloud docs', () => {
    expect(parseCloudSave(doc(save(7)))?.savedAt).toBe(7);
    expect(parseCloudSave(null)).toBeNull();
    expect(parseCloudSave({ json: '{nope' })).toBeNull();
    expect(parseCloudSave({ json: JSON.stringify({ version: 999 }) })).toBeNull();
    expect(parseCloudSave({ json: 'x'.repeat(MAX_SAVE_JSON + 1) })).toBeNull();
  });

  it('uploads over an older cloud save and keeps it as the backup', () => {
    const old = save(5, 1);
    const p = planUpload(save(9, 2), doc(old));
    expect(p.write).toBe(true);
    if (!p.write) return;
    expect(JSON.parse(p.doc.json).money).toBe(2);
    expect(p.doc.backupSavedAt).toBe(5);
    expect(JSON.parse(p.doc.backupJson!).money).toBe(1);
  });

  it('never overwrites a newer cloud save', () => {
    expect(planUpload(save(5), doc(save(9)))).toEqual({ write: false, reason: 'cloudNewer' });
    expect(planUpload(save(9), doc(save(9)))).toEqual({ write: false, reason: 'same' });
    const first = planUpload(save(9), null);
    expect(first.write && first.doc.backupJson).toBeFalsy();
  });

  it('SaveSystem keeps a local backup before a cloud save replaces it', () => {
    const m = new Map<string, string>();
    const kv = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
    const s = new SaveSystem(kv);
    expect(s.backupCurrent()).toBe(false);
    s.save(save(3, 42));
    expect(s.backupCurrent()).toBe(true);
    s.save(save(8, 7));
    expect(s.load()?.money).toBe(7);
    expect(s.loadBackup()?.money).toBe(42);
  });
});

describe('Debouncer', () => {
  it('coalesces pushes and respects max wait', () => {
    let t = 0;
    const timers: { at: number; fn: () => void; id: number }[] = [];
    let nextId = 1;
    const ran: number[] = [];
    const d = new Debouncer<number>((v) => ran.push(v), 100, 250, () => t,
      (fn, ms) => { const id = nextId++; timers.push({ at: t + ms, fn, id }); return id as unknown as ReturnType<typeof setTimeout>; },
      (id) => { const i = timers.findIndex((x) => x.id === (id as unknown as number)); if (i >= 0) timers.splice(i, 1); });
    const advance = (ms: number) => {
      t += ms;
      for (const x of timers.filter((x) => x.at <= t)) { timers.splice(timers.indexOf(x), 1); x.fn(); }
    };
    d.push(1); advance(50); d.push(2); advance(50); d.push(3);
    expect(ran).toEqual([]);
    advance(100);
    expect(ran).toEqual([3]);
    // continuous pushes still flush by maxWait
    for (let i = 0; i < 10; i++) { d.push(10 + i); advance(40); }
    expect(ran.length).toBe(2);
    d.push(99);
    d.flush();
    expect(ran[ran.length - 1]).toBe(99);
    expect(d.hasPending).toBe(false);
  });
});

describe('profile helpers', () => {
  it('initials, colours, names, stats', () => {
    expect(initials('Manoj Kumar')).toBe('MK');
    expect(initials('', 'sam.r@x.com')).toBe('SR');
    expect(initials(null, null)).toBe('?');
    expect(AVATAR_COLORS).toContain(defaultAvatarColor('abc'));
    expect(defaultAvatarColor('abc')).toBe(defaultAvatarColor('abc'));
    expect(cleanDisplayName('  Raju   Bhai ')).toBe('Raju Bhai');
    expect(cleanDisplayName('<script>')).toBeNull();
    expect(cleanDisplayName('')).toBeNull();
    expect(statsSummary(null)).toBeNull();
    expect(statsSummary(save(1, 500))).toMatchObject({ level: 1, money: 500, jobs: 0 });
  });
});

describe('rate limit', () => {
  const H = 3_600_000;
  it('allows `limit` per window then blocks until it resets', () => {
    let w = rateLimitStep(null, 1000, 3, H);
    expect(w.allowed).toBe(true);
    w = rateLimitStep(w.next, 2000, 3, H);
    w = rateLimitStep(w.next, 3000, 3, H);
    expect(w.allowed).toBe(true);
    expect(w.remaining).toBe(0);
    const blocked = rateLimitStep(w.next, 4000, 3, H);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryInMs).toBe(H - 3000);
    expect(rateLimitStep(blocked.next, 1000 + H, 3, H).allowed).toBe(true);
  });
  it('treats garbage or future windows as fresh', () => {
    expect(rateLimitStep({ windowStart: 1e15, count: 999 }, 1000, 3, H).allowed).toBe(true);
    expect(rateLimitStep({ count: -5 } as never, 1000, 3, H).next.count).toBe(1);
  });
});
