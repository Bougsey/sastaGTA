import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GameContext } from '../../core/GameContext';
import { G, groups } from '../../core/Physics';
import { ChunkedInstances } from '../chunks';
import { CAR_GAP, CAR_LEN, CARS, DECK_W, DECK_Y, TRACK, trainAt, type RailLine, type TrainState } from './railLogic';
import { paint } from './StreetSkin';

/**
 * The elevated metro over the main avenue: portal piers on the footpaths, a box-girder deck, a
 * covered station and two trains that shuttle all day. Piers and deck are solid (land a helicopter
 * on it, crash into a pier); trains are scenery. Positions come from railLogic (pure, tested).
 */
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1);
const box = (w: number, h: number, d: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

export class MetroRail {
  readonly group = new THREE.Group();
  /** seconds on the timetable */
  time = 0;
  /** how close and fast the nearest train is (0..1), for the rumble */
  rumble = 0;
  private disposables: { dispose(): void }[] = [];
  private chunks: ChunkedInstances[] = [];
  private bodies: THREE.InstancedMesh;
  private glass: THREE.InstancedMesh;
  private glassMat: THREE.MeshStandardMaterial;
  private st: TrainState = { x: 0, dir: 1, moving: false };

  constructor(private ctx: GameContext, readonly line: RailLine) {
    this.group.name = 'metro';
    const { R, world } = ctx.physics;
    const sg = groups(G.STATIC, G.ALL);
    const { z, x0, x1, livery, station } = line;
    const own = <T extends { dispose(): void }>(d: T): T => (this.disposables.push(d), d);
    const concrete = own(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }));
    const len = x1 - x0;

    // deck, in 40 m lengths so far ones are culled
    const seg = 40, n = Math.ceil(len / seg), L = len / n;
    const deck = own(mergeGeometries([
      paint(box(L, 0.5, DECK_W, 0, DECK_Y - 0.25, 0), livery.pier),
      paint(box(L, 1.1, DECK_W * 0.5, 0, DECK_Y - 1.05, 0), 0x9b968d), // the box girder under it
      paint(box(L, 1.05, 0.22, 0, DECK_Y + 0.5, DECK_W / 2 - 0.1), livery.pier),
      paint(box(L, 1.05, 0.22, 0, DECK_Y + 0.5, -DECK_W / 2 + 0.1), livery.pier),
      paint(box(L, 0.22, 0.24, 0, DECK_Y + 0.7, DECK_W / 2), livery.stripe),
      paint(box(L, 0.22, 0.24, 0, DECK_Y + 0.7, -DECK_W / 2), livery.stripe),
      ...[-1, 1].flatMap((s) => [-0.72, 0.72].map((r) => paint(box(L, 0.14, 0.08, 0, DECK_Y + 0.08, s * TRACK + r), 0x4c4f52))),
    ])!);
    const decks: THREE.Matrix4[] = [];
    for (let k = 0; k < n; k++) decks.push(new THREE.Matrix4().makeTranslation(x0 + (k + 0.5) * L, 0, z));
    this.chunk(deck, concrete, decks, 520);
    world.createCollider(R.ColliderDesc.cuboid(len / 2, 0.75, DECK_W / 2).setTranslation((x0 + x1) / 2, DECK_Y - 0.75, z).setCollisionGroups(sg));

    // portal frames: two columns and a crosshead
    const span = Math.abs(line.piers[0].z - z);
    const top = DECK_Y - 1.6;
    const frame = own(mergeGeometries([
      ...[-1, 1].flatMap((s) => [
        paint(new THREE.CylinderGeometry(0.42, 0.46, top, 12).translate(0, top / 2, s * span), livery.pier),
        paint(new THREE.CylinderGeometry(0.48, 0.5, 1.1, 12, 2).translate(0, 0.7, s * span), 0xe8b90c),
        paint(new THREE.CylinderGeometry(0.49, 0.5, 0.36, 12).translate(0, 0.72, s * span), 0x1c1c1c),
      ]),
      paint(box(1.3, 1.1, span * 2 + 1.5, 0, top - 0.2, 0), livery.pier),
    ])!);
    const xs = [...new Set(line.piers.map((p) => p.x))];
    this.chunk(frame, concrete, xs.map((x) => new THREE.Matrix4().makeTranslation(x, 0, z)), 420);
    for (const p of line.piers) world.createCollider(R.ColliderDesc.cylinder(top / 2, 0.46).setTranslation(p.x, top / 2, p.z).setCollisionGroups(sg));

    // the station: side platforms on brackets, a ribbed roof, name boards facing both ways
    const sl = station.len, h = DECK_Y;
    const parts: THREE.BufferGeometry[] = [];
    for (const s of [-1, 1]) {
      parts.push(paint(box(sl, 0.9, 1.7, 0, h + 0.45, s * (DECK_W / 2 + 0.75)), 0xcfcac0));
      parts.push(paint(box(sl, 0.06, 0.3, 0, h + 0.94, s * (DECK_W / 2 + 0.1)), 0xf2c200));
      parts.push(paint(box(sl, 2.1, 0.12, 0, h + 1.9, s * (DECK_W / 2 + 1.55)), 0xe6e8ea));
      for (let k = -4; k <= 4; k++) parts.push(paint(box(0.25, 4.4, 0.25, k * (sl / 9), h + 3, s * (DECK_W / 2 + 1.5)), livery.stripe));
      parts.push(paint(new THREE.BoxGeometry(sl + 2, 0.18, DECK_W / 2 + 2.4).rotateX(s * 0.16).translate(0, h + 5.6, s * (DECK_W / 4 + 1)), 0xf1f3f4));
    }
    const stGeo = own(mergeGeometries(parts)!);
    const st = new THREE.Mesh(stGeo, concrete);
    st.position.set(station.x, 0, z);
    st.castShadow = st.receiveShadow = true;
    this.group.add(st);
    const board = own(this.board(line.name, livery.stripe));
    const bm = own(new THREE.MeshStandardMaterial({ map: board, emissiveMap: board, emissive: 0xffffff, emissiveIntensity: 0.25, roughness: 0.6 }));
    const bg = own(new THREE.PlaneGeometry(13, 1.7));
    for (const s of [-1, 1]) {
      const b = new THREE.Mesh(bg, bm);
      b.position.set(station.x, h + 2.1, z + s * (DECK_W / 2 + 1.64));
      b.rotation.y = s > 0 ? 0 : Math.PI;
      this.group.add(b);
    }

    // trains: one instanced body + one instanced window band
    const y = h + 0.25, W = 2.9, H = 3.3;
    const body = own(mergeGeometries([
      paint(box(CAR_LEN, H, W, 0, y + H / 2 + 0.35, 0), livery.body),
      paint(box(CAR_LEN + 0.02, 0.42, W + 0.04, 0, y + 0.95, 0), livery.stripe),
      paint(box(CAR_LEN + 0.02, 0.16, W + 0.04, 0, y + H + 0.1, 0), livery.stripe),
      paint(box(CAR_LEN - 1, 0.35, W - 0.6, 0, y + H + 0.5, 0), 0x9aa0a5),
      paint(box(CAR_LEN - 2, 0.4, W - 0.5, 0, y + 0.18, 0), 0x2c2f32),
    ])!);
    const win = own(mergeGeometries([box(CAR_LEN - 0.9, 1.05, W + 0.06, 0, y + 2.15, 0), box(CAR_LEN + 0.05, 1.2, W - 0.7, 0, y + 2.2, 0)])!);
    const bodyMat = own(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.35 }));
    this.glassMat = own(new THREE.MeshStandardMaterial({ color: 0x1a2530, roughness: 0.15, metalness: 0.4, emissive: 0xffe2b0, emissiveIntensity: 0 }));
    this.bodies = own(new THREE.InstancedMesh(body, bodyMat, CARS * 2));
    this.glass = own(new THREE.InstancedMesh(win, this.glassMat, CARS * 2));
    for (const m of [this.bodies, this.glass]) {
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false; // eight cars that move all the time
      this.group.add(m);
    }
    this.bodies.castShadow = true;
    ctx.scene.add(this.group);
    this.update(0, 0);
  }

  private chunk(geo: THREE.BufferGeometry, mat: THREE.Material, ms: THREE.Matrix4[], far: number): void {
    const vd = Math.min(1.4, Math.max(0.7, (this.ctx.quality?.drawDistance ?? 380) / 380));
    const ch = new ChunkedInstances(geo, mat, ms, { cell: 160, maxDist: far * vd, castShadow: true, receiveShadow: true });
    this.chunks.push(ch);
    this.group.add(ch.group);
  }

  private board(text: string, color: number): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 134;
    const g = c.getContext('2d')!;
    g.fillStyle = `#${color.toString(16).padStart(6, '0')}`;
    g.fillRect(0, 0, 1024, 134);
    g.fillStyle = '#fff';
    g.font = '700 72px Rajdhani, "Segoe UI", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, 512, 72);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  /** per frame (visual only): both trains along the timetable, distance culling, lit windows */
  update(dt: number, night: number): void {
    this.time += dt;
    const cam = this.ctx.camera.position;
    let near = 0;
    for (let t = 0; t < 2; t++) {
      // the second train runs the same loop, half a lap behind, on the other track
      trainAt(this.line, this.time + t * 47, this.st);
      const tz = this.line.z + (t ? TRACK : -TRACK);
      for (let c = 0; c < CARS; c++) {
        const x = this.st.x + (c - (CARS - 1) / 2) * (CAR_LEN + CAR_GAP);
        _m.compose(_p.set(x, 0, tz), _q.identity(), _s);
        this.bodies.setMatrixAt(t * CARS + c, _m);
        this.glass.setMatrixAt(t * CARS + c, _m);
      }
      const d = Math.hypot(this.st.x - cam.x, tz - cam.z, DECK_Y - cam.y);
      if (this.st.moving) near = Math.max(near, 1 - d / 90);
    }
    this.rumble = Math.max(0, near);
    this.bodies.instanceMatrix.needsUpdate = this.glass.instanceMatrix.needsUpdate = true;
    this.glassMat.emissiveIntensity = night * 1.3;
    for (const ch of this.chunks) ch.cull(cam.x, cam.z);
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const c of this.chunks) c.dispose();
    for (const d of this.disposables) d.dispose();
  }
}
