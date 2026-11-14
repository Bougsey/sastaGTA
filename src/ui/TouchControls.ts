import type { Action, Input } from '../core/Input';
import { stickVector } from './touchLogic';

/**
 * On-screen controls for phones and tablets (created only on touch devices). Left half: a
 * floating stick (walk / steer; in a car up = throttle, down = brake). Right half: drag to look.
 * Buttons on the right: fire, aim, jump / handbrake, enter-exit, sprint, reload, next weapon;
 * small ones along the top: map, pause, dance, job.
 */
export class TouchControls {
  private root: HTMLDivElement;
  private base: HTMLDivElement;
  private knob: HTMLDivElement;
  private stickId: number | null = null;
  private stickX = 0;
  private stickY = 0;
  private lookId: number | null = null;
  private lookX = 0;
  private lookY = 0;

  static wanted(): boolean {
    try {
      return matchMedia('(pointer: coarse)').matches || (navigator.maxTouchPoints > 0 && !matchMedia('(pointer: fine)').matches);
    } catch {
      return false;
    }
  }

  constructor(private input: Input, container: HTMLElement) {
    if (!document.getElementById('tc-css')) {
      const st = document.createElement('style');
      st.id = 'tc-css';
      st.textContent = `
.tc{position:absolute;inset:0;z-index:6;touch-action:none;user-select:none;-webkit-user-select:none}
.tc-zone{position:absolute;top:0;bottom:0}
.tc-base{position:absolute;width:120px;height:120px;margin:-60px 0 0 -60px;border-radius:50%;border:2px solid rgba(255,255,255,.35);background:rgba(0,0,0,.18);display:none;pointer-events:none}
.tc-knob{position:absolute;left:50%;top:50%;width:54px;height:54px;margin:-27px 0 0 -27px;border-radius:50%;background:rgba(255,255,255,.45)}
.tc-btn{position:absolute;transform:scale(var(--tcs,1));transform-origin:center;border-radius:50%;background:rgba(10,14,20,.55);border:2px solid rgba(255,255,255,.35);color:#fff;font:700 13px/1 system-ui,sans-serif;display:grid;place-items:center;text-align:center;letter-spacing:.04em}
.tc-btn.on{transform:scale(calc(var(--tcs,1) * 0.94));background:rgba(62,240,200,.45);border-color:#3ef0c8}
.tc-btn.big{width:76px;height:76px;font-size:15px}
.tc-btn.mid{width:58px;height:58px}
.tc-btn.sm{width:44px;height:44px;font-size:11px;border-radius:10px}
.tc-rotate{position:fixed;inset:0;z-index:50;display:none;place-items:center;background:rgba(5,8,12,.92);color:#fff;font:600 20px/1.4 system-ui,sans-serif;text-align:center;padding:24px}
@media (orientation: portrait){.tc-rotate{display:grid}}`;
      document.head.appendChild(st);
    }
    this.root = document.createElement('div');
    this.root.className = 'tc';
    container.appendChild(this.root);
    const left = this.zone(0, 45);
    const right = this.zone(45, 100);
    this.base = document.createElement('div');
    this.base.className = 'tc-base';
    this.knob = document.createElement('div');
    this.knob.className = 'tc-knob';
    this.base.appendChild(this.knob);
    this.root.appendChild(this.base);
    const rot = document.createElement('div');
    rot.className = 'tc-rotate';
    rot.innerHTML = '<div><div style="font-size:54px">📱↻</div>Turn your phone sideways to play</div>';
    this.root.appendChild(rot);

    // stick
    left.addEventListener('touchstart', (e) => {
      const t = e.changedTouches[0];
      if (this.stickId !== null || !t) return;
      this.stickId = t.identifier;
      this.stickX = t.clientX;
      this.stickY = t.clientY;
      this.base.style.display = 'block';
      this.base.style.left = `${t.clientX}px`;
      this.base.style.top = `${t.clientY}px`;
      this.moveStick(t.clientX, t.clientY);
      e.preventDefault();
    }, { passive: false });
    // look
    right.addEventListener('touchstart', (e) => {
      const t = e.changedTouches[0];
      if (this.lookId !== null || !t) return;
      this.lookId = t.identifier;
      this.lookX = t.clientX;
      this.lookY = t.clientY;
      e.preventDefault();
    }, { passive: false });
    this.root.addEventListener('touchmove', (e) => {
      for (const t of Array.from(e.changedTouches)) {
        if (t.identifier === this.stickId) this.moveStick(t.clientX, t.clientY);
        else if (t.identifier === this.lookId) {
          // a touch drag moves the view a bit more than a mouse pixel would
          this.input.touchLook((t.clientX - this.lookX) * 1.6, (t.clientY - this.lookY) * 1.6);
          this.lookX = t.clientX;
          this.lookY = t.clientY;
        }
      }
      e.preventDefault();
    }, { passive: false });
    const end = (e: TouchEvent) => {
      for (const t of Array.from(e.changedTouches)) {
        if (t.identifier === this.stickId) {
          this.stickId = null;
          this.base.style.display = 'none';
          this.input.setTouchMove(0, 0);
        } else if (t.identifier === this.lookId) this.lookId = null;
      }
    };
    this.root.addEventListener('touchend', end);
    this.root.addEventListener('touchcancel', end);

    // buttons (bottom-right cluster, top row of small ones)
    this.btn('FIRE', 'fire', 'big', { right: 18, bottom: 150 }, true);
    this.btn('JUMP', 'jump', 'mid', { right: 108, bottom: 96 }, true);
    this.btn('AIM', 'aim', 'mid', { right: 108, bottom: 196 }, true);
    this.btn('ENTER', 'interact', 'mid', { right: 186, bottom: 222 });
    this.btn('RUN', 'sprint', 'mid', { right: 186, bottom: 136 }, true);
    this.btn('R', 'reload', 'sm', { right: 262, bottom: 236 });
    this.btn('⇄', 'nextWeapon', 'sm', { right: 314, bottom: 236 });
    // small ones along the top-left (the top-right is money / wanted stars)
    this.btn('☰', 'pause', 'sm', { left: 12, top: 12 });
    this.btn('MAP', 'map', 'sm', { left: 62, top: 12 });
    this.btn('💃', 'emote', 'sm', { left: 112, top: 12 });
    this.btn('JOB', 'job', 'sm', { left: 162, top: 12 });
    this.btn('📷', 'camera', 'sm', { left: 212, top: 12 });
    this.btn('TALK', 'talk', 'sm', { left: 262, top: 12 });
    this.btn('📯', 'horn', 'sm', { left: 312, top: 12 });
    this.btn('📱', 'phone', 'sm', { left: 362, top: 12 });
    this.btn('ROPE', 'grapple', 'sm', { right: 366, bottom: 236 });
  }

  private zone(from: number, to: number): HTMLDivElement {
    const z = document.createElement('div');
    z.className = 'tc-zone';
    z.style.left = `${from}%`;
    z.style.width = `${to - from}%`;
    this.root.appendChild(z);
    return z;
  }

  private moveStick(x: number, y: number): void {
    const v = stickVector(x - this.stickX, y - this.stickY, 50);
    this.knob.style.transform = `translate(${v.px}px, ${v.py}px)`;
    this.input.setTouchMove(v.x, v.y);
  }

  private btn(label: string, action: Action, size: 'big' | 'mid' | 'sm', pos: Partial<Record<'left' | 'right' | 'top' | 'bottom', number>>, hold = false): void {
    const b = document.createElement('div');
    b.className = `tc-btn ${size}`;
    b.textContent = label;
    for (const [k, v] of Object.entries(pos)) b.style[k as 'left'] = `${v}px`;
    b.addEventListener('touchstart', (e) => {
      e.preventDefault();
      e.stopPropagation();
      b.classList.add('on');
      this.input.touchDown(action);
      if (!hold) setTimeout(() => this.input.touchUp(action), 60);
    }, { passive: false });
    const up = (e: TouchEvent) => {
      e.preventDefault();
      b.classList.remove('on');
      if (hold) this.input.touchUp(action);
    };
    b.addEventListener('touchend', up);
    b.addEventListener('touchcancel', up);
    this.root.appendChild(b);
  }

  /** button size from Settings (0.7 .. 1.5) */
  setScale(k: number): void {
    this.root.style.setProperty('--tcs', String(k));
  }

  set visible(v: boolean) {
    this.root.style.display = v ? '' : 'none';
  }

  dispose(): void {
    this.input.setTouchMove(0, 0);
    this.root.remove();
  }
}
