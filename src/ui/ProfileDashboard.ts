/**
 * Player profile dashboard (lazy chunk): avatar + name, rank and level, career stats,
 * achievements with progress, and an Account & data tab (sign in when accounts are configured;
 * save backup download / restore always). Used by the title screen (modal) and the pause
 * menu's Profile tab.
 */
import { xpToNext, type ProgressState } from '../progress/progressLogic';
import { loadProfile, saveProfile } from '../progress/profileStore';
import { HAT_NAMES, hex, LOOK_HAT_COLORS, LOOK_HAIRS, LOOK_PANTS, LOOK_SHIRTS, LOOK_SHOES, LOOK_SKINS, randomLook, validateLook, type Look } from '../progress/lookLogic';
import {
  achievementViews, backupFileName, careerSections, fmtDuration, playStyle, rankTitle,
  unwrapBackup, validateProfile, wrapBackup,
} from '../progress/careerLogic';
import { AVATAR_COLORS, cleanDisplayName, initials, isAvatarColor } from '../online/cloudSaveLogic';
import { CITIES, type CityId } from '../world/theme';
import { formatMoney } from '../world/travelLogic';
import { SaveSystem, validateSave, type SaveData } from '../save/SaveSystem';
import type { OnlineServices } from '../online/types';

type KV = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export interface DashboardData {
  progress: ProgressState;
  money: number;
  coins: number;
  city: CityId;
  jobs: number;
  cheated: boolean;
  savedAt: number | null;
}

export function dataFromSave(s: SaveData | null): DashboardData | null {
  if (!s || !s.progress) return null;
  return {
    progress: s.progress, money: s.money, coins: s.coins ?? 0, city: s.city ?? 'sasta',
    jobs: s.missionsDone?.length ?? 0, cheated: !!s.cheated, savedAt: s.savedAt || null,
  };
}

export interface DashboardOpts {
  storage: KV | null;
  online?: OnlineServices | null;
  /** live data (in game) or the saved game (title screen); null = no save yet */
  data: () => DashboardData | null;
  /** title screen only: restoring a backup replaces the save */
  allowImport: boolean;
  onImported?: () => void;
  /** in game: apply a character-creator change to the player right away */
  onLook?: (look: Look) => void;
}

export { loadProfile, saveProfile };

const CSS = `
.pd{color:var(--text,#fff)}
.pd-head{display:flex;gap:16px;align-items:center;margin-bottom:14px}
.pd-ava{width:72px;height:72px;border-radius:18px;display:grid;place-items:center;font-size:30px;font-weight:800;color:#fff;flex:none;box-shadow:0 6px 24px rgba(0,0,0,.4),inset 0 -6px 0 rgba(0,0,0,.18)}
.pd-name{font-size:24px;font-weight:800;letter-spacing:.02em;line-height:1.1}
.pd-rank{color:var(--accent,#3ef0c8);font-weight:700;text-transform:uppercase;letter-spacing:.12em;font-size:13px;margin-top:3px}
.pd-sub{color:var(--muted,#9aa);font-size:13px;margin-top:2px}
.pd-lvl{display:flex;align-items:center;gap:10px;margin:6px 0 14px}
.pd-lvl b{font-size:13px;white-space:nowrap}
.pd-bar{flex:1;height:8px;background:rgba(255,255,255,.08);border-radius:99px;overflow:hidden}
.pd-bar i{display:block;height:100%;background:linear-gradient(90deg,var(--accent,#3ef0c8),var(--accent-2,#ff3d8b))}
.pd-tabs{display:flex;gap:4px;flex-wrap:wrap;margin-bottom:12px;border-bottom:1px solid rgba(255,255,255,.08)}
.pd-tabs button{background:none;border:0;border-bottom:2px solid transparent;color:var(--muted,#9aa);padding:8px 10px;font:inherit;font-size:14px;cursor:pointer;text-transform:uppercase;letter-spacing:.08em}
.pd-tabs button.on{color:var(--text,#fff);border-color:var(--accent,#3ef0c8)}
.pd-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(110px,1fr));gap:8px;margin-bottom:12px}
.pd-kpi{background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.07);border-radius:10px;padding:10px 12px}
.pd-kpi b{display:block;font-size:20px;font-variant-numeric:tabular-nums}
.pd-kpi span{color:var(--muted,#9aa);font-size:12px;text-transform:uppercase;letter-spacing:.08em}
.pd-sec h4{margin:12px 0 6px;font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:var(--muted,#9aa)}
.pd-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:4px 14px}
.pd-grid div{display:flex;justify-content:space-between;gap:8px;padding:5px 0;border-bottom:1px dashed rgba(255,255,255,.07);font-size:14px}
.pd-grid div b{font-variant-numeric:tabular-nums}
.pd-ach{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:8px}
.pd-ach div{background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.07);border-radius:10px;padding:9px 11px}
.pd-ach div.got{border-color:rgba(62,240,200,.45);background:rgba(62,240,200,.07)}
.pd-ach b{display:block;font-size:14px}
.pd-ach small{display:block;color:var(--muted,#9aa);font-size:12px;margin:2px 0 6px}
.pd-ach .pd-bar{height:4px}
.pd-sw{width:24px;height:24px;border-radius:50%;border:2px solid transparent;padding:0;margin:0;cursor:pointer}
.pd-sw.on{border-color:#fff}
.pd-row{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin:8px 0}
.pd input{padding:8px 10px;border-radius:6px;border:1px solid rgba(255,255,255,.2);background:rgba(255,255,255,.06);color:inherit;font:inherit;font-size:16px}
.pd .pd-btn{padding:8px 14px;border-radius:6px;border:1px solid rgba(255,255,255,.2);background:rgba(255,255,255,.08);color:inherit;font:inherit;font-size:14px;cursor:pointer}
.pd .pd-msg{min-height:1.2em;color:var(--warn,#ffb020);font-size:13px}
.pd-look{display:flex;gap:18px;flex-wrap:wrap;align-items:flex-start}
.pd-fig{position:relative;width:92px;height:162px;flex:none;margin:6px 8px}
.pd-fig i{position:absolute;display:block}
.pd-lbl{display:inline-block;width:62px;color:var(--muted,#9aa);font-size:12px;text-transform:uppercase;letter-spacing:.08em}
.pd .pd-btn.on{border-color:var(--accent,#3ef0c8);color:var(--accent,#3ef0c8)}
.pd-note{color:var(--muted,#9aa);font-size:13px;line-height:1.45}
.pd-modal{position:fixed;inset:0;z-index:40;display:grid;place-items:center;background:rgba(0,0,0,.62)}
.pd-card{scrollbar-color:rgba(255,255,255,.25) transparent;scrollbar-width:thin;width:min(640px,calc(100vw - 32px));max-height:calc(100vh - 32px);overflow:auto;background:var(--panel,#0b0f15);backdrop-filter:blur(8px);border:1px solid rgba(255,255,255,.12);border-radius:14px;padding:22px;position:relative}
.pd-close{position:absolute;top:10px;right:12px;background:none;border:0;color:inherit;font-size:24px;cursor:pointer}
`;

function injectCss(): void {
  if (document.getElementById('pd-css')) return;
  const s = document.createElement('style');
  s.id = 'pd-css';
  s.textContent = CSS;
  document.head.appendChild(s);
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

type Tab = 'overview' | 'stats' | 'achievements' | 'look' | 'account';

export function renderDashboard(panel: HTMLElement, opts: DashboardOpts): void {
  injectCss();
  const root = document.createElement('div');
  root.className = 'pd';
  panel.innerHTML = '';
  panel.appendChild(root);
  // typing a name must not reach the game's key handler
  for (const t of ['keydown', 'keyup'] as const) {
    root.addEventListener(t, (e) => {
      if ((e.target as HTMLElement).tagName === 'INPUT') e.stopPropagation();
    });
  }
  let tab: Tab = 'overview';
  let msg = '';
  let profile = loadProfile(opts.storage);

  const shownName = () => {
    const on = opts.online;
    return (on?.user && (on.doc?.displayName || on.user.displayName)) || profile.name;
  };
  const shownColor = () => {
    const c = opts.online?.user ? opts.online.doc?.avatarColor : undefined;
    return isAvatarColor(c) ? c : profile.color;
  };

  const draw = () => {
    const d = opts.data();
    const p = d?.progress;
    const name = shownName();
    const level = p?.level ?? 1;
    const xpPct = p ? Math.min(100, (p.xp / xpToNext(level)) * 100) : 0;
    const premium = !!opts.online?.premium;
    root.innerHTML = `
      <div class="pd-head">
        <div class="pd-ava" style="background:${shownColor()}">${esc(initials(name))}</div>
        <div>
          <div class="pd-name">${esc(name)}${premium ? ' <span style="color:#ffd76a;font-size:16px">★ PASS</span>' : ''}</div>
          <div class="pd-rank">${esc(rankTitle(level))}${p ? ` · ${esc(playStyle(p.stats))}` : ''}</div>
          <div class="pd-sub">Playing since ${new Date(profile.since).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}${opts.online?.user ? ' · signed in' : ''}</div>
        </div>
      </div>
      <div class="pd-lvl"><b>Level ${level}</b><div class="pd-bar"><i style="width:${xpPct}%"></i></div><b>${p ? `${p.xp} / ${xpToNext(level)} XP` : ''}</b></div>
      <div class="pd-tabs">${(['overview', 'stats', 'achievements', 'look', 'account'] as Tab[]).map((t) => `<button data-t="${t}" class="${t === tab ? 'on' : ''}">${t === 'account' ? 'Account & data' : t}</button>`).join('')}</div>
      <div class="pd-body"></div>`;
    root.querySelectorAll<HTMLButtonElement>('[data-t]').forEach((b) => {
      b.onclick = () => {
        tab = b.dataset.t as Tab;
        msg = '';
        draw();
      };
    });
    const body = root.querySelector<HTMLElement>('.pd-body')!;
    if (tab === 'account') return drawAccount(body);
    if (tab === 'look') return drawLook(body);
    if (!d || !p) {
      body.innerHTML = '<p class="pd-note">No save yet. Play a little (the game autosaves) and your career shows up here.</p>';
      return;
    }
    if (tab === 'overview') {
      const st = p.stats;
      const ach = achievementViews(p);
      const next = ach.filter((x) => !x.got).sort((a, b) => b.progress - a.progress).slice(0, 3);
      body.innerHTML = `
        <div class="pd-kpis">
          <div class="pd-kpi"><b>${formatMoney(d.money, CITIES[d.city].country)}</b><span>Cash</span></div>
          <div class="pd-kpi"><b>${d.coins}</b><span>Coins</span></div>
          <div class="pd-kpi"><b>${fmtDuration(st.playTime ?? 0)}</b><span>Played</span></div>
          <div class="pd-kpi"><b>${ach.filter((x) => x.got).length}/${ach.length}</b><span>Achievements</span></div>
          <div class="pd-kpi"><b>${d.jobs}</b><span>Jobs done</span></div>
          <div class="pd-kpi"><b>🔥 ${profile.streak.count}</b><span>Day streak (best ${profile.streak.best})</span></div>
          <div class="pd-kpi"><b>${esc(CITIES[d.city].name)}</b><span>Now in</span></div>
        </div>
        <div class="pd-sec"><h4>Closest achievements</h4>
          <div class="pd-ach">${next.map((x) => `<div><b>${esc(x.a.name)}</b><small>${esc(x.progress > 0 ? x.a.desc : x.a.hint)}</small><div class="pd-bar"><i style="width:${x.progress * 100}%"></i></div></div>`).join('') || '<p class="pd-note">All unlocked. Legend.</p>'}</div>
        </div>
        <div class="pd-row"><button class="pd-btn" data-a="share">📤 Share my stats</button></div>
        ${d.savedAt ? `<p class="pd-note">Last saved ${new Date(d.savedAt).toLocaleString()}${d.cheated ? ' · cheats used on this save' : ''}</p>` : ''}`;
      body.querySelector<HTMLButtonElement>('[data-a="share"]')!.onclick = () => {
        void import('./shareCard').then((m) => m.shareCard({
          name: shownName(), color: shownColor(), progress: p, city: CITIES[d.city].name, streak: profile.streak.count,
          achievements: `${ach.filter((x) => x.got).length}/${ach.length}`,
        }));
      };
    } else if (tab === 'stats') {
      body.innerHTML = careerSections(p).map((s) => `<div class="pd-sec"><h4>${s.title}</h4><div class="pd-grid">${s.rows.map((r) => `<div><span>${r.label}</span><b>${esc(r.value)}</b></div>`).join('')}</div></div>`).join('')
        + '<p class="pd-note">Travel, combat and time stats count from this update on.</p>';
    } else {
      body.innerHTML = `<div class="pd-ach">${achievementViews(p).map((x) => `
        <div class="${x.got ? 'got' : ''}"><b>${x.got ? '✓ ' : ''}${esc(x.got || x.progress > 0 ? x.a.name : '???')}</b>
        <small>${esc(x.got ? x.a.desc : x.progress > 0 ? x.a.desc : x.a.hint)}${x.a.coins ? ` · ${x.a.coins} coins` : ''}</small>
        <div class="pd-bar"><i style="width:${x.progress * 100}%"></i></div></div>`).join('')}</div>`;
    }
  };

  const drawLook = (body: HTMLElement) => {
    const L = profile.look;
    const sw = (key: keyof Look, list: number[]) => `<div class="pd-row"><span class="pd-lbl">${key === 'pants' ? 'trousers' : key === 'hatColor' ? 'hat colour' : key}</span>${list.map((c) => `<button class="pd-sw${L[key] === c ? ' on' : ''}" data-k="${key}" data-c="${c}" style="background:${hex(c)}" aria-label="${key}"></button>`).join('')}</div>`;
        body.innerHTML = `
      <div class="pd-look">
        <div class="pd-fig" aria-hidden="true">
          ${L.hairStyle === 1 || (L.body === 'woman' && L.hairStyle === 0) ? `<i style="top:3px;left:28px;width:36px;height:46px;background:${hex(L.hair)};border-radius:16px 16px 8px 8px;outline:1px solid rgba(255,255,255,.15)"></i>` : ''}
          <i style="top:6px;left:33px;width:26px;height:30px;background:${hex(L.skin)};border-radius:12px"></i>
          ${L.hairStyle === 2 ? '' : `<i style="top:3px;left:31px;width:30px;height:12px;background:${hex(L.hair)};border-radius:14px 14px 4px 4px;outline:1px solid rgba(255,255,255,.15)"></i>`}
          <i style="top:38px;left:${L.body === 'woman' ? 25 : 20}px;width:${L.body === 'woman' ? 42 : 52}px;height:56px;background:${hex(L.shirt)};border-radius:10px 10px 6px 6px"></i>
          <i style="top:40px;left:${L.body === 'woman' ? 13 : 8}px;width:12px;height:52px;background:${hex(L.longSleeves ? L.shirt : L.skin)};border-radius:6px"></i>
          <i style="top:40px;left:${L.body === 'woman' ? 67 : 72}px;width:12px;height:52px;background:${hex(L.longSleeves ? L.shirt : L.skin)};border-radius:6px"></i>
          <i style="top:92px;left:27px;width:17px;height:60px;background:${hex(L.pants)};border-radius:4px"></i>
          <i style="top:92px;left:48px;width:17px;height:60px;background:${hex(L.pants)};border-radius:4px"></i>
          <i style="top:150px;left:23px;width:22px;height:9px;background:${hex(L.shoes)};border-radius:4px"></i>
          <i style="top:150px;left:47px;width:22px;height:9px;background:${hex(L.shoes)};border-radius:4px"></i>
          ${L.shades ? '<i style="top:16px;left:35px;width:22px;height:6px;background:#0b0b0e;border-radius:3px"></i>' : ''}
          ${L.hat ? `<i style="top:${L.hat === 3 || L.hat === 4 ? -6 : -1}px;left:${L.hat === 4 ? 18 : L.hat === 3 ? 24 : 30}px;width:${L.hat === 4 ? 56 : L.hat === 3 ? 44 : 32}px;height:${L.hat === 3 || L.hat === 4 ? 14 : 12}px;background:${hex(L.hat === 4 ? 0xd8bd78 : L.hatColor)};border-radius:12px 12px 3px 3px;outline:1px solid rgba(255,255,255,.15)"></i>` : ''}
        </div>
        <div style="flex:1;min-width:220px">
          <div class="pd-row"><span class="pd-lbl">body</span><button class="pd-btn${L.body === 'man' ? ' on' : ''}" data-body="man">Man</button><button class="pd-btn${L.body === 'woman' ? ' on' : ''}" data-body="woman">Woman</button></div>
          ${sw('skin', LOOK_SKINS)}${sw('hair', LOOK_HAIRS)}
          <div class="pd-row"><span class="pd-lbl">style</span>${(['Short', 'Long', 'Shaved'] as const).map((n, i) => `<button class="pd-btn${L.hairStyle === i ? ' on' : ''}" data-hs="${i}">${n}</button>`).join('')}</div>
          ${sw('shirt', LOOK_SHIRTS)}
          <div class="pd-row"><span class="pd-lbl">sleeves</span><button class="pd-btn${!L.longSleeves ? ' on' : ''}" data-sl="0">Short</button><button class="pd-btn${L.longSleeves ? ' on' : ''}" data-sl="1">Long</button></div>
          ${sw('pants', LOOK_PANTS)}${sw('shoes', LOOK_SHOES)}
          <div class="pd-row"><span class="pd-lbl">hat</span>${HAT_NAMES.map((n, i) => `<button class="pd-btn${L.hat === i ? ' on' : ''}" data-hat="${i}">${n}</button>`).join('')}</div>
          ${L.hat ? sw('hatColor', LOOK_HAT_COLORS) : ''}
          <div class="pd-row"><span class="pd-lbl">shades</span><button class="pd-btn${!L.shades ? ' on' : ''}" data-sh="0">None</button><button class="pd-btn${L.shades ? ' on' : ''}" data-sh="1">Sunglasses</button></div>
          <div class="pd-row"><button class="pd-btn" data-rand="1">🎲 Random</button></div>
          <form class="pd-row" data-f="pet"><span class="pd-lbl">dog</span><input name="pet" value="${esc(profile.petName)}" placeholder="Sheru / Buddy" maxlength="24" style="flex:1;min-width:120px"><button class="pd-btn">Name</button></form>
        </div>
      </div>
      <p class="pd-note">${opts.onLook ? 'Colours change right away; body type and hair style apply the next time the city loads.' : 'Applied the next time you play.'} Shop outfits still cover your shirt and trousers while you wear them.</p>`;
    const set = (patch: Partial<Look>) => {
      profile = { ...profile, look: validateLook({ ...profile.look, ...patch }) };
      saveProfile(opts.storage, profile);
      opts.onLook?.(profile.look);
      draw();
    };
    body.querySelectorAll<HTMLButtonElement>('[data-k]').forEach((b) => (b.onclick = () => set({ [b.dataset.k!]: Number(b.dataset.c) } as Partial<Look>)));
    body.querySelectorAll<HTMLButtonElement>('[data-body]').forEach((b) => (b.onclick = () => set({ body: b.dataset.body as Look['body'] })));
    body.querySelectorAll<HTMLButtonElement>('[data-hs]').forEach((b) => (b.onclick = () => set({ hairStyle: Number(b.dataset.hs) as Look['hairStyle'] })));
    body.querySelectorAll<HTMLButtonElement>('[data-hat]').forEach((b) => (b.onclick = () => set({ hat: Number(b.dataset.hat) })));
    body.querySelectorAll<HTMLButtonElement>('[data-sh]').forEach((b) => (b.onclick = () => set({ shades: b.dataset.sh === '1' })));
    body.querySelectorAll<HTMLButtonElement>('[data-sl]').forEach((b) => (b.onclick = () => set({ longSleeves: b.dataset.sl === '1' })));
    body.querySelector<HTMLButtonElement>('[data-rand]')!.onclick = () => set(randomLook(Math.random));
    const pf = body.querySelector<HTMLFormElement>('[data-f="pet"]')!;
    pf.onsubmit = (e) => {
      e.preventDefault();
      const raw = String(new FormData(pf).get('pet') ?? '').trim();
      const n = raw === '' ? '' : cleanDisplayName(raw);
      if (n === null) return;
      profile = { ...profile, petName: n };
      saveProfile(opts.storage, profile);
      draw();
    };
  };

  const drawAccount = (body: HTMLElement) => {
    body.innerHTML = `
      <div class="pd-sec"><h4>Profile on this device</h4>
        <form class="pd-row" data-f="name"><input name="name" value="${esc(profile.name)}" maxlength="24" style="flex:1;min-width:160px"><button class="pd-btn">Rename</button></form>
        <div class="pd-row">${AVATAR_COLORS.map((c) => `<button class="pd-sw${c === profile.color ? ' on' : ''}" data-color="${c}" style="background:${c}" aria-label="Avatar colour"></button>`).join('')}</div>
      </div>
      <div class="pd-sec"><h4>Online account</h4><div class="pd-online"></div></div>
      <div class="pd-sec"><h4>Save backup</h4>
        <p class="pd-note">Download your save as a file to keep it safe or move it to another browser or PC.</p>
        <div class="pd-row"><button class="pd-btn" data-a="export">⬇ Download save</button>
        ${opts.allowImport ? '<button class="pd-btn" data-a="import">⬆ Restore from file</button><input type="file" accept=".json,application/json" hidden>' : ''}</div>
      </div>
      <div class="pd-msg">${esc(msg)}</div>`;
    const online = body.querySelector<HTMLElement>('.pd-online')!;
    if (opts.online?.configured) opts.online.renderProfile(online);
    else online.innerHTML = '<p class="pd-note">Cloud accounts aren\'t switched on for this site yet. Your progress is saved in this browser: use <b>Download save</b> below to back it up.</p>';

    const nf = body.querySelector<HTMLFormElement>('[data-f="name"]')!;
    nf.onsubmit = (e) => {
      e.preventDefault();
      const n = cleanDisplayName(new FormData(nf).get('name'));
      if (!n) msg = 'Names are 1–24 letters, numbers, spaces, . _ -';
      else {
        profile = { ...profile, name: n };
        saveProfile(opts.storage, profile);
        msg = 'Saved.';
      }
      draw();
    };
    body.querySelectorAll<HTMLButtonElement>('[data-color]').forEach((b) => {
      b.onclick = () => {
        profile = { ...profile, color: b.dataset.color! };
        saveProfile(opts.storage, profile);
        draw();
      };
    });
    body.querySelector<HTMLButtonElement>('[data-a="export"]')!.onclick = () => {
      const save = new SaveSystem(opts.storage).load();
      if (!save) {
        msg = 'No save to download yet.';
        draw();
        return;
      }
      const blob = new Blob([wrapBackup(save, profile)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = backupFileName(new Date());
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    };
    const file = body.querySelector<HTMLInputElement>('input[type=file]');
    const imp = body.querySelector<HTMLButtonElement>('[data-a="import"]');
    if (file && imp) {
      imp.onclick = () => file.click();
      file.onchange = async () => {
        const f = file.files?.[0];
        if (!f) return;
        const raw = unwrapBackup(await f.text());
        const save = raw ? validateSave(raw.save) : null;
        if (!save) {
          msg = 'That file isn\'t a Sasta City save.';
          draw();
          return;
        }
        const sys = new SaveSystem(opts.storage);
        sys.backupCurrent();
        sys.save(save);
        if (raw?.profile) {
          profile = validateProfile(raw.profile, profile);
          saveProfile(opts.storage, profile);
        }
        msg = `Restored (your previous save was kept as a backup). Level ${save.progress?.level ?? 1}.`;
        opts.onImported?.();
        draw();
      };
    }
  };

  const off = opts.online?.onChange(() => {
    if (!root.isConnected) {
      off?.();
      return;
    }
    if (tab === 'account') return; // the account panel redraws itself
    draw();
  });
  draw();
}

/** Title-screen modal. */
export function openDashboardModal(opts: DashboardOpts): void {
  injectCss();
  if (document.querySelector('.pd-modal')) return;
  const modal = document.createElement('div');
  modal.className = 'pd-modal';
  modal.innerHTML = '<div class="pd-card"><button class="pd-close" aria-label="Close">×</button><div class="pd-in"></div></div>';
  document.body.appendChild(modal);
  const close = () => {
    modal.remove();
    document.removeEventListener('keydown', onKey, true);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
    }
  };
  document.addEventListener('keydown', onKey, true);
  modal.addEventListener('click', (e) => {
    if (e.target === modal || (e.target as HTMLElement).closest('.pd-close')) close();
  });
  renderDashboard(modal.querySelector<HTMLElement>('.pd-in')!, opts);
}
