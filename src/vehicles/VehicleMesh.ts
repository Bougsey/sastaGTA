import * as THREE from 'three';
import { buildPlaneMesh, buildTankMesh } from './SpecialMesh';
import type { VehicleConfig } from './configs';
import type { PartId } from './parts';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PROFILES, sculptBody, topAt, type BodyStyle } from './bodyShape';
import { buildAutoMesh, buildBusMesh, buildScooterMesh, addTaxiExtras, addPoliceJeepExtras, JEEP_PROFILE } from './IndiaVehicleMesh';

/**
 * Procedural placeholder car: a subdivided body (cloned per vehicle so it can dent),
 * a cabin, four wheels, lights and an optional police light bar.
 * Local frame: +Z forward, +Y up, +X = driver (left) side.
 */
export interface VehicleMeshParts {
  root: THREE.Group;
  body: THREE.Mesh;
  bodyMat: THREE.MeshStandardMaterial;
  cabin: THREE.Mesh;
  wheels: THREE.Group[];
  wheelSpin: THREE.Object3D[];
  door: THREE.Group;
  tailMat: THREE.MeshStandardMaterial;
  /** flashing light bar: two materials alternating between their on/off colours */
  lightBar: { red: THREE.MeshBasicMaterial; blue: THREE.MeshBasicMaterial; on?: [number, number]; off?: [number, number] } | null;
  basePositions: Float32Array;
  /** breakable parts: each is a hinge group whose rotation shows how loose it is */
  detachables: Record<PartId, THREE.Group>;
  /** helicopters: main and tail rotor groups (spun in render) */
  rotor?: THREE.Group;
  tailRotor?: THREE.Group;
  /** motorbikes: the lean group (rolled into turns), the rider (shown while ridden), and which
   * raycast wheel drives each drawn wheel */
  lean?: THREE.Group;
  /** cars: everything but the wheels, pitched / rolled on the suspension in render */
  sprung?: THREE.Group;
  rider?: THREE.Group;
  wheelMap?: number[];
  /** level of detail: hidden beyond ~55 m (small details) / beyond ~130 m (wheels, panels) */
  lodMid: THREE.Object3D[];
  lodFar: THREE.Object3D[];
}

let shared: {
  glass: THREE.MeshStandardMaterial;
  tire: THREE.MeshStandardMaterial;
  rim: THREE.MeshStandardMaterial;
  head: THREE.MeshStandardMaterial;
  trim: THREE.MeshStandardMaterial;
  wheelGeo: THREE.BufferGeometry;
  rimGeo: THREE.BufferGeometry;
  lightGeo: THREE.BoxGeometry;
  bodyGeos: Map<string, THREE.BufferGeometry>;
  cabinGeos: Map<string, THREE.BufferGeometry>;
  chrome: THREE.MeshStandardMaterial;
  policeDoor: THREE.MeshStandardMaterial;
  exhaustGeo: THREE.CylinderGeometry;
} | null = null;

/** Tyre: an open tread band plus sidewalls with a hole, so the rim shows through (axis X, unit size). */
function makeTyreGeometry(): THREE.BufferGeometry {
  const tread = new THREE.CylinderGeometry(1, 1, 1, 28, 1, true).rotateZ(Math.PI / 2);
  const walls = [1, -1].map((sx) => new THREE.RingGeometry(0.66, 1, 28, 1).rotateY((sx * Math.PI) / 2).translate(sx * 0.5, 0, 0));
  return mergeGeometries([tread, ...walls].map((g) => (g.index ? g.toNonIndexed() : g)))!;
}

/** 5-spoke alloy rim (axis along X, radius ~0.66 of the tyre, unit scale). */
function makeRimGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  // outer lip + inner barrel
  parts.push(new THREE.CylinderGeometry(0.68, 0.68, 0.9, 24, 1, true).rotateZ(Math.PI / 2));
  // hub
  parts.push(new THREE.CylinderGeometry(0.16, 0.16, 1.02, 12).rotateZ(Math.PI / 2));
  // spokes on the outer face
  for (let k = 0; k < 5; k++) {
    const sp = new THREE.BoxGeometry(0.12, 0.62, 0.12).translate(0, 0.34, 0);
    sp.rotateX((k / 5) * Math.PI * 2);
    sp.translate(0.44, 0, 0);
    parts.push(sp);
    const sp2 = sp.clone().translate(-0.88, 0, 0);
    parts.push(sp2);
  }
  return mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)))!;
}

function getShared() {
  if (shared) return shared;
  shared = {
    glass: new THREE.MeshStandardMaterial({ color: 0x0d1a26, roughness: 0.05, metalness: 0.9, envMapIntensity: 1.6 }),
    tire: new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.9 }),
    rim: new THREE.MeshStandardMaterial({ color: 0xc4c8ce, roughness: 0.22, metalness: 0.95, side: THREE.DoubleSide }),
    head: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff2d0, emissiveIntensity: 0.4 }),
    trim: new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.6 }),
    wheelGeo: makeTyreGeometry(),
    rimGeo: makeRimGeometry(),
    lightGeo: new THREE.BoxGeometry(1, 1, 1),
    bodyGeos: new Map(),
    cabinGeos: new Map(),
    chrome: new THREE.MeshStandardMaterial({ color: 0xdfe3e8, roughness: 0.12, metalness: 1 }),
    policeDoor: new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.4, metalness: 0.3 }),
    exhaustGeo: new THREE.CylinderGeometry(0.055, 0.06, 0.18, 12).rotateX(Math.PI / 2),
  };
  return shared;
}

/** Shared tyres, rims, glass, lights and trim (for the content-kit mesh builders). */
export function vehicleShared() {
  return getShared();
}

/** How much the cabin top is pulled in along the length (rake) and shifted back, per style. */
function cabinTaper(style: string): { top: number; shift: number } {
  switch (style) {
    case 'truck': return { top: 0.92, shift: 0 };
    case 'jeep': return { top: 0.94, shift: 0 }; // upright SUV greenhouse
    case 'super': return { top: 0.55, shift: -0.25 };
    case 'sports': return { top: 0.62, shift: -0.15 };
    case 'muscle': return { top: 0.68, shift: -0.1 };
    default: return { top: 0.72, shift: 0 };
  }
}

/** Shared headlight material: Environment raises its glow at night. */
export function headlightMaterial(): THREE.MeshStandardMaterial {
  return getShared().head;
}

function cabinGeometry(cfg: VehicleConfig): THREE.BufferGeometry {
  const s = getShared();
  const key = cfg.id;
  let g = s.cabinGeos.get(key);
  if (g) return g;
  const [hx] = cfg.halfExtents;
  const b = cfg.body;
  g = new THREE.BoxGeometry(hx * 1.7, b.cabinHeight, b.cabinLength, 4, 2, 6);
  // Greenhouse: raked windscreen and rear window (top pulled in), and a crowned roof.
  const { top, shift } = cabinTaper(b.jeep ? 'jeep' : b.style);
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const t = (y / b.cabinHeight) + 0.5; // 0 bottom .. 1 top
    const x = pos.getX(i), z = pos.getZ(i);
    pos.setX(i, x * (1 - (1 - 0.84) * t));
    pos.setZ(i, z * (1 - (1 - top) * t) + shift * t);
    // crowned roof
    if (t > 0.99) pos.setY(i, y + 0.04 * (1 - (x / (hx * 0.85)) ** 2));
  }
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  g = mergeVertices(g);
  g.computeVertexNormals();
  s.cabinGeos.set(key, g);
  return g;
}

let heliCache: {
  bubble: THREE.SphereGeometry; boom: THREE.BufferGeometry; rail: THREE.BufferGeometry; mast: THREE.BufferGeometry;
  stripe: THREE.MeshStandardMaterial; stripePolice: THREE.MeshStandardMaterial;
} | null = null;
function heliShared() {
  return heliCache ??= {
    bubble: new THREE.SphereGeometry(1, 16, 10),
    boom: new THREE.CylinderGeometry(0.12, 0.24, 4.2, 10).rotateX(Math.PI / 2),
    rail: new THREE.CylinderGeometry(0.05, 0.05, 3.3, 6).rotateX(Math.PI / 2),
    mast: new THREE.CylinderGeometry(0.08, 0.1, 0.35, 8),
    stripe: new THREE.MeshStandardMaterial({ color: 0x2f6fd6, roughness: 0.5 }),
    stripePolice: new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.5 }),
  };
}

/**
 * Helicopter: dentable fuselage, glass bubble, tail boom + fin, skids, a 4-blade main
 * rotor and a tail rotor. Same parts interface as cars (no wheels, no breakable panels).
 */
export function buildHeliMesh(cfg: VehicleConfig, color: number): VehicleMeshParts {
  const s = getShared();
  const root = new THREE.Group();
  root.name = `vehicle-${cfg.id}`;
  const police = !!cfg.heli?.police;
  let bodyGeo = s.bodyGeos.get(cfg.id);
  if (!bodyGeo) {
    bodyGeo = new THREE.BoxGeometry(1.6, 1.3, 3.2, 3, 2, 6);
    // round off the nose and taper the rear so it isn't a plain box
    const pos = bodyGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const z = pos.getZ(i), y = pos.getY(i);
      if (z > 1.0) {
        const k = (z - 1.0) / 0.6;
        pos.setX(i, pos.getX(i) * (1 - 0.35 * k));
        pos.setY(i, y * (1 - 0.3 * k) - 0.08 * k);
      }
      if (z < -0.8) {
        const k = (-0.8 - z) / 0.8;
        pos.setY(i, y * (1 - 0.45 * k) + 0.2 * k);
        pos.setX(i, pos.getX(i) * (1 - 0.4 * k));
      }
    }
    bodyGeo.computeVertexNormals();
    s.bodyGeos.set(cfg.id, bodyGeo);
  }
  const geo = bodyGeo.clone();
  geo.translate(0, 0.2, 0.1);
  const bodyMat = new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.5 });
  const body = new THREE.Mesh(geo, bodyMat);
  body.castShadow = true;
  root.add(body);
  // glass bubble
  const hs = heliShared();
  const cabin = new THREE.Mesh(hs.bubble, s.glass);
  cabin.scale.set(0.74, 0.62, 0.95);
  cabin.position.set(0, 0.32, 1.1);
  root.add(cabin);
  // stripe
  const stripe = new THREE.Mesh(s.lightGeo, police ? hs.stripePolice : hs.stripe);
  stripe.scale.set(1.62, 0.16, 2.2);
  stripe.position.set(0, -0.05, -0.1);
  root.add(stripe);
  // tail boom + fin + stabiliser
  const boom = new THREE.Mesh(hs.boom, bodyMat);
  boom.position.set(0, 0.55, -3.3);
  boom.castShadow = true;
  root.add(boom);
  const fin = new THREE.Mesh(s.lightGeo, bodyMat);
  fin.scale.set(0.08, 1.0, 0.7);
  fin.position.set(0, 0.95, -5.25);
  root.add(fin);
  const stab = new THREE.Mesh(s.lightGeo, bodyMat);
  stab.scale.set(1.4, 0.06, 0.4);
  stab.position.set(0, 0.6, -4.8);
  root.add(stab);
  // skids
  for (const sx of [-1, 1]) {
    const rail = new THREE.Mesh(hs.rail, s.trim);
    rail.position.set(sx * 0.85, -0.93, 0.15);
    root.add(rail);
    for (const z of [-0.8, 1.0]) {
      const strut = new THREE.Mesh(s.lightGeo, s.trim);
      strut.scale.set(0.06, 0.5, 0.06);
      strut.position.set(sx * 0.72, -0.68, z);
      strut.rotation.z = sx * 0.35;
      root.add(strut);
    }
  }
  // main rotor: mast + 4 blades
  const rotor = new THREE.Group();
  rotor.position.set(0, 1.05, 0.15);
  const mast = new THREE.Mesh(hs.mast, s.trim);
  mast.position.y = -0.1;
  rotor.add(mast);
  for (let k = 0; k < 2; k++) {
    const blade = new THREE.Mesh(s.lightGeo, s.trim);
    blade.scale.set(0.3, 0.04, 10.4);
    blade.rotation.y = k * Math.PI / 2;
    blade.position.y = 0.08;
    blade.castShadow = true;
    rotor.add(blade);
  }
  root.add(rotor);
  // tail rotor (spins about X)
  const tailRotor = new THREE.Group();
  tailRotor.position.set(0.12, 0.95, -5.35);
  for (let k = 0; k < 2; k++) {
    const blade = new THREE.Mesh(s.lightGeo, s.trim);
    blade.scale.set(0.03, 1.3, 0.12);
    blade.rotation.x = k * Math.PI / 2;
    tailRotor.add(blade);
  }
  root.add(tailRotor);
  // driver door (+X side)
  const door = new THREE.Group();
  door.position.set(0.81, 0.15, 1.0);
  const doorMesh = new THREE.Mesh(s.lightGeo, bodyMat);
  doorMesh.scale.set(0.04, 0.9, 1.0);
  doorMesh.position.set(0, 0, -0.5);
  door.add(doorMesh);
  root.add(door);
  // landing light + tail nav light
  const hl = new THREE.Mesh(s.lightGeo, s.head);
  hl.scale.set(0.25, 0.1, 0.1);
  hl.position.set(0, -0.42, 1.55);
  root.add(hl);
  const tailMat = new THREE.MeshStandardMaterial({ color: 0x550000, emissive: 0xff1a1a, emissiveIntensity: 0.3 });
  const nav = new THREE.Mesh(s.lightGeo, tailMat);
  nav.scale.set(0.1, 0.1, 0.1);
  nav.position.set(0, 1.5, -5.3);
  root.add(nav);
  let lightBar: VehicleMeshParts['lightBar'] = null;
  if (police) {
    const red = new THREE.MeshBasicMaterial({ color: 0xff2020, toneMapped: false });
    const blue = new THREE.MeshBasicMaterial({ color: 0x2060ff, toneMapped: false });
    for (const [xs, m] of [[-1, red], [1, blue]] as const) {
      const bar = new THREE.Mesh(s.lightGeo, m);
      bar.scale.set(0.3, 0.08, 0.2);
      bar.position.set(xs * 0.3, -0.48, 0.2);
      root.add(bar);
    }
    lightBar = { red, blue };
  }
  // no breakable panels on helicopters: empty placeholders keep the shared interface
  const detachables = {} as Record<PartId, THREE.Group>;
  for (const id of ['bumperF', 'bumperR', 'hood', 'trunk', 'door', 'headL', 'headR', 'tailL', 'tailR'] as PartId[]) {
    detachables[id] = id === 'door' ? door : new THREE.Group();
  }
  const basePositions = new Float32Array((geo.attributes.position as THREE.BufferAttribute).array);
  return { root, body, bodyMat, cabin, wheels: [], wheelSpin: [], door, tailMat, lightBar, basePositions, detachables, rotor, tailRotor, lodMid: [], lodFar: [] };
}

let riderMats: { suit: THREE.MeshStandardMaterial; helmet: THREE.MeshPhysicalMaterial; skin: THREE.MeshStandardMaterial; helmetGeo: THREE.SphereGeometry } | null = null;

/**
 * Motorbike (original design): steel frame, tank, sport fairing, seat, forks, spoked
 * wheels and a rider in leathers and a helmet. Everything that leans sits in `lean`.
 */
export function buildBikeMesh(cfg: VehicleConfig, color: number): VehicleMeshParts {
  const s = getShared();
  riderMats ??= {
    suit: new THREE.MeshStandardMaterial({ color: 0x1d1f23, roughness: 0.55 }),
    helmet: new THREE.MeshPhysicalMaterial({ color: 0x111214, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.05 }),
    skin: new THREE.MeshStandardMaterial({ color: 0x9a6b4f, roughness: 0.8 }),
    helmetGeo: new THREE.SphereGeometry(0.15, 14, 10),
  };
  const rm = riderMats;
  const root = new THREE.Group();
  root.name = `vehicle-${cfg.id}`;
  // lean around the tyre contact patch: `lean` sits at ground level, `L` is back at the chassis origin
  const ride = cfg.suspensionRest + cfg.wheelRadius - cfg.wheelY;
  const lean = new THREE.Group();
  lean.position.y = -ride;
  root.add(lean);
  const W = new THREE.Group(); // wheels (chassis-local, positioned by the suspension in render)
  W.position.y = ride;
  lean.add(W);
  const L = new THREE.Group(); // bodywork + rider, sitting a bit lower than the chassis box
  L.position.y = ride - 0.15;
  lean.add(L);
  const bodyMat = new THREE.MeshPhysicalMaterial({ color, roughness: 0.32, metalness: 0.4, clearcoat: 1, clearcoatRoughness: 0.06 });
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, rx = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.scale.set(sx, sy, sz);
    m.rotation.x = rx;
    L.add(m);
    return m;
  };
  const lodMid: THREE.Object3D[] = [];
  const lodFar: THREE.Object3D[] = [];
  // dentable "body" = the fuel tank + fairing shell (a small sculpted box)
  let tankGeo = s.bodyGeos.get(cfg.id);
  if (!tankGeo) {
    let g: THREE.BufferGeometry = new THREE.BoxGeometry(0.34, 0.24, 0.7, 3, 2, 5);
    const pos = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const z = pos.getZ(i), y = pos.getY(i);
      const t = (y + 0.12) / 0.24;
      pos.setX(i, pos.getX(i) * (1 - 0.35 * t) * (1 - 0.3 * Math.max(0, -z / 0.35)));
      pos.setY(i, y + 0.06 * Math.cos((z / 0.35) * 1.4) * t);
    }
    g.deleteAttribute('uv');
    g.deleteAttribute('normal');
    g = mergeVertices(g);
    g.computeVertexNormals();
    tankGeo = g;
    s.bodyGeos.set(cfg.id, tankGeo);
  }
  const geo = tankGeo.clone();
  const body = add(geo, bodyMat, 0, 0.2, 0.18);
  body.castShadow = true;
  // front fairing + screen, tail section, seat
  add(s.lightGeo, bodyMat, 0, 0.28, 0.62, 0.36, 0.34, 0.32, -0.5).castShadow = true;
  add(s.lightGeo, s.glass, 0, 0.5, 0.66, 0.3, 0.2, 0.03, -0.6);
  add(s.lightGeo, bodyMat, 0, 0.24, -0.62, 0.26, 0.14, 0.42, 0.25);
  const cabin = add(s.lightGeo, s.trim, 0, 0.27, -0.22, 0.28, 0.08, 0.5);
  // engine, frame rails, exhaust
  lodFar.push(add(s.lightGeo, s.trim, 0, -0.02, 0.05, 0.3, 0.32, 0.45));
  for (const sx of [-1, 1]) add(s.lightGeo, s.trim, sx * 0.12, 0.12, -0.2, 0.04, 0.04, 0.9, 0.35);
  lodMid.push(add(s.exhaustGeo, s.chrome, 0.16, -0.05, -0.72, 1.3, 1.3, 2.8));
  // forks + handlebar
  for (const sx of [-1, 1]) add(s.lightGeo, s.chrome, sx * 0.09, 0.1, 0.78, 0.04, 0.62, 0.04, -0.4);
  lodMid.push(add(s.lightGeo, s.trim, 0, 0.47, 0.5, 0.7, 0.04, 0.04));
  // lights
  const hl = add(s.lightGeo, s.head, 0, 0.36, 0.79, 0.14, 0.09, 0.04);
  const tailMat = new THREE.MeshStandardMaterial({ color: 0x550000, emissive: 0xff1a1a, emissiveIntensity: 0.3 });
  const tl = add(s.lightGeo, tailMat, 0, 0.3, -0.84, 0.14, 0.05, 0.03);
  lodMid.push(hl, tl);
  // wheels (front pivot steers)
  const wheels: THREE.Group[] = [];
  const wheelSpin: THREE.Object3D[] = [];
  for (const z of [cfg.wheelFrontZ, cfg.wheelRearZ]) {
    const pivot = new THREE.Group();
    pivot.position.set(0, cfg.wheelY - cfg.suspensionRest, z);
    const spin = new THREE.Group();
    const tire = new THREE.Mesh(s.wheelGeo, s.tire);
    tire.scale.set(cfg.wheelWidth, cfg.wheelRadius, cfg.wheelRadius);
    tire.castShadow = true;
    const rim = new THREE.Mesh(s.rimGeo, s.rim);
    rim.scale.set(cfg.wheelWidth, cfg.wheelRadius, cfg.wheelRadius);
    spin.add(tire, rim);
    pivot.add(spin);
    W.add(pivot);
    wheels.push(pivot);
    wheelSpin.push(spin);
    lodMid.push(rim);
    lodFar.push(tire);
  }
  // rider: tucked in, hands on the bars
  const rider = new THREE.Group();
  const R = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number, rx = 0, rz = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.scale.set(sx, sy, sz);
    m.rotation.set(rx, 0, rz);
    m.castShadow = true;
    rider.add(m);
    return m;
  };
  R(s.lightGeo, rm.suit, 0, 0.62, -0.1, 0.36, 0.5, 0.24, 0.75); // torso leaning forward
  R(s.lightGeo, rm.suit, 0, 0.38, -0.3, 0.34, 0.16, 0.3); // hips
  for (const sx of [-1, 1]) {
    R(s.lightGeo, rm.suit, sx * 0.17, 0.33, -0.08, 0.12, 0.12, 0.42, 0.25); // thighs
    R(s.lightGeo, rm.suit, sx * 0.19, 0.12, 0.02, 0.1, 0.38, 0.11, -0.5); // shins
    R(s.lightGeo, rm.suit, sx * 0.2, 0.68, 0.22, 0.09, 0.09, 0.42, 0.55); // arms
    R(s.lightGeo, rm.skin, sx * 0.3, 0.5, 0.48, 0.07, 0.07, 0.08); // gloves on the bars
  }
  const helmet = new THREE.Mesh(rm.helmetGeo, rm.helmet);
  helmet.position.set(0, 0.92, 0.12);
  helmet.scale.set(1, 1, 1.15);
  helmet.castShadow = true;
  rider.add(helmet);
  rider.visible = false;
  L.add(rider);
  // shared-interface placeholders (no doors / panels on a bike)
  const door = new THREE.Group();
  L.add(door);
  const detachables = {} as Record<PartId, THREE.Group>;
  for (const id of ['bumperF', 'bumperR', 'hood', 'trunk', 'door', 'headL', 'headR', 'tailL', 'tailR'] as PartId[]) detachables[id] = id === 'door' ? door : new THREE.Group();
  const basePositions = new Float32Array((geo.attributes.position as THREE.BufferAttribute).array);
  return { root, body, bodyMat, cabin, wheels, wheelSpin, door, tailMat, lightBar: null, basePositions, detachables, lodMid, lodFar, lean, rider, wheelMap: [0, 2] };
}

let boatMats: { deck: THREE.MeshStandardMaterial; trim: THREE.MeshStandardMaterial; motor: THREE.MeshStandardMaterial; seat: THREE.MeshStandardMaterial; navR: THREE.MeshBasicMaterial; navG: THREE.MeshBasicMaterial; head: THREE.SphereGeometry } | null = null;

/** Speedboat hull: a box sculpted into a V-bottom with a pointed, raised bow (shared per model). */
function boatHullGeometry(hx: number, hy: number, hz: number): THREE.BufferGeometry {
  let g: THREE.BufferGeometry = new THREE.BoxGeometry(hx * 2, hy * 2, hz * 2, 6, 3, 16);
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const u = (z + hz) / (2 * hz); // 0 stern .. 1 bow
    const t = (y + hy) / (2 * hy); // 0 keel .. 1 gunwale
    const bow = Math.max(0, (u - 0.5) / 0.5);
    let w = 1 - Math.pow(bow, 1.7) * 0.96; // pointed bow
    w *= 0.28 + 0.72 * Math.min(1, t * 1.7); // V-bottom (deadrise)
    const ny = y + t * 0.14 * bow * bow + (1 - t) * 0.5 * Math.pow(Math.max(0, (u - 0.62) / 0.38), 2); // sheer + forefoot rise
    pos.setXYZ(i, x * w, ny, z);
  }
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  g = mergeVertices(g);
  g.computeVertexNormals();
  return g;
}

/**
 * Boats (original designs): sculpted V-hull (dentable), teak deck, centre console with a
 * windscreen, seats, an outboard motor and a standing pilot. The police launch adds a
 * T-top with a light bar.
 */
export function buildBoatMesh(cfg: VehicleConfig, color: number): VehicleMeshParts {
  const s = getShared();
  boatMats ??= {
    deck: new THREE.MeshStandardMaterial({ color: 0x9a7048, roughness: 0.8 }),
    trim: new THREE.MeshStandardMaterial({ color: 0x1d2a3a, roughness: 0.5 }),
    motor: new THREE.MeshStandardMaterial({ color: 0x141518, roughness: 0.35, metalness: 0.3 }),
    seat: new THREE.MeshStandardMaterial({ color: 0xe9e4d8, roughness: 0.7 }),
    navR: new THREE.MeshBasicMaterial({ color: 0xff2a2a, toneMapped: false }),
    navG: new THREE.MeshBasicMaterial({ color: 0x2aff6a, toneMapped: false }),
    head: new THREE.SphereGeometry(0.13, 12, 8),
  };
  riderMats ??= {
    suit: new THREE.MeshStandardMaterial({ color: 0x1d1f23, roughness: 0.55 }),
    helmet: new THREE.MeshPhysicalMaterial({ color: 0x111214, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.05 }),
    skin: new THREE.MeshStandardMaterial({ color: 0x9a6b4f, roughness: 0.8 }),
    helmetGeo: new THREE.SphereGeometry(0.15, 14, 10),
  };
  const bm = boatMats, rm = riderMats;
  const police = !!cfg.boat?.police;
  const [hx, hy, hz] = cfg.halfExtents;
  const root = new THREE.Group();
  root.name = `vehicle-${cfg.id}`;
  let hullGeo = s.bodyGeos.get(cfg.id);
  if (!hullGeo) {
    hullGeo = boatHullGeometry(hx, hy, hz);
    s.bodyGeos.set(cfg.id, hullGeo);
  }
  const geo = hullGeo.clone();
  const bodyMat = new THREE.MeshPhysicalMaterial({ color, roughness: 0.25, metalness: 0.05, clearcoat: 1, clearcoatRoughness: 0.05 });
  const body = new THREE.Mesh(geo, bodyMat);
  body.castShadow = true;
  root.add(body);
  const lodMid: THREE.Object3D[] = [];
  const lodFar: THREE.Object3D[] = [];
  const add = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, rx = 0, parent: THREE.Object3D = root) => {
    const o = new THREE.Mesh(g, m);
    o.position.set(x, y, z);
    o.scale.set(sx, sy, sz);
    o.rotation.x = rx;
    o.castShadow = true;
    parent.add(o);
    return o;
  };
  const top = hy; // gunwale height (local)
  // accent stripe along the topsides + boot stripe
  for (const sx of [-1, 1]) {
    add(s.lightGeo, police ? bm.seat : bm.trim, sx * (hx - 0.02), top - 0.18, -0.5, 0.04, 0.12, hz * 1.15);
  }
  // deck (aft 70%), console, windscreen, seats, bench
  add(s.lightGeo, bm.deck, 0, top + 0.01, -hz * 0.28, hx * 1.7, 0.04, hz * 1.35);
  const consoleZ = cfg.body.cabinOffsetZ;
  const cabin = add(s.lightGeo, police ? bm.trim : bm.seat, 0, top + 0.4, consoleZ, 0.8, 0.8, 0.65);
  add(s.lightGeo, s.glass, 0, top + 0.95, consoleZ + 0.28, 0.85, 0.35, 0.03, -0.5);
  lodMid.push(add(s.lightGeo, bm.trim, 0, top + 0.82, consoleZ + 0.18, 0.12, 0.12, 0.05)); // wheel
  for (const sx of [-0.45, 0.45]) lodMid.push(add(s.lightGeo, bm.seat, sx, top + 0.3, consoleZ - 1.0, 0.55, 0.4, 0.5));
  lodMid.push(add(s.lightGeo, bm.seat, 0, top + 0.25, -hz + 0.75, hx * 1.6, 0.35, 0.5));
  // bow rails
  for (const sx of [-1, 1]) {
    const rail = add(s.lightGeo, s.chrome, sx * hx * 0.55, top + 0.28, hz * 0.45, 0.03, 0.03, hz * 0.8);
    rail.rotation.y = -sx * 0.22;
    lodMid.push(rail);
  }
  // outboard motor on the transom
  lodFar.push(add(s.lightGeo, bm.motor, 0, top - 0.55, -hz - 0.28, 0.5, 1.15, 0.5));
  lodMid.push(add(s.lightGeo, bm.motor, 0, top + 0.2, -hz - 0.32, 0.62, 0.5, 0.75));
  // lights: masthead (white), nav (red port / green starboard), stern (tailMat)
  const hl = add(s.lightGeo, s.head, 0, top + 0.2, hz * 0.85, 0.12, 0.08, 0.12);
  add(s.lightGeo, bm.navR, hx * 0.5, top + 0.15, hz * 0.55, 0.06, 0.06, 0.1);
  add(s.lightGeo, bm.navG, -hx * 0.5, top + 0.15, hz * 0.55, 0.06, 0.06, 0.1);
  const tailMat = new THREE.MeshStandardMaterial({ color: 0x550000, emissive: 0xff1a1a, emissiveIntensity: 0.3 });
  const tl = add(s.lightGeo, tailMat, 0, top + 0.12, -hz + 0.05, 0.4, 0.06, 0.04);
  lodMid.push(hl, tl);
  let lightBar: VehicleMeshParts['lightBar'] = null;
  if (police) {
    // T-top: four posts and a roof over the console, light bar on top
    for (const sx of [-1, 1]) for (const dz of [-0.55, 0.45]) add(s.lightGeo, s.chrome, sx * 0.55, top + 0.95, consoleZ + dz, 0.05, 1.9, 0.05);
    add(s.lightGeo, bm.seat, 0, top + 1.92, consoleZ - 0.05, 1.3, 0.06, 1.3);
    const red = new THREE.MeshBasicMaterial({ color: 0xff2020, toneMapped: false });
    const blue = new THREE.MeshBasicMaterial({ color: 0x2060ff, toneMapped: false });
    for (const [xs, m] of [[-1, red], [1, blue]] as const) add(s.lightGeo, m, xs * 0.3, top + 2.02, consoleZ, 0.5, 0.12, 0.25);
    lightBar = { red, blue };
  }
  // pilot standing at the console
  const rider = new THREE.Group();
  const R = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number, rx = 0) => add(g, m, x, y, z, sx, sy, sz, rx, rider);
  const rz = consoleZ - 0.55;
  R(s.lightGeo, rm.suit, 0, top + 1.0, rz, 0.4, 0.55, 0.24, 0.1);
  for (const sx of [-1, 1]) {
    R(s.lightGeo, rm.suit, sx * 0.11, top + 0.42, rz, 0.15, 0.8, 0.16);
    R(s.lightGeo, rm.suit, sx * 0.23, top + 1.05, rz + 0.22, 0.09, 0.09, 0.45, -0.3);
    R(s.lightGeo, rm.skin, sx * 0.22, top + 0.9, rz + 0.45, 0.07, 0.07, 0.08);
  }
  const head = new THREE.Mesh(police ? rm.helmetGeo : bm.head, police ? rm.helmet : rm.skin);
  // resting on the shoulders (the torso box ends at top + 1.28), with a neck and a cap of hair
  head.position.set(0, top + (police ? 1.44 : 1.46), rz + 0.02);
  head.castShadow = true;
  rider.add(head);
  if (!police) {
    R(s.lightGeo, rm.skin, 0, top + 1.31, rz + 0.01, 0.1, 0.12, 0.1);
    R(bm.head, rm.suit, 0, top + 1.5, rz - 0.01, 1.06, 0.8, 1.06);
  }
  rider.visible = false;
  root.add(rider);
  const door = new THREE.Group();
  root.add(door);
  const detachables = {} as Record<PartId, THREE.Group>;
  for (const id of ['bumperF', 'bumperR', 'hood', 'trunk', 'door', 'headL', 'headR', 'tailL', 'tailR'] as PartId[]) detachables[id] = id === 'door' ? door : new THREE.Group();
  const basePositions = new Float32Array((geo.attributes.position as THREE.BufferAttribute).array);
  return { root, body, bodyMat, cabin, wheels: [], wheelSpin: [], door, tailMat, lightBar, basePositions, detachables, lodMid, lodFar, rider };
}

let svcMats: { red: THREE.MeshStandardMaterial; white: THREE.MeshStandardMaterial } | null = null;
function serviceMats() {
  return svcMats ??= {
    red: new THREE.MeshStandardMaterial({ color: 0xd11a1a, roughness: 0.5 }),
    white: new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.5 }),
  };
}

export function buildVehicleMesh(cfg: VehicleConfig, color: number): VehicleMeshParts {
  if (cfg.plane) return buildPlaneMesh(cfg, color);
  if (cfg.tank) return buildTankMesh(cfg, color);
  if (cfg.heli) return buildHeliMesh(cfg, color);
  if (cfg.boat) return buildBoatMesh(cfg, color);
  if (cfg.bike) return cfg.body.style === 'scooter' ? buildScooterMesh(cfg, color) : buildBikeMesh(cfg, color);
  if (cfg.body.style === 'auto') return buildAutoMesh(cfg, color);
  if (cfg.body.style === 'bus') return buildBusMesh(cfg, color);
  const s = getShared();
  const [hx, hy, hz] = cfg.halfExtents;
  const root = new THREE.Group();
  root.name = `vehicle-${cfg.id}`;

  const style = cfg.body.style as BodyStyle;
  const lodMid: THREE.Object3D[] = [];
  const lodFar: THREE.Object3D[] = [];
  const prof = cfg.body.jeep ? JEEP_PROFILE : PROFILES[style] ?? PROFILES.sedan;
  const top = (z: number) => topAt(prof, hy, z / hz);
  // Body: a subdivided box sculpted into a car shape (smooth-shaded, dentable); each vehicle
  // gets its own copy of the cached shape.
  let bodyGeo = s.bodyGeos.get(cfg.id);
  if (!bodyGeo) {
    let g: THREE.BufferGeometry = new THREE.BoxGeometry(hx * 2, hy * 2, hz * 2, 8, 4, 18);
    sculptBody((g.attributes.position as THREE.BufferAttribute).array as Float32Array, hx, hy, hz, prof);
    g.deleteAttribute('uv');
    g.deleteAttribute('normal');
    g = mergeVertices(g);
    g.computeVertexNormals();
    bodyGeo = g;
    s.bodyGeos.set(cfg.id, bodyGeo);
  }
  const geo = bodyGeo.clone();
  // clear-coated paint: a glossy layer over the metallic base reflects the sky
  const bodyMat = new THREE.MeshPhysicalMaterial({ color, roughness: 0.38, metalness: 0.45, clearcoat: 1, clearcoatRoughness: 0.07, envMapIntensity: 1.2 });
  const body = new THREE.Mesh(geo, bodyMat);
  body.castShadow = true;
  body.receiveShadow = true;
  root.add(body);

  // cabin: dark glass greenhouse with a body-coloured roof on top
  const cabBase = top(cfg.body.cabinOffsetZ) - 0.03;
  const cabin = new THREE.Mesh(cabinGeometry(cfg), s.glass);
  cabin.position.set(0, cabBase + cfg.body.cabinHeight / 2, cfg.body.cabinOffsetZ);
  cabin.castShadow = true;
  root.add(cabin);
  if (style !== 'truck') {
    const { top: tk, shift } = cabinTaper(cfg.body.jeep ? 'jeep' : style);
    const roof = new THREE.Mesh(s.lightGeo, bodyMat);
    roof.scale.set(hx * 1.7 * 0.84 * 0.97, 0.05, cfg.body.cabinLength * tk * 0.9);
    roof.position.set(0, cabBase + cfg.body.cabinHeight + 0.02, cfg.body.cabinOffsetZ + shift);
    roof.castShadow = true;
    root.add(roof);
  }
  if (style === 'taxi') addTaxiExtras(root, cfg, cabBase, lodMid);
  if (cfg.body.jeep) addPoliceJeepExtras(root, cfg, cabBase, lodMid);
  else if (style === 'police') {
    // white doors on the police cruiser
    for (const side of [-1, 1]) {
      const panel = new THREE.Mesh(s.lightGeo, s.policeDoor);
      panel.scale.set(0.02, hy * 1.2, hz * 0.85);
      panel.position.set(side * (hx * (1 - prof.tumble * 0.3) + 0.005), -0.02, -0.1);
      root.add(panel);
    }
  }
  // mirrors
  for (const side of [-1, 1]) {
    const mir = new THREE.Mesh(s.lightGeo, bodyMat);
    mir.scale.set(0.18, 0.1, 0.12);
    mir.position.set(side * (hx * 0.93 + 0.08), cabBase + 0.12, cfg.body.cabinOffsetZ + cfg.body.cabinLength * 0.38);
    root.add(mir);
    lodMid.push(mir);
  }
  // grille / lower intake, exhaust tips
  const endW = hx * (1 - 0.8 * prof.round);
  const grille = new THREE.Mesh(s.lightGeo, s.trim);
  grille.scale.set(endW * 1.3, Math.max(0.1, hy * 0.32), 0.05);
  grille.position.set(0, -hy * 0.35, hz * 0.985);
  root.add(grille);
  lodMid.push(grille);
  for (const side of [-1, 1]) {
    const ex = new THREE.Mesh(s.exhaustGeo, s.chrome);
    ex.position.set(side * endW * 0.55, -hy * 0.62, -hz - 0.04);
    root.add(ex);
    lodMid.push(ex);
  }
  // rear wing on the supercar, a lip spoiler on the sports car
  if (style === 'super' || style === 'sports') {
    const tz = -hz * 0.9;
    const ty = top(tz);
    const wing = new THREE.Mesh(s.lightGeo, style === 'super' ? s.trim : bodyMat);
    if (style === 'super') {
      wing.scale.set(endW * 2.1, 0.05, 0.38);
      wing.position.set(0, ty + 0.32, tz);
      for (const side of [-1, 1]) {
        const post = new THREE.Mesh(s.lightGeo, s.trim);
        post.scale.set(0.05, 0.3, 0.12);
        post.position.set(side * endW * 0.6, ty + 0.16, tz);
        root.add(post);
        lodMid.push(post);
      }
    } else {
      wing.scale.set(endW * 1.8, 0.05, 0.16);
      wing.position.set(0, ty + 0.05, -hz + 0.1);
      wing.rotation.x = -0.2;
    }
    root.add(wing);
    lodMid.push(wing);
  }

  // Driver door (visual flap that swings open on enter/exit)
  const door = new THREE.Group();
  door.position.set(hx + 0.01, 0.05, cfg.body.cabinOffsetZ + cfg.body.cabinLength * 0.45);
  const doorMesh = new THREE.Mesh(s.lightGeo, bodyMat);
  doorMesh.scale.set(0.05, hy * 1.5, 1.05);
  doorMesh.position.set(0, 0, -0.52);
  door.add(doorMesh);
  root.add(door);

  // Breakable parts. Each sits in a hinge group so damage can loosen it before it falls off.
  const hinge = (x: number, y: number, z: number, child: THREE.Object3D, cx = 0, cy = 0, cz = 0) => {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    child.position.set(cx, cy, cz);
    g.add(child);
    root.add(g);
    return g;
  };
  // Bumpers: hinged at the driver-side end so they sag at the other end
  const bumper = (zs: number) => {
    const m = new THREE.Mesh(s.lightGeo, s.trim);
    m.scale.set(endW * 2.06, 0.16, 0.12);
    return hinge(endW, -hy + 0.16, zs * (hz + 0.02), m, -endW, 0, 0);
  };
  const bumperF = bumper(1), bumperR = bumper(-1);
  // Hood and trunk lids: thin body-coloured panels hinged at the windscreen / rear window
  const cabFront = cfg.body.cabinOffsetZ + cfg.body.cabinLength / 2;
  const cabRear = cfg.body.cabinOffsetZ - cfg.body.cabinLength / 2;
  const hoodLen = Math.max(0.3, hz - cabFront - 0.04);
  const trunkLen = Math.min(1.4, Math.max(0.3, cabRear + hz - 0.04));
  // lids follow the sculpted hood / trunk slope (the hinge group itself is what loosens)
  const lid = (len: number, drop: number, dir: number) => {
    const m = new THREE.Mesh(s.lightGeo, bodyMat);
    const run = Math.hypot(len, drop);
    m.scale.set(hx * 1.62, 0.03, run);
    m.rotation.x = dir * Math.atan2(drop, len);
    m.castShadow = true;
    return m;
  };
  const hoodDrop = top(cabFront) - top(hz - 0.05);
  const hood = hinge(0, top(cabFront) + 0.015, cabFront, lid(hoodLen, hoodDrop, 1), 0, -hoodDrop / 2, hoodLen / 2);
  const trunkHinge = -hz + 0.04 + trunkLen;
  const trunkDrop = top(trunkHinge) - top(-hz + 0.05);
  const trunk = hinge(0, top(trunkHinge) + 0.015, trunkHinge, lid(trunkLen, trunkDrop, -1), 0, -trunkDrop / 2, -trunkLen / 2);

  // Lights
  const light = (mat: THREE.Material, x: number, y: number, z: number, sx: number) => {
    const m = new THREE.Mesh(s.lightGeo, mat);
    m.scale.set(sx, 0.12, 0.05);
    return hinge(x, y, z, m);
  };
  // lights sit below the sculpted nose/tail line and inside the rounded corners
  const headY = Math.min(hy * 0.35, top(hz) - 0.12);
  const tailY = Math.min(hy * 0.4, top(-hz) - 0.1);
  const lx = endW - 0.26;
  const headL = light(s.head, lx, headY, hz * 0.985 + 0.01, 0.34);
  const headR = light(s.head, -lx, headY, hz * 0.985 + 0.01, 0.34);
  const tailMat = new THREE.MeshStandardMaterial({ color: 0x550000, emissive: 0xff1a1a, emissiveIntensity: 0.3 });
  const tailL = light(tailMat, lx, tailY, -hz * 0.985 - 0.01, 0.36);
  const tailR = light(tailMat, -lx, tailY, -hz * 0.985 - 0.01, 0.36);

  let lightBar: VehicleMeshParts['lightBar'] = null;
  if (cfg.body.style === 'police' || cfg.service) {
    const red = new THREE.MeshBasicMaterial({ color: 0xff2020, toneMapped: false });
    const blue = new THREE.MeshBasicMaterial({ color: 0x2060ff, toneMapped: false });
    const y = hy + cfg.body.cabinHeight + 0.06;
    const wide = cfg.service ? 1.3 : cfg.body.jeep ? 1.45 : 1;
    for (const [xs, m] of [[-1, red], [1, blue]] as const) {
      const bar = new THREE.Mesh(s.lightGeo, m);
      bar.scale.set(0.5 * wide, 0.1, 0.22);
      bar.position.set(xs * 0.27 * wide, y, cfg.body.cabinOffsetZ);
      root.add(bar);
    }
    lightBar = { red, blue };
    if (cfg.service === 'medical') lightBar = { red, blue, on: [0xff2020, 0xffffff], off: [0x401010, 0x505050] };
    if (cfg.service === 'fire') lightBar = { red, blue, on: [0xff2020, 0xffb020], off: [0x401010, 0x403010] };
  }
  if (cfg.service) {
    // livery: a stripe down each side (+ red crosses on the ambulance box, a ladder on the engine)
    const stripeMat = cfg.service === 'medical' ? serviceMats().red : serviceMats().white;
    for (const side of [-1, 1]) {
      const st = new THREE.Mesh(s.lightGeo, stripeMat);
      st.scale.set(0.02, 0.16, hz * 1.9);
      st.position.set(side * (hx + 0.012), -hy * 0.15, 0);
      root.add(st);
      if (cfg.service === 'medical') {
        for (const [w, h] of [[0.75, 0.22], [0.22, 0.75]]) {
          const cr = new THREE.Mesh(s.lightGeo, serviceMats().red);
          cr.scale.set(0.02, h, w);
          cr.position.set(side * (hx + 0.014), hy * 0.4, -hz * 0.35);
          root.add(cr);
          lodMid.push(cr);
        }
      }
    }
    if (cfg.service === 'fire') {
      const ladder = new THREE.Group();
      const len = hz * 1.35;
      for (const sx of [-0.32, 0.32]) {
        const rail = new THREE.Mesh(s.lightGeo, s.chrome);
        rail.scale.set(0.06, 0.06, len);
        rail.position.set(sx, 0, 0);
        ladder.add(rail);
      }
      for (let k = 0; k < 9; k++) {
        const rung = new THREE.Mesh(s.lightGeo, s.chrome);
        rung.scale.set(0.64, 0.04, 0.04);
        rung.position.set(0, 0, -len / 2 + (k + 0.5) * (len / 9));
        ladder.add(rung);
      }
      ladder.position.set(0, top(-hz * 0.3) + 0.12, -hz * 0.22);
      root.add(ladder);
      lodMid.push(ladder);
      // hose reel on the back
      const reel = new THREE.Mesh(s.exhaustGeo, serviceMats().white);
      reel.scale.set(6, 6, 3);
      reel.rotation.y = Math.PI / 2;
      reel.position.set(0, 0.1, -hz - 0.1);
      root.add(reel);
      lodMid.push(reel);
    }
  }

  // Wheels: pivot (steering) -> spin (rolling) -> meshes
  const wheels: THREE.Group[] = [];
  const wheelSpin: THREE.Object3D[] = [];
  const positions: [number, number][] = [
    [cfg.wheelX, cfg.wheelFrontZ],
    [-cfg.wheelX, cfg.wheelFrontZ],
    [cfg.wheelX, cfg.wheelRearZ],
    [-cfg.wheelX, cfg.wheelRearZ],
  ];
  for (const [x, z] of positions) {
    const pivot = new THREE.Group();
    pivot.position.set(x, cfg.wheelY - cfg.suspensionRest, z);
    const spin = new THREE.Group();
    const tire = new THREE.Mesh(s.wheelGeo, s.tire);
    tire.scale.set(cfg.wheelWidth, cfg.wheelRadius, cfg.wheelRadius);
    tire.castShadow = true;
    const rim = new THREE.Mesh(s.rimGeo, s.rim);
    rim.scale.set(cfg.wheelWidth, cfg.wheelRadius, cfg.wheelRadius);
    spin.add(tire, rim);
    lodMid.push(rim);
    lodFar.push(tire);
    pivot.add(spin);
    root.add(pivot);
    wheels.push(pivot);
    wheelSpin.push(spin);
  }

  const basePositions = new Float32Array((geo.attributes.position as THREE.BufferAttribute).array);
  const detachables: Record<PartId, THREE.Group> = { bumperF, bumperR, hood, trunk, door, headL, headR, tailL, tailR };
  // small lights vanish at mid range, bumpers/lids/door at long range (their child meshes,
  // so a part that broke off, i.e. a hidden hinge group, stays hidden either way)
  for (const g of [headL, headR, tailL, tailR]) lodMid.push(g.children[0]);
  for (const g of [bumperF, bumperR, hood, trunk, door]) lodFar.push(g.children[0]);
  // the body rides on the springs: move everything except the wheels into a sprung group
  const sprung = new THREE.Group();
  sprung.name = 'sprung';
  for (const ch of [...root.children]) if (!wheels.includes(ch as THREE.Group)) sprung.add(ch);
  root.add(sprung);
  return { root, body, bodyMat, cabin, wheels, wheelSpin, door, tailMat, lightBar, basePositions, detachables, lodMid, lodFar, sprung };
}

const tmpV = new THREE.Vector3();
/**
 * Pushes body vertices near `localPoint` inward along `localDir`. The displacement
 * depends only on vertex position, so duplicated edge vertices stay welded.
 */
export function dentBody(parts: VehicleMeshParts, localPoint: THREE.Vector3, localDir: THREE.Vector3, strength: number, radius = 0.9): void {
  const pos = parts.body.geometry.attributes.position as THREE.BufferAttribute;
  const arr = pos.array as Float32Array;
  const base = parts.basePositions;
  const maxDent = 0.35;
  for (let i = 0; i < pos.count; i++) {
    const ix = i * 3;
    tmpV.set(arr[ix], arr[ix + 1], arr[ix + 2]);
    const d = tmpV.distanceTo(localPoint);
    if (d > radius) continue;
    const f = (1 - d / radius) ** 2 * strength;
    arr[ix] += localDir.x * f;
    arr[ix + 1] += localDir.y * f * 0.5;
    arr[ix + 2] += localDir.z * f;
    // clamp total displacement so the car doesn't fold inside out
    const bx = base[ix], by = base[ix + 1], bz = base[ix + 2];
    const dx = arr[ix] - bx, dy = arr[ix + 1] - by, dz = arr[ix + 2] - bz;
    const len = Math.hypot(dx, dy, dz);
    if (len > maxDent) {
      const k = maxDent / len;
      arr[ix] = bx + dx * k;
      arr[ix + 1] = by + dy * k;
      arr[ix + 2] = bz + dz * k;
    }
  }
  pos.needsUpdate = true;
  parts.body.geometry.computeVertexNormals();
}

export function resetBody(parts: VehicleMeshParts): void {
  const pos = parts.body.geometry.attributes.position as THREE.BufferAttribute;
  (pos.array as Float32Array).set(parts.basePositions);
  pos.needsUpdate = true;
  parts.body.geometry.computeVertexNormals();
}

export function disposeVehicleMesh(parts: VehicleMeshParts): void {
  parts.body.geometry.dispose();
  parts.bodyMat.dispose();
  parts.tailMat.dispose();
  parts.lightBar?.red.dispose();
  parts.lightBar?.blue.dispose();
}
