import { report, type ServiceKind } from '../ai/emergencyLogic';
import type { TroubleKind } from '../ai/streetCrimeLogic';
import * as THREE from 'three';
import type { GameContext, DebugFlags } from './GameContext';
import { VEHICLE_CONFIGS } from '../vehicles/configs';
import { addCrime, clearWanted } from '../ai/wanted';
import type { DistrictId } from '../world/CityGen';
import { districtNames } from '../world/themeHelpers';
import { CITIES, type CityId } from '../world/theme';
import { CHEATS, type CheatId } from './cheatLogic';
import { SIDE_JOBS } from '../missions/sideJobLogic';
import { policeCarFor } from '../vehicles/liveries';
import type { SystemGuard } from './SystemGuard';

/**
 * Dev-only debug overlay: FPS/perf counters, feature toggles, spawners.
 * Enabled in dev builds (F3) or with ?debug=1 in any build.
 */
export class Debug {
  readonly root: HTMLDivElement;
  private fpsEl: HTMLDivElement;
  private statsEl: HTMLPreElement;
  private visible = false;
  private frames = 0;
  private acc = 0;
  fps = 0;
  private lines: THREE.LineSegments | null = null;
  readonly allowed: boolean;
  /** the game's system guards: faults and the slowest systems (set by Game) */
  guards: SystemGuard[] = [];
  private talkN = 0;
  private propN = 0;

  constructor(private ctx: GameContext, container: HTMLElement, startVisible: boolean) {
    this.allowed = import.meta.env.DEV || startVisible;
    this.root = document.createElement('div');
    this.root.className = 'debug';
    this.root.innerHTML = `
      <div id="debug-fps" class="debug-fps">-- fps</div>
      <div class="debug-panel">
        <pre class="debug-stats"></pre>
        <div class="debug-row">${(['godMode', 'infiniteAmmo', 'noPolice', 'noIntercept', 'freezeTime', 'physicsLines'] as (keyof DebugFlags)[])
          .map((k) => `<label><input type="checkbox" data-flag="${k}"> ${k}</label>`)
          .join('')}</div>
        <div class="debug-row">Spawn: ${Object.keys(VEHICLE_CONFIGS).map((k) => `<button data-spawn="${k}">${k}</button>`).join('')}</div>
        <div class="debug-row">Wanted: <button data-w="+">+★</button><button data-w="0">clear</button> Events: <button data-thief="1">thief</button><button data-trouble="mugging">mugging</button><button data-trouble="robbery">robbery</button><button data-trouble="shootout">shootout</button><button data-trouble="brawl">brawl</button><button data-trouble="off">street trouble on/off</button><button data-phone="1">phone</button><button data-fw="1">fireworks</button><button data-meet="1">car meet</button>
          Weather: <button data-weather="clear">clear</button><button data-weather="rain">rain</button><button data-weather="fog">fog</button><button data-strike="1">lightning</button><button data-flood="1">flood roads</button></div>
        <div class="debug-row">Jobs: ${ctx.missions.defs.map((m) => `<button data-mission="${m.id}">${m.title}</button>`).join('')}<button data-mission-skip>skip obj</button><button data-mission-fail>fail</button></div>
        <div class="debug-row">Races: <button data-race>start race</button><button data-race-abort>abort race</button></div>
        <div class="debug-row">Stunts: <button data-nitro>fill nitro</button><button data-stuntpark>go to stunt park</button><button data-sjnext>next stunt jump (at speed)</button><button data-sjzones>jump zones</button><button data-sjreset>reset stunt jumps</button></div>
        <div class="debug-row">Shop: <button data-coins>+100 coins</button> Props: <button data-unbreak>restore streetlights</button> Camera: <button data-camview>next view</button> Radio: <button data-radio>next station</button> Music: <button data-mood="0">calm</button><button data-mood="1">uneasy</button><button data-mood="2">chase</button><button data-mood="auto">auto</button></div>
        <div class="debug-row">Pickups: <button data-pickup="cash">cash</button><button data-pickup="health">health</button><button data-pickup="ammo">ammo</button><button data-pickup="weapon">shotgun drop</button> Melee: <button data-knife>give knife</button><button data-fists>fists</button><button data-brawler>punch test (brawler)</button></div>
        <div class="debug-row">Car: <button data-repair>repair</button><button data-smash>smash front</button><button data-garage>go to respray</button> Progress: <button data-xp>+500 XP</button><button data-stash>go to a stash</button> Air: <button data-helipad>go to helipad</button><button data-map>open map</button><button data-garage2>go to garage</button> Sea: <button data-pier>go to pier</button><button data-island>go to island</button> 911: <button data-svc="fire">fire call</button><button data-svc="medical">medic call</button> <button data-skids>wipe skid marks</button></div>
        <div class="debug-row">US: <button data-gunshop>go to gun shop</button><button data-base>go to base</button><button data-armor>+armour</button> Talk: <button data-talk>talk test</button><label><input type="checkbox" data-barks checked> barks</label></div>
        <div class="debug-row">Food: <button data-food-stall>go to stall</button><button data-food-clinic>go to clinic</button><button data-food-starve>hunger 10</button> Rides: <button data-ride-hail>next to a cab</button><button data-ride-stand>rental stand</button> Worship: <button data-worship>go to nearest</button> Night: <button data-club>go to club</button><button data-pub>go to pub</button><button data-night>set 22:00</button><button data-tipsy>tipsy</button></div>
        <div class="debug-row">Travel: ${Object.values(CITIES).map((c) => `<button data-fly="${c.id}" ${c.id === ctx.theme.id ? 'disabled' : ''}>fly to ${c.name}</button>`).join('')}<button data-visa>give visa</button><button data-airport>go to airport</button><button data-gpsair>GPS: airport</button><button data-gpsline>GPS 3D line on/off</button><button data-worldmap>world map</button><button data-ticket>ticket+visa at passport control</button><button data-illegal>toggle no papers</button></div>
        <div class="debug-row">India kit: <button data-world="mumbai">preview Mayanagri</button><button data-world="bengaluru">preview Udyana Nagara</button><button data-world="sasta">back to Sasta City</button>
          Spawn: <button data-spawn="auto">auto</button><button data-spawn="taxi">taxi</button><button data-spawn="scooter">scooter</button><button data-spawn="hatch">hatch</button><button data-spawn="bus">bus</button>
          <button data-animals>spawn animals</button><label><input type="checkbox" data-strays checked> strays</label><label><input type="checkbox" data-ambience checked> street ambience</label></div>
        <div class="debug-row">India realism: <button data-inpolice>spawn Indian police</button><label><input type="checkbox" data-india-layer="clutter" checked> clutter</label><label><input type="checkbox" data-india-layer="wires" checked> wires</label><label><input type="checkbox" data-chaos checked> traffic chaos</label><label><input type="checkbox" data-crowd checked> crowd</label><label><input type="checkbox" data-birds checked> birds</label><span data-india-extra></span> Events: <button data-event="baraat">baraat</button><button data-event="breakdown">bus breakdown</button><button data-event="cricket">street cricket</button><button data-event="argument">fender-bender</button><button data-event="cow">cow in road</button><label><input type="checkbox" data-events checked> random events</label></div>
        <div class="debug-row">Online: ${import.meta.env.DEV ? '<label><input type="checkbox" data-fakepremium> fake premium (dev only)</label>' : ''}
          Ads (${ctx.ads.providerName}): <button data-adtest="interstitial">test ad break</button><button data-adtest="rewarded">test rewarded ad</button><button data-offer="1">double-pay offer</button><button data-board="1">go to a billboard</button>
          Chat: <button data-chat>talk to nearest ped</button></div>
        <div class="debug-row">Homes: <button data-prop-go>go to next property</button><button data-prop-own>own nearest (free)</button><button data-prop-lv>level +5</button><button data-prop-cash>+$100k</button><button data-prop-roof>go to penthouse roof</button></div>
        <div class="debug-row">Side jobs: ${SIDE_JOBS[ctx.theme.id].map((j, i) => `<button data-sidejob="${i}">${j.name}</button>`).join('')}<button data-sidejob-skip>warp to stop</button><button data-sidejob-end>off duty</button></div>
        <div class="debug-row">Cheats: ${CHEATS.map((c) => `<button data-cheat="${c.id}" title="${c.desc}">${c.code}</button>`).join('')}</div>
        <div class="debug-row">Time <input type="range" min="0" max="24" step="0.25" data-time></div>
        <div class="debug-row">Teleport: ${(Object.entries(districtNames(ctx.theme)) as [DistrictId, string][]).map(([d, name]) => `<button data-tp="${d}">${name}</button>`).join('')}</div>
      </div>`;
    container.appendChild(this.root);
    this.fpsEl = this.root.querySelector('.debug-fps')!;
    this.statsEl = this.root.querySelector('.debug-stats')!;
    this.root.addEventListener('change', (e) => {
      const t = e.target as HTMLInputElement;
      if (t.dataset.flag) ctx.debug[t.dataset.flag as keyof DebugFlags] = t.checked;
      if (t.dataset.barks !== undefined && ctx.dialogue) ctx.dialogue.enabled = t.checked;
      if (t.dataset.strays !== undefined) ctx.animals.enabled = t.checked;
      if (t.dataset.indiaLayer && ctx.city.india) ctx.city.india.setLayerVisible(t.dataset.indiaLayer as "clutter" | "wires", t.checked);
      if (t.dataset.chaos !== undefined) ctx.traffic.chaos = t.checked;
      if (t.dataset.events !== undefined && ctx.roadEvents) ctx.roadEvents.enabled = t.checked;
      if (t.dataset.crowd !== undefined && ctx.crowd) ctx.crowd.enabled = t.checked;
      if (t.dataset.birds !== undefined && ctx.birds) ctx.birds.enabled = t.checked;
      if (t.dataset.ambience !== undefined && ctx.ambience) ctx.ambience.enabled = t.checked;
      if (t.dataset.fakepremium !== undefined && import.meta.env.DEV && ctx.online) {
        ctx.online.fakePremium = t.checked;
        ctx.hud.toast(t.checked ? 'Fake premium ON (client only)' : 'Fake premium OFF', 'info');
      }
    });
    this.root.addEventListener('input', (e) => {
      const t = e.target as HTMLInputElement;
      if (t.dataset.time !== undefined) ctx.env.timeOfDay = Number(t.value);
    });
    this.root.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (!b) return;
      if (b.dataset.spawn) this.queue(() => this.spawnVehicle(b.dataset.spawn!));
      if (b.dataset.animals !== undefined) this.queue(() => ctx.animals.debugSpawnAround());
      if (b.dataset.event) this.queue(() => {
        const ok = ctx.roadEvents?.start(b.dataset.event as 'cow') ?? false;
        ctx.hud.toast(ok ? `Road event: ${b.dataset.event} (40-90 m away)` : 'No road event here (Indian cities only / no free road)', 'info');
      });
      if (b.dataset.inpolice !== undefined) this.queue(() => {
        // the city's patrol jeep 8 m ahead with an officer in khaki beside it
        const p = ctx.player.position, yaw = ctx.cameraRig.yaw;
        const x = p.x + Math.sin(yaw) * 8, z = p.z + Math.cos(yaw) * 8;
        const id = ctx.theme.country === 'india' ? policeCarFor(ctx.theme.id) : 'policeJeep';
        ctx.vehicles.spawn(id, x, z, yaw + Math.PI / 2);
        ctx.peds.spawnCop(x + Math.cos(yaw) * 2.5, z - Math.sin(yaw) * 2.5);
      });
      if (b.dataset.world) {
        // reload into another city (the WORLD loader reads ?world=<cityId>)
        const u = new URL(location.href);
        u.searchParams.set('world', b.dataset.world);
        u.searchParams.set('autostart', '1');
        location.href = u.toString();
      }
      if (b.dataset.meet) {
        if (!ctx.carMeet?.trigger()) ctx.hud.toast('Car meets are a Sasta City thing', 'info');
        return;
      }
      if (b.dataset.flood) {
        ctx.waterlog?.flood();
        return;
      }
      if (b.dataset.strike) {
        ctx.env.strike();
        return;
      }
      if (b.dataset.fw) {
        ctx.fireworks.showFor = 20;
        return;
      }
      if (b.dataset.phone) {
        ctx.phone.toggle();
        return;
      }
      if (b.dataset.trouble === 'off') ctx.hud.toast(`Street trouble ${(ctx.street.enabled = !ctx.street.enabled) ? 'on' : 'off'}`, 'info');
      else if (b.dataset.trouble && !ctx.street.trigger(b.dataset.trouble as TroubleKind)) ctx.hud.toast('No room for that here', 'info');
      if (b.dataset.offer) ctx.offers.jobDone(200);
      if (b.dataset.board) {
        const s = ctx.billboards.spots[Math.floor(Math.random() * ctx.billboards.spots.length)];
        if (s) ctx.player.teleport(s.x - s.ox * 0.8 + (s.oz ? 12 : 0), s.z - s.oz * 0.8 + (s.ox ? 12 : 0));
      }
      if (b.dataset.thief) {
        if (!ctx.thief.trigger()) ctx.hud.toast('No one nearby to play the thief', 'info');
        return;
      }
      if (b.dataset.w === '+') {
        addCrime(ctx.wanted, 'copAssault', 1.5);
        ctx.bus.emit('wantedChanged', { stars: ctx.wanted.stars });
      }
      if (b.dataset.w === '0') clearWanted(ctx.wanted);
      if (b.dataset.weather) {
        ctx.settings.weather = b.dataset.weather as 'clear';
      }
      if (b.dataset.adtest) {
        const kind = b.dataset.adtest as 'interstitial' | 'rewarded';
        void ctx.ads.debugBreak(kind).then((r) => ctx.hud.toast(`[ads] ${kind}: shown ${r.shown !== false}, completed ${r.completed}`, 'info'));
      }
      if (b.dataset.chat !== undefined) ctx.input.simulate('talk', 50);
      if (b.dataset.nitro !== undefined) ctx.stunts.state.nitro = 1;
      if (b.dataset.coins !== undefined) ctx.player.coins += 100;
      if (b.dataset.xp !== undefined) ctx.bus.emit('xp', { amount: 500, label: 'Debug' });
      if (b.dataset.repair !== undefined) ctx.player.vehicle?.repair();
      if (b.dataset.smash !== undefined) {
        const v = ctx.player.vehicle;
        if (v) {
          v.breakParts(0, 1, 30);
          v.applyDamage(15, true);
        }
      }
      if (b.dataset.garage !== undefined) this.queue(() => {
        const g = ctx.respray.defs[0];
        // line up 25 m in front of the open side, facing in
        const x = g.x + Math.sin(g.yaw) * 25, z = g.z + Math.cos(g.yaw) * 25;
        const pv = ctx.player.inVehicle ? ctx.player.vehicle : null;
        if (pv) pv.placeAt(x, 1.2, z, g.yaw + Math.PI);
        else ctx.player.teleport(x, z);
      });
      if (b.dataset.helipad !== undefined) this.queue(() => {
        const pad = ctx.helipads.pads[0];
        if (!ctx.player.inVehicle) ctx.player.teleport(pad.x + 2.5, pad.z);
      });
      if (b.dataset.map !== undefined) ctx.map.setOpen(true);
      if (b.dataset.fly) this.queue(() => ctx.travel.debugFlyTo(b.dataset.fly as CityId));
      if (b.dataset.visa !== undefined) ctx.travel.debugGiveVisa();
      if (b.dataset.airport !== undefined) this.queue(() => ctx.travel.debugGotoAirport());
      if (b.dataset.gpsair !== undefined) ctx.map.quickSet('airport');
      if (b.dataset.gpsline !== undefined) ctx.gps.line3d = !ctx.gps.line3d;
      if (b.dataset.worldmap !== undefined) {
        ctx.map.setOpen(true);
        ctx.map.setTab('world');
      }
      if (b.dataset.ticket !== undefined) this.queue(() => ctx.travel.debugTicket());
      if (b.dataset.illegal !== undefined) ctx.travel.debugToggleIllegal();
      if (b.dataset.skids !== undefined) ctx.skids.clear();
      if (b.dataset.svc) this.queue(() => {
        // a call 25 m ahead of the player that's already waited out the response delay
        const p = ctx.player.position;
        const y = ctx.cameraRig.yaw;
        report(ctx.emergency.dispatch, b.dataset.svc as ServiceKind, p.x + Math.sin(y) * 25, p.z + Math.cos(y) * 25, ctx.time - 30);
      });
      if (b.dataset.pier !== undefined) this.queue(() => {
        const p = ctx.city.harbor.piers[0];
        if (ctx.player.inVehicle) return;
        ctx.player.teleport(p.x, p.z0 + 12);
      });
      if (b.dataset.island !== undefined) this.queue(() => {
        const is = ctx.city.harbor.island;
        if (ctx.player.inVehicle) return;
        ctx.player.teleport(is.x - 6, is.z + 6, is.top);
      });
      if (b.dataset.garage2 !== undefined) this.queue(() => {
        const s = ctx.garage.spot;
        if (!s) return;
        const pv = ctx.player.inVehicle ? ctx.player.vehicle : null;
        if (pv) pv.placeAt(s.x, 1, s.z, s.yaw);
        else ctx.player.teleport(s.x + 3, s.z);
      });
      if (b.dataset.stash !== undefined) this.queue(() => {
        const it = ctx.pickups.items.find((p) => p.active && p.kind === 'coin' && p.y < 1);
        if (it) ctx.player.teleport(it.x + 3, it.z);
      });
      if (b.dataset.unbreak !== undefined) {
        ctx.breakables.restoreAll();
        ctx.streetProps.restoreAll();
      }
      if (b.dataset.camview !== undefined) ctx.cameraRig.cycleView();
      if (b.dataset.mood !== undefined) ctx.audio.forceMood = b.dataset.mood === 'auto' ? null : (Number(b.dataset.mood) as 0 | 1 | 2);
      if (b.dataset.radio !== undefined) ctx.hud.toast(ctx.audio.radioNext(), 'info');
      if (b.dataset.stuntpark !== undefined) this.queue(() => ctx.stuntPark.debugGotoPark());
      if (b.dataset.sjnext !== undefined) this.queue(() => ctx.stuntPark.debugNextJump());
      if (b.dataset.sjzones !== undefined) ctx.stuntPark.toggleZones();
      if (b.dataset.sjreset !== undefined) ctx.stuntPark.debugReset();
      if (b.dataset.pickup) {
        const p = ctx.player.position;
        const yaw = ctx.cameraRig.yaw;
        const it = ctx.pickups.spawn(b.dataset.pickup as 'cash', p.x + Math.sin(yaw) * 4, p.y, p.z + Math.cos(yaw) * 4, b.dataset.pickup === 'health' ? 25 : b.dataset.pickup === 'cash' ? 100 : 1);
        if (it && b.dataset.pickup === 'weapon') it.tag = 2; // shotgun
      }
      if (b.dataset.knife !== undefined) this.queue(() => {
        ctx.combat.meleeOwned.knife = true;
        ctx.combat.equip('knife');
      });
      if (b.dataset.fists !== undefined) this.queue(() => ctx.combat.equip('fists'));
      if (b.dataset.brawler !== undefined) this.queue(() => {
        // an unarmed civilian 3 m ahead who wants a fist fight
        const p = ctx.player.position;
        const yaw = ctx.cameraRig.yaw;
        ctx.combat.equip('fists');
        ctx.peds.debugSpawnBrawler(p.x + Math.sin(yaw) * 3, p.z + Math.cos(yaw) * 3);
      });
      if (b.dataset.gunshop !== undefined) this.queue(() => (ctx.gunShop ? ctx.gunShop.debugGoto() : ctx.hud.toast('No gun shop in this city', 'info')));
      if (b.dataset.rideHail !== undefined) this.queue(() => ctx.rides.debugHail());
      if (b.dataset.rideStand !== undefined) this.queue(() => ctx.rides.debugGotoStand());
      if (b.dataset.worship !== undefined) this.queue(() => ctx.worship.debugGoto());
      if (b.dataset.club !== undefined) this.queue(() => ctx.nightlife.debugGoto('club'));
      if (b.dataset.pub !== undefined) this.queue(() => ctx.nightlife.debugGoto('pub'));
      if (b.dataset.night !== undefined) this.queue(() => { ctx.env.timeOfDay = 22; });
      if (b.dataset.tipsy !== undefined) this.queue(() => { ctx.player.tipsy = 1; });
      if (b.dataset.foodStall !== undefined) this.queue(() => ctx.food.debugGoto('stall'));
      if (b.dataset.foodClinic !== undefined) this.queue(() => ctx.food.debugGoto('clinic'));
      if (b.dataset.foodStarve !== undefined) this.queue(() => { ctx.player.hunger = 10; ctx.player.health = 50; });
      if (b.dataset.base !== undefined) this.queue(() => (ctx.militaryBase ? ctx.militaryBase.debugGoto() : ctx.hud.toast('No military base in this city', 'info')));
      if (b.dataset.armor !== undefined) ctx.player.armor = 100;
      if (b.dataset.talk !== undefined) this.queue(() => ctx.dialogue?.debugTalk(this.talkN++));
      if (b.dataset.mission) ctx.missions.start(b.dataset.mission);
      if (b.dataset.race !== undefined) this.queue(() => ctx.races.debugStart());
      if (b.dataset.raceAbort !== undefined) this.queue(() => ctx.races.debugAbort());
      if (b.dataset.missionSkip !== undefined) ctx.missions.skipObjective();
      if (b.dataset.missionFail !== undefined) ctx.missions.abort();
      if (b.dataset.propGo !== undefined) this.queue(() => {
        const s = ctx.properties.sites[this.propN++ % ctx.properties.sites.length];
        if (ctx.player.inVehicle && ctx.player.vehicle) ctx.player.vehicle.placeAt(s.door.x, 1.2, s.door.z, s.door.yaw);
        else ctx.player.teleport(s.door.x, s.door.z);
        ctx.hud.toast(`Property: ${ctx.properties.def(s.id).name}`, 'info');
      });
      if (b.dataset.propOwn !== undefined) this.queue(() => {
        const p = ctx.player.position;
        let best = ctx.properties.sites[0], bd = Infinity;
        for (const s of ctx.properties.sites) { const d = Math.hypot(s.door.x - p.x, s.door.z - p.z); if (d < bd) { bd = d; best = s; } }
        ctx.hud.toast(ctx.properties.buy(best.id, true).msg, 'info');
      });
      if (b.dataset.sidejob) this.queue(() => ctx.sideJobs.debugStart(Number(b.dataset.sidejob)));
      if (b.dataset.sidejobSkip !== undefined) this.queue(() => ctx.sideJobs.debugSkip());
      if (b.dataset.sidejobEnd !== undefined) this.queue(() => ctx.sideJobs.end('Off duty (debug)'));
      if (b.dataset.cheat) this.queue(() => ctx.cheats.apply(b.dataset.cheat as CheatId));
      if (b.dataset.propRoof !== undefined) this.queue(() => ctx.properties.debugGotoRoof());
      if (b.dataset.propLv !== undefined) ctx.progress.state.level += 5;
      if (b.dataset.propCash !== undefined) ctx.player.money += 100_000;
      if (b.dataset.tp) this.queue(() => this.teleport(b.dataset.tp as DistrictId));
    });
    this.setVisible(startVisible && this.allowed);
  }

  /** actions that touch physics run on the next fixed step */
  private pending: (() => void)[] = [];
  private queue(fn: () => void): void {
    this.pending.push(fn);
  }
  fixedUpdate(): void {
    while (this.pending.length) this.pending.shift()!();
  }

  private spawnVehicle(id: string): void {
    const p = this.ctx.player;
    const yaw = this.ctx.cameraRig.yaw;
    const x = p.position.x + Math.sin(yaw) * 6, z = p.position.z + Math.cos(yaw) * 6;
    this.ctx.vehicles.spawn(id, x, z, yaw + Math.PI / 2);
  }

  private teleport(d: DistrictId): void {
    const L = this.ctx.layout;
    const b = L.blocks.find((bb) => bb.district === d);
    if (!b) return;
    if (this.ctx.player.inVehicle && this.ctx.player.vehicle) {
      this.ctx.player.vehicle.placeAt(b.minX - L.roadWidth / 4, 1.2, (b.minZ + b.maxZ) / 2, 0);
    } else this.ctx.player.teleport(b.minX - L.roadWidth / 2 + 2, (b.minZ + b.maxZ) / 2);
    this.ctx.interiors.reset();
  }

  toggle(): void {
    if (this.allowed) this.setVisible(!this.visible);
  }

  setVisible(v: boolean): void {
    this.visible = v;
    for (const g of this.guards) g.profile = v;
    this.root.classList.toggle('show', v);
  }

  update(dt: number): void {
    this.frames++;
    this.acc += dt;
    if (this.acc >= 0.5) {
      this.fps = this.frames / this.acc;
      this.frames = 0;
      this.acc = 0;
      const showFps = this.visible || this.ctx.settings.showFps;
      this.fpsEl.style.display = showFps ? '' : 'none';
      this.fpsEl.textContent = `${this.fps.toFixed(0)} fps`;
      if (this.visible) {
        const ctx = this.ctx;
        const info = ctx.renderer.info;
        const p = ctx.player.position;
        const g = (window as unknown as { __game?: { dynRes: { scale: number } } }).__game;
        this.statsEl.textContent = [
          `render scale ${g ? Math.round(g.dynRes.scale * 100) : 100}%  quality ${this.ctx.settings.quality} (${this.ctx.settings.qualityMode})`,
          `frame ${(1000 / Math.max(1, this.fps)).toFixed(1)} ms  calls ${info.render.calls}  tris ${(info.render.triangles / 1000).toFixed(0)}k`,
          `bodies ${ctx.physics.world.bodies.len()}  colliders ${ctx.physics.world.colliders.len()}`,
          `city ${ctx.theme.name} (${ctx.theme.id})  strays ${ctx.animals.activeCount}${ctx.crowd ? `  crowd ${ctx.crowd.count} (drawn ${ctx.crowd.drawn})` : ''}`,
          `vehicles ${ctx.vehicles.list.length} (traffic ${ctx.traffic.cars.length}, police ${ctx.police.cars.length})  peds ${ctx.peds.activeCount}`,
          `wanted ★${ctx.wanted.stars} heat ${ctx.wanted.heat.toFixed(0)} unseen ${ctx.wanted.unseenTime.toFixed(1)}s seen ${ctx.wanted.seen}`,
          `pos ${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)}  mode ${ctx.player.mode}`,
          `time ${ctx.env.timeOfDay.toFixed(2)}h  weather ${ctx.env.weather}  wet ${ctx.env.wet.toFixed(2)}`,
          ...this.guards.map((x) => x.report()),
          ctx.player.vehicle ? `speed ${(ctx.player.vehicle.speed * 3.6).toFixed(0)} km/h  hp ${ctx.player.vehicle.health.toFixed(0)}` : '',
        ].join('\n');
      }
    }
    this.updateLines();
  }

  private updateLines(): void {
    const on = this.ctx.debug.physicsLines;
    if (!on) {
      if (this.lines) this.lines.visible = false;
      return;
    }
    const buf = this.ctx.physics.world.debugRender();
    if (!this.lines) {
      this.lines = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ vertexColors: true, depthTest: true }));
      this.lines.frustumCulled = false;
      this.ctx.scene.add(this.lines);
    }
    this.lines.visible = true;
    const g = this.lines.geometry;
    g.setAttribute('position', new THREE.BufferAttribute(buf.vertices, 3));
    g.setAttribute('color', new THREE.BufferAttribute(buf.colors, 4));
  }

  dispose(): void {
    this.root.remove();
    if (this.lines) {
      this.ctx.scene.remove(this.lines);
      this.lines.geometry.dispose();
    }
  }
}
