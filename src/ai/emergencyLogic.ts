/**
 * Pure emergency-services dispatch (unit tested). Things that happen in the city become
 * incidents (a fire for burning/exploded cars, a medical call for people down); nearby
 * incidents of the same kind merge. After a short response delay a unit is sent to the
 * oldest open incident of its kind (one fire truck and one ambulance at a time).
 */

export type ServiceKind = 'fire' | 'medical';

export interface Incident {
  id: number;
  kind: ServiceKind;
  x: number;
  z: number;
  /** game time it was reported */
  t: number;
  /** a unit has been sent */
  assigned: boolean;
}

export interface Dispatch {
  incidents: Incident[];
  nextId: number;
}

/** incidents of one kind this close together are one call (m) */
export const MERGE_RADIUS = 40;
/** seconds before anyone shows up */
export const RESPONSE_DELAY = 6;
/** unanswered calls are dropped after this long (s) */
export const INCIDENT_TTL = 120;
/** config ids of the unit for each service */
export const SERVICE_VEHICLE: Record<ServiceKind, string> = { fire: 'firetruck', medical: 'ambulance' };

export function createDispatch(): Dispatch {
  return { incidents: [], nextId: 1 };
}

/** Reports something; returns the incident it was filed under (new or merged). */
export function report(d: Dispatch, kind: ServiceKind, x: number, z: number, t: number): Incident {
  for (const i of d.incidents) {
    if (i.kind === kind && !i.assigned && Math.hypot(i.x - x, i.z - z) < MERGE_RADIUS) return i;
  }
  const inc: Incident = { id: d.nextId++, kind, x, z, t, assigned: false };
  d.incidents.push(inc);
  return inc;
}

/**
 * The incident a newly free unit of `kind` should take now, or null: the oldest open one of
 * that kind that has waited out the response delay. Drops stale calls as a side effect.
 */
export function nextIncident(d: Dispatch, kind: ServiceKind, now: number): Incident | null {
  d.incidents = d.incidents.filter((i) => i.assigned || now - i.t < INCIDENT_TTL);
  let best: Incident | null = null;
  for (const i of d.incidents) {
    if (i.kind !== kind || i.assigned || now - i.t < RESPONSE_DELAY) continue;
    if (!best || i.t < best.t) best = i;
  }
  return best;
}

/** The unit is done (or gave up): the call is closed. */
export function closeIncident(d: Dispatch, id: number): void {
  d.incidents = d.incidents.filter((i) => i.id !== id);
}

/** Medics patch up a hurt player standing close to a working ambulance. */
export function medicHeal(health: number, max: number, dist: number): number {
  if (dist > 6 || health >= max * 0.6) return health;
  return Math.max(health, max * 0.85);
}
