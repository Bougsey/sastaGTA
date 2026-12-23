/**
 * Keyboard + mouse + gamepad input, mapped to abstract actions.
 * - Held actions are sampled whenever they're read.
 * - "Pressed" actions latch until a fixed step consumes them, so a tap can't fall between physics steps.
 * - Look deltas accumulate per render frame and are consumed by the camera rig.
 */
export type Action =
  | 'forward' | 'back' | 'left' | 'right'
  | 'sprint' | 'jump' | 'interact' | 'fire' | 'aim' | 'reload'
  | 'weapon0' | 'weapon1' | 'weapon2' | 'weapon3' | 'weapon4' | 'weapon5' | 'weapon6' | 'weapon7' | 'nextWeapon' | 'prevWeapon' | 'map' | 'weaponWheel' | 'handbrake' | 'horn' | 'pause' | 'debug' | 'camera' | 'photo' | 'stunt' | 'autoLand' | 'talk' | 'job' | 'ride' | 'emote' | 'phone' | 'grapple' | 'walk' | 'adOffer';

const KEYMAP: Record<string, Action> = {
  KeyW: 'forward', ArrowUp: 'forward',
  KeyS: 'back', ArrowDown: 'back',
  KeyA: 'left', ArrowLeft: 'left',
  KeyD: 'right', ArrowRight: 'right',
  ShiftLeft: 'sprint', ShiftRight: 'sprint',
  Space: 'jump',
  KeyF: 'interact', KeyE: 'interact', Enter: 'interact',
  KeyR: 'reload',
  Digit0: 'weapon0', Digit1: 'weapon1', Digit2: 'weapon2', Digit3: 'weapon3', Digit4: 'weapon4', Digit5: 'weapon5', Digit6: 'weapon6', Digit7: 'weapon7', KeyQ: 'nextWeapon',
  KeyH: 'horn',
  Escape: 'pause', KeyP: 'pause',
  F3: 'debug',
  KeyV: 'camera',
  KeyM: 'map',
  KeyY: 'adOffer',
  KeyO: 'photo',
  KeyX: 'stunt',
  // GTA-style lean back / wheelie (Ctrl+W only reaches the page in fullscreen, see Menu)
  ControlLeft: 'stunt',
  KeyL: 'autoLand',
  KeyT: 'talk',
  KeyJ: 'job',
  KeyG: 'ride',
  KeyB: 'emote',
  KeyN: 'phone',
  KeyZ: 'grapple',
  KeyC: 'walk', CapsLock: 'walk',
  Numpad5: 'stunt',
  Tab: 'weaponWheel',
};

const DEADZONE = 0.18;
const dz = (v: number) => (Math.abs(v) < DEADZONE ? 0 : (v - Math.sign(v) * DEADZONE) / (1 - DEADZONE));

export class Input {
  private held = new Set<Action>();
  private latched = new Set<Action>();
  private simulated = new Set<Action>();
  private padPrev: boolean[] = [];
  lookDX = 0;
  lookDY = 0;
  /** analog values from gamepad, merged with keyboard in the getters */
  private pad = { moveX: 0, moveY: 0, lookX: 0, lookY: 0, throttle: 0, brake: 0, fire: false, aim: false, handbrake: false, sprint: false };
  gamepadConnected = false;
  /** on-screen touch controls (ui/TouchControls): analog stick, merged like the gamepad */
  private touch = { moveX: 0, moveY: 0 };
  /** every fresh key press while input is enabled, mapped or not (the cheat-code buffer) */
  onRawKey: ((code: string) => void) | null = null;
  pointerLocked = false;
  enabled = true;

  constructor(private canvas: HTMLElement) {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    canvas.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('mousemove', this.onMouseMove);
    canvas.addEventListener('contextmenu', this.preventDefault);
    canvas.addEventListener('wheel', this.onWheel, { passive: true });
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
  }

  // ---------- queries ----------
  isHeld(a: Action): boolean {
    if (this.held.has(a) || this.simulated.has(a)) return true;
    switch (a) {
      case 'fire': return this.pad.fire;
      case 'aim': return this.pad.aim;
      case 'handbrake': return this.pad.handbrake || this.held.has('jump');
      case 'sprint': return this.pad.sprint;
      default: return false;
    }
  }

  /** Returns true once per physical press. */
  consume(a: Action): boolean {
    if (this.latched.has(a)) {
      this.latched.delete(a);
      return true;
    }
    return false;
  }

  /** Movement on foot: x = strafe right, y = forward. */
  get moveX(): number { return clamp1((this.held.has('right') || this.simulated.has('right') ? 1 : 0) - (this.held.has('left') || this.simulated.has('left') ? 1 : 0) + this.pad.moveX + this.touch.moveX); }
  get moveY(): number { return clamp1((this.held.has('forward') || this.simulated.has('forward') ? 1 : 0) - (this.held.has('back') || this.simulated.has('back') ? 1 : 0) + this.pad.moveY + this.touch.moveY); }
  get steer(): number { return this.moveX; }
  get throttle(): number { return Math.max(this.isHeld('forward') ? 1 : 0, this.pad.throttle, this.touch.moveY > 0.2 ? Math.min(1, this.touch.moveY * 1.25) : 0); }
  get brake(): number { return Math.max(this.isHeld('back') ? 1 : 0, this.pad.brake, this.touch.moveY < -0.2 ? Math.min(1, -this.touch.moveY * 1.25) : 0); }

  // ---------- touch (ui/TouchControls) ----------
  setTouchMove(x: number, y: number): void {
    this.touch.moveX = x;
    this.touch.moveY = y;
  }
  /** drag-to-look, in screen pixels (same units as mouse movement) */
  touchLook(dx: number, dy: number): void {
    if (!this.enabled) return;
    this.lookDX += dx;
    this.lookDY += dy;
  }
  touchDown(a: Action): void {
    if (!this.enabled && a !== 'pause') return;
    this.held.add(a);
    this.latched.add(a);
  }
  touchUp(a: Action): void {
    this.held.delete(a);
  }
  get padLookX(): number { return this.pad.lookX; }
  get padLookY(): number { return this.pad.lookY; }

  /** For automated playtests: hold an action for `ms` milliseconds (or until release). */
  simulate(a: Action, ms = 0): void {
    this.simulated.add(a);
    this.latched.add(a);
    if (ms > 0) setTimeout(() => this.simulated.delete(a), ms);
  }
  release(a: Action): void { this.simulated.delete(a); }

  /** Drop every pending (latched) press, e.g. after a menu that used the same keys. */
  clearLatched(): void {
    this.latched.clear();
  }

  /** Drop held keys + pending presses (e.g. when a text box takes the keyboard). */
  releaseAll(): void {
    this.held.clear();
    this.latched.clear();
    this.lookDX = this.lookDY = 0;
  }

  consumeLook(): [number, number] {
    const r: [number, number] = [this.lookDX, this.lookDY];
    this.lookDX = 0;
    this.lookDY = 0;
    return r;
  }

  requestPointerLock(): void {
    if (document.pointerLockElement !== this.canvas) {
      const p = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined;
      p?.catch?.(() => { /* user gesture required; ignore */ });
    }
  }

  // ---------- gamepad ----------
  pollGamepad(): void {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const gp = Array.from(pads).find((p) => p && p.connected) ?? null;
    this.gamepadConnected = !!gp;
    if (!gp) {
      this.pad.moveX = this.pad.moveY = this.pad.lookX = this.pad.lookY = this.pad.throttle = this.pad.brake = 0;
      this.pad.fire = this.pad.aim = this.pad.handbrake = this.pad.sprint = false;
      return;
    }
    const ax = gp.axes;
    const b = (i: number) => !!gp.buttons[i]?.pressed;
    const bv = (i: number) => gp.buttons[i]?.value ?? 0;
    this.pad.moveX = dz(ax[0] ?? 0);
    this.pad.moveY = -dz(ax[1] ?? 0);
    this.pad.lookX = dz(ax[2] ?? 0);
    this.pad.lookY = dz(ax[3] ?? 0);
    this.pad.throttle = bv(7); // RT
    this.pad.brake = bv(6); // LT
    this.pad.fire = bv(7) > 0.5;
    this.pad.aim = bv(6) > 0.5;
    this.pad.handbrake = b(2); // X
    this.pad.sprint = b(0) || b(10); // A or L3
    // Standard mapping edge-triggered buttons
    const edges: [number, Action][] = [
      [3, 'interact'], // Y
      [1, 'jump'], // B
      [5, 'reload'], // RB
      [4, 'nextWeapon'], // LB
      [9, 'pause'], // Start
      [8, 'debug'], // Select
      [11, 'camera'], // R3
    ];
    for (const [i, action] of edges) {
      const now = b(i);
      if (now && !this.padPrev[i]) this.latched.add(action);
      this.padPrev[i] = now;
    }
  }

  // ---------- DOM handlers ----------
  private onKeyDown = (e: KeyboardEvent) => {
    if (this.enabled && !e.repeat) this.onRawKey?.(e.code);
    const a = KEYMAP[e.code];
    if (!a) return;
    if (a !== 'pause' && !this.enabled) return;
    if (e.code === 'Space' || e.code.startsWith('Arrow') || e.code === 'F3' || e.code === 'Tab') e.preventDefault();
    if (!e.repeat) this.latched.add(a);
    this.held.add(a);
  };
  private onKeyUp = (e: KeyboardEvent) => {
    const a = KEYMAP[e.code];
    if (a) this.held.delete(a);
  };
  private onBlur = () => {
    this.held.clear();
  };
  private onMouseDown = (e: MouseEvent) => {
    if (!this.enabled) return;
    if (!this.pointerLocked) {
      this.requestPointerLock();
      return;
    }
    if (e.button === 0) { this.held.add('fire'); this.latched.add('fire'); }
    if (e.button === 2) this.held.add('aim');
  };
  /** mouse wheel: next / previous weapon (one step per notch, trackpad scrolls accumulate) */
  private wheelAcc = 0;
  private onWheel = (e: WheelEvent) => {
    if (!this.enabled || !this.pointerLocked) return;
    this.wheelAcc += e.deltaMode === 0 ? e.deltaY : e.deltaY * 40;
    if (Math.abs(this.wheelAcc) < 40) return;
    this.latched.add(this.wheelAcc > 0 ? 'nextWeapon' : 'prevWeapon');
    this.wheelAcc = 0;
  };
  private onMouseUp = (e: MouseEvent) => {
    if (e.button === 0) this.held.delete('fire');
    if (e.button === 2) this.held.delete('aim');
  };
  private onMouseMove = (e: MouseEvent) => {
    if (!this.pointerLocked || !this.enabled) return;
    // Chrome/Windows sometimes reports a bogus jump of hundreds of px under pointer lock (and
    // right after locking): that flicked the camera around. Drop such spikes.
    const ok = mouseDeltaOk(e.movementX, e.movementY, this.lastMouseMag, this.skipMouse > 0);
    if (this.skipMouse > 0) this.skipMouse--;
    this.lastMouseMag = Math.hypot(e.movementX, e.movementY);
    if (!ok) return;
    this.lookDX += e.movementX;
    this.lookDY += e.movementY;
  };
  private lastMouseMag = 0;
  private skipMouse = 0;
  private onPointerLockChange = () => {
    this.pointerLocked = document.pointerLockElement === this.canvas;
    this.skipMouse = 2; // the first events after (re)locking carry the jump to the lock point
    this.lastMouseMag = 0;
    if (!this.pointerLocked) {
      this.held.delete('fire');
      this.held.delete('aim');
    }
  };
  private preventDefault = (e: Event) => e.preventDefault();

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    this.canvas.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mouseup', this.onMouseUp);
    window.removeEventListener('mousemove', this.onMouseMove);
    this.canvas.removeEventListener('contextmenu', this.preventDefault);
    this.canvas.removeEventListener('wheel', this.onWheel);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
  }
}

function clamp1(v: number): number {
  return v > 1 ? 1 : v < -1 ? -1 : v;
}

/**
 * Is a pointer-lock mouse delta real? Rejects the spikes some browsers emit (a sudden jump of
 * hundreds of px out of slow movement), and anything big in the first events after locking.
 */
export function mouseDeltaOk(dx: number, dy: number, lastMag: number, justLocked: boolean): boolean {
  const mag = Math.hypot(dx, dy);
  if (justLocked) return mag < 60;
  if (mag > 400) return false;
  return !(mag > 180 && mag > lastMag * 6 + 40);
}
