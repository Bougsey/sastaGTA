/**
 * Theme traffic mixes name vehicle ids that may not exist yet (the India pack adds auto,
 * taxi, scooter, hatch, bus). Resolve every id through here so a missing config falls back
 * to the closest existing one instead of a crash or a wall of sedans.
 */
export const VEHICLE_FALLBACKS: Record<string, string> = {
  auto: 'bike',
  scooter: 'bike',
  taxi: 'sedan',
  hatch: 'sedan',
  bus: 'truck',
};

export function resolveVehicleId(id: string, configs: Record<string, unknown>, fallback = 'sedan'): string {
  if (id in configs) return id;
  const alt = VEHICLE_FALLBACKS[id];
  if (alt && alt in configs) return alt;
  return fallback in configs ? fallback : Object.keys(configs)[0];
}
