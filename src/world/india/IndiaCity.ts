import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GameContext } from '../../core/GameContext';
import { G, groups } from '../../core/Physics';
import type { DistrictId, Lot } from '../CityGen';
import type { DistrictStyle } from '../theme';
import { ChunkedInstances, MergedChunks, type Culled } from '../chunks';
import { makeBuildingMaterial } from '../materials';
import { CITY_MARGIN } from '../harborLogic';
import { inRampCorridor, rampLayout } from '../Ramps';
import { garageLayout, nearGarage } from '../resprayLogic';
import { helipadLayout, nearHelipad } from '../helipadLogic';
import { inStuntPark, stuntParkLayout } from '../stuntParkLogic';
import { SignAtlas } from '../signs/SignAtlas';
import { buildIndianLot, buildWorship, buildWorshipEmbedded, worshipEntrance, type Mat, type Piece, type PieceLayer, type Shape, type WorshipKind } from './buildingGen';
import { PACKED_STYLES } from './density';
import { streetLife, type StreetSpot } from './streetLife';
import { streetPropLayout, PROP_RADIUS } from '../propLayout';
import { grimeTexture, disposeGrime } from './grime';
import { daraviBuild, daraviSite, type DaraviSite } from './daravi';
import { assemblyHouse, assemblyLot, plazaPier, seaArch, seaLink } from './icons';
import { MetroRail } from './MetroRail';
import { railLine } from './railLogic';
import { shopShelfTexture, StreetSkin } from './StreetSkin';
import { assignWorship, hillLayout, isIndianStyle, potholeLayout, seafrontLayout, type Hill, type Pothole } from './landmarks';

/**
 * India content kit, three.js side: dresses the lots of Indian-styled districts (chawls, slum,
 * high-rises, art-deco sea face, tech park, bungalows, market / old city), places of worship,
 * and the city-wide pieces (potholes, hills on the margin, sea-face tetrapods and palms).
 * Pieces from the pure generators (buildingGen / landmarks) are grouped by shape + material
 * into chunked InstancedMeshes; solid pieces get cuboid colliders.
 */

/** Small enough that what is behind the camera is skipped (250 m cells drew most of the city). */
const CHUNK_CELL = 120;
const FAR = 600;
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const _e = new THREE.Euler();
/** chunk cell size / draw distance per piece LOD class (small clutter is culled early) */
/** shadow batches: small cells, since the shadow area is only 140 m wide (far = 150 m towards a low sun + that) */
const SHADOW = { cell: 60, far: 240 };
const LOD = { near: { cell: 80, far: 170, shadow: false }, mid: { cell: 110, far: 320, shadow: true } } as const;

/** materials that look the same share one, so their pieces share draw calls */
const SAME: Partial<Record<Mat, Mat>> = { stone: 'concrete', trunk: 'concrete', lawn: 'concrete', tarp: 'trim' };
/** sides of a cylinder: cables are centimetres thick, small clutter is a few pixels wide */
const sidesFor = (p: Piece): number => (p.mat === 'wire' ? 5 : p.lod === 'near' ? 9 : 14);

function unitGeometry(shape: Exclude<Shape, 'sign'>, sides = 14): THREE.BufferGeometry {
  switch (shape) {
    case 'box': return new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    case 'cyl': return new THREE.CylinderGeometry(0.5, 0.5, 1, sides).translate(0, 0.5, 0);
    case 'cone4': return new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 3).translate(0, 0.5, 0);
    case 'dome': return new THREE.SphereGeometry(0.5, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 2, 1);
    case 'prism': {
      const tri = new THREE.Shape([new THREE.Vector2(-0.5, 0), new THREE.Vector2(0.5, 0), new THREE.Vector2(0, 1)]);
      const g = new THREE.ExtrudeGeometry(tri, { depth: 1, bevelEnabled: false }).translate(0, 0, -0.5);
      g.computeVertexNormals();
      return g;
    }
    case 'flag': {
      const tri = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(1, 0.5), new THREE.Vector2(0, 1)]);
      return new THREE.ShapeGeometry(tri);
    }
    case 'tetrapod': {
      // four stubby legs pointing to the corners of a tetrahedron
      const dirs = [[0, 1, 0], [0.943, -0.333, 0], [-0.471, -0.333, 0.816], [-0.471, -0.333, -0.816]];
      const legs = dirs.map(([x, y, z]) => {
        const c = new THREE.CylinderGeometry(0.16, 0.34, 0.95, 7).translate(0, 0.47, 0);
        c.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, new THREE.Vector3(x, y, z)));
        return c.toNonIndexed();
      });
      return mergeGeometries(legs)!.translate(0, 0.32, 0);
    }
    case 'canopy': return new THREE.SphereGeometry(0.5, 10, 6).scale(1, 1, 1).translate(0, 0.5, 0);
    case 'frond': {
      const fronds: THREE.BufferGeometry[] = [];
      for (let f = 0; f < 7; f++) {
        const fr = new THREE.PlaneGeometry(0.28, 1).translate(0, 0.5, 0);
        fr.rotateX(1.2);
        fr.rotateY((f / 7) * Math.PI * 2);
        fronds.push(fr);
      }
      return mergeGeometries(fronds)!;
    }
    case 'rock': return new THREE.IcosahedronGeometry(0.5, 0).translate(0, 0.25, 0);
  }
}

export class IndiaCity {
  private geos = new Map<string, THREE.BufferGeometry>();
  private mats = new Map<Mat, THREE.Material>();
  private chunkSets: Culled[] = [];
  private readonly shadowMats = [new THREE.MeshBasicMaterial(), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })];
  private disposables: { dispose(): void }[] = [...this.shadowMats];
  readonly group = new THREE.Group();
  readonly signs: SignAtlas;
  /** lot id → place of worship (theme.landmarks counts) */
  readonly worship: Map<number, WorshipKind>;
  /** worship lots built so far (for the ambience: temple bells) */
  readonly worshipSpots: { kind: WorshipKind; x: number; z: number; lot: Lot; entry: { x: number; z: number; nx: number; nz: number } }[] = [];
  readonly potholes: Pothole[] = [];
  readonly hills: Hill[] = [];
  /** ledges cats sit on (tops of awnings, balconies, stall roofs) */
  readonly perches: { x: number; y: number; z: number }[] = [];
  /** stalls, shrines, garbage heaps, bike clusters (crowds, rats, cows use these) */
  readonly spots: StreetSpot[] = [];
  /** points on the overhead cables / pole tops (birds) */
  readonly wirePoints: { x: number; y: number; z: number }[] = [];
  /** Daravi Street (Mayanagri only): where it is, and where its kids play */
  daravi: DaraviSite | null = null;
  readonly playSpots: { x: number; z: number }[] = [];
  /** kerbs, potholes, breakers, avenue trees; the elevated metro (theme.landmarks.trainLine) */
  skin: StreetSkin | null = null;
  metro: MetroRail | null = null;
  /** open shops light up after dark */
  private goodsMat: THREE.MeshStandardMaterial | null = null;
  /** debug-toggleable groups */
  private layers: Record<PieceLayer, THREE.Group> = { clutter: new THREE.Group(), wires: new THREE.Group() };

  constructor(private ctx: GameContext, skyPad: Lot | null) {
    this.group.name = 'india';
    ctx.scene.add(this.group);
    this.layers.clutter.name = 'india-clutter';
    this.layers.wires.name = 'india-wires';
    this.group.add(this.layers.clutter, this.layers.wires);
    this.signs = new SignAtlas(ctx.theme.signs, ctx.theme.seed);
    this.disposables.push(this.signs);
    this.worship = assignWorship(ctx.layout, ctx.theme, (l) => l === skyPad);
  }

  static wanted(ctx: GameContext): boolean {
    const d = ctx.theme?.districts;
    return !!d && Object.values(d).some((x) => isIndianStyle(x.style));
  }

  styleOf(d: DistrictId): DistrictStyle | null {
    const st = this.ctx.theme.districts[d]?.style;
    return isIndianStyle(st) ? st : null;
  }

  private material(m: Mat): THREE.Material {
    let mat = this.mats.get(m);
    if (mat) return mat;
    const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ color: 0xffffff, ...o });
    switch (m) {
      // weathered walls: procedural grime (streaks, patchy plaster, damp) in world metres
      case 'chawl': mat = makeBuildingMaterial({ detail: 'india', shopFront: true, winW: 3.0, winH: 3.1, litChance: 0.5, minY: 3.0, wall: { map: grimeTexture(), metres: 7, strength: 0.85 } }); break;
      case 'deco': mat = makeBuildingMaterial({ detail: 'india', winW: 2.4, winH: 3.3, litChance: 0.45, minY: 3.3, wall: { map: grimeTexture(), metres: 9, strength: 0.7 } }); break;
      case 'glass': mat = makeBuildingMaterial({ winW: 1.6, winH: 3.4, litChance: 0.5, minY: 2.0, roughness: 0.25 }); break;
      case 'office': mat = makeBuildingMaterial({ winW: 1.8, winH: 3.6, litChance: 0.6, minY: 1.0, roughness: 0.3 }); break;
      case 'shop': mat = makeBuildingMaterial({ detail: 'india', shopFront: true, winW: 2.8, winH: 3.2, litChance: 0.55, minY: 3.2, wall: { map: grimeTexture(), metres: 6, strength: 0.8 } }); break;
      // window-less walls (windows start far above any roof): grime only
      case 'plaster': mat = makeBuildingMaterial({ winW: 3, winH: 3, litChance: 0, minY: 9999, roughness: 0.92, wall: { map: grimeTexture(), metres: 5, strength: 0.75 } }); break;
      case 'concrete': case 'stone': mat = std({ roughness: 0.9 }); break;
      case 'wire': mat = std({ roughness: 1 }); break;
      case 'goods': {
        const t = shopShelfTexture();
        this.disposables.push(t);
        this.goodsMat = std({ map: t, emissiveMap: t, emissive: 0xffe6bd, emissiveIntensity: 0.12, roughness: 0.8 });
        mat = this.goodsMat;
        break;
      }
      case 'tarp': mat = std({ roughness: 0.6 }); break;
      case 'metal': mat = std({ roughness: 0.45, metalness: 0.6 }); break;
      case 'trim': mat = std({ roughness: 0.6 }); break;
      case 'cloth': mat = std({ roughness: 0.9, side: THREE.DoubleSide }); break;
      case 'gold': mat = std({ roughness: 0.3, metalness: 0.85 }); break;
      case 'leaf': mat = std({ roughness: 0.85, flatShading: true, side: THREE.DoubleSide }); break;
      case 'trunk': mat = std({ roughness: 1 }); break;
      case 'lawn': mat = std({ roughness: 1 }); break;
      case 'sign': mat = this.signs.material; break;
    }
    this.mats.set(m, mat!);
    if (m !== 'sign') this.disposables.push(mat!);
    return mat!;
  }

  private geometry(shape: Exclude<Shape, 'sign'>, sides = 14): THREE.BufferGeometry {
    const key = shape === 'cyl' ? `cyl${sides}` : shape;
    let g = this.geos.get(key);
    if (!g) {
      g = unitGeometry(shape, sides);
      this.geos.set(key, g);
      this.disposables.push(g);
    }
    return g;
  }

  /** Turns pieces into chunked instances (+ colliders for solid ones). */
  addPieces(pieces: Piece[], far = FAR): void {
    const { R, world } = this.ctx.physics;
    const staticGroups = groups(G.STATIC, G.ALL);
    type Bucket = { p: Piece; mat: Mat; sides: number; m: THREE.Matrix4[]; c: number[] };
    const buckets = new Map<string, Bucket>();
    const casters = new Map<string, { p: Piece; m: THREE.Matrix4[] }>();
    const signs: { geo: THREE.BufferGeometry; m: THREE.Matrix4 }[] = [];
    for (const p of pieces) {
      if (p.pitch) _q.setFromEuler(_e.set(p.pitch, p.yaw, 0, 'YXZ'));
      else _q.setFromAxisAngle(UP, p.yaw);
      const m = new THREE.Matrix4().compose(_p.set(p.x, p.y, p.z), _q, _s.set(p.sx, p.sy, p.sz));
      if (p.shape === 'sign') signs.push({ geo: this.signs.geometries[(p.sign ?? 0) % this.signs.geometries.length], m });
      else {
        const mat = SAME[p.mat] ?? p.mat, sides = p.shape === 'cyl' ? sidesFor(p) : 0;
        const key = `${p.shape}${sides}|${mat}|${p.layer ?? ''}|${p.lod ?? ''}`;
        let b = buckets.get(key);
        if (!b) buckets.set(key, (b = { p, mat, sides, m: [], c: [] }));
        b.m.push(m);
        b.c.push(p.color);
        if (p.mat !== 'lawn' && p.mat !== 'cloth' && p.mat !== 'wire' && (p.lod ? LOD[p.lod].shadow : true)) {
          // shadows: every material together, one batch per shape
          const ck = `${p.shape}|${p.mat === 'leaf'}|${p.layer ?? ''}`;
          let c = casters.get(ck);
          if (!c) casters.set(ck, (c = { p, m: [] }));
          c.m.push(m);
        }
      }
      if (p.perch && this.perches.length < 6000) this.perches.push({ x: p.x, y: p.y + p.sy, z: p.z });
      if (p.solid) {
        const desc = R.ColliderDesc.cuboid(p.sx / 2, p.sy / 2, p.sz / 2).setTranslation(p.x, p.y + p.sy / 2, p.z).setCollisionGroups(staticGroups);
        if (p.yaw) desc.setRotation({ x: _q.x, y: _q.y, z: _q.z, w: _q.w });
        world.createCollider(desc);
      }
    }
    // view distances follow the graphics preset (medium = as designed; low draws less, high more)
    const dd = this.ctx.quality?.drawDistance ?? 380, vd = Math.min(1.4, Math.max(0.6, dd / 380));
    // ordinary streets stop where the fog is solid; landmarks (a larger `far`) stay on the skyline
    const reach = far > FAR ? far * vd : Math.min(far * vd, dd * 1.05);
    const add = (ch: Culled, layer?: PieceLayer) => {
      this.chunkSets.push(ch);
      (layer ? this.layers[layer] : this.group).add(ch.group);
    };
    for (const { p, mat, sides, m, c } of buckets.values()) {
      const lod = p.lod ? LOD[p.lod] : null;
      add(new ChunkedInstances(this.geometry(p.shape as Exclude<Shape, 'sign'>, sides || undefined), this.material(mat), m, { cell: lod ? lod.cell : CHUNK_CELL, maxDist: lod ? Math.min(lod.far * vd, reach) : reach, receiveShadow: mat !== 'wire', colors: c }), p.layer);
    }
    if (this.ctx.quality?.shadows !== false) for (const { p, m } of casters.values()) {
      add(new ChunkedInstances(this.geometry(p.shape as Exclude<Shape, 'sign'>, 9), this.shadowMats[p.mat === 'leaf' ? 1 : 0], m, { cell: SHADOW.cell, maxDist: SHADOW.far, shadowOnly: true }), p.layer);
    }
    if (signs.length) add(new MergedChunks(signs, this.material('sign'), { cell: CHUNK_CELL, maxDist: reach }));
  }

  /** Debug: show / hide a layer (street clutter, overhead wires). */
  setLayerVisible(layer: PieceLayer, on: boolean): void {
    this.layers[layer].visible = on;
  }

  /** Stalls, carts, parked two-wheelers, shrines, garbage and overhead cables (whole city, once). */
  buildStreetLife(): void {
    const L = this.ctx.layout;
    const props = streetPropLayout(L).map((p) => ({ x: p.x, z: p.z, r: PROP_RADIUS[p.kind] }));
    const life = streetLife(L, this.ctx.theme, props);
    this.spots.push(...life.spots);
    this.wirePoints.push(...life.wirePoints);
    this.addPieces(life.pieces);
    const rail = railLine(L, this.ctx.theme);
    if (rail) this.metro = new MetroRail(this.ctx, rail);
    this.skin = new StreetSkin(this.ctx, this.potholes, rail, [...this.spots, ...this.worshipSpots]);
  }

  /** Pieces for one lot (building or place of worship). */
  lotPieces(lot: Lot, style: DistrictStyle, baseY: number, keepHeight: boolean): Piece[] {
    const w = this.worship.get(lot.id);
    if (w && !keepHeight) {
      this.worshipSpots.push({ kind: w, x: lot.x, z: lot.z, lot, entry: worshipEntrance(lot, PACKED_STYLES.includes(style)) });
      // in packed districts it is squeezed into the street fabric between ordinary buildings
      if (PACKED_STYLES.includes(style)) return buildWorshipEmbedded(w, lot, baseY, style === 'in-market' ? 'market' : style === 'in-oldcity' || style === 'in-seaface' ? 'old' : style === 'in-chawl' ? 'chawl' : 'mixed');
      return buildWorship(w, lot, baseY);
    }
    return buildIndianLot(style, lot, baseY, keepHeight);
  }

  /** Potholes, hills on the margin, the sea-face promenade. Built once with the city base. */
  buildCityWide(southEdge: number, piers: { x: number; halfW: number }[]): void {
    const ctx = this.ctx;
    const L = ctx.layout;
    const th = ctx.theme;
    // the city's landmark: sea-front arch + sea link, or the domed assembly house in the park
    const plaza = plazaPier(th, southEdge);
    if (plaza) {
      this.addPieces(seaArch(plaza), 900);
      this.addPieces(seaLink(L, southEdge), 1100);
    }
    const hall = assemblyLot(L, th);
    if (hall) this.addPieces(assemblyHouse(hall, 0.18), 700);
    // Daravi Street (Mayanagri): the settlement on the land north of the airport fence
    this.daravi = daraviSite(L, th);
    if (this.daravi) {
      const dr = rampLayout(L), dg = garageLayout(L), dh = helipadLayout(L);
      // the helipad keeps an open yard (16 m) and a clear lane out to the ring road: no huts around the helicopter
      const padLane = (x: number, z: number) => dh.some((h) => !h.roof && Math.abs(z - h.z) < 7 && x < h.x + 4 && x > L.half - 2);
      const d = daraviBuild(L, this.daravi, undefined, (x, z) => inRampCorridor(x, z, dr) || nearGarage(dg, x, z, 6) || nearHelipad(dh, x, z, 16) || padLane(x, z));
      this.addPieces(d.pieces, 500);
      for (const s of d.spots) {
        if (s.kind === 'play') this.playSpots.push({ x: s.x, z: s.z });
        else this.spots.push({ kind: 'stall', x: s.x, z: s.z, yaw: 0 });
      }
    }
    // potholes: where they are (StreetSkin draws them, IndiaAmbience makes you feel them)
    this.potholes.push(...potholeLayout(L, th.potholes, th.seed));
    // hills (Bengaluru-like): rocky cone mounds with boulders and trees, on the north margin
    if (th.landmarks.hills) {
      const ramps = rampLayout(L), garages = garageLayout(L), pads = helipadLayout(L), park = stuntParkLayout(L);
      const blocked = (x: number, z: number, r: number) => {
        for (let a = 0; a < 8; a++) {
          const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
          if (inRampCorridor(px, pz, ramps) || nearGarage(garages, px, pz, 6) || nearHelipad(pads, px, pz, 6) || inStuntPark(park, px, pz, 6)) return true;
        }
        return inStuntPark(park, x, z, r);
      };
      this.hills.push(...hillLayout(L, CITY_MARGIN, th.seed, blocked));
      const { R, world } = ctx.physics;
      const pieces: Piece[] = [];
      for (const h of this.hills) {
        const geo = new THREE.ConeGeometry(h.r, h.h, 22, 5);
        const pos = geo.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < pos.count; i++) {
          const y = pos.getY(i);
          if (y > h.h / 2 - 0.01 || y < -h.h / 2 + 0.01) continue;
          const j = Math.sin(i * 12.9898) * 0.5;
          pos.setXYZ(i, pos.getX(i) * (1 + j * 0.08), y + j * 0.6, pos.getZ(i) * (1 + j * 0.08));
        }
        geo.computeVertexNormals();
        const mat = new THREE.MeshStandardMaterial({ color: 0x8a7a62, roughness: 1, flatShading: true });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(h.x, h.h / 2 - 0.05, h.z);
        mesh.castShadow = mesh.receiveShadow = true;
        this.group.add(mesh);
        this.disposables.push(geo, mat);
        world.createCollider(R.ColliderDesc.cone(h.h / 2, h.r).setTranslation(h.x, h.h / 2 - 0.05, h.z).setCollisionGroups(groups(G.STATIC, G.ALL)).setFriction(0.9));
        for (const r of h.rocks) pieces.push({ shape: 'rock', mat: 'stone', x: r.x, y: r.y - r.s * 0.2, z: r.z, sx: r.s * 1.4, sy: r.s, sz: r.s * 1.2, yaw: r.s * 3, color: 0x7a746c });
        for (const t of h.trees) {
          pieces.push({ shape: 'cyl', mat: 'trunk', x: t.x, y: t.y - 0.3, z: t.z, sx: 0.35, sy: 3, sz: 0.35, yaw: 0, color: 0x5a4030 });
          pieces.push({ shape: 'canopy', mat: 'leaf', x: t.x, y: t.y + 2.2, z: t.z, sx: 3.6, sy: 2, sz: 3.6, yaw: 0, color: 0x4a7a35 });
        }
      }
      this.addPieces(pieces, 900);
    }
    // sea face: tetrapods along the sea wall and palms on the promenade
    const seaface = Object.values(th.districts).some((d) => d.style === 'in-seaface');
    if (seaface) {
      const sf = seafrontLayout(L, southEdge, piers, th.seed);
      const pieces: Piece[] = sf.tetrapods.map((t) => ({ shape: 'tetrapod' as Shape, mat: 'concrete' as Mat, x: t.x, y: -0.9, z: t.z, sx: t.s * 1.6, sy: t.s * 1.6, sz: t.s * 1.6, yaw: t.yaw, color: 0xb0aca4 }));
      const { R, world } = ctx.physics;
      for (const p of sf.palms) {
        pieces.push({ shape: 'cyl', mat: 'trunk', x: p.x, y: 0, z: p.z, sx: 0.36, sy: 7.5, sz: 0.36, yaw: 0, color: 0x7a5c3e });
        pieces.push({ shape: 'frond', mat: 'leaf', x: p.x, y: 7.4, z: p.z, sx: 3.2, sy: 3.2, sz: 3.2, yaw: p.x, color: 0x3f7a35 });
        world.createCollider(R.ColliderDesc.cylinder(3.75, 0.2).setTranslation(p.x, 3.75, p.z).setCollisionGroups(groups(G.STATIC, G.ALL)));
      }
      this.addPieces(pieces);
    }
  }

  /** visual only: chunk culling, trains, sign glow at night */
  update(dt: number, night: number): void {
    const cam = this.ctx.camera.position;
    for (const ch of this.chunkSets) ch.cull(cam.x, cam.z);
    if (this.goodsMat) this.goodsMat.emissiveIntensity = 0.12 + night * 0.75;
    this.skin?.cull(cam.x, cam.z);
    this.metro?.update(dt, night);
    this.signs.setNight(night);
  }

  dispose(): void {
    this.ctx.scene.remove(this.group);
    this.skin?.dispose();
    this.metro?.dispose();
    for (const ch of this.chunkSets) ch.dispose();
    for (const d of this.disposables) d.dispose();
    disposeGrime();
  }
}
