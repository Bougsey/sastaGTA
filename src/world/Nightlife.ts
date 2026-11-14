import * as THREE from 'three';
import type { GameContext } from '../core/GameContext';
import { G, groups } from '../core/Physics';
import type { DoorInfo } from './City';
import type { Room } from './Interiors';
import { generateAppearance, type PeoplePool } from '../character/appearance';
import { randomAppearance } from '../character/CharacterRig';
import { mulberry } from './india/buildingGen';
import { formatMoney } from './travelLogic';
import { STATIONS } from '../audio/radioLogic';
import { ARM_BET, armWrestle, VIP_PRICE, VIP_XP } from './nightlifeLogic';
import { barMenu, DANCE_TIME, DANCE_XP, doorCheck, drink, isOpen, VENUES, type Venue, type VenueKind } from './nightlifeLogic';

const CURB = 0.18;
const ROOM_Y = -80;
const BLIP = '#ff2d95';
const UP = new THREE.Vector3(0, 1, 0);
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();

interface Fig { x: number; y: number; z: number; yaw: number; h: number; phase: number; dance: boolean }

/**
 * Clubs and pubs (every city). A couple of each on shop fronts spread over the map, with a neon
 * sign and a pink blip. The door checks the hours, your heat and the cover charge
 * (nightlifeLogic). Inside the club: a lit dance floor, a DJ booth, a bar and a crowd that dances
 * to the synth radio's techno station; the pub has a bar with taps, tables of drinkers and a TV
 * with the match on (cricket in India). F at the bar buys the shown drink (then shows the next);
 * F on the club floor dances (XP once a visit). Drinks make you tipsy (CameraRig sways).
 */
export class Nightlife {
  readonly venues: { door: DoorInfo; venue: Venue }[] = [];
  private group = new THREE.Group();
  private disposables: { dispose(): void }[] = [];
  private paid = new Set<DoorInfo>();
  /** venues that threw you out tonight (pulled a gun inside) */
  private banned = new Set<DoorInfo>();
  private offShot: (() => void) | null = null;
  private sel = 0;
  private danceT = 0;
  private danced = false;
  private closing = false;
  private baseYaw = 0;
  private time = 0;
  private tiles: THREE.InstancedMesh | null = null;
  private dancers: { legs: THREE.InstancedMesh; torso: THREE.InstancedMesh; head: THREE.InstancedMesh; figs: Fig[] } | null = null;
  private discoLight: THREE.PointLight | null = null;
  private rooms: Partial<Record<VenueKind, Room>> = {};

  constructor(private ctx: GameContext) {
    // a shot fired inside: the bouncers drag you out, call it in, and you're barred tonight
    this.offShot = ctx.bus.on('shot', (e) => {
      if (!e.byPlayer || !this.here || this.closing) return;
      const door = ctx.interiors.door!;
      this.banned.add(door);
      this.danceT = 0;
      ctx.hud.toast('Bouncer: "A gun? In MY bar? OUT!" (barred for tonight)', 'warn');
      ctx.bus.emit('crime', { type: 'pedAssault', position: ctx.player.position });
      this.closing = true;
      ctx.interiors.act('exit');
    });
    this.placeVenues();
    this.rooms.club = this.buildClub(new THREE.Vector3(520, ROOM_Y, 0));
    this.rooms.pub = this.buildPub(new THREE.Vector3(580, ROOM_Y, 0));
    ctx.scene.add(this.group);
  }

  private get pool(): PeoplePool | 'us' {
    return this.ctx.theme.people;
  }

  private look(r: () => number): { skin: number; shirt: number; pants: number; height: number } {
    return this.pool === 'us' ? randomAppearance() : generateAppearance(this.pool, r);
  }

  // ------------------------------------------------------------------ street side
  private placeVenues(): void {
    const ctx = this.ctx;
    const list = VENUES[ctx.theme.id] ?? VENUES.sasta;
    const taken = [...(ctx.landmarkBlips ?? []), ...ctx.city.doors.filter((d) => d.enterable).map((d) => ({ x: d.position.x, z: d.position.z }))];
    let pool = ctx.city.doors.filter((d) => !d.enterable && d.lot.kind === 'shop' && !taken.some((t) => Math.hypot(t.x - d.position.x, t.z - d.position.z) < 18));
    if (!pool.length) pool = ctx.city.doors.filter((d) => !d.enterable);
    if (!pool.length) return;
    // farthest-point spread from the city centre-ish start
    const sp = ctx.layout.spawn;
    let first = pool[0];
    for (const d of pool) {
      const dd = Math.hypot(d.position.x - sp.x, d.position.z - sp.z);
      if (dd > 60 && dd < Math.hypot(first.position.x - sp.x, first.position.z - sp.z)) first = d;
    }
    const chosen = [first];
    while (chosen.length < list.length && chosen.length < pool.length) {
      let best = pool[0], bd = -1;
      for (const d of pool) {
        let m = Infinity;
        for (const c of chosen) m = Math.min(m, Math.hypot(c.position.x - d.position.x, c.position.z - d.position.z));
        if (m > bd) { bd = m; best = d; }
      }
      chosen.push(best);
    }
    const signGeo = new THREE.PlaneGeometry(4.2, 1.2);
    this.disposables.push(signGeo);
    chosen.forEach((d, i) => {
      const venue = list[i];
      d.enterable = true;
      d.interior = venue.kind;
      d.name = venue.name;
      ctx.city.addDoorMarker(d);
      const tex = neonTexture(venue);
      const mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, transparent: true });
      this.disposables.push(tex, mat);
      const sign = new THREE.Mesh(signGeo, mat);
      sign.position.set(d.position.x - d.normal.x * 0.75, CURB + 3.7, d.position.z - d.normal.z * 0.75);
      sign.rotation.y = Math.atan2(d.normal.x, d.normal.z);
      this.group.add(sign);
      this.venues.push({ door: d, venue });
      (ctx.landmarkBlips ??= []).push({ x: d.position.x, z: d.position.z, color: BLIP, label: venue.name.toUpperCase(), kind: venue.kind });
    });
  }

  /** The bouncer (Interiors.enter asks before the fade). */
  admit(door: DoorInfo): boolean {
    const ctx = this.ctx;
    const kind = door.interior as VenueKind;
    if (this.banned.has(door)) {
      ctx.hud.toast('Bouncer: "You again? Not tonight. Not ever, maybe."', 'warn');
      return false;
    }
    const res = doorCheck(kind, ctx.env.timeOfDay, ctx.wanted.stars, ctx.player.money, this.paid.has(door));
    if (!res.ok) { ctx.hud.toast(res.message, 'warn'); return false; }
    if (res.cover > 0) {
      ctx.player.money -= res.cover;
      this.paid.add(door);
      ctx.hud.toast(`Cover charge ${formatMoney(res.cover, ctx.theme.country)}. Stamp on the wrist: come back any time tonight.`, 'info');
    }
    return true;
  }

  // ------------------------------------------------------------------ rooms
  private mat(color: number, extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
    const m = new THREE.MeshStandardMaterial({ color, roughness: 0.8, ...extra });
    this.disposables.push(m);
    return m;
  }
  private glow(color: number): THREE.MeshBasicMaterial {
    const m = new THREE.MeshBasicMaterial({ color, toneMapped: false });
    this.disposables.push(m);
    return m;
  }

  private shell(o: THREE.Vector3, W: number, D: number, H: number, floorC: number, wallC: number) {
    const { R, world } = this.ctx.physics;
    const sg = groups(G.STATIC, G.ALL);
    const box = new THREE.BoxGeometry(1, 1, 1);
    this.disposables.push(box);
    const B = (mat: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number, collide = false) => {
      const m = new THREE.Mesh(box, mat);
      m.position.set(o.x + x, o.y + y, o.z + z);
      m.scale.set(sx, sy, sz);
      m.receiveShadow = true;
      this.group.add(m);
      if (collide) world.createCollider(R.ColliderDesc.cuboid(sx / 2, sy / 2, sz / 2).setTranslation(o.x + x, o.y + y, o.z + z).setCollisionGroups(sg));
      return m;
    };
    const floor = this.mat(floorC, { roughness: 0.5 });
    const wall = this.mat(wallC, { roughness: 0.9, side: THREE.DoubleSide });
    B(floor, 0, -0.25, 0, W, 0.5, D, true);
    B(wall, 0, H + 0.25, 0, W, 0.5, D, true);
    B(wall, 0, H / 2, -D / 2 - 0.25, W, H, 0.5, true);
    B(wall, 0, H / 2, D / 2 + 0.25, W, H, 0.5, true);
    B(wall, -W / 2 - 0.25, H / 2, 0, 0.5, H, D, true);
    B(wall, W / 2 + 0.25, H / 2, 0, 0.5, H, D, true);
    B(this.mat(0x1a1410), 0, 1.3, D / 2 - 0.02, 1.8, 2.6, 0.1);
    B(this.glow(0xff2d95), 0, 2.7, D / 2 - 0.05, 2.0, 0.08, 0.06);
    return B;
  }

  private buildClub(o: THREE.Vector3): Room {
    const W = 20, D = 16, H = 6;
    const B = this.shell(o, W, D, H, 0x141218, 0x1b1724);
    // dance floor: 6 x 6 light-up tiles (colours cycle in render)
    const tileGeo = new THREE.BoxGeometry(1.15, 0.04, 1.15);
    const tileMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    this.disposables.push(tileGeo, tileMat);
    const tiles = new THREE.InstancedMesh(tileGeo, tileMat, 36);
    for (let i = 0; i < 36; i++) {
      tiles.setMatrixAt(i, _m.makeTranslation(o.x - 3 + (i % 6) * 1.2, o.y + 0.02, o.z - 4.4 + Math.floor(i / 6) * 1.2));
      tiles.setColorAt(i, _c.setHex(0xff2d95));
    }
    this.group.add(tiles);
    this.tiles = tiles;
    // DJ booth on a riser at the back, speaker stacks, a mirror ball
    B(this.mat(0x2a2633), 0, 0.4, -D / 2 + 1.6, 6, 0.8, 2.4, true);
    B(this.mat(0x111111, { metalness: 0.5 }), 0, 1.3, -D / 2 + 1.4, 2.6, 1.0, 0.8, true);
    B(this.glow(0x29e7ff), 0, 1.82, -D / 2 + 1.4, 2.4, 0.04, 0.6);
    for (const sx of [-1, 1]) {
      B(this.mat(0x0c0c0e), sx * 4.2, 1.3, -D / 2 + 1.0, 1.4, 2.6, 1.2, true);
      for (const y of [0.7, 1.7]) B(this.mat(0x2a2a2a), sx * 4.2, y, -D / 2 + 1.61, 0.9, 0.9, 0.02);
    }
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.45, 14, 10), this.mat(0xdddddd, { metalness: 1, roughness: 0.15, emissive: 0x333333 }));
    ball.position.set(o.x, o.y + H - 0.9, o.z - 2);
    this.disposables.push(ball.geometry);
    this.group.add(ball);
    // the bar along the east wall: counter, glowing bottle shelf, stools
    B(this.mat(0x2b1d2e), W / 2 - 1.6, 0.55, 1, 1.0, 1.1, 8, true);
    B(this.glow(0xb04dff), W / 2 - 1.08, 1.12, 1, 0.04, 0.04, 8);
    B(this.mat(0x1a1a1a), W / 2 - 0.2, 1.9, 1, 0.3, 1.4, 7);
    const bottle = [0x7cff4f, 0xffe14d, 0x29e7ff, 0xff6a2a];
    for (let k = 0; k < 14; k++) B(this.glow(bottle[k % 4]), W / 2 - 0.3, 1.55 + (k % 2) * 0.55, -2 + k * 0.45, 0.12, 0.35, 0.12);
    for (let k = 0; k < 5; k++) B(this.mat(0x888888, { metalness: 0.8 }), W / 2 - 2.5, 0.38, -2 + k * 1.6, 0.4, 0.76, 0.4, true);
    // neon strips along the walls
    for (const sx of [-1, 1]) B(this.glow(sx < 0 ? 0x29e7ff : 0xff2d95), sx * (W / 2 - 0.03), 3.2, 0, 0.04, 0.08, D - 1);
    // booths along the west wall
    for (let k = 0; k < 3; k++) B(this.mat(0x5a1030), -W / 2 + 1.2, 0.4, -4 + k * 4, 1.6, 0.8, 2.6, true);
    // the crowd: dancers on the floor, a few at the bar and in the booths
    const r = mulberry(0.591);
    const figs: Fig[] = [];
    for (let i = 0; i < 18; i++) figs.push({ x: o.x - 3.4 + r() * 6.8, y: o.y, z: o.z - 4.8 + r() * 6.6, yaw: r() * Math.PI * 2, h: 0.95 + r() * 0.1, phase: r() * 10, dance: true });
    for (let k = 0; k < 4; k++) figs.push({ x: o.x + W / 2 - 2.5, y: o.y - 0.35, z: o.z - 2 + k * 1.6 + (k > 1 ? 1.6 : 0), yaw: Math.PI / 2, h: 1, phase: k, dance: false });
    for (let k = 0; k < 5; k++) figs.push({ x: o.x - W / 2 + 1.0, y: o.y - 0.45, z: o.z - 5 + k * 2.2, yaw: Math.PI / 2, h: 1, phase: k, dance: false });
    this.dancers = this.buildPeople(figs, r);
    this.discoLight = new THREE.PointLight(0xff2d95, 0, 18, 1.4);
    this.discoLight.position.set(o.x, o.y + H - 1.5, o.z - 2);
    this.group.add(this.discoLight);

    const room: Room = {
      id: 'club', origin: o, spawn: new THREE.Vector3(o.x, o.y, o.z + D / 2 - 1.8), h: H, name: 'Club',
      spots: [
        { pos: new THREE.Vector3(o.x, o.y, o.z + D / 2 - 1.2), action: 'exit', label: 'Leave' },
        { pos: new THREE.Vector3(o.x + W / 2 - 2.6, o.y, o.z + 4.4), action: 'bar', label: 'Bar' },
        { pos: new THREE.Vector3(o.x, o.y, o.z - 1.5), action: 'dance', label: 'Dance' },
        { pos: new THREE.Vector3(o.x + 1.9, o.y, o.z - D / 2 + 3.4), action: 'dj', label: 'Ask the DJ for another track' },
        { pos: new THREE.Vector3(o.x - W / 2 + 2.6, o.y, o.z), action: 'vip', label: 'VIP booth: bottle service' },
      ],
    };
    this.ctx.interiors.addRoom(room);
    return room;
  }

  private buildPub(o: THREE.Vector3): Room {
    const W = 16, D = 12, H = 4.5;
    const B = this.shell(o, W, D, H, 0x4a3020, 0x6b4a32);
    const wood = this.mat(0x3a2414);
    // bar counter along the back wall with beer taps, a shelf of bottles
    B(wood, 0, 0.55, -D / 2 + 1.6, 9, 1.1, 1.0, true);
    B(this.mat(0x1e140c), 0, 1.13, -D / 2 + 1.6, 9.2, 0.06, 1.1);
    for (let k = 0; k < 5; k++) B(this.mat(0xd4a017, { metalness: 0.8, roughness: 0.3 }), -2 + k, 1.4, -D / 2 + 1.5, 0.08, 0.5, 0.08);
    B(wood, 0, 2.0, -D / 2 + 0.2, 10, 0.08, 0.4);
    const bottle = [0x2e7d32, 0x8d6e63, 0xffb300, 0x6d4c41];
    for (let k = 0; k < 18; k++) B(this.mat(bottle[k % 4], { roughness: 0.2, emissive: bottle[k % 4], emissiveIntensity: 0.15 }), -4.5 + k * 0.53, 2.25, -D / 2 + 0.2, 0.12, 0.38, 0.12);
    // the TV with the match on (cricket in India, the big game in the US)
    const tv = matchTexture(this.ctx.theme.country === 'india');
    const tvMat = new THREE.MeshBasicMaterial({ map: tv, toneMapped: false });
    const tvGeo = new THREE.PlaneGeometry(2.6, 1.5);
    this.disposables.push(tv, tvMat, tvGeo);
    const screen = new THREE.Mesh(tvGeo, tvMat);
    screen.position.set(o.x - W / 2 + 0.08, o.y + 2.7, o.z);
    screen.rotation.y = Math.PI / 2;
    this.group.add(screen);
    B(this.mat(0x111111), -W / 2 + 0.05, 2.7, 0, 0.06, 1.65, 2.8);
    // tables with drinkers around them (seated), warm lamps overhead
    const r = mulberry(0.457);
    const figs: Fig[] = [];
    const lamp = this.glow(0xffc870);
    for (const [tx, tz] of [[-4, -0.5], [-4, 3], [0, 1.5], [4, -0.5], [4, 3]]) {
      B(wood, tx, 0.75, tz, 1.4, 0.06, 1.4, true);
      B(wood, tx, 0.37, tz, 0.15, 0.74, 0.15);
      B(lamp, tx, H - 0.6, tz, 0.4, 0.2, 0.4);
      const n = 2 + Math.floor(r() * 3);
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2 + r();
        figs.push({ x: o.x + tx + Math.sin(a) * 1.05, y: o.y - 0.42, z: o.z + tz + Math.cos(a) * 1.05, yaw: a + Math.PI, h: 0.95 + r() * 0.1, phase: r() * 10, dance: false });
      }
    }
    // a couple of regulars at the bar
    for (let k = 0; k < 3; k++) figs.push({ x: o.x - 2.5 + k * 2.2, y: o.y, z: o.z - D / 2 + 2.6, yaw: Math.PI, h: 1, phase: k, dance: false });
    this.buildPeople(figs, r);

    const room: Room = {
      id: 'pub', origin: o, spawn: new THREE.Vector3(o.x, o.y, o.z + D / 2 - 1.8), h: H, name: 'Pub',
      spots: [
        { pos: new THREE.Vector3(o.x, o.y, o.z + D / 2 - 1.2), action: 'exit', label: 'Leave' },
        { pos: new THREE.Vector3(o.x + 3.3, o.y, o.z - D / 2 + 2.6), action: 'bar', label: 'Bar' },
        { pos: new THREE.Vector3(o.x + 4, o.y, o.z + 1.6), action: 'arm', label: 'Arm-wrestle a regular (bet)' },
      ],
    };
    this.ctx.interiors.addRoom(room);
    return room;
  }

  private buildPeople(figs: Fig[], r: () => number) {
    const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 });
    const legsGeo = new THREE.CylinderGeometry(0.13, 0.17, 0.85, 7).translate(0, 0.425, 0);
    const torsoGeo = new THREE.BoxGeometry(0.42, 0.6, 0.24).translate(0, 1.14, 0);
    const headGeo = new THREE.SphereGeometry(0.115, 10, 8).translate(0, 1.56, 0);
    this.disposables.push(material, legsGeo, torsoGeo, headGeo);
    const mk = (geo: THREE.BufferGeometry) => {
      const m = new THREE.InstancedMesh(geo, material, figs.length);
      this.group.add(m);
      return m;
    };
    const set = { legs: mk(legsGeo), torso: mk(torsoGeo), head: mk(headGeo), figs };
    figs.forEach((_f, i) => {
      const a = this.look(r);
      set.legs.setColorAt(i, _c.setHex(a.pants));
      set.torso.setColorAt(i, _c.setHex(a.shirt));
      set.head.setColorAt(i, _c.setHex(a.skin));
      this.place(set, i, 0);
    });
    return set;
  }

  private place(set: { legs: THREE.InstancedMesh; torso: THREE.InstancedMesh; head: THREE.InstancedMesh; figs: Fig[] }, i: number, t: number): void {
    const f = set.figs[i];
    const bob = f.dance ? Math.abs(Math.sin(t * 4.2 + f.phase)) * 0.12 : 0;
    const yaw = f.dance ? f.yaw + Math.sin(t * 1.3 + f.phase) * 0.7 : f.yaw;
    _q.setFromAxisAngle(UP, yaw);
    _m.compose(_p.set(f.x, f.y + bob, f.z), _q, _s.set(1, f.h, 1));
    set.legs.setMatrixAt(i, _m);
    set.torso.setMatrixAt(i, _m);
    set.head.setMatrixAt(i, _m);
  }

  // ------------------------------------------------------------------ inside
  private get here(): { kind: VenueKind; venue: Venue } | null {
    const d = this.ctx.interiors.door;
    if (!d || (d.interior !== 'club' && d.interior !== 'pub')) return null;
    const v = this.venues.find((x) => x.door === d);
    return v ? { kind: d.interior, venue: v.venue } : null;
  }

  /** Radio station to play while inside (-1: none). AudioSystem reads it. */
  get musicStation(): number {
    const h = this.here;
    if (!h) return -1;
    if (this.djPick >= 0) return this.djPick;
    const want = h.kind === 'club' ? 'techno' : 'lofi';
    return Math.max(0, STATIONS.findIndex((s) => s.style === want));
  }

  private djPick = -1;
  private vipNight = -1;

  /** The DJ, the VIP booth (club) and arm-wrestling (pub). */
  extra(action: 'dj' | 'vip' | 'arm'): void {
    const ctx = this.ctx;
    const country = ctx.theme.country;
    if (action === 'dj') {
      const cur = this.musicStation;
      this.djPick = (cur + 1) % STATIONS.length;
      ctx.hud.toast(`DJ: "${STATIONS[this.djPick].name}, coming up!"`, 'info');
      ctx.audio.click();
    } else if (action === 'vip') {
      const night = Math.floor(ctx.travel.state.day);
      if (this.vipNight === night) return ctx.hud.toast('Your table is already popping. Enjoy it.', 'info');
      if (ctx.player.money < VIP_PRICE) return ctx.hud.toast(`Bottle service is ${formatMoney(VIP_PRICE, country)}.`, 'warn');
      ctx.player.money -= VIP_PRICE;
      this.vipNight = night;
      ctx.player.tipsy = Math.min(1, ctx.player.tipsy + 0.25);
      ctx.bus.emit('xp', { amount: VIP_XP, label: 'VIP night' });
      ctx.hud.toast(`Sparklers, a bottle, the whole club looking your way (−${formatMoney(VIP_PRICE, country)})`, 'info');
    } else {
      if (ctx.player.money < ARM_BET) return ctx.hud.toast(`The bet is ${formatMoney(ARM_BET, country)}.`, 'warn');
      const won = armWrestle(ctx.player.health / ctx.player.maxHealth, ctx.player.tipsy, Math.random());
      ctx.player.money += won ? ARM_BET : -ARM_BET;
      ctx.cameraRig.shake(0.15);
      ctx.audio.grunt(ctx.player.position, false);
      ctx.hud.toast(won ? `Slammed it! +${formatMoney(ARM_BET, country)}` : `He folded your arm like a napkin. −${formatMoney(ARM_BET, country)}`, won ? 'info' : 'warn');
    }
  }

  onEnter(): void {
    this.djPick = -1;
    this.danced = false;
    this.danceT = 0;
    this.sel = 0;
    const h = this.here;
    if (h) this.ctx.hud.toast(h.venue.kind === 'club' ? 'The bass hits you in the chest.' : 'Warm light, clinking glasses, the match on TV.', 'info');
    this.refreshLabel();
  }

  private refreshLabel(): void {
    const h = this.here;
    if (!h) return;
    const menu = barMenu(this.ctx.theme.id, h.kind);
    const d = menu[this.sel % menu.length];
    const spot = this.rooms[h.kind]?.spots.find((s) => s.action === 'bar');
    if (spot) spot.label = `Buy ${d.name} (${formatMoney(d.price, this.ctx.theme.country)}): F again for the next`;
  }

  bar(): void {
    const ctx = this.ctx;
    const h = this.here;
    if (!h) return;
    const menu = barMenu(ctx.theme.id, h.kind);
    const d = menu[this.sel % menu.length];
    const res = drink(d, ctx.player.money, ctx.player.tipsy);
    if (!res.ok) ctx.hud.toast(`Not enough cash for the ${d.name}.`, 'warn');
    else {
      ctx.player.money = res.money;
      ctx.player.tipsy = res.tipsy;
      ctx.player.health = Math.min(ctx.player.maxHealth, ctx.player.health + 5);
      ctx.hud.toast(d.tipsy > 0 ? (res.tipsy > 0.7 ? `${d.name}. The room is spinning a bit.` : `${d.name}. Cheers!`) : `${d.name}. Refreshing.`, 'info');
    }
    this.sel = (this.sel + 1) % menu.length;
    this.refreshLabel();
  }

  /** on the dance floor right now (the player model plays its dance clip) */
  get dancing(): boolean {
    return this.danceT > 0;
  }

  dance(): void {
    if (this.danceT > 0) return;
    this.danceT = DANCE_TIME;
    this.baseYaw = this.ctx.player.yaw;
    this.ctx.hud.toast('You hit the floor.', 'info');
  }

  update(dt: number): void {
    const ctx = this.ctx;
    this.time += dt;
    // the wrist stamp is good until the clubs close
    if (this.paid.size && !isOpen('club', ctx.env.timeOfDay)) this.paid.clear();
    // a new day: the bans are forgotten (pubs open at 11)
    if (this.banned.size && ctx.env.timeOfDay > 9 && ctx.env.timeOfDay < 10) this.banned.clear();
    const h = this.here;
    if (!h) { this.danceT = 0; this.closing = false; return; }
    // closing time: the lights come on and everyone is shown out
    if (!isOpen(h.kind, ctx.env.timeOfDay)) {
      if (!this.closing) {
        this.closing = true;
        ctx.hud.toast('Closing time! Everybody out.', 'warn');
        ctx.interiors.act('exit');
      }
      return;
    }
    if (this.danceT > 0) {
      this.danceT -= dt;
      ctx.player.yaw = this.baseYaw + Math.sin(this.time * 5) * 0.6;
      if (this.danceT <= 0 && !this.danced) {
        this.danced = true;
        ctx.bus.emit('xp', { amount: DANCE_XP, label: 'Danced' });
        ctx.hud.toast('The crowd cheers. You\'ve still got it.', 'info');
      }
    }
  }

  render(dt: number): void {
    const inClub = this.here?.kind === 'club';
    if (!inClub) {
      if (this.discoLight) this.discoLight.intensity = 0;
      return;
    }
    void dt;
    const t = this.time;
    if (this.tiles) {
      const beat = Math.floor(t * 2.13);
      for (let i = 0; i < 36; i++) {
        const k = ((i % 6) + Math.floor(i / 6) + beat) % 6;
        this.tiles.setColorAt(i, _c.setHSL(k / 6, 1, (i + beat) % 3 === 0 ? 0.6 : 0.25));
      }
      this.tiles.instanceColor!.needsUpdate = true;
    }
    if (this.dancers) {
      for (let i = 0; i < this.dancers.figs.length; i++) if (this.dancers.figs[i].dance) this.place(this.dancers, i, t);
      this.dancers.legs.instanceMatrix.needsUpdate = this.dancers.torso.instanceMatrix.needsUpdate = this.dancers.head.instanceMatrix.needsUpdate = true;
    }
    if (this.discoLight) {
      this.discoLight.intensity = 30;
      this.discoLight.color.setHSL((t * 0.15) % 1, 1, 0.5);
    }
  }

  /** debug: stand at the nearest venue door of a kind */
  debugGoto(kind: VenueKind): void {
    const ctx = this.ctx;
    let best: DoorInfo | null = null, bd = Infinity;
    for (const v of this.venues) {
      if (v.venue.kind !== kind) continue;
      const d = v.door.position.distanceTo(ctx.player.position);
      if (d < bd) { bd = d; best = v.door; }
    }
    if (!best) { ctx.hud.toast(`No ${kind} placed`, 'warn'); return; }
    ctx.player.teleport(best.position.x + best.normal.x * 1.5, best.position.z + best.normal.z * 1.5, CURB);
  }

  dispose(): void {
    this.offShot?.();
    this.ctx.scene.remove(this.group);
    for (const d of this.disposables) d.dispose();
  }
}

function neonTexture(v: Venue): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 146;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(10,6,16,0.92)';
  g.fillRect(0, 0, 512, 146);
  const col = v.kind === 'club' ? '#ff2d95' : '#ffb347';
  g.strokeStyle = col;
  g.lineWidth = 5;
  g.shadowColor = col;
  g.shadowBlur = 18;
  g.strokeRect(8, 8, 496, 130);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#fff4fb';
  g.font = `bold ${v.name.length > 18 ? 40 : 50}px system-ui, sans-serif`;
  g.fillText(v.name.toUpperCase(), 256, 60);
  g.shadowBlur = 8;
  g.fillStyle = v.kind === 'club' ? '#29e7ff' : '#ffe8b0';
  g.font = '600 22px system-ui, sans-serif';
  g.fillText(v.tag, 256, 112);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function matchTexture(india: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 148;
  const g = c.getContext('2d')!;
  g.fillStyle = india ? '#2e7d32' : '#1b5e20';
  g.fillRect(0, 0, 256, 148);
  g.fillStyle = india ? '#c8b07a' : '#ffffff';
  if (india) g.fillRect(118, 30, 20, 80); // the pitch
  else for (let k = 0; k < 6; k++) g.fillRect(20 + k * 44, 0, 2, 148); // yard lines
  g.fillStyle = 'rgba(0,0,0,0.75)';
  g.fillRect(0, 118, 256, 30);
  g.fillStyle = '#fff';
  g.font = 'bold 18px system-ui, sans-serif';
  g.textBaseline = 'middle';
  g.fillText(india ? 'IND 287/4  (46.2 ov)' : 'HOME 21 - 17 AWAY  Q4', 10, 133);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
