import * as THREE from 'three';
import { cityFeatures } from './themeHelpers';
import type { GameContext } from '../core/GameContext';
import type { Collider } from '../core/Physics';
import { G, groups } from '../core/Physics';
import type { Vehicle } from '../vehicles/Vehicle';
import {
  completeJump, createTracker, hullPoints, PAINT, pieceSurfaces, stepJumps, stuntJumpDefs, stuntParkLayout, validateStuntJumps,
  STUNT_JUMP_CASH, STUNT_JUMP_COUNT, STUNT_JUMP_XP,
  type JumpEvent, type JumpSample, type Patch, type StuntJumpDef, type StuntParkLayout, type Zone,
} from './stuntParkLogic';

const _c = new THREE.Color();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

const FLAG_TODO = 0xff3fb4;
const FLAG_DONE = 0x38ff8a;

/** Collects flat-shaded, vertex-coloured triangles into one geometry (one draw call). */
class MeshBuilder {
  pos: number[] = [];
  nrm: number[] = [];
  col: number[] = [];

  tri(ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number, color: number): void {
    const ux = bx - ax, uy = by - ay, uz = bz - az;
    const vx = cx - ax, vy = cy - ay, vz = cz - az;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-9) return;
    nx /= l; ny /= l; nz /= l;
    _c.setHex(color);
    this.pos.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    for (let i = 0; i < 3; i++) {
      this.nrm.push(nx, ny, nz);
      this.col.push(_c.r, _c.g, _c.b);
    }
  }

  quad(p: number[], color: number): void {
    this.tri(p[0], p[1], p[2], p[3], p[4], p[5], p[6], p[7], p[8], color);
    this.tri(p[0], p[1], p[2], p[6], p[7], p[8], p[9], p[10], p[11], color);
  }

  /** a surface patch with skirts down to the ground on every raised edge */
  patch(pt: Patch): void {
    const p = pt.pts;
    this.quad(p, pt.color);
    const side = darken(pt.color, 0.68);
    for (let e = 0; e < 4; e++) {
      const i = e * 3, j = ((e + 1) % 4) * 3;
      if (p[i + 1] < 0.02 && p[j + 1] < 0.02) continue;
      this.quad([p[i], p[i + 1], p[i + 2], p[j], p[j + 1], p[j + 2], p[j], 0, p[j + 2], p[i], 0, p[i + 2]], side);
    }
  }

  /** axis-aligned-in-yaw box sitting on y0 */
  box(x: number, y0: number, z: number, yaw: number, w: number, h: number, d: number, color: number): void {
    const s = Math.sin(yaw), c = Math.cos(yaw);
    const pts: number[] = [];
    for (const [a, l] of [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]]) pts.push(x + a * c + l * s, y0 + h, z - a * s + l * c);
    this.quad(pts, color);
    const side = darken(color, 0.75);
    for (let e = 0; e < 4; e++) {
      const i = e * 3, j = ((e + 1) % 4) * 3;
      this.quad([pts[i], y0 + h, pts[i + 2], pts[j], y0 + h, pts[j + 2], pts[j], y0, pts[j + 2], pts[i], y0, pts[i + 2]], side);
    }
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeBoundingSphere();
    return g;
  }
}

function darken(hex: number, k: number): number {
  const r = ((hex >> 16) & 255) * k, g = ((hex >> 8) & 255) * k, b = (hex & 255) * k;
  return (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b);
}

/**
 * The stunt park (west grass strip) and the unique stunt jumps. Layout, surfaces and the jump
 * tracker are pure (`stuntParkLogic.ts`); this builds one merged mesh + convex-hull colliders,
 * plants a pair of flags at every unique jump, and pays out when one is landed.
 */
export class StuntPark {
  readonly layout: StuntParkLayout;
  /** false in cities without a stunt park: nothing is built, blips are hidden */
  readonly enabled: boolean;
  readonly defs: StuntJumpDef[];
  /** ids of completed unique jumps (saved) */
  done: number[] = [];
  private tracker = createTracker();
  private sample: JumpSample = { x: 0, z: 0, vx: 0, vz: 0, wheels: 4, ok: false };
  private car: Vehicle | null = null;
  private group = new THREE.Group();
  private disposables: { dispose(): void }[] = [];
  private colliders: Collider[] = [];
  private flags: THREE.InstancedMesh;
  private zones: THREE.LineSegments | null = null;

  constructor(private ctx: GameContext) {
    this.group.name = 'stunt-park';
    const P = (this.layout = stuntParkLayout(ctx.layout));
    // only the US-like city has a stunt park (the save keeps completed jumps either way)
    this.enabled = cityFeatures(ctx.theme).stuntPark;
    this.defs = this.enabled ? stuntJumpDefs(P, ctx.ramps.defs) : [];
    if (!this.enabled) {
      this.flags = new THREE.InstancedMesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), new THREE.MeshBasicMaterial(), 0);
      this.disposables.push(this.flags.geometry, this.flags.material as THREE.Material);
      return;
    }
    const { R, world } = ctx.physics;
    const sg = groups(G.STATIC, G.ALL);
    const mb = new MeshBuilder();

    // asphalt pad + painted lane lines (visual only: the ground collider is the city's)
    const y = 0.015;
    mb.quad([P.minX, y, P.minZ, P.maxX, y, P.minZ, P.maxX, y, P.maxZ, P.minX, y, P.maxZ], PAINT.pad);
    for (const lx of [P.laneA, P.laneB]) {
      for (let z = P.maxZ - 4; z > P.minZ + 30; z -= 9) mb.quad([lx - 0.15, 0.025, z, lx + 0.15, 0.025, z, lx + 0.15, 0.025, z - 4, lx - 0.15, 0.025, z - 4], PAINT.white);
    }
    // pad edge kerb (yellow) on the road side
    mb.box(P.maxX - 0.3, 0, (P.minZ + P.maxZ) / 2, 0, 0.6, 0.12, P.maxZ - P.minZ, PAINT.yellow);

    for (const piece of P.pieces) {
      const surf = pieceSurfaces(piece);
      for (const v of surf.visuals) mb.patch(v);
      for (const s of surf.solids) {
        const desc = R.ColliderDesc.convexHull(hullPoints(s));
        if (desc) this.colliders.push(world.createCollider(desc.setCollisionGroups(sg).setFriction(0.9)));
      }
    }

    // flag poles at both sides of every unique jump's lip (flags are instanced so they can change colour)
    const flagGeo = new THREE.BoxGeometry(0.08, 0.9, 1.5);
    const flagMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    this.flags = new THREE.InstancedMesh(flagGeo, flagMat, this.defs.length * 2);
    this.defs.forEach((d, i) => {
      const r = d.ramp;
      const s = Math.sin(r.yaw), c = Math.cos(r.yaw);
      for (let k = 0; k < 2; k++) {
        const across = (k ? 1 : -1) * (r.width / 2 + 1.2);
        const x = r.x + across * c + r.length * s, z = r.z - across * s + r.length * c;
        const top = r.height + 3.2;
        mb.box(x, 0, z, r.yaw, 0.14, top, 0.14, PAINT.dark);
        _q.setFromAxisAngle(_up, r.yaw);
        this.flags.setMatrixAt(i * 2 + k, _m.compose(_p.set(x, top - 0.5, z), _q, _s.set(1, 1, 1)));
      }
    });
    this.flags.instanceMatrix.needsUpdate = true;
    this.flags.computeBoundingSphere(); // flags are spread over the whole map
    this.disposables.push(flagGeo, flagMat);

    // entrance sign posts (the board is its own textured mesh)
    const signX = P.maxX - 4, signZ = P.maxZ - 4;
    mb.box(signX, 0, signZ - 4.2, 0, 0.3, 5.2, 0.3, PAINT.dark);
    mb.box(signX, 0, signZ + 4.2, 0, 0.3, 5.2, 0.3, PAINT.dark);

    const geo = mb.build();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.05, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh, this.flags);
    this.disposables.push(geo, mat);

    const signTex = this.signTexture();
    const signGeo = new THREE.PlaneGeometry(9, 2.6);
    const signMat = new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.6, emissive: 0xffffff, emissiveMap: signTex, emissiveIntensity: 0.35, side: THREE.DoubleSide });
    const sign = new THREE.Mesh(signGeo, signMat);
    sign.position.set(signX + 0.2, 4.0, signZ);
    sign.rotation.y = Math.PI / 2; // faces the ring road (+x)
    this.group.add(sign);
    this.disposables.push(signTex, signGeo, signMat);

    this.refreshFlags();
    ctx.scene.add(this.group);
  }

  private signTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 148;
    const g = c.getContext('2d')!;
    g.fillStyle = '#16171a';
    g.fillRect(0, 0, 512, 148);
    g.fillStyle = '#e8b81c';
    for (let x = -40; x < 552; x += 40) {
      g.beginPath();
      g.moveTo(x, 0); g.lineTo(x + 20, 0); g.lineTo(x + 4, 14); g.lineTo(x - 16, 14);
      g.fill();
      g.beginPath();
      g.moveTo(x, 134); g.lineTo(x + 20, 134); g.lineTo(x + 4, 148); g.lineTo(x - 16, 148);
      g.fill();
    }
    g.fillStyle = '#ff3fb4';
    g.font = 'bold 78px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('STUNT PARK', 256, 76);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  private refreshFlags(): void {
    for (let i = 0; i < this.defs.length; i++) {
      _c.setHex(this.done.includes(this.defs[i].id) ? FLAG_DONE : FLAG_TODO);
      this.flags.setColorAt(i * 2, _c);
      this.flags.setColorAt(i * 2 + 1, _c);
    }
    if (this.flags.instanceColor) this.flags.instanceColor.needsUpdate = true;
  }

  /** Fixed step: track the player's car through launch zones, flights and landings. */
  update(dt: number): void {
    const p = this.ctx.player;
    const pv = p.mode === 'driving' ? p.vehicle : null;
    const v = pv && !pv.cfg.heli && !pv.cfg.boat ? pv : null;
    const s = this.sample;
    // a different car (or none) cancels whatever was in progress
    s.ok = !!v && v === this.car && !v.exploded && v.health > 0;
    this.car = v;
    if (v) {
      s.x = v.position.x;
      s.z = v.position.z;
      s.vx = v.prevVel.x;
      s.vz = v.prevVel.z;
      s.wheels = v.wheelsInContact;
    }
    const ev = stepJumps(this.tracker, s, this.defs, dt);
    if (ev) this.onEvent(ev);
    // the reward popup waits for the regular AIR popup of the same landing to show first
    if (this.rewardTimer > 0 && (this.rewardTimer -= dt) <= 0) {
      this.ctx.stunts.trick(`UNIQUE STUNT JUMP ${this.done.length}/${STUNT_JUMP_COUNT}`, STUNT_JUMP_CASH * this.rewardCount, STUNT_JUMP_XP * this.rewardCount);
      this.rewardCount = 0;
    }
  }

  private rewardTimer = 0;
  private rewardCount = 0;

  private onEvent(ev: JumpEvent): void {
    const ctx = this.ctx;
    const d = this.defs[ev.jump];
    const already = this.done.includes(d.id);
    if (ev.kind === 'done') {
      if (!completeJump(this.done, d.id)) {
        ctx.hud.toast(`${d.name}: already completed`, 'info');
        return;
      }
      this.rewardCount++;
      this.rewardTimer = 1.1;
      ctx.bus.emit('stat', { id: 'stuntJumps', value: this.done.length });
      ctx.cameraRig.shake(0.2);
      this.refreshFlags();
    } else if (ev.kind === 'miss') {
      if (!already) ctx.hud.toast('Unique stunt jump missed: land past the gap / in the landing zone', 'warn');
    } else if (!already) {
      ctx.hud.toast(`Unique stunt jump: hit the ramp at ${Math.ceil(d.minSpeed * 3.6)} km/h or more`, 'info');
    }
  }

  /** Debug: drop the player (or their car) at the park entrance. Fixed step only. */
  debugGotoPark(): void {
    const P = this.layout;
    const pv = this.ctx.player.inVehicle ? this.ctx.player.vehicle : null;
    if (pv) pv.placeAt(P.entryX, 1.2, P.entryZ, P.entryYaw);
    else this.ctx.player.teleport(P.entryX + 4, P.entryZ);
  }

  /** Debug: put the player's car on the run-up of the next unfinished jump, already at speed. */
  debugNextJump(): void {
    const pv = this.ctx.player.inVehicle ? this.ctx.player.vehicle : null;
    const d = this.defs.find((j) => !this.done.includes(j.id)) ?? this.defs[0];
    if (!pv || !d) return;
    const r = d.ramp;
    const back = 30;
    const sx = Math.sin(r.yaw), sz = Math.cos(r.yaw);
    pv.placeAt(r.x - sx * back, 1.0, r.z - sz * back, r.yaw);
    const sp = d.minSpeed * 1.12;
    pv.body.setLinvel({ x: sx * sp, y: 0, z: sz * sp }, true);
    this.ctx.hud.toast(`Debug: ${d.name} (needs ${Math.ceil(d.minSpeed * 3.6)} km/h)`, 'info');
  }

  /** Debug: forget completed jumps. */
  debugReset(): void {
    this.done.length = 0;
    this.refreshFlags();
  }

  /** Debug: show the launch (pink) and landing (green) zones. */
  toggleZones(): void {
    if (!this.zones) {
      const pos: number[] = [];
      const col: number[] = [];
      const add = (zn: Zone, y: number, hex: number) => {
        const s = Math.sin(zn.yaw), c = Math.cos(zn.yaw);
        const pts: number[][] = [];
        for (const [a, l] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          const ac = a * zn.halfW, al = l * zn.halfLen;
          pts.push([zn.x + ac * c + al * s, y, zn.z - ac * s + al * c]);
        }
        _c.setHex(hex);
        for (let e = 0; e < 4; e++) {
          pos.push(...pts[e], ...pts[(e + 1) % 4]);
          col.push(_c.r, _c.g, _c.b, _c.r, _c.g, _c.b);
        }
      };
      for (const d of this.defs) {
        add(d.launch, d.ramp.height + 0.5, FLAG_TODO);
        add(d.landing, d.landHeight + 0.5, FLAG_DONE);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      const m = new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false });
      this.zones = new THREE.LineSegments(g, m);
      this.zones.renderOrder = 10;
      this.zones.visible = false;
      this.group.add(this.zones);
      this.disposables.push(g, m);
    }
    this.zones.visible = !this.zones.visible;
  }

  serialize(): number[] {
    return this.done.slice();
  }

  load(data: unknown): void {
    this.done = validateStuntJumps(data);
    this.refreshFlags();
  }

  dispose(): void {
    this.ctx.scene.remove(this.group);
    for (const d of this.disposables) d.dispose();
    this.flags.dispose();
    const w = this.ctx.physics.world;
    for (const c of this.colliders) w.removeCollider(c, false);
    this.colliders.length = 0;
  }
}
