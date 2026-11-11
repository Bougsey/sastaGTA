import type { GameContext } from '../core/GameContext';
import type { DistrictId } from '../world/CityGen';
import { cityTitle, districtName } from '../world/themeHelpers';
import { DARAVI_NAME } from '../world/india/daravi';
import { gpsRoute, routeLength } from '../world/routeLogic';

/**
 * Full-screen city map (M): the whole city with labels and blips (you, police, jobs,
 * respray garages, helipads). Click to drop a waypoint; the minimap then shows a GPS route
 * along the roads. Right-click (or click the waypoint again) to clear it.
 * The game is frozen while the map is open.
 */
export class MapView {
  open = false;
  /** current waypoint (world x/z), or null */
  waypoint: { x: number; z: number } | null = null;
  /** GPS polyline from the player to the waypoint (refreshed by update) */
  route: { x: number; z: number }[] = [];
  routeLen = 0;
  private root: HTMLDivElement;
  private canvas: HTMLCanvasElement;
  private g: CanvasRenderingContext2D;
  private info: HTMLDivElement;
  private routeTimer = 0;
  /** world → canvas scale and offset (set each draw) */
  private k = 1;
  private ox = 0;

  constructor(private ctx: GameContext, container: HTMLElement, private mapImage: () => HTMLCanvasElement, private pad: number) {
    this.root = document.createElement('div');
    this.root.className = 'mapview';
    this.root.innerHTML = `<div class="mapview-card"><canvas></canvas><div class="mapview-side">
      <h2>${ctx.theme.name}</h2>
      <p class="mapview-country">${cityTitle(ctx.theme).split(' · ')[1]} &middot; <i>${ctx.theme.tagline}</i></p>
      <div class="mapview-info"></div>
      <ul class="mapview-legend">
        <li><i style="background:#fff"></i> You</li>
        <li><i style="background:#c77dff"></i> Waypoint (click the map)</li>
        <li><i style="background:#ffb02e"></i> Jobs</li>
        <li><i style="background:#2ee6c8"></i> Street races</li>
        <li><i style="background:#38ff8a"></i> Spray &amp; Go (lose the cops)</li>
        <li><i style="background:#5ad8ff"></i> Helipads</li>
        <li><i style="background:#4fd2ff"></i> Airport (flights, consulate)</li>
        ${ctx.travel?.ferry ? '<li><i style="background:#7dffb0"></i> Ferry terminal</li>' : ''}
        ${ctx.stuntPark?.enabled === false ? '' : '<li><i style="background:#ff3fb4"></i> Stunt park</li>'}
        <li><i style="background:#3ba7ff"></i> Your garage (park a car to keep it)</li>
        <li><i style="background:#f4f4f0"></i> Boats (piers)</li>
        <li><i style="background:#66ffcc"></i> Enterable doors</li>
        <li><i style="background:#ff3b3b"></i> Police</li>
      </ul>
      <p class="mapview-hint">Click: set waypoint &middot; Right-click: clear &middot; M / Esc: close</p>
    </div></div>`;
    container.appendChild(this.root);
    this.canvas = this.root.querySelector('canvas')!;
    this.g = this.canvas.getContext('2d')!;
    this.info = this.root.querySelector('.mapview-info')!;
    this.canvas.addEventListener('click', this.onClick);
    this.canvas.addEventListener('contextmenu', this.onRightClick);
  }

  toggle(): void {
    this.setOpen(!this.open);
  }

  setOpen(o: boolean): void {
    this.open = o;
    this.root.classList.toggle('show', o);
    if (o) {
      if (document.pointerLockElement) document.exitPointerLock();
      this.draw();
    } else this.ctx.input.requestPointerLock();
  }

  private toWorld(e: MouseEvent): { x: number; z: number } {
    const r = this.canvas.getBoundingClientRect();
    const sx = ((e.clientX - r.left) / r.width) * this.canvas.width;
    const sy = ((e.clientY - r.top) / r.height) * this.canvas.height;
    return { x: sx / this.k - this.ox, z: sy / this.k - this.ox };
  }

  private onClick = (e: MouseEvent) => {
    const w = this.toWorld(e);
    const wp = this.waypoint;
    if (wp && Math.hypot(wp.x - w.x, wp.z - w.z) < 12) this.clear();
    else this.setWaypoint(w.x, w.z);
    this.draw();
  };

  private onRightClick = (e: MouseEvent) => {
    e.preventDefault();
    this.clear();
    this.draw();
  };

  setWaypoint(x: number, z: number): void {
    const lim = this.ctx.layout.half + 55;
    const limS = this.ctx.city.harbor.island.z + this.ctx.city.harbor.island.r;
    this.waypoint = { x: Math.max(-lim, Math.min(lim, x)), z: Math.max(-lim, Math.min(limS, z)) };
    this.routeTimer = 0;
    this.refreshRoute();
  }

  clear(): void {
    this.waypoint = null;
    this.route = [];
    this.routeLen = 0;
  }

  private refreshRoute(): void {
    const wp = this.waypoint;
    if (!wp) return;
    const p = this.ctx.player.position;
    this.route = gpsRoute(this.ctx.layout.nodes, p.x, p.z, wp.x, wp.z);
    this.routeLen = routeLength(this.route);
  }

  /** Fixed step: refresh the GPS route, clear the waypoint on arrival. */
  update(dt: number): void {
    const wp = this.waypoint;
    if (!wp) return;
    const p = this.ctx.player.position;
    if (Math.hypot(p.x - wp.x, p.z - wp.z) < 14) {
      this.clear();
      this.ctx.hud.toast('Waypoint reached', 'info');
      this.ctx.audio.pickup('cash');
      return;
    }
    this.routeTimer -= dt;
    if (this.routeTimer <= 0) {
      this.routeTimer = 0.5;
      this.refreshRoute();
    }
  }

  /** Redraw (while open). */
  draw(): void {
    if (!this.open) return;
    const ctx = this.ctx;
    const img = this.mapImage();
    const L = ctx.layout;
    // the image is taller than wide (the bay south of the city): fit both
    const aspect = img.height / img.width;
    const size = Math.min(window.innerWidth * 0.68, (window.innerHeight * 0.86) / aspect);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.style.width = `${size}px`;
    this.canvas.style.height = `${size * aspect}px`;
    this.canvas.width = Math.round(size * dpr);
    this.canvas.height = Math.round(size * aspect * dpr);
    const g = this.g;
    const W = this.canvas.width;
    this.k = W / img.width;
    this.ox = L.half + this.pad;
    const k = this.k, ox = this.ox;
    const X = (x: number) => (x + ox) * k;
    g.clearRect(0, 0, W, this.canvas.height);
    g.imageSmoothingEnabled = true;
    g.drawImage(img, 0, 0, W, this.canvas.height);
    // district labels
    g.font = `600 ${Math.round(14 * dpr)}px Rajdhani, system-ui, sans-serif`;
    g.textAlign = 'center';
    g.fillStyle = 'rgba(255,255,255,0.75)';
    const sums: Partial<Record<DistrictId, [number, number, number]>> = {};
    for (const b of L.blocks) {
      const s = (sums[b.district] ??= [0, 0, 0]);
      s[0] += (b.minX + b.maxX) / 2;
      s[1] += (b.minZ + b.maxZ) / 2;
      s[2]++;
    }
    for (const [d, s] of Object.entries(sums) as [DistrictId, [number, number, number]][]) g.fillText(districtName(ctx.theme, d).toUpperCase(), X(s[0] / s[2]), X(s[1] / s[2]));
    const dv = ctx.city.india?.daravi;
    if (dv) g.fillText(DARAVI_NAME.toUpperCase(), X((dv.land.minX + dv.land.maxX) / 2), X((dv.land.minZ + dv.land.maxZ) / 2));
    // route
    if (this.route.length > 1) {
      g.strokeStyle = '#c77dff';
      g.lineWidth = 4 * dpr;
      g.lineJoin = 'round';
      g.beginPath();
      this.route.forEach((pt, i) => (i ? g.lineTo(X(pt.x), X(pt.z)) : g.moveTo(X(pt.x), X(pt.z))));
      g.stroke();
    }
    const dot = (x: number, z: number, color: string, r: number) => {
      g.fillStyle = color;
      g.strokeStyle = '#000';
      g.lineWidth = 1.5 * dpr;
      g.beginPath();
      g.arc(X(x), X(z), r * dpr, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    };
    for (const b of ctx.respray.blips) dot(b.x, b.z, '#38ff8a', 6);
    for (const b of ctx.helipads.blips) dot(b.x, b.z, '#5ad8ff', 6);
    const sp = ctx.stuntPark.layout;
    if (ctx.stuntPark.enabled) dot(sp.blipX, sp.blipZ, '#ff3fb4', 7);
    for (const b of ctx.travel.blips) dot(b.x, b.z, b.color, 7);
    if (ctx.garage.spot) dot(ctx.garage.spot.x, ctx.garage.spot.z, '#3ba7ff', 6);
    for (const b of ctx.missions.giverBlips) if (b.active) dot(b.x, b.z, '#ffb02e', 6);
    for (const b of ctx.races.blips) if (b.active) dot(b.x, b.z, b.color, 6);
    if (ctx.races.targetBlip.active) dot(ctx.races.targetBlip.x, ctx.races.targetBlip.z, ctx.races.targetBlip.color, 7);
    for (const m of ctx.city.harbor.moorings) dot(m.x, m.z, '#f4f4f0', 4);
    for (const pc of ctx.police.cars) dot(pc.position.x, pc.position.z, '#ff3b3b', 4);
    if (ctx.police.boat) dot(ctx.police.boat.v.position.x, ctx.police.boat.v.position.z, '#ff3b3b', 5);
    g.fillStyle = 'rgba(255,255,255,0.75)';
    g.fillText('LIGHTHOUSE ISLAND', X(ctx.city.harbor.island.x), X(ctx.city.harbor.island.z + ctx.city.harbor.island.r + 18));
    if (ctx.stuntPark.enabled) {
      g.save();
      g.translate(X(sp.blipX), X(sp.blipZ));
      g.rotate(-Math.PI / 2); // the park is a long north-south strip: label it sideways
      g.fillText('STUNT PARK', 0, 20 * dpr); // (rotated: this is just east of the dot)
      g.restore();
    }
    for (const b of ctx.landmarkBlips ?? []) {
      dot(b.x, b.z, b.color, 7);
      if (b.label) {
        g.fillStyle = 'rgba(255,255,255,0.8)';
        g.fillText(b.label, X(b.x), X(b.z) - 12 * dpr);
      }
    }
    for (const b of ctx.travel.blips) {
      g.save();
      g.translate(X(b.x), X(b.z));
      g.rotate(-Math.PI / 2); // on the narrow east strip: label sideways
      g.fillText(b.label, 0, -14 * dpr);
      g.restore();
    }
    if (this.waypoint) dot(this.waypoint.x, this.waypoint.z, '#c77dff', 8);
    // player arrow
    const p = ctx.player.position;
    const yaw = ctx.player.inVehicle && ctx.player.vehicle ? ctx.player.vehicle.yaw : ctx.player.yaw;
    g.save();
    g.translate(X(p.x), X(p.z));
    g.rotate(-yaw + Math.PI);
    g.fillStyle = '#fff';
    g.strokeStyle = '#000';
    g.lineWidth = 2 * dpr;
    g.beginPath();
    g.moveTo(0, -10 * dpr);
    g.lineTo(7 * dpr, 8 * dpr);
    g.lineTo(0, 4 * dpr);
    g.lineTo(-7 * dpr, 8 * dpr);
    g.closePath();
    g.fill();
    g.stroke();
    g.restore();
    this.info.innerHTML = this.waypoint
      ? `Waypoint set: <b>${Math.round(this.routeLen)} m</b> by road`
      : 'No waypoint. Click anywhere on the map.';
  }

  dispose(): void {
    this.canvas.removeEventListener('click', this.onClick);
    this.canvas.removeEventListener('contextmenu', this.onRightClick);
    this.root.remove();
  }
}
