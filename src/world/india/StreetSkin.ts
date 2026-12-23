import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GameContext } from '../../core/GameContext';
import { G, groups } from '../../core/Physics';
import { ChunkedInstances } from '../chunks';
import { useMetreUVs } from '../textures';
import { streetPropLayout, PROP_RADIUS } from '../propLayout';
import { edgeFootpath } from './density';
import type { Pothole } from './landmarks';
import type { RailLine } from './railLogic';
import { avenueTrees, lookOf, roadScars, speedBreakers, type SpeedBreaker, type StreetLook } from './streetLook';

/**
 * The Indian street surface, three.js side: painted kerb stones, dust and red earth along the
 * road edge, patched asphalt, speed breakers, potholes with broken rims and brown water, and the
 * rain trees over the road. All chunked instances (about ten draw calls in view), nothing
 * animated. What goes where is decided in streetLook.ts (pure, tested).
 */
const UP = new THREE.Vector3(0, 1, 0);
const _p = new THREE.Vector3(), _s = new THREE.Vector3(), _q = new THREE.Quaternion();
const mat4 = (x: number, y: number, z: number, yaw: number, sx: number, sy: number, sz: number) =>
  new THREE.Matrix4().compose(_p.set(x, y, z), _q.setFromAxisAngle(UP, yaw), _s.set(sx, sy, sz));
const css = (c: number) => `#${c.toString(16).padStart(6, '0')}`;

function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D, rnd: () => number) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  let s = 20011;
  draw(c.getContext('2d')!, () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296));
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Two alternating painted bands with chips and dirt. One tile = one pair of bands. */
export function bandTexture(pair: [number, number], vertical: boolean): THREE.CanvasTexture {
  return canvasTexture(128, 128, (g, r) => {
    for (let k = 0; k < 2; k++) {
      g.fillStyle = css(pair[k]);
      if (vertical) g.fillRect(0, k * 64, 128, 64);
      else g.fillRect(k * 64, 0, 64, 128);
    }
    for (let i = 0; i < 260; i++) {
      g.fillStyle = r() < 0.7 ? `rgba(120,108,92,${0.15 + r() * 0.5})` : `rgba(40,36,32,${0.1 + r() * 0.3})`;
      g.fillRect(r() * 128, r() * 128, 1 + r() * 7, 1 + r() * 5);
    }
  });
}

/** Interlocking zig-zag pavers, some replaced, some missing. One tile = 1.6 m. */
export function paverTexture(cols: [number, number, number]): THREE.CanvasTexture {
  return canvasTexture(256, 256, (g, r) => {
    g.fillStyle = '#5a5148';
    g.fillRect(0, 0, 256, 256);
    const bw = 32, bh = 16;
    for (let row = 0; row < 16; row++) for (let col = -1; col < 9; col++) {
      const band = Math.floor(row / 4) % 2;
      const k = r();
      g.fillStyle = k < 0.03 ? '#6b6258' : css(k < 0.12 ? cols[2] : cols[band]);
      const x = col * bw + (row % 2) * (bw / 2), y = row * bh;
      g.beginPath();
      g.moveTo(x + 1, y + 1);
      g.lineTo(x + bw / 2, y + 4);
      g.lineTo(x + bw - 1, y + 1);
      g.lineTo(x + bw - 1, y + bh - 2);
      g.lineTo(x + bw / 2, y + bh + 1);
      g.lineTo(x + 1, y + bh - 2);
      g.fill();
      g.fillStyle = `rgba(0,0,0,${r() * 0.16})`;
      g.fillRect(x, y, bw, bh);
    }
    // paan-red and grease spots
    for (let i = 0; i < 9; i++) {
      g.fillStyle = r() < 0.4 ? 'rgba(120,30,18,.35)' : 'rgba(30,26,22,.25)';
      g.beginPath();
      g.arc(r() * 256, r() * 256, 3 + r() * 9, 0, 7);
      g.fill();
    }
  });
}

/**
 * What you see through an open Indian shopfront: shelves of packets, jars and tins to the ceiling,
 * strings of sachets, a counter with sweets jars, and the shopkeeper behind it. Generic colours only.
 */
export function shopShelfTexture(): THREE.CanvasTexture {
  return canvasTexture(512, 320, (g, r) => {
    const grd = g.createLinearGradient(0, 0, 0, 320);
    grd.addColorStop(0, '#6b5a44');
    grd.addColorStop(1, '#3a2f25');
    g.fillStyle = grd;
    g.fillRect(0, 0, 512, 320);
    const cols = ['#d2232a', '#f2c200', '#2a6fb0', '#1e7b3a', '#ffffff', '#f59e0b', '#7a2430', '#00838f', '#e8d7b0', '#c2185b'];
    for (let row = 0; row < 5; row++) {
      const y = 22 + row * 40;
      g.fillStyle = '#8a7355';
      g.fillRect(0, y + 32, 512, 5);
      for (let x = 4; x < 508;) {
        const w = 7 + r() * 17, h = 14 + r() * 17;
        const c = cols[Math.floor(r() * cols.length)];
        const n = 1 + Math.floor(r() * 4);
        for (let k = 0; k < n && x < 508; k++) {
          g.fillStyle = c;
          g.fillRect(x, y + 32 - h, w - 1.5, h);
          g.fillStyle = 'rgba(255,255,255,.55)';
          g.fillRect(x + 1.5, y + 32 - h * 0.65, w - 5, h * 0.2);
          x += w;
        }
      }
    }
    // hanging sachets
    for (let x = 14; x < 512; x += 30 + r() * 26) {
      const c = cols[Math.floor(r() * cols.length)];
      for (let k = 0; k < 6 + r() * 5; k++) {
        g.fillStyle = c;
        g.fillRect(x, 6 + k * 11, 11, 9.5);
        g.fillStyle = 'rgba(255,255,255,.6)';
        g.fillRect(x + 2, 9 + k * 11, 6, 2);
      }
    }
    // tube light, shopkeeper, counter with jars
    g.fillStyle = '#fdfdf0';
    g.fillRect(170, 8, 170, 6);
    const px = 300;
    g.fillStyle = '#e9e2d2';
    g.fillRect(px - 30, 176, 60, 70);
    g.fillStyle = '#8a5a3a';
    g.beginPath();
    g.arc(px, 156, 18, 0, 7);
    g.fill();
    g.fillStyle = '#17120e';
    g.beginPath();
    g.arc(px, 151, 19, Math.PI, 0);
    g.fill();
    g.fillStyle = '#7b5a38';
    g.fillRect(0, 236, 512, 84);
    g.fillStyle = '#a57c4e';
    g.fillRect(0, 232, 512, 10);
    for (let x = 20; x < 500; x += 38) {
      g.fillStyle = cols[Math.floor(r() * cols.length)];
      g.fillRect(x, 206, 24, 27);
      g.fillStyle = '#d2232a';
      g.fillRect(x, 201, 24, 6);
      g.fillStyle = 'rgba(255,255,255,.35)';
      g.fillRect(x + 3, 208, 5, 22);
    }
  });
}

/** Pavement material for the city (used in place of the photo paving). */
export function paverMaterial(look: StreetLook): THREE.MeshStandardMaterial | null {
  if (!look.pavers) return null;
  const m = new THREE.MeshStandardMaterial({ map: paverTexture(look.pavers), roughness: 0.95 });
  useMetreUVs(m, 1.6);
  return m;
}

/** An uneven disc (potholes, puddles): radius 1, flat. */
function blob(seg: number, wob: number, inner = 0): THREE.BufferGeometry {
  const g = inner ? new THREE.RingGeometry(inner, 1, seg, 1) : new THREE.CircleGeometry(1, seg);
  g.rotateX(-Math.PI / 2);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const a = Math.atan2(p.getZ(i), p.getX(i)), d = Math.hypot(p.getX(i), p.getZ(i));
    const k = 1 + wob * (Math.sin(a * 3 + 1) * 0.6 + Math.sin(a * 5) * 0.4) * d;
    p.setXYZ(i, p.getX(i) * k, 0, p.getZ(i) * k * 0.85);
  }
  return g;
}

export class StreetSkin {
  readonly breakers: SpeedBreaker[];
  private chunks: ChunkedInstances[] = [];
  private disposables: { dispose(): void }[] = [];
  readonly group = new THREE.Group();
  /** debug toggle: hide the trees */
  readonly trees = new THREE.Group();

  constructor(private ctx: GameContext, potholes: readonly Pothole[], rail: RailLine | null, busySpots: readonly { x: number; z: number }[]) {
    const L = ctx.layout, th = ctx.theme, look = lookOf(th);
    this.group.name = 'india-street';
    this.group.add(this.trees);
    const box = this.own(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0));
    const flat = this.own(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));

    // ---- kerbs and dusty edges, one strip per block edge
    const kerbs: THREE.Matrix4[] = [], dust: THREE.Matrix4[] = [];
    for (const b of L.blocks) {
      const w = b.maxX - b.minX, d = b.maxZ - b.minZ, cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
      for (const [nx, nz] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
        const len = nz ? w : d;
        const ex = nx ? cx + nx * w / 2 : cx, ez = nz ? cz + nz * d / 2 : cz;
        const yaw = Math.atan2(nx, nz); // local x runs along the kerb, local z points at the road
        if (edgeFootpath(th, b, nx, nz)) kerbs.push(mat4(ex - nx * 0.12, 0, ez - nz * 0.12, yaw, len + 0.06, 0.205, 0.32));
        dust.push(mat4(ex + nx * 0.8, 0.005, ez + nz * 0.8, yaw, len, 1, 1.6));
      }
    }
    if (look.kerb) {
      const m = this.own(new THREE.MeshStandardMaterial({ map: this.own(bandTexture(look.kerb, false)), roughness: 0.85 }));
      useMetreUVs(m, 1.3);
      this.add(box, m, kerbs, 260);
    }
    const dustTex = this.own(canvasTexture(256, 32, (g, r) => {
      // opaque at the kerb (bottom row), gone 1.6 m out; ragged
      g.clearRect(0, 0, 256, 32);
      const c = th.id === 'bengaluru' ? '150,84,52' : '142,124,98';
      for (let x = 0; x < 256; x++) {
        const reach = 13 + 9 * Math.sin((x / 256) * Math.PI * 6) + r() * 9;
        const grd = g.createLinearGradient(0, 0, 0, reach);
        grd.addColorStop(0, `rgba(${c},.8)`);
        grd.addColorStop(1, `rgba(${c},0)`);
        g.fillStyle = grd;
        g.fillRect(x, 0, 1, reach);
      }
      for (let i = 0; i < 60; i++) {
        g.fillStyle = r() < 0.5 ? 'rgba(210,200,180,.6)' : 'rgba(60,90,40,.5)';
        g.fillRect(r() * 256, r() * 10, 1 + r() * 3, 1 + r() * 2);
      }
    }));
    dustTex.repeat.set(5, 1);
    dustTex.wrapT = THREE.ClampToEdgeWrapping;
    this.add(flat, this.own(new THREE.MeshStandardMaterial({ map: dustTex, transparent: true, depthWrite: false, roughness: 1, polygonOffset: true, polygonOffsetFactor: -1 })), dust, 200);

    // ---- patched asphalt
    const scars = roadScars(L, th);
    this.add(flat, this.own(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.97, polygonOffset: true, polygonOffsetFactor: -1.5 })),
      scars.map((s) => mat4(s.x, 0.007, s.z, 0, s.w, 1, s.d)), 200, { colors: scars.map((s) => s.shade) });

    // ---- potholes: crumbled rim, dark pit, muddy water in half of them
    this.buildPotholes(potholes);

    // ---- speed breakers: a low hump in worn paint, kerb to kerb
    this.breakers = speedBreakers(L, th);
    const hump = this.own(new THREE.CylinderGeometry(0.5, 0.5, 1, 14, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateX(-Math.PI / 2));
    hump.computeBoundingBox();
    const humpMat = this.own(new THREE.MeshStandardMaterial({ map: this.own(bandTexture(th.id === 'bengaluru' ? [0x3a3835, 0xe9e6dc] : [0x2b2926, 0xe2b414], false)), roughness: 0.9, side: THREE.DoubleSide }));
    useMetreUVs(humpMat, 1.5);
    this.add(hump, humpMat, this.breakers.map((b) => mat4(b.x, 0, b.z, b.axis === 'x' ? Math.PI / 2 : 0, L.roadWidth - 0.3, 0.2, 0.8)), 220);

    // ---- the avenue trees
    const props = streetPropLayout(L).map((p) => ({ x: p.x, z: p.z, r: PROP_RADIUS[p.kind] }));
    const taken = [...props, ...L.streetlights.map((s) => ({ x: s.x, z: s.z, r: 1 })), ...busySpots.map((s) => ({ x: s.x, z: s.z, r: 1.6 })), ...(rail?.piers ?? []).map((p) => ({ x: p.x, z: p.z, r: 1.2 }))];
    const trees = avenueTrees(L, th, look, taken, rail ? rail.z : null);
    if (trees.length) {
      const trunk = this.own(trunkGeometry()), crown = this.own(crownGeometry());
      const { R, world } = ctx.physics;
      for (const t of trees) world.createCollider(R.ColliderDesc.cylinder(2.3, 0.26 * t.s).setTranslation(t.x, 2.3, t.z).setCollisionGroups(groups(G.STATIC, G.ALL)));
      this.add(trunk, this.own(new THREE.MeshStandardMaterial({ color: 0x6b5442, roughness: 1 })), trees.map((t) => mat4(t.x, 0.15, t.z, t.yaw, t.s, t.s, t.s)), 260, { cast: true, into: this.trees });
      this.add(crown, this.own(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, flatShading: true })), trees.map((t) => mat4(t.x, 5.2 * t.s, t.z, t.yaw, t.r, t.s * 2.1, t.r)), 420, { cast: true, colors: trees.map((t) => t.color), into: this.trees });
      // red-and-white bands painted round the trunks, the way the road crews do
      this.add(this.own(new THREE.CylinderGeometry(0.31, 0.33, 0.9, 9, 1, true).translate(0, 0.62, 0)), this.own(new THREE.MeshStandardMaterial({ color: 0xe9e4da, roughness: 0.9 })), trees.filter((t) => t.painted).map((t) => mat4(t.x, 0.15, t.z, t.yaw, t.s, 1, t.s)), 130, { into: this.trees });
    }
    ctx.scene.add(this.group);
  }

  private own<T extends { dispose(): void }>(d: T): T {
    this.disposables.push(d);
    return d;
  }

  private add(geo: THREE.BufferGeometry, mat: THREE.Material, ms: THREE.Matrix4[], far: number, o: { cast?: boolean; colors?: number[]; into?: THREE.Group } = {}): void {
    if (!ms.length) return;
    const vd = Math.min(1.3, Math.max(0.65, (this.ctx.quality?.drawDistance ?? 380) / 380));
    const ch = new ChunkedInstances(geo, mat, ms, { cell: 220, maxDist: far * vd, castShadow: !!o.cast, receiveShadow: true, colors: o.colors });
    this.chunks.push(ch);
    (o.into ?? this.group).add(ch.group);
  }

  private buildPotholes(holes: readonly Pothole[]): void {
    if (!holes.length) return;
    const rim = this.own(blob(13, 0.2, 0.5)), pit = this.own(blob(11, 0.24)), pool = this.own(blob(12, 0.16));
    const std = (o: THREE.MeshStandardMaterialParameters, f: number) => this.own(new THREE.MeshStandardMaterial({ roughness: 1, polygonOffset: true, polygonOffsetFactor: f, ...o }));
    const rims: THREE.Matrix4[] = [], pits: THREE.Matrix4[] = [], pools: THREE.Matrix4[] = [], pc: number[] = [], stones: THREE.Matrix4[] = [], sticks: THREE.Matrix4[] = [];
    holes.forEach((h, i) => {
      const r = h.r * 1.25, k = Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1;
      if (h.kind === 'patch') {
        pits.push(mat4(h.x, 0.009, h.z, h.rot, r * 1.5, 1, r));
        pc.push(0x7d7468);
        return;
      }
      rims.push(mat4(h.x, 0.011, h.z, h.rot, r * 1.45, 1, r * 1.45));
      pits.push(mat4(h.x, 0.013, h.z, h.rot, r, 1, r));
      pc.push(0x2b231c);
      if (k < 0.5) pools.push(mat4(h.x, 0.016, h.z, h.rot + 0.4, r * 0.86, 1, r * 0.86));
      for (let n = 0; n < 3; n++) stones.push(mat4(h.x + Math.cos(i + n * 2.1) * r * 1.3, 0, h.z + Math.sin(i + n * 2.1) * r * 1.2, i + n, 0.13 + 0.06 * n, 0.09, 0.12));
      // the local warning system: somebody plants a branch in the worst ones
      if (h.r > 0.8 && k > 0.62) sticks.push(mat4(h.x, 0, h.z, i, 1, 1, 1));
    });
    this.add(rim, std({ color: 0x9c8d79 }, -2), rims, 170);
    this.add(pit, std({ color: 0xffffff }, -3), pits, 200, { colors: pc });
    this.add(pool, std({ color: 0x7a6549, roughness: 0.08, metalness: 0.2 }, -4), pools, 170);
    this.add(this.own(new THREE.DodecahedronGeometry(1, 0)), std({ color: 0x84786a }, 0), stones, 70);
    if (sticks.length) {
      const g = mergeGeometries([paint(new THREE.CylinderGeometry(0.025, 0.04, 1.5, 5).translate(0, 0.72, 0), 0x6b4a2c), ...[0, 1, 2, 3].map((n) =>
        paint(new THREE.IcosahedronGeometry(0.24, 0).scale(1, 0.7, 1).translate(Math.cos(n * 1.7) * 0.17, 1.2 + n * 0.13, Math.sin(n * 1.7) * 0.17), n === 2 ? 0xc8322a : 0x4f7a33))])!;
      this.add(this.own(g), this.own(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true })), sticks, 140, { cast: true });
    }
  }

  /** per frame: distance culling only */
  cull(x: number, z: number): void {
    for (const c of this.chunks) c.cull(x, z);
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const c of this.chunks) c.dispose();
    for (const d of this.disposables) d.dispose();
  }
}

/** Flat vertex colour on a geometry, ready to merge. */
export function paint(g: THREE.BufferGeometry, color: number): THREE.BufferGeometry {
  const n = g.index ? g.toNonIndexed() : g;
  n.deleteAttribute('uv');
  const c = new THREE.Color(color), a = new Float32Array(n.attributes.position.count * 3);
  for (let i = 0; i < a.length; i += 3) { a[i] = c.r; a[i + 1] = c.g; a[i + 2] = c.b; }
  n.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return n;
}

/** A forking trunk, unit scale ~5 m to the first leaves. */
function trunkGeometry(): THREE.BufferGeometry {
  const parts = [new THREE.CylinderGeometry(0.2, 0.32, 3.2, 8).translate(0, 1.6, 0)];
  for (let k = 0; k < 3; k++) {
    const b = new THREE.CylinderGeometry(0.08, 0.16, 2.8, 6).translate(0, 1.4, 0);
    b.rotateZ(0.62).rotateY(k * 2.1 + 0.3);
    parts.push(b.translate(0, 3, 0));
  }
  return mergeGeometries(parts)!;
}

/** A wide umbrella crown (radius 1, height 1), made of a few faceted lumps. */
function crownGeometry(): THREE.BufferGeometry {
  const lumps: [number, number, number, number][] = [[0, 0.35, 0, 0.62], [0.52, 0.1, 0.12, 0.46], [-0.42, 0.14, 0.38, 0.48], [-0.16, 0.08, -0.55, 0.45], [0.34, 0.2, -0.36, 0.4]];
  const g = mergeGeometries(lumps.map(([x, y, z, r]) => new THREE.IcosahedronGeometry(r, 1).scale(1, 0.95, 1).translate(x, y, z)))!;
  g.computeVertexNormals();
  return g;
}
