import * as THREE from 'three';
import type { GameContext } from '../core/GameContext';
import type { Vehicle } from '../vehicles/Vehicle';
import { EVENT_DEF, eventSite, nextEventDelay, pickRoadEvent, type EventSite, type RoadEventKind } from './roadEventLogic';
import { peakFactor } from './indiaTraffic';
import { honk } from '../audio/ambientSounds';

/**
 * Road events in the Indian cities (roadEventLogic picks what and where): every minute or two
 * something blocks a street 40-90 m from the player. The blocked spot goes into
 * Traffic.blockedEdges so cars stop (and honk: IndiaAmbience honks more for blocked cars) while
 * bikes squeeze past; the people are AmbientCrowd transients, vehicles are ordinary parked ones.
 */
interface Active {
  id: string;
  kind: RoadEventKind;
  site: EventSite;
  t: number;
  vehicles: Vehicle[];
  props: THREE.Object3D[];
}

const _p = new THREE.Vector3();
const BAND = [0xc8102e, 0xc8102e, 0xd4a017];
const WEDDING = [0xd81b60, 0xff9800, 0x8e24aa, 0xffd54f, 0xe53935, 0x00897b, 0xf06292];

export class RoadEvents {
  enabled = true;
  private timer = 25;
  private active: Active[] = [];
  private n = 0;
  private stumpMat = new THREE.MeshStandardMaterial({ color: 0xd8c8a0, roughness: 0.8 });
  private stumpGeo = new THREE.BoxGeometry(0.05, 0.7, 0.05).translate(0, 0.35, 0);

  constructor(private ctx: GameContext) {}

  /** fixed step */
  update(dt: number): void {
    const ctx = this.ctx;
    const hour = ctx.env?.timeOfDay ?? 12;
    for (let i = this.active.length - 1; i >= 0; i--) {
      const a = this.active[i];
      a.t -= dt;
      if (a.kind === 'baraat') {
        // the procession inches along its lane; the blocked spot moves with it
        a.site.x += a.site.ax * 0.6 * dt;
        a.site.z += a.site.az * 0.6 * dt;
        const b = ctx.traffic.blockedEdges.get(a.id);
        if (b) { b.x = a.site.x; b.z = a.site.z; }
        if (Math.random() < dt * 0.8) honk(ctx.audio, _p.set(a.site.x, 1, a.site.z), 'car'); // the band's brass, near enough
      }
      if (a.t <= 0) this.end(i);
    }
    if (!this.enabled || ctx.interiors.inside || ctx.player.inVehicle && Math.abs(ctx.player.vehicle?.speed ?? 0) > 25) return;
    this.timer -= dt;
    if (this.timer > 0) return;
    this.timer = nextEventDelay(Math.random(), peakFactor(hour));
    if (this.active.length >= 2) return;
    this.start(pickRoadEvent(Math.random(), hour));
  }

  /** Start an event of this kind near the player (debug buttons call this directly). */
  start(kind: RoadEventKind): boolean {
    const ctx = this.ctx;
    const L = ctx.layout;
    const pp = ctx.player.position;
    const mid = Math.floor(L.n / 2);
    const site = eventSite(L, kind, pp.x, pp.z, Math.random, [mid, mid + 1]);
    if (!site) return false;
    const def = EVENT_DEF[kind];
    const id = `ev${this.n++}`;
    const a: Active = { id, kind, site, t: def.duration, vehicles: [], props: [] };
    const crowd = ctx.crowd;
    const { ax, az } = site;
    const lx = -az, lz = ax; // toward our kerb
    const person = (along: number, lat: number, yaw: number, o: Parameters<NonNullable<typeof crowd>['spawnTransient']>[3]) =>
      crowd?.spawnTransient(site.x + ax * along + lx * lat, site.z + az * along + lz * lat, yaw, o);
    switch (kind) {
      case 'baraat': {
        // a band in red and gold up front, then the dancing wedding party in bright colours
        for (let k = 0; k < def.people; k++) {
          const row = Math.floor(k / 3), col = (k % 3) - 1;
          const band = row < 2;
          person(-row * 1.1, col * 1.1 + (Math.random() - 0.5) * 0.3, site.yaw, {
            ttl: def.duration, vx: ax * 0.6, vz: az * 0.6, dance: !band || Math.random() < 0.3,
            shirt: band ? BAND[k % BAND.length] : WEDDING[k % WEDDING.length], pants: band ? 0xf2f2ee : -1,
          });
        }
        break;
      }
      case 'breakdown': {
        const id2 = ctx.theme.id === 'bengaluru' ? 'busKa' : 'bus';
        const v = ctx.vehicles.spawn(id2, site.x, site.z, site.yaw);
        v.driver = 'none';
        a.vehicles.push(v);
        for (let k = 0; k < def.people; k++) person(2 + k * 0.7, 2.2 + Math.random(), site.yaw + Math.PI / 2, { ttl: def.duration, act: 0 });
        break;
      }
      case 'cricket': {
        // batsman at one end, bowler at the other, fielders around, stumps behind the batsman
        person(-8, 0, site.yaw, { ttl: def.duration, act: 0 });
        person(8, 0, site.yaw + Math.PI, { ttl: def.duration, act: 2 });
        for (let k = 0; k < def.people - 2; k++) person((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 6, Math.random() * 6, { ttl: def.duration, act: k % 2 ? 2 : 0 });
        const stumps = new THREE.Group();
        for (const o of [-0.12, 0, 0.12]) {
          const s = new THREE.Mesh(this.stumpGeo, this.stumpMat);
          s.position.set(o, 0, 0);
          stumps.add(s);
        }
        stumps.position.set(site.x - ax * 9, 0, site.z - az * 9);
        stumps.rotation.y = site.yaw + Math.PI / 2;
        ctx.scene.add(stumps);
        a.props.push(stumps);
        break;
      }
      case 'argument': {
        // two cars that touched, drivers out arguing, onlookers gathering round
        const c1 = ctx.vehicles.spawn('hatch', site.x - ax * 2.6, site.z - az * 2.6, site.yaw + 0.15);
        const c2 = ctx.vehicles.spawn(Math.random() < 0.5 ? 'auto' : 'taxi', site.x + ax * 2.4, site.z + az * 2.4, site.yaw - 0.2);
        for (const v of [c1, c2]) v.driver = 'none';
        a.vehicles.push(c1, c2);
        person(0, -1.4, site.yaw + Math.PI / 2, { ttl: def.duration, act: 2 });
        person(0.5, -2.3, site.yaw - Math.PI / 2, { ttl: def.duration, act: 2 });
        for (let k = 0; k < def.people - 2; k++) {
          const ang = (k / (def.people - 2)) * Math.PI * 2;
          const px = Math.cos(ang) * 3, pz = -1.8 + Math.sin(ang) * 2.2;
          person(px, pz, Math.atan2(-ax * px - lx * pz, -az * px - lz * pz), { ttl: def.duration, act: 0 });
        }
        break;
      }
      case 'cow': {
        const i = ctx.animals.spawnLounging('cow', site.x, site.z);
        if (i < 0) return false;
        break;
      }
    }
    ctx.traffic.blockedEdges.set(id, { x: site.x, z: site.z, r: def.block });
    this.active.push(a);
    return true;
  }

  private end(i: number): void {
    const a = this.active[i];
    this.ctx.traffic.blockedEdges.delete(a.id);
    for (const v of a.vehicles) {
      // leave cars the player has taken; tidy the rest away if nobody is looking
      if (v.driver !== 'none' || this.ctx.player.vehicle === v) continue;
      if (v.position.distanceTo(this.ctx.player.position) > 40) this.ctx.vehicles.remove(v);
    }
    for (const p of a.props) this.ctx.scene.remove(p);
    this.active.splice(i, 1);
  }

  /** a wedding procession (baraat) within `r` of (x, z)? */
  baraatNear(x: number, z: number, r: number): boolean {
    return this.active.some((a) => a.kind === 'baraat' && (a.site.x - x) ** 2 + (a.site.z - z) ** 2 < r * r);
  }

  /**
   * An active street cricket match whose batting crease is within `reach` of (x, z): the crease
   * (where the batter stands), the bowler's end, and the direction the ball comes from.
   */
  cricketNear(x: number, z: number, reach: number): { cx: number; cz: number; bx: number; bz: number; yaw: number; t: number } | null {
    for (const a of this.active) {
      if (a.kind !== 'cricket' || a.t < 10) continue;
      const { site } = a;
      const cx = site.x - site.ax * 8, cz = site.z - site.az * 8;
      if ((cx - x) ** 2 + (cz - z) ** 2 > reach * reach) continue;
      return { cx, cz, bx: site.x + site.ax * 8, bz: site.z + site.az * 8, yaw: site.yaw, t: a.t };
    }
    return null;
  }

  get count(): number {
    return this.active.length;
  }

  dispose(): void {
    for (const a of this.active) for (const p of a.props) this.ctx.scene.remove(p);
    this.active.length = 0;
    this.stumpGeo.dispose();
    this.stumpMat.dispose();
  }
}
