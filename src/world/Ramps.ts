import * as THREE from 'three';
import type { GameContext } from '../core/GameContext';
import { G, groups } from '../core/Physics';

/** A wedge: low edge at (x, z), rising along `yaw` (0 = +Z) to `height` over `length`. */
export interface RampDef {
  x: number;
  z: number;
  yaw: number;
  length: number;
  width: number;
  height: number;
}

interface LayoutLike {
  half: number;
}

/**
 * Stunt park on the grass strips just outside the city (between the outer ring road and the
 * boundary walls), so ramps never block traffic. Pure: tested in tests/stunts.test.ts.
 */
export function rampLayout(L: LayoutLike): RampDef[] {
  const h = L.half;
  const strip = h + 30; // middle of the 60 m outer grass strip
  return [
    // north strip: a line of kickers you can chain driving east, and one back west
    { x: -170, z: -strip, yaw: Math.PI / 2, length: 10, width: 6, height: 2.2 },
    { x: -40, z: -strip, yaw: Math.PI / 2, length: 15, width: 7, height: 3.6 },
    { x: 90, z: -strip - 8, yaw: Math.PI / 2, length: 9, width: 6, height: 1.8 },
    { x: 170, z: -strip + 8, yaw: -Math.PI / 2, length: 12, width: 6, height: 2.8 },
    // east strip: a gap jump (launch + landing ramp facing each other)
    { x: strip, z: -90, yaw: 0, length: 14, width: 7, height: 3.2 },
    { x: strip, z: -20, yaw: Math.PI, length: 16, width: 9, height: 3.2 },
    // west strip: one big send toward the north
    { x: -strip, z: 120, yaw: Math.PI, length: 18, width: 8, height: 4.5 },
  ];
}

/** True if (x, z) is in a ramp's run-up/landing lane (kept clear of trees and props). */
export function inRampCorridor(x: number, z: number, ramps: RampDef[], runUp = 70, landing = 90, pad = 5): boolean {
  for (const r of ramps) {
    const s = Math.sin(r.yaw), c = Math.cos(r.yaw);
    const dx = x - r.x, dz = z - r.z;
    const along = dx * s + dz * c;
    const across = dx * c - dz * s;
    if (Math.abs(across) < r.width / 2 + pad && along > -runUp && along < r.length + landing) return true;
  }
  return false;
}

/** Wedge corner points in ramp-local space (x across, y up, z along). */
export function wedgePoints(r: RampDef): number[] {
  const w = r.width / 2, L = r.length, H = r.height;
  return [-w, 0, 0, w, 0, 0, -w, 0, L, w, 0, L, -w, H, L, w, H, L];
}

/** Builds ramp meshes (one InstancedMesh) and static colliders. */
export class Ramps {
  readonly defs: RampDef[];
  private mesh: THREE.InstancedMesh;
  private geo: THREE.BufferGeometry;
  private mat: THREE.MeshStandardMaterial;
  private tex: THREE.CanvasTexture;

  constructor(private ctx: GameContext) {
    this.defs = rampLayout(ctx.layout);
    // unit wedge: x in [-0.5, 0.5], y in [0, 1], z in [0, 1]
    const shape = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(1, 0), new THREE.Vector2(1, 1)]);
    this.geo = new THREE.ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false });
    this.geo.rotateY(-Math.PI / 2).translate(0.5, 0, 0);
    this.geo.computeVertexNormals();

    // hazard stripes
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    g.fillStyle = '#e8b81c';
    g.fillRect(0, 0, 64, 64);
    g.fillStyle = '#1a1a1a';
    for (let i = -64; i < 128; i += 32) {
      g.beginPath();
      g.moveTo(i, 0);
      g.lineTo(i + 16, 0);
      g.lineTo(i + 16 + 64, 64);
      g.lineTo(i + 64, 64);
      g.fill();
    }
    this.tex = new THREE.CanvasTexture(c);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.wrapS = this.tex.wrapT = THREE.RepeatWrapping;
    this.tex.repeat.set(0.25, 0.25);
    this.mat = new THREE.MeshStandardMaterial({ map: this.tex, roughness: 0.7, metalness: 0.2 });

    this.mesh = new THREE.InstancedMesh(this.geo, this.mat, this.defs.length);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const { R, world } = ctx.physics;
    const sg = groups(G.STATIC, G.ALL);
    this.defs.forEach((r, i) => {
      q.setFromAxisAngle(up, r.yaw);
      m.compose(new THREE.Vector3(r.x, 0, r.z), q, new THREE.Vector3(r.width, r.height, r.length));
      this.mesh.setMatrixAt(i, m);
      const desc = R.ColliderDesc.convexHull(new Float32Array(wedgePoints(r)));
      if (desc) world.createCollider(desc.setTranslation(r.x, 0, r.z).setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }).setCollisionGroups(sg).setFriction(0.9));
    });
    this.mesh.computeBoundingSphere();
    ctx.scene.add(this.mesh);
  }

  update(_dt: number): void {}

  dispose(): void {
    this.ctx.scene.remove(this.mesh);
    this.mesh.dispose();
    this.geo.dispose();
    this.mat.dispose();
    this.tex.dispose();
  }
}
