/** Sasta Pass and coin packs (lazy chunk): what you get, prices, buy, restore. No account needed. */
import type { OnlineHub } from './hub';
import { enabledPlans, formatRupees, isPremiumActive, PLANS, type PlanId } from './shared/plans';
import { isPaymentId } from './shared/receipt';

const CSS = `
.pass-modal{position:fixed;inset:0;z-index:45;display:grid;place-items:center;padding:16px;background:rgba(0,0,0,.72);font-family:var(--font)}
.pass-card{position:relative;width:min(520px,100%);max-height:calc(100vh - 32px);overflow:auto;padding:26px 26px 20px;border-radius:6px;background:#14101a;color:#fff;border-top:6px solid #ffb020}
.pass-card h2{margin:0 0 4px;font-size:32px}
.pass-card h3{margin:22px 0 8px;font-size:18px}
.pass-card p,.pass-card li{font-size:16px;line-height:1.45;color:#d5cfde}
.pass-card ul{margin:8px 0 0;padding-left:20px}
.pass-x{position:absolute;top:12px;right:14px;width:36px;height:36px;border:0;background:none;color:inherit;font-size:26px;cursor:pointer}
.pass-buy{display:flex;justify-content:space-between;width:100%;margin:0 0 8px;padding:12px 16px;border:1px solid #4a4058;border-radius:4px;background:#1f1928;color:#fff;font:600 18px var(--font);cursor:pointer}
.pass-buy:hover{border-color:#ffb020}
.pass-buy.best{background:#ffb020;border-color:#ffb020;color:#1a1200}
.pass-buy:disabled{opacity:.55;cursor:default}
.pass-msg{min-height:1.4em;color:#ffcf70!important;overflow-wrap:anywhere}
.pass-restore{display:flex;gap:8px}
.pass-restore input{flex:1;min-width:0;padding:10px;border:1px solid #4a4058;border-radius:4px;background:#0d0a12;color:#fff;font:500 16px var(--font)}
.pass-restore button{padding:10px 16px;border:1px solid #4a4058;border-radius:4px;background:#1f1928;color:#fff;font:600 16px var(--font);cursor:pointer}
.pass-card small a{color:#b9afc8}`;

export function openPassPanel(hub: OnlineHub): void {
  if (document.querySelector('.pass-modal')) return;
  if (document.pointerLockElement) document.exitPointerLock();
  if (!document.getElementById('pass-css')) {
    const s = document.head.appendChild(document.createElement('style'));
    s.id = 'pass-css';
    s.textContent = CSS;
  }
  const root = document.createElement('div');
  root.className = 'pass-modal';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', 'Sasta Pass');
  let msg = '', busy = false;
  const draw = () => {
    const now = Date.now();
    const e = isPremiumActive(hub.doc, now) ? hub.doc! : hub.guest.entitlement;
    const state = hub.premium ? (e.premiumUntil ? `Active until ${new Date(e.premiumUntil).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}. Buying again adds to it.` : 'Active, for good.') : '';
    const btn = (id: PlanId) => `<button class="pass-buy${id === 'pass-year' ? ' best' : ''}" data-buy="${id}" ${busy ? 'disabled' : ''}><span>${PLANS[id].name.replace('Sasta Pass · ', '')}</span><span>${formatRupees(PLANS[id].amount)}</span></button>`;
    const ids = enabledPlans();
    root.innerHTML = `<div class="pass-card">
      <button class="pass-x" aria-label="Close">×</button>
      <h2>Sasta Pass</h2>
      ${state ? `<p>${state}</p>` : ''}
      <ul><li>No ads. Everything you would watch one for is free.</li><li>Pass Gold paint for every car.</li></ul>
      <h3>One payment, no subscription</h3>
      ${ids.filter((i) => PLANS[i].kind === 'pass').map(btn).join('')}
      <h3>Coins for the shop</h3>
      ${ids.filter((i) => PLANS[i].kind === 'coins').map(btn).join('')}
      <p class="pass-msg" role="status"></p>
      <h3>Already paid?</h3>
      <form class="pass-restore"><input name="id" placeholder="Payment id: pay_…" autocomplete="off" aria-label="Payment id"><button>Restore</button></form>
      <p><small>Payments are handled by Razorpay. <a href="/refunds" target="_blank">Refunds</a> · <a href="/terms" target="_blank">Terms</a></small></p>
    </div>`;
    root.querySelector('.pass-msg')!.textContent = msg;
  };
  const run = async (fn: () => Promise<string>, wait: string) => {
    if (busy) return;
    busy = true;
    msg = wait;
    draw();
    msg = await fn().catch(() => 'Something went wrong. You have not been charged.');
    busy = false;
    draw();
  };
  const close = () => {
    root.remove();
    document.removeEventListener('keydown', onKey, true);
  };
  const onKey = (e: KeyboardEvent) => {
    // typing here must not drive the car
    e.stopPropagation();
    if (e.key === 'Escape' && !busy) close();
  };
  root.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const id = t.closest<HTMLElement>('[data-buy]')?.dataset.buy as PlanId | undefined;
    if (id) void run(() => hub.buy(id), 'Opening the payment window…');
    else if (t.closest('.pass-x') || (t === root && !busy)) close();
  });
  root.addEventListener('submit', (e) => {
    e.preventDefault();
    const id = String(new FormData(e.target as HTMLFormElement).get('id') ?? '').trim();
    if (!isPaymentId(id)) {
      msg = 'A payment id looks like pay_ and some letters and numbers. It is in the email or SMS from Razorpay.';
      draw();
    } else void run(() => hub.restorePass(id), 'Checking…');
  });
  document.addEventListener('keydown', onKey, true);
  draw();
  document.body.appendChild(root);
}
