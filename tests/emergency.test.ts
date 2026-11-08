import { describe, expect, it } from 'vitest';
import {
  closeIncident, createDispatch, INCIDENT_TTL, medicHeal, MERGE_RADIUS, nextIncident, report, RESPONSE_DELAY, SERVICE_VEHICLE,
} from '../src/ai/emergencyLogic';
import { VEHICLE_CONFIGS } from '../src/vehicles/configs';

describe('emergency dispatch', () => {
  it('merges nearby calls of the same kind only', () => {
    const d = createDispatch();
    const a = report(d, 'fire', 0, 0, 0);
    expect(report(d, 'fire', MERGE_RADIUS - 1, 0, 1)).toBe(a);
    expect(report(d, 'medical', 0, 0, 1)).not.toBe(a);
    expect(report(d, 'fire', MERGE_RADIUS + 5, 0, 1)).not.toBe(a);
    expect(d.incidents.length).toBe(3);
  });

  it('waits out the response delay, then sends to the oldest call', () => {
    const d = createDispatch();
    const old = report(d, 'medical', 0, 0, 0);
    report(d, 'medical', 300, 0, 2);
    expect(nextIncident(d, 'medical', RESPONSE_DELAY - 1)).toBeNull();
    expect(nextIncident(d, 'medical', RESPONSE_DELAY + 3)).toBe(old);
    expect(nextIncident(d, 'fire', RESPONSE_DELAY + 3)).toBeNull();
    old.assigned = true;
    expect(nextIncident(d, 'medical', RESPONSE_DELAY + 3)!.x).toBe(300);
    closeIncident(d, old.id);
    expect(d.incidents.find((i) => i.id === old.id)).toBeUndefined();
  });

  it('drops calls nobody answered for too long', () => {
    const d = createDispatch();
    report(d, 'fire', 0, 0, 0);
    expect(nextIncident(d, 'fire', INCIDENT_TTL + 1)).toBeNull();
    expect(d.incidents.length).toBe(0);
  });

  it('medics only help a hurt player who is right there', () => {
    expect(medicHeal(30, 100, 4)).toBe(85);
    expect(medicHeal(30, 100, 10)).toBe(30);
    expect(medicHeal(70, 100, 2)).toBe(70);
  });

  it('has a vehicle for every service', () => {
    for (const id of Object.values(SERVICE_VEHICLE)) expect(VEHICLE_CONFIGS[id]).toBeDefined();
  });
});
