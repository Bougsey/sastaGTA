import * as THREE from 'three';
import type { GameContext } from '../core/GameContext';
import { leashCamera, nextFilter, photoFileName, PHOTO_FILTERS, zoomFov } from './photoLogic';

const _dir = new THREE.Vector3();
const _t = new THREE.Vector3();
const _f = new THREE.Vector3();
const _r = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

/**
 * Photo mode (O): freezes the game, hides the HUD and hands you a free camera on a leash
 * around the player. WASD move, mouse look, Q/E down/up, Shift faster, wheel zoom,
 * F filter, [ ] time of day, H hide this panel, Space / Enter save a PNG, O / Esc leave.
 * Filters are CSS filters on the canvas (free), baked into the saved file.
 */
export class PhotoMode {
  open = false;
  private root: HTMLDivElement;
  private panel: HTMLDivElement;
  private vignette: HTMLDivElement;
  private flash: HTMLDivElement;
  private filterLabel: HTMLElement;
  private filter = 0;
  private keys = new Set<string>();
  private pos = new THREE.Vector3();
  private yaw = 0;
  private pitch = 0;
  private fov0 = 60;
  private fov = 60;
  private roll = 0;
  private wantShot = false;
  private savedTime = 0;

  constructor(private ctx: GameContext, container: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'photomode';
    this.root.innerHTML = `
      <div class="pm-vignette"></div>
      <div class="pm-flash"></div>
      <div class="pm-panel">
        <h3>Photo mode</h3>
        <div class="pm-filter">Filter: <b></b></div>
        <ul>
          <li><kbd>WASD</kbd> move &middot; <kbd>Q</kbd>/<kbd>E</kbd> down / up &middot; <kbd>Shift</kbd> fast</li>
          <li><kbd>Mouse</kbd> look &middot; <kbd>Wheel</kbd> zoom &middot; <kbd>Z</kbd>/<kbd>X</kbd> tilt</li>
          <li><kbd>F</kbd> filter &middot; <kbd>[</kbd> <kbd>]</kbd> time of day</li>
          <li><kbd>Space</kbd> save photo &middot; <kbd>H</kbd> hide this &middot; <kbd>O</kbd>/<kbd>Esc</kbd> exit</li>
        </ul>
      </div>`;
    container.appendChild(this.root);
    this.panel = this.root.querySelector('.pm-panel')!;
    this.vignette = this.root.querySelector('.pm-vignette')!;
    this.flash = this.root.querySelector('.pm-flash')!;
    this.filterLabel = this.root.querySelector('.pm-filter b')!;
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('wheel', this.onWheel, { passive: true });
  }

  private onKeyDown = (e: KeyboardEvent) => {
    if (!this.open) return;
    this.keys.add(e.code);
    if (e.repeat) return;
    if (e.code === 'KeyF') this.setFilter(nextFilter(this.filter, e.shiftKey ? -1 : 1));
    if (e.code === 'KeyH') this.panel.classList.toggle('hide');
    if (e.code === 'Space' || e.code === 'Enter') {
      e.preventDefault();
      this.wantShot = true;
    }
    if (e.code === 'BracketLeft' || e.code === 'BracketRight') {
      const env = this.ctx.env;
      env.timeOfDay = (env.timeOfDay + (e.code === 'BracketLeft' ? -0.5 : 0.5) + 24) % 24;
    }
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private onWheel = (e: WheelEvent) => {
    if (!this.open) return;
    this.fov = zoomFov(this.fov, Math.sign(e.deltaY));
  };

  toggle(): void {
    this.setOpen(!this.open);
  }

  setOpen(o: boolean): void {
    if (o === this.open) return;
    const ctx = this.ctx;
    const cam = ctx.camera;
    this.open = o;
    this.root.classList.toggle('show', o);
    ctx.hud.setHidden(o);
    document.body.classList.toggle('photo-mode', o);
    this.keys.clear();
    if (o) {
      this.pos.copy(cam.position);
      cam.getWorldDirection(_dir);
      this.yaw = Math.atan2(_dir.x, _dir.z);
      this.pitch = Math.asin(THREE.MathUtils.clamp(_dir.y, -1, 1));
      this.roll = 0;
      this.fov0 = this.fov = cam.fov;
      this.savedTime = ctx.env.timeOfDay;
      this.setFilter(0);
      ctx.input.consumeLook();
    } else {
      cam.fov = this.fov0;
      cam.updateProjectionMatrix();
      ctx.renderer.domElement.style.filter = '';
      this.vignette.style.opacity = '0';
      // nothing pressed in photo mode (wheel = weapon switch, F = enter car...) leaks into the game
      ctx.input.clearLatched();
    }
  }

  private setFilter(i: number): void {
    this.filter = i;
    const f = PHOTO_FILTERS[i];
    this.ctx.renderer.domElement.style.filter = f.css === 'none' ? '' : f.css;
    this.vignette.style.opacity = String(f.vignette);
    this.filterLabel.textContent = `${f.name} (${i + 1}/${PHOTO_FILTERS.length})`;
  }

  /** Per frame while open (real dt; the game is frozen). Drives the camera. */
  update(dt: number): void {
    if (!this.open) return;
    const ctx = this.ctx;
    const [lx, ly] = ctx.input.consumeLook();
    const sens = 0.0022 * ctx.settings.mouseSensitivity;
    this.yaw -= lx * sens;
    this.pitch = THREE.MathUtils.clamp(this.pitch - ly * sens, -1.5, 1.5);
    const k = this.keys;
    if (k.has('KeyZ')) this.roll += dt * 0.6;
    if (k.has('KeyX')) this.roll -= dt * 0.6;
    const speed = (k.has('ShiftLeft') || k.has('ShiftRight') ? 16 : 5) * dt;
    _f.set(Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), Math.cos(this.yaw) * Math.cos(this.pitch));
    _r.crossVectors(_f, UP).normalize();
    const fwd = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    const side = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    const up = (k.has('KeyE') ? 1 : 0) - (k.has('KeyQ') ? 1 : 0);
    this.pos.addScaledVector(_f, fwd * speed).addScaledVector(_r, side * speed);
    this.pos.y += up * speed;
    const a = ctx.player.position;
    leashCamera(this.pos, a.x, a.y + 1, a.z);
    const cam = ctx.camera;
    cam.position.copy(this.pos);
    cam.lookAt(_t.copy(this.pos).add(_f));
    cam.rotateZ(this.roll);
    if (cam.fov !== this.fov) {
      cam.fov = this.fov;
      cam.updateProjectionMatrix();
    }
  }

  /** Right after the frame is drawn (the canvas still holds it): save a requested shot. */
  afterRender(canvas: HTMLCanvasElement): void {
    if (!this.wantShot) return;
    this.wantShot = false;
    const f = PHOTO_FILTERS[this.filter];
    const out = document.createElement('canvas');
    out.width = canvas.width;
    out.height = canvas.height;
    const g = out.getContext('2d')!;
    if (f.css !== 'none') g.filter = f.css;
    g.drawImage(canvas, 0, 0);
    g.filter = 'none';
    if (f.vignette > 0) {
      const w = out.width, h = out.height;
      const grd = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.hypot(w, h) * 0.55);
      grd.addColorStop(0, 'rgba(0,0,0,0)');
      grd.addColorStop(1, `rgba(0,0,0,${0.8 * f.vignette})`);
      g.fillStyle = grd;
      g.fillRect(0, 0, w, h);
    }
    // small watermark
    const s = Math.max(12, Math.round(out.height * 0.018));
    g.font = `700 ${s}px Rajdhani, system-ui, sans-serif`;
    g.textAlign = 'right';
    g.fillStyle = 'rgba(255,255,255,0.55)';
    g.fillText('SASTA CITY', out.width - s, out.height - s);
    // synchronous encode (toBlob's callback can stall in background tabs); one photo is fine
    const link = document.createElement('a');
    link.href = out.toDataURL('image/png');
    link.download = photoFileName(new Date());
    link.click();
    this.flash.classList.remove('go');
    void this.flash.offsetWidth; // restart the CSS animation
    this.flash.classList.add('go');
    this.ctx.audio.click();
  }

  /** Time of day changed in photo mode is put back on exit unless you want to keep it. */
  get changedTime(): boolean {
    return this.ctx.env.timeOfDay !== this.savedTime;
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('wheel', this.onWheel);
    this.root.remove();
  }
}
