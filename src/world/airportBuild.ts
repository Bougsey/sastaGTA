/**
 * The airfield around the terminal (built once by Travel): the airside ground beyond the
 * city wall, perimeter + airside fences, runway with edge lights, taxiway and links, apron,
 * parked airliners, hangars, the control tower, the landside car park and per-city
 * landscaping. Repeated pieces (fence posts, lights, parking lines, palms, shrubs) are
 * instanced. Each city's airport has its own look (see AIRPORT_STYLES).
 */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { CityId } from './theme';
import type { AirportLayout } from './airportLogic';
import { buildAirliner, runwayTexture } from './travelMeshes';

export interface AirportStyle {
  /** terminal walls, glass, roof, accent (signs, hangar doors), hall floor, hall light */
  wall: number;
  glass: number;
  roof: number;
  accent: number;
  floor: number;
  light: number;
  /** flat (modern box), curved (big vaulted roof), timber (wooden slatted "garden" roof) */
  roofKind: 'flat' | 'curved' | 'timber';
  /** landscaping: palms along the forecourt / hedges + trees + lawns */
  palms: boolean;
  garden: boolean;
}

/** US-like: modern grey/blue glass. Mumbai-like: big white curved roof, warm light, palms. Bangalore-like: timber roof, gardens. */
export const AIRPORT_STYLES: Record<CityId, AirportStyle> = {
  sasta: { wall: 0x8c97a3, glass: 0x3f6f99, roof: 0x3d454f, accent: 0x1f5fbf, floor: 0x77736c, light: 0xe6efff, roofKind: 'flat', palms: false, garden: false },
  mumbai: { wall: 0xf3efe6, glass: 0x9ec3cf, roof: 0xf7f5ef, accent: 0xe08a2a, floor: 0xa8916d, light: 0xffd49a, roofKind: 'curved', palms: true, garden: false },
  bengaluru: { wall: 0xe6dcc4, glass: 0x86b49a, roof: 0x8a5a32, accent: 0x3f8f3a, floor: 0x957552, light: 0xfff0d2, roofKind: 'timber', palms: false, garden: true },
};

export function airportStyle(city: CityId): AirportStyle {
  return AIRPORT_STYLES[city] ?? AIRPORT_STYLES.sasta;
}

/** What Travel lends the builder (its shared unit box, collider list and disposables). */
export interface AirportKit {
  group: THREE.Group;
  disposables: { dispose(): void }[];
  R: typeof RAPIER;
  box(mat: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number, solid: boolean, cast?: boolean): THREE.Mesh;
  solid(desc: RAPIER.ColliderDesc): void;
  sign(title: string, sub: string, w: number, h: number, x: number, y: number, z: number, yaw: number): void;
}

const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _e = new THREE.Euler();

function instanced(kit: AirportKit, geo: THREE.BufferGeometry, mat: THREE.Material, mats: THREE.Matrix4[], cast = true): void {
  if (!mats.length) return;
  const mesh = new THREE.InstancedMesh(geo, mat, mats.length);
  mats.forEach((m, i) => mesh.setMatrixAt(i, m));
  mesh.castShadow = cast;
  mesh.receiveShadow = true;
  mesh.computeBoundingSphere();
  kit.group.add(mesh);
  kit.disposables.push(geo, mesh);
}

function flat(kit: AirportKit, mat: THREE.Material, minX: number, maxX: number, minZ: number, maxZ: number, y: number): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(maxX - minX, maxZ - minZ).rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(geo, mat);
  m.position.set((minX + maxX) / 2, y, (minZ + maxZ) / 2);
  m.receiveShadow = true;
  kit.group.add(m);
  kit.disposables.push(geo);
  return m;
}

/** Fence segments as [x0, z0, x1, z1] (axis-aligned). */
export function fenceSegments(A: AirportLayout): [number, number, number, number][] {
  const T = A.terminal, F = A.field, a = A.area;
  const serviceGate = 10; // vehicle gap in the airside fence south of the terminal
  const sx = T.maxX, south = F.maxZ;
  const gz = Math.min(A.parking.maxZ - 2, T.maxZ + 18);
  return [
    [sx, a.minZ, sx, T.minZ], // north of the terminal
    [sx, T.maxZ, sx, gz - serviceGate / 2], // south of the terminal (car park side)...
    [sx, gz + serviceGate / 2, sx, south], // ...with a service gate
    [sx, a.minZ, F.minX, a.minZ], // closes the margin north of the apron
    [F.minX, F.minZ, F.minX, a.minZ], // field west (along the city's boundary wall)
    [F.minX, F.minZ, F.maxX, F.minZ], // field north
    [F.maxX, F.minZ, F.maxX, south], // field east
    [sx, south, F.maxX, south], // along the seawall
  ];
}

export interface AirfieldBuilt {
  /** the airliner at Gate 1 (flies away in the departure cinematic) */
  plane: THREE.Group;
  planeColliders: RAPIER.ColliderDesc[];
}

export function buildAirfield(kit: AirportKit, A: AirportLayout, style: AirportStyle, livery: number): AirfieldBuilt {
  const R = kit.R;
  const concrete = new THREE.MeshStandardMaterial({ color: 0x9a9c9e, roughness: 0.92 });
  const asphalt = new THREE.MeshStandardMaterial({ color: 0x3a3c40, roughness: 0.9 });
  const white = new THREE.MeshBasicMaterial({ color: 0xe9e9e4 });
  const yellow = new THREE.MeshBasicMaterial({ color: 0xf2c230 });
  const fenceMat = new THREE.MeshStandardMaterial({ color: 0x8d949a, metalness: 0.6, roughness: 0.4 });
  const mesh = new THREE.MeshStandardMaterial({ color: 0xb8c0c6, metalness: 0.4, roughness: 0.6, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false });
  const hangarMat = new THREE.MeshStandardMaterial({ color: 0xa8adb2, roughness: 0.6, metalness: 0.4 });
  const doorMat = new THREE.MeshStandardMaterial({ color: style.accent, roughness: 0.5, metalness: 0.3 });
  const towerMat = new THREE.MeshStandardMaterial({ color: style.wall, roughness: 0.6 });
  const towerGlass = new THREE.MeshStandardMaterial({ color: 0x5f87a6, roughness: 0.1, metalness: 0.8, emissive: 0x1e2b38, emissiveIntensity: 0.6 });
  const lightMat = new THREE.MeshBasicMaterial({ color: 0xffe9a8, toneMapped: false });
  const greenLight = new THREE.MeshBasicMaterial({ color: 0x5dff7a, toneMapped: false });
  kit.disposables.push(concrete, asphalt, white, yellow, fenceMat, mesh, hangarMat, doorMat, towerMat, towerGlass, lightMat, greenLight);
  const F = A.field, T = A.terminal;

  // ground under the airside (the city's ground slab stops at the margin)
  kit.solid(R.ColliderDesc.cuboid((F.maxX - F.minX + 2) / 2, 0.5, (F.maxZ - F.minZ) / 2).setTranslation((F.minX + F.maxX) / 2, -0.5, (F.minZ + F.maxZ) / 2));

  // apron, taxiway, links, runway
  const ap = A.apron;
  flat(kit, concrete, ap.minX, ap.maxX, ap.minZ, ap.maxZ, 0.02);
  const tw = A.taxiway;
  flat(kit, asphalt, tw.x - tw.halfW, tw.x + tw.halfW, tw.z0, tw.z1, 0.025);
  for (const z of [tw.z0 + 8, (tw.z0 + tw.z1) / 2, tw.z1 - 8]) flat(kit, asphalt, tw.x, A.runway.x - A.runway.halfW, z - 6, z + 6, 0.024);
  flat(kit, asphalt, ap.maxX - 1, tw.x - tw.halfW + 1, (ap.minZ + ap.maxZ) / 2 - 8, (ap.minZ + ap.maxZ) / 2 + 8, 0.024);
  const rwTex = runwayTexture();
  rwTex.wrapT = THREE.RepeatWrapping;
  const rwMat = new THREE.MeshStandardMaterial({ map: rwTex, roughness: 0.85 });
  kit.disposables.push(rwTex, rwMat);
  flat(kit, rwMat, A.runway.x - A.runway.halfW, A.runway.x + A.runway.halfW, A.runway.z0, A.runway.z1, 0.03);
  // taxiway centre line + stand lines on the apron
  kit.box(yellow, tw.x, 0.04, (tw.z0 + tw.z1) / 2, 0.3, 0.01, tw.z1 - tw.z0, false, false);
  for (const s of [A.plane, ...A.stands]) kit.box(yellow, (s.x + tw.x) / 2, 0.04, s.z + 8, tw.x - s.x, 0.01, 0.3, false, false);
  // runway edge lights (white) and threshold lights (green)
  const lamp = new THREE.BoxGeometry(0.4, 0.25, 0.4);
  const edge: THREE.Matrix4[] = [], ends: THREE.Matrix4[] = [];
  for (let z = A.runway.z0 + 4; z < A.runway.z1; z += 24) for (const s of [-1, 1]) edge.push(new THREE.Matrix4().makeTranslation(A.runway.x + s * (A.runway.halfW + 0.8), 0.15, z));
  for (let x = -A.runway.halfW; x <= A.runway.halfW; x += 3) for (const z of [A.runway.z0 + 1, A.runway.z1 - 1]) ends.push(new THREE.Matrix4().makeTranslation(A.runway.x + x, 0.15, z));
  instanced(kit, lamp, lightMat, edge, false);
  instanced(kit, lamp.clone(), greenLight, ends, false);

  // fences: posts (instanced), a see-through mesh panel and a top rail per segment; solid
  const postGeo = new THREE.CylinderGeometry(0.06, 0.06, 3, 6).translate(0, 1.5, 0);
  const posts: THREE.Matrix4[] = [];
  for (const [x0, z0, x1, z1] of fenceSegments(A)) {
    const len = Math.hypot(x1 - x0, z1 - z0);
    if (len < 0.5) continue;
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, alongX = Math.abs(x1 - x0) > Math.abs(z1 - z0);
    kit.box(mesh, cx, 1.5, cz, alongX ? len : 0.04, 3, alongX ? 0.04 : len, false, false);
    kit.box(fenceMat, cx, 3, cz, alongX ? len : 0.08, 0.08, alongX ? 0.08 : len, false, false);
    kit.solid(R.ColliderDesc.cuboid(alongX ? len / 2 : 0.1, 1.8, alongX ? 0.1 : len / 2).setTranslation(cx, 1.8, cz));
    const n = Math.max(1, Math.round(len / 4));
    for (let k = 0; k <= n; k++) posts.push(new THREE.Matrix4().makeTranslation(x0 + ((x1 - x0) * k) / n, 0, z0 + ((z1 - z0) * k) / n));
  }
  instanced(kit, postGeo, fenceMat, posts, false);
  // service gate: a boom barrier (visual; you can drive through it)
  {
    const gz = Math.min(A.parking.maxZ - 2, T.maxZ + 18);
    const boom = new THREE.MeshBasicMaterial({ color: 0xff3b3b });
    kit.disposables.push(boom);
    kit.box(boom, T.maxX, 1.0, gz, 0.12, 0.12, 9, false, false);
    kit.box(fenceMat, T.maxX, 0.5, gz - 4.8, 0.4, 1.0, 0.4, true);
    kit.sign('SERVICE GATE', 'authorised vehicles only', 4, 0.8, T.maxX - 0.3, 2.2, gz - 6.5, -Math.PI / 2);
  }

  // hangars: big sheds with an accent door facing the taxiway
  for (const hg of A.hangars) {
    const w = hg.maxX - hg.minX, d = hg.maxZ - hg.minZ, cx = (hg.minX + hg.maxX) / 2, cz = (hg.minZ + hg.maxZ) / 2;
    kit.box(hangarMat, cx, hg.height / 2, cz, w, hg.height, d, true);
    // half cylinder (upper half) vaulted along x
    const roof = new THREE.CylinderGeometry(d / 2, d / 2, w, 16, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).scale(1, 0.35, 1);
    const rm = new THREE.Mesh(roof, hangarMat);
    rm.position.set(cx, hg.height, cz);
    kit.group.add(rm);
    kit.disposables.push(roof);
    kit.box(doorMat, hg.maxX + 0.05, hg.height * 0.42, cz, 0.1, hg.height * 0.8, d * 0.8, false, false);
  }

  // control tower
  {
    const t = A.tower;
    const shaft = new THREE.CylinderGeometry(t.r * 0.7, t.r, t.height, 14);
    const cab = new THREE.CylinderGeometry(t.r * 1.9, t.r * 1.4, 3.6, 14);
    const cap = new THREE.CylinderGeometry(t.r * 2.1, t.r * 2.1, 0.5, 14);
    kit.disposables.push(shaft, cab, cap);
    for (const [g, m, y] of [[shaft, towerMat, t.height / 2], [cab, towerGlass, t.height + 1.8], [cap, doorMat, t.height + 3.85]] as const) {
      const me = new THREE.Mesh(g, m);
      me.position.set(t.x, y, t.z);
      me.castShadow = true;
      kit.group.add(me);
    }
    kit.solid(R.ColliderDesc.cylinder(t.height / 2, t.r).setTranslation(t.x, t.height / 2, t.z));
    kit.box(towerMat, t.x + 6, 2, t.z, 8, 4, 6, true); // base building
  }

  // landside car park: asphalt + painted bays
  const P = A.parking;
  flat(kit, asphalt, P.minX, P.maxX, P.minZ, P.maxZ, 0.02);
  const bays: THREE.Matrix4[] = [];
  const bayGeo = new THREE.BoxGeometry(0.15, 0.01, 5);
  for (let x = P.minX + 2; x < P.maxX - 1; x += 2.8) for (const z of [P.minZ + 3.5, P.maxZ - 3.5]) if (z > P.minZ + 2 && z < P.maxZ - 2) bays.push(new THREE.Matrix4().makeTranslation(x, 0.035, z));
  instanced(kit, bayGeo, white, bays, false);
  kit.sign('PARKING', 'short stay', 4, 0.9, P.minX - 0.5, 2.4, (P.minZ + P.maxZ) / 2, -Math.PI / 2);

  // airliners: the one at Gate 1 (Travel animates it) and more parked at the stands
  const pl = buildAirliner(livery);
  pl.group.position.set(A.plane.x, 0, A.plane.z);
  pl.group.rotation.y = A.plane.yaw;
  kit.group.add(pl.group);
  kit.disposables.push(...pl.disposables);
  const planeColliders = [
    R.ColliderDesc.cuboid(1.9, 1.9, 13).setTranslation(A.plane.x, 3.1, A.plane.z),
    R.ColliderDesc.cuboid(13.5, 0.25, 3).setTranslation(A.plane.x, 1.9, A.plane.z - 0.6),
  ];
  const liveries = [0xc23b3b, 0x2f8f6a, 0x7a4cc2, livery];
  A.stands.forEach((s, i) => {
    const p = buildAirliner(liveries[i % liveries.length]);
    p.group.position.set(s.x, 0, s.z);
    p.group.rotation.y = s.yaw;
    kit.group.add(p.group);
    kit.disposables.push(...p.disposables);
    kit.solid(R.ColliderDesc.cuboid(1.9, 1.9, 13).setTranslation(s.x, 3.1, s.z));
    kit.solid(R.ColliderDesc.cuboid(13.5, 0.25, 3).setTranslation(s.x, 1.9, s.z - 0.6));
  });

  // landscaping
  landscape(kit, A, style);
  return { plane: pl.group, planeColliders };
}

function landscape(kit: AirportKit, A: AirportLayout, style: AirportStyle): void {
  const T = A.terminal;
  if (style.palms) {
    // palms along the forecourt, either side of the entrance, and along the car park
    const trunk = new THREE.CylinderGeometry(0.16, 0.24, 1, 7).translate(0, 0.5, 0);
    const crown = new THREE.ConeGeometry(2.2, 1.2, 7).translate(0, 0, 0);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x7a5c3e, roughness: 0.95 });
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x3f7a35, roughness: 0.8, flatShading: true });
    kit.disposables.push(trunkMat, leafMat);
    const ts: THREE.Matrix4[] = [], cs: THREE.Matrix4[] = [];
    const add = (x: number, z: number, h: number, lean: number) => {
      _q.setFromEuler(_e.set(lean, 0, lean * 0.6));
      ts.push(new THREE.Matrix4().compose(_p.set(x, 0, z), _q, _s.set(1, h, 1)));
      _q.setFromEuler(_e.set(Math.PI, z, 0));
      cs.push(new THREE.Matrix4().compose(_p.set(x + lean * h * 0.6, h + 0.2, z + lean * h), _q, _s.set(1, 1, 1)));
    };
    let k = 0;
    for (let z = T.minZ + 2; z <= T.maxZ - 2; z += 7) {
      if (Math.abs(z - A.entrance.z) < 4) continue;
      add(A.canopyX + 1.6, z, 6 + (k % 3), ((k++ % 2) - 0.5) * 0.12);
    }
    for (let z = A.parking.minZ + 3; z < A.parking.maxZ; z += 8) add(A.parking.minX - 2.5, z, 7, 0.05);
    instanced(kit, trunk, trunkMat, ts);
    instanced(kit, crown, leafMat, cs);
  }
  if (style.garden) {
    // the garden city: lawns, clipped hedges and round trees around the terminal and car park
    const lawn = new THREE.MeshStandardMaterial({ color: 0x5f9a45, roughness: 0.95 });
    const hedgeMat = new THREE.MeshStandardMaterial({ color: 0x2f6b2c, roughness: 0.9 });
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6a4c33, roughness: 0.95 });
    const crownMat = new THREE.MeshStandardMaterial({ color: 0x3f8a3a, roughness: 0.85, flatShading: true });
    const flowerMat = new THREE.MeshStandardMaterial({ color: 0xe25a8a, roughness: 0.8 });
    kit.disposables.push(lawn, hedgeMat, trunkMat, crownMat, flowerMat);
    flat(kit, lawn, A.canopyX + 0.6, T.minX - 0.4, T.minZ, A.entrance.z - A.entrance.halfW - 1, 0.03);
    flat(kit, lawn, A.canopyX + 0.6, T.minX - 0.4, A.entrance.z + A.entrance.halfW + 1, T.maxZ, 0.03);
    const hedge = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    const hs: THREE.Matrix4[] = [], fl: THREE.Matrix4[] = [];
    for (const [z0, z1] of [[T.minZ + 1, A.entrance.z - A.entrance.halfW - 1.5], [A.entrance.z + A.entrance.halfW + 1.5, T.maxZ - 1]]) {
      hs.push(new THREE.Matrix4().compose(_p.set(T.minX - 1.2, 0, (z0 + z1) / 2), _q.identity(), _s.set(0.8, 0.9, z1 - z0)));
      fl.push(new THREE.Matrix4().compose(_p.set(T.minX - 2.4, 0, (z0 + z1) / 2), _q.identity(), _s.set(0.9, 0.35, z1 - z0)));
    }
    hs.push(new THREE.Matrix4().compose(_p.set((A.parking.minX + A.parking.maxX) / 2, 0, A.parking.minZ - 1), _q.identity(), _s.set(A.parking.maxX - A.parking.minX, 1, 0.8)));
    instanced(kit, hedge, hedgeMat, hs);
    instanced(kit, hedge.clone(), flowerMat, fl, false);
    const trunk = new THREE.CylinderGeometry(0.2, 0.28, 1, 7).translate(0, 0.5, 0);
    const crown = new THREE.IcosahedronGeometry(1, 0);
    const ts: THREE.Matrix4[] = [], cs: THREE.Matrix4[] = [];
    let k = 0;
    const tree = (x: number, z: number) => {
      const h = 3 + (k % 3) * 0.8, r = 2 + (k++ % 2) * 0.6;
      ts.push(new THREE.Matrix4().compose(_p.set(x, 0, z), _q.identity(), _s.set(1, h, 1)));
      cs.push(new THREE.Matrix4().compose(_p.set(x, h + r * 0.6, z), _q.identity(), _s.set(r, r * 0.9, r)));
    };
    for (let z = T.minZ + 4; z < T.maxZ; z += 10) if (Math.abs(z - A.entrance.z) > 5) tree(A.canopyX + 2.2, z);
    for (let x = A.parking.minX + 4; x < A.parking.maxX; x += 9) tree(x, A.parking.maxZ + 3);
    instanced(kit, trunk, trunkMat, ts);
    instanced(kit, crown, crownMat, cs);
  }
  if (!style.palms && !style.garden) {
    // US: flagpoles and planters on the forecourt
    const pole = new THREE.CylinderGeometry(0.06, 0.06, 9, 6).translate(0, 4.5, 0);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0xd8dde2, metalness: 0.7, roughness: 0.3 });
    const flagMat = new THREE.MeshStandardMaterial({ color: 0x1f5fbf, side: THREE.DoubleSide });
    kit.disposables.push(poleMat, flagMat);
    const ps: THREE.Matrix4[] = [];
    for (const dz of [-6, -3, 3, 6]) ps.push(new THREE.Matrix4().makeTranslation(A.canopyX + 0.4, 0, A.entrance.z + dz));
    instanced(kit, pole, poleMat, ps);
    for (const dz of [-6, -3, 3, 6]) kit.box(flagMat, A.canopyX + 0.4, 8.2, A.entrance.z + dz + 0.8, 0.02, 1.0, 1.5, false, false);
  }
}

/** Roof over the hall in the city's style (visual; Travel adds a flat solid roof collider). */
export function buildTerminalRoof(kit: AirportKit, A: AirportLayout, style: AirportStyle, roofMat: THREE.Material): void {
  const T = A.terminal;
  const tw = T.maxX - T.minX, td = T.maxZ - T.minZ, cx = (T.minX + T.maxX) / 2, cz = (T.minZ + T.maxZ) / 2, H = T.height;
  if (style.roofKind === 'curved') {
    // a big white vault running the length of the hall, overhanging the forecourt
    const r = (tw + 10) / 2;
    const geo = new THREE.CylinderGeometry(r, r, td + 8, 32, 1, true, -Math.PI / 2, Math.PI).rotateX(-Math.PI / 2);
    geo.scale(1, 0.32, 1);
    const m = new THREE.Mesh(geo, roofMat);
    m.position.set(cx - 3, H, cz);
    m.castShadow = true;
    kit.group.add(m);
    kit.disposables.push(geo);
    // ribs
    for (let z = T.minZ - 2; z <= T.maxZ + 2; z += 8) {
      const rib = new THREE.TorusGeometry(r, 0.18, 6, 24, Math.PI);
      rib.scale(1, 0.32, 1);
      const rm = new THREE.Mesh(rib, roofMat);
      rm.position.set(cx - 3, H, z);
      kit.group.add(rm);
      kit.disposables.push(rib);
    }
  } else if (style.roofKind === 'timber') {
    // a deep wooden roof with exposed slats and a planted (green) top
    kit.box(roofMat, cx - 2, H + 0.4, cz, tw + 8, 0.8, td + 6, false);
    const green = new THREE.MeshStandardMaterial({ color: 0x5f9a45, roughness: 0.95 });
    kit.disposables.push(green);
    kit.box(green, cx - 2, H + 0.85, cz, tw + 6, 0.1, td + 4, false, false);
    const slat = new THREE.BoxGeometry(tw + 8, 0.25, 0.35);
    const ms: THREE.Matrix4[] = [];
    for (let z = T.minZ - 3; z <= T.maxZ + 3; z += 1.6) ms.push(new THREE.Matrix4().makeTranslation(cx - 2, H - 0.1, z));
    instanced(kit, slat, roofMat, ms, false);
    // tree-trunk columns along the front
    for (let z = T.minZ + 2; z <= T.maxZ - 2; z += 10) kit.box(roofMat, T.minX - 3, H / 2, z, 0.5, H, 0.5, true);
  } else {
    // modern flat roof with a thin overhanging blade
    kit.box(roofMat, cx - 3, H + 0.35, cz, tw + 10, 0.7, td + 4, false);
    kit.box(roofMat, T.minX - 5, H - 0.4, cz, 1.2, 0.2, td + 4, false, false);
  }
}
