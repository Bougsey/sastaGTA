import * as THREE from 'three';
import type { GameContext } from '../core/GameContext';
import { G, groups } from '../core/Physics';
import type { DoorInfo } from './City';
import type { Interaction } from '../character/Player';
import { WEAPONS, WEAPON_ORDER } from '../combat/weapons/configs';
import { addAmmo, buyPrice } from '../combat/weapons/WeaponState';

type RoomId = 'shop' | 'safehouse';

interface Room {
  id: RoomId;
  origin: THREE.Vector3;
  spawn: THREE.Vector3;
  spots: { pos: THREE.Vector3; action: 'exit' | 'ammo' | 'save' | 'heal' | 'buyShotgun'; label: string }[];
}

const ROOM_Y = -80;
const W = 14, D = 10, H = 4;

/**
 * Enterable interiors. Rooms live far below the city and the player is teleported
 * behind a fade. Inside, police lose sight of you, so it doubles as a hideout.
 */
export class Interiors {
  inside: Room | null = null;
  private rooms: Record<RoomId, Room>;
  private group = new THREE.Group();
  private light: THREE.PointLight;
  private pending: { kind: 'enter'; door: DoorInfo } | { kind: 'exit' } | null = null;
  private pendingTimer = 0;
  private returnDoor: DoorInfo | null = null;
  private disposables: { dispose(): void }[] = [];
  onSave: (() => boolean) | null = null;

  constructor(private ctx: GameContext) {
    this.rooms = {
      shop: this.buildRoom('shop', new THREE.Vector3(0, ROOM_Y, 0)),
      safehouse: this.buildRoom('safehouse', new THREE.Vector3(60, ROOM_Y, 0)),
    };
    this.light = new THREE.PointLight(0xffe0b0, 0, 22, 1.2);
    ctx.scene.add(this.group, this.light);
  }

  private buildRoom(id: RoomId, o: THREE.Vector3): Room {
    const { R, world } = this.ctx.physics;
    const sg = groups(G.STATIC, G.ALL);
    const box = new THREE.BoxGeometry(1, 1, 1);
    const floorMat = new THREE.MeshStandardMaterial({ color: id === 'shop' ? 0xd8d4c8 : 0x8a6a4a, roughness: 0.7 });
    const wallMat = new THREE.MeshStandardMaterial({ color: id === 'shop' ? 0xeae6dc : 0x6a7a6e, roughness: 0.9, side: THREE.DoubleSide });
    const propMat = new THREE.MeshStandardMaterial({ color: id === 'shop' ? 0x3a6ea5 : 0x5a3a2a, roughness: 0.6 });
    const glowMat = new THREE.MeshBasicMaterial({ color: 0x66ffcc, toneMapped: false });
    this.disposables.push(box, floorMat, wallMat, propMat, glowMat);
    const add = (mat: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number, collide = true) => {
      const m = new THREE.Mesh(box, mat);
      m.position.set(o.x + x, o.y + y, o.z + z);
      m.scale.set(sx, sy, sz);
      m.receiveShadow = true;
      this.group.add(m);
      if (collide) world.createCollider(R.ColliderDesc.cuboid(sx / 2, sy / 2, sz / 2).setTranslation(o.x + x, o.y + y, o.z + z).setCollisionGroups(sg));
      return m;
    };
    add(floorMat, 0, -0.25, 0, W, 0.5, D);
    add(wallMat, 0, H + 0.25, 0, W, 0.5, D);
    add(wallMat, 0, H / 2, -D / 2 - 0.25, W, H, 0.5);
    add(wallMat, 0, H / 2, D / 2 + 0.25, W, H, 0.5);
    add(wallMat, -W / 2 - 0.25, H / 2, 0, 0.5, H, D);
    add(wallMat, W / 2 + 0.25, H / 2, 0, 0.5, H, D);
    // exit door (south wall, glowing frame)
    add(new THREE.MeshStandardMaterial({ color: 0x2a2018 }), 0, 1.3, D / 2 - 0.02, 1.8, 2.6, 0.1, false);
    add(glowMat, 0, 2.7, D / 2 - 0.05, 2.0, 0.08, 0.06, false);
    const spots: Room['spots'] = [{ pos: new THREE.Vector3(o.x, o.y, o.z + D / 2 - 1.2), action: 'exit', label: 'Leave' }];
    if (id === 'shop') {
      for (let k = -1; k <= 1; k++) add(propMat, k * 4, 0.9, -1.5, 3, 1.8, 0.8);
      add(new THREE.MeshStandardMaterial({ color: 0x7a5a3a }), 4.5, 0.55, 3, 3, 1.1, 1);
      const crate = add(new THREE.MeshStandardMaterial({ color: 0x4a5a2a, emissive: 0x223300 }), -5, 0.45, 3, 1.2, 0.9, 0.8);
      void crate;
      add(glowMat, -5, 1.0, 3, 0.6, 0.04, 0.4, false);
      spots.push({ pos: new THREE.Vector3(o.x - 5, o.y, o.z + 2), action: 'ammo', label: 'Refill ammo' });
      // gun rack on the back wall, behind the shelves
      add(new THREE.MeshStandardMaterial({ color: 0x3a2a1e }), -5.4, 1.5, -D / 2 + 0.12, 1.8, 1.2, 0.2);
      add(new THREE.MeshStandardMaterial({ color: 0x1c1c1e, metalness: 0.7, roughness: 0.35 }), -5.4, 1.55, -D / 2 + 0.26, 1.3, 0.08, 0.06, false);
      add(glowMat, -5.4, 2.2, -D / 2 + 0.24, 1.6, 0.04, 0.04, false);
      spots.push({ pos: new THREE.Vector3(o.x - 5.4, o.y, o.z - D / 2 + 1.2), action: 'buyShotgun', label: `Buy ${WEAPONS.shotgun.name} ($${WEAPONS.shotgun.price})` });
    } else {
      add(new THREE.MeshStandardMaterial({ color: 0xc8c0b0 }), -4.5, 0.35, -2.5, 2.2, 0.7, 3.2);
      add(propMat, -4.5, 0.75, -3.9, 2.2, 0.8, 0.3);
      add(propMat, 3.5, 0.4, -2, 2.5, 0.8, 1.4);
      add(new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xaa2222, emissiveIntensity: 0.6 }), 5.8, 1.2, 1, 0.3, 0.5, 0.6, false);
      spots.push({ pos: new THREE.Vector3(o.x - 4.5, o.y, o.z - 0.6), action: 'save', label: 'Sleep (save game)' });
      spots.push({ pos: new THREE.Vector3(o.x + 5.3, o.y, o.z + 1), action: 'heal', label: 'Use first-aid kit' });
    }
    return { id, origin: o, spawn: new THREE.Vector3(o.x, o.y, o.z + D / 2 - 1.8), spots };
  }

  /** Begin the fade + teleport into the interior behind a door. */
  enter(door: DoorInfo): void {
    if (this.pending) return;
    this.pending = { kind: 'enter', door };
    this.pendingTimer = 0.35;
    this.ctx.hud.fade(0.35, 0.4);
    this.ctx.audio.door(door.position);
  }

  act(action: 'exit' | 'ammo' | 'save' | 'heal' | 'buyShotgun'): void {
    const ctx = this.ctx;
    if (action === 'exit') {
      if (this.pending) return;
      this.pending = { kind: 'exit' };
      this.pendingTimer = 0.35;
      ctx.hud.fade(0.35, 0.4);
      ctx.audio.door(ctx.player.position);
    } else if (action === 'ammo') {
      for (const id of WEAPON_ORDER) if (ctx.combat.owned[id]) addAmmo(ctx.combat.states[id], WEAPONS[id], 999);
      ctx.hud.toast('Ammo refilled', 'info');
      ctx.audio.reload();
    } else if (action === 'buyShotgun') {
      const left = buyPrice(ctx.player.money, WEAPONS.shotgun.price, ctx.combat.owned.shotgun);
      if (ctx.combat.owned.shotgun) ctx.hud.toast('You already own one. Ammo is on the shelf.', 'info');
      else if (left < 0) ctx.hud.toast(`Not enough cash ($${WEAPONS.shotgun.price})`, 'warn');
      else {
        ctx.player.money = left;
        ctx.combat.owned.shotgun = true;
        ctx.combat.states.shotgun.mag = WEAPONS.shotgun.magSize;
        addAmmo(ctx.combat.states.shotgun, WEAPONS.shotgun, 24);
        ctx.combat.switchTo('shotgun');
        ctx.hud.toast(`Bought the ${WEAPONS.shotgun.name}. Press 3 to equip it.`, 'info');
        ctx.audio.reload();
      }
    } else if (action === 'heal') {
      ctx.player.health = ctx.player.maxHealth;
      ctx.hud.toast('Health restored', 'info');
    } else if (action === 'save') {
      const ok = this.onSave?.() ?? false;
      ctx.hud.toast(ok ? 'Game saved' : 'Could not save (storage unavailable)', ok ? 'info' : 'warn');
    }
  }

  interactionAt(pos: THREE.Vector3): Interaction {
    if (!this.inside) return null;
    for (const s of this.inside.spots) {
      if (Math.hypot(s.pos.x - pos.x, s.pos.z - pos.z) < 1.6) return { kind: 'interior', action: s.action, label: s.label };
    }
    return null;
  }

  /** Fixed step: perform the teleport once the screen is black. */
  update(dt: number): void {
    if (!this.pending) return;
    this.pendingTimer -= dt;
    if (this.pendingTimer > 0) return;
    const ctx = this.ctx;
    const p = this.pending;
    this.pending = null;
    if (p.kind === 'enter') {
      const room = this.rooms[p.door.interior];
      this.inside = room;
      this.returnDoor = p.door;
      ctx.player.teleport(room.spawn.x, room.spawn.z, room.spawn.y);
      ctx.player.yaw = Math.PI;
      ctx.cameraRig.yaw = Math.PI;
      ctx.cameraRig.pitch = -0.1;
      this.light.position.set(room.origin.x, room.origin.y + H - 0.6, room.origin.z);
      this.light.intensity = 40;
      ctx.hud.toast(room.id === 'shop' ? 'Corner Store' : 'Safehouse', 'district');
    } else {
      const d = this.returnDoor;
      this.inside = null;
      this.light.intensity = 0;
      if (d) {
        const x = d.position.x + d.normal.x * 1.2, z = d.position.z + d.normal.z * 1.2;
        ctx.player.teleport(x, z, d.position.y);
        const yaw = Math.atan2(d.normal.x, d.normal.z);
        ctx.player.yaw = yaw;
        ctx.cameraRig.yaw = yaw;
      }
    }
  }

  /** Force-leave (e.g., on respawn or load). */
  reset(): void {
    this.inside = null;
    this.pending = null;
    this.light.intensity = 0;
  }

  dispose(): void {
    this.ctx.scene.remove(this.group, this.light);
    for (const d of this.disposables) d.dispose();
  }
}
