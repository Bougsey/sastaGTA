import * as THREE from 'three';
import { TouchControls } from './ui/TouchControls';
import { applyLookToAppearance, recolorModel } from './progress/lookApply';
import { loadProfile, saveProfile } from './progress/profileStore';
import { dayNumber, visit } from './progress/streakLogic';
import { PLAYER_APPEARANCE } from './character/CharacterRig';
import { Bribe } from './ai/Bribe';
import { Thief } from './ai/Thief';
import { Fireworks } from './fx/Fireworks';
import { GullyCricket } from './world/GullyCricket';
import { NewsFlash } from './news/NewsFlash';
import { Vigilante } from './missions/Vigilante';
import { CarMeet } from './world/CarMeet';
import { Waterlogging } from './world/Waterlogging';
import { renderDashboard } from './ui/ProfileDashboard';
import type { GameContext } from './core/GameContext';
import { EventBus } from './core/EventBus';
import { FixedLoop } from './core/FixedLoop';
import { Input } from './core/Input';
import { Physics } from './core/Physics';
import { effectiveProfile, saveSettings, safeStorage, type Settings } from './core/Settings';
import { Debug } from './core/Debug';
import { assetTier, DynamicRes, probeNet } from './core/deviceProbe';
import { setTextureTier } from './world/textures';
import { onIsland, onPier } from './world/harborLogic';
import { generateCity, districtAt, insideBuilding, nearestNode, type DistrictId } from './world/CityGen';
import { City } from './world/City';
import { Environment } from './world/Environment';
import { Interiors } from './world/Interiors';
import { Effects } from './fx/Effects';
import { AudioSystem } from './audio/AudioSystem';
import { HUD } from './ui/HUD';
import { Menu } from './ui/Menu';
import { addCrime, clearWanted, createWanted, noteSighting, ON_FOOT } from './ai/wanted';
import { Player } from './character/Player';
import { CameraRig } from './character/CameraRig';
import { VehicleManager } from './vehicles/VehicleManager';
import { Pedestrians } from './ai/Pedestrians';
import { Traffic } from './ai/Traffic';
import { Army } from './ai/Army';
import { airArrival } from './ai/armyLogic';
import { AIRSPACE_STARS, heatFor } from './ai/wanted';
import { Police } from './ai/Police';
import { Combat } from './combat/Combat';
import { WEAPONS, WEAPON_ORDER } from './combat/weapons/configs';
import { createWeaponState } from './combat/weapons/WeaponState';
import { AdManager } from './ads/AdManager';
import { createAdProvider } from './ads/providers';
import { NpcChat } from './dialogue/NpcChat';
import type { OnlineServices } from './online/types';
import { SaveSystem, SAVE_VERSION, type SaveData } from './save/SaveSystem';
import { explosionDamage } from './vehicles/damage';
import type { Vehicle } from './vehicles/Vehicle';
import { preloadCharacterModel } from './character/CharacterAssets';
import { preloadVehicleModels } from './vehicles/vehicleModels';
import { preloadKits } from './world/kitModels';
import { MissionManager } from './missions/MissionManager';
import { Pickups } from './world/Pickups';
import { Ramps } from './world/Ramps';
import { Breakables } from './world/Breakables';
import { ShopSystem } from './shop/ShopSystem';
import { SkidMarks } from './fx/SkidMarks';
import { Debris } from './fx/Debris';
import { Respray } from './world/Respray';
import { Helipads } from './world/Helipads';
import { StreetProps } from './world/StreetProps';
import { Garage } from './world/Garage';
import { Food } from './world/Food';
import { Worship } from './world/Worship';
import { Nightlife } from './world/Nightlife';
import { Rides } from './world/Rides';
import { Phone } from './ui/Phone';
import { Properties } from './world/Properties';
import { Cheats } from './core/Cheats';
import { SideJobs } from './missions/SideJobs';
import { HarborSystem } from './world/HarborSystem';
import { cityTheme, type CityId } from './world/theme';
import { layoutParams } from './world/themeHelpers';
import { packIndianLots } from './world/india/density';
import { Travel } from './world/Travel';
import { airportLayout } from './world/airportLogic';
import type { ArrivalKind } from './world/travelLogic';
import { VEHICLE_CONFIGS } from './vehicles/configs';
import { resolveVehicleId } from './vehicles/resolveVehicle';
import { Animals } from './ai/Animals';
import { IndiaAmbience } from './world/india/IndiaAmbience';
import { AmbientCrowd } from './ai/AmbientCrowd';
import { Birds } from './ai/Birds';
import { RoadEvents } from './ai/RoadEvents';
import { StuntPark } from './world/StuntPark';
import { Emergency } from './ai/Emergency';
import { StreetRaces } from './missions/StreetRaces';
import { PhotoMode } from './ui/PhotoMode';
import { MapView } from './ui/MapView';
import { Gps } from './gps/Gps';
import { WeaponWheel } from './ui/WeaponWheel';
import { ProgressSystem } from './progress/ProgressSystem';
import { StuntSystem } from './vehicles/StuntSystem';
import { GunShop } from './world/GunShop';
import { MilitaryBase } from './world/MilitaryBase';
import { Dialogue } from './ai/Barks';

export type Scenario = 'drive-test' | 'shoot-test' | 'chase-test' | 'night' | 'rain' | null;

export interface GameOptions {
  settings: Settings;
  save: SaveData | null;
  scenario: Scenario;
  debug: boolean;
  vehicle?: string;
  /** city to load (default: the save's city, else Sasta City) */
  city?: CityId;
  /** set when this load is the end of a trip: where the player turns up */
  arrival?: ArrivalKind | null;
  onQuit: () => void;
  /** a trip was booked: the game saved `save` (already pointing at the new city); reload into it */
  onTravel?: (save: SaveData, how: ArrivalKind) => void;
  onProgress?: (p: number, label: string) => void;
  /** accounts / cloud saves / premium (title screen's OnlineHub) */
  online?: OnlineServices | null;
}

const _v = new THREE.Vector3();

export class Game {
  readonly ctx: GameContext;
  private loop = new FixedLoop(1 / 60);
  private raf = 0;
  private last = 0;
  private bloomPass: { threshold: number; strength: number } | null = null;
  private composer: { render(dt?: number): void; setSize(w: number, h: number): void; setPixelRatio?(r: number): void; dispose?(): void } | null = null;
  readonly dynRes = new DynamicRes();
  /** on-screen controls on phones / tablets (null on desktop) */
  private touch: TouchControls | null = null;
  private basePixelRatio = 1;
  private menu!: Menu;
  private debugUI!: Debug;
  private saves = new SaveSystem(safeStorage());
  private offs: (() => void)[] = [];
  private deathShown = false;
  /** the canvas is greyed out for the death moment */
  private deathGrey = false;
  private autosaveTimer = 90;
  private pendingFixed: (() => void)[] = [];
  private running = false;
  private lastPauseChange = 0;
  readonly input: Input;

  private constructor(private container: HTMLElement, private opts: GameOptions, ctx: GameContext) {
    this.ctx = ctx;
    this.input = ctx.input;
  }

  static async create(container: HTMLElement, opts: GameOptions): Promise<Game> {
    const progress = opts.onProgress ?? (() => {});
    progress(0.05, 'Starting physics');
    const physics = await Physics.create();
    const quality = effectiveProfile(opts.settings);
    // what to download for this device / connection (half-size textures, no photo sky on weak ones)
    const tier = assetTier(opts.settings.quality, probeNet());
    setTextureTier(tier.textures);
    Environment.hdrSky = tier.hdrSky;

    const renderer = new THREE.WebGLRenderer({ antialias: opts.settings.quality !== 'low', powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, quality.pixelRatio));
    const basePixelRatio = renderer.getPixelRatio();
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1;
    renderer.shadowMap.enabled = quality.shadows;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.info.autoReset = false; // count draw calls across all composer passes
    renderer.domElement.className = 'game-canvas';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(opts.settings.fov, window.innerWidth / window.innerHeight, 0.1, 1200);
    const bus = new EventBus();
    const input = new Input(renderer.domElement);
    // the city comes from the theme (seed + grid); ?size=N (dev) overrides the grid size
    const theme = cityTheme(opts.city ?? opts.save?.city);
    const sizeParam = new URLSearchParams(location.search).get('size');
    const layout = generateCity(layoutParams(theme, sizeParam === null ? null : Number(sizeParam)));
    // Indian cities: lots packed edge to edge, 0.5-2 m alleys (world/india/density)
    if (theme.country === 'india') packIndianLots(layout, theme);

    const ctx = {
      scene, camera, renderer, physics, bus, input, layout, quality,
      settings: opts.settings,
      wanted: createWanted(),
      debug: { godMode: false, infiniteAmmo: false, physicsLines: false, freezeTime: false, noPolice: false, noIntercept: false },
      time: 0, alpha: 0, paused: false, theme,
      ads: new AdManager(createAdProvider(opts.online?.premium ?? false)),
      online: opts.online ?? undefined,
    } as unknown as GameContext;
    const game = new Game(container, opts, ctx);
    game.basePixelRatio = basePixelRatio;
    if (TouchControls.wanted()) {
      game.touch = new TouchControls(ctx.input, container);
      game.touch.setScale(opts.settings.touchScale);
    }

    // ready-made building kits for this city (the US suburbs use real house models)
    if (theme.country === 'usa' && opts.settings.quality !== 'low') await preloadKits(['us-house', 'us-shop', 'us-warehouse']);
    progress(0.15, 'Laying roads');
    ctx.city = new City(ctx);
    ctx.effects = new Effects(ctx);
    ctx.debris = new Debris(ctx);
    ctx.skids = new SkidMarks(ctx);
    ctx.audio = new AudioSystem(ctx);
    // Sasta Pass: no ads; game audio pauses while an ad plays
    ctx.ads.isPremium = () => !!ctx.online?.premium;
    ctx.ads.onAdActive = (on) => ctx.audio.suspend(on || ctx.paused);
    ctx.hud = new HUD(ctx, container);
    ctx.env = new Environment(ctx);
    ctx.interiors = new Interiors(ctx);

    // Build the district the player starts in first, then the rest (yielding so the loader can paint).
    const start = opts.arrival === 'airport' ? airportLayout(layout).arrival : opts.save ? opts.save.player : { x: layout.spawn.x, z: layout.spawn.z };
    const first = districtAt(layout, start.x, start.z);
    const order: DistrictId[] = [first, ...(['downtown', 'suburbs', 'industrial', 'waterfront'] as DistrictId[]).filter((d) => d !== first)];
    for (let i = 0; i < order.length; i++) {
      progress(0.2 + (i / order.length) * 0.6, `Building ${order[i]}`);
      await new Promise((r) => setTimeout(r, 0));
      ctx.city.buildDistrict(order[i]);
    }

    ctx.ramps = new Ramps(ctx);
    ctx.respray = new Respray(ctx);
    ctx.streetProps = new StreetProps(ctx);
    ctx.breakables = new Breakables(ctx);
    progress(0.82, 'Loading characters');
    // detailed skinned humans only on High (each one is its own animated mesh); Medium / Low keep the instanced ones
    // the player always gets the real skinned model (one character is cheap); crowds only on High
    await preloadCharacterModel(true, opts.settings.quality === 'high');
    await preloadVehicleModels();
    progress(0.85, 'Spawning citizens');
    ctx.cameraRig = new CameraRig(ctx);
    ctx.vehicles = new VehicleManager(ctx);
    ctx.combat = new Combat(ctx);
    ctx.player = new Player(ctx, layout.spawn.x - 4.5, layout.spawn.z, Math.PI);
    ctx.cameraRig.yaw = Math.PI;
    ctx.peds = new Pedestrians(ctx);
    ctx.chat = new NpcChat(ctx, container);
    ctx.traffic = new Traffic(ctx);
    ctx.police = new Police(ctx);
    ctx.army = new Army(ctx);
    ctx.missions = new MissionManager(ctx);
    ctx.pickups = new Pickups(ctx);
    ctx.stunts = new StuntSystem(ctx);
    ctx.shop = new ShopSystem(ctx);
    ctx.progress = new ProgressSystem(ctx, container);
    ctx.helipads = new Helipads(ctx);
    ctx.garage = new Garage(ctx);
    ctx.properties = new Properties(ctx, container);
    ctx.cheats = new Cheats(ctx);
    ctx.sideJobs = new SideJobs(ctx, container);
    ctx.bribe = new Bribe(ctx);
    ctx.thief = new Thief(ctx);
    ctx.fireworks = new Fireworks(ctx);
    ctx.cricket = new GullyCricket(ctx, container);
    ctx.news = new NewsFlash(ctx, container);
    ctx.vigilante = new Vigilante(ctx);
    ctx.carMeet = ctx.theme.country === 'india' ? null : new CarMeet(ctx);
    ctx.waterlog = ctx.theme.country === 'india' ? new Waterlogging(ctx) : null;
    ctx.food = new Food(ctx);
    ctx.worship = new Worship(ctx);
    ctx.nightlife = new Nightlife(ctx);
    ctx.rides = new Rides(ctx, container);
    ctx.phone = new Phone(ctx, container);
    ctx.harbor = new HarborSystem(ctx);
    ctx.stuntPark = new StuntPark(ctx);
    ctx.travel = new Travel(ctx);
    ctx.travel.onDepart = (to, how) => game.depart(to, how);
    // a light plane on the apron of every airport: steal it and fly
    if (ctx.travel.airport) {
      const lp = ctx.travel.airport.lightPlane;
      ctx.vehicles.spawn('plane', lp.x, lp.z, lp.yaw, 0xf4f2ea);
    }
    ctx.emergency = new Emergency(ctx);
    ctx.races = new StreetRaces(ctx);
    // US-city content (gated by the theme) and talking peds
    if (ctx.theme.landmarks.gunShop) ctx.gunShop = new GunShop(ctx, container);
    if (ctx.theme.landmarks.militaryBase) ctx.militaryBase = new MilitaryBase(ctx);
    ctx.dialogue = new Dialogue(ctx, container);
    ctx.map = new MapView(ctx, container, () => ctx.hud.cityMap, 70);
    ctx.gps = new Gps(ctx);
    ctx.photo = new PhotoMode(ctx, container);
    ctx.weaponWheel = new WeaponWheel(ctx, container);
    ctx.animals = new Animals(ctx);
    ctx.ambience = ctx.theme.country === 'india' ? new IndiaAmbience(ctx) : null;
    // India: ambient crowds at the busy places, birds on the wires (null in the US-like city)
    ctx.crowd = ctx.theme.country === 'india' ? new AmbientCrowd(ctx) : null;
    ctx.birds = ctx.theme.country === 'india' ? new Birds(ctx) : null;
    ctx.roadEvents = ctx.theme.country === 'india' ? new RoadEvents(ctx) : null;
    ctx.vehicles.spawnParked(26);
    // a car waiting right next to the spawn point
    ctx.vehicles.spawn(opts.vehicle ?? resolveVehicleId(theme.country === 'usa' ? 'super' : 'hatch', VEHICLE_CONFIGS), layout.spawn.x, layout.spawn.z - 8, Math.PI, 0xe23a2e);
    // and a motorbike beside it
    ctx.vehicles.spawn('bike', layout.spawn.x + 3.4, layout.spawn.z - 7, Math.PI, 0xd8262b);

    if (quality.bloom) {
      progress(0.92, 'Post-processing');
      await game.setupBloom();
    }
    game.setupUI();
    game.wireEvents();
    if (opts.save) game.applySave(opts.save);
    if (opts.arrival) game.placeArrival(opts.arrival);
    game.applyScenario(opts.scenario);
    window.addEventListener('resize', game.onResize);
    if (import.meta.env.DEV || opts.debug) (window as unknown as { __game: Game }).__game = game;
    progress(1, 'Ready');
    return game;
  }

  // ------------------------------------------------------------------ setup
  private async setupBloom(): Promise<void> {
    const [{ EffectComposer }, { RenderPass }, { UnrealBloomPass }, { OutputPass }] = await Promise.all([
      import('three/examples/jsm/postprocessing/EffectComposer.js'),
      import('three/examples/jsm/postprocessing/RenderPass.js'),
      import('three/examples/jsm/postprocessing/UnrealBloomPass.js'),
      import('three/examples/jsm/postprocessing/OutputPass.js'),
    ]);
    const { renderer, scene, camera } = this.ctx;
    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    const size = renderer.getSize(new THREE.Vector2());
    const bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.4, 0.35, 0.95);
    composer.addPass(bloom);
    this.bloomPass = bloom;
    composer.addPass(new OutputPass());
    this.composer = composer;
  }

  private setupUI(): void {
    const ctx = this.ctx;
    this.debugUI = new Debug(ctx, this.container, this.opts.debug);
    this.menu = new Menu(this.container, ctx.settings, {
      resume: () => this.setPaused(false),
      save: () => this.save(),
      load: () => {
        const s = this.saves.load();
        if (!s) return false;
        this.pendingFixed.push(() => this.applySave(s));
        return true;
      },
      quit: () => {
        this.save();
        this.opts.onQuit();
      },
      refillAd: () =>
        ctx.ads.request('refillAmmo').then((r) => {
          if (r.rewarded) for (const id of WEAPON_ORDER) if (ctx.combat.owned[id]) ctx.combat.states[id].reserve = WEAPONS[id].maxReserve;
          if (r.rewarded) return r.skippedReason === 'premium' ? 'Ammo refilled (Sasta Pass: no ad)' : 'Ammo refilled';
          return r.skippedReason === 'cooldown' ? 'Not yet: try again in a minute' : r.shown ? 'Ad closed early: no refill' : 'No ad available right now';
        }),
      renderProfile: (panel) =>
        renderDashboard(panel, {
          storage: safeStorage(),
          online: ctx.online,
          allowImport: false,
          onLook: (look) => {
            applyLookToAppearance(PLAYER_APPEARANCE, look);
            recolorModel(ctx.player.model, look);
            ctx.shop.reapplyOutfit();
          },
          data: () => ({
            progress: ctx.progress.state, money: ctx.player.money, coins: ctx.player.coins, city: ctx.theme.id,
            jobs: ctx.missions.serialize().length, cheated: ctx.cheats.cheated, savedAt: this.saves.load()?.savedAt ?? null,
          }),
        }),
      renderShop: (panel) => ctx.shop.renderInto(panel),
      renderProgress: (panel) => ctx.progress.renderInto(panel),
      renderJobs: (panel) => ctx.missions.renderInto(panel),
      renderWorld: (panel) => ctx.travel.renderWorldInto(panel),
      renderCheats: (panel) => ctx.cheats.renderInto(panel),
      cheated: () => ctx.cheats.cheated,
      settingsChanged: (s) => {
        saveSettings(s);
        ctx.audio.setVolume(s.volume);
        this.touch?.setScale(s.touchScale);
        // render resolution applies live
        const pr = Math.min(window.devicePixelRatio, effectiveProfile(s).pixelRatio);
        if (Math.abs(pr - this.basePixelRatio) > 0.01) {
          this.basePixelRatio = pr;
          const cur = pr * this.dynRes.scale;
          ctx.renderer.setPixelRatio(cur);
          this.composer?.setPixelRatio?.(cur);
        }
      },
    });
    ctx.interiors.onSave = () => this.save();
    ctx.interiors.onWardrobe = () => {
      this.setPaused(true);
      this.menu.showTab('profile');
    };
    ctx.properties.onSave = () => this.save();
    ctx.cheats.onOpenMenu = () => {
      this.setPaused(true);
      this.menu.showTab('cheats');
    };
    // coin packs bought online land in the save
    if (ctx.online) {
      const claim = () => {
        if (!ctx.online || ctx.online.unclaimedCoins <= 0) return;
        void ctx.online.claimCoins().then((n) => {
          if (n <= 0) return;
          ctx.player.coins += n;
          ctx.hud.toast(`+${n} coins (purchase)`, 'info');
          this.save();
        });
      };
      this.offs.push(ctx.online.onChange(claim));
      claim();
    }
    ctx.hud.onDeathChoice = (c) => this.respawn(c.keepGear);
  }

  private wireEvents(): void {
    const ctx = this.ctx;
    const bus = ctx.bus;
    this.offs.push(
      bus.on('crime', (e) => {
        if (ctx.debug.noPolice) return;
        const before = ctx.wanted.stars;
        addCrime(ctx.wanted, e.type);
        // witnesses report where it happened: that's where the search starts
        if (!ctx.police.seen) {
          noteSighting(ctx.wanted, e.position.x, e.position.z);
          // witnesses describe the getaway car (or that you were on foot)
          ctx.wanted.knownLook = ctx.player.inVehicle && ctx.player.vehicle ? ctx.player.vehicle.id : ON_FOOT;
        }
        if (ctx.wanted.stars !== before) bus.emit('wantedChanged', { stars: ctx.wanted.stars });
      }),
      bus.on('wantedChanged', (e) => {
        if (e.stars > 0) ctx.hud.toast(`Wanted level ${'★'.repeat(e.stars)}`, 'warn');
        else ctx.hud.toast('You lost the cops', 'info');
      }),
      bus.on('explosion', (e) => {
        ctx.effects.explosion(e.position, e.radius);
        ctx.audio.explosion(e.position);
        const p = ctx.player;
        const d = p.position.distanceTo(e.position);
        ctx.cameraRig.shake(Math.max(0, 1 - d / 40));
        const dmg = explosionDamage(d, e.radius, e.damage);
        if (dmg > 0 && !p.inVehicle) {
          _v.subVectors(p.position, e.position).setY(0).normalize();
          p.knockback(_v, 12 * (1 - d / e.radius));
          p.damage(dmg, false, e.position);
        }
        if (e.byPlayer) bus.emit('crime', { type: 'vehicleDestroyed', position: e.position });
        bus.emit('noise', { position: e.position, radius: 70, byPlayer: e.byPlayer });
      }),
      bus.on('playerDied', () => {
        this.deathShown = false;
      }),
    );
    document.addEventListener('pointerlockchange', this.onPointerLock);
    window.addEventListener('beforeunload', this.onBeforeUnload);
    document.addEventListener('visibilitychange', this.onVisibility);
  }

  /** Ask before leaving mid-game (Ctrl+W while holding Ctrl for a wheelie closes the tab). */
  private onBeforeUnload = (e: BeforeUnloadEvent) => {
    if (!this.running) return;
    e.preventDefault();
    e.returnValue = '';
  };

  private onPointerLock = () => {
    // Losing pointer lock while playing (Esc) opens the pause menu
    // (in photo mode it just ends photo mode)
    if (!document.pointerLockElement && this.ctx.photo.open) {
      this.ctx.photo.setOpen(false);
      this.lastPauseChange = performance.now();
      return;
    }
    const t = this.ctx.travel;
    if (!document.pointerLockElement && this.running && !this.ctx.paused && !this.ctx.map.open && !this.ctx.chat.open && !this.ctx.gunShop?.counterOpen && !this.ctx.properties.menuOpen && !t.menuOpen && !t.cinematicActive && this.ctx.player.mode !== 'dead') this.setPaused(true);
  };
  private onVisibility = () => {
    if (document.hidden && this.running && !this.ctx.paused) this.setPaused(true);
  };

  private onResize = () => {
    const { renderer, camera } = this.ctx;
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    this.composer?.setSize(window.innerWidth, window.innerHeight);
  };

  // ------------------------------------------------------------------ scenarios
  private applyScenario(s: Scenario): void {
    const ctx = this.ctx;
    const L = ctx.layout;
    switch (s) {
      case 'drive-test': {
        const v = ctx.vehicles.list.find((x) => x.position.distanceTo(_v.set(L.spawn.x, x.position.y, L.spawn.z - 8)) < 1) ?? ctx.vehicles.spawn(this.opts.vehicle ?? 'sports', L.spawn.x, L.spawn.z - 8, Math.PI);
        this.putPlayerIn(v);
        break;
      }
      case 'shoot-test': {
        ctx.combat.switchTo('rifle');
        for (let k = 0; k < 4; k++) ctx.peds.spawnCivilian(Math.floor(L.blocks.length / 2), k);
        break;
      }
      case 'chase-test':
        addCrime(ctx.wanted, 'copKilled');
        ctx.bus.emit('wantedChanged', { stars: ctx.wanted.stars });
        break;
      case 'night':
        ctx.env.timeOfDay = 22;
        break;
      case 'rain':
        ctx.settings.weather = 'rain';
        ctx.env.rain = 1;
        ctx.env.wet = 1;
        break;
    }
  }

  putPlayerIn(v: Vehicle): void {
    const p = this.ctx.player;
    p.vehicle = v;
    p.state = { mode: 'driving', timer: 0, progress: 1 };
    v.driver = 'player';
    p.collider.setEnabled(false);
    this.ctx.cameraRig.setMode('vehicle');
  }

  // ------------------------------------------------------------------ save
  serialize(): SaveData {
    const ctx = this.ctx;
    const p = ctx.player;
    const pos = ctx.interiors.inside ? _v.set(ctx.layout.spawn.x - 4.5, 0, ctx.layout.spawn.z) : p.position;
    return {
      version: SAVE_VERSION,
      savedAt: Date.now(),
      player: { x: pos.x, y: Math.max(0, pos.y), z: pos.z, yaw: p.yaw, health: Math.max(1, p.health) },
      weapons: Object.fromEntries(
        WEAPON_ORDER.map((id) => [id, { owned: ctx.combat.owned[id], mag: ctx.combat.states[id].mag, reserve: ctx.combat.states[id].reserve }]),
      ) as SaveData['weapons'],
      currentWeapon: ctx.combat.current,
      timeOfDay: ctx.env.timeOfDay,
      weather: ctx.env.weather,
      money: p.money,
      missionsDone: ctx.missions.serialize(),
      coins: p.coins,
      armor: p.armor,
      shop: ctx.shop.serialize(),
      progress: ctx.progress.serialize(),
      garage: ctx.garage.serialize(),
      stuntJumps: ctx.stuntPark.serialize(),
      daily: JSON.parse(JSON.stringify(ctx.progress.daily)),
      city: ctx.theme.id,
      travel: ctx.travel.serialize(),
      properties: ctx.properties.serialize(),
      cheated: ctx.cheats.serialize(),
      hunger: Math.round(p.hunger),
      pet: ctx.animals.pet >= 0,
      gear: { chute: ctx.player.hasChute, rope: ctx.player.hasRope },
    };
  }

  save(): boolean {
    if (this.ctx.player.mode === 'dead') return false;
    const data = this.serialize();
    const ok = this.saves.save(data);
    if (ok) this.ctx.online?.saved(data); // debounced cloud upload when signed in
    return ok;
  }

  /** Must run in a fixed step (it teleports physics bodies). */
  private applySave(s: SaveData): void {
    const ctx = this.ctx;
    const p = ctx.player;
    if (p.inVehicle && p.vehicle) {
      p.vehicle.driver = 'none';
      p.vehicle = null;
    }
    ctx.interiors.reset();
    p.state = { mode: 'onFoot', timer: 0, progress: 0 };
    // a save from a different city layout (e.g. before the city grew) can land inside a
    // building or out of bounds: put the player on the nearest street corner instead
    const L = ctx.layout;
    const H = ctx.city.harbor;
    const ashore = onPier(H, s.player.x, s.player.z) !== null || onIsland(H, s.player.x, s.player.z);
    const out = Math.abs(s.player.x) > L.half + 50 || s.player.z < -L.half - 50 || (s.player.z > L.half + 10 && !ashore);
    if (out || insideBuilding(L, s.player.x, s.player.z, 0.5)) {
      const n = L.nodes[nearestNode(L, s.player.x, s.player.z)];
      p.teleport(n.x + L.roadWidth / 2 + 1.5, n.z + L.roadWidth / 2 + 1.5);
    } else p.teleport(s.player.x, s.player.z, s.player.y);
    p.yaw = s.player.yaw;
    p.health = s.player.health;
    p.money = s.money;
    p.coins = s.coins ?? 0;
    p.armor = s.armor ?? 0;
    p.hunger = s.hunger ?? 100;
    if (s.pet) ctx.animals.restorePet();
    if (s.gear) {
      ctx.player.hasChute = s.gear.chute;
      ctx.player.hasRope = s.gear.rope;
    }
    ctx.shop.load(s.shop);
    ctx.progress.load(s.progress);
    ctx.garage.load(s.garage);
    ctx.properties.load(s.properties);
    ctx.cheats.load(s.cheated);
    ctx.stuntPark.load(s.stuntJumps);
    ctx.travel.load(s.travel);
    ctx.progress.loadDaily(s.daily);
    ctx.missions.load(s.missionsDone ?? []);
    ctx.cameraRig.setMode('foot');
    ctx.cameraRig.yaw = s.player.yaw;
    for (const id of WEAPON_ORDER) {
      ctx.combat.owned[id] = s.weapons[id].owned;
      ctx.combat.states[id].mag = Math.min(WEAPONS[id].magSize, s.weapons[id].mag);
      ctx.combat.states[id].reserve = Math.min(WEAPONS[id].maxReserve, s.weapons[id].reserve);
    }
    ctx.combat.switchTo(s.currentWeapon);
    ctx.env.timeOfDay = s.timeOfDay;
    ctx.env.weather = s.weather;
    clearWanted(ctx.wanted);
  }

  // ------------------------------------------------------------------ travel
  /** End of a trip: put the player at the arrival terminal (or in a boat out at sea). */
  private placeArrival(how: ArrivalKind): void {
    const ctx = this.ctx;
    const p = ctx.player;
    clearWanted(ctx.wanted);
    const A = ctx.travel.airport, F = ctx.travel.ferry;
    const spot = how === 'airport' ? A?.arrival : how === 'ferry' ? F?.arrival ?? A?.arrival : null;
    if (spot) {
      p.teleport(spot.x, spot.z);
      p.yaw = spot.yaw;
      ctx.cameraRig.setMode('foot');
      ctx.cameraRig.yaw = spot.yaw;
    } else if (how === 'plane' || how === 'heli') {
      // flew yourself in: over the edge of the city, still flying
      const heli = how === 'heli';
      const a = airArrival(ctx.layout.half, heli);
      const v = ctx.vehicles.spawn(heli ? 'heli' : 'plane', a.x, a.z, a.yaw);
      v.body.setTranslation({ x: a.x, y: a.y, z: a.z }, true);
      const fx = Math.sin(a.yaw), fz = Math.cos(a.yaw);
      if (heli) {
        v.rotor = 1;
        v.body.setLinvel({ x: fx * 15, y: 0, z: fz * 15 }, true);
      } else {
        const s = v.planeState;
        s.airborne = true;
        s.speed = 52;
        s.gearDown = false;
        s.gear = 0;
        v.body.setLinvel({ x: fx * 52, y: 0, z: fz * 52 }, true);
      }
      this.putPlayerIn(v);
      ctx.cameraRig.yaw = a.yaw;
      if (ctx.travel.state.illegal[ctx.theme.country]) {
        // no visa, no clearance: the army is scrambled
        ctx.wanted.heat = heatFor(AIRSPACE_STARS);
        ctx.wanted.stars = AIRSPACE_STARS;
        ctx.wanted.lkpX = a.x;
        ctx.wanted.lkpZ = a.z;
        ctx.wanted.seen = true;
        ctx.hud.toast(`Unauthorised aircraft in ${ctx.theme.name} airspace! The army is scrambled.`, 'warn');
        ctx.bus.emit('wantedChanged', { stars: AIRSPACE_STARS });
      }
    } else if (how === 'boat') {
      const H = ctx.city.harbor;
      const boat = ctx.vehicles.spawn('boat', H.island.x - 70, H.maxZ - 60, Math.PI);
      this.putPlayerIn(boat);
      ctx.cameraRig.yaw = Math.PI;
    }
    this.arrived = how;
  }

  private arrived: ArrivalKind | null = null;

  /** Travel booked (called outside the frame): save into the new city and hand over to main. */
  private depart(to: CityId, how: ArrivalKind): void {
    const s = this.serialize();
    s.city = to;
    this.saves.save(s);
    this.running = false;
    if (this.opts.onTravel) this.opts.onTravel(s, how);
    else this.ctx.hud.toast('Travel needs the full game shell (main.ts)', 'warn');
  }

  // ------------------------------------------------------------------ death / respawn
  private respawn(keepGear: boolean): void {
    const ctx = this.ctx;
    const finish = (keep: boolean) => {
      this.pendingFixed.push(() => {
        const L = ctx.layout;
        // "Clinic": the road node farthest from current police
        let best = nearestNode(L, L.spawn.x, L.spawn.z);
        let bd = -1;
        for (let k = 0; k < L.nodes.length; k += 3) {
          const n = L.nodes[k];
          const d = ctx.police.cars.reduce((m, c) => Math.min(m, Math.hypot(c.position.x - n.x, c.position.z - n.z)), 999);
          if (d > bd) { bd = d; best = k; }
        }
        const n = L.nodes[best];
        ctx.interiors.reset();
        // own a home? wake up at the nearest one instead
        const home = ctx.properties.respawnPoint(ctx.player.position.x, ctx.player.position.z);
        if (home) ctx.player.respawn(home.x, home.z);
        else ctx.player.respawn(n.x + L.roadWidth / 2 + 1.5, n.z + L.roadWidth / 2 + 1.5);
        clearWanted(ctx.wanted);
        if (!keep) {
          ctx.combat.states.pistol = createWeaponState(WEAPONS.pistol, 24);
          ctx.combat.states.rifle = createWeaponState(WEAPONS.rifle, 0);
          ctx.combat.states.rifle.mag = 0;
          ctx.combat.owned.shotgun = false;
          ctx.combat.owned.smg = false;
          ctx.player.armor = 0;
          ctx.player.money = Math.floor(ctx.player.money * 0.8);
          ctx.combat.switchTo('pistol');
        }
        ctx.hud.toast(keep ? 'Gear kept. Back on your feet.' : 'Back on your feet', 'info');
        ctx.input.requestPointerLock();
      });
    };
    if (keepGear) {
      void ctx.ads.request('continueKeepGear').then((r) => finish(r.rewarded));
    } else {
      void ctx.ads.request('respawn').then(() => finish(false));
    }
  }

  /**
   * Playtest helper (dev): advance the game by `seconds` at a fixed 60 Hz, synchronously.
   * Background/automated tabs throttle requestAnimationFrame, so scripted tests use this.
   */
  step(seconds: number, each?: (frame: number) => void): void {
    const n = Math.round(seconds * 60);
    for (let i = 0; i < n; i++) {
      each?.(i);
      this.frame(1 / 60);
    }
  }

  // ------------------------------------------------------------------ loop
  start(): void {
    this.running = true;
    this.ctx.audio.unlock();
    this.ctx.input.requestPointerLock();
    // daily streak: the first session of the day pays coins (more on a run of days)
    {
      const store = safeStorage();
      const prof = loadProfile(store);
      const { streak, reward } = visit(prof.streak, dayNumber(new Date()));
      if (reward > 0) {
        saveProfile(store, { ...prof, streak });
        this.ctx.player.coins += reward;
        this.ctx.hud.toast(streak.count > 1 ? `🔥 ${streak.count}-day streak! +${reward} coins` : `Daily bonus: +${reward} coins. Come back tomorrow to start a streak.`, 'info');
      }
    }
    if (this.arrived) this.ctx.travel.showTitleCard(this.arrived);
    this.last = performance.now();
    const frame = (now: number) => {
      this.raf = requestAnimationFrame(frame);
      // optional FPS cap (laptops on battery, hot phones): skip display frames until it's time
      const cap = this.ctx.settings.fpsCap;
      if (cap > 0 && now - this.last < 1000 / cap - 2) return;
      const dt = Math.min(0.1, (now - this.last) / 1000);
      this.last = now;
      this.frame(dt);
    };
    this.raf = requestAnimationFrame(frame);
  }

  setPaused(p: boolean): void {
    const ctx = this.ctx;
    if (ctx.paused === p) return;
    ctx.paused = p;
    this.lastPauseChange = performance.now();
    this.menu.setOpen(p);
    if (this.touch) this.touch.visible = !p;
    ctx.input.enabled = !p;
    ctx.audio.suspend(p);
    if (p) {
      if (document.pointerLockElement) document.exitPointerLock();
    } else {
      this.loop.reset();
      ctx.input.requestPointerLock();
    }
  }

  private fixedStep = (dt: number) => {
    const ctx = this.ctx;
    ctx.time += dt;
    while (this.pendingFixed.length) this.pendingFixed.shift()!();
    this.debugUI.fixedUpdate();
    // travel desks consume F before jobs / the player
    ctx.travel.update(dt);
    ctx.interiors.update(dt);
    ctx.chat.update(dt);
    ctx.missions.update(dt);
    ctx.races.update(dt);
    // property doors consume F before the player does
    ctx.properties.update(dt);
    ctx.phone.update(dt);
    ctx.bribe.update(dt);
    ctx.cricket.update(dt);
    ctx.animals.interact();
    ctx.food.update(dt);
    ctx.nightlife.update(dt);
    ctx.rides.update(dt);
    ctx.cheats.update(dt);
    ctx.vigilante.update(dt);
    ctx.sideJobs.update(dt);
    ctx.thief.update(dt);
    ctx.news.update(dt);
    ctx.carMeet?.update(dt);
    ctx.waterlog?.update(dt);
    ctx.player.update(dt);
    ctx.combat.update(dt);
    ctx.traffic.update(dt);
    ctx.police.update(dt);
    ctx.army.update(dt);
    ctx.emergency.update(dt);
    ctx.peds.update(dt);
    ctx.militaryBase?.update(dt);
    ctx.gunShop?.update(dt);
    ctx.dialogue?.update(dt);
    ctx.animals.update(dt);
    ctx.ambience?.update(dt);
    ctx.crowd?.update(dt);
    ctx.birds?.update(dt);
    ctx.roadEvents?.update(dt);
    ctx.pickups.update(dt);
    ctx.breakables.update(dt);
    ctx.streetProps.update(dt);
    ctx.respray.update(dt);
    ctx.helipads.update(dt);
    ctx.garage.update(dt);
    ctx.harbor.update(dt);
    ctx.stuntPark.update(dt);
    ctx.map.update(dt);
    ctx.gps.update(dt);
    ctx.vehicles.update(dt);
    ctx.physics.step();
    ctx.vehicles.afterStep(dt);
    ctx.skids.update();
    ctx.stunts.update(dt);
    ctx.shop.update(dt);
    ctx.progress.update(dt);
    ctx.env.update(dt);
    this.autosaveTimer -= dt;
    if (this.autosaveTimer <= 0) {
      this.autosaveTimer = 90;
      if (ctx.player.mode === 'onFoot' && ctx.wanted.stars === 0) this.save();
    }
  };

  private frame(dt: number): void {
    const ctx = this.ctx;
    const input = ctx.input;
    input.pollGamepad();
    const mapOpen = ctx.map.open;
    if (input.consume('map') && !ctx.paused && !ctx.photo.open && ctx.player.mode !== 'dead') ctx.map.toggle();
    if (input.consume('photo') && !ctx.paused && !ctx.map.open && ctx.player.mode !== 'dead') ctx.photo.toggle();
    if (input.consume('pause') && performance.now() - this.lastPauseChange > 350) {
      // Esc while pointer-locked also fires pointerlockchange; the debounce stops a double toggle
      if (ctx.photo.open) ctx.photo.setOpen(false);
      else if (ctx.travel.menuOpen) ctx.travel.closeMenu();
      else if (ctx.travel.cinematicActive) { /* Esc skips the cinematic (Travel listens) */ }
      else if (ctx.map.open) ctx.map.setOpen(false);
      else this.setPaused(!ctx.paused);
    }
    if (input.consume('debug')) this.debugUI.toggle();

    // weapon wheel (slow motion while it's open); the full map freezes the game
    const frozen = ctx.paused || ctx.map.open || ctx.photo.open || ctx.travel.menuOpen;
    // (+ hit-stop: a few frames of near-freeze on a headshot, a kill or a big crash)
    // (+ the moment you die plays out in slow motion while the colour drains away)
    const dead = ctx.player.mode === 'dead';
    const deathSlow = dead && ctx.settings.cameraFx && ctx.player.deadTime < 0.7 ? 0.3 : 1;
    if (dead !== this.deathGrey && !ctx.photo.open) {
      this.deathGrey = dead;
      if (!dead) ctx.renderer.domElement.style.filter = '';
    }
    if (dead && !ctx.photo.open) {
      const k = Math.min(1, ctx.player.deadTime / 1.5);
      ctx.renderer.domElement.style.filter = `grayscale(${(k * 0.85).toFixed(2)}) contrast(${(1 + k * 0.15).toFixed(2)})`;
    }
    const timeScale = ctx.weaponWheel.update() * ctx.stunts.timeScale * deathSlow * (frozen ? 1 : ctx.cameraRig.feelScale(dt));
    if (!frozen) {
      ctx.alpha = this.loop.advance(dt * timeScale, this.fixedStep);
    }
    if (mapOpen || ctx.map.open) ctx.map.draw();
    const rdt = frozen ? 0 : dt * timeScale;
    // dynamic resolution (real frame times; not while paused or during scripted steps)
    if (this.running && !ctx.paused && ctx.settings.dynamicResolution && this.dynRes.update(dt)) {
      const pr = this.basePixelRatio * this.dynRes.scale;
      ctx.renderer.setPixelRatio(pr);
      this.composer?.setPixelRatio?.(pr);
    }

    // Render-side updates (interpolated, read-only w.r.t. physics)
    ctx.vehicles.render(ctx.alpha, ctx.time, ctx.env.night);
    ctx.player.render(dt);
    if (ctx.photo.open) ctx.photo.update(dt);
    else ctx.cameraRig.update(rdt);
    ctx.travel.render(rdt);
    ctx.gps.render(rdt);
    ctx.player.renderPosition(_v);
    ctx.env.render(rdt, _v);
    ctx.city.update(rdt, ctx.time);
    ctx.peds.render(ctx.alpha, rdt);
    ctx.dialogue?.render(ctx.alpha);
    ctx.gunShop?.render(rdt);
    ctx.militaryBase?.render(rdt);
    ctx.animals.render(ctx.alpha);
    ctx.crowd?.render();
    ctx.birds?.render(ctx.alpha);
    ctx.missions.render(rdt);
    ctx.races.render(rdt);
    ctx.pickups.render(rdt);
    ctx.breakables.render(rdt);
    ctx.streetProps.render(rdt);
    ctx.garage.render(rdt);
    ctx.properties.render(rdt);
    ctx.food.render(rdt);
    ctx.nightlife.render(rdt);
    ctx.rides.render(rdt);
    ctx.sideJobs.render(rdt);
    ctx.thief.render();
    ctx.fireworks.render(rdt);
    ctx.cricket.render();
    ctx.waterlog?.render();
    ctx.respray.render(rdt);
    ctx.police.render();
    ctx.shop.render(rdt);
    ctx.progress.render(rdt);
    ctx.effects.render(rdt);
    ctx.debris.render(rdt);
    ctx.hud.update(dt);
    ctx.audio.update();
    this.debugUI.update(dt);

    // Death screen after a short beat
    if (ctx.player.mode === 'dead' && ctx.player.deadTime > 2.2 && !this.deathShown) {
      this.deathShown = true;
      ctx.hud.showDeath(true);
      if (document.pointerLockElement) document.exitPointerLock();
    }

    ctx.renderer.info.reset();
    // by day only truly bright things glow (sunlit pavements must not white out); at night lamps bloom
    if (this.bloomPass) {
      const day = 1 - this.ctx.env.night;
      this.bloomPass.threshold = 0.95 + day * 0.75;
      this.bloomPass.strength = 0.4 - day * 0.3; // sun glints on chrome shouldn't flare into white blobs
    }
    if (this.composer) this.composer.render(dt);
    else ctx.renderer.render(ctx.scene, ctx.camera);
    ctx.photo.afterRender(ctx.renderer.domElement);
  }

  dispose(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
    window.removeEventListener('resize', this.onResize);
    document.removeEventListener('pointerlockchange', this.onPointerLock);
    this.touch?.dispose();
    window.removeEventListener('beforeunload', this.onBeforeUnload);
    document.removeEventListener('visibilitychange', this.onVisibility);
    for (const o of this.offs) o();
    const c = this.ctx;
    c.missions.dispose();
    c.pickups.dispose();
    c.stunts.dispose();
    c.ramps.dispose();
    c.breakables.dispose();
    c.streetProps.dispose();
    c.respray.dispose();
    c.helipads.dispose();
    c.garage.dispose();
    c.properties.dispose();
    c.food.dispose();
    c.worship.dispose();
    c.nightlife.dispose();
    c.rides.dispose();
    c.phone.dispose();
    c.cheats.dispose();
    c.sideJobs.dispose();
    c.bribe.dispose();
    c.thief.dispose();
    c.fireworks.dispose();
    c.cricket.dispose();
    c.news.dispose();
    c.vigilante.dispose();
    c.carMeet?.dispose();
    c.waterlog?.dispose();
    c.harbor.dispose();
    c.stuntPark.dispose();
    c.travel.dispose();
    c.emergency.dispose();
    c.races.dispose();
    c.gunShop?.dispose();
    c.militaryBase?.dispose();
    c.dialogue?.dispose();
    c.gps.dispose();
    c.map.dispose();
    c.weaponWheel.dispose();
    c.photo.dispose();
    c.shop.dispose();
    c.progress.dispose();
    c.police.dispose();
    c.army.dispose();
    c.traffic.dispose();
    c.chat.dispose();
    c.peds.dispose();
    c.animals.dispose();
    c.ambience?.dispose();
    c.crowd?.dispose();
    c.birds?.dispose();
    c.roadEvents?.dispose();
    c.vehicles.dispose();
    c.player.dispose();
    c.combat.dispose();
    c.effects.dispose();
    c.debris.dispose();
    c.skids.dispose();
    c.interiors.dispose();
    c.env.dispose();
    c.city.dispose();
    c.hud.dispose();
    c.audio.dispose();
    c.ads.dispose();
    this.menu.dispose();
    this.debugUI.dispose();
    c.input.dispose();
    c.bus.dispose();
    this.composer?.dispose?.();
    c.renderer.dispose();
    c.renderer.domElement.remove();
    c.physics.dispose();
  }
}
