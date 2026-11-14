import * as THREE from 'three';
import type { GameContext } from '../core/GameContext';
import { G, groups } from '../core/Physics';
import type { DoorInfo } from './City';
import type { Interaction } from '../character/Player';
import { WEAPONS, WEAPON_ORDER } from '../combat/weapons/configs';
import { addAmmo, buyPrice } from '../combat/weapons/WeaponState';
import { CharacterModel, makeGun, type Appearance } from '../character/CharacterRig';
import { GUN_SHOP_NAME } from '../shop/gunShopLogic';
import type { WorshipKind } from './india/buildingGen';

export type RoomId = 'shop' | 'safehouse' | 'gunshop' | WorshipKind | 'club' | 'pub';
export type InteriorAction = 'exit' | 'ammo' | 'save' | 'heal' | 'buyShotgun' | 'gunCounter' | 'worship' | 'bar' | 'dance' | 'fridge' | 'locker' | 'wardrobe' | 'tv' | 'dj' | 'vip' | 'arm';

export interface Room {
  id: RoomId;
  origin: THREE.Vector3;
  spawn: THREE.Vector3;
  spots: { pos: THREE.Vector3; action: InteriorAction; label: string }[];
  /** ceiling height (default H) and the name shown on entry */
  h?: number;
  name?: string;
}

const ROOM_Y = -80;
const FRIDGE = ['Cold pizza. Breakfast of champions.', 'Leftover biryani. Even better the next day.', 'A sandwich and a cold drink. Back in business.', 'Instant noodles, 2 minutes, as promised.'];
const TV = [
  'Weather: clear skies tonight, rain likely by the weekend.',
  'Sports: the city team wins a thriller in the final over.',
  'Breaking: police say the recent car thefts are "definitely not connected".',
  'Ad: Sasta Insurance. When your car explodes, we look the other way.',
  'Cooking show: today, how to burn toast like a professional.',
  'Late-night movie: a man in a car drives very fast for two hours.',
];
const pickLine = (a: string[]) => a[Math.floor(Math.random() * a.length)];
const W = 14, D = 10, H = 4;

/**
 * Enterable interiors. Rooms live far below the city and the player is teleported
 * behind a fade. Inside, police lose sight of you, so it doubles as a hideout.
 */
export class Interiors {
  inside: Room | null = null;
  private rooms: Partial<Record<RoomId, Room>>;
  private clerk: CharacterModel | null = null;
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
    // the gun store only exists in cities that have one (see world/GunShop)
    if (ctx.theme.landmarks.gunShop) this.rooms.gunshop = this.buildRoom('gunshop', new THREE.Vector3(120, ROOM_Y, 0));
    this.light = new THREE.PointLight(0xffe0b0, 0, 22, 1.2);
    ctx.scene.add(this.group, this.light);
  }

  /** Rooms built by other systems (world/Worship halls). */
  addRoom(room: Room): void {
    this.rooms[room.id] = room;
  }

  room(id: RoomId): Room | undefined {
    return this.rooms[id];
  }

  private buildRoom(id: RoomId, o: THREE.Vector3): Room {
    const { R, world } = this.ctx.physics;
    const sg = groups(G.STATIC, G.ALL);
    const box = new THREE.BoxGeometry(1, 1, 1);
    const floorMat = new THREE.MeshStandardMaterial({ color: id === 'shop' ? 0xd8d4c8 : id === 'gunshop' ? 0x3a3530 : 0x8a6a4a, roughness: 0.7 });
    const wallMat = new THREE.MeshStandardMaterial({ color: id === 'shop' ? 0xeae6dc : id === 'gunshop' ? 0x6b5a48 : 0x6a7a6e, roughness: 0.9, side: THREE.DoubleSide });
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
    } else if (id === 'gunshop') {
      this.buildGunShop(o, add, spots);
    } else {
      add(new THREE.MeshStandardMaterial({ color: 0xc8c0b0 }), -4.5, 0.35, -2.5, 2.2, 0.7, 3.2);
      add(propMat, -4.5, 0.75, -3.9, 2.2, 0.8, 0.3);
      add(propMat, -1.6, 0.4, -4.1, 2.5, 0.8, 1.2); // desk
      add(new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xaa2222, emissiveIntensity: 0.6 }), 5.8, 1.2, 1, 0.3, 0.5, 0.6, false);
      spots.push({ pos: new THREE.Vector3(o.x - 4.5, o.y, o.z - 0.6), action: 'save', label: 'Sleep till morning (save game)' });
      spots.push({ pos: new THREE.Vector3(o.x + 5.3, o.y, o.z + 1), action: 'heal', label: 'Use first-aid kit' });
      // a proper home: pillows, a rug, sofa facing a TV, fridge, weapon locker, wardrobe, plants, a lamp
      const M = (color: number, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) => {
        const m = new THREE.MeshStandardMaterial({ color, roughness: 0.75, ...extra });
        this.disposables.push(m);
        return m;
      };
      add(M(0xf2efe8), -4.5, 0.78, -3.55, 1.8, 0.16, 0.5, false); // pillow
      add(M(0x3d5a80), -4.5, 0.72, -1.7, 2.24, 0.06, 1.6, false); // blanket
      add(M(0x7a3b2e), 4.0, 0.01, 0.8, 3.6, 0.02, 2.6, false); // rug
      add(M(0x40434a), 4.0, 0.35, 2.1, 3.0, 0.7, 0.9); // sofa
      add(M(0x40434a), 4.0, 0.85, 2.5, 3.0, 0.6, 0.22, false); // sofa back
      add(M(0x2a2a2e), 4.0, 0.35, -0.6, 1.6, 0.7, 0.45); // TV stand
      add(M(0x111111, { roughness: 0.3 }), 4.0, 1.35, -0.65, 2.0, 1.15, 0.08, false); // TV
      add(new THREE.MeshBasicMaterial({ color: 0x3a6ea5, toneMapped: false }), 4.0, 1.35, -0.6, 1.85, 1.0, 0.02, false); // screen
      add(M(0xdfe3e6, { metalness: 0.4, roughness: 0.35 }), 6.2, 0.95, -3.9, 1.0, 1.9, 0.8); // fridge
      add(M(0x3b4a3a, { metalness: 0.5, roughness: 0.5 }), -6.4, 1.0, 2.2, 0.7, 2.0, 1.4); // weapon locker
      add(M(0x6b4a2e), 3.0, 1.1, -4.5, 2.2, 2.2, 0.6); // wardrobe
      add(M(0x2e7d32), -6.3, 0.5, -4.3, 0.6, 1.0, 0.6, false); // plant
      add(new THREE.MeshBasicMaterial({ color: 0xffe2a8, toneMapped: false }), -2.9, 1.2, -4.4, 0.35, 0.35, 0.35, false); // lamp
      spots.push({ pos: new THREE.Vector3(o.x + 6.2, o.y, o.z - 2.9), action: 'fridge', label: 'Fridge: grab something to eat' });
      spots.push({ pos: new THREE.Vector3(o.x - 5.5, o.y, o.z + 2.2), action: 'locker', label: 'Weapon locker: restock ammo + vest' });
      spots.push({ pos: new THREE.Vector3(o.x + 3.0, o.y, o.z - 3.6), action: 'wardrobe', label: 'Wardrobe: change your look' });
      spots.push({ pos: new THREE.Vector3(o.x + 4.0, o.y, o.z + 1.0), action: 'tv', label: 'Watch TV' });
    }
    return { id, origin: o, spawn: new THREE.Vector3(o.x, o.y, o.z + D / 2 - 1.8), spots };
  }

  /** Liberty Arms: a long counter with the clerk behind it, display cases and a wall of guns. */
  private buildGunShop(o: THREE.Vector3, add: (mat: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number, collide?: boolean) => THREE.Mesh, spots: Room['spots']): void {
    const wood = new THREE.MeshStandardMaterial({ color: 0x5a3b24, roughness: 0.6 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x9fd0e0, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.35 });
    const steel = new THREE.MeshStandardMaterial({ color: 0x1c1c1e, metalness: 0.75, roughness: 0.35 });
    const peg = new THREE.MeshStandardMaterial({ color: 0x7a6a50, roughness: 0.9 });
    const red = new THREE.MeshStandardMaterial({ color: 0xb02a22, emissive: 0x400a08, roughness: 0.5 });
    this.disposables.push(wood, glass, steel, peg, red);
    // counter across the room (the clerk stands behind it), glass top
    add(wood, 0, 0.55, -1.6, 9, 1.1, 1.0);
    add(glass, 0, 1.16, -1.6, 9, 0.08, 1.0, false);
    // pegboard + gun wall on the back wall
    add(peg, 0, 2.2, -D / 2 + 0.1, W - 1, 2.6, 0.12, false);
    const kinds = ['rifle', 'shotgun', 'smg', 'pistol', 'rifle', 'shotgun', 'smg'] as const;
    for (let k = 0; k < kinds.length; k++) {
      for (const row of [0, 1]) {
        const g = makeGun(kinds[(k + row) % kinds.length], steel);
        g.position.set(o.x - 5.4 + k * 1.8, o.y + 1.6 + row * 1.0, o.z - D / 2 + 0.24);
        g.rotation.set(0, Math.PI / 2, 0);
        this.group.add(g);
        this.disposables.push(g.geometry);
      }
    }
    // display cases along the side walls, ammo boxes and an armour mannequin
    add(wood, -W / 2 + 0.7, 0.5, 1.2, 1.2, 1.0, 4.5);
    add(glass, -W / 2 + 0.7, 1.05, 1.2, 1.2, 0.08, 4.5, false);
    for (let k = 0; k < 6; k++) add(red, -W / 2 + 0.7, 1.15, -0.4 + k * 0.62, 0.5, 0.18, 0.35, false);
    add(steel, W / 2 - 1.2, 0.9, 1.5, 0.5, 1.8, 0.5);
    add(new THREE.MeshStandardMaterial({ color: 0x2a3a2a, roughness: 0.8 }), W / 2 - 1.2, 1.35, 1.5, 0.7, 0.7, 0.42, false);
    // the clerk (a static character behind the counter, facing the door)
    const app: Appearance = { skin: 0xc68a62, shirt: 0x4a5a3a, sleeve: 0x4a5a3a, pants: 0x2b2b2b, shoes: 0x1a1a1a, hair: 0x9a9a9a, eyes: 0x1a1a1a, height: 1.05, width: 1.15, hairStyle: 0 };
    const clerk = new CharacterModel(app);
    clerk.gunVisible = false;
    clerk.update(o.x, o.y, o.z - 2.6, 0, 0, 0, false, 0, 0, 1 / 60);
    this.group.add(clerk.root);
    this.clerk = clerk;
    spots.push({ pos: new THREE.Vector3(o.x, o.y, o.z - 0.6), action: 'gunCounter', label: `Talk to the clerk (${GUN_SHOP_NAME})` });
  }

  /** Begin the fade + teleport into the interior behind a door. */
  /** the door you came in by (null outside) */
  get door(): DoorInfo | null {
    return this.inside ? this.returnDoor : null;
  }

  /** opens the character creator (Game wires it to the pause menu's Profile tab) */
  onWardrobe: (() => void) | null = null;
  private lockerDay = -1;

  enter(door: DoorInfo): void {
    if (this.pending) return;
    if ((door.interior === 'club' || door.interior === 'pub') && !this.ctx.nightlife?.admit(door)) return;
    this.pending = { kind: 'enter', door };
    this.pendingTimer = 0.35;
    this.ctx.hud.fade(0.35, 0.4);
    this.ctx.audio.door(door.position);
  }

  act(action: InteriorAction): void {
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
    } else if (action === 'bar') {
      ctx.nightlife?.bar();
    } else if (action === 'dance') {
      ctx.nightlife?.dance();
    } else if (action === 'dj' || action === 'vip' || action === 'arm') {
      ctx.nightlife?.extra(action);
    } else if (action === 'worship') {
      ctx.worship?.act();
    } else if (action === 'gunCounter') {
      ctx.gunShop?.openCounter();
    } else if (action === 'heal') {
      ctx.player.health = ctx.player.maxHealth;
      ctx.hud.toast('Health restored', 'info');
    } else if (action === 'save') {
      // sleep: wake up at 7 the next morning, rested and healed
      const env = ctx.env;
      env.timeOfDay = 7;
      ctx.player.health = ctx.player.maxHealth;
      ctx.hud.fade(0.6, 0.8);
      const ok = this.onSave?.() ?? false;
      ctx.hud.toast(ok ? 'You slept till 7 am. Game saved.' : 'You slept till 7 am (could not save: storage unavailable)', ok ? 'info' : 'warn');
    } else if (action === 'fridge') {
      ctx.player.hunger = 100;
      ctx.player.health = Math.min(ctx.player.maxHealth, ctx.player.health + 10);
      ctx.hud.toast(pickLine(FRIDGE), 'info');
    } else if (action === 'locker') {
      const day = Math.floor(ctx.travel.state.day);
      if (this.lockerDay === day) {
        ctx.hud.toast('The locker is empty until tomorrow. Restock at a gun shop.', 'info');
        return;
      }
      this.lockerDay = day;
      for (const id of WEAPON_ORDER) if (ctx.combat.owned[id]) addAmmo(ctx.combat.states[id], WEAPONS[id], Math.ceil(WEAPONS[id].maxReserve / 2));
      ctx.player.armor = Math.max(ctx.player.armor, 50);
      ctx.hud.toast('Locker: ammo restocked and a vest on (once a day)', 'info');
      ctx.audio.reload();
    } else if (action === 'wardrobe') {
      this.onWardrobe?.();
    } else if (action === 'tv') {
      ctx.hud.toast(`📺 ${pickLine(TV)}`, 'info');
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
      const room = this.rooms[p.door.interior] ?? this.rooms.shop!;
      this.inside = room;
      this.returnDoor = p.door;
      ctx.player.teleport(room.spawn.x, room.spawn.z, room.spawn.y);
      ctx.player.yaw = Math.PI;
      ctx.cameraRig.yaw = Math.PI;
      ctx.cameraRig.pitch = -0.1;
      this.light.position.set(room.origin.x, room.origin.y + (room.h ?? H) - 0.6, room.origin.z);
      this.light.intensity = room.h ? 70 : 40;
      this.light.distance = room.h ? 30 : 22;
      ctx.hud.toast(p.door.name ?? room.name ?? (room.id === 'shop' ? 'Corner Store' : room.id === 'gunshop' ? GUN_SHOP_NAME : 'Safehouse'), 'district');
      if (room.id === 'club' || room.id === 'pub') ctx.nightlife?.onEnter();
      else if (room.name) ctx.worship?.onEnter(room.id as WorshipKind);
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
    this.clerk?.dispose();
  }
}
