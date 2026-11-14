/**
 * The in-game phone (N): three contacts you can call for a fee (pure rules, unit tested).
 * Mechanic fixes the car you're sitting in, the lawyer talks one wanted star away (up to 3),
 * the doctor patches you up. Prices are internal dollars.
 */
import { CHUTE_PRICE, courierItem, ROPE_PRICE } from '../character/gearLogic';

export type ContactId = 'mechanic' | 'lawyer' | 'doctor' | 'courier';

export const CONTACTS: { id: ContactId; name: string; icon: string }[] = [
  { id: 'mechanic', name: 'Mechanic', icon: '🔧' },
  { id: 'lawyer', name: 'Lawyer', icon: '⚖️' },
  { id: 'doctor', name: 'Doctor', icon: '🩺' },
  { id: 'courier', name: 'Courier (gear)', icon: '📦' },
];

export const PHONE_COOLDOWN: Record<ContactId, number> = { mechanic: 45, lawyer: 120, doctor: 60, courier: 30 };
export const MAX_LAWYER_STARS = 3;

export interface PhoneSituation {
  inVehicle: boolean;
  /** 0 (mint) .. 1 (wreck) */
  carDamage: number;
  flat: boolean;
  speed: number;
  stars: number;
  /** 0..1 of health missing */
  hurt: number;
  money: number;
  /** seconds left before this contact picks up again */
  cooldown: number;
  hasChute?: boolean;
  hasRope?: boolean;
}

export interface Quote {
  ok: boolean;
  price: number;
  why: string;
}

export function quote(id: ContactId, s: PhoneSituation): Quote {
  let price = 0;
  let why = '';
  if (id === 'mechanic') {
    price = Math.round(20 + 80 * s.carDamage + (s.flat ? 15 : 0));
    if (!s.inVehicle) why = 'Sit in the car';
    else if (s.carDamage < 0.02 && !s.flat) why = 'Nothing to fix';
    else if (s.stars > 0) why = 'Lose the cops first';
    else if (Math.abs(s.speed) > 4) why = 'Stop the car';
  } else if (id === 'lawyer') {
    price = 60 * s.stars * s.stars;
    if (s.stars <= 0) why = 'Not wanted';
    else if (s.stars > MAX_LAWYER_STARS) why = 'Too hot to handle';
  } else if (id === 'courier') {
    const item = courierItem(!!s.hasChute, !!s.hasRope);
    price = item === 'chute' ? CHUTE_PRICE + 30 : ROPE_PRICE + 50;
    if (!item) why = 'You have all the gear';
    else if (s.stars > 0) why = 'Lose the cops first';
  } else {
    price = Math.round(10 + 60 * s.hurt);
    if (s.hurt < 0.02) why = 'You are fine';
    else if (s.stars > 1) why = 'Lose the cops first';
  }
  if (!why && s.cooldown > 0) why = `Busy (${Math.ceil(s.cooldown)} s)`;
  if (!why && s.money < price) why = 'Not enough money';
  return { ok: !why, price, why };
}
