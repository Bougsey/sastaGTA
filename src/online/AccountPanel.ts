/**
 * Account panel (lazy chunk): sign in / sign up / reset password, profile, Sasta Pass.
 * Used by the title screen (modal) and the pause menu (Profile tab).
 */
import type { OnlineHub } from './hub';
import { AVATAR_COLORS, cleanDisplayName, defaultAvatarColor, initials, isAvatarColor, statsSummary } from './cloudSaveLogic';
import { enabledPlans, formatRupees, PLANS } from './shared/plans';
import { SaveSystem } from '../save/SaveSystem';
import { safeStorage } from '../core/Settings';

const CSS = `
.acct-modal{position:fixed;inset:0;z-index:40;display:grid;place-items:center;background:rgba(0,0,0,.6)}
.acct-card{width:min(440px,calc(100vw - 32px));max-height:calc(100vh - 32px);overflow:auto;background:var(--panel,#0b0f15);border:1px solid rgba(255,255,255,.12);border-radius:12px;padding:20px;color:var(--text,#fff);position:relative}
.acct-card h2{margin:0 0 12px;letter-spacing:.08em;text-transform:uppercase}
.acct-close{position:absolute;top:10px;right:12px;background:none;border:0;color:inherit;font-size:22px;cursor:pointer}
.acct input{width:100%;box-sizing:border-box;padding:9px 10px;margin:4px 0 8px;border-radius:6px;border:1px solid rgba(255,255,255,.2);background:rgba(255,255,255,.06);color:inherit;font:inherit;font-size:16px}
.acct button{padding:8px 14px;border-radius:6px;border:1px solid rgba(255,255,255,.2);background:rgba(255,255,255,.08);color:inherit;font:inherit;font-size:16px;cursor:pointer;margin:2px 4px 2px 0}
.acct button.primary{background:var(--accent,#3ef0c8);color:#04120e;border-color:transparent}
.acct button:disabled{opacity:.5;cursor:default}
.acct .row{display:flex;gap:6px;flex-wrap:wrap;align-items:center}
.acct .msg{min-height:1.2em;color:var(--warn,#ffb020);margin:6px 0}
.acct .muted{color:var(--muted,#aaa);font-size:14px}
.acct .or{text-align:center;color:var(--muted,#aaa);margin:10px 0}
.acct-head{display:flex;gap:14px;align-items:center;margin-bottom:12px}
.acct-ava{width:56px;height:56px;border-radius:50%;display:grid;place-items:center;font-size:24px;font-weight:700;color:#fff;flex:none}
.acct-badge{display:inline-block;background:linear-gradient(90deg,#d9a92b,#ffe28a);color:#2a1d00;border-radius:999px;padding:1px 10px;font-size:13px;font-weight:700;margin-left:6px}
.acct-sw{width:22px;height:22px;border-radius:50%;border:2px solid transparent;padding:0!important;margin:0!important;cursor:pointer}
.acct-sw.on{border-color:#fff}
.acct-stats{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin:10px 0}
.acct-stats div{background:rgba(255,255,255,.05);border-radius:6px;padding:6px;text-align:center}
.acct-stats b{display:block;font-size:20px}
.acct h3{margin:14px 0 6px}
`;

function injectCss(): void {
  if (document.getElementById('acct-css')) return;
  const s = document.createElement('style');
  s.id = 'acct-css';
  s.textContent = CSS;
  document.head.appendChild(s);
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function authErrorText(e: unknown): string {
  const code = (e as { code?: string })?.code ?? '';
  const map: Record<string, string> = {
    'auth/invalid-email': 'That email address looks wrong.',
    'auth/missing-password': 'Enter a password.',
    'auth/weak-password': 'Password must be at least 6 characters.',
    'auth/email-already-in-use': 'An account with this email already exists. Sign in instead.',
    'auth/invalid-credential': 'Wrong email or password.',
    'auth/wrong-password': 'Wrong email or password.',
    'auth/user-not-found': 'No account with this email.',
    'auth/too-many-requests': 'Too many tries. Wait a minute and try again.',
    'auth/popup-closed-by-user': 'Sign-in window closed.',
    'auth/cancelled-popup-request': 'Sign-in window closed.',
    'auth/network-request-failed': 'Network error. Are you offline?',
    'auth/unauthorized-domain': 'This site is not an authorized domain for sign-in (see docs/ONLINE_SETUP.md).',
    'auth/operation-not-allowed': 'This sign-in method is not enabled in Firebase.',
  };
  return map[code] ?? ((e as Error)?.message || 'Something went wrong.');
}

/** Typing in our fields must not reach the game's key handler (P/Esc pause, WASD, ...). */
function shieldKeys(root: HTMLElement): void {
  for (const t of ['keydown', 'keyup'] as const) {
    root.addEventListener(t, (e) => {
      const el = e.target as HTMLElement;
      if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') e.stopPropagation();
    });
  }
}

export function openAccountPanel(hub: OnlineHub): void {
  injectCss();
  if (document.querySelector('.acct-modal')) return;
  const modal = document.createElement('div');
  modal.className = 'acct-modal';
  modal.innerHTML = '<div class="acct-card"><button class="acct-close" aria-label="Close">×</button><h2>Account</h2><div class="acct-body"></div></div>';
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
    if (e.target === modal || (e.target as HTMLElement).closest('.acct-close')) close();
  });
  renderProfileInto(hub, modal.querySelector<HTMLElement>('.acct-body')!);
}

/** Fills `panel` with the sign-in forms or the profile, and keeps it updated. */
export function renderProfileInto(hub: OnlineHub, panel: HTMLElement): void {
  injectCss();
  const root = document.createElement('div');
  root.className = 'acct';
  panel.innerHTML = '';
  panel.appendChild(root);
  shieldKeys(root);
  let mode: 'signin' | 'signup' | 'reset' = 'signin';
  let msg = '';
  let busy = false;

  const draw = () => {
    if (!hub.authKnown) {
      root.innerHTML = '<p class="muted">Connecting…</p>';
      return;
    }
    if (!hub.user) drawSignedOut();
    else drawProfile();
  };

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    busy = true;
    msg = '';
    draw();
    try {
      await fn();
      msg = ok ?? '';
    } catch (e) {
      msg = authErrorText(e);
    }
    busy = false;
    draw();
  };

  const drawSignedOut = () => {
    const title = mode === 'signup' ? 'Create an account' : mode === 'reset' ? 'Reset password' : 'Sign in';
    root.innerHTML = `
      <p class="muted">Sign in to keep your save in the cloud and play on any device.</p>
      <button data-a="google" class="primary" ${busy ? 'disabled' : ''}>Continue with Google</button>
      <div class="or">or with email · ${title}</div>
      <form>
        ${mode === 'signup' ? '<input name="name" placeholder="Display name" maxlength="24" autocomplete="nickname">' : ''}
        <input name="email" type="email" placeholder="Email" autocomplete="email" required>
        ${mode !== 'reset' ? `<input name="pw" type="password" placeholder="Password (6+ characters)" autocomplete="${mode === 'signup' ? 'new-password' : 'current-password'}" required>` : ''}
        <button class="primary" ${busy ? 'disabled' : ''}>${mode === 'signup' ? 'Sign up' : mode === 'reset' ? 'Send reset email' : 'Sign in'}</button>
      </form>
      <div class="msg">${esc(msg)}</div>
      <div class="row muted">
        ${mode !== 'signin' ? '<button data-m="signin">I have an account</button>' : ''}
        ${mode !== 'signup' ? '<button data-m="signup">Create account</button>' : ''}
        ${mode !== 'reset' ? '<button data-m="reset">Forgot password?</button>' : ''}
      </div>`;
    root.querySelector<HTMLButtonElement>('[data-a="google"]')!.onclick = () => void run(async () => (await hub.backendOrThrow()).signInGoogle());
    root.querySelectorAll<HTMLButtonElement>('[data-m]').forEach((b) => {
      b.onclick = () => {
        mode = b.dataset.m as typeof mode;
        msg = '';
        draw();
      };
    });
    const form = root.querySelector('form')!;
    form.onsubmit = (e) => {
      e.preventDefault();
      const f = new FormData(form);
      const email = String(f.get('email') ?? '').trim();
      const pw = String(f.get('pw') ?? '');
      if (mode === 'reset') void run(async () => (await hub.backendOrThrow()).resetPassword(email), 'Check your inbox for a reset link.');
      else if (mode === 'signup') void run(async () => (await hub.backendOrThrow()).signUpEmail(email, pw, String(f.get('name') ?? '')));
      else void run(async () => (await hub.backendOrThrow()).signInEmail(email, pw));
    };
  };

  const drawProfile = () => {
    const u = hub.user!;
    const d = hub.doc ?? {};
    const name = d.displayName || u.displayName || u.email?.split('@')[0] || 'Player';
    const color = isAvatarColor(d.avatarColor) ? d.avatarColor : defaultAvatarColor(u.uid);
    const since = d.createdAt ?? u.createdAt;
    const stats = statsSummary(new SaveSystem(safeStorage()).load()) ?? d.stats ?? null;
    const prem = hub.premium;
    const until = d.premiumUntil;
    const sync = { idle: 'Cloud save: on (uploads after you save)', uploading: 'Cloud save: uploading…', synced: 'Cloud save: up to date', cloudNewer: 'Cloud save: another device has a newer save (load it from the title screen)', error: 'Cloud save: upload failed, will retry on next save' }[hub.sync];
    const plans = enabledPlans().filter(() => hub.paymentsEnabled);
    root.innerHTML = `
      <div class="acct-head">
        <div class="acct-ava" style="background:${color}">${esc(initials(name, u.email))}</div>
        <div>
          <b style="font-size:20px">${esc(name)}</b>${prem ? '<span class="acct-badge">★ SASTA PASS</span>' : ''}
          <div class="muted">${esc(u.email ?? '')}</div>
          <div class="muted">${since ? `Playing since ${new Date(since).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}` : ''}</div>
        </div>
      </div>
      <div class="row">${AVATAR_COLORS.map((c) => `<button class="acct-sw${c === color ? ' on' : ''}" data-color="${c}" style="background:${c}" aria-label="Avatar colour"></button>`).join('')}</div>
      <form class="row" data-f="name" style="margin-top:8px"><input name="name" value="${esc(name)}" maxlength="24" style="flex:1;margin:0"><button>Rename</button></form>
      ${stats ? `<div class="acct-stats">
        <div><b>${stats.level}</b>Level</div><div><b>$${stats.money.toLocaleString()}</b>Cash</div><div><b>${stats.coins}</b>Coins</div>
        <div><b>${stats.jobs}</b>Jobs done</div><div><b>${stats.achievements}</b>Secrets</div><div><b>${stats.stuntJumps}</b>Stunt jumps</div></div>` : '<p class="muted">No save yet: play a bit and save.</p>'}
      <p class="muted">${sync}</p>
      <h3>Sasta Pass${prem ? ' ✓' : ''}</h3>
      <p class="muted">No ads (rewards are free), real AI conversations with people on the street (press T), Pass Gold paint and a profile badge.
        ${prem ? (until ? `Active until ${new Date(until).toLocaleDateString()}.` : hub.fakePremium ? 'Faked from the debug panel.' : 'Lifetime.') : ''}</p>
      ${plans.length ? `<div class="row">${plans.map((id) => `<button data-buy="${id}" ${busy ? 'disabled' : ''}>${esc(PLANS[id].name)} · ${formatRupees(PLANS[id].amount)}</button>`).join('')}</div>`
        : '<p class="muted">Payments are not set up yet.</p>'}
      <div class="msg">${esc(msg)}</div>
      <button data-a="out">Sign out</button>`;
    root.querySelectorAll<HTMLButtonElement>('[data-color]').forEach((b) => {
      b.onclick = () => void run(async () => (await hub.backendOrThrow()).updateUserDoc(u.uid, { avatarColor: b.dataset.color! }));
    });
    const nf = root.querySelector<HTMLFormElement>('[data-f="name"]')!;
    nf.onsubmit = (e) => {
      e.preventDefault();
      const n = cleanDisplayName(new FormData(nf).get('name'));
      if (!n) {
        msg = 'Names are 1–24 letters, numbers, spaces, . _ -';
        draw();
        return;
      }
      void run(async () => (await hub.backendOrThrow()).updateUserDoc(u.uid, { displayName: n }), 'Saved.');
    };
    root.querySelectorAll<HTMLButtonElement>('[data-buy]').forEach((b) => {
      b.onclick = () => {
        busy = true;
        draw();
        void hub.buy(b.dataset.buy as keyof typeof PLANS).then((m) => {
          busy = false;
          msg = m;
          draw();
        });
      };
    });
    root.querySelector<HTMLButtonElement>('[data-a="out"]')!.onclick = () => void run(async () => (await hub.backendOrThrow()).signOut());
  };

  const off = hub.onChange(() => {
    if (!root.isConnected) {
      off();
      return;
    }
    // don't wipe what the player is typing
    if (root.contains(document.activeElement) && (document.activeElement as HTMLElement).tagName === 'INPUT') return;
    draw();
  });
  draw();
  void hub.load().catch((e) => {
    root.innerHTML = `<p class="msg">Could not load accounts: ${esc(String((e as Error)?.message ?? e))}</p>`;
  });
}
