import type { GameContext } from '../core/GameContext';
import { CITIES, COUNTRIES, type CityId, type CountryId } from '../world/theme';
import { formatMoney } from '../world/travelLogic';
import { cityAt, countryAt, countryCities, tripInfo, visaText, WORLD_CITIES, WORLD_COUNTRIES, WORLD_H, WORLD_W, worldRoutes, type WorldRoute } from '../gps/worldMapLogic';
import { drawPlaneIcon } from './mapIcons';

const LAND: Record<CountryId, string> = { usa: '#3d5a3a', india: '#6a5a34' };

/**
 * The "World" tab of the map (M): a made-up world with the two countries, their cities
 * and the flight / ferry routes between them. Drag to pan, wheel to zoom, click a city or
 * a country for what you need to get there; the info card can set the GPS to this city's
 * airport or ferry pier.
 */
export class WorldMap {
  readonly canvas: HTMLCanvasElement;
  private g: CanvasRenderingContext2D;
  private zoom = 1;
  private cx = WORLD_W / 2;
  private cy = WORLD_H / 2;
  private k = 1;
  private drag: { x: number; y: number; moved: number } | null = null;
  private selCity: CityId | null;
  private selCountry: CountryId | null = null;
  private routes: WorldRoute[] = worldRoutes();
  private dirty = true;

  constructor(private ctx: GameContext, private info: HTMLElement, private onGps: (kind: 'airport' | 'ferry') => void) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'worldmap';
    this.g = this.canvas.getContext('2d')!;
    this.selCity = ctx.theme.id;
    this.canvas.addEventListener('wheel', this.onWheel, { passive: false });
    this.canvas.addEventListener('mousedown', this.onDown);
    window.addEventListener('mousemove', this.onMove);
    window.addEventListener('mouseup', this.onUp);
    this.info.addEventListener('click', this.onInfoClick);
  }

  /** canvas px → world units */
  private toWorld(e: MouseEvent): { x: number; y: number } {
    const r = this.canvas.getBoundingClientRect();
    const sx = ((e.clientX - r.left) / r.width) * this.canvas.width, sy = ((e.clientY - r.top) / r.height) * this.canvas.height;
    return { x: (sx - this.canvas.width / 2) / this.k + this.cx, y: (sy - this.canvas.height / 2) / this.k + this.cy };
  }

  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const before = this.toWorld(e);
    this.zoom = Math.max(1, Math.min(4, this.zoom * (e.deltaY < 0 ? 1.2 : 1 / 1.2)));
    this.draw();
    const after = this.toWorld(e);
    this.cx += before.x - after.x;
    this.cy += before.y - after.y;
    this.clamp();
    this.draw();
  };
  private onDown = (e: MouseEvent) => {
    this.drag = { x: e.clientX, y: e.clientY, moved: 0 };
  };
  private onMove = (e: MouseEvent) => {
    const d = this.drag;
    if (!d) return;
    const r = this.canvas.getBoundingClientRect();
    const s = this.canvas.width / r.width / this.k;
    this.cx -= (e.clientX - d.x) * s;
    this.cy -= (e.clientY - d.y) * s;
    d.moved += Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y);
    d.x = e.clientX;
    d.y = e.clientY;
    this.clamp();
    this.draw();
  };
  private onUp = (e: MouseEvent) => {
    const d = this.drag;
    this.drag = null;
    if (!d || d.moved > 6 || e.target !== this.canvas) return;
    const w = this.toWorld(e);
    const city = cityAt(w.x, w.y, 26 / Math.sqrt(this.zoom));
    this.selCity = city;
    this.selCountry = city ? null : countryAt(w.x, w.y);
    this.dirty = true;
    this.draw();
  };
  private onInfoClick = (e: MouseEvent) => {
    const b = (e.target as HTMLElement).closest('button');
    if (!b) return;
    if (b.dataset.gps) this.onGps(b.dataset.gps as 'airport' | 'ferry');
    if (b.dataset.city) {
      this.selCity = b.dataset.city as CityId;
      this.selCountry = null;
      this.dirty = true;
      this.draw();
    }
  };

  private clamp(): void {
    const hw = WORLD_W / 2 / this.zoom, hh = WORLD_H / 2 / this.zoom;
    this.cx = Math.max(hw, Math.min(WORLD_W - hw, this.cx));
    this.cy = Math.max(hh, Math.min(WORLD_H - hh, this.cy));
  }

  /** Mark the info card stale (visa / cash changed while the map was closed). */
  refresh(): void {
    this.dirty = true;
  }

  draw(): void {
    const size = Math.min(window.innerWidth * 0.66, (window.innerHeight * 0.8 * WORLD_W) / WORLD_H);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = Math.round(size * dpr), H = Math.round(((size * WORLD_H) / WORLD_W) * dpr);
    if (this.canvas.width !== W || this.canvas.height !== H) {
      this.canvas.width = W;
      this.canvas.height = H;
      this.canvas.style.width = `${size}px`;
      this.canvas.style.height = `${(size * WORLD_H) / WORLD_W}px`;
    }
    const g = this.g;
    this.k = (W / WORLD_W) * this.zoom;
    const k = this.k;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#12314a';
    g.fillRect(0, 0, W, H);
    g.setTransform(k, 0, 0, k, W / 2 - this.cx * k, H / 2 - this.cy * k);
    // sea grid
    g.strokeStyle = 'rgba(255,255,255,0.05)';
    g.lineWidth = 1 / k;
    for (let x = 0; x <= WORLD_W; x += 50) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, WORLD_H); g.stroke(); }
    for (let y = 0; y <= WORLD_H; y += 50) { g.beginPath(); g.moveTo(0, y); g.lineTo(WORLD_W, y); g.stroke(); }
    const here = this.ctx.theme.id;
    for (const id of Object.keys(WORLD_COUNTRIES) as CountryId[]) {
      const c = WORLD_COUNTRIES[id];
      g.beginPath();
      c.shape.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.closePath();
      g.fillStyle = LAND[id];
      g.fill();
      g.lineWidth = (id === this.selCountry ? 4 : 2) / Math.sqrt(this.zoom);
      g.strokeStyle = id === this.selCountry ? '#ffd166' : id === CITIES[here].country ? '#cfe8ff' : 'rgba(0,0,0,0.5)';
      g.stroke();
      g.fillStyle = 'rgba(255,255,255,0.55)';
      g.font = `700 ${22 / Math.sqrt(this.zoom)}px Rajdhani, system-ui, sans-serif`;
      g.textAlign = 'center';
      g.fillText(COUNTRIES[id].name.toUpperCase(), c.label.x, c.label.y);
      g.font = `500 ${13 / Math.sqrt(this.zoom)}px Rajdhani, system-ui, sans-serif`;
      g.fillText(`${COUNTRIES[id].currencySymbol} ${COUNTRIES[id].currency}`, c.label.x, c.label.y + 18 / Math.sqrt(this.zoom));
    }
    // routes: flights arc (dashed white), the ferry bows south (dotted green)
    for (const r of this.routes) {
      const a = WORLD_CITIES[r.a], b = WORLD_CITIES[r.b];
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      const bow = r.mode === 'flight' ? -Math.hypot(b.x - a.x, b.y - a.y) * 0.22 : Math.hypot(b.x - a.x, b.y - a.y) * 0.3;
      const active = r.a === here || r.b === here;
      g.setLineDash(r.mode === 'flight' ? [10 / k + 6, 6] : [3, 6]);
      g.lineWidth = (active ? 3 : 1.6) / Math.sqrt(this.zoom);
      g.strokeStyle = r.mode === 'flight' ? (active ? '#ffffff' : 'rgba(255,255,255,0.4)') : active ? '#7dffb0' : 'rgba(125,255,176,0.4)';
      g.beginPath();
      g.moveTo(a.x, a.y);
      g.quadraticCurveTo(mx, my + bow, b.x, b.y);
      g.stroke();
      g.setLineDash([]);
      if (r.mode === 'flight') drawPlaneIcon(g, mx, my + bow / 2, 9 / Math.sqrt(this.zoom), active ? '#ffffff' : '#9fb0c0', Math.atan2(b.y - a.y, b.x - a.x) + Math.PI / 2);
      else {
        g.fillStyle = '#7dffb0';
        g.font = `600 ${12 / Math.sqrt(this.zoom)}px Rajdhani, system-ui, sans-serif`;
        g.fillText('FERRY', mx, my + bow / 2 + 14 / Math.sqrt(this.zoom));
      }
    }
    for (const id of Object.keys(WORLD_CITIES) as CityId[]) {
      const p = WORLD_CITIES[id];
      const s = 1 / Math.sqrt(this.zoom);
      if (id === here) {
        g.beginPath();
        g.arc(p.x, p.y, (15 + Math.sin(performance.now() / 300) * 3) * s, 0, Math.PI * 2);
        g.fillStyle = 'rgba(255, 209, 102, 0.3)';
        g.fill();
      }
      g.beginPath();
      g.arc(p.x, p.y, (id === this.selCity ? 9 : 7) * s, 0, Math.PI * 2);
      g.fillStyle = id === here ? '#ffd166' : '#ffffff';
      g.fill();
      g.lineWidth = (id === this.selCity ? 3.5 : 2) * s;
      g.strokeStyle = id === this.selCity ? '#c77dff' : '#000';
      g.stroke();
      g.fillStyle = '#fff';
      g.font = `700 ${17 * s}px Rajdhani, system-ui, sans-serif`;
      g.textAlign = 'center';
      g.fillText(CITIES[id].name, p.x, p.y - 15 * s);
      if (id === here) {
        g.fillStyle = '#ffd166';
        g.font = `600 ${11 * s}px Rajdhani, system-ui, sans-serif`;
        g.fillText('YOU ARE HERE', p.x, p.y + 24 * s);
      }
    }
    if (this.dirty) {
      this.dirty = false;
      this.renderInfo();
    }
  }

  private renderInfo(): void {
    const ctx = this.ctx;
    const t = ctx.travel.state;
    const here = ctx.theme.id, hereC = ctx.theme.country;
    const A = ctx.travel.airport, F = ctx.travel.ferry;
    const gpsBtns = (ferry: boolean) => `${A ? '<button data-gps="airport">✈ GPS to the airport</button>' : ''}${ferry && F ? '<button data-gps="ferry">⛴ GPS to the ferry pier</button>' : ''}`;
    let h = '';
    if (this.selCity) {
      const c = CITIES[this.selCity], co = COUNTRIES[c.country];
      h = `<h3>${c.name}</h3><p class="muted">${co.name} · ${co.currencySymbol} ${co.currency}<br><i>"${c.tagline}"</i></p>`;
      if (this.selCity === here) {
        h += `<p><b>You are here.</b></p><p><b>Where's the airport?</b> On the east edge of the city (the ✈ icon on the city map and minimap). Walk in through the street doors: check-in, consulate (visas), passport control, Gate 1.</p>${gpsBtns(true)}`;
      } else {
        const i = tripInfo(t, here, this.selCity);
        h += `<p class="${i.papersOk ? 'ok' : 'bad'}">${visaText(t, i.country)}</p>`;
        if (t.illegal[i.country]) h += '<p class="bad">No entry stamp there: security arrests on sight</p>';
        h += '<ul>';
        if (i.flight !== null) h += `<li>✈ Flight: <b>${formatMoney(i.flight, hereC)}</b></li>`;
        if (i.ferry !== null) h += `<li>⛴ Ferry: <b>${formatMoney(i.ferry, hereC)}</b></li>`;
        if (i.flight === null && i.ferry === null) h += '<li>No direct route from here</li>';
        h += `</ul><p><b>How to get there:</b> go to ${ctx.theme.name}'s airport${i.papersOk ? '' : ', get the visa at the consulate counter'}, buy a ticket at check-in, show it at passport control and board at Gate 1.</p>${gpsBtns(i.ferry !== null)}`;
        if (t.visited.includes(this.selCity)) h += '<p class="muted">Visited</p>';
      }
    } else if (this.selCountry) {
      const co = COUNTRIES[this.selCountry];
      h = `<h3>${co.name}</h3><p class="muted">Currency: ${co.currencySymbol} ${co.currency}</p>
        <p class="${visaText(t, this.selCountry).startsWith('Visa needed') || visaText(t, this.selCountry).startsWith('Visa expired') ? 'bad' : 'ok'}">${visaText(t, this.selCountry)}</p>
        <p>Visitors need a visa bought at any airport's consulate counter. Arriving by your own boat skips the border: no entry stamp, and security will be after you.</p>
        <p><b>Cities:</b></p>${countryCities(this.selCountry).map((id) => `<button data-city="${id}">${CITIES[id].name}</button>`).join('')}`;
    } else h = '<p class="muted">Click a city or a country. Drag to pan, scroll to zoom.</p>';
    this.info.innerHTML = h;
  }

  dispose(): void {
    this.canvas.removeEventListener('wheel', this.onWheel);
    this.canvas.removeEventListener('mousedown', this.onDown);
    window.removeEventListener('mousemove', this.onMove);
    window.removeEventListener('mouseup', this.onUp);
    this.info.removeEventListener('click', this.onInfoClick);
    this.canvas.remove();
  }
}
