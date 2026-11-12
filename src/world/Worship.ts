import * as THREE from 'three';
import type { GameContext } from '../core/GameContext';
import { G, groups } from '../core/Physics';
import type { DoorInfo } from './City';
import type { Room } from './Interiors';
import type { WorshipKind } from './india/buildingGen';
import { generateAppearance } from '../character/appearance';
import { mulberry } from './india/buildingGen';
import { CANDLE_PRICE, hallLayout, poseDrop, WORSHIP, worshipAct, type Hall } from './worshipLogic';
import { templeBell } from '../audio/ambientSounds';
import { formatMoney } from './travelLogic';

const CURB = 0.18;
const ROOM_Y = -80;
const BLIP: Record<WorshipKind, string> = { temple: '#ff9933', mosque: '#3fb36b', church: '#c9b8ff', gurdwara: '#ffd24a' };

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0);

/**
 * Walk-in places of worship (Indian cities). Every temple / mosque / church / gurdwara the
 * India kit builds gets a street entrance (door marker + map blip) leading to a hall under the
 * city (world/Interiors) with its congregation inside: standing before the sanctum, in rows
 * facing the mihrab, in the pews, seated before the palki or at the langar. Each hall offers
 * one kindness (worldLogic: prasad, rest, a candle, langar). People are cheap instanced
 * figures (four meshes shared by all halls); nothing animates, so they cost nothing per frame.
 */
export class Worship {
  readonly doors: DoorInfo[] = [];
  private group = new THREE.Group();
  private disposables: { dispose(): void }[] = [];
  private last: Partial<Record<WorshipKind, number>> = {};
  private halls = new Map<WorshipKind, Hall>();

  constructor(private ctx: GameContext) {
    const spots = ctx.city.india?.worshipSpots ?? [];
    const kinds = [...new Set(spots.map((s) => s.kind))];
    if (!kinds.length) return;
    kinds.forEach((k, i) => this.buildHall(k, new THREE.Vector3(200 + i * 60, ROOM_Y, 0)));
    this.buildCongregation();
    for (const s of spots) {
      const e = s.entry;
      const info: DoorInfo = {
        position: new THREE.Vector3(e.x + e.nx * 0.9, CURB, e.z + e.nz * 0.9),
        normal: new THREE.Vector3(e.nx, 0, e.nz),
        enterable: true,
        interior: s.kind,
        lot: s.lot,
      };
      ctx.city.doors.push(info);
      ctx.city.addDoorMarker(info);
      this.doors.push(info);
      (ctx.landmarkBlips ??= []).push({ x: info.position.x, z: info.position.z, color: BLIP[s.kind], label: WORSHIP[s.kind].name.toUpperCase(), kind: 'worship' });
    }
    ctx.scene.add(this.group);
  }

  // ------------------------------------------------------------------ halls
  private mat(color: number, extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
    const m = new THREE.MeshStandardMaterial({ color, roughness: 0.8, ...extra });
    this.disposables.push(m);
    return m;
  }

  private buildHall(kind: WorshipKind, o: THREE.Vector3): void {
    const hall = hallLayout(kind, 0.37);
    this.halls.set(kind, hall);
    const { w: W, d: D, h: H } = hall;
    const { R, world } = this.ctx.physics;
    const sg = groups(G.STATIC, G.ALL);
    const box = new THREE.BoxGeometry(1, 1, 1);
    const cyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 14);
    const dome = new THREE.SphereGeometry(0.5, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2);
    this.disposables.push(box, cyl, dome);
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number, collide = false) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(o.x + x, o.y + y, o.z + z);
      m.scale.set(sx, sy, sz);
      m.receiveShadow = true;
      this.group.add(m);
      if (collide) world.createCollider(R.ColliderDesc.cuboid(sx / 2, sy / 2, sz / 2).setTranslation(o.x + x, o.y + y, o.z + z).setCollisionGroups(sg));
      return m;
    };
    const B = (mat: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number, collide = false) => add(box, mat, x, y, z, sx, sy, sz, collide);
    const glow = (color: number) => { const m = new THREE.MeshBasicMaterial({ color, toneMapped: false }); this.disposables.push(m); return m; };

    const floorC = { temple: 0xf0ebe0, mosque: 0x8a2a2a, church: 0x7a5434, gurdwara: 0xf3efe4 }[kind];
    const wallC = { temple: 0xf3d9a4, mosque: 0xf4f1ea, church: 0xece2cc, gurdwara: 0xfbf8f1 }[kind];
    const floor = this.mat(floorC, { roughness: kind === 'temple' || kind === 'gurdwara' ? 0.35 : 0.9 });
    const wall = this.mat(wallC, { roughness: 0.9, side: THREE.DoubleSide });
    // shell (with colliders)
    B(floor, 0, -0.25, 0, W, 0.5, D, true);
    B(wall, 0, H + 0.25, 0, W, 0.5, D, true);
    B(wall, 0, H / 2, -D / 2 - 0.25, W, H, 0.5, true);
    B(wall, 0, H / 2, D / 2 + 0.25, W, H, 0.5, true);
    B(wall, -W / 2 - 0.25, H / 2, 0, 0.5, H, D, true);
    B(wall, W / 2 + 0.25, H / 2, 0, 0.5, H, D, true);
    // the way out (south wall), lit frame
    B(this.mat(0x3a2a1c), 0, 1.4, D / 2 - 0.02, 2.0, 2.8, 0.1);
    B(glow(0xffe0a0), 0, 2.9, D / 2 - 0.05, 2.2, 0.08, 0.06);
    const gold = this.mat(0xd4a017, { metalness: 0.7, roughness: 0.35 });

    switch (kind) {
      case 'temple': {
        // sanctum: a raised platform, a gold doorway with a saffron curtain, oil lamps either side
        B(this.mat(0xe6dccb), 0, 0.3, -D / 2 + 1.6, 6, 0.6, 3.2, true);
        B(gold, 0, 2.2, -D / 2 + 0.9, 3.2, 3.4, 0.3);
        B(this.mat(0xff8c1a, { emissive: 0x401800 }), 0, 1.9, -D / 2 + 1.08, 2.4, 2.6, 0.06);
        const flame = glow(0xffb040);
        for (const sx of [-1, 1]) for (let k = 0; k < 3; k++) {
          add(cyl, gold, sx * (2.2 + k * 0.5), 0.75, -D / 2 + 2.6, 0.18, 0.3, 0.18);
          B(flame, sx * (2.2 + k * 0.5), 0.98, -D / 2 + 2.6, 0.05, 0.12, 0.05);
        }
        // carved pillars and marigold garlands strung between them
        const pillar = this.mat(0xe8d7b0);
        const marigold = this.mat(0xffa21a, { emissive: 0x3a1a00 });
        for (const sx of [-1, 1]) for (const z of [-2, 2]) add(cyl, pillar, sx * 5, H / 2, z, 0.6, H, 0.6, true);
        for (const z of [-2, 2]) B(marigold, 0, H - 1.1, z, 10, 0.16, 0.16);
        for (const sx of [-1, 1]) B(marigold, sx * 5, H - 1.1, 0, 0.16, 0.16, 4);
        // the bell by the entrance
        add(cyl, this.mat(0x4a3b2c), 0, H - 0.6, D / 2 - 2.4, 0.04, 1.2, 0.04);
        add(dome, gold, 0, H - 1.45, D / 2 - 2.4, 0.5, 0.55, 0.5);
        // rangoli on the floor before the sanctum
        B(this.mat(0xd64545), 0, 0.01, -1.6, 2.2, 0.02, 2.2);
        B(this.mat(0xf2c200), 0, 0.02, -1.6, 1.5, 0.02, 1.5);
        B(this.mat(0x2a9d8f), 0, 0.03, -1.6, 0.8, 0.02, 0.8);
        // prasad counter
        B(this.mat(0x8a5a32), hall.spot.x + 2.6, 0.5, hall.spot.z + 0.2, 1.6, 1.0, 0.7, true);
        break;
      }
      case 'mosque': {
        // mihrab niche in the qibla wall, the minbar steps beside it
        B(this.mat(0x1f6b45), 0, 2.0, -D / 2 + 0.12, 2.4, 4.0, 0.2);
        B(gold, 0, 4.15, -D / 2 + 0.2, 2.6, 0.18, 0.12);
        add(dome, this.mat(0x1f6b45), 0, 4.0, -D / 2 + 0.22, 2.4, 1.0, 0.25);
        const wood = this.mat(0x6a4426);
        for (let k = 0; k < 4; k++) B(wood, 2.6, 0.2 + k * 0.4, -D / 2 + 1.6 - k * 0.3, 1.0, 0.4 + k * 0.8, 0.3, true);
        // prayer carpet rows
        const rowA = this.mat(0xa33838), rowB = this.mat(0xc9a64a);
        for (let row = 0; row < 6; row++) B(row % 2 ? rowB : rowA, 0, 0.012, -4.5 + row * 1.5 + 0.25, W - 1.5, 0.02, 1.25);
        // arched windows (light), hanging lamps
        const win = glow(0xd8f0ff);
        for (const sx of [-1, 1]) for (const z of [-4, 0, 4]) B(win, sx * (W / 2 - 0.02), 3.4, z, 0.05, 2.2, 1.0);
        const lamp = glow(0xfff2c8);
        for (const x of [-4, 0, 4]) for (const z of [-3, 2]) {
          add(cyl, gold, x, H - 0.8, z, 0.02, 1.6, 0.02);
          add(dome, lamp, x, H - 1.75, z, 0.6, -0.35, 0.6);
        }
        // the rest spot: a low wooden bench along the back wall
        B(wood, hall.spot.x, 0.25, hall.spot.z + 1.4, 3, 0.5, 0.7, true);
        break;
      }
      case 'church': {
        // dais, altar with a white cloth, a cross on the east wall, pews, stained glass
        B(this.mat(0x9a7a5a), 0, 0.2, -D / 2 + 1.8, W - 2, 0.4, 3.4, true);
        B(this.mat(0xf6f3ea), 0, 0.9, -D / 2 + 1.7, 3.2, 1.0, 1.1, true);
        B(gold, 0, 1.44, -D / 2 + 1.7, 3.3, 0.04, 1.2);
        B(gold, 0, 4.2, -D / 2 + 0.1, 0.25, 3.0, 0.12);
        B(gold, 0, 4.9, -D / 2 + 0.1, 1.6, 0.25, 0.12);
        const pewW = this.mat(0x5a3820);
        for (let row = 0; row < 6; row++) for (const side of [-1, 1]) {
          const z = -3 + row * 1.4;
          B(pewW, side * 2.45, 0.42, z, 3.1, 0.08, 0.5, true); // seat
          B(pewW, side * 2.45, 0.66, z + 0.42, 3.1, 0.5, 0.08); // backrest (low, so the people in the pews show)
        }
        const glass = [0xc0392b, 0x2e86c1, 0xf1c40f, 0x27ae60, 0x8e44ad];
        let gi = 0;
        for (const sx of [-1, 1]) for (const z of [-4.5, -1, 2.5, 6]) B(glow(glass[gi++ % glass.length]), sx * (W / 2 - 0.02), 4.2, z, 0.05, 3.2, 1.2);
        // the candle stand: rows of small flames
        B(this.mat(0x2a2a2a, { metalness: 0.6 }), hall.spot.x + 0.9, 0.55, hall.spot.z, 0.6, 1.1, 1.6, true);
        const flame = glow(0xffc060);
        for (let k = 0; k < 8; k++) B(flame, hall.spot.x + 0.9 + ((k % 2) - 0.5) * 0.25, 1.18, hall.spot.z - 0.6 + Math.floor(k / 2) * 0.4, 0.04, 0.1, 0.04);
        break;
      }
      case 'gurdwara': {
        // the palki: a canopy on four gold posts over a draped platform, a white carpet before it
        B(this.mat(0xfffaf0), 0, 0.012, -0.2, 11, 0.02, 7);
        B(this.mat(0xb3202a), 0, 0.45, -D / 2 + 2.0, 3.2, 0.9, 2.4, true);
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) add(cyl, gold, sx * 1.5, 1.9, -D / 2 + 2.0 + sz * 1.1, 0.12, 2.9, 0.12);
        B(gold, 0, 3.4, -D / 2 + 2.0, 3.4, 0.2, 2.6);
        add(dome, gold, 0, 3.5, -D / 2 + 2.0, 1.8, 1.1, 1.8);
        B(this.mat(0xff9933), 0, 0.95, -D / 2 + 2.0, 2.6, 0.12, 1.8); // rumala
        // langar mats along the east wall, a serving table with big pots
        const mat = this.mat(0xc9b28a);
        B(mat, 6.2, 0.012, -0.8, 1.2, 0.02, 7.2);
        B(this.mat(0x8a6a4a), hall.spot.x + 1.9, 0.5, hall.spot.z + 1.4, 1.2, 1.0, 2.6, true);
        const steel = this.mat(0xc0c4c8, { metalness: 0.8, roughness: 0.3 });
        for (let k = 0; k < 3; k++) add(cyl, steel, hall.spot.x + 1.9, 1.2, hall.spot.z + 0.6 + k * 0.8, 0.6, 0.4, 0.6);
        // chandeliers
        const lamp = glow(0xfff6dc);
        for (const x of [-4, 4]) add(dome, lamp, x, H - 1.2, -1, 1.0, -0.5, 1.0);
        break;
      }
    }

    const spots: Room['spots'] = [
      { pos: new THREE.Vector3(o.x, o.y, o.z + D / 2 - 1.2), action: 'exit', label: 'Leave' },
      { pos: new THREE.Vector3(o.x + hall.spot.x, o.y, o.z + hall.spot.z), action: 'worship', label: WORSHIP[kind].action === 'candle' ? `${WORSHIP[kind].label} (${formatMoney(CANDLE_PRICE, this.ctx.theme.country)})` : WORSHIP[kind].label },
    ];
    this.ctx.interiors.addRoom({ id: kind, origin: o, spawn: new THREE.Vector3(o.x, o.y, o.z + D / 2 - 1.8), spots, h: H, name: WORSHIP[kind].name });
  }

  /** Everyone in every hall: legs, torso, head and a head covering, four shared instanced meshes. */
  private buildCongregation(): void {
    type Fig = { x: number; y: number; z: number; yaw: number; floor: boolean; skin: number; shirt: number; pants: number; cover: number | null; h: number };
    const figs: Fig[] = [];
    const r = mulberry(0.733);
    const pool = this.ctx.theme.people === 'us' ? 'india-west' : this.ctx.theme.people;
    let ri = 0;
    for (const [kind, hall] of this.halls) {
      const room = this.ctx.interiors.room(kind);
      if (!room) continue;
      for (const p of hall.people) {
        const a = generateAppearance(pool, r);
        ri++;
        let cover: number | null = null;
        if (kind === 'gurdwara') cover = [0xff9933, 0x1d3b8a, 0xffffff, 0xd6336c, 0x1a1a1a][ri % 5];
        else if (kind === 'mosque') cover = 0xf6f6f0;
        else if (kind === 'temple' && a.female && r() < 0.4) cover = a.pants; // saree pallu over the head
        else if (a.extras?.some((e) => e.kind === 'hijab' || e.kind === 'turban')) cover = a.extras.find((e) => e.kind === 'hijab' || e.kind === 'turban')!.color;
        const shirt = kind === 'mosque' ? [0xf2f2ee, 0xe8e2d0, 0xd8dde2, 0x9aa6b0][ri % 4] : a.shirt;
        figs.push({ x: room.origin.x + p.x, y: room.origin.y + poseDrop(p.pose), z: room.origin.z + p.z, yaw: p.yaw, floor: p.pose === 'floor', skin: a.skin, shirt, pants: kind === 'mosque' ? shirt : a.pants, cover, h: a.height });
      }
    }
    if (!figs.length) return;
    const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 });
    const legsGeo = new THREE.CylinderGeometry(0.13, 0.17, 0.85, 7).translate(0, 0.425, 0);
    const torsoGeo = new THREE.BoxGeometry(0.42, 0.6, 0.24).translate(0, 1.14, 0);
    const headGeo = new THREE.SphereGeometry(0.115, 10, 8).translate(0, 1.56, 0);
    const coverGeo = new THREE.SphereGeometry(0.135, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.55).translate(0, 1.575, -0.01);
    this.disposables.push(material, legsGeo, torsoGeo, headGeo, coverGeo);
    const mk = (geo: THREE.BufferGeometry, n: number) => {
      const m = new THREE.InstancedMesh(geo, material, Math.max(1, n));
      m.count = n;
      m.castShadow = false;
      this.group.add(m);
      return m;
    };
    const legs = mk(legsGeo, figs.length), torso = mk(torsoGeo, figs.length), head = mk(headGeo, figs.length);
    const covered = figs.filter((f) => f.cover !== null);
    const cover = mk(coverGeo, covered.length);
    let ci = 0;
    figs.forEach((f, i) => {
      _q.setFromAxisAngle(UP, f.yaw);
      _m.compose(_p.set(f.x, f.y, f.z), _q, _s.set(1, f.h, 1));
      torso.setMatrixAt(i, _m);
      torso.setColorAt(i, _c.setHex(f.shirt));
      head.setMatrixAt(i, _m);
      head.setColorAt(i, _c.setHex(f.skin));
      if (f.cover !== null) {
        cover.setMatrixAt(ci, _m);
        cover.setColorAt(ci++, _c.setHex(f.cover));
      }
      // sitting cross-legged: the legs become a flat lap on the floor
      if (f.floor) _m.compose(_p.set(f.x, f.y + 0.78, f.z), _q, _s.set(2.4, 0.2, 1.7));
      legs.setMatrixAt(i, _m);
      legs.setColorAt(i, _c.setHex(f.pants));
    });
  }

  // ------------------------------------------------------------------ actions
  /** Entering a hall: the etiquette line, and the temple bell. */
  onEnter(kind: WorshipKind): void {
    const ctx = this.ctx;
    ctx.hud.toast(WORSHIP[kind].note, 'info');
    if (kind === 'temple') templeBell(ctx.audio, ctx.player.position);
  }

  /** The hall's kindness (F at its spot). */
  act(): void {
    const ctx = this.ctx;
    const kind = ctx.interiors.inside?.id as WorshipKind | undefined;
    if (!kind || !WORSHIP[kind]) return;
    const pl = ctx.player;
    const res = worshipAct(WORSHIP[kind].action, { health: pl.health, maxHealth: pl.maxHealth, hunger: pl.hunger, money: pl.money }, this.last[kind] ?? -Infinity, ctx.time);
    if (!res.ok) { ctx.hud.toast(res.message, 'warn'); return; }
    this.last[kind] = ctx.time;
    pl.health = res.state.health;
    pl.hunger = res.state.hunger;
    pl.money = res.state.money;
    ctx.hud.toast(res.message, 'info');
  }

  /** inside a place of worship (no weapons) */
  get inHall(): boolean {
    const id = this.ctx.interiors.inside?.id;
    return !!id && id in WORSHIP;
  }

  /** debug: stand at the nearest entrance */
  debugGoto(): void {
    const ctx = this.ctx;
    let best: DoorInfo | null = null, bd = Infinity;
    for (const d of this.doors) {
      const dd = d.position.distanceTo(ctx.player.position);
      if (dd < bd) { bd = dd; best = d; }
    }
    if (!best) { ctx.hud.toast('No places of worship in this city', 'warn'); return; }
    ctx.player.teleport(best.position.x + best.normal.x * 1.5, best.position.z + best.normal.z * 1.5, CURB);
  }

  update(_dt: number): void {}

  dispose(): void {
    this.ctx.scene.remove(this.group);
    for (const d of this.disposables) d.dispose();
  }
}
