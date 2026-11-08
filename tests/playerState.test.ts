import { describe, expect, it } from 'vitest';
import { createPlayerState, ENTER_TIME, EXIT_TIME, isInVehicle, transition } from '../src/character/PlayerState';

describe('player state machine', () => {
  it('enter -> drive -> exit -> on foot', () => {
    let s = createPlayerState();
    s = transition(s, { type: 'enterVehicle' });
    expect(s.mode).toBe('entering');
    s = transition(s, { type: 'tick', dt: ENTER_TIME / 2 });
    expect(s.mode).toBe('entering');
    expect(s.progress).toBeCloseTo(0.5);
    s = transition(s, { type: 'tick', dt: ENTER_TIME });
    expect(s.mode).toBe('driving');
    s = transition(s, { type: 'exitVehicle' });
    expect(s.mode).toBe('exiting');
    s = transition(s, { type: 'tick', dt: EXIT_TIME + 0.01 });
    expect(s.mode).toBe('onFoot');
  });

  it('ignores invalid events', () => {
    const s = createPlayerState();
    expect(transition(s, { type: 'exitVehicle' })).toBe(s);
    const d = transition(transition(s, { type: 'enterVehicle' }), { type: 'tick', dt: 5 });
    expect(transition(d, { type: 'enterVehicle' })).toBe(d);
  });

  it('dies when the vehicle explodes while driving', () => {
    let s = transition(createPlayerState(), { type: 'enterVehicle' });
    s = transition(s, { type: 'tick', dt: 5 });
    s = transition(s, { type: 'vehicleDestroyed' });
    expect(s.mode).toBe('dead');
    s = transition(s, { type: 'respawn' });
    expect(s.mode).toBe('onFoot');
  });

  it('isInVehicle', () => {
    expect(isInVehicle('driving')).toBe(true);
    expect(isInVehicle('onFoot')).toBe(false);
    expect(isInVehicle('dead')).toBe(false);
  });
});

import { transition as tr2 } from '../src/character/PlayerState';
describe('bike crash', () => {
  it('throws the rider straight back on foot (only while driving)', () => {
    expect(tr2({ mode: 'driving', timer: 0, progress: 1 }, { type: 'thrown' }).mode).toBe('onFoot');
    expect(tr2({ mode: 'onFoot', timer: 0, progress: 0 }, { type: 'thrown' }).mode).toBe('onFoot');
    expect(tr2({ mode: 'dead', timer: 0, progress: 0 }, { type: 'thrown' }).mode).toBe('dead');
  });
});
