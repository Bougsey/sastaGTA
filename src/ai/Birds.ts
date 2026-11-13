import * as THREE from 'three';
import { animalModel } from '../vehicles/vehicleModels';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GameContext } from '../core/GameContext';
import { birdStep, makeBird, type Bird, type BirdThreat } from './birdLogic';

/**
 * Crows and pigeons on the overhead cables and roof ledges of the Indian cities (instanced:
 * one body mesh + one wing mesh). Birds are placed at perches near the player and scatter
 * from gunshots, running and fast cars (birdLogic). Wings flap in the render pass.
 */
const MAX = 70;
const RANGE = 70;

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3(1, 1, 1);
const _c = new THREE.Color();
const _zero = new THREE.Matrix4().makeScale(0, 0, 0);

export class Birds {
  enabled = true;
  private birds: (Bird & { active: boolean; color: number; px: number; py: number; pz: number })[] = [];
  private body: THREE.InstancedMesh;
  private wings: THREE.InstancedMesh;
  private material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, side: THREE.DoubleSide });
  private threat: BirdThreat = { noise: false, noiseX: 0, noiseZ: 0, playerX: 0, playerZ: 0, playerSpeed: 0, carX: 0, carZ: 0, carSpeed: 0 };
  private noiseT = -99;
  private placeT = 0;
  private time = 0;
  private offs: (() => void)[] = [];
  private perches: { x: number; y: number; z: number }[];

  constructor(private ctx: GameContext) {
    const india = ctx.city.india;
    // cables first (crows love wires), then ledges / awnings high enough to be out of reach
    this.perches = [...(india?.wirePoints ?? []), ...(india?.perches ?? []).filter((p) => p.y > 3.5)];
    // the Blender-made bird (assets3d/animals/bird.glb) when it has loaded, else boxes
    const model = animalModel('bird');
    const bodyGeo = model?.get('body') && model.get('wing') ? model.get('body')! : mergeGeometries([
      new THREE.BoxGeometry(0.12, 0.12, 0.3).toNonIndexed(),
      new THREE.BoxGeometry(0.08, 0.08, 0.09).translate(0, 0.05, 0.18).toNonIndexed(),
      new THREE.BoxGeometry(0.1, 0.02, 0.14).translate(0, 0, -0.2).toNonIndexed(),
    ])!.translate(0, 0.08, 0);
    // the model's painted shading (pale belly, dark head, beak and wing tips) under the instance colour
    if (model?.get('body') && model.get('wing')) this.material.vertexColors = true;
    const wingGeo = model?.get('body') && model.get('wing') ? model.get('wing')! : new THREE.PlaneGeometry(0.62, 0.16).rotateX(-Math.PI / 2).translate(0, 0.1, 0);
    const mk = (geo: THREE.BufferGeometry) => {
      const mesh = new THREE.InstancedMesh(geo, this.material, MAX);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      for (let i = 0; i < MAX; i++) { mesh.setMatrixAt(i, _zero); mesh.setColorAt(i, _c.setHex(0x333333)); }
      mesh.count = 0;
      ctx.scene.add(mesh);
      return mesh;
    };
    this.body = mk(bodyGeo);
    this.wings = mk(wingGeo);
    for (let i = 0; i < MAX; i++) this.birds.push({ ...makeBird(0, 0, 0, Math.random), active: false, color: 0x2a2a2a, px: 0, py: 0, pz: 0 });
    this.offs.push(
      ctx.bus.on('shot', (e) => { this.noiseT = ctx.time; this.threat.noiseX = e.origin.x; this.threat.noiseZ = e.origin.z; }),
      ctx.bus.on('explosion', (e) => { this.noiseT = ctx.time; this.threat.noiseX = e.position.x; this.threat.noiseZ = e.position.z; }),
    );
  }

  update(dt: number): void {
    const ctx = this.ctx;
    this.time += dt;
    const pp = ctx.player.position;
    const t = this.threat;
    t.noise = ctx.time - this.noiseT < 0.2;
    t.playerX = pp.x; t.playerZ = pp.z;
    t.playerSpeed = ctx.player.inVehicle ? 0 : ctx.player.moveSpeed;
    t.carSpeed = 0;
    for (const v of ctx.vehicles.list) {
      const sp = Math.abs(v.speed);
      if (sp > t.carSpeed && (v.currPos.x - pp.x) ** 2 + (v.currPos.z - pp.z) ** 2 < RANGE * RANGE) { t.carSpeed = sp; t.carX = v.currPos.x; t.carZ = v.currPos.z; }
    }
    for (const b of this.birds) {
      if (!b.active) continue;
      b.px = b.x; b.py = b.y; b.pz = b.z;
      if ((b.hx - pp.x) ** 2 + (b.hz - pp.z) ** 2 > (RANGE + 20) ** 2) { b.active = false; continue; }
      birdStep(b, t, dt, Math.random);
    }
    // keep the perches around the player occupied (a few at a time)
    this.placeT -= dt;
    if (this.placeT > 0 || !this.enabled || !this.perches.length) return;
    this.placeT = 0.5;
    for (let k = 0; k < 6; k++) {
      const slot = this.birds.find((b) => !b.active);
      if (!slot) return;
      const p = this.perches[Math.floor(Math.random() * this.perches.length)];
      const d2 = (p.x - pp.x) ** 2 + (p.z - pp.z) ** 2;
      if (d2 > RANGE * RANGE || d2 < 64) continue;
      // a little row of 2-4 on a wire
      const n = 2 + Math.floor(Math.random() * 3);
      const crow = Math.random() < 0.6;
      for (let j = 0; j < n; j++) {
        const s = this.birds.find((b) => !b.active);
        if (!s) return;
        Object.assign(s, makeBird(p.x + (j - n / 2) * 0.35, p.y + 0.02, p.z + (Math.random() - 0.5) * 0.1, Math.random));
        s.active = true;
        s.px = s.x; s.py = s.y; s.pz = s.z;
        s.color = crow ? 0x1c1c1e : [0x8a8f98, 0x7a808a, 0x9a9590][j % 3];
      }
    }
  }

  render(alpha: number): void {
    let n = 0;
    const cam = this.ctx.camera.position;
    for (const b of this.birds) {
      if (!b.active || b.mode === 'gone' || !this.enabled) continue;
      const x = b.px + (b.x - b.px) * alpha, y = b.py + (b.y - b.py) * alpha, z = b.pz + (b.z - b.pz) * alpha;
      if ((x - cam.x) ** 2 + (z - cam.z) ** 2 > RANGE * RANGE) continue;
      const flying = b.mode === 'flying';
      const peck = flying ? 0 : Math.max(0, Math.sin(this.time * 2 + b.hx)) * 0.4;
      _q.setFromEuler(_e.set(flying ? -0.2 : peck * 0.6, b.yaw, 0, 'YXZ'));
      _m.compose(_p.set(x, y, z), _q, _s.set(1, 1, 1));
      this.body.setMatrixAt(n, _m);
      this.body.setColorAt(n, _c.setHex(b.color));
      // wings: folded (narrow) when perched, flapping when flying
      const flap = flying ? Math.sin(this.time * 22 + b.hx * 3) : 0;
      _q.setFromEuler(_e.set(flying ? -0.2 : 0, b.yaw, 0, 'YXZ'));
      _m.compose(_p.set(x, y + flap * 0.06, z), _q, _s.set(flying ? 0.3 + 0.7 * Math.abs(flap) : 0.35, 1, 1));
      this.wings.setMatrixAt(n, _m);
      this.wings.setColorAt(n, _c.setHex(b.color));
      n++;
    }
    for (const m of [this.body, this.wings]) {
      m.count = n;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }

  dispose(): void {
    for (const o of this.offs) o();
    for (const m of [this.body, this.wings]) {
      this.ctx.scene.remove(m);
      m.geometry.dispose();
      m.dispose();
    }
    this.material.dispose();
  }
}
