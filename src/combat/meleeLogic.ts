/**
 * Pure melee logic: configs, the attack/combo state machine, and hit detection.
 * No three.js / Rapier here so it can be unit tested (tests/melee.test.ts).
 */
export type MeleeId = 'fists' | 'knife';

export interface MeleeMove {
  name: string;
  damage: number;
  /** seconds from the button press to the moment the blow lands */
  windup: number;
  /** seconds after the blow before the next attack can start */
  recover: number;
  /** horizontal knockback speed given to the target (m/s) */
  knockback: number;
  /** upward pop given to the target on a knockback move (m/s, 0 = stays on its feet) */
  lift: number;
}

export interface MeleeConfig {
  id: MeleeId;
  name: string;
  /** reach from the attacker's centre to the target's centre (m) */
  range: number;
  /** half-angle of the hit cone in front of the attacker (rad) */
  arc: number;
  /** most targets one blow can connect with */
  maxTargets: number;
  /** after a move recovers you have this long to press again for the next move in the combo */
  comboWindow: number;
  /** combo chain; the last move is the finisher */
  moves: MeleeMove[];
}

export const MELEE: Record<MeleeId, MeleeConfig> = {
  fists: {
    id: 'fists', name: 'Fists', range: 1.6, arc: 0.95, maxTargets: 1, comboWindow: 0.45,
    moves: [
      { name: 'Jab', damage: 9, windup: 0.1, recover: 0.22, knockback: 0.8, lift: 0 },
      { name: 'Cross', damage: 12, windup: 0.12, recover: 0.26, knockback: 1.2, lift: 0 },
      { name: 'Hook', damage: 22, windup: 0.2, recover: 0.5, knockback: 6.5, lift: 2.6 },
    ],
  },
  knife: {
    id: 'knife', name: 'Knife', range: 1.9, arc: 0.85, maxTargets: 2, comboWindow: 0.4,
    moves: [
      { name: 'Slash', damage: 28, windup: 0.09, recover: 0.24, knockback: 1, lift: 0 },
      { name: 'Backslash', damage: 32, windup: 0.09, recover: 0.34, knockback: 1.6, lift: 0 },
    ],
  },
};

export const MELEE_ORDER: MeleeId[] = ['fists', 'knife'];

/** Damage taken while blocking (RMB) is scaled by this. */
export const BLOCK_SCALE = 0.3;
/** Brawling pedestrians: a punch thrown at the player. */
export const NPC_PUNCH = { damage: 7, windup: 0.32, cooldown: 1.1, range: 1.45, knockback: 2.2 } as const;

export type MeleePhase = 'idle' | 'windup' | 'recover';

export interface MeleeState {
  phase: MeleePhase;
  /** time spent in the current phase */
  timer: number;
  /** index of the move in progress (or the last one thrown) */
  move: number;
  /** time left to chain the next combo move (counts down after a recovery) */
  comboTimer: number;
  /** a press during the recovery is buffered and fires as soon as it ends */
  queued: boolean;
}

export function createMeleeState(): MeleeState {
  return { phase: 'idle', timer: 0, move: 0, comboTimer: 0, queued: false };
}

/** Reset (switching weapons, entering a car). */
export function resetMelee(s: MeleeState): void {
  s.phase = 'idle';
  s.timer = 0;
  s.move = 0;
  s.comboTimer = 0;
  s.queued = false;
}

/**
 * Attack button pressed. Starts the next move (continuing the combo if inside the combo
 * window), or buffers the press while a move is recovering. Returns true if a move started.
 */
export function pressAttack(s: MeleeState, cfg: MeleeConfig): boolean {
  if (s.phase === 'windup') return false;
  if (s.phase === 'recover') {
    s.queued = true;
    return false;
  }
  s.move = s.comboTimer > 0 ? (s.move + 1) % cfg.moves.length : 0;
  s.phase = 'windup';
  s.timer = 0;
  s.queued = false;
  return true;
}

/**
 * Advances the state by dt. Returns 'strike' on the step the current move lands (do the hit
 * test then), 'start' when a buffered press begins the next move, otherwise 'none'.
 */
export function tickMelee(s: MeleeState, cfg: MeleeConfig, dt: number): 'none' | 'strike' | 'start' {
  const mv = cfg.moves[s.move];
  if (s.phase === 'idle') {
    s.comboTimer = Math.max(0, s.comboTimer - dt);
    if (s.comboTimer === 0) s.move = 0;
    return 'none';
  }
  s.timer += dt;
  if (s.phase === 'windup') {
    if (s.timer >= mv.windup) {
      s.phase = 'recover';
      s.timer -= mv.windup;
      return 'strike';
    }
    return 'none';
  }
  // recover
  if (s.timer >= mv.recover) {
    s.phase = 'idle';
    s.timer = 0;
    s.comboTimer = cfg.comboWindow;
    if (s.queued) {
      s.queued = false;
      pressAttack(s, cfg);
      return 'start';
    }
  }
  return 'none';
}

/** 0..1 progress through the current move (windup then recovery), or -1 when idle. */
export function meleeProgress(s: MeleeState, cfg: MeleeConfig): number {
  if (s.phase === 'idle') return -1;
  const mv = cfg.moves[s.move];
  const total = mv.windup + mv.recover;
  const t = s.phase === 'windup' ? s.timer : mv.windup + s.timer;
  return Math.min(1, t / total);
}

/** Fraction of the move's duration spent winding up (where the blow lands in `meleeProgress`). */
export function strikeFraction(cfg: MeleeConfig, move: number): number {
  const mv = cfg.moves[move];
  return mv.windup / (mv.windup + mv.recover);
}

export function isFinisher(cfg: MeleeConfig, move: number): boolean {
  return move === cfg.moves.length - 1 && cfg.moves.length > 1;
}

export interface MeleeTarget {
  x: number;
  z: number;
  /** vertical offset from the attacker's feet (m); targets more than 1.3 m above/below are skipped */
  dy: number;
  /** body radius added to the reach */
  radius: number;
  alive: boolean;
}

const _dist: number[] = [];

/**
 * Which targets a blow from (ax, az) facing `yaw` (forward = (sin yaw, cos yaw)) connects
 * with: within `range` (+ target radius), inside the ±`arc` cone, closest first, at most `max`.
 * Writes target indices into `out` (cleared first) and returns it.
 */
export function meleeHits(ax: number, az: number, yaw: number, targets: ArrayLike<MeleeTarget>, range: number, arc: number, max: number, out: number[]): number[] {
  out.length = 0;
  _dist.length = 0;
  const fx = Math.sin(yaw), fz = Math.cos(yaw);
  const cosArc = Math.cos(arc);
  for (let i = 0; i < targets.length; i++) {
    const t = targets[i];
    if (!t.alive || Math.abs(t.dy) > 1.3) continue;
    const dx = t.x - ax, dz = t.z - az;
    const d = Math.hypot(dx, dz);
    if (d > range + t.radius) continue;
    // right on top of you always counts; otherwise it has to be in front
    if (d > 0.35 && (dx * fx + dz * fz) / d < cosArc) continue;
    // insertion sort by distance
    let k = out.length;
    out.push(i);
    _dist.push(d);
    while (k > 0 && _dist[k - 1] > d) {
      out[k] = out[k - 1];
      _dist[k] = _dist[k - 1];
      k--;
    }
    out[k] = i;
    _dist[k] = d;
  }
  if (out.length > max) out.length = max;
  return out;
}

/** Damage after blocking. */
export function blockedDamage(amount: number, blocking: boolean): number {
  return blocking ? amount * BLOCK_SCALE : amount;
}

/** Shared, render-readable melee animation state (owned by Combat, read by the character visual). */
export interface MeleeAnim {
  /** active melee weapon, or null when a gun is out */
  kind: MeleeId | null;
  move: number;
  /** 0..1 through the current move, -1 = not attacking */
  t: number;
  /** where in `t` the blow lands */
  strikeAt: number;
  blocking: boolean;
}
