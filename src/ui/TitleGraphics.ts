/**
 * Title-screen graphics picker (lazy chunk): choose the preset and the main advanced options
 * before the city loads. Shows what the browser reports about the device and the preset we'd
 * pick for it. Saves to the same settings the pause menu edits.
 */
import { deviceLabel, effectiveProfile, loadSettings, resolveQuality, saveSettings, type Settings } from '../core/Settings';
import { detectQuality, probeDevice } from '../core/deviceProbe';

const CSS = `
.tg-modal{position:fixed;inset:0;z-index:40;display:grid;place-items:center;background:rgba(0,0,0,.62)}
.tg-card{scrollbar-color:rgba(255,255,255,.25) transparent;scrollbar-width:thin;width:min(460px,calc(100vw - 32px));max-height:calc(100vh - 32px);overflow:auto;background:var(--panel,#0b0f15);border:1px solid rgba(255,255,255,.12);border-radius:14px;padding:22px;position:relative;color:var(--text,#fff)}
.tg-card h2{margin:0 0 4px;letter-spacing:.08em;text-transform:uppercase}
.tg-dev{color:var(--muted,#9aa);font-size:13px;margin:0 0 14px}
.tg-presets{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-bottom:14px}
.tg-presets button{padding:10px 4px;border-radius:8px;border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.05);color:inherit;font:inherit;font-weight:700;cursor:pointer}
.tg-presets button.on{border-color:var(--accent,#3ef0c8);color:var(--accent,#3ef0c8);background:rgba(62,240,200,.08)}
.tg-presets small{display:block;font-weight:400;font-size:11px;color:var(--muted,#9aa)}
.tg-card label{display:flex;justify-content:space-between;align-items:center;gap:10px;margin:8px 0;font-size:15px}
.tg-card input[type=range]{width:55%}
.tg-card select{background:rgba(255,255,255,.06);color:inherit;border:1px solid rgba(255,255,255,.2);border-radius:6px;padding:5px;font:inherit}
.tg-sum{color:var(--muted,#9aa);font-size:13px;margin-top:10px}
.tg-close{position:absolute;top:10px;right:12px;background:none;border:0;color:inherit;font-size:24px;cursor:pointer}
`;

export function openTitleGraphics(): void {
  if (document.querySelector('.tg-modal')) return;
  if (!document.getElementById('tg-css')) {
    const st = document.createElement('style');
    st.id = 'tg-css';
    st.textContent = CSS;
    document.head.appendChild(st);
  }
  const dev = probeDevice();
  const rec = detectQuality(dev);
  const s: Settings = loadSettings();
  const modal = document.createElement('div');
  modal.className = 'tg-modal';
  modal.innerHTML = `<div class="tg-card"><button class="tg-close" aria-label="Close">×</button>
    <h2>Graphics</h2>
    <p class="tg-dev">${deviceLabel(navigator.userAgent, dev.gpu, dev.cores).replace(/[<>&]/g, '')} · we recommend <b>${rec}</b></p>
    <div class="tg-presets">${(['auto', 'low', 'medium', 'high'] as const).map((m) => `<button data-q="${m}">${m === 'auto' ? 'Auto' : m[0].toUpperCase() + m.slice(1)}<small>${m === 'auto' ? `→ ${rec}` : m === 'low' ? 'fastest' : m === 'high' ? 'prettiest' : 'balanced'}</small></button>`).join('')}</div>
    <form>
      <label>Render resolution <span data-o="rs"></span><input type="range" name="renderScale" min="0.5" max="1.5" step="0.05"></label>
      <label>People &amp; traffic <span data-o="cr"></span><input type="range" name="crowd" min="0.5" max="1.5" step="0.1"></label>
      <label>View distance <span data-o="vd"></span><input type="range" name="viewDistance" min="0.7" max="1.6" step="0.1"></label>
      <label>Shadows <select name="shadowsMode"><option value="auto">Preset</option><option value="on">On</option><option value="off">Off</option></select></label>
      <label>Glow / bloom <select name="bloomMode"><option value="auto">Preset</option><option value="on">On</option><option value="off">Off</option></select></label>
      <label>FPS limit <select name="fpsCap"><option value="0">Match display</option><option value="60">60</option><option value="30">30 (saves battery)</option></select></label>
      <label>Dynamic resolution <input type="checkbox" name="dynamicResolution"></label>
    </form>
    <p class="tg-sum"></p></div>`;
  document.body.appendChild(modal);
  const form = modal.querySelector('form')!;
  const q = (n: string) => form.elements.namedItem(n) as HTMLInputElement | HTMLSelectElement;
  q('renderScale').value = String(s.renderScale);
  q('crowd').value = String(s.crowd);
  q('viewDistance').value = String(s.viewDistance);
  q('shadowsMode').value = s.shadowsMode;
  q('bloomMode').value = s.bloomMode;
  q('fpsCap').value = String(s.fpsCap);
  (q('dynamicResolution') as HTMLInputElement).checked = s.dynamicResolution;

  const paint = () => {
    modal.querySelectorAll<HTMLButtonElement>('[data-q]').forEach((b) => b.classList.toggle('on', b.dataset.q === s.qualityMode));
    modal.querySelector('[data-o="rs"]')!.textContent = `${Math.round(s.renderScale * 100)}%`;
    modal.querySelector('[data-o="cr"]')!.textContent = `${Math.round(s.crowd * 100)}%`;
    modal.querySelector('[data-o="vd"]')!.textContent = `${Math.round(s.viewDistance * 100)}%`;
    const eff = effectiveProfile(resolveQuality({ ...s }, rec));
    modal.querySelector('.tg-sum')!.textContent = `Shadows ${eff.shadows ? 'on' : 'off'} · bloom ${eff.bloom ? 'on' : 'off'} · up to ${eff.pedCount} people, ${eff.trafficCount} cars · ${eff.drawDistance} m view`;
  };
  const commit = () => {
    saveSettings(s);
    paint();
  };
  modal.querySelectorAll<HTMLButtonElement>('[data-q]').forEach((b) => {
    b.onclick = () => {
      s.qualityMode = b.dataset.q as Settings['qualityMode'];
      commit();
    };
  });
  form.addEventListener('input', () => {
    s.renderScale = Number(q('renderScale').value);
    s.crowd = Number(q('crowd').value);
    s.viewDistance = Number(q('viewDistance').value);
    s.shadowsMode = q('shadowsMode').value as Settings['shadowsMode'];
    s.bloomMode = q('bloomMode').value as Settings['bloomMode'];
    const cap = Number(q('fpsCap').value);
    s.fpsCap = cap === 30 || cap === 60 ? cap : 0;
    s.dynamicResolution = (q('dynamicResolution') as HTMLInputElement).checked;
    commit();
  });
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
    if (e.target === modal || (e.target as HTMLElement).closest('.tg-close')) close();
  });
  paint();
}
