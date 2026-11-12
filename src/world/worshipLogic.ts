/**
 * Pure rules for the walk-in places of worship (unit tested).
 *
 * Every temple / mosque / church / gurdwara in the Indian cities has a street entrance that
 * leads to a quiet hall with people inside. Each offers one small, respectful kindness:
 *  - temple: take prasad (a sweet: a little food); the bell rings as you enter
 *  - mosque: sit a while in the prayer hall (rest: health back)
 *  - church: light a candle (a small donation; health back)
 *  - gurdwara: langar, the free community meal (hunger full)
 * Each kindness has a cooldown so it isn't a free infinite heal. Halls are peaceful: no
 * weapons out inside, and police lose sight of you as in any interior.
 */
import type { WorshipKind } from './india/buildingGen';

export type WorshipAction = 'prasad' | 'rest' | 'candle' | 'langar';

export interface WorshipInfo {
  /** shown on entry and in the door prompt */
  name: string;
  /** the etiquette line on entry */
  note: string;
  /** the hall's kindness */
  action: WorshipAction;
  label: string;
}

export const WORSHIP: Record<WorshipKind, WorshipInfo> = {
  temple: { name: 'Mandir', note: 'Shoes off at the door. The bell rings as you come in.', action: 'prasad', label: 'Take prasad' },
  mosque: { name: 'Masjid', note: 'Shoes off, voices low. The hall is cool and quiet.', action: 'rest', label: 'Sit a while' },
  church: { name: 'Church', note: 'A hush, wooden pews and candlelight.', action: 'candle', label: 'Light a candle' },
  gurdwara: { name: 'Gurdwara', note: 'Head covered, shoes off. Langar is served to everyone, free.', action: 'langar', label: 'Eat at the langar (free)' },
};

/** seconds before the same kindness works again */
export const WORSHIP_COOLDOWN = 180;
/** price of a candle (internal dollars; ₹ in India) */
export const CANDLE_PRICE = 1;

export interface Wellbeing { health: number; maxHealth: number; hunger: number; money: number }

export type WorshipResult =
  | { ok: true; state: Wellbeing; message: string }
  | { ok: false; reason: 'cooldown' | 'money'; message: string };

/**
 * Apply a hall's kindness. `last` is when it was last used (seconds, game clock; -Infinity
 * if never), `now` the current game time.
 */
export function worshipAct(action: WorshipAction, s: Wellbeing, last: number, now: number): WorshipResult {
  if (now - last < WORSHIP_COOLDOWN) {
    const left = Math.ceil(WORSHIP_COOLDOWN - (now - last));
    return { ok: false, reason: 'cooldown', message: `Come back in a little while (${Math.ceil(left / 60)} min).` };
  }
  const st = { ...s };
  switch (action) {
    case 'prasad':
      st.hunger = Math.min(100, st.hunger + 20);
      st.health = Math.min(st.maxHealth, st.health + st.maxHealth * 0.15);
      return { ok: true, state: st, message: 'A sweet ladoo from the priest.' };
    case 'rest':
      st.health = st.maxHealth;
      return { ok: true, state: st, message: 'You sit a while. You feel calm and rested.' };
    case 'candle':
      if (st.money < CANDLE_PRICE) return { ok: false, reason: 'money', message: 'You have nothing to put in the box.' };
      st.money -= CANDLE_PRICE;
      st.health = st.maxHealth;
      return { ok: true, state: st, message: 'You light a candle. A moment of peace.' };
    case 'langar':
      st.hunger = 100;
      st.health = Math.min(st.maxHealth, st.health + st.maxHealth * 0.25);
      return { ok: true, state: st, message: 'Dal, roti and kheer, served sitting on the floor.' };
  }
}

// ------------------------------------------------------------------ hall layouts
export type Pose = 'stand' | 'floor' | 'pew';

export interface Hall {
  w: number; d: number; h: number;
  /** congregation, room-local (x across, z from the altar wall at -d/2 to the door at +d/2) */
  people: { x: number; z: number; yaw: number; pose: Pose }[];
  /** where the kindness happens (room-local) */
  spot: { x: number; z: number };
}

const rnd = (seed: number) => {
  let a = Math.floor(seed * 4294967296) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

/** Facing the altar / mihrab / palki at -z is yaw π (the rig faces +z at yaw 0). */
const FACE = Math.PI;

/** The congregation and the kindness spot for each kind of hall (deterministic). */
export function hallLayout(kind: WorshipKind, seed = 0.5): Hall {
  const r = rnd(seed);
  const people: Hall['people'] = [];
  switch (kind) {
    case 'temple': {
      // a crowd standing before the sanctum, a few sitting along the side walls
      for (let i = 0; i < 12; i++) people.push({ x: (r() - 0.5) * 9, z: -3.2 + r() * 4, yaw: FACE + (r() - 0.5) * 0.5, pose: 'stand' });
      for (let i = 0; i < 4; i++) people.push({ x: (i < 2 ? -1 : 1) * 6.3, z: -1 + (i % 2) * 3, yaw: (i < 2 ? 1 : -1) * Math.PI / 2, pose: 'floor' });
      return { w: 16, d: 14, h: 6, people, spot: { x: 0, z: -4.4 } };
    }
    case 'mosque': {
      // straight rows (saff), shoulder to shoulder, facing the mihrab wall
      for (let row = 0; row < 3; row++) for (let k = 0; k < 7; k++) {
        if (r() < 0.2) continue;
        people.push({ x: (k - 3) * 0.95, z: -4.5 + row * 1.5, yaw: FACE, pose: row === 2 ? 'stand' : 'floor' });
      }
      return { w: 18, d: 14, h: 7, people, spot: { x: 5.5, z: 3.5 } };
    }
    case 'church': {
      // seated in the pews (two banks either side of the aisle)
      for (let row = 0; row < 6; row++) for (const side of [-1, 1]) for (let k = 0; k < 3; k++) {
        if (r() < 0.45) continue;
        people.push({ x: side * (1.6 + k * 0.85), z: -3 + row * 1.4, yaw: FACE, pose: 'pew' });
      }
      return { w: 14, d: 16, h: 8, people, spot: { x: 4.8, z: -5.6 } };
    }
    case 'gurdwara': {
      // sitting on the carpet before the palki, and a langar line along one side
      for (let i = 0; i < 14; i++) people.push({ x: -5 + (r() * 7), z: -2.8 + r() * 4.5, yaw: FACE + (r() - 0.5) * 0.3, pose: 'floor' });
      for (let k = 0; k < 6; k++) people.push({ x: 6.2, z: -3.5 + k * 1.1, yaw: -Math.PI / 2, pose: 'floor' });
      return { w: 18, d: 14, h: 6, people, spot: { x: 4.6, z: 2.6 } };
    }
  }
}

/** y offset of a figure's feet for a pose (sitting figures sink into the floor / pew). */
export function poseDrop(p: Pose): number {
  return p === 'floor' ? -0.78 : p === 'pew' ? -0.42 : 0;
}
