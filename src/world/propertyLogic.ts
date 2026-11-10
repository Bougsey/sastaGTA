/**
 * Pure property rules (unit tested): what you can buy in each city, where it sits in the
 * generated layout, whether you can afford it, which vehicles fit which slot, and the
 * save format (validation + migration of the old single-car safehouse garage).
 *
 * Every city also has the free "Safehouse" (the old garage bay outside the first enterable
 * house): it is always yours, has one garage slot, and is where an old save's stored car goes.
 *
 * Prices are internal dollars (formatMoney shows them as ₹ in the Indian cities).
 */
import { VEHICLE_CONFIGS, type VehicleConfig } from '../vehicles/configs';
import { garageSpot } from './garageLogic';
import { tallestTower } from './helipadLogic';
import type { CityId } from './theme';
import type { DistrictId, LotKind } from './CityGen';

export type SlotKind = 'garage' | 'heli' | 'dock';
export const SLOT_KINDS: readonly SlotKind[] = ['garage', 'heli', 'dock'];
export const SAFEHOUSE_ID = 'safehouse';

/** How a property finds its spot in the generated city. */
export type Placement =
  /** the legacy safehouse garage bay */
  | { kind: 'safehouse' }
  /** a lot in a district: 'center' = nearest the city centre, 'edge' = farthest out, 'seawall' = nearest the water */
  | { kind: 'lot'; district: DistrictId; lotKinds: LotKind[]; pick: 'center' | 'edge' | 'seawall' }
  /** the tallest tower: its roof is already a clear helipad */
  | { kind: 'tower' };

export interface PropertyDef {
  id: string;
  name: string;
  blurb: string;
  /** internal dollars */
  price: number;
  level: number;
  slots: Record<SlotKind, number>;
  place: Placement;
  /** "give me a house" cheat grants this one */
  starter?: boolean;
}

const slots = (garage: number, heli = 0, dock = 0): Record<SlotKind, number> => ({ garage, heli, dock });

const SAFEHOUSE: PropertyDef = {
  id: SAFEHOUSE_ID, name: 'Safehouse', blurb: 'Your first hideout. One kerbside bay.', price: 0, level: 1, slots: slots(1), place: { kind: 'safehouse' },
};

/** Purchasable properties per city (the free safehouse is added by propertiesFor). */
export const PROPERTY_CATALOGUE: Record<CityId, PropertyDef[]> = {
  sasta: [
    { id: 'sasta-studio', name: 'Midtown Studio', blurb: 'A small apartment above the shops, one parking bay.', price: 8_000, level: 2, slots: slots(1), place: { kind: 'lot', district: 'downtown', lotKinds: ['shop', 'tower'], pick: 'center' }, starter: true },
    { id: 'sasta-house', name: 'Maple Heights House', blurb: 'Suburban family house with a 2-car garage.', price: 45_000, level: 5, slots: slots(2), place: { kind: 'lot', district: 'suburbs', lotKinds: ['house'], pick: 'edge' } },
    { id: 'sasta-penthouse', name: 'Skyline Penthouse', blurb: 'Top floor of the tallest tower, with the rooftop helipad.', price: 180_000, level: 10, slots: slots(2, 1), place: { kind: 'tower' } },
    { id: 'sasta-villa', name: 'Harborside Villa', blurb: 'Waterfront villa with a 3-car garage and a private boat dock.', price: 400_000, level: 15, slots: slots(3, 0, 1), place: { kind: 'lot', district: 'waterfront', lotKinds: ['house', 'shop', 'warehouse', 'tower'], pick: 'seawall' } },
  ],
  mumbai: [
    { id: 'mumbai-1bhk', name: 'Chawl Nagar 1BHK', blurb: 'One room, one kitchen, one scooter spot.', price: 6_000, level: 2, slots: slots(1), place: { kind: 'lot', district: 'suburbs', lotKinds: ['house', 'shop', 'tower'], pick: 'center' }, starter: true },
    { id: 'mumbai-bungalow', name: 'Gulmohar Bungalow', blurb: 'Old bungalow with a 2-car garage.', price: 40_000, level: 5, slots: slots(2), place: { kind: 'lot', district: 'suburbs', lotKinds: ['house', 'shop'], pick: 'edge' } },
    { id: 'mumbai-penthouse', name: 'Sagar Point Penthouse', blurb: 'Sea-facing penthouse on the tallest tower, rooftop helipad.', price: 170_000, level: 10, slots: slots(2, 1), place: { kind: 'tower' } },
    { id: 'mumbai-seaface', name: 'Sea Face Villa', blurb: 'Villa on the sea front with its own jetty.', price: 260_000, level: 12, slots: slots(2, 0, 1), place: { kind: 'lot', district: 'waterfront', lotKinds: ['house', 'shop', 'tower', 'warehouse'], pick: 'seawall' } },
    { id: 'mumbai-farmhouse', name: 'Outskirts Farmhouse', blurb: 'Big farmhouse at the edge of town, a 4-car garage.', price: 350_000, level: 15, slots: slots(4), place: { kind: 'lot', district: 'industrial', lotKinds: ['warehouse', 'house', 'shop'], pick: 'edge' } },
  ],
  bengaluru: [
    { id: 'bengaluru-1bhk', name: 'Kere Side 1BHK', blurb: 'Compact flat in an apartment block, one bay.', price: 6_000, level: 2, slots: slots(1), place: { kind: 'lot', district: 'waterfront', lotKinds: ['house', 'shop', 'tower'], pick: 'center' }, starter: true },
    { id: 'bengaluru-bungalow', name: 'Malleshwaram-halli Bungalow', blurb: 'Garden bungalow with a 2-car garage.', price: 40_000, level: 5, slots: slots(2), place: { kind: 'lot', district: 'suburbs', lotKinds: ['house', 'shop'], pick: 'edge' } },
    { id: 'bengaluru-penthouse', name: 'Tech Corridor Penthouse', blurb: 'Penthouse on the tallest tower, rooftop helipad.', price: 165_000, level: 10, slots: slots(2, 1), place: { kind: 'tower' } },
    { id: 'bengaluru-farmhouse', name: 'Outskirts Farmhouse', blurb: 'Farmhouse past Electronic Park, a 4-car garage.', price: 330_000, level: 15, slots: slots(4), place: { kind: 'lot', district: 'industrial', lotKinds: ['warehouse', 'house', 'shop'], pick: 'edge' } },
  ],
};

/** Every property in a city: the free safehouse first, then the catalogue. */
export function propertiesFor(city: CityId): PropertyDef[] {
  return [SAFEHOUSE, ...(PROPERTY_CATALOGUE[city] ?? [])];
}

export function propertyDef(city: CityId, id: string): PropertyDef | null {
  return propertiesFor(city).find((p) => p.id === id) ?? null;
}

export function starterProperty(city: CityId): PropertyDef {
  const list = PROPERTY_CATALOGUE[city];
  return list.find((p) => p.starter) ?? list[0];
}

// ------------------------------------------------------------------ buying
export type BuyCheck = { ok: true } | { ok: false; reason: 'owned' | 'level' | 'cash'; need: number };

/** Can a player at `level` with `cash` buy `def`? (`ignoreLevel`: the unlock-all cheat) */
export function canBuy(def: PropertyDef, level: number, cash: number, owned: boolean, ignoreLevel = false): BuyCheck {
  if (owned) return { ok: false, reason: 'owned', need: 0 };
  if (!ignoreLevel && level < def.level) return { ok: false, reason: 'level', need: def.level };
  if (cash < def.price) return { ok: false, reason: 'cash', need: def.price - cash };
  return { ok: true };
}

// ------------------------------------------------------------------ vehicles + slots
/** Which slot a vehicle goes in (null = can't be stored: police, emergency services, unknown). */
export function slotKindFor(id: string, configs: Record<string, VehicleConfig> = VEHICLE_CONFIGS): SlotKind | null {
  const c = configs[id];
  if (!c) return null;
  if (c.heli?.police || c.boat?.police || c.body.style === 'police' || c.service) return null;
  if (c.heli || (c as { plane?: unknown }).plane) return 'heli';
  if (c.boat) return 'dock';
  return 'garage';
}

export interface StoredVehicle {
  id: string;
  color: number;
}

export interface PropertyStore {
  garage: (StoredVehicle | null)[];
  heli: (StoredVehicle | null)[];
  dock: (StoredVehicle | null)[];
}

export interface CityProperties {
  /** purchased property ids (the safehouse is implicit) */
  owned: string[];
  /** stored vehicles per property id */
  stored: Record<string, PropertyStore>;
}

export interface PropertiesState {
  cities: Partial<Record<CityId, CityProperties>>;
  /** "unlock all properties" cheat: level requirements waived */
  unlockAll: boolean;
}

export function createProperties(): PropertiesState {
  return { cities: {}, unlockAll: false };
}

export function emptyStore(def: PropertyDef): PropertyStore {
  return { garage: new Array(def.slots.garage).fill(null), heli: new Array(def.slots.heli).fill(null), dock: new Array(def.slots.dock).fill(null) };
}

/** The city's entry, created on first use. */
export function cityEntry(s: PropertiesState, city: CityId): CityProperties {
  return (s.cities[city] ??= { owned: [], stored: {} });
}

export function isOwned(s: PropertiesState, city: CityId, id: string): boolean {
  return id === SAFEHOUSE_ID || !!s.cities[city]?.owned.includes(id);
}

/** Owned property ids in a city (safehouse first). */
export function ownedIds(s: PropertiesState, city: CityId): string[] {
  return [SAFEHOUSE_ID, ...(s.cities[city]?.owned ?? [])];
}

export function storeOf(s: PropertiesState, city: CityId, def: PropertyDef): PropertyStore {
  const e = cityEntry(s, city);
  return (e.stored[def.id] ??= emptyStore(def));
}

/** Total slots of each kind over the owned properties in a city. */
export function slotTotals(s: PropertiesState, city: CityId): Record<SlotKind, number> {
  const t = slots(0);
  for (const id of ownedIds(s, city)) {
    const d = propertyDef(city, id);
    if (d) for (const k of SLOT_KINDS) t[k] += d.slots[k];
  }
  return t;
}

/** First free slot of a kind (-1 = full / none). */
export function freeSlot(store: PropertyStore, kind: SlotKind): number {
  return store[kind].indexOf(null);
}

export function sanitizeColor(c: unknown): number {
  return typeof c === 'number' && Number.isFinite(c) ? Math.max(0, Math.min(0xffffff, Math.floor(c))) : 0xffffff;
}

function validateVehicle(o: unknown, kind: SlotKind): StoredVehicle | null {
  if (!o || typeof o !== 'object') return null;
  const r = o as Record<string, unknown>;
  if (typeof r.id !== 'string' || slotKindFor(r.id) !== kind) return null;
  return { id: r.id, color: sanitizeColor(r.color) };
}

/** Sanitises untrusted save data: unknown cities / properties dropped, slot arrays resized to the catalogue. */
export function validateProperties(o: unknown): PropertiesState {
  const out = createProperties();
  if (!o || typeof o !== 'object') return out;
  const r = o as Record<string, unknown>;
  out.unlockAll = r.unlockAll === true;
  const cities = r.cities && typeof r.cities === 'object' ? (r.cities as Record<string, unknown>) : {};
  for (const city of Object.keys(PROPERTY_CATALOGUE) as CityId[]) {
    const c = cities[city];
    if (!c || typeof c !== 'object') continue;
    const cr = c as Record<string, unknown>;
    const entry: CityProperties = { owned: [], stored: {} };
    if (Array.isArray(cr.owned)) {
      for (const id of cr.owned) if (typeof id === 'string' && id !== SAFEHOUSE_ID && propertyDef(city, id) && !entry.owned.includes(id)) entry.owned.push(id);
    }
    const st = cr.stored && typeof cr.stored === 'object' ? (cr.stored as Record<string, unknown>) : {};
    for (const [id, v] of Object.entries(st)) {
      const def = propertyDef(city, id);
      if (!def || !isOwnedIn(entry, id) || !v || typeof v !== 'object') continue;
      const store = emptyStore(def);
      for (const k of SLOT_KINDS) {
        const arr = (v as Record<string, unknown>)[k];
        if (!Array.isArray(arr)) continue;
        for (let i = 0; i < store[k].length; i++) store[k][i] = validateVehicle(arr[i], k);
      }
      entry.stored[id] = store;
    }
    out.cities[city] = entry;
  }
  return out;
}

function isOwnedIn(e: CityProperties, id: string): boolean {
  return id === SAFEHOUSE_ID || e.owned.includes(id);
}

/** v1 save → v2: the single safehouse-garage car moves into the safehouse's first garage slot. */
export function migrateLegacyGarage(state: PropertiesState, city: CityId, car: StoredVehicle | null): PropertiesState {
  if (!car || slotKindFor(car.id) !== 'garage') return state;
  const store = storeOf(state, city, SAFEHOUSE);
  if (!store.garage[0]) store.garage[0] = { id: car.id, color: sanitizeColor(car.color) };
  return state;
}

// ------------------------------------------------------------------ placement
export interface Spot {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export interface PropertySite {
  id: string;
  /** where you stand to buy / open the property menu */
  door: Spot;
  /** the For Sale sign */
  sign: Spot;
  /** drive in here to store a car or bike (null = no garage) */
  entrance: Spot | null;
  slots: Record<SlotKind, Spot[]>;
}

interface LotLike {
  id: number;
  kind: string;
  district: string;
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  door: { x: number; z: number; nx: number; nz: number; enterable: boolean } | null;
}

export interface PlaceLayout {
  half: number;
  sidewalk: number;
  roadWidth: number;
  lots: LotLike[];
  blocks: { minX: number; maxX: number; minZ: number; maxZ: number; lots: LotLike[] }[];
}

export interface PlaceHarbor {
  wallZ: number;
  piers: { x: number; halfW: number }[];
}

/** must match City's curb height (building bases sit on the curb) */
const CURB = 0.18;
/** spacing of kerbside bays */
export const BAY = 6.5;

/** The face a lot opens onto: its door, else the side facing the nearest road. */
function front(lot: LotLike, blocks: PlaceLayout['blocks']): { x: number; z: number; nx: number; nz: number } {
  if (lot.door) return lot.door;
  const b = blocks.find((bb) => bb.lots.includes(lot));
  if (!b) return { x: lot.x, z: lot.z + lot.d / 2, nx: 0, nz: 1 };
  const gaps: [number, number, number][] = [
    [lot.x - lot.w / 2 - b.minX, -1, 0],
    [b.maxX - (lot.x + lot.w / 2), 1, 0],
    [lot.z - lot.d / 2 - b.minZ, 0, -1],
    [b.maxZ - (lot.z + lot.d / 2), 0, 1],
  ];
  gaps.sort((a, c) => a[0] - c[0]);
  const [, nx, nz] = gaps[0];
  return { x: lot.x + (nx * lot.w) / 2, z: lot.z + (nz * lot.d) / 2, nx, nz };
}

/** How many bays fit along the kerb in front of a lot (centred on the door, inside its block). */
function bays(L: PlaceLayout, lot: LotLike, f: { x: number; z: number; nx: number; nz: number }, n: number): Spot[] {
  const out = L.sidewalk + 1.5 + 2.5;
  const cx = f.x + f.nx * out, cz = f.z + f.nz * out;
  const tx = -f.nz;
  const yaw = Math.atan2(f.nz, -f.nx);
  // kerb run available: the block side, minus a margin before the junction
  const b = L.blocks.find((bb) => bb.lots.includes(lot));
  const along = tx !== 0 ? cx : cz;
  const lo = (b ? (tx !== 0 ? b.minX : b.minZ) : along - 100) + BAY / 2 + 1;
  const hi = (b ? (tx !== 0 ? b.maxX : b.maxZ) : along + 100) - BAY / 2 - 1;
  // centre the run on the door, then slide it to stay inside [lo, hi]
  let start = along - ((n - 1) * BAY) / 2;
  if (start + (n - 1) * BAY > hi) start = hi - (n - 1) * BAY;
  if (start < lo) start = lo;
  const spots: Spot[] = [];
  for (let i = 0; i < n; i++) {
    const a = start + i * BAY;
    spots.push(tx !== 0 ? { x: a, y: 0, z: cz, yaw } : { x: cx, y: 0, z: a, yaw });
  }
  return spots;
}

function frontage(lot: LotLike, f: { nx: number }): number {
  return f.nx !== 0 ? lot.d : lot.w;
}

/**
 * Where every property in a city sits. Lots are picked deterministically from the layout
 * (so the same seed always gives the same houses); the safehouse lot, enterable doors and
 * the tallest tower (except for the penthouse) are never reused.
 */
export function placeProperties(L: PlaceLayout, H: PlaceHarbor, defs: PropertyDef[], avoid: { x: number; z: number }[] = []): PropertySite[] {
  const tower = tallestTower(L as Parameters<typeof tallestTower>[0]) as LotLike | null;
  const used = new Set<number>();
  if (tower) used.add(tower.id);
  const safeLot = L.lots.find((l) => l.kind === 'house' && l.door?.enterable);
  if (safeLot) used.add(safeLot.id);
  // points other things (and already placed properties) occupy: keep kerbs apart
  const taken = avoid.map((a) => ({ x: a.x, z: a.z }));
  const sites: PropertySite[] = [];
  for (const def of defs) {
    const s = placeOne(L, H, def, used, tower, taken);
    if (!s) continue;
    sites.push(s);
    taken.push({ x: s.door.x, z: s.door.z });
    for (const g of s.slots.garage) taken.push({ x: g.x, z: g.z });
    if (s.entrance) taken.push({ x: s.entrance.x, z: s.entrance.z });
  }
  return sites;
}

/** keep a property's kerb this far (m) from anything in `taken` */
export const SITE_GAP = 30;

function siteAt(L: PlaceLayout, H: PlaceHarbor, def: PropertyDef, lot: LotLike, roofY: number | null): PropertySite {
  const f = front(lot, L.blocks);
  const tx = -f.nz, tz = f.nx;
  const yaw = Math.atan2(f.nx, f.nz);
  const nBays = def.slots.garage > 0 ? def.slots.garage + 1 : 0;
  const run = nBays ? bays(L, lot, f, nBays) : [];
  // the middle bay is the entrance pad; the rest are parking bays
  const mid = Math.floor(run.length / 2);
  const entrance = run.length ? run[mid] : null;
  const garage = run.filter((_, i) => i !== mid);
  // door spot: on the sidewalk in front of the door; sign 3 m to the side
  const door: Spot = { x: f.x + f.nx * 1.2, y: CURB, z: f.z + f.nz * 1.2, yaw };
  const sign: Spot = { x: f.x + f.nx * (L.sidewalk * 0.6 + 0.4) + tx * 3, y: CURB, z: f.z + f.nz * (L.sidewalk * 0.6 + 0.4) + tz * 3, yaw };
  const heli: Spot[] = [];
  if (def.slots.heli > 0 && roofY !== null) heli.push({ x: lot.x, y: roofY, z: lot.z, yaw: 0 });
  const dock: Spot[] = [];
  for (let i = 0; i < def.slots.dock; i++) {
    let x = lot.x + i * 9;
    // keep clear of the piers (their moorings and the ferry)
    for (const p of H.piers) if (Math.abs(x - p.x) < p.halfW + 14) x = p.x + (x < p.x ? -1 : 1) * (p.halfW + 14);
    dock.push({ x, y: 0, z: H.wallZ + 7, yaw: 0 });
  }
  return { id: def.id, door, sign, entrance, slots: { garage, heli, dock } };
}

function placeOne(L: PlaceLayout, H: PlaceHarbor, def: PropertyDef, used: Set<number>, tower: LotLike | null, taken: { x: number; z: number }[]): PropertySite | null {
  const p = def.place;
  if (p.kind === 'safehouse') {
    const g = garageSpot(L as Parameters<typeof garageSpot>[0]);
    const lot = L.lots.find((l) => l.kind === 'house' && l.door?.enterable);
    if (!g || !lot?.door) return null;
    const d = lot.door;
    const yaw = Math.atan2(d.nx, d.nz);
    return {
      id: def.id,
      door: { x: d.x + d.nx * 1.2, y: CURB, z: d.z + d.nz * 1.2, yaw },
      sign: { x: d.x + d.nx * 2, y: CURB, z: d.z + d.nz * 2, yaw },
      entrance: { x: g.x, y: 0, z: g.z, yaw: g.yaw },
      // one slot: the car parks right on the bay (as the old garage did)
      slots: { garage: [{ x: g.x, y: 0, z: g.z, yaw: g.yaw }], heli: [], dock: [] },
    };
  }
  if (p.kind === 'tower') {
    if (!tower) return null;
    return siteAt(L, H, def, tower, CURB + tower.h);
  }
  const need = def.slots.garage + 1;
  let cands = L.lots.filter((l) => l.district === p.district && (p.lotKinds as string[]).includes(l.kind) && !used.has(l.id) && !l.door?.enterable && l.kind !== 'park');
  if (!cands.length) cands = L.lots.filter((l) => (p.lotKinds as string[]).includes(l.kind) && !used.has(l.id) && !l.door?.enterable && l.kind !== 'park');
  if (!cands.length) return null;
  const clear = (l: LotLike) => {
    const f = front(l, L.blocks);
    return taken.every((t) => Math.hypot(t.x - f.x, t.z - f.z) > SITE_GAP);
  };
  const apart = cands.filter(clear);
  if (apart.length) cands = apart;
  const wide = cands.filter((l) => frontage(l, front(l, L.blocks)) >= need * BAY * 0.6);
  if (wide.length) cands = wide;
  const score = (l: LotLike) => (p.pick === 'center' ? -Math.hypot(l.x, l.z) : p.pick === 'edge' ? Math.hypot(l.x, l.z) : l.z - Math.abs(l.x) * 0.05);
  cands.sort((a, b) => score(b) - score(a) || a.id - b.id);
  const lot = cands[0];
  used.add(lot.id);
  // and the lots either side, so two properties never share a kerb
  return siteAt(L, H, def, lot, null);
}

/** Nearest owned site to (x, z) (respawn point), or null. */
export function nearestSite(sites: PropertySite[], owned: (id: string) => boolean, x: number, z: number, includeSafehouse = false): PropertySite | null {
  let best: PropertySite | null = null;
  let bd = Infinity;
  for (const s of sites) {
    if (!owned(s.id) || (!includeSafehouse && s.id === SAFEHOUSE_ID)) continue;
    const d = Math.hypot(s.door.x - x, s.door.z - z);
    if (d < bd) { bd = d; best = s; }
  }
  return best;
}
