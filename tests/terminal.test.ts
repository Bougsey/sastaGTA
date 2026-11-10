import { describe, expect, it } from 'vitest';
import { board, boardingCheck, breach, checkIn, createTerminal, inLockdown, isSneaking, LOCKDOWN_SECONDS, passSecurity, securityCheck } from '../src/world/terminalLogic';
import { createTravel, FLIGHT_INTERNATIONAL, grantAllVisas } from '../src/world/travelLogic';
import { airportLayout, inAirside, inHall } from '../src/world/airportLogic';

describe('walk-through terminal: check-in → passport control → boarding', () => {
  it('the desk sells a ticket without a visa, passport control refuses it, a visa lets you through', () => {
    const s = createTerminal();
    const t = createTravel('usa');
    const r = checkIn(s, t, 'sasta', 'mumbai', 0, 1000);
    expect(r).toEqual({ result: 'ok', cost: FLIGHT_INTERNATIONAL });
    expect(s.ticket?.to).toBe('mumbai');
    expect(passSecurity(s, t, 'sasta', 0, 0)).toBe('noVisa');
    expect(s.cleared).toBe(false);
    expect(s.refused).toBe(true);
    expect(boardingCheck(s, 0, 0)).toBe('notCleared');
    grantAllVisas(t);
    expect(passSecurity(s, t, 'sasta', 0, 0)).toBe('ok');
    expect(s.cleared).toBe(true);
    expect(s.refused).toBe(false);
    expect(boardingCheck(s, 0, 0)).toBe('ok');
    expect(board(s, 0, 0)).toEqual({ to: 'mumbai', mode: 'flight' });
    // the ticket is used up
    expect(s.ticket).toBeNull();
    expect(boardingCheck(s, 0, 0)).toBe('noTicket');
  });

  it('the desk refuses wanted players, broke players and a ticket you already hold', () => {
    const t = createTravel('usa');
    expect(checkIn(createTerminal(), t, 'sasta', 'mumbai', 2, 9999).result).toBe('wanted');
    expect(checkIn(createTerminal(), t, 'sasta', 'mumbai', 0, 10).result).toBe('broke');
    const s = createTerminal();
    checkIn(s, t, 'sasta', 'mumbai', 0, 9999);
    expect(checkIn(s, t, 'sasta', 'mumbai', 0, 9999)).toEqual({ result: 'hasTicket', cost: 0 });
  });

  it('passport control needs a ticket and no stars; domestic flights need no visa', () => {
    const t = createTravel('india');
    const s = createTerminal();
    expect(securityCheck(s, t, 'mumbai', 0, 0)).toBe('noTicket');
    checkIn(s, t, 'mumbai', 'bengaluru', 0, 9999);
    expect(securityCheck(s, t, 'mumbai', 1, 0)).toBe('wanted');
    expect(securityCheck(s, t, 'mumbai', 0, 0)).toBe('ok');
  });

  it('a breach (forcing the barrier / sneaking) closes departures for a while', () => {
    const s = createTerminal();
    const t = createTravel('usa');
    grantAllVisas(t);
    checkIn(s, t, 'sasta', 'mumbai', 0, 9999);
    passSecurity(s, t, 'sasta', 0, 10);
    breach(s, 10);
    expect(s.cleared).toBe(false);
    expect(inLockdown(s, 10 + LOCKDOWN_SECONDS - 1)).toBe(true);
    expect(securityCheck(s, t, 'sasta', 0, 20)).toBe('lockdown');
    expect(boardingCheck(s, 0, 20)).toBe('lockdown');
    expect(board(s, 0, 20)).toBeNull();
    // once it's over, the same ticket works again
    const later = 10 + LOCKDOWN_SECONDS + 1;
    expect(inLockdown(s, later)).toBe(false);
    expect(passSecurity(s, t, 'sasta', 0, later)).toBe('ok');
  });

  it('sneaking = airside without clearance (not again during a lockdown)', () => {
    const s = createTerminal();
    expect(isSneaking(s, true, 0)).toBe(true);
    expect(isSneaking(s, false, 0)).toBe(false);
    breach(s, 0);
    expect(isSneaking(s, true, 5)).toBe(false);
    s.cleared = true;
    expect(isSneaking(s, true, LOCKDOWN_SECONDS + 1)).toBe(false);
  });

  it('airside zones: the hall past passport control and the boarding stairs', () => {
    const A = airportLayout({ half: 436 });
    expect(inAirside(A, A.checkIn.x, A.checkIn.z)).toBe(false);
    expect(inAirside(A, A.arrival.x, A.arrival.z)).toBe(false);
    expect(inAirside(A, A.security.x + 2, A.security.z)).toBe(true);
    expect(inAirside(A, A.stairs.x, A.stairs.z)).toBe(true);
    expect(inHall(A, A.checkIn.x, A.checkIn.z)).toBe(true);
    // the forecourt and the ring road are public
    expect(inAirside(A, A.canopyX, A.entrance.z)).toBe(false);
    expect(inAirside(A, A.entrance.x - 3, A.entrance.z)).toBe(false);
  });
});
