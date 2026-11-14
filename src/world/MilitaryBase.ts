import * as THREE from 'three';
import type { GameContext } from '../core/GameContext';
import { G, groups } from '../core/Physics';
import type { Vehicle } from '../vehicles/Vehicle';
import { noteSighting } from '../ai/wanted';
import { WEAPONS } from '../combat/weapons/configs';
import { addAmmo } from '../combat/weapons/WeaponState';
import { addArmor } from '../combat/armorLogic';
import { BASE_NAME, distToBase, forceWanted, inRestrictedZone, militaryBaseLayout, RESTRICTED_STARS, soldierTarget, type MilitaryBase as BaseLayout } from './militaryBaseLogic';

const OLIVE = 0x4b5a32;
const FENCE_H = 3.2;
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

/**
 * Fort Redstone (only in cities whose theme has `landmarks.militaryBase`): a fenced army
 * compound on the east grass strip with a gate and barrier, guard towers, hangars,
 * barracks, parked tanks (static) and olive trucks + a helicopter (drivable). Entering the
 * fence is an instant 4-star wanted level and the soldiers engage. The secret: a weapon
 * crate at the back of the north hangar.
 */
export class MilitaryBase {
  readonly layout: BaseLayout;
  /** soldiers have been alerted (until the wanted level is gone) */
  alert = false;
  private trespassing = false;
  private group = new THREE.Group();
  private disposables: { dispose(): void }[] = [];
  private barrier: THREE.Mesh;
  private barrierLift = 0;
  private crateMesh: THREE.Mesh;
  private crateTaken = false;
  private postPed: number[];
  private timer = 0;
  private parked: { v: Vehicle | null; id: string; x: number; z: number; yaw: number }[] = [];

  constructor(private ctx: GameContext) {
    const B = (this.layout = militaryBaseLayout(ctx.layout));
    this.postPed = B.posts.map(() => -1);
    const { R, world } = ctx.physics;
    const sg = groups(G.STATIC, G.ALL);
    const box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0); // base at y = 0
    const mat = (color: number, extra: THREE.MeshStandardMaterialParameters = {}) => {
      const m = new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...extra });
      this.disposables.push(m);
      return m;
    };
    const olive = mat(OLIVE, { roughness: 0.75 });
    const concrete = mat(0x9a968c);
    const metal = mat(0x6d7268, { metalness: 0.5, roughness: 0.5 });
    const dark = mat(0x2a2c28);
    this.disposables.push(box);
    const solid = (x: number, z: number, w: number, d: number, h: number, y = 0) =>
      world.createCollider(R.ColliderDesc.cuboid(w / 2, h / 2, d / 2).setTranslation(x, y + h / 2, z).setCollisionGroups(sg));
    const block = (m: THREE.Material, x: number, y: number, z: number, w: number, h: number, d: number, yaw = 0, collide = true) => {
      const mesh = new THREE.Mesh(box, m);
      mesh.position.set(x, y, z);
      mesh.scale.set(w, h, d);
      mesh.rotation.y = yaw;
      mesh.castShadow = mesh.receiveShadow = true;
      this.group.add(mesh);
      if (collide) {
        const c = world.createCollider(R.ColliderDesc.cuboid(w / 2, h / 2, d / 2).setTranslation(x, y + h / 2, z).setCollisionGroups(sg));
        c.setRotation(_q.setFromAxisAngle(UP, yaw));
      }
      return mesh;
    };

    // ground: a concrete apron over the whole compound
    const apronGeo = new THREE.PlaneGeometry(B.maxX - B.minX, B.maxZ - B.minZ).rotateX(-Math.PI / 2);
    const apronMat = mat(0x6e6c66, { polygonOffset: true, polygonOffsetFactor: -1 });
    const apron = new THREE.Mesh(apronGeo, apronMat);
    apron.position.set((B.minX + B.maxX) / 2, 0.01, (B.minZ + B.maxZ) / 2);
    apron.receiveShadow = true;
    this.group.add(apron);
    this.disposables.push(apronGeo);

    // fence: instanced posts + translucent mesh panels, colliders per side (gap at the gate)
    const sides: [number, number, number, number][] = [];
    const g = B.gate;
    sides.push([B.minX, B.minZ, B.maxX, B.minZ], [B.maxX, B.minZ, B.maxX, B.maxZ], [B.minX, B.maxZ, B.maxX, B.maxZ]);
    sides.push([B.minX, B.minZ, B.minX, g.z - g.halfW], [B.minX, g.z + g.halfW, B.minX, B.maxZ]);
    const posts: THREE.Matrix4[] = [];
    const panelMat = mat(0xb8bcb4, { transparent: true, opacity: 0.32, side: THREE.DoubleSide, depthWrite: false, metalness: 0.4 });
    const panelGeo = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
    this.disposables.push(panelGeo);
    for (const [x0, z0, x1, z1] of sides) {
      const len = Math.hypot(x1 - x0, z1 - z0);
      const n = Math.max(1, Math.round(len / 3));
      for (let k = 0; k <= n; k++) posts.push(new THREE.Matrix4().compose(_p.set(x0 + ((x1 - x0) * k) / n, 0, z0 + ((z1 - z0) * k) / n), _q.identity(), _s.set(0.12, FENCE_H + 0.3, 0.12)));
      const yaw = Math.atan2(x1 - x0, z1 - z0) + Math.PI / 2;
      const panel = new THREE.Mesh(panelGeo, panelMat);
      panel.position.set((x0 + x1) / 2, 0, (z0 + z1) / 2);
      panel.scale.set(len, FENCE_H, 1);
      panel.rotation.y = yaw;
      this.group.add(panel);
      // barbed wire on top
      block(dark, (x0 + x1) / 2, FENCE_H + 0.2, (z0 + z1) / 2, x0 === x1 ? 0.06 : len, 0.06, x0 === x1 ? len : 0.06, 0, false);
      world.createCollider(R.ColliderDesc.cuboid(x0 === x1 ? 0.1 : len / 2, FENCE_H / 2, x0 === x1 ? len / 2 : 0.1).setTranslation((x0 + x1) / 2, FENCE_H / 2, (z0 + z1) / 2).setCollisionGroups(sg));
    }
    const postMesh = new THREE.InstancedMesh(box, metal, posts.length);
    posts.forEach((m, i) => postMesh.setMatrixAt(i, m));
    postMesh.castShadow = true;
    this.group.add(postMesh);

    // gate: two guard booths, a striped barrier arm (no collider: crash through it if you dare)
    block(concrete, g.x + 2, 0, g.z - g.halfW - 2, 2.6, 2.8, 2.6);
    block(concrete, g.x + 2, 0, g.z + g.halfW + 2, 2.6, 2.8, 2.6);
    block(dark, g.x + 2, 2.8, g.z - g.halfW - 2, 3, 0.25, 3, 0, false);
    block(dark, g.x + 2, 2.8, g.z + g.halfW + 2, 3, 0.25, 3, 0, false);
    const armTex = stripeTexture();
    const armMat = new THREE.MeshStandardMaterial({ map: armTex, roughness: 0.6 });
    const armGeo = new THREE.BoxGeometry(0.16, 0.16, g.halfW * 2).translate(0, 0, g.halfW);
    this.disposables.push(armTex, armMat, armGeo);
    this.barrier = new THREE.Mesh(armGeo, armMat);
    this.barrier.position.set(g.x - 0.6, 1.05, g.z - g.halfW);
    this.group.add(this.barrier);
    // warning sign outside the gate
    const signTex = signTexture();
    const signMat = new THREE.MeshBasicMaterial({ map: signTex, toneMapped: false });
    const signGeo = new THREE.PlaneGeometry(4.4, 2.2);
    this.disposables.push(signTex, signMat, signGeo);
    const sign = new THREE.Mesh(signGeo, signMat);
    sign.position.set(g.x - 4, 2.4, g.z - g.halfW - 4.5);
    sign.rotation.y = -Math.PI / 2;
    this.group.add(sign);
    block(metal, g.x - 3.95, 0, g.z - g.halfW - 5.6, 0.12, 1.4, 0.12, 0, false);
    block(metal, g.x - 3.95, 0, g.z - g.halfW - 3.4, 0.12, 1.4, 0.12, 0, false);

    // guard towers: four legs, a platform with a low wall and a roof
    for (const t of B.towers) {
      for (const [dx, dz] of [[-1.3, -1.3], [1.3, -1.3], [-1.3, 1.3], [1.3, 1.3]]) block(olive, t.x + dx, 0, t.z + dz, 0.3, 7, 0.3);
      block(concrete, t.x, 7, t.z, 3.6, 0.3, 3.6);
      block(olive, t.x, 7.3, t.z - 1.7, 3.6, 1.1, 0.15, 0, false);
      block(olive, t.x, 7.3, t.z + 1.7, 3.6, 1.1, 0.15, 0, false);
      block(olive, t.x - 1.7, 7.3, t.z, 0.15, 1.1, 3.6, 0, false);
      block(olive, t.x + 1.7, 7.3, t.z, 0.15, 1.1, 3.6, 0, false);
      block(dark, t.x, 9.4, t.z, 4.2, 0.2, 4.2, 0, false);
      for (const [dx, dz] of [[-1.6, -1.6], [1.6, 1.6]]) block(olive, t.x + dx, 8.4, t.z + dz, 0.12, 1, 0.12, 0, false);
    }

    // hangars: half-cylinder shells (axis along x), open to the west, closed at the back
    for (const hg of B.hangars) {
      const r = hg.d / 2;
      const shellGeo = new THREE.CylinderGeometry(r, r, hg.w, 20, 1, true, 0, Math.PI).rotateZ(Math.PI / 2);
      const shellMat = mat(0x56604a, { side: THREE.DoubleSide, metalness: 0.3, roughness: 0.6 });
      const shell = new THREE.Mesh(shellGeo, shellMat);
      shell.position.set(hg.x, 0, hg.z);
      shell.castShadow = shell.receiveShadow = true;
      this.group.add(shell);
      const backGeo = new THREE.CircleGeometry(r, 20, 0, Math.PI).rotateY(Math.PI / 2);
      const back = new THREE.Mesh(backGeo, shellMat);
      back.position.set(hg.x + hg.w / 2, 0, hg.z);
      this.group.add(back);
      this.disposables.push(shellGeo, backGeo);
      // colliders: side walls, back wall, roof slab
      solid(hg.x, hg.z - r * 0.9, hg.w, 0.4, r * 0.75);
      solid(hg.x, hg.z + r * 0.9, hg.w, 0.4, r * 0.75);
      solid(hg.x + hg.w / 2, hg.z, 0.4, hg.d, r);
      solid(hg.x, hg.z, hg.w, hg.d * 0.7, 0.4, r * 0.88);
      ctx.peds.obstacles.push({ x: hg.x, z: hg.z - r * 0.9, w: hg.w, d: 0.6 }, { x: hg.x, z: hg.z + r * 0.9, w: hg.w, d: 0.6 });
    }
    // barracks: long low blocks with a roof and doors facing the yard
    for (const b of B.barracks) {
      block(mat(0xa59a7e), b.x, 0, b.z, b.w, b.h, b.d);
      block(dark, b.x, b.h, b.z, b.w + 0.6, 0.25, b.d + 0.6, 0, false);
      for (const dz of [-b.d / 4, b.d / 4]) block(dark, b.x + b.w / 2 + 0.03, 0, b.z + dz, 0.08, 2.2, 1.2, 0, false);
      ctx.peds.obstacles.push({ x: b.x, z: b.z, w: b.w, d: b.d });
    }
    // tanks (static): hull, tracks, turret, barrel
    for (const t of B.tanks) {
      const root = new THREE.Group();
      root.position.set(t.x, 0, t.z);
      root.rotation.y = t.yaw;
      const part = (m: THREE.Material, x: number, y: number, z: number, w: number, h: number, d: number) => {
        const mesh = new THREE.Mesh(box, m);
        mesh.position.set(x, y, z);
        mesh.scale.set(w, h, d);
        mesh.castShadow = mesh.receiveShadow = true;
        root.add(mesh);
      };
      part(dark, -1.5, 0, 0, 0.8, 1.0, 6.6);
      part(dark, 1.5, 0, 0, 0.8, 1.0, 6.6);
      part(olive, 0, 0.55, 0, 2.6, 0.9, 6.2);
      part(olive, 0, 1.45, -0.3, 2.2, 0.8, 2.8);
      part(olive, 0, 1.75, 2.6, 0.22, 0.22, 3.4);
      void root;
      void part;
      // the tanks are real: steal one (kept topped up in update() like the trucks)
      this.parked.push({ v: null, id: 'tank', ...t });
    }
    // helipad (painted circle) + drivable olive vehicles kept topped up in update()
    const padGeo = new THREE.CircleGeometry(6, 32).rotateX(-Math.PI / 2);
    const padMat = mat(0x3a3d38, { polygonOffset: true, polygonOffsetFactor: -2 });
    const pad = new THREE.Mesh(padGeo, padMat);
    pad.position.set(B.heliPad.x, 0.02, B.heliPad.z);
    this.group.add(pad);
    this.disposables.push(padGeo);
    this.parked.push({ v: null, id: 'heli', ...B.heliPad });
    for (const t of B.trucks) this.parked.push({ v: null, id: 'truck', ...t });

    // the secret crate
    const crateMat = mat(0x5a6a38, { emissive: 0x1a2200 });
    this.crateMesh = block(crateMat, B.crate.x, 0, B.crate.z, 1.6, 0.9, 1.0, 0.3, false);
    block(mat(0xd8c050), B.crate.x, 0.9, B.crate.z, 1.0, 0.02, 0.5, 0.3, false);

    ctx.scene.add(this.group);
    (ctx.landmarkBlips ??= []).push({ x: B.blipX, z: B.blipZ, color: '#8fae5a', label: BASE_NAME.toUpperCase() });
    this.paintMap();
  }

  /** Outline the compound on the pre-rendered city map (minimap + full map). */
  private paintMap(): void {
    const c = this.ctx.hud.cityMap;
    const g = c.getContext('2d');
    if (!g) return;
    const B = this.layout;
    const ox = this.ctx.layout.half + 70; // HUD's map margin (see HUD.renderMapImage)
    g.fillStyle = '#4a5238';
    g.fillRect(ox + B.minX, ox + B.minZ, B.maxX - B.minX, B.maxZ - B.minZ);
    g.strokeStyle = '#c9d18f';
    g.lineWidth = 1.5;
    g.strokeRect(ox + B.minX, ox + B.minZ, B.maxX - B.minX, B.maxZ - B.minZ);
    g.fillStyle = '#6c7356';
    for (const h of [...B.hangars, ...B.barracks]) g.fillRect(ox + h.x - h.w / 2, ox + h.z - h.d / 2, h.w, h.d);
  }

  /** Fixed step: trespassing, alert, guards, parked vehicles, the crate. */
  update(dt: number): void {
    const ctx = this.ctx;
    const B = this.layout;
    const pl = ctx.player;
    const veh = pl.inVehicle ? pl.vehicle : null;
    const pos = veh ? veh.position : pl.position;
    const inside = !ctx.interiors.inside && pl.mode !== 'dead' && inRestrictedZone(B, pos.x, pos.y, pos.z);
    if (inside && !ctx.debug.noPolice) {
      if (!this.trespassing) ctx.hud.toast(`RESTRICTED AREA: ${BASE_NAME}`, 'warn');
      if (forceWanted(ctx.wanted, RESTRICTED_STARS)) ctx.bus.emit('wantedChanged', { stars: ctx.wanted.stars });
      noteSighting(ctx.wanted, pos.x, pos.z);
      this.alert = true;
    }
    this.trespassing = inside;
    if (ctx.wanted.stars === 0) this.alert = false;
    if (this.alert) ctx.peds.alertSoldiers(pos.x, pos.z, 140);

    // barrier lifts for anything driving up to the gate (cosmetic)
    const gd = Math.hypot(pos.x - B.gate.x, pos.z - B.gate.z);
    const want = veh && gd < 14 ? 1 : 0;
    this.barrierLift += (want - this.barrierLift) * Math.min(1, dt * 3);

    // the crate: walk up to it (on foot) to loot it
    if (!this.crateTaken && !veh && Math.hypot(pl.position.x - B.crate.x, pl.position.z - B.crate.z) < 1.6 && pl.mode === 'onFoot') this.lootCrate();

    this.timer -= dt;
    if (this.timer > 0) return;
    this.timer = 1;
    const dist = distToBase(B, pl.position.x, pl.position.z);
    // guards: one per post while you're in the area; replacements only while you're not watching up close
    const target = soldierTarget(dist, this.alert, B.posts.length);
    let alive = 0;
    for (let k = 0; k < this.postPed.length; k++) {
      const i = this.postPed[k];
      const p = i >= 0 ? ctx.peds.peds[i] : null;
      if (!p || !p.active || p.role !== 'soldier' || p.state === 'dead') this.postPed[k] = -1;
      else alive++;
    }
    for (let k = 0; k < this.postPed.length && alive < Math.min(target, B.posts.length); k++) {
      if (this.postPed[k] >= 0) continue;
      const post = B.posts[k];
      if (Math.hypot(pl.position.x - post.x, pl.position.z - post.z) < 45) continue;
      const i = ctx.peds.spawnSoldier(post.x, post.z, post.yaw);
      if (i < 0) break;
      this.postPed[k] = i;
      alive++;
    }
    // on alert, reinforcements pour out of the barracks
    if (this.alert && ctx.peds.soldierCount < target) {
      const b = B.barracks[Math.floor(Math.random() * B.barracks.length)];
      const x = b.x + b.w / 2 + 1.5, z = b.z + (Math.random() - 0.5) * b.d * 0.6;
      if (Math.hypot(pl.position.x - x, pl.position.z - z) > 20) {
        const i = ctx.peds.spawnSoldier(x, z, Math.PI / 2);
        if (i >= 0) ctx.peds.alertSoldiers(x, z, 2);
      }
    }
    // parked trucks + the helicopter: replace when gone and you're away
    for (const s of this.parked) {
      const v = s.v;
      if (v && !v.exploded && ctx.vehicles.list.includes(v)) continue;
      s.v = null;
      if (dist < 80 || dist > 400) continue;
      if (ctx.vehicles.list.some((o) => Math.hypot(o.position.x - s.x, o.position.z - s.z) < 5)) continue;
      s.v = ctx.vehicles.spawn(s.id, s.x, s.z, s.yaw, OLIVE);
    }
  }

  private lootCrate(): void {
    const ctx = this.ctx;
    this.crateTaken = true;
    this.crateMesh.scale.y = 0.35; // lid off, contents gone
    const c = ctx.combat;
    if (!c.owned.smg) {
      c.owned.smg = true;
      c.states.smg.mag = WEAPONS.smg.magSize;
    }
    if (!c.owned.rpg) {
      c.owned.rpg = true;
      c.states.rpg.mag = 1;
    }
    for (const id of ['rifle', 'smg', 'rpg'] as const) addAmmo(c.states[id], WEAPONS[id], WEAPONS[id].maxReserve);
    ctx.player.armor = addArmor(ctx.player.armor, 100);
    ctx.audio.pickup('ammo');
    ctx.hud.toast('Secret found: an army weapons crate (SMG, bazooka, ammo, armour)', 'info');
    ctx.bus.emit('xp', { amount: 250, label: 'Army crate' });
  }

  /** Render: the barrier arm. */
  render(_dt: number): void {
    this.barrier.rotation.x = -this.barrierLift * 1.35;
  }

  /** Debug: stand outside the gate, facing it. Fixed step only. */
  debugGoto(): void {
    const g = this.layout.gate;
    const x = g.x - 14, z = g.z;
    const pv = this.ctx.player.inVehicle ? this.ctx.player.vehicle : null;
    if (pv) pv.placeAt(x, 1.2, z, Math.PI / 2);
    else {
      this.ctx.interiors.reset();
      this.ctx.player.teleport(x, z);
      this.ctx.player.yaw = Math.PI / 2;
      this.ctx.cameraRig.yaw = Math.PI / 2;
    }
  }

  dispose(): void {
    this.ctx.scene.remove(this.group);
    for (const d of this.disposables) d.dispose();
  }
}

function stripeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 8;
  const g = c.getContext('2d')!;
  for (let i = 0; i < 8; i++) {
    g.fillStyle = i % 2 ? '#f2f2f2' : '#d22a22';
    g.fillRect(i * 16, 0, 16, 8);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function signTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f2efe6';
  g.fillRect(0, 0, 512, 256);
  g.fillStyle = '#b3241c';
  g.fillRect(0, 0, 512, 70);
  g.fillStyle = '#fff';
  g.font = 'bold 44px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('RESTRICTED AREA', 256, 36);
  g.fillStyle = '#1b1d22';
  g.font = 'bold 46px Georgia, serif';
  g.fillText(BASE_NAME.toUpperCase(), 256, 120);
  g.font = '600 26px system-ui, sans-serif';
  g.fillText('NO TRESPASSING • USE OF DEADLY FORCE', 256, 180);
  g.fillText('AUTHORIZED PERSONNEL ONLY', 256, 220);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
