/**
 * Pure airport-terminal rules (unit tested in tests/terminal.test.ts): the walk-through
 * flow check-in desk → passport control → departure gate → boarding stairs.
 *
 * - The check-in desk sells a ticket (cash) even without a visa: the visa is checked at
 *   passport control, which refuses you without valid papers (travelLogic.canBoard).
 * - Clearing passport control opens its barrier and lets you board at the stairs.
 * - Forcing the barrier, or sneaking airside / to the stairs without clearance, is a
 *   security breach: wanted stars and the departure gate closes (lockdown) for a while.
 */
import { canBoard, ticketPrice, type BoardResult, type TravelMode, type TravelState } from './travelLogic';
import type { CityId } from './theme';

export interface Ticket {
  to: CityId;
  mode: TravelMode;
}

export interface TerminalState {
  ticket: Ticket | null;
  /** passed passport control with this ticket */
  cleared: boolean;
  /** departures closed until this time (s, game time); 0 = open */
  lockdownUntil: number;
  /** passport control refused you once: the next F forces the barrier */
  refused: boolean;
}

/** seconds the departure gate stays closed after a breach */
export const LOCKDOWN_SECONDS = 150;
/** heat multiplier for a breach (copAssault × this ≈ two stars) */
export const BREACH_HEAT = 2.1;

export function createTerminal(): TerminalState {
  return { ticket: null, cleared: false, lockdownUntil: 0, refused: false };
}

export function inLockdown(s: TerminalState, now: number): boolean {
  return now < s.lockdownUntil;
}

export type CheckInResult = 'ok' | 'broke' | 'wanted' | 'sameCity' | 'noRoute' | 'illegal' | 'hasTicket';

/**
 * Buy a ticket at the desk. Visa problems don't stop the sale (passport control checks
 * them); being wanted, having no papers here, or no cash does. Returns the price paid.
 */
export function checkIn(s: TerminalState, t: TravelState, from: CityId, to: CityId, stars: number, money: number): { result: CheckInResult; cost: number } {
  if (s.ticket && s.ticket.to === to) return { result: 'hasTicket', cost: 0 };
  const r = canBoard(t, { from, to, mode: 'flight', stars, money });
  if (r === 'ok' || r === 'noVisa' || r === 'visaExpired') {
    // (canBoard reports the visa before the cash: check the cash here)
    if (money < ticketPrice(from, to, 'flight')) return { result: 'broke', cost: 0 };
    s.ticket = { to, mode: 'flight' };
    s.cleared = false;
    s.refused = false;
    return { result: 'ok', cost: ticketPrice(from, to, 'flight') };
  }
  return { result: r as CheckInResult, cost: 0 };
}

export type SecurityResult = 'ok' | 'noTicket' | 'lockdown' | 'wanted' | 'illegal' | 'noVisa' | 'visaExpired';

/** Passport control: ticket, not wanted, papers in order (the ticket is already paid). */
export function securityCheck(s: TerminalState, t: TravelState, from: CityId, stars: number, now: number): SecurityResult {
  if (inLockdown(s, now)) return 'lockdown';
  if (!s.ticket) return 'noTicket';
  const r: BoardResult = canBoard(t, { from, to: s.ticket.to, mode: s.ticket.mode, stars, money: Infinity });
  if (r === 'ok') return 'ok';
  if (r === 'wanted' || r === 'illegal' || r === 'noVisa' || r === 'visaExpired') return r;
  // sameCity / noRoute / broke can't happen with a desk-issued ticket
  return 'noTicket';
}

/** Try passport control: clears you on 'ok', remembers a refusal (next F = force). */
export function passSecurity(s: TerminalState, t: TravelState, from: CityId, stars: number, now: number): SecurityResult {
  const r = securityCheck(s, t, from, stars, now);
  s.cleared = r === 'ok';
  s.refused = r !== 'ok' && r !== 'lockdown';
  return r;
}

/** A breach (forced barrier or sneaking airside): clearance gone, departures closed. */
export function breach(s: TerminalState, now: number): void {
  s.cleared = false;
  s.refused = false;
  s.lockdownUntil = now + LOCKDOWN_SECONDS;
}

export type BoardingResult = 'ok' | 'noTicket' | 'notCleared' | 'lockdown' | 'wanted';

/** At the boarding stairs. */
export function boardingCheck(s: TerminalState, stars: number, now: number): BoardingResult {
  if (inLockdown(s, now)) return 'lockdown';
  if (!s.ticket) return 'noTicket';
  if (!s.cleared) return 'notCleared';
  if (stars > 0) return 'wanted';
  return 'ok';
}

/** Board: the ticket is used up. Returns it (null if boarding isn't allowed). */
export function board(s: TerminalState, stars: number, now: number): Ticket | null {
  if (boardingCheck(s, stars, now) !== 'ok') return null;
  const t = s.ticket;
  s.ticket = null;
  s.cleared = false;
  return t;
}

/** Walking airside without clearance is sneaking (only counts once per lockdown). */
export function isSneaking(s: TerminalState, airside: boolean, now: number): boolean {
  return airside && !s.cleared && !inLockdown(s, now);
}

export const SECURITY_MESSAGES: Record<Exclude<SecurityResult, 'ok'>, string> = {
  noTicket: 'Passport control: no boarding pass. Buy a ticket at the check-in desk',
  lockdown: 'Passport control: departures closed (security alert). Come back later',
  wanted: 'Passport control: you are wanted. Lose the cops first',
  illegal: 'Passport control: no entry stamp in your passport!',
  noVisa: 'Passport control: no visa for your destination. The consulate counter is behind you',
  visaExpired: 'Passport control: your visa has expired. Renew it at the consulate counter',
};

export const BOARDING_MESSAGES: Record<Exclude<BoardingResult, 'ok'>, string> = {
  noTicket: 'Cabin crew: boarding pass, please. (Check-in desk in the terminal)',
  notCleared: 'Cabin crew: go through passport control first',
  lockdown: 'Gate closed: security alert',
  wanted: 'Cabin crew: police are looking for you. No boarding',
};
