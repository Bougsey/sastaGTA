/**
 * Pure rules for carjackings and being dragged out of your car (unit tested).
 *
 * When you pull someone out of their car they hit the ground, get up and either run (most
 * people, especially with a gun in their face) or come at you with their fists (some; brave
 * ones more often). In Sasta City a few of the fighters pull a pistol. A fighter, or a cop
 * while you're wanted, who reaches your driver's door while the car is (nearly) stopped for a
 * moment yanks you out onto the road.
 */
export type JackReaction = 'flee' | 'fight' | 'gun';

export function jackReaction(r1: number, r2: number, brave: boolean, playerGunOut: boolean, usCity: boolean): JackReaction {
  const fight = (playerGunOut ? 0.12 : 0.35) + (brave ? 0.2 : 0);
  if (r1 >= fight) return 'flee';
  return usCity && !playerGunOut && r2 < 0.2 ? 'gun' : 'fight';
}

/** seconds someone has to be at your door (car below DRAG_SPEED) before they get you out */
export const DRAG_OUT_DELAY = 1.4;
export const DRAG_SPEED = 2.5;
export const DRAG_REACH = 2.4;

/** Advance the "someone's at my door" timer; returns the new time (0 = reset). */
export function dragStep(t: number, carSpeed: number, doorDist: number, dt: number): number {
  return Math.abs(carSpeed) < DRAG_SPEED && doorDist < DRAG_REACH ? t + dt : 0;
}

/** progress through entering a car when the owner is yanked out (the door is open by then) */
export const JACK_YANK_AT = 0.42;
