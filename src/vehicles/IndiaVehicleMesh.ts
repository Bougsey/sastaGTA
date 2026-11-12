import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { VehicleConfig } from './configs';
import type { PartId } from './parts';
import type { VehicleMeshParts } from './VehicleMesh';
import { vehicleShared } from './VehicleMesh';
import { autoScheme, BUS_BOARDS, busBoardLang, busScheme, LIVERY, POLICE_DECAL, POLICE_JEEP } from './liveries';
import type { BodyProfile } from './bodyShape';
import { vehicleModel, type VehicleModel } from './vehicleModels';
import { loadSignFonts } from '../world/signs/SignAtlas';

/**
 * India content kit vehicle meshes (original low-poly designs, no real makes or badges):
 * the three-wheel autorickshaw, the step-through scooter (bike lean rig), the single-decker
 * city bus, and the cab's yellow roof + roof sign. Local frame as in VehicleMesh: +Z forward,
 * +Y up, +X = driver side, origin at the chassis centre.
 */

const PART_LIST: PartId[] = ['bumperF', 'bumperR', 'hood', 'trunk', 'door', 'headL', 'headR', 'tailL', 'tailR'];

/** solid colour materials shared between vehicles (cached per colour; never disposed per car) */
const flatMats = new Map<string, THREE.MeshStandardMaterial>();
function flat(color: number, roughness = 0.55, metalness = 0.1, side: THREE.Side = THREE.FrontSide): THREE.MeshStandardMaterial {
  const key = `${color}|${roughness}|${metalness}|${side}`;
  let m = flatMats.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness, metalness, side });
    flatMats.set(key, m);
  }
  return m;
}

let geoCache: { canopy: THREE.BufferGeometry; head: THREE.SphereGeometry; sign: THREE.BufferGeometry } | null = null;
function geos() {
  if (geoCache) return geoCache;
  // a half cylinder along Z (arched roof), unit radius / length
  const canopy = new THREE.CylinderGeometry(1, 1, 1, 16, 1, true, Math.PI / 2, Math.PI).rotateX(Math.PI / 2);
  // cab roof sign: a small wedge-topped box
  const sign = new THREE.BoxGeometry(1, 1, 1, 1, 1, 1);
  geoCache = { canopy, head: new THREE.SphereGeometry(0.11, 12, 8), sign };
  return geoCache;
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** a sculpted, welded box (smooth-shaded) for dentable bodies */
function sculpted(w: number, h: number, l: number, seg: [number, number, number], fn: (x: number, y: number, z: number) => [number, number, number]): THREE.BufferGeometry {
  let g: THREE.BufferGeometry = new THREE.BoxGeometry(w, h, l, seg[0], seg[1], seg[2]);
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const [x, y, z] = fn(pos.getX(i), pos.getY(i), pos.getZ(i));
    pos.setXYZ(i, x, y, z);
  }
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  g = mergeVertices(g);
  g.computeVertexNormals();
  return g;
}

function makeWheel(cfg: VehicleConfig, x: number, z: number, lodMid: THREE.Object3D[], lodFar: THREE.Object3D[]): { pivot: THREE.Group; spin: THREE.Group } {
  const s = vehicleShared();
  const pivot = new THREE.Group();
  pivot.position.set(x, cfg.wheelY - cfg.suspensionRest, z);
  const spin = new THREE.Group();
  const tire = new THREE.Mesh(s.wheelGeo, s.tire);
  tire.scale.set(cfg.wheelWidth, cfg.wheelRadius, cfg.wheelRadius);
  tire.castShadow = true;
  const rim = new THREE.Mesh(s.rimGeo, s.rim);
  rim.scale.set(cfg.wheelWidth, cfg.wheelRadius, cfg.wheelRadius);
  spin.add(tire, rim);
  pivot.add(spin);
  lodMid.push(rim);
  lodFar.push(tire);
  return { pivot, spin };
}

type Adder = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, sx?: number, sy?: number, sz?: number, rx?: number, parent?: THREE.Object3D) => THREE.Mesh;
function adder(defaultParent: THREE.Object3D): Adder {
  return (geo, mat, x, y, z, sx = 1, sy = 1, sz = 1, rx = 0, parent = defaultParent) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.scale.set(sx, sy, sz);
    m.rotation.x = rx;
    m.castShadow = true;
    parent.add(m);
    return m;
  };
}

/** a breakable part: hinge group + one child mesh */
function hinge(parent: THREE.Object3D, mat: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const m = new THREE.Mesh(vehicleShared().lightGeo, mat);
  m.scale.set(sx, sy, sz);
  g.add(m);
  parent.add(g);
  return g;
}

const DRIVER_SHIRTS = [0xb9a77a, 0xa89a6c, 0xe8e8e8, 0x3a5a8a, 0x8a3a3a];
const SKIN = [0x8a5a3c, 0x6e4630, 0xa06a45, 0x5a3520];
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];

/** a seated driver / rider (shown while someone is driving) */
function seatedFigure(parent: THREE.Object3D, seatY: number, seatZ: number, handY: number, handZ: number, footY: number, footZ: number, helmet: boolean): THREE.Group {
  const s = vehicleShared();
  const rider = new THREE.Group();
  const shirt = flat(pick(DRIVER_SHIRTS), 0.85, 0);
  const pants = flat(0x2b2b30, 0.85, 0);
  const skin = flat(pick(SKIN), 0.7, 0);
  const R = adder(rider);
  const box = s.lightGeo;
  R(box, pants, 0, seatY + 0.08, seatZ, 0.34, 0.16, 0.3); // hips
  R(box, shirt, 0, seatY + 0.42, seatZ + 0.02, 0.36, 0.5, 0.22, 0.12); // torso
  for (const sx of [-1, 1]) {
    // thighs forward, shins down to the floor
    const kneeZ = seatZ + 0.38;
    R(box, pants, sx * 0.11, seatY + 0.1, (seatZ + kneeZ) / 2, 0.12, 0.12, 0.42);
    const shinLen = Math.max(0.15, seatY + 0.1 - footY);
    R(box, pants, sx * 0.11, footY + shinLen / 2, (kneeZ + footZ) / 2, 0.1, shinLen, 0.1);
    // arms to the bars
    const sy = seatY + 0.6, sz = seatZ + 0.05;
    const dy = handY - sy, dz = handZ - sz;
    const len = Math.hypot(dy, dz);
    const arm = R(box, shirt, sx * 0.21, (sy + handY) / 2, (sz + handZ) / 2, 0.08, 0.08, len);
    arm.rotation.x = -Math.atan2(dy, dz);
    R(box, skin, sx * 0.21, handY, handZ, 0.07, 0.07, 0.08);
  }
  const head = new THREE.Mesh(geos().head, helmet ? flat(0x1a1a1a, 0.3, 0.2) : skin);
  head.position.set(0, seatY + 0.8, seatZ + 0.05);
  head.scale.set(1, 1.1, 1.05);
  head.castShadow = true;
  rider.add(head);
  rider.visible = false;
  parent.add(rider);
  return rider;
}

// ------------------------------------------------------------------ autorickshaw
/**
 * Three-wheeler: a tub that narrows to a cowl over the single front wheel, an arched canvas
 * canopy on thin pillars, open sides, a bench seat for three, handlebar steering and a driver.
 * The physics base has four raycast wheels; the single front wheel follows raycast 0.
 */
/** The auto-rickshaw from its Blender model (public/assets3d/vehicles/auto.glb). */
function buildAutoFromModel(cfg: VehicleConfig, color: number, model: VehicleModel): VehicleMeshParts {
  const s = vehicleShared();
  const scheme = autoScheme(color);
  const root = new THREE.Group();
  root.name = `vehicle-${cfg.id}`;
  const sprung = new THREE.Group();
  sprung.name = 'sprung';
  root.add(sprung);
  const add = adder(sprung);
  const lodMid: THREE.Object3D[] = [];
  const lodFar: THREE.Object3D[] = [];
  const G = -(cfg.suspensionRest + cfg.wheelRadius - cfg.wheelY); // ground level (local); the model's origin is on the ground
  // dentable painted body (its own geometry per vehicle), baked to chassis space
  const key = `${cfg.id}-glb`;
  let bodyGeo = s.bodyGeos.get(key);
  if (!bodyGeo) {
    bodyGeo = model.get('body')!.clone().translate(0, G, 0);
    s.bodyGeos.set(key, bodyGeo);
  }
  const geo = bodyGeo.clone();
  const bodyMat = new THREE.MeshPhysicalMaterial({ color: scheme.lower, roughness: 0.4, metalness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.15 });
  const body = add(geo, bodyMat, 0, 0, 0);
  body.receiveShadow = true;
  const tailMat = new THREE.MeshStandardMaterial({ color: 0x550000, emissive: 0xff1a1a, emissiveIntensity: 0.3 });
  const mats: Record<string, THREE.Material> = {
    upper: flat(scheme.upper, 0.45, 0.2), canopy: flat(scheme.canopy, 0.9, 0, THREE.DoubleSide), glass: s.glass,
    trim: s.trim, chrome: s.chrome, seat: flat(0x2a1c18, 0.8, 0), head: s.head, tail: tailMat,
  };
  let cabin: THREE.Mesh = body;
  for (const [name, g] of model) {
    if (name === 'body' || !mats[name]) continue;
    const m = add(g, mats[name], 0, G, 0);
    if (name === 'canopy') { cabin = m; m.receiveShadow = true; }
    if (name === 'chrome' || name === 'seat') lodMid.push(m);
  }
  const rider = seatedFigure(sprung, G + 0.9, 0.18, G + 1.3, 0.6, G + 0.35, 0.75, false);
  const door = new THREE.Group();
  door.position.set(cfg.halfExtents[0], 0, 0.2);
  sprung.add(door);
  const detachables = {} as Record<PartId, THREE.Group>;
  for (const id of PART_LIST) {
    detachables[id] = id === 'door' ? door : new THREE.Group();
    if (id !== 'door') sprung.add(detachables[id]);
  }
  const wheels: THREE.Group[] = [];
  const wheelSpin: THREE.Object3D[] = [];
  for (const [x, z] of [[0, cfg.wheelFrontZ], [cfg.wheelX, cfg.wheelRearZ], [-cfg.wheelX, cfg.wheelRearZ]]) {
    const w = makeWheel(cfg, x, z, lodMid, lodFar);
    root.add(w.pivot);
    wheels.push(w.pivot);
    wheelSpin.push(w.spin);
  }
  const basePositions = new Float32Array((geo.attributes.position as THREE.BufferAttribute).array);
  return { root, body, bodyMat, cabin, wheels, wheelSpin, door, tailMat, lightBar: null, basePositions, detachables, lodMid, lodFar, sprung, rider, wheelMap: [0, 2, 3] };
}

export function buildAutoMesh(cfg: VehicleConfig, color: number): VehicleMeshParts {
  const model = vehicleModel(cfg.id);
  if (model) return buildAutoFromModel(cfg, color, model);
  const s = vehicleShared();
  const g = geos();
  const scheme = autoScheme(color);
  const root = new THREE.Group();
  root.name = `vehicle-${cfg.id}`;
  const sprung = new THREE.Group();
  sprung.name = 'sprung';
  root.add(sprung);
  const add = adder(sprung);
  const lodMid: THREE.Object3D[] = [];
  const lodFar: THREE.Object3D[] = [];
  const ride = cfg.suspensionRest + cfg.wheelRadius - cfg.wheelY;
  const G = -ride; // ground level (local)

  // dentable tub (lower colour)
  let tubGeo = s.bodyGeos.get(cfg.id);
  if (!tubGeo) {
    tubGeo = sculpted(1.3, 0.5, 2.5, [6, 2, 12], (x, y, z) => {
      const k = smooth(0.15, 1.25, z); // narrows toward the nose
      const t = (y + 0.25) / 0.5;
      return [x * (1 - 0.58 * k) * (1 - 0.04 * t), y, z * (1 - 0.03 * t)];
    });
    s.bodyGeos.set(cfg.id, tubGeo);
  }
  const geo = tubGeo.clone();
  const bodyMat = new THREE.MeshPhysicalMaterial({ color: scheme.lower, roughness: 0.4, metalness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.15 });
  const tubY = G + 0.55;
  const body = add(geo, bodyMat, 0, tubY, -0.08);
  body.receiveShadow = true;
  const upper = flat(scheme.upper, 0.45, 0.2);
  const canopyMat = flat(scheme.canopy, 0.9, 0, THREE.DoubleSide);
  const box = s.lightGeo;
  // yellow band along the tub's top edge + the front cowl / dash
  const tubTop = tubY + 0.25;
  for (const sx of [-1, 1]) add(box, upper, sx * 0.64, tubTop - 0.02, -0.45, 0.04, 0.1, 1.55);
  add(box, upper, 0, tubTop + 0.28, 0.98, 0.62, 0.62, 0.22, -0.12);
  // windscreen
  add(box, s.glass, 0, tubTop + 0.82, 0.86, 0.98, 0.5, 0.03, -0.22);
  // canopy: arched roof, back panel, pillars
  const canopyBase = tubTop + 0.55;
  const cabin = add(g.canopy, canopyMat, 0, canopyBase, -0.3, 0.7, 0.42, 2.1);
  cabin.receiveShadow = true;
  add(box, canopyMat, 0, tubTop + 0.4, -1.33, 1.34, 0.95, 0.04);
  for (const sx of [-1, 1]) {
    lodMid.push(add(box, s.trim, sx * 0.62, tubTop + 0.3, 0.72, 0.035, 0.62, 0.035));
    lodMid.push(add(box, s.trim, sx * 0.66, tubTop + 0.3, -0.38, 0.035, 0.62, 0.035));
  }
  // bench seat + backrest, driver's seat, handlebar on its column
  const seat = flat(0x2a1c18, 0.8, 0);
  add(box, seat, 0, tubTop - 0.02, -0.82, 1.1, 0.16, 0.5);
  add(box, seat, 0, tubTop + 0.22, -1.12, 1.1, 0.42, 0.1, 0.12);
  add(box, seat, 0, tubTop + 0.04, 0.22, 0.42, 0.12, 0.38);
  lodMid.push(add(box, s.trim, 0, tubTop + 0.2, 0.72, 0.05, 0.5, 0.05, -0.4));
  lodMid.push(add(box, s.chrome, 0, tubTop + 0.43, 0.6, 0.62, 0.035, 0.035));
  // front mudguard over the single wheel (lower colour)
  add(box, bodyMat, 0, G + cfg.wheelRadius * 2 + 0.06, cfg.wheelFrontZ, 0.2, 0.05, 0.5);
  // lights + bumpers (breakable)
  const headL = hinge(sprung, s.head, 0, tubTop + 0.32, 1.1, 0.16, 0.13, 0.04);
  const headR = new THREE.Group();
  sprung.add(headR);
  const tailMat = new THREE.MeshStandardMaterial({ color: 0x550000, emissive: 0xff1a1a, emissiveIntensity: 0.3 });
  const tailL = hinge(sprung, tailMat, 0.5, tubY + 0.05, -1.34, 0.14, 0.08, 0.03);
  const tailR = hinge(sprung, tailMat, -0.5, tubY + 0.05, -1.34, 0.14, 0.08, 0.03);
  const bumperR = hinge(sprung, s.trim, 0, G + 0.3, -1.36, 1.3, 0.08, 0.07);
  const bumperF = hinge(sprung, s.trim, 0, tubY - 0.12, 1.15, 0.5, 0.07, 0.06);
  lodMid.push(headL.children[0], tailL.children[0], tailR.children[0]);
  lodFar.push(bumperF.children[0], bumperR.children[0]);
  // the driver
  const rider = seatedFigure(sprung, tubTop + 0.1, 0.18, tubTop + 0.43, 0.6, tubY - 0.2, 0.75, false);
  const door = new THREE.Group();
  door.position.set(cfg.halfExtents[0], 0, 0.2);
  sprung.add(door);
  const detachables = {} as Record<PartId, THREE.Group>;
  for (const id of PART_LIST) detachables[id] = new THREE.Group();
  Object.assign(detachables, { bumperF, bumperR, headL, headR, tailL, tailR, door });
  for (const id of ['hood', 'trunk'] as PartId[]) sprung.add(detachables[id]);
  // wheels: one in front (raycast 0), two at the back (raycasts 2, 3)
  const wheels: THREE.Group[] = [];
  const wheelSpin: THREE.Object3D[] = [];
  for (const [x, z] of [[0, cfg.wheelFrontZ], [cfg.wheelX, cfg.wheelRearZ], [-cfg.wheelX, cfg.wheelRearZ]]) {
    const w = makeWheel(cfg, x, z, lodMid, lodFar);
    root.add(w.pivot);
    wheels.push(w.pivot);
    wheelSpin.push(w.spin);
  }
  const basePositions = new Float32Array((geo.attributes.position as THREE.BufferAttribute).array);
  return { root, body, bodyMat, cabin, wheels, wheelSpin, door, tailMat, lightBar: null, basePositions, detachables, lodMid, lodFar, sprung, rider, wheelMap: [0, 2, 3] };
}

// ------------------------------------------------------------------ scooter
/**
 * Step-through scooter on the bike lean rig: rounded rear cowl (the dentable body), flat
 * floorboard, leg shield, handlebar headset with the lamp, a long seat and an upright rider.
 */
/** The scooter from its Blender model (public/assets3d/vehicles/scooter.glb), on the bike lean rig. */
function buildScooterFromModel(cfg: VehicleConfig, color: number, model: VehicleModel): VehicleMeshParts {
  const s = vehicleShared();
  const root = new THREE.Group();
  root.name = `vehicle-${cfg.id}`;
  const ride = cfg.suspensionRest + cfg.wheelRadius - cfg.wheelY;
  const lean = new THREE.Group();
  lean.position.y = -ride;
  root.add(lean);
  const W = new THREE.Group();
  W.position.y = ride;
  lean.add(W);
  const L = new THREE.Group(); // ground level: the model's origin
  lean.add(L);
  const add = adder(L);
  const lodMid: THREE.Object3D[] = [];
  const lodFar: THREE.Object3D[] = [];
  const key = `${cfg.id}-glb`;
  let bodyGeo = s.bodyGeos.get(key);
  if (!bodyGeo) {
    bodyGeo = model.get('body')!.clone();
    s.bodyGeos.set(key, bodyGeo);
  }
  const geo = bodyGeo.clone();
  const bodyMat = new THREE.MeshPhysicalMaterial({ color, roughness: 0.3, metalness: 0.3, clearcoat: 1, clearcoatRoughness: 0.08 });
  const body = add(geo, bodyMat, 0, 0, 0);
  const tailMat = new THREE.MeshStandardMaterial({ color: 0x550000, emissive: 0xff1a1a, emissiveIntensity: 0.3 });
  const mats: Record<string, THREE.Material> = { trim: s.trim, chrome: s.chrome, seat: flat(0x2a1c18, 0.8, 0), head: s.head, tail: tailMat, glass: s.glass };
  let cabin: THREE.Mesh = body;
  for (const [name, g] of model) {
    if (name === 'body' || !mats[name]) continue;
    const m = add(g, mats[name], 0, 0, 0);
    if (name === 'seat') cabin = m;
    if (name === 'chrome' || name === 'glass') lodMid.push(m);
  }
  const wheels: THREE.Group[] = [];
  const wheelSpin: THREE.Object3D[] = [];
  for (const z of [cfg.wheelFrontZ, cfg.wheelRearZ]) {
    const w = makeWheel(cfg, 0, z, lodMid, lodFar);
    W.add(w.pivot);
    wheels.push(w.pivot);
    wheelSpin.push(w.spin);
  }
  const rider = seatedFigure(L, 0.68, -0.28, 0.99, 0.5, 0.33, 0.18, true);
  const door = new THREE.Group();
  L.add(door);
  const detachables = {} as Record<PartId, THREE.Group>;
  for (const id of PART_LIST) detachables[id] = id === 'door' ? door : new THREE.Group();
  const basePositions = new Float32Array((geo.attributes.position as THREE.BufferAttribute).array);
  return { root, body, bodyMat, cabin, wheels, wheelSpin, door, tailMat, lightBar: null, basePositions, detachables, lodMid, lodFar, lean, rider, wheelMap: [0, 2] };
}

export function buildScooterMesh(cfg: VehicleConfig, color: number): VehicleMeshParts {
  const model = vehicleModel(cfg.id);
  if (model && model.has('body')) return buildScooterFromModel(cfg, color, model);
  const s = vehicleShared();
  const root = new THREE.Group();
  root.name = `vehicle-${cfg.id}`;
  const ride = cfg.suspensionRest + cfg.wheelRadius - cfg.wheelY;
  // lean around the tyre contact patch (as the bike does): L is at ground level
  const lean = new THREE.Group();
  lean.position.y = -ride;
  root.add(lean);
  const W = new THREE.Group();
  W.position.y = ride;
  lean.add(W);
  const L = new THREE.Group();
  lean.add(L);
  const add = adder(L);
  const lodMid: THREE.Object3D[] = [];
  const lodFar: THREE.Object3D[] = [];
  const box = s.lightGeo;
  let cowlGeo = s.bodyGeos.get(cfg.id);
  if (!cowlGeo) {
    cowlGeo = sculpted(0.4, 0.34, 0.78, [4, 3, 8], (x, y, z) => {
      const u = z / 0.39, t = (y + 0.17) / 0.34;
      // bulbous sides, rounded tail, a little tuck at the top
      const k = Math.sqrt(Math.max(0.15, 1 - u * u * 0.7)) * (1 - 0.25 * t * t);
      return [x * k, y - 0.05 * u * u, z];
    });
    s.bodyGeos.set(cfg.id, cowlGeo);
  }
  const geo = cowlGeo.clone();
  const bodyMat = new THREE.MeshPhysicalMaterial({ color, roughness: 0.3, metalness: 0.3, clearcoat: 1, clearcoatRoughness: 0.08 });
  const body = add(geo, bodyMat, 0, 0.5, -0.3);
  add(box, s.trim, 0, 0.3, 0.12, 0.3, 0.05, 0.55); // floorboard
  add(box, bodyMat, 0, 0.62, 0.44, 0.42, 0.62, 0.06, -0.22); // leg shield
  lodMid.push(add(box, s.trim, 0, 0.8, 0.55, 0.06, 0.45, 0.06, -0.3)); // steering column
  add(box, bodyMat, 0, 1.0, 0.56, 0.5, 0.09, 0.14); // headset / handlebar cover
  lodMid.push(add(box, s.trim, 0, 0.99, 0.54, 0.66, 0.035, 0.035)); // grips
  add(box, bodyMat, 0, cfg.wheelRadius * 2 + 0.03, cfg.wheelFrontZ, 0.14, 0.05, 0.36); // front mudguard
  const cabin = add(box, flat(0x2a1c18, 0.8, 0), 0, 0.72, -0.25, 0.3, 0.09, 0.58); // seat
  lodMid.push(add(s.exhaustGeo, s.chrome, 0.15, 0.24, -0.45, 1.2, 1.2, 2.2));
  const hl = add(box, s.head, 0, 1.03, 0.64, 0.14, 0.09, 0.03);
  const tailMat = new THREE.MeshStandardMaterial({ color: 0x550000, emissive: 0xff1a1a, emissiveIntensity: 0.3 });
  const tl = add(box, tailMat, 0, 0.56, -0.7, 0.16, 0.05, 0.03);
  lodMid.push(hl, tl);
  const wheels: THREE.Group[] = [];
  const wheelSpin: THREE.Object3D[] = [];
  for (const z of [cfg.wheelFrontZ, cfg.wheelRearZ]) {
    const w = makeWheel(cfg, 0, z, lodMid, lodFar);
    W.add(w.pivot);
    wheels.push(w.pivot);
    wheelSpin.push(w.spin);
  }
  const rider = seatedFigure(L, 0.68, -0.28, 0.99, 0.5, 0.33, 0.18, true);
  const door = new THREE.Group();
  L.add(door);
  const detachables = {} as Record<PartId, THREE.Group>;
  for (const id of PART_LIST) detachables[id] = id === 'door' ? door : new THREE.Group();
  const basePositions = new Float32Array((geo.attributes.position as THREE.BufferAttribute).array);
  return { root, body, bodyMat, cabin, wheels, wheelSpin, door, tailMat, lightBar: null, basePositions, detachables, lodMid, lodFar, lean, rider, wheelMap: [0, 2] };
}

// ------------------------------------------------------------------ city bus
/**
 * Single-decker city bus: a long box body with rounded roof edges, a band of windows, two
 * door openings on the kerb side, a big windscreen, an amber destination board and a waist
 * stripe. Red in Mayanagri, blue-and-white in Udyana Nagara (see liveries.busScheme).
 */
export function buildBusMesh(cfg: VehicleConfig, color: number): VehicleMeshParts {
  const s = vehicleShared();
  const scheme = busScheme(color);
  const [hx, , hz] = cfg.halfExtents;
  const root = new THREE.Group();
  root.name = `vehicle-${cfg.id}`;
  const sprung = new THREE.Group();
  sprung.name = 'sprung';
  root.add(sprung);
  const add = adder(sprung);
  const lodMid: THREE.Object3D[] = [];
  const lodFar: THREE.Object3D[] = [];
  const ride = cfg.suspensionRest + cfg.wheelRadius - cfg.wheelY;
  const G = -ride;
  const double = cfg.body.bus === 'mh-double';
  const bot = G + 0.45, top = G + (double ? 4.65 : 3.3);
  const H = top - bot, cy = (top + bot) / 2;
  let bodyGeo = s.bodyGeos.get(cfg.id);
  if (!bodyGeo) {
    bodyGeo = sculpted(hx * 2, H, hz * 2, [6, 6, 24], (x, y, z) => {
      const t = (y + H / 2) / H;
      const e = Math.abs(z) / hz;
      // rounded roof edges and slightly rounded corners in plan
      const k = (1 - 0.07 * smooth(0.8, 1, t) ** 2) * (1 - 0.06 * smooth(0.9, 1, e));
      return [x * k, y - 0.05 * smooth(0.85, 1, e) * t, z];
    });
    s.bodyGeos.set(cfg.id, bodyGeo);
  }
  const geo = bodyGeo.clone();
  const bodyMat = new THREE.MeshPhysicalMaterial({ color: scheme.lower, roughness: 0.45, metalness: 0.25, clearcoat: 0.6, clearcoatRoughness: 0.2 });
  const body = add(geo, bodyMat, 0, cy, 0);
  body.receiveShadow = true;
  const box = s.lightGeo;
  const upper = flat(scheme.upper, 0.5, 0.15);
  const stripe = flat(scheme.stripe, 0.5, 0.15);
  const winBot = bot + 1.25, winTop = bot + 2.25;
  // window band (glass slightly proud of the body), the upper colour above it, the waist stripe
  const cabin = add(box, s.glass, 0, (winBot + winTop) / 2, -0.25, hx * 2 + 0.03, winTop - winBot, hz * 2 - 1.6);
  add(box, upper, 0, (winTop + top) / 2 - 0.08, 0, hx * 2 + 0.02, top - winTop - 0.12, hz * 2 - 0.25);
  add(box, stripe, 0, winBot - 0.1, 0, hx * 2 + 0.04, 0.12, hz * 2 + 0.02);
  // window pillars
  for (let z = -hz + 1.2; z < hz - 1.2; z += 1.35) {
    for (const sx of [-1, 1]) lodMid.push(add(box, upper, sx * (hx + 0.02), (winBot + winTop) / 2, z, 0.03, winTop - winBot, 0.12));
  }
  // windscreen + rear window, destination board
  add(box, s.glass, 0, bot + 1.65, hz + 0.01, hx * 1.76, 1.35, 0.04);
  add(box, s.glass, 0, bot + 1.9, -hz - 0.01, hx * 1.5, 0.8, 0.04);
  // the upper deck of the double-decker: a second window band with pillars, a waist stripe
  if (double) {
    const w2b = bot + 2.75, w2t = bot + 3.75;
    add(box, s.glass, 0, (w2b + w2t) / 2, 0, hx * 2 + 0.03, w2t - w2b, hz * 2 - 0.5);
    for (let z = -hz + 0.8; z < hz - 0.6; z += 1.35) {
      for (const sx of [-1, 1]) lodMid.push(add(box, upper, sx * (hx + 0.02), (w2b + w2t) / 2, z, 0.03, w2t - w2b, 0.12));
    }
    add(box, stripe, 0, w2b - 0.12, 0, hx * 2 + 0.04, 0.1, hz * 2 + 0.02);
  }
  // destination board in the local script (amber on black), the operator's name on both sides
  const lang = busBoardLang(cfg.id, color);
  lodMid.push(add(box, destBoard(lang, Math.floor(Math.random() * BUS_BOARDS[lang].stops.length)), 0, top - 0.34, hz + 0.02, hx * 1.6, 0.34, 0.04));
  decalGeo ??= new THREE.PlaneGeometry(1, 1);
  for (const sx of [-1, 1]) {
    const d = add(decalGeo, operatorDecal(lang, scheme.lower), sx * (hx + 0.03), winBot - 0.42, -0.4, hz * 0.9, 0.32, 1);
    d.rotation.y = sx * Math.PI / 2;
    d.castShadow = false;
    lodMid.push(d);
  }
  // two door openings on the kerb side (-X; traffic keeps right in-game), dark recesses
  const doorDark = flat(0x15181c, 0.7, 0.2);
  for (const z of [hz - 1.6, -1.2]) add(box, doorDark, -hx - 0.015, bot + 1.1, z, 0.03, 2.05, 1.05);
  // bumpers, lights
  const bumperF = hinge(sprung, s.trim, 0, bot + 0.1, hz + 0.06, hx * 2, 0.22, 0.12);
  const bumperR = hinge(sprung, s.trim, 0, bot + 0.1, -hz - 0.06, hx * 2, 0.22, 0.12);
  const headL = hinge(sprung, s.head, hx - 0.35, bot + 0.55, hz + 0.02, 0.32, 0.16, 0.04);
  const headR = hinge(sprung, s.head, -hx + 0.35, bot + 0.55, hz + 0.02, 0.32, 0.16, 0.04);
  const tailMat = new THREE.MeshStandardMaterial({ color: 0x550000, emissive: 0xff1a1a, emissiveIntensity: 0.3 });
  const tailL = hinge(sprung, tailMat, hx - 0.3, bot + 0.6, -hz - 0.02, 0.22, 0.3, 0.04);
  const tailR = hinge(sprung, tailMat, -hx + 0.3, bot + 0.6, -hz - 0.02, 0.22, 0.3, 0.04);
  for (const gr of [headL, headR, tailL, tailR]) lodMid.push(gr.children[0]);
  lodFar.push(bumperF.children[0], bumperR.children[0]);
  const door = new THREE.Group();
  door.position.set(hx + 0.01, bot + 1.0, cfg.body.cabinOffsetZ + 0.5);
  sprung.add(door);
  const detachables = {} as Record<PartId, THREE.Group>;
  for (const id of PART_LIST) detachables[id] = new THREE.Group();
  Object.assign(detachables, { bumperF, bumperR, headL, headR, tailL, tailR, door });
  for (const id of ['hood', 'trunk'] as PartId[]) sprung.add(detachables[id]);
  const wheels: THREE.Group[] = [];
  const wheelSpin: THREE.Object3D[] = [];
  for (const [x, z] of [[cfg.wheelX, cfg.wheelFrontZ], [-cfg.wheelX, cfg.wheelFrontZ], [cfg.wheelX, cfg.wheelRearZ], [-cfg.wheelX, cfg.wheelRearZ]]) {
    const w = makeWheel(cfg, x, z, lodMid, lodFar);
    root.add(w.pivot);
    wheels.push(w.pivot);
    wheelSpin.push(w.spin);
  }
  const basePositions = new Float32Array((geo.attributes.position as THREE.BufferAttribute).array);
  return { root, body, bodyMat, cabin, wheels, wheelSpin, door, tailMat, lightBar: null, basePositions, detachables, lodMid, lodFar, sprung };
}

// ------------------------------------------------------------------ police jeep
/** boxy SUV: short, nearly flat bonnet, upright tail, little rounding */
export const JEEP_PROFILE: BodyProfile = { noseDrop: 0.22, hoodStart: 0.55, tailDrop: 0.03, tailStart: 0.95, round: 0.07, tumble: 0.03, haunch: 0 };

const decalCache = new Map<string, { tex: THREE.CanvasTexture; mat: THREE.MeshStandardMaterial }>();
/** "POLICE" in the city's script with English below, blue on transparent (canvas, cached per script). */
function policeDecal(lang: 'mr' | 'kn'): THREE.MeshStandardMaterial {
  const hit = decalCache.get(lang);
  if (hit) return hit.mat;
  const c = document.createElement('canvas');
  c.width = 512; c.height = 220;
  const draw = () => {
    const g = c.getContext('2d');
    if (!g) return;
    g.clearRect(0, 0, c.width, c.height);
    g.fillStyle = '#1f3f9a';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const d = POLICE_DECAL[lang];
    let px = 112;
    g.font = `700 ${px}px ${d.font}, sans-serif`;
    const w = g.measureText(d.text).width;
    if (w > 480) { px = Math.floor(px * 480 / w); g.font = `700 ${px}px ${d.font}, sans-serif`; }
    g.fillText(d.text, 256, 82);
    g.font = '900 64px "Arial Black", Arial, sans-serif';
    g.fillText('POLICE', 256, 178);
  };
  draw();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  // redraw once the Noto faces are in (conjuncts shaped by the browser)
  void loadSignFonts().then(() => { draw(); tex.needsUpdate = true; });
  const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  decalCache.set(lang, { tex, mat });
  return mat;
}

let decalGeo: THREE.PlaneGeometry | null = null;

/** canvas helper: draws now with fallback fonts and again once the Noto faces have loaded */
function canvasMat(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, o: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const paint = () => { const g = c.getContext('2d'); if (g) { g.clearRect(0, 0, w, h); draw(g); } };
  paint();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  void loadSignFonts().then(() => { paint(); tex.needsUpdate = true; });
  return new THREE.MeshStandardMaterial({ map: tex, ...o });
}

function fitText(g: CanvasRenderingContext2D, text: string, x: number, y: number, maxW: number, px: number, family: string): void {
  g.font = `700 ${px}px ${family}`;
  const w = g.measureText(text).width;
  if (w > maxW) g.font = `700 ${Math.floor(px * maxW / w)}px ${family}`;
  g.fillText(text, x, y);
}

const boardCache = new Map<string, THREE.MeshStandardMaterial>();
/** Amber LED destination board: route number + stop name in the local script (cached). */
function destBoard(lang: 'mr' | 'kn', stop: number): THREE.MeshStandardMaterial {
  const key = `${lang}|${stop}`;
  let m = boardCache.get(key);
  if (m) return m;
  const b = BUS_BOARDS[lang];
  const route = String(20 + stop * 37 + (lang === 'kn' ? 300 : 100));
  m = canvasMat(512, 96, (g) => {
    g.fillStyle = '#0c0a06';
    g.fillRect(0, 0, 512, 96);
    g.fillStyle = '#ffae1a';
    g.textBaseline = 'middle';
    g.textAlign = 'left';
    fitText(g, route, 14, 50, 110, 64, '"Arial Black", Arial, sans-serif');
    g.textAlign = 'center';
    fitText(g, b.stops[stop % b.stops.length], 320, 52, 360, 66, `${b.font}, sans-serif`);
  }, { emissive: 0xffffff, emissiveIntensity: 0.55, roughness: 0.6 });
  m.emissiveMap = m.map;
  boardCache.set(key, m);
  return m;
}

const operatorCache = new Map<string, THREE.MeshStandardMaterial>();
/** the (invented) operator's name painted along the side, light on dark bodies and vice versa */
function operatorDecal(lang: 'mr' | 'kn', body: number): THREE.MeshStandardMaterial {
  const lum = ((body >> 16) & 255) * 0.3 + ((body >> 8) & 255) * 0.59 + (body & 255) * 0.11;
  const ink = lum < 140 ? '#f6f1e4' : '#1a1f2a';
  const key = `${lang}|${ink}`;
  let m = operatorCache.get(key);
  if (m) return m;
  m = canvasMat(1024, 72, (g) => {
    g.fillStyle = ink;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    fitText(g, BUS_BOARDS[lang].operator.toUpperCase(), 512, 38, 1000, 52, 'Arial, sans-serif');
  }, { transparent: true, depthWrite: false, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2 });
  operatorCache.set(key, m);
  return m;
}

/**
 * The Indian police jeep: a blue band over a red band down both sides, the POLICE decal (local
 * script + English) on the doors and the bonnet, a black bull bar, a spare wheel on the tailgate.
 * (The wide red/blue light bar is added by the shared builder.)
 */
export function addPoliceJeepExtras(root: THREE.Object3D, cfg: VehicleConfig, cabBase: number, lodMid: THREE.Object3D[]): void {
  const s = vehicleShared();
  const [hx, hy, hz] = cfg.halfExtents;
  const blue = flat(POLICE_JEEP.blue, 0.45, 0.2), red = flat(POLICE_JEEP.red, 0.45, 0.2);
  for (const side of [-1, 1]) {
    const b = new THREE.Mesh(s.lightGeo, blue);
    b.scale.set(0.02, 0.17, hz * 1.86);
    b.position.set(side * (hx * 0.985 + 0.01), -hy * 0.18, 0);
    root.add(b);
    const rr = new THREE.Mesh(s.lightGeo, red);
    rr.scale.set(0.02, 0.07, hz * 1.86);
    rr.position.set(side * (hx * 0.985 + 0.012), -hy * 0.18 - 0.13, 0);
    root.add(rr);
  }
  const lang = cfg.body.jeep ?? 'mr';
  const mat = policeDecal(lang);
  decalGeo ??= new THREE.PlaneGeometry(1, 1);
  for (const side of [-1, 1]) {
    const d = new THREE.Mesh(decalGeo, mat);
    d.scale.set(1.25, 0.54, 1);
    d.rotation.y = side * Math.PI / 2;
    d.position.set(side * (hx * 0.985 + 0.03), hy * 0.32, -0.15);
    root.add(d);
    lodMid.push(d);
  }
  // on the bonnet, readable from the front
  const bon = new THREE.Mesh(decalGeo, mat);
  bon.scale.set(1.0, 0.43, 1);
  bon.rotation.x = -Math.PI / 2;
  bon.position.set(0, cabBase + 0.04, hz * 0.62);
  root.add(bon);
  lodMid.push(bon);
  // bull bar and a spare wheel
  const bar = new THREE.Mesh(s.lightGeo, s.trim);
  bar.scale.set(hx * 1.5, 0.32, 0.08);
  bar.position.set(0, -hy * 0.45, hz + 0.1);
  root.add(bar);
  lodMid.push(bar);
  const spare = new THREE.Mesh(s.exhaustGeo, s.trim);
  spare.scale.set(8, 8, 1.5);
  spare.position.set(0, hy * 0.05, -hz - 0.12);
  root.add(spare);
  lodMid.push(spare);
}

// ------------------------------------------------------------------ cab
/** The black-and-yellow cab: a yellow roof over the standard greenhouse, and a roof sign. */
export function addTaxiExtras(root: THREE.Object3D, cfg: VehicleConfig, cabBase: number, lodMid: THREE.Object3D[]): void {
  const s = vehicleShared();
  const [hx] = cfg.halfExtents;
  const yellow = flat(LIVERY.yellow, 0.4, 0.25);
  const roofY = cabBase + cfg.body.cabinHeight + 0.05;
  const roof = new THREE.Mesh(s.lightGeo, yellow);
  roof.scale.set(hx * 1.7 * 0.84 * 0.99, 0.06, cfg.body.cabinLength * 0.72 * 0.92);
  roof.position.set(0, roofY, cfg.body.cabinOffsetZ);
  roof.castShadow = true;
  root.add(roof);
  const sign = new THREE.Mesh(geos().sign, yellow);
  sign.scale.set(0.62, 0.16, 0.24);
  sign.position.set(0, roofY + 0.11, cfg.body.cabinOffsetZ + 0.2);
  root.add(sign);
  const band = new THREE.Mesh(s.lightGeo, s.trim);
  band.scale.set(0.64, 0.05, 0.26);
  band.position.set(0, roofY + 0.1, cfg.body.cabinOffsetZ + 0.2);
  root.add(band);
  lodMid.push(sign, band);
}
