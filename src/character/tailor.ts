import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { extraGeometry } from './extras';
import type { ExtraKind } from './extraKinds';
import { hullRadii, PIECES, skirtWeights, type DressPlan, type Piece } from './tailorLogic';

/**
 * Cuts clothes for a rigged 3D body: sarees, kurtas, lungis, turbans, sleeves... Each piece is
 * measured on the body in its rest pose and follows the same bones, so it moves with the
 * stride. A person's whole outfit is one mesh (one draw call) with a colour per piece.
 */
interface Cut {
  pos: number[];
  idx: number[];
  /** four bones and four weights per vertex */
  bone: number[];
  weight: number[];
  /** set when the shape brings its own normals (head pieces) */
  nor?: ArrayLike<number>;
}

const ANGLES = 24;
const BONES = ['pelvis', 'spine_01', 'spine_03', 'neck_01', 'Head', 'thigh_l', 'calf_l', 'foot_l', 'thigh_r', 'calf_r', 'upperarm_l', 'lowerarm_l', 'hand_l', 'upperarm_r', 'lowerarm_r', 'hand_r'] as const;
type BoneName = (typeof BONES)[number];
const SHARED = ['position', 'normal', 'skinIndex', 'skinWeight'];

/** where a head piece sits on the box human's head: its eye line */
const RIG_EYE = 0.137;

export class Tailor {
  private pos: Float32Array;
  private joint: Uint16Array;
  private weight: Float32Array;
  private tri: Uint32Array;
  /** per vertex: 0 torso and legs, 1 arm, 2 head, 3 foot, 4 hair */
  private zone: Uint8Array;
  private cuts = new Map<Piece, Cut>();
  private outfits = new Map<string, { geo: THREE.BufferGeometry; counts: number[] }>();
  private head = { eye: 0, z: 0, top: 0, hair: 0 };
  /** how far out along the arm the body's own short sleeve reaches */
  private cuff: number;

  private constructor(private at: Record<BoneName, THREE.Vector3>, private id: Record<BoneName, number>, verts: { pos: number[]; joint: number[]; weight: number[]; tri: number[]; zone: number[]; eyes: number[]; cuff: number }) {
    this.cuff = verts.cuff;
    this.pos = new Float32Array(verts.pos);
    this.joint = new Uint16Array(verts.joint);
    this.weight = new Float32Array(verts.weight);
    this.tri = new Uint32Array(verts.tri);
    this.zone = new Uint8Array(verts.zone);
    const h = this.head;
    let lo = Infinity, hi = -Infinity;
    for (const y of verts.eyes) h.eye += y / verts.eyes.length;
    if (!verts.eyes.length) h.eye = at.Head.y + 0.13;
    for (let i = 0; i < this.zone.length; i++) {
      const y = this.pos[i * 3 + 1], z = this.pos[i * 3 + 2];
      if (this.zone[i] === 4) h.hair = Math.max(h.hair, y);
      if (this.zone[i] !== 2) continue;
      h.top = Math.max(h.top, y);
      if (y > h.eye + 0.02) { lo = Math.min(lo, z); hi = Math.max(hi, z); }
    }
    h.z = lo < hi ? (lo + hi) / 2 : at.Head.z;
    h.hair = Math.max(h.hair, h.top);
  }

  /** null when the model isn't an upright, metre-sized body with the bones we know */
  static measure(scene: THREE.Object3D): Tailor | null {
    const v = { pos: [] as number[], joint: [] as number[], weight: [] as number[], tri: [] as number[], zone: [] as number[], eyes: [] as number[], cuff: 0 };
    let bones: THREE.Bone[] | null = null, inverses: THREE.Matrix4[] = [];
    scene.traverse((o) => {
      const m = o as THREE.SkinnedMesh;
      if (!m.isSkinnedMesh) return;
      bones ??= m.skeleton.bones;
      if (!inverses.length) inverses = m.skeleton.boneInverses;
      if (m.skeleton.bones.length !== bones.length) return;
      const what = `${m.name} ${(m.material as THREE.Material).name}`.toLowerCase();
      const g = m.geometry, p = g.attributes.position, j = g.attributes.skinIndex, w = g.attributes.skinWeight;
      if (/eye(?!brow)/.test(what)) for (let i = 0; i < p.count; i++) v.eyes.push(p.getY(i));
      if (/eye|brow/.test(what)) return;
      const base = v.pos.length / 3;
      for (let i = 0; i < p.count; i++) {
        v.pos.push(p.getX(i), p.getY(i), p.getZ(i));
        let best = 0;
        for (let k = 0; k < 4; k++) {
          v.joint.push(j.getComponent(i, k));
          v.weight.push(w.getComponent(i, k));
          if (w.getComponent(i, k) > w.getComponent(i, best)) best = k;
        }
        const b = bones[j.getComponent(i, best)].name;
        const zone = /hair/.test(what) ? 4 : /arm|hand|index|middle|ring|pinky|thumb/i.test(b) ? 1 : /head/i.test(b) ? 2 : /foot|ball/i.test(b) ? 3 : 0;
        v.zone.push(zone);
        if (zone === 1 && /shirt/.test(what)) v.cuff = Math.max(v.cuff, Math.abs(p.getX(i)));
      }
      const n = g.index ? g.index.count : p.count;
      for (let i = 0; i < n; i++) v.tri.push(base + (g.index ? g.index.getX(i) : i));
    });
    if (!bones) return null;
    const at = {} as Record<BoneName, THREE.Vector3>, id = {} as Record<BoneName, number>;
    for (const name of BONES) {
      const i = (bones as THREE.Bone[]).findIndex((b) => b.name === name);
      if (i < 0) return null;
      id[name] = i;
      at[name] = new THREE.Vector3().setFromMatrixPosition(inverses[i].clone().invert());
    }
    const tall = at.Head.y - at.foot_l.y;
    if (tall < 1 || tall > 2.2 || at.upperarm_l.x < 0.05 || Math.abs(at.hand_l.y - at.upperarm_l.y) > 0.25) return null;
    return new Tailor(at, id, v);
  }

  private byZones = new Map<number, Uint32Array>();
  private trianglesOf(zones: number): Uint32Array {
    let l = this.byZones.get(zones);
    if (!l) this.byZones.set(zones, (l = this.tri.filter((_, i) => zones & (1 << this.zone[this.tri[i - (i % 3)]]))));
    return l;
  }

  /** Cut everything now (while loading), so nobody's first saree costs a frame later. */
  prepare(): void {
    for (const piece of PIECES) if (!this.cuts.has(piece)) this.cuts.set(piece, this.cut(piece));
  }

  /** first hit on the body coming in from `out` metres along `d` toward (ox, oy, oz); distance from that point, or -1 */
  private surface(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, zones: number, out = 0.6): number {
    const P = this.pos, T = this.trianglesOf(zones);
    let best = -1;
    for (let t = 0; t < T.length; t += 3) {
      const a = T[t] * 3, b = T[t + 1] * 3, c = T[t + 2] * 3;
      const e1x = P[b] - P[a], e1y = P[b + 1] - P[a + 1], e1z = P[b + 2] - P[a + 2];
      const e2x = P[c] - P[a], e2y = P[c + 1] - P[a + 1], e2z = P[c + 2] - P[a + 2];
      const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
      const det = e1x * px + e1y * py + e1z * pz;
      if (Math.abs(det) < 1e-12) continue;
      const sx = ox - P[a], sy = oy - P[a + 1], sz = oz - P[a + 2];
      const u = (sx * px + sy * py + sz * pz) / det;
      if (u < 0 || u > 1) continue;
      const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
      const w = (dx * qx + dy * qy + dz * qz) / det;
      if (w < 0 || u + w > 1) continue;
      const k = (e2x * qx + e2y * qy + e2z * qz) / det;
      if (k > best && k <= out) best = k;
    }
    return best;
  }

  /** cloth follows whatever the nearest bit of the body follows */
  private followBody(c: Cut, x: number, y: number, z: number, zones: number): void {
    const P = this.pos;
    let best = 0, bd = Infinity;
    for (let i = 0; i < this.zone.length; i++) {
      if (!(zones & (1 << this.zone[i]))) continue;
      const d = (P[i * 3] - x) ** 2 + (P[i * 3 + 1] - y) ** 2 + (P[i * 3 + 2] - z) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    for (let k = 0; k < 4; k++) { c.bone.push(this.joint[best * 4 + k]); c.weight.push(this.weight[best * 4 + k]); }
  }

  private followCloth(c: Cut, x: number, y: number, z: number): void {
    const hip = this.at.thigh_l.y;
    if (y > hip + 0.06) return this.followBody(c, x, y, z, 1);
    const w = skirtWeights(x, y, hip, this.at.calf_l.y);
    const ids = [this.id.pelvis, this.id.thigh_l, this.id.calf_l, this.id.thigh_r, this.id.calf_r];
    const top = w.map((v, i) => [v, ids[i]]).sort((a, b) => b[0] - a[0]).slice(0, 4), sum = top.reduce((s, t) => s + t[0], 0);
    for (const [v, i] of top) { c.bone.push(i); c.weight.push(v / sum); }
  }

  private grid(c: Cut, rows: number, cols: number, closed: boolean): void {
    for (let r = 0; r < rows - 1; r++) {
      for (let k = 0; k < (closed ? cols : cols - 1); k++) {
        const a = r * cols + k, b = r * cols + ((k + 1) % cols), d = a + cols, e = b + cols;
        c.idx.push(a, b, d, b, e, d);
      }
    }
  }

  /** a skirt or shirt tail: rings around the body from `top` down to `hem` */
  private skirt(top: number, hem: number, rows: number, margin: number, flare: number): Cut {
    const c: Cut = { pos: [], idx: [], bone: [], weight: [] };
    const cz = this.at.thigh_l.z + 0.01, P = this.pos;
    let above: number[] | null = null;
    for (let r = 0; r < rows; r++) {
      const y = top + ((hem - top) * r) / (rows - 1), pts: number[] = [];
      for (let i = 0; i < this.zone.length; i++) if (this.zone[i] === 0 && Math.abs(P[i * 3 + 1] - y) < 0.05) pts.push(P[i * 3], P[i * 3 + 2] - cz);
      const down = Math.max(0, (top - y) / (top - 0.05));
      const radii: number[] = hullRadii(pts, ANGLES).map((v, a) => Math.max(v + margin + flare * down ** 1.4, above ? above[a] - 0.004 : 0));
      above = radii;
      for (let a = 0; a < ANGLES; a++) {
        const t = (a / ANGLES) * Math.PI * 2, x = Math.cos(t) * radii[a], z = cz + Math.sin(t) * radii[a];
        c.pos.push(x, y, z);
        this.followCloth(c, x, y, z);
      }
    }
    this.grid(c, rows, ANGLES, true);
    return c;
  }

  /**
   * A band of cloth laid over the body. Each key is a point inside the body, the way out from
   * there, and the direction across the band.
   */
  private drape(keys: [THREE.Vector3, THREE.Vector3, THREE.Vector3][], steps: number, width: number, margin: number, zones = 1, cols = 5): Cut {
    const c: Cut = { pos: [], idx: [], bone: [], weight: [] };
    const o = new THREE.Vector3(), d = new THREE.Vector3(), w = new THREE.Vector3();
    const rows = (keys.length - 1) * steps + 1;
    for (let r = 0; r < rows; r++) {
      const k = Math.min(keys.length - 2, Math.floor(r / steps)), f = r / steps - k, [A, B] = [keys[k], keys[k + 1]];
      o.lerpVectors(A[0], B[0], f);
      d.lerpVectors(A[1], B[1], f).normalize();
      w.lerpVectors(A[2], B[2], f).normalize();
      for (let s = 0; s < cols; s++) {
        const e = (s / (cols - 1) - 0.5) * width, x = o.x + w.x * e, y = o.y + w.y * e, z = o.z + w.z * e;
        const hit = this.surface(x, y, z, d.x, d.y, d.z, zones);
        // below the waist it lies over the skirt
        const q = (hit < 0 ? 0.1 : hit) + margin + (zones === 1 && y < this.at.spine_01.y ? 0.028 : 0);
        c.pos.push(x + d.x * q, y + d.y * q, z + d.z * q);
        if (zones === 1) this.followCloth(c, x + d.x * q, y + d.y * q, z + d.z * q);
        else this.stiff(c, this.id.Head);
      }
    }
    this.grid(c, rows, cols, false);
    return c;
  }

  private stiff(c: Cut, bone: number): void {
    c.bone.push(bone, 0, 0, 0);
    c.weight.push(1, 0, 0, 0);
  }

  private sleeves(): Cut {
    const c: Cut = { pos: [], idx: [], bone: [], weight: [] }, P = this.pos, n = 10, rows = 15;
    for (const side of [1, -1]) {
      const [up, low, hand] = side > 0 ? [this.at.upperarm_l, this.at.lowerarm_l, this.at.hand_l] : [this.at.upperarm_r, this.at.lowerarm_r, this.at.hand_r];
      // it starts tucked inside the short sleeve
      const start = c.pos.length / 3, x0 = side * Math.max(Math.abs(up.x) + 0.03, this.cuff - 0.045), x1 = hand.x - side * 0.012;
      for (let r = 0; r < rows; r++) {
        const x = x0 + ((x1 - x0) * r) / (rows - 1), [a, b] = Math.abs(x) < Math.abs(low.x) ? [up, low] : [low, hand], f = Math.min(1, Math.max(0, (x - a.x) / (b.x - a.x)));
        const cy = a.y + (b.y - a.y) * f, cz = a.z + (b.z - a.z) * f, pts: number[] = [];
        for (let i = 0; i < this.zone.length; i++) if (this.zone[i] === 1 && Math.abs(P[i * 3] - x) < 0.035) pts.push(P[i * 3 + 1] - cy, P[i * 3 + 2] - cz);
        const radii = hullRadii(pts, n);
        for (let k = 0; k < n; k++) {
          const elbow = Math.max(0, 1 - Math.abs(x - low.x) / 0.09), t = (k / n) * Math.PI * 2, q = radii[k] + (r === 0 ? -0.006 : 0.007 + elbow * 0.007), y = cy + Math.cos(t) * q, z = cz + Math.sin(t) * q;
          c.pos.push(x, y, z);
          this.followBody(c, x, y, z, 2);
        }
      }
      for (let r = 0; r < rows - 1; r++) for (let k = 0; k < n; k++) {
        const a = start + r * n + k, b = start + r * n + ((k + 1) % n);
        if (side > 0) c.idx.push(a, a + n, b, b, a + n, b + n);
        else c.idx.push(a, b, a + n, b, b + n, a + n);
      }
    }
    return c;
  }

  /** out from the head centre until just over the skin (or `none` where there is none) */
  private overHead(x: number, y: number, z: number, d: THREE.Vector3, margin: number, none: number): number {
    const hit = this.surface(x, y, z, d.x, d.y, d.z, 4, 0.17);
    return (hit < 0 ? none : hit) + margin;
  }

  /** along the jaw, from sideburn to sideburn and under the chin, clear of the mouth */
  private beard(): Cut {
    const c: Cut = { pos: [], idx: [], bone: [], weight: [] }, h = this.head, d = new THREE.Vector3(), cols = 15, rows = 6, oy = h.eye - 0.03, oz = h.z + 0.02;
    for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) {
      const u = (k / (cols - 1)) * 2 - 1, side = Math.min(1, Math.abs(u) / 0.55) ** 2, f = r / (rows - 1);
      const az = u * 1.3, top = -0.62 + side * 0.7, low = -1.12 + side * 0.42 * Math.abs(u), el = top + (low - top) * f;
      d.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
      const edge = r === 0 || k === 0 || k === cols - 1, q = this.overHead(0, oy, oz, d, edge ? 0.001 : 0.009, 0.09);
      c.pos.push(d.x * q, oy + d.y * q, oz + d.z * q);
      this.stiff(c, this.id.Head);
    }
    this.grid(c, rows, cols, false);
    return c;
  }

  /** wound cloth: low at the back, high over the forehead, with folds that meet in a V in front */
  private turban(): Cut {
    const c: Cut = { pos: [], idx: [], bone: [], weight: [] }, h = this.head, d = new THREE.Vector3(), cols = 32, rows = 13, oy = h.eye + 0.01;
    for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) {
      const p = (k / cols) * Math.PI * 2, front = Math.sin(p), f = r / (rows - 1), low = 0.12 + 0.3 * front, el = low + (Math.PI / 2 - low) * f;
      d.set(Math.cos(p) * Math.cos(el), Math.sin(el), front * Math.cos(el));
      const side = Math.abs(Math.cos(p)), roll = r === 0 ? 0.002 : 0.02 + 0.026 * Math.sin(Math.PI * Math.min(1, f * 1.1)) + 0.0055 * Math.sin(f * 17 + side * 3.4 * Math.sign(front || 1));
      const q = this.overHead(0, oy, h.z, d, roll, 0.09);
      c.pos.push(d.x * q, oy + d.y * q, h.z + d.z * q);
      this.stiff(c, this.id.Head);
    }
    this.grid(c, rows, cols, true);
    return c;
  }

  /** a headscarf round the face: open from the hairline to under the chin */
  private hood(): Cut {
    const c: Cut = { pos: [], idx: [], bone: [], weight: [] }, h = this.head, d = new THREE.Vector3(), cols = 28, rows = 9, oy = h.eye - 0.005;
    for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) {
      const p = (k / cols) * Math.PI * 2, s = Math.sin(p), open = 0.9 + (s > 0 ? -0.24 : 0.3) * s * Math.sign(s), a = open + (Math.PI - open) * (r / (rows - 1));
      d.set(Math.sin(a) * Math.cos(p), Math.sin(a) * s, Math.cos(a));
      const q = Math.max(this.overHead(0, oy, h.z, d, r === 0 ? 0.004 : 0.014, 0.1), r === 0 ? 0 : 0.1);
      c.pos.push(d.x * q, oy + d.y * q, h.z + d.z * q);
      this.stiff(c, this.id.Head);
    }
    this.grid(c, rows, cols, true);
    return c;
  }

  /** the rest of the scarf, from under the chin onto the shoulders */
  private cape(): Cut {
    const c: Cut = { pos: [], idx: [], bone: [], weight: [] }, P = this.pos, rows = 6, top = this.head.eye - 0.1, low = this.at.upperarm_l.y - 0.045, cz = this.head.z - 0.01;
    for (let r = 0; r < rows; r++) {
      const f = r / (rows - 1), y = top + (low - top) * f, pts: number[] = [];
      for (let i = 0; i < this.zone.length; i++) if (this.zone[i] === 0 && Math.abs(P[i * 3 + 1] - y) < 0.03) pts.push(P[i * 3], P[i * 3 + 2] - cz);
      const radii = hullRadii(pts, ANGLES);
      for (let a = 0; a < ANGLES; a++) {
        const t = (a / ANGLES) * Math.PI * 2, q = Math.max(radii[a] + 0.014, 0.092 + f * 0.03);
        c.pos.push(Math.cos(t) * q, y, cz + Math.sin(t) * q);
        c.bone.push(this.id.Head, this.id.spine_03, 0, 0);
        c.weight.push(1 - f, f, 0, 0);
      }
    }
    this.grid(c, rows, ANGLES, true);
    return c;
  }

  /** a head piece made for the box human, moved onto this head */
  private headPiece(kind: ExtraKind): Cut {
    const g = extraGeometry(kind), p = g.attributes.position, h = this.head;
    const k = kind === 'skullcap' ? 1.02 : 0.96;
    let dy = 0, dz = 0, lo = Infinity, hi = -Infinity, top = -Infinity;
    for (let i = 0; i < p.count; i++) { lo = Math.min(lo, p.getZ(i)); hi = Math.max(hi, p.getZ(i)); top = Math.max(top, p.getY(i)); }
    const y0 = (y: number): number => h.eye + (y - RIG_EYE) * k;
    if (kind === 'skullcap') dy = h.hair + 0.008 - y0(top); // sits on the hair
    const flat = kind === 'moustache' || kind === 'bindi' || kind === 'tilak' || kind === 'sunglasses';
    if (flat) {
      // onto the face, wherever that is on this head
      g.computeBoundingBox();
      const y = y0((g.boundingBox!.min.y + g.boundingBox!.max.y) / 2);
      const hit = this.surface(0, y, h.z, 0, 0, 1, 4);
      if (hit > 0) dz = hit + (kind === 'sunglasses' ? 0.006 : 0.003) - hi * k;
    } else if (kind === 'bun' || kind === 'braid') {
      const hit = this.surface(0, y0(0.12), h.z, 0, 0, -1, 4 | 16);
      if (hit > 0) dz = -hit - (kind === 'bun' ? 0.012 : 0.006) - ((lo + hi) / 2) * k;
    }
    const c: Cut = { pos: [], idx: [], bone: [], weight: [], nor: g.attributes.normal.array };
    const collar = this.at.neck_01.y + 0.05;
    for (let i = 0; i < p.count; i++) {
      const y = y0(p.getY(i)) + dy;
      c.pos.push(p.getX(i) * k, y, p.getZ(i) * k + h.z + dz);
      // what hangs below the neck stays with the shoulders
      const s = Math.min(1, Math.max(0, (collar - y) / 0.08));
      c.bone.push(this.id.Head, this.id.spine_03, 0, 0);
      c.weight.push(1 - s, s, 0, 0);
    }
    for (let i = 0; i < (g.index ? g.index.count : p.count); i++) c.idx.push(g.index ? g.index.getX(i) : i);
    return c;
  }

  private cut(piece: Piece): Cut {
    const { spine_01: waist, spine_03: chest, upperarm_l: arm, thigh_l: hip, calf_l: knee, neck_01: neck } = this.at;
    const v = (x: number, y: number, z = 0): THREE.Vector3 => new THREE.Vector3(x, y, z);
    const cz = (waist.z + chest.z) / 2 - 0.02, front = v(0, 0, 1), back = v(0, 0, -1), over = v(0, 1, 0), across = v(1, 0, 0);
    const sx = arm.x * 0.68, sy = arm.y - 0.05;
    switch (piece) {
      case 'skirtLong': return this.skirt(waist.y + 0.02, 0.07, 9, 0.014, 0.075);
      case 'wrapLong': return this.skirt(waist.y + 0.01, 0.17, 8, 0.014, 0.02);
      case 'skirtShort': return this.skirt(waist.y + 0.01, knee.y + 0.03, 7, 0.02, 0.03);
      case 'tunic': return this.skirt(waist.y + 0.07, knee.y + 0.05, 7, 0.01, 0.045);
      case 'pallu':
        // from the right hip across the chest, over the left shoulder and down the back
        return this.drape([
          [v(-0.12, waist.y - 0.05, cz), v(-0.25, 0, 1), v(0.8, -0.6)],
          [v(0.01, chest.y - 0.02, cz), front, v(0.8, -0.6)],
          [v(sx, sy - 0.02, cz), v(0, 0.35, 1), v(0.95, -0.3)],
          [v(sx, sy, cz), over, across],
          [v(sx, sy - 0.02, cz), v(0, 0.35, -1), across],
          [v(sx * 0.85, waist.y + 0.06, cz), back, across],
          [v(sx * 0.7, hip.y - 0.16, cz), back, across],
        ], 5, 0.15, 0.014);
      case 'dupatta':
        // a V on the chest, the ends thrown back over both shoulders
        return this.join([1, -1].map((s) => this.drape([
          [v(0, chest.y + 0.01, cz), front, v(0.6 * s, -0.8)],
          [v(s * sx, sy - 0.02, cz), v(0, 0.35, 1), v(0.9 * s, -0.4)],
          [v(s * sx, sy, cz), over, v(s, 0)],
          [v(s * sx, sy - 0.02, cz), v(0, 0.35, -1), v(s, 0)],
          [v(s * sx * 0.9, waist.y + 0.02, cz), back, v(s, 0)],
        ], 5, 0.09, 0.013)));
      case 'panel': // the shirt inside an open jacket
        return this.drape([[v(0, neck.y - 0.05, cz), front, across], [v(0, waist.y - 0.02, cz), front, across]], 8, 0.1, 0.007);
      case 'chain':
      case 'pendant': {
        const low = chest.y + 0.06, sides = [1, -1].map((s) => this.drape([[v(s * 0.06, neck.y - 0.02, cz), v(0, 0.3, 1), v(0.8, 0.5 * s)], [v(0, low, cz), front, v(0.8, 0.5 * s)]], 6, piece === 'chain' ? 0.014 : 0.008, 0.008, 1, 2));
        if (piece === 'chain') return this.join(sides);
        return this.join([...sides, this.drape([[v(0, low + 0.004, cz), front, across], [v(0, low - 0.036, cz), front, across]], 1, 0.009, 0.01, 1, 2), this.drape([[v(0, low - 0.008, cz), front, across], [v(0, low - 0.017, cz), front, across]], 1, 0.026, 0.01, 1, 2)]);
      }
      case 'sindoor': // along the parting
        return this.drape([[v(0, this.head.eye, this.head.z), v(0, 1, 0.75), across], [v(0, this.head.eye, this.head.z), v(0, 1, 0.1), across]], 4, 0.01, 0.003, 4 | 16, 2);
      case 'sleeves': return this.sleeves();
      case 'beard': return this.beard();
      case 'turban': return this.turban();
      case 'hijab': return this.join([this.hood(), this.cape()]);
      default: return this.headPiece(piece);
    }
  }

  private join(cuts: Cut[]): Cut {
    const c: Cut = { pos: [], idx: [], bone: [], weight: [] };
    for (const q of cuts) {
      const base = c.pos.length / 3;
      c.pos.push(...q.pos);
      c.bone.push(...q.bone);
      c.weight.push(...q.weight);
      for (const i of q.idx) c.idx.push(base + i);
    }
    return c;
  }

  private outfit(plan: DressPlan): { geo: THREE.BufferGeometry; counts: number[] } {
    const key = plan.parts.map((p) => p.piece).join('+');
    let o = this.outfits.get(key);
    if (!o) {
      const geos = plan.parts.map(({ piece }) => {
        let c = this.cuts.get(piece);
        if (!c) this.cuts.set(piece, (c = this.cut(piece)));
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(c.pos, 3));
        g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(c.bone, 4));
        g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(c.weight, 4));
        g.setIndex(c.idx);
        if (c.nor) g.setAttribute('normal', new THREE.Float32BufferAttribute(Array.from(c.nor), 3));
        else g.computeVertexNormals();
        return g;
      });
      o = { geo: mergeGeometries(geos)!, counts: geos.map((g) => g.attributes.position.count) };
      this.outfits.set(key, o);
    }
    return o;
  }

  /**
   * The person's outfit as one skinned geometry. The shape is shared by everyone in the same
   * kind of outfit; only the colours belong to this one (see `releaseOutfit`).
   */
  dress(plan: DressPlan): THREE.BufferGeometry | null {
    if (!plan.parts.length) return null;
    const { geo, counts } = this.outfit(plan), g = new THREE.BufferGeometry();
    for (const name of SHARED) g.setAttribute(name, geo.attributes[name]);
    g.setIndex(geo.index);
    const col = new Float32Array(geo.attributes.position.count * 3), c = new THREE.Color();
    let k = 0;
    plan.parts.forEach(({ color }, i) => {
      c.setHex(color);
      for (let n = 0; n < counts[i]; n++, k += 3) c.toArray(col, k);
    });
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return g;
  }
}

type Border = { mesh: THREE.SkinnedMesh; at: Map<string, number[]>; edges: [number, number][] };

/** the open edges of one piece of the body, and every vertex at each point along them */
function border(mesh: THREE.SkinnedMesh): Border {
  const g = mesh.geometry, p = g.attributes.position, at = new Map<string, number[]>(), used = new Map<string, [number, number] | null>();
  const id = (i: number): string => `${Math.round(p.getX(i) * 1e4)},${Math.round(p.getY(i) * 1e4)},${Math.round(p.getZ(i) * 1e4)}`;
  const ids = Array.from({ length: p.count }, (_, i) => { const k = id(i), l = at.get(k); if (l) l.push(i); else at.set(k, [i]); return k; });
  const n = g.index ? g.index.count : p.count;
  for (let t = 0; t < n; t += 3) for (let k = 0; k < 3; k++) {
    const a = g.index ? g.index.getX(t + k) : t + k, b = g.index ? g.index.getX(t + ((k + 1) % 3)) : t + ((k + 1) % 3);
    if (ids[a] === ids[b]) continue;
    const key = ids[a] < ids[b] ? `${ids[a]}|${ids[b]}` : `${ids[b]}|${ids[a]}`;
    used.set(key, used.has(key) ? null : [a, b]);
  }
  return { mesh, at: new Map([...at].map(([, l]) => [String(l[0]), l])), edges: [...used.values()].filter((e): e is [number, number] => !!e) };
}

const REACH = 0.03;
/** Pull the open edge of `from` onto the nearest open edge of `to` (within 3 cm): closes the crack between them. */
function sealSeam(from: THREE.SkinnedMesh, to: THREE.SkinnedMesh): void {
  const A = border(from), B = border(to), P = from.geometry.attributes, Q = to.geometry.attributes;
  const open = new Set(A.edges.flat()), a = new THREE.Vector3(), b = new THREE.Vector3(), v = new THREE.Vector3(), c = new THREE.Vector3(), best = new THREE.Vector3(), line = new THREE.Line3();
  for (const same of A.at.values()) {
    if (!same.some((i) => open.has(i))) continue;
    v.fromBufferAttribute(P.position as THREE.BufferAttribute, same[0]);
    let d = REACH ** 2, near = -1;
    for (const [i, j] of B.edges) {
      line.set(a.fromBufferAttribute(Q.position as THREE.BufferAttribute, i), b.fromBufferAttribute(Q.position as THREE.BufferAttribute, j));
      const t = line.closestPointToPointParameter(v, true), e = line.at(t, c).distanceToSquared(v);
      if (e < d) { d = e; near = t < 0.5 ? i : j; best.copy(c); }
    }
    if (near < 0) continue;
    for (const i of same) {
      P.position.setXYZ(i, best.x, best.y, best.z);
      for (const n of ['skinIndex', 'skinWeight']) P[n].setXYZW(i, Q[n].getX(near), Q[n].getY(near), Q[n].getZ(near), Q[n].getW(near));
    }
  }
}

type Corner = { key: string; v: number[] };

/**
 * Tidies the clothes painted on a loaded model, where one material meets the next in a ragged
 * line: straight sleeve ends, no skin showing at the shoulder seam, straight trouser hems, and
 * (the woman's model) trousers instead of a top that runs on into shorts. Small cracks between
 * the pieces are closed, then triangles are cut along the new lines and handed to the right
 * material. Changes the
 * model in place; false when it isn't a body we know.
 */
export function tidyClothes(scene: THREE.Object3D): boolean {
  const mesh: Partial<Record<'skin' | 'shirt' | 'pants' | 'shoes', THREE.SkinnedMesh>> = {};
  scene.traverse((o) => {
    const m = o as THREE.SkinnedMesh, n = m.isSkinnedMesh ? /^(skin|shirt|pants|shoes)/.exec((m.material as THREE.Material).name.toLowerCase())?.[1] : undefined;
    if (n) mesh[n as 'skin'] = m;
  });
  const { skin, shirt, pants, shoes } = mesh;
  if (!skin || !shirt || !pants || !shoes) return false;
  const bone = (name: string): THREE.Vector3 | null => {
    const i = shirt.skeleton.bones.findIndex((b) => b.name === name);
    return i < 0 ? null : new THREE.Vector3().setFromMatrixPosition(shirt.skeleton.boneInverses[i].clone().invert());
  };
  const hip = bone('thigh_l'), foot = bone('foot_l'), arm = bone('upperarm_l'), elbow = bone('lowerarm_l');
  if (!hip || !foot || !arm || !elbow) return false;
  for (const [a, b] of [[skin, shirt], [pants, shirt], [shoes, pants]]) { sealSeam(a, b); sealSeam(b, a); }
  const all = [skin, shirt, pants, shoes];
  const names = ['position', ...Object.keys(shirt.geometry.attributes).filter((n) => n !== 'position' && all.every((m) => m.geometry.attributes[n]?.itemSize === shirt.geometry.attributes[n].itemSize))];
  const sizes = names.map((n) => shirt.geometry.attributes[n].itemSize), bonesAt = sizes.reduce((o, n, k) => (names[k].startsWith('skin') ? o : [...o, ...Array.from({ length: n }, (_, q) => sizes.slice(0, k).reduce((a, b) => a + b, 0) + q)]), [] as number[]);
  const blend = new Set(bonesAt);
  const waist = hip.y + 0.08, hem = foot.y + 0.02, cuff = arm.x + (elbow.x - arm.x) * 0.62, seam = arm.x * 0.75;
  const out = new Map(all.map((m) => [m, { data: [] as number[], idx: [] as number[], seen: new Map<string, number>() }]));
  const put = (m: THREE.SkinnedMesh, poly: Corner[]): void => {
    const o = out.get(m)!;
    for (let k = 1; k + 1 < poly.length; k++) for (const c of [poly[0], poly[k], poly[k + 1]]) {
      let i = o.seen.get(c.key);
      if (i === undefined) { o.seen.set(c.key, (i = o.seen.size)); for (const x of c.v) o.data.push(x); }
      o.idx.push(i);
    }
  };
  /** [the part where f >= 0, the rest] */
  const split = (poly: Corner[], f: (v: number[]) => number): [Corner[], Corner[]] => {
    const a: Corner[] = [], b: Corner[] = [];
    poly.forEach((p, k) => {
      const q = poly[(k + 1) % poly.length], fp = f(p.v), fq = f(q.v);
      (fp >= 0 ? a : b).push(p);
      if (fp >= 0 === fq >= 0) return;
      const [u, w, fu, fw] = p.key < q.key ? [p, q, fp, fq] : [q, p, fq, fp], t = fu / (fu - fw);
      // bones can't be averaged: the new corner follows the nearer one
      const c: Corner = { key: `(${u.key},${w.key})`, v: u.v.map((x, i) => (blend.has(i) ? x + (w.v[i] - x) * t : t < 0.5 ? x : w.v[i])) };
      a.push(c); b.push(c);
    });
    return [a, b];
  };
  for (const m of all) {
    const g = m.geometry, n = g.index ? g.index.count : g.attributes.position.count, at = names.map((q) => g.attributes[q]);
    const corner = (i: number): Corner => ({ key: `${m.id}:${i}`, v: at.flatMap((q) => Array.from({ length: q.itemSize }, (_, k) => q.getComponent(i, k))) });
    for (let t = 0; t < n; t += 3) {
      const tri = [0, 1, 2].map((k) => corner(g.index ? g.index.getX(t + k) : t + k));
      const cx = Math.abs(tri[0].v[0] + tri[1].v[0] + tri[2].v[0]) / 3;
      if (m === shirt) {
        const [top, low] = split(tri, (v) => v[1] - waist), [body, sleeve] = split(top, (v) => cuff - Math.abs(v[0]));
        put(shirt, body); put(skin, sleeve); put(pants, low);
      } else if (m === skin && cx > seam) {
        const [body, rest] = split(tri, (v) => cuff - Math.abs(v[0]));
        put(shirt, body); put(skin, rest);
      } else if (m === pants || m === shoes) {
        const [leg, shoe] = split(tri, (v) => v[1] - hem);
        put(pants, leg); put(shoes, shoe);
      } else put(m, tri);
    }
  }
  const stride = sizes.reduce((a, b) => a + b, 0);
  for (const [m, o] of out) {
    const g = new THREE.BufferGeometry(), count = o.seen.size;
    let off = 0;
    names.forEach((name, k) => {
      const size = sizes[k], a = name === 'skinIndex' ? new Uint16Array(count * size) : new Float32Array(count * size);
      for (let i = 0; i < count; i++) for (let q = 0; q < size; q++) a[i * size + q] = o.data[i * stride + off + q];
      g.setAttribute(name, new THREE.BufferAttribute(a, size));
      off += size;
    });
    g.setIndex(o.idx);
    m.geometry = g;
  }
  return true;
}

/** Frees one person's colours without touching the shape others are still wearing. */
export function releaseOutfit(g: THREE.BufferGeometry): void {
  for (const name of SHARED) g.deleteAttribute(name);
  g.setIndex(null);
  g.dispose();
}
