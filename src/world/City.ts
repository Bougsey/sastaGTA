import { kit } from './kitModels';
import * as THREE from 'three';
import type { GameContext } from '../core/GameContext';
import { G, groups } from '../core/Physics';
import { lightFor, mulberry32, type CityLayout, type DistrictId, type Lot } from './CityGen';
import { makeBuildingMaterial, radialTexture } from './materials';
import { inRampCorridor, rampLayout } from './Ramps';
import { disposeSurfaces, shopfrontMaterial, surface, surfaceMaterial, useMetreUVs } from './textures';
import { garageLayout, nearGarage } from './resprayLogic';
import { helipadLayout, nearHelipad, tallestTower } from './helipadLogic';
import { ChunkedInstances } from './chunks';
import { CITY_MARGIN, harborLayout, SEA_FLOOR_Y, WATER_Y, type Harbor } from './harborLogic';
import { inStuntPark, stuntParkLayout } from './stuntParkLogic';
import { inBase, militaryBaseLayout } from './militaryBaseLogic';
import { airportLayout, nearAirport } from './airportLogic';
import { IndiaCity } from './india/IndiaCity';
import { junctionControl, roadMarked } from './india/density';
import { assemblyLot, plazaPier } from './india/icons';
import { bandTexture, paverMaterial } from './india/StreetSkin';
import { lookOf } from './india/streetLook';
import type { Piece, WorshipKind } from './india/buildingGen';

export interface DoorInfo {
  position: THREE.Vector3;
  normal: THREE.Vector3;
  enterable: boolean;
  /** 'gunshop': the gun store (US cities, see world/GunShop) */
  interior: 'shop' | 'safehouse' | 'gunshop' | WorshipKind | 'club' | 'pub';
  /** display name (clubs / pubs) */
  name?: string;
  lot: Lot;
}

const PALETTES: Record<DistrictId, number[]> = {
  downtown: [0x8b93a1, 0x6d7685, 0xa7a197, 0x5c6470, 0xb9b3a7, 0x7f8a8f, 0x4c5563],
  suburbs: [0xe8d9bf, 0xc9b38f, 0xdfe4e8, 0xb7c9b2, 0xe6c8b4, 0xcfd7e3],
  industrial: [0x8a7b6a, 0x6e6a63, 0x9c8f7d, 0x5f6b6d, 0x7d6f5c],
  waterfront: [0xd6cfc2, 0x7fa3b5, 0xe2b48b, 0xb6cfd0, 0xcf8f7a, 0xe8e0c8],
};
const NEON_COLORS = [0xff2d95, 0x29e7ff, 0xffe14d, 0x7cff4f, 0xb04dff, 0xff6a2a];
const CURB_H = 0.18;
/** chunk size (m) and default draw distance (just past the fog) for city content */
const CHUNK_CELL = 250;
const CHUNK_FAR = 600;

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _c = new THREE.Color();
const _white = new THREE.Color(0xffffff);
/** height of the glass shopfront round the base of downtown towers (one texture tile) */
const SHOP_BAND = 4.2;
const UP = new THREE.Vector3(0, 1, 0);
const Z_AXIS = new THREE.Vector3(0, 0, 1);
const _q2 = new THREE.Quaternion();

/** Tiling ripple normal map (sum of a few sine waves that wrap at the texture edges). */
function waterNormalTexture(): THREE.CanvasTexture {
  const N = 128;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d')!;
  const img = g.createImageData(N, N);
  const waves = [[1, 2, 0.6], [3, -1, 0.4], [-2, 3, 0.3], [5, 4, 0.18], [-6, 1, 0.14]];
  const height = (x: number, y: number) => {
    let h = 0;
    for (const [kx, ky, a] of waves) h += a * Math.sin(((kx * x + ky * y) / N) * Math.PI * 2 + kx * 1.7);
    return h;
  };
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const dx = height(x + 1, y) - height(x - 1, y);
      const dy = height(x, y + 1) - height(x, y - 1);
      const nx = -dx * 2, ny = -dy * 2, nz = 1;
      const l = Math.hypot(nx, ny, nz);
      const o = (y * N + x) * 4;
      img.data[o] = ((nx / l) * 0.5 + 0.5) * 255;
      img.data[o + 1] = ((ny / l) * 0.5 + 0.5) * 255;
      img.data[o + 2] = ((nz / l) * 0.5 + 0.5) * 255;
      img.data[o + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(60, 16);
  return t;
}

/** A prop cars knock over instead of crashing into (world/Breakables.ts handles the hits). */
export interface Breakable {
  x: number;
  z: number;
  /** direction the lamp arm points (toward the road) */
  nx: number;
  nz: number;
  parts: { mesh: THREE.InstancedMesh; index: number; matrix: THREE.Matrix4 }[];
  broken: boolean;
  timer: number;
}

export class City {
  readonly group = new THREE.Group();
  readonly doors: DoorInfo[] = [];
  readonly breakables: Breakable[] = [];
  /** shared streetlight pole material (also used by fallen-pole debris) */
  readonly poleMat = new THREE.MeshStandardMaterial({ color: 0x33383d, metalness: 0.6, roughness: 0.4 });
  readonly built = new Set<DistrictId>();
  readonly roadMat: THREE.MeshStandardMaterial;
  readonly sidewalkMat: THREE.MeshStandardMaterial;
  /** dry colour of roads and pavements in this city (Environment darkens them when wet) */
  readonly roadTint: THREE.Color;
  readonly sidewalkTint: THREE.Color;
  readonly waterMat: THREE.MeshStandardMaterial;
  readonly neonMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  readonly lampMat = new THREE.MeshBasicMaterial({ color: 0xffe2a8, toneMapped: false });
  readonly poolMat: THREE.MeshBasicMaterial;
  readonly doorGlowMat = new THREE.MeshBasicMaterial({ color: 0x66ffcc, toneMapped: false, transparent: true, opacity: 0.85 });
  private bulbs: THREE.InstancedMesh | null = null;
  private bulbInfo: { node: number; axis: 'x' | 'z' }[] = [];
  private lightTimer = 0;
  private buildingMats: Record<string, THREE.MeshStandardMaterial>;
  private sharedBox = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  /** tower base shop glass (emissive at night) */
  private shopGlass: THREE.MeshStandardMaterial[] = [];
  private disposables: { dispose(): void }[] = [];
  private markers: THREE.Mesh[] = [];
  /** chunked instanced content, culled by distance every frame */
  private chunkSets: ChunkedInstances[] = [];
  /** sea, piers, moorings and the lighthouse island (pure layout, see harborLogic) */
  readonly harbor: Harbor;
  private waterNormal: THREE.CanvasTexture | null = null;
  private lighthouseBeam: THREE.Group | null = null;
  private lighthouseLamp: THREE.MeshBasicMaterial | null = null;
  /** India content kit: dresses districts whose theme style is `in-*` (null in the US-like city) */
  readonly india: IndiaCity | null = null;

  constructor(private ctx: GameContext) {
    this.group.name = 'city';
    this.harbor = harborLayout(ctx.layout);
    // the arch plaza is laid like one more pier (first in the list: the ferry uses the last)
    const plaza = plazaPier(ctx.theme, this.harbor.wallZ);
    if (plaza) this.harbor.piers.splice(1, 0, plaza);
    const look = lookOf(ctx.theme);
    this.roadTint = new THREE.Color(look.road);
    this.sidewalkTint = new THREE.Color(look.sidewalk);
    this.poleMat.color.setHex(look.pole);
    ctx.scene.add(this.group);
    // photo-scanned PBR surfaces (CC0, public/textures), tiled in real-world metres
    this.roadMat = surfaceMaterial('asphalt', 7, { roughness: 0.92, color: 0x9a9a9a });
    this.sidewalkMat = paverMaterial(look) ?? surfaceMaterial('paving', 2.4, { roughness: 0.95, color: 0xd8d4cc });
    this.waterMat = new THREE.MeshStandardMaterial({ color: 0x0d3550, roughness: 0.06, metalness: 0.4, envMapIntensity: 1.4 });
    this.poolMat = new THREE.MeshBasicMaterial({ map: radialTexture(), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, color: 0xffcf8a });
    this.buildingMats = {
      tower: makeBuildingMaterial({ winW: 2.6, winH: 3.4, litChance: 0.45, minY: 3.5, roughness: 0.7, wall: { map: surface('concrete').map, metres: 4, strength: 0.55 } }),
      shop: makeBuildingMaterial({ winW: 3.2, winH: 3.6, litChance: 0.55, minY: 4.0, wall: { map: surface('brick').map, metres: 2.2, strength: 0.6 } }),
      house: makeBuildingMaterial({ winW: 3.5, winH: 3.0, litChance: 0.4, minY: 1.0, wall: { map: surface('brick').map, metres: 1.8, strength: 0.75 } }),
      warehouse: makeBuildingMaterial({ winW: 6.0, winH: 4.0, litChance: 0.25, minY: 5.0, roughness: 0.95, wall: { map: surface('concrete').map, metres: 3, strength: 0.8 } }),
    };
    this.disposables.push({ dispose: disposeSurfaces }, this.poleMat, this.roadMat, this.sidewalkMat, this.waterMat, this.neonMat, this.lampMat, this.poolMat, this.doorGlowMat, this.sharedBox, ...Object.values(this.buildingMats));
    this.buildBase();
    if (IndiaCity.wanted(ctx)) {
      this.india = new IndiaCity(ctx, tallestTower(ctx.layout) as Lot | null);
      this.india.buildCityWide(ctx.layout.half + 10, this.harbor.piers);
      this.india.buildStreetLife();
    }
  }

  // ---------------------------------------------------------------- base
  private buildBase(): void {
    const { R, world } = this.ctx.physics;
    const L = this.ctx.layout;
    const staticGroups = groups(G.STATIC, G.ALL);
    const fixed = (desc: ReturnType<typeof R.ColliderDesc.cuboid>) => world.createCollider(desc.setCollisionGroups(staticGroups).setFriction(0.9));

    // Ground slab (grass) beyond the city; roads are the asphalt top at y=0
    const margin = CITY_MARGIN;
    // land only: stops at the seawall so it doesn't cover the sea
    const landN = L.half + margin + 200, landS = L.half + 10;
    const groundGeo = new THREE.PlaneGeometry(L.size + margin * 2 + 400, landN + landS).rotateX(-Math.PI / 2).translate(0, 0, (landS - landN) / 2);
    const grassMat = surfaceMaterial('grass', 3, { color: 0x8fa080 });
    this.disposables.push(grassMat);
    const grass = new THREE.Mesh(groundGeo, grassMat);
    grass.position.y = -0.02;
    grass.receiveShadow = true;
    this.group.add(grass);
    this.disposables.push(groundGeo, grass.material as THREE.Material);

    const roadGeo = new THREE.PlaneGeometry(L.size + 2, L.size + 2).rotateX(-Math.PI / 2);
    const road = new THREE.Mesh(roadGeo, this.roadMat);
    road.receiveShadow = true;
    this.group.add(road);
    this.disposables.push(roadGeo);

    const southEdge = L.half + 10;
    fixed(R.ColliderDesc.cuboid(L.half + margin, 0.5, (L.half + margin + southEdge) / 2).setTranslation(0, -0.5, (southEdge - L.half - margin) / 2));
    // Invisible boundary walls
    const wallH = 6;
    fixed(R.ColliderDesc.cuboid(L.half + margin, wallH, 1).setTranslation(0, wallH, -L.half - margin));
    fixed(R.ColliderDesc.cuboid(1, wallH, L.half + margin).setTranslation(-L.half - margin, wallH, 0));
    // east wall: open onto the airfield beyond the margin where the city has an airport
    // (Travel builds the field's ground, fence and runway; see airportLogic)
    const gap = this.ctx.theme.landmarks.airport ? airportLayout(L).wallGap : null;
    const ez0 = -L.half - margin, ez1 = gap ? gap.z0 : L.half + margin;
    fixed(R.ColliderDesc.cuboid(1, wallH, (ez1 - ez0) / 2).setTranslation(L.half + margin, wallH, (ez0 + ez1) / 2));
    const H = this.harbor;
    // Seawall (south) with gaps where the piers start; it reaches down to the sea floor
    const wallSegs: [number, number][] = [];
    {
      let x0 = -L.half - margin;
      for (const p of [...H.piers].sort((a, b) => a.x - b.x)) {
        wallSegs.push([x0, p.x - p.halfW]);
        x0 = p.x + p.halfW;
      }
      wallSegs.push([x0, L.half + margin]);
    }
    for (const [a, b] of wallSegs) {
      fixed(R.ColliderDesc.cuboid((b - a) / 2, 2.1, 0.4).setTranslation((a + b) / 2, 1.2 - 2.1, southEdge));
    }
    // sea floor + walls around the bay (boats stay in; sunk cars come to rest)
    const seaW = H.maxX - H.minX, seaD = H.maxZ - southEdge;
    fixed(R.ColliderDesc.cuboid(seaW / 2, 0.5, seaD / 2).setTranslation(0, SEA_FLOOR_Y - 0.5, southEdge + seaD / 2));
    fixed(R.ColliderDesc.cuboid(1, 8, seaD / 2).setTranslation(H.minX, 0, southEdge + seaD / 2));
    fixed(R.ColliderDesc.cuboid(1, 8, seaD / 2).setTranslation(H.maxX, 0, southEdge + seaD / 2));
    fixed(R.ColliderDesc.cuboid(seaW / 2, 8, 1).setTranslation(0, 0, H.maxZ));

    const waterGeo = new THREE.PlaneGeometry(L.size + margin * 2 + 400, 300).rotateX(-Math.PI / 2);
    const water = new THREE.Mesh(waterGeo, this.waterMat);
    water.position.set(0, WATER_Y, southEdge + 150);
    this.group.add(water);
    this.disposables.push(waterGeo);
    // ripples: a tiling procedural normal map, scrolled in update()
    this.waterNormal = waterNormalTexture();
    this.waterMat.normalMap = this.waterNormal;
    this.waterMat.normalScale.set(0.35, 0.35);
    this.waterMat.needsUpdate = true;
    this.disposables.push(this.waterNormal);
    // Seawall + railing (segments between the piers)
    const railMat = new THREE.MeshStandardMaterial({ color: 0x2a3036, metalness: 0.6, roughness: 0.4 });
    this.disposables.push(railMat);
    let postCount = 0;
    for (const [a, b] of wallSegs) postCount += Math.floor((b - a) / 3) + 1;
    const posts = new THREE.InstancedMesh(this.sharedBox, railMat, postCount);
    let pi = 0;
    for (const [a, b] of wallSegs) {
      const wall = new THREE.Mesh(this.sharedBox, this.sidewalkMat);
      wall.scale.set(b - a, 1.2 + 3, 0.8);
      wall.position.set((a + b) / 2, -0.6 - 3, southEdge);
      this.group.add(wall);
      const rail = new THREE.Mesh(this.sharedBox, railMat);
      rail.scale.set(b - a, 0.08, 0.1);
      rail.position.set((a + b) / 2, 1.45, southEdge);
      this.group.add(rail);
      for (let x = a + 0.1; x <= b && pi < postCount; x += 3) {
        posts.setMatrixAt(pi++, _m.compose(_p.set(x, 0.6, southEdge), _q.identity(), _s.set(0.08, 0.9, 0.08)));
      }
    }
    posts.count = pi;
    this.group.add(posts);
    this.buildHarbor(fixed);

    // Visible boundary: striped concrete barriers along the N/E/W walls (the colliders are the invisible walls)
    {
      const len = 4;
      const run = (L.half + margin) * 2;
      const per = Math.floor(run / len);
      const barrierMat = new THREE.MeshStandardMaterial({ map: this.sidewalkMat.map, color: 0xd8d4cc, roughness: 0.9 });
      const stripeMat = new THREE.MeshStandardMaterial({ color: 0xd23a2a, emissive: 0x3a0a06, roughness: 0.6 });
      const barriers = new THREE.InstancedMesh(this.sharedBox, barrierMat, per * 3);
      const stripes = new THREE.InstancedMesh(this.sharedBox, stripeMat, per * 3);
      const e = L.half + margin - 1.2;
      let n = 0;
      for (let side = 0; side < 3; side++) {
        for (let i = 0; i < per; i++) {
          const t = -L.half - margin + len / 2 + i * len;
          // north wall runs along x; west/east walls along z (stop at the seawall)
          if (side > 0 && t > southEdge - 2) continue;
          const x = side === 0 ? t : side === 1 ? -e : e;
          const z = side === 0 ? -e : t;
          const yaw = side === 0 ? 0 : Math.PI / 2;
          _q.setFromAxisAngle(_up, yaw);
          barriers.setMatrixAt(n, _m.compose(_p.set(x, 0, z), _q, _s.set(len - 0.15, 1.1, 0.7)));
          stripes.setMatrixAt(n, _m.compose(_p.set(x, 0.75, z), _q, _s.set(len * 0.45, 0.18, 0.72)));
          n++;
        }
      }
      barriers.count = stripes.count = n;
      barriers.receiveShadow = barriers.castShadow = true;
      this.group.add(barriers, stripes);
      this.disposables.push(barrierMat, stripeMat);
    }

    // Road markings: dashed center lines + stop lines + crosswalks
    const markGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const markMat = new THREE.MeshStandardMaterial({ color: 0xe8e4d0, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2 });
    const look = lookOf(this.ctx.theme);
    const yellowMat = new THREE.MeshStandardMaterial({ color: look.whiteCentre ? 0xd9d4c6 : 0xe0b020, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2 });
    this.disposables.push(markGeo, markMat, yellowMat);
    const dashes: THREE.Matrix4[] = [];
    const centers: THREE.Matrix4[] = [];
    for (let r = 0; r <= L.n; r++) {
      for (let seg = 0; seg < L.n; seg++) {
        if (!roadMarked(this.ctx.theme, r, seg)) continue; // Indian side streets: paint long gone
        const a = L.roadCenters[seg] + L.roadWidth / 2 + 2;
        const b = L.roadCenters[seg + 1] - L.roadWidth / 2 - 2;
        const c = L.roadCenters[r];
        // center double-yellow (as one wide strip)
        const mid = (a + b) / 2, len = b - a;
        if (look.whiteCentre) {
          // India: a broken white line, some of it long worn away
          for (let t = a + 2; t < b - 2; t += 5) {
            if (Math.abs(Math.sin(t * 7.3 + r * 3.1 + seg)) < 0.28) continue;
            centers.push(new THREE.Matrix4().compose(_p.set(t, 0.01, c), _q.identity(), _s.set(2.6, 1, 0.14)));
            centers.push(new THREE.Matrix4().compose(_p.set(c, 0.01, t), _q.identity(), _s.set(0.14, 1, 2.6)));
          }
        } else {
          centers.push(new THREE.Matrix4().compose(_p.set(mid, 0.01, c), _q.identity(), _s.set(len, 1, 0.3)));
          centers.push(new THREE.Matrix4().compose(_p.set(c, 0.01, mid), _q.identity(), _s.set(0.3, 1, len)));
        }
        // crosswalk stripes at both ends of each segment
        for (const end of [a - 1.2, b + 1.2]) {
          for (let k = -2; k <= 2; k++) {
            const off = k * (L.roadWidth / 5.5);
            dashes.push(new THREE.Matrix4().compose(_p.set(end, 0.012, c + off), _q.identity(), _s.set(2.2, 1, 1.1)));
            dashes.push(new THREE.Matrix4().compose(_p.set(c + off, 0.012, end), _q.identity(), _s.set(1.1, 1, 2.2)));
          }
        }
        // lane edge dashes
        for (let t = a + 2; t < b - 2; t += 7) {
          for (const side of [-1, 1]) {
            const lane = c + side * (L.roadWidth / 2 - 0.6);
            dashes.push(new THREE.Matrix4().compose(_p.set(t, 0.011, lane), _q.identity(), _s.set(3, 1, 0.15)));
            dashes.push(new THREE.Matrix4().compose(_p.set(lane, 0.011, t), _q.identity(), _s.set(0.15, 1, 3)));
          }
        }
      }
    }
    this.group.add(this.chunked(markGeo, markMat, dashes, false, true, 260));
    this.group.add(this.chunked(markGeo, yellowMat, centers, false, true, 260));

    // Traffic lights at every intersection: four poles, each with one bulb facing its approach
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x2b2f33, metalness: 0.5, roughness: 0.5 });
    this.disposables.push(poleMat);
    const poles: THREE.Matrix4[] = [];
    const heads: THREE.Matrix4[] = [];
    const bulbs: THREE.Matrix4[] = [];
    const corner = L.roadWidth / 2 + 0.8;
    L.nodes.forEach((nd, idx) => {
      if (junctionControl(this.ctx.theme, nd.i, nd.j) !== 'signal') return; // Indian cities: most junctions have no signals
      // approach directions: cars arriving along +x/-x use axis x, along z use axis z
      const corners: [number, number, 'x' | 'z', number][] = [
        [-corner, -corner, 'x', Math.PI / 2],
        [corner, corner, 'x', -Math.PI / 2],
        [corner, -corner, 'z', Math.PI],
        [-corner, corner, 'z', 0],
      ];
      for (const [dx, dz, axis, rot] of corners) {
        const x = nd.x + dx, z = nd.z + dz;
        if (Math.abs(x) > L.half || Math.abs(z) > L.half) continue;
        poles.push(new THREE.Matrix4().compose(_p.set(x, 0, z), _q.identity(), _s.set(0.18, 4.2, 0.18)));
        _q.setFromAxisAngle(UP, rot);
        heads.push(new THREE.Matrix4().compose(_p.set(x, 3.6, z), _q, _s.set(0.45, 1.1, 0.4)));
        const fx = Math.sin(rot) * 0.22, fz = Math.cos(rot) * 0.22;
        bulbs.push(new THREE.Matrix4().compose(_p.set(x + fx, 4.15, z + fz), _q.identity(), _s.set(0.3, 0.3, 0.3)));
        this.bulbInfo.push({ node: idx, axis });
      }
    });
    let signalMat = poleMat;
    if (look.signalPole) {
      const bands = bandTexture(look.signalPole, true);
      signalMat = new THREE.MeshStandardMaterial({ map: bands, roughness: 0.7 });
      useMetreUVs(signalMat, 1);
      this.disposables.push(bands, signalMat);
    }
    this.group.add(this.chunked(this.sharedBox, signalMat, poles, true, true, 320));
    this.group.add(this.chunked(this.sharedBox, poleMat, heads, true, true, 320));
    const bulbGeo = new THREE.SphereGeometry(0.5, 8, 6);
    const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    this.disposables.push(bulbGeo, bulbMat);
    this.bulbs = this.instanced(bulbGeo, bulbMat, bulbs, false);
    for (let i = 0; i < this.bulbs.count; i++) this.bulbs.setColorAt(i, _c.setHex(0xff0000));
    this.group.add(this.bulbs);

    // Grass verge outside the outer ring road with a tree line
    const treeRand = mulberry32(99);
    const trees: [number, number][] = [];
    for (let k = 0; k < 120; k++) {
      const side = k % 3;
      const t = (treeRand() - 0.5) * (L.size + margin);
      const off = L.half + 12 + treeRand() * (margin - 18);
      if (side === 0) trees.push([t, -off]);
      else if (side === 1) trees.push([-off, t]);
      else trees.push([off, t]);
    }
    // keep the stunt-park lanes clear
    const ramps = rampLayout(L);
    const garages = garageLayout(L);
    const pads = helipadLayout(L);
    const park = stuntParkLayout(L);
    // (the army base, in cities that have one) and the airport
    const base = this.ctx.theme.landmarks.militaryBase ? militaryBaseLayout(L) : null;
    const airport = airportLayout(L);
    this.addTrees(trees.filter(([x, z]) => !inRampCorridor(x, z, ramps) && !nearGarage(garages, x, z) && !nearHelipad(pads, x, z) && !inStuntPark(park, x, z) && !(base && inBase(base, x, z, 5)) && !nearAirport(airport, x, z)), true);
  }

  // ---------------------------------------------------------------- districts
  /** Builds one district's blocks/buildings/props. Called lazily, spread over frames. */
  buildDistrict(d: DistrictId): void {
    if (this.built.has(d)) return;
    this.built.add(d);
    const { R, world } = this.ctx.physics;
    const L: CityLayout = this.ctx.layout;
    const staticGroups = groups(G.STATIC, G.ALL);
    const blocks = L.blocks.filter((b) => b.district === d);
    const rand = mulberry32(d.length * 977 + 13);

    const sidewalks: THREE.Matrix4[] = [];
    const parkTops: THREE.Matrix4[] = [];
    const byKind: Record<string, { m: THREE.Matrix4; color: number }[]> = { tower: [], shop: [], house: [], warehouse: [] };
    const roofs: THREE.Matrix4[] = [];
    const gables: { m: THREE.Matrix4; color: number }[] = [];
    const kitInst: Record<string, THREE.Matrix4[][]> = {};
    const neon: { m: THREE.Matrix4; color: number }[] = [];
    const doors: THREE.Matrix4[] = [];
    const awnings: { m: THREE.Matrix4; color: number }[] = [];
    const rooftop: THREE.Matrix4[] = [];
    const podium: THREE.Matrix4[] = [];
    const ledges: { m: THREE.Matrix4; color: number }[] = [];
    const trees: [number, number][] = [];
    const palette = PALETTES[d];
    const skyPad = tallestTower(L); // its roof is a helipad: keep it clear
    // Indian district styles are built by the India kit (world/india); us-* keeps the path below
    const style = this.india?.styleOf(d) ?? null;
    const indiaPieces: Piece[] = [];

    for (const b of blocks) {
      const w = b.maxX - b.minX, dd = b.maxZ - b.minZ;
      const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
      sidewalks.push(new THREE.Matrix4().compose(_p.set(cx, 0, cz), _q.identity(), _s.set(w, CURB_H, dd)));
      world.createCollider(R.ColliderDesc.cuboid(w / 2, CURB_H / 2, dd / 2).setTranslation(cx, CURB_H / 2, cz).setCollisionGroups(staticGroups).setFriction(0.9));

      for (const lot of b.lots) {
        if (lot.kind === 'park') {
          parkTops.push(new THREE.Matrix4().compose(_p.set(lot.x, CURB_H, lot.z), _q.identity(), _s.set(lot.w, 0.02, lot.d)));
          const hall = lot === assemblyLot(L, this.ctx.theme); // its lawns stay open
          for (let k = 0; k < 14; k++) {
            const tx = lot.x + (rand() - 0.5) * lot.w * 0.85, tz = lot.z + (rand() - 0.5) * lot.d * 0.85;
            if (!hall) trees.push([tx, tz]);
          }
          continue;
        }
        if (style && this.india) {
          indiaPieces.push(...this.india.lotPieces(lot, style, CURB_H, lot === skyPad));
        } else {
        const color = palette[Math.floor(lot.seed * palette.length) % palette.length];
        // US suburbs: a real house model (Kenney suburban kit) stretched to the lot, facing its door
        // (shops and warehouses use the commercial / industrial kits the same way)
        const kitId = style || lot === skyPad ? '' : lot.kind === 'house' ? 'us-house' : lot.kind === 'shop' ? 'us-shop' : lot.kind === 'warehouse' ? 'us-warehouse' : '';
        const hk = kitId ? kit(kitId) : null;
        if (hk) {
          const houseModels = (kitInst[kitId] ??= []);
          const mi = Math.floor(lot.seed * 977) % hk.models.length;
          const hm = hk.models[mi];
          const alongX = !!lot.door && lot.door.nx !== 0; // front faces +-X: the model's width runs along Z
          _q.setFromAxisAngle(UP, lot.door ? Math.atan2(lot.door.nx, lot.door.nz) : 0);
          _s.set((alongX ? lot.d : lot.w) / hm.w, (lot.h * (lot.kind === 'house' ? 1.2 : 1)) / hm.h, (alongX ? lot.w : lot.d) / hm.d);
          (houseModels[mi] ??= []).push(new THREE.Matrix4().compose(_p.set(lot.x, CURB_H, lot.z), _q, _s));
        } else {
          byKind[lot.kind].push({ m: new THREE.Matrix4().compose(_p.set(lot.x, CURB_H, lot.z), _q.identity(), _s.set(lot.w, lot.h, lot.d)), color });
          if (lot.kind === 'tower' && lot.h > 14) {
            // street level: a glass shopfront wrapped round the base, a concrete fascia over it,
            // and a cornice where the walls meet the roof (visual only: the collider is the box)
            const base = SHOP_BAND;
            podium.push(new THREE.Matrix4().compose(_p.set(lot.x, CURB_H, lot.z), _q.identity(), _s.set(lot.w + 0.06, base, lot.d + 0.06)));
            ledges.push({ m: new THREE.Matrix4().compose(_p.set(lot.x, CURB_H + base, lot.z), _q.identity(), _s.set(lot.w + 0.5, 0.55, lot.d + 0.5)), color });
            if (lot !== skyPad) ledges.push({ m: new THREE.Matrix4().compose(_p.set(lot.x, CURB_H + lot.h - 0.7, lot.z), _q.identity(), _s.set(lot.w + 0.7, 0.7, lot.d + 0.7)), color });
          }
        }
        world.createCollider(R.ColliderDesc.cuboid(lot.w / 2, lot.h / 2, lot.d / 2).setTranslation(lot.x, CURB_H + lot.h / 2, lot.z).setCollisionGroups(staticGroups));

        if (lot.kind === 'house' && !hk) {
          // Pitched (gable) roof: a solid triangular prism in the wall colour fills the gables,
          // and two slabs sit on its slopes with an overhang at the eaves.
          // (The old version tilted the slabs the wrong way, giving a V-shaped "butterfly" roof
          // with open gable ends.)
          const ridgeAlongX = lot.w > lot.d;
          const span = ridgeAlongX ? lot.d : lot.w;
          const len = ridgeAlongX ? lot.w : lot.d;
          const roofH = Math.min(4, span * 0.32);
          const baseY = CURB_H + lot.h;
          // gable prism: unit geometry has its ridge along Z, so rotate when the ridge runs along X
          _q.setFromAxisAngle(UP, ridgeAlongX ? Math.PI / 2 : 0);
          gables.push({ m: new THREE.Matrix4().compose(_p.set(lot.x, baseY, lot.z), _q, _s.set(span, roofH, len)), color });
          const ang = Math.atan2(roofH, span / 2);
          const slope = Math.hypot(span / 2, roofH);
          const t = 0.16; // slab thickness
          const over = 0.45; // eave overhang
          for (const side of [-1, 1]) {
            // slab in the prism's local frame (ridge along Z): it runs from the ridge (x=0, y=roofH)
            // down to the eave (x = side*span/2, y = 0), extended past the eave by `over`
            const L2 = slope + over;
            const cxL = side * ((slope + over) / 2) * Math.cos(ang);
            const cyL = roofH - ((slope + over) / 2) * Math.sin(ang);
            // push the slab out along its normal so its underside rests on the prism
            const nx = side * Math.sin(ang), ny = Math.cos(ang);
            const lx = cxL + nx * t / 2, ly = cyL + ny * t / 2;
            _q2.setFromAxisAngle(Z_AXIS, -side * ang); // tilt down toward the eave
            _q.setFromAxisAngle(UP, ridgeAlongX ? Math.PI / 2 : 0);
            const qq = new THREE.Quaternion().copy(_q).multiply(_q2);
            // local x offset rotated by the ridge rotation
            const wx = ridgeAlongX ? 0 : lx;
            const wz = ridgeAlongX ? -lx : 0;
            _p.set(lot.x + wx, baseY + ly, lot.z + wz);
            // centered unit box: scale x = slab length across, y = thickness, z = along the ridge
            roofs.push(new THREE.Matrix4().compose(_p, qq, _s.set(L2, t, len + 0.8)));
          }
          // small garden trees
          if (rand() < 0.6) trees.push([lot.x + (rand() < 0.5 ? -1 : 1) * (lot.w / 2 + 2.5), lot.z + (rand() - 0.5) * lot.d]);
        }
        if ((lot.kind === 'warehouse' || lot.kind === 'tower') && lot !== skyPad && !hk) {
          const n = lot.kind === 'warehouse' ? 3 : 2;
          for (let k = 0; k < n; k++) {
            const sx = 1.5 + rand() * 2.5, sy = 1 + rand() * 1.5, sz = 1.5 + rand() * 2.5;
            rooftop.push(new THREE.Matrix4().compose(_p.set(lot.x + (rand() - 0.5) * (lot.w - sx), CURB_H + lot.h, lot.z + (rand() - 0.5) * (lot.d - sz)), _q.identity(), _s.set(sx, sy, sz)));
          }
        }
        if (lot.neon && lot.door) {
          const n = lot.door;
          const signW = Math.min(lot.kind === 'tower' ? 7 : 5, (n.nx !== 0 ? lot.d : lot.w) * 0.7);
          const y = CURB_H + Math.min(lot.h - 1.5, 4.6 + rand() * 2);
          _p.set(n.x + n.nx * 0.08, y, n.z + n.nz * 0.08);
          _q.setFromAxisAngle(UP, Math.atan2(n.nx, n.nz));
          neon.push({ m: new THREE.Matrix4().compose(_p, _q, _s.set(signW, 1.1, 0.06)), color: NEON_COLORS[Math.floor(rand() * NEON_COLORS.length)] });
          if (lot.kind === 'tower' && lot.h > 30 && rand() < 0.6) {
            // vertical blade sign at the corner
            _p.set(n.x + n.nx * 0.6 + (n.nz !== 0 ? lot.w * 0.42 : 0), CURB_H + lot.h * 0.55, n.z + n.nz * 0.6 + (n.nx !== 0 ? lot.d * 0.42 : 0));
            neon.push({ m: new THREE.Matrix4().compose(_p, _q, _s.set(0.12, lot.h * 0.35, 1.2)), color: NEON_COLORS[Math.floor(rand() * NEON_COLORS.length)] });
          }
        }
        }
        if (lot.door) {
          const n = lot.door;
          _q.setFromAxisAngle(UP, Math.atan2(n.nx, n.nz));
          doors.push(new THREE.Matrix4().compose(_p.set(n.x + n.nx * 0.05, CURB_H, n.z + n.nz * 0.05), _q, lot.kind === 'house' ? _s.set(1.0, 2.15, 0.1) : _s.set(1.6, 2.35, 0.12)));
          if (!style && (lot.kind === 'shop' || (lot.kind === 'tower' && rand() < 0.4))) {
            _p.set(n.x + n.nx * 1.0, CURB_H + 3.0, n.z + n.nz * 1.0);
            awnings.push({ m: new THREE.Matrix4().compose(_p, _q, _s.set(4.5, 0.15, 2)), color: NEON_COLORS[Math.floor(rand() * NEON_COLORS.length)] });
          }
          const info: DoorInfo = {
            position: new THREE.Vector3(n.x + n.nx * 0.9, CURB_H, n.z + n.nz * 0.9),
            normal: new THREE.Vector3(n.nx, 0, n.nz),
            enterable: n.enterable,
            interior: lot.kind === 'house' ? 'safehouse' : 'shop',
            lot,
          };
          this.doors.push(info);
          if (n.enterable) this.addDoorMarker(info);
        }
      }
    }

    this.group.add(this.chunked(this.sharedBox, this.sidewalkMat, sidewalks, false, true));
    if (parkTops.length) {
      const parkMat = surfaceMaterial('grass', 3, { color: 0x9fb090 });
      this.disposables.push(parkMat);
      this.group.add(this.chunked(this.sharedBox, parkMat, parkTops, false, true));
    }
    for (const kind of Object.keys(byKind)) {
      const list = byKind[kind];
      if (!list.length) continue;
      this.group.add(this.chunked(this.sharedBox, this.buildingMats[kind], list.map((e) => e.m), true, true, CHUNK_FAR, list.map((e) => e.color)));
    }
    if (roofs.length) {
      const roofMat = surfaceMaterial('roof', 2.4, { color: 0xc8b0a8 });
      const slabGeo = new THREE.BoxGeometry(1, 1, 1);
      this.disposables.push(roofMat, slabGeo);
      this.group.add(this.chunked(slabGeo, roofMat, roofs, true));
    }
    for (const [id, perModel] of Object.entries(kitInst)) {
      const k = kit(id);
      if (k) perModel.forEach((mats, i) => {
        if (mats && mats.length) this.group.add(this.chunked(k.models[i].geo, k.material, mats, true, true));
      });
    }
    if (gables.length) {
      const gableMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 });
      const tri = new THREE.Shape([new THREE.Vector2(-0.5, 0), new THREE.Vector2(0.5, 0), new THREE.Vector2(0, 1)]);
      const prism = new THREE.ExtrudeGeometry(tri, { depth: 1, bevelEnabled: false }).translate(0, 0, -0.5);
      prism.computeVertexNormals();
      this.disposables.push(gableMat, prism);
      this.group.add(this.chunked(prism, gableMat, gables.map((e) => e.m), true, true, CHUNK_FAR, gables.map((e) => e.color)));
    }
    if (rooftop.length) {
      const rtMat = new THREE.MeshStandardMaterial({ color: 0x8d9196, roughness: 0.6, metalness: 0.3 });
      this.disposables.push(rtMat);
      this.group.add(this.chunked(this.sharedBox, rtMat, rooftop, true, true, 300));
    }
    if (podium.length) {
      // dark shop glass: reflects the sky/env by day, lit from inside at night (emissive)
      const glass = shopfrontMaterial(SHOP_BAND);
      this.shopGlass.push(glass);
      this.disposables.push(glass, glass.map!, glass.emissiveMap!);
      this.group.add(this.chunked(this.sharedBox, glass, podium, false, true, 300));
    }
    if (ledges.length) {
      const ledgeMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 });
      this.disposables.push(ledgeMat);
      // the wall colour, lightened: reads as stone trim
      this.group.add(this.chunked(this.sharedBox, ledgeMat, ledges.map((e) => e.m), true, true, CHUNK_FAR, ledges.map((e) => _c.setHex(e.color).lerp(_white, 0.45).getHex())));
    }
    if (neon.length) {
      const neonGeo = new THREE.BoxGeometry(1, 1, 1);
      this.disposables.push(neonGeo);
      this.group.add(this.chunked(neonGeo, this.neonMat, neon.map((e) => e.m), false, false, CHUNK_FAR, neon.map((e) => e.color)));
    }
    if (awnings.length) {
      const awMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 });
      this.disposables.push(awMat);
      const awGeo = new THREE.BoxGeometry(1, 1, 1);
      this.disposables.push(awGeo);
      this.group.add(this.chunked(awGeo, awMat, awnings.map((e) => e.m), true, true, 300, awnings.map((e) => _c.setHex(e.color).multiplyScalar(0.6).getHex())));
    }
    if (doors.length) {
      const doorMat = new THREE.MeshStandardMaterial({ color: 0x2a2018, roughness: 0.6 });
      this.disposables.push(doorMat);
      this.group.add(this.chunked(this.sharedBox, doorMat, doors, false, true, 250));
    }
    if (trees.length) this.addTrees(trees, false);
    if (indiaPieces.length) this.india!.addPieces(indiaPieces);
    this.addStreetlights(blocks.map((b) => b.ix * 1000 + b.iz));
  }

  private addStreetlights(blockKeys: number[]): void {
    const L = this.ctx.layout;
    const keys = new Set(blockKeys);
    const lights = L.streetlights.filter((s) => {
      for (const b of L.blocks) {
        if (!keys.has(b.ix * 1000 + b.iz)) continue;
        if (s.x >= b.minX - 0.01 && s.x <= b.maxX + 0.01 && s.z >= b.minZ - 0.01 && s.z <= b.maxZ + 0.01) return true;
      }
      return false;
    });
    if (!lights.length) return;
    const poleMat = this.poleMat;
    const poles: THREE.Matrix4[] = [], arms: THREE.Matrix4[] = [], lamps: THREE.Matrix4[] = [], pools: THREE.Matrix4[] = [];
    const { R, world } = this.ctx.physics;
    for (const s of lights) {
      poles.push(new THREE.Matrix4().compose(_p.set(s.x, CURB_H, s.z), _q.identity(), _s.set(0.16, 6.5, 0.16)));
      const ax = s.x + s.nx * 1.2, az = s.z + s.nz * 1.2;
      arms.push(new THREE.Matrix4().compose(_p.set(ax, CURB_H + 6.4, az), _q.identity(), _s.set(Math.abs(s.nx) * 2.4 + 0.12, 0.12, Math.abs(s.nz) * 2.4 + 0.12)));
      const lx = s.x + s.nx * 2.3, lz = s.z + s.nz * 2.3;
      lamps.push(new THREE.Matrix4().compose(_p.set(lx, CURB_H + 6.25, lz), _q.identity(), _s.set(0.7, 0.18, 0.4)));
      pools.push(new THREE.Matrix4().compose(_p.set(lx, 0.03, lz), _q.identity(), _s.set(11, 1, 11)));
      // solid for people and bullets, but cars pass through: Breakables knocks the pole over instead
      world.createCollider(R.ColliderDesc.cylinder(3.3, 0.14).setTranslation(s.x, 3.3, s.z).setCollisionGroups(groups(G.STATIC, G.ALL & ~G.VEHICLE)));
    }
    const poleMesh = this.instanced(this.sharedBox, poleMat, poles, true);
    const armMesh = this.instanced(this.sharedBox, poleMat, arms, false);
    const lampMesh = this.instanced(this.sharedBox, this.lampMat, lamps, false);
    this.group.add(poleMesh, armMesh, lampMesh);
    const poolGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.disposables.push(poolGeo);
    const poolMesh = this.instanced(poolGeo, this.poolMat, pools, false);
    poolMesh.renderOrder = 2;
    this.group.add(poolMesh);
    for (const m of [poleMesh, armMesh, lampMesh, poolMesh]) m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    lights.forEach((l, i) => {
      this.breakables.push({
        x: l.x, z: l.z, nx: l.nx, nz: l.nz, broken: false, timer: 0,
        parts: [
          { mesh: poleMesh, index: i, matrix: poles[i] },
          { mesh: armMesh, index: i, matrix: arms[i] },
          { mesh: lampMesh, index: i, matrix: lamps[i] },
          { mesh: poolMesh, index: i, matrix: pools[i] },
        ],
      });
    });
  }

  private treeGeo: { trunk: THREE.BufferGeometry; crown: THREE.BufferGeometry; trunkMat: THREE.Material; crownMat: THREE.Material } | null = null;
  private addTrees(pts: [number, number][], verge: boolean): void {
    if (!this.treeGeo) {
      this.treeGeo = {
        trunk: new THREE.CylinderGeometry(0.18, 0.26, 1, 6).translate(0, 0.5, 0),
        crown: new THREE.IcosahedronGeometry(1, 0),
        trunkMat: new THREE.MeshStandardMaterial({ color: 0x5a4030, roughness: 1 }),
        crownMat: new THREE.MeshStandardMaterial({ color: 0x3f6b33, roughness: 0.9, flatShading: true }),
      };
      this.disposables.push(this.treeGeo.trunk, this.treeGeo.crown, this.treeGeo.trunkMat, this.treeGeo.crownMat);
    }
    const { R, world } = this.ctx.physics;
    const trunks: THREE.Matrix4[] = [], crowns: { m: THREE.Matrix4; color: number }[] = [];
    const rand = mulberry32(pts.length * 31 + (verge ? 1 : 2));
    const baseY = verge ? 0 : CURB_H;
    for (const [x, z] of pts) {
      const h = 2.5 + rand() * 2;
      const r = 1.6 + rand() * 1.4;
      trunks.push(new THREE.Matrix4().compose(_p.set(x, baseY, z), _q.identity(), _s.set(1, h, 1)));
      _q.setFromAxisAngle(UP, rand() * Math.PI);
      crowns.push({ m: new THREE.Matrix4().compose(_p.set(x, baseY + h + r * 0.6, z), _q, _s.set(r, r * 1.2, r)), color: [0x3f6b33, 0x4d7a3a, 0x355c2c, 0x5b7f3a][Math.floor(rand() * 4)] });
      world.createCollider(R.ColliderDesc.cylinder(h / 2, 0.25).setTranslation(x, baseY + h / 2, z).setCollisionGroups(groups(G.STATIC, G.ALL)));
    }
    this.group.add(this.chunked(this.treeGeo.trunk, this.treeGeo.trunkMat, trunks, true, true, 420));
    this.group.add(this.chunked(this.treeGeo.crown, this.treeGeo.crownMat, crowns.map((c) => c.m), true, true, 420, crowns.map((c) => c.color)));
  }

  addDoorMarker(info: DoorInfo): void {
    const geo = new THREE.TorusGeometry(0.55, 0.06, 6, 24).rotateX(Math.PI / 2);
    const ring = new THREE.Mesh(geo, this.doorGlowMat);
    ring.position.copy(info.position).y += 0.08;
    this.group.add(ring);
    const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.25, 0.5, 4).rotateX(Math.PI), this.doorGlowMat);
    arrow.position.copy(info.position).y += 2.9;
    this.group.add(arrow);
    this.markers.push(arrow);
    this.disposables.push(geo, arrow.geometry);
  }

  /** Instanced content split into 160 m cells (frustum/shadow/distance culled). */
  private chunked(geo: THREE.BufferGeometry, mat: THREE.Material, mats: THREE.Matrix4[], cast: boolean, receive = true, maxDist = CHUNK_FAR, colors?: number[]): THREE.Group {
    const ch = new ChunkedInstances(geo, mat, mats, { cell: CHUNK_CELL, maxDist, castShadow: cast, receiveShadow: receive, colors });
    this.chunkSets.push(ch);
    return ch.group;
  }

  private instanced(geo: THREE.BufferGeometry, mat: THREE.Material, mats: THREE.Matrix4[], cast: boolean, receive = true): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, mats.length));
    mats.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.count = mats.length;
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    mesh.computeBoundingSphere();
    return mesh;
  }

  /** Piers (drive-on decks on pilings), the lighthouse island, rocks and palms. */
  private buildHarbor(fixed: (desc: ReturnType<typeof this.ctx.physics.R.ColliderDesc.cuboid>) => unknown): void {
    const { R, world } = this.ctx.physics;
    const H = this.harbor;
    const deckMat = new THREE.MeshStandardMaterial({ map: surface('paving').map, color: 0x8a6a4a, roughness: 0.9 });
    const pileMat = new THREE.MeshStandardMaterial({ color: 0x4a3b2c, roughness: 0.95 });
    const sandMat = new THREE.MeshStandardMaterial({ color: 0xd9c690, roughness: 1 });
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x6b6862, roughness: 0.95, flatShading: true });
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x3f7a35, roughness: 0.8, side: THREE.DoubleSide });
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x7a5c3e, roughness: 0.95 });
    const white = new THREE.MeshStandardMaterial({ color: 0xf2efe8, roughness: 0.6 });
    const red = new THREE.MeshStandardMaterial({ color: 0xc7302a, roughness: 0.55 });
    this.lighthouseLamp = new THREE.MeshBasicMaterial({ color: 0xfff1b8, toneMapped: false });
    this.disposables.push(deckMat, pileMat, sandMat, rockMat, leafMat, trunkMat, white, red, this.lighthouseLamp);
    const pileGeo = new THREE.CylinderGeometry(0.22, 0.25, 1, 8).translate(0, 0.5, 0);
    this.disposables.push(pileGeo);
    // piers: deck top flush with the road (y = 0) so cars drive straight on
    let piles = 0;
    for (const p of H.piers) piles += (Math.floor((p.z1 - p.z0) / 6) + 1) * 2;
    const pileMesh = new THREE.InstancedMesh(pileGeo, pileMat, piles);
    let k = 0;
    for (const p of H.piers) {
      const len = p.z1 - p.z0;
      const deck = new THREE.Mesh(this.sharedBox, deckMat);
      deck.scale.set(p.halfW * 2, 0.4, len);
      deck.position.set(p.x, -0.4, p.z0 + len / 2);
      deck.receiveShadow = deck.castShadow = true;
      this.group.add(deck);
      fixed(R.ColliderDesc.cuboid(p.halfW, 0.2, len / 2).setTranslation(p.x, -0.2, p.z0 + len / 2));
      for (let z = p.z0 + 2; z <= p.z1; z += 6) {
        for (const sx of [-1, 1]) {
          pileMesh.setMatrixAt(k++, _m.compose(_p.set(p.x + sx * (p.halfW - 0.3), SEA_FLOOR_Y, z), _q.identity(), _s.set(1, -SEA_FLOOR_Y + 0.25, 1)));
        }
      }
      // low kerb along the sides (cars can still go off the end: it's a long way down)
      for (const sx of [-1, 1]) {
        const kerb = new THREE.Mesh(this.sharedBox, pileMat);
        kerb.scale.set(0.3, 0.25, len);
        kerb.position.set(p.x + sx * (p.halfW - 0.15), 0, p.z0 + len / 2);
        this.group.add(kerb);
        fixed(R.ColliderDesc.cuboid(0.15, 0.125, len / 2).setTranslation(p.x + sx * (p.halfW - 0.15), 0.125, p.z0 + len / 2));
      }
    }
    pileMesh.count = k;
    this.group.add(pileMesh);
    // the island: a sandy mound with rocks, palms and a striped lighthouse
    const is = H.island;
    const moundGeo = new THREE.CylinderGeometry(is.r, is.r + 7, is.top - SEA_FLOOR_Y, 40, 1);
    this.disposables.push(moundGeo);
    const mound = new THREE.Mesh(moundGeo, sandMat);
    mound.position.set(is.x, (is.top + SEA_FLOOR_Y) / 2, is.z);
    mound.receiveShadow = true;
    this.group.add(mound);
    world.createCollider(R.ColliderDesc.cylinder((is.top - SEA_FLOOR_Y) / 2, is.r).setTranslation(is.x, (is.top + SEA_FLOOR_Y) / 2, is.z).setCollisionGroups(groups(G.STATIC, G.ALL)).setFriction(0.9));
    const grassTop = new THREE.Mesh(new THREE.CircleGeometry(is.r * 0.7, 32).rotateX(-Math.PI / 2), surfaceMaterial('grass', 3, { color: 0x8fa080 }));
    this.disposables.push(grassTop.geometry, grassTop.material as THREE.Material);
    grassTop.position.set(is.x, is.top + 0.02, is.z);
    this.group.add(grassTop);
    const rockGeo = new THREE.IcosahedronGeometry(1, 0);
    this.disposables.push(rockGeo);
    const rnd = mulberry32(4242);
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, 22);
    for (let i = 0; i < rocks.count; i++) {
      const a = (i / rocks.count) * Math.PI * 2 + rnd() * 0.2;
      const rr = is.r + 0.5 + rnd() * 2.5;
      const sc = 0.8 + rnd() * 1.8;
      _q.setFromAxisAngle(_up, rnd() * 6);
      rocks.setMatrixAt(i, _m.compose(_p.set(is.x + Math.cos(a) * rr, WATER_Y + sc * 0.2, is.z + Math.sin(a) * rr), _q, _s.set(sc * 1.3, sc, sc)));
    }
    rocks.castShadow = true;
    this.group.add(rocks);
    // palms: curved trunk segments + drooping fronds
    const trunkGeo = new THREE.CylinderGeometry(0.16, 0.24, 1, 7).translate(0, 0.5, 0);
    const frondGeo = new THREE.PlaneGeometry(0.9, 3.2).translate(0, 1.6, 0);
    this.disposables.push(trunkGeo, frondGeo);
    for (let i = 0; i < 5; i++) {
      const a = 0.6 + i * 1.25 + rnd() * 0.4;
      const rr = is.r * (0.45 + rnd() * 0.35);
      const tx = is.x + Math.cos(a) * rr, tz = is.z + Math.sin(a) * rr;
      const palm = new THREE.Group();
      palm.position.set(tx, is.top, tz);
      palm.rotation.y = rnd() * 6;
      let y = 0, x = 0;
      for (let s = 0; s < 5; s++) {
        const seg = new THREE.Mesh(trunkGeo, trunkMat);
        seg.position.set(x, y, 0);
        seg.scale.set(1 - s * 0.08, 1.5, 1 - s * 0.08);
        seg.rotation.z = -0.06 * s;
        seg.castShadow = true;
        palm.add(seg);
        y += 1.48;
        x += 0.1 * s;
      }
      for (let f = 0; f < 7; f++) {
        const fr = new THREE.Mesh(frondGeo, leafMat);
        fr.position.set(x, y, 0);
        fr.rotation.set(0, (f / 7) * Math.PI * 2, 0);
        fr.rotateX(1.15);
        fr.castShadow = true;
        palm.add(fr);
      }
      this.group.add(palm);
    }
    // lighthouse (solid), with a lamp room and a sweeping beam
    const LH = 15;
    const lx = is.x, lz = is.z;
    const towerGeo = new THREE.CylinderGeometry(1.7, 2.4, 1, 20).translate(0, 0.5, 0);
    this.disposables.push(towerGeo);
    const bands = 5;
    for (let b = 0; b < bands; b++) {
      const t0 = b / bands, t1 = (b + 1) / bands;
      const band = new THREE.Mesh(towerGeo, b % 2 ? red : white);
      const r0 = 2.4 - 0.7 * t0;
      band.position.set(lx, is.top + LH * t0, lz);
      band.scale.set(r0 / 2.4, LH * (t1 - t0), r0 / 2.4);
      band.castShadow = true;
      this.group.add(band);
    }
    world.createCollider(R.ColliderDesc.cylinder(LH / 2, 2.2).setTranslation(lx, is.top + LH / 2, lz).setCollisionGroups(groups(G.STATIC, G.ALL)));
    const gallery = new THREE.Mesh(towerGeo, white);
    gallery.position.set(lx, is.top + LH, lz);
    gallery.scale.set(1.15, 0.3, 1.15);
    this.group.add(gallery);
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 1.6, 16), this.lighthouseLamp);
    this.disposables.push(lamp.geometry);
    lamp.position.set(lx, is.top + LH + 1.1, lz);
    this.group.add(lamp);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(1.6, 1.4, 16), red);
    this.disposables.push(cap.geometry);
    cap.position.set(lx, is.top + LH + 2.6, lz);
    this.group.add(cap);
    // keeper's door (decor)
    const door = new THREE.Mesh(this.sharedBox, pileMat);
    door.scale.set(1.1, 2, 0.2);
    door.position.set(lx, is.top, lz + 2.3);
    this.group.add(door);
    // the beam: two long additive cones back to back, rotating
    const beamMat = new THREE.MeshBasicMaterial({ color: 0xfff1c0, transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const beamGeo = new THREE.ConeGeometry(4, 60, 16, 1, true).rotateZ(Math.PI / 2).translate(30, 0, 0);
    this.disposables.push(beamMat, beamGeo);
    const beam = new THREE.Group();
    beam.position.copy(lamp.position);
    for (const r of [0, Math.PI]) {
      const c = new THREE.Mesh(beamGeo, beamMat);
      c.rotation.y = r;
      beam.add(c);
    }
    this.group.add(beam);
    this.lighthouseBeam = beam;
  }

  /** Light colors + marker bob. Visual only. */
  update(dt: number, time: number): void {
    const cam = this.ctx.camera.position;
    for (const ch of this.chunkSets) ch.cull(cam.x, cam.z);
    this.india?.update(dt, this.ctx.env.night);
    // shopfronts glow warm after dark
    for (const g of this.shopGlass) g.emissiveIntensity = 0.15 + 0.7 * this.ctx.env.night;
    if (this.waterNormal) {
      this.waterNormal.offset.set(time * 0.012, time * 0.007);
    }
    if (this.lighthouseBeam) {
      const night = this.ctx.env.night;
      this.lighthouseBeam.rotation.y = time * 0.6;
      this.lighthouseBeam.visible = night > 0.15;
      (this.lighthouseBeam.children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>).material.opacity = 0.05 + 0.1 * night;
      this.lighthouseLamp!.color.setScalar(0.6 + 1.6 * night).multiply(_c.setHex(0xfff1b8));
    }
    this.lightTimer -= dt;
    if (this.bulbs && this.lightTimer <= 0) {
      this.lightTimer = 0.2;
      for (let i = 0; i < this.bulbInfo.length; i++) {
        const b = this.bulbInfo[i];
        const col = lightFor(time, b.node, b.axis);
        this.bulbs.setColorAt(i, _c.setHex(col === 'green' ? 0x30ff60 : col === 'yellow' ? 0xffc020 : 0xff2a2a).multiplyScalar(2));
      }
      if (this.bulbs.instanceColor) this.bulbs.instanceColor.needsUpdate = true;
    }
    for (const m of this.markers) {
      m.rotation.y = time * 2;
      m.position.y = CURB_H + 2.9 + Math.sin(time * 3) * 0.15;
    }
  }

  dispose(): void {
    this.ctx.scene.remove(this.group);
    this.india?.dispose();
    for (const d of this.disposables) d.dispose();
    for (const ch of this.chunkSets) ch.dispose();
  }
}
