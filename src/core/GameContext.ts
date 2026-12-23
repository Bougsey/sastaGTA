import type * as THREE from 'three';
import type { Bribe } from '../ai/Bribe';
import type { Thief } from '../ai/Thief';
import type { StreetLife } from '../ai/StreetLife';
import type { Fireworks } from '../fx/Fireworks';
import type { GullyCricket } from '../world/GullyCricket';
import type { NewsFlash } from '../news/NewsFlash';
import type { Vigilante } from '../missions/Vigilante';
import type { CarMeet } from '../world/CarMeet';
import type { Waterlogging } from '../world/Waterlogging';
import type { Physics } from './Physics';
import type { EventBus } from './EventBus';
import type { Input } from './Input';
import type { Settings, QualityProfile } from './Settings';
import type { CityLayout } from '../world/CityGen';
import type { City } from '../world/City';
import type { Environment } from '../world/Environment';
import type { Interiors } from '../world/Interiors';
import type { Effects } from '../fx/Effects';
import type { Debris } from '../fx/Debris';
import type { SkidMarks } from '../fx/SkidMarks';
import type { Respray } from '../world/Respray';
import type { Helipads } from '../world/Helipads';
import type { StreetProps } from '../world/StreetProps';
import type { Garage } from '../world/Garage';
import type { Properties } from '../world/Properties';
import type { Food } from '../world/Food';
import type { Worship } from '../world/Worship';
import type { Nightlife } from '../world/Nightlife';
import type { Rides } from '../world/Rides';
import type { Phone } from '../ui/Phone';
import type { Cheats } from './Cheats';
import type { SideJobs } from '../missions/SideJobs';
import type { HarborSystem } from '../world/HarborSystem';
import type { CityTheme } from '../world/theme';
import type { StuntPark } from '../world/StuntPark';
import type { Travel } from '../world/Travel';
import type { Emergency } from '../ai/Emergency';
import type { StreetRaces } from '../missions/StreetRaces';
import type { PhotoMode } from '../ui/PhotoMode';
import type { MapView } from '../ui/MapView';
import type { Gps } from '../gps/Gps';
import type { WeaponWheel } from '../ui/WeaponWheel';
import type { AudioSystem } from '../audio/AudioSystem';
import type { HUD } from '../ui/HUD';
import type { WantedState } from '../ai/wanted';
import type { Player } from '../character/Player';
import type { CameraRig } from '../character/CameraRig';
import type { VehicleManager } from '../vehicles/VehicleManager';
import type { Pedestrians } from '../ai/Pedestrians';
import type { Traffic } from '../ai/Traffic';
import type { Police } from '../ai/Police';
import type { Army } from '../ai/Army';
import type { Combat } from '../combat/Combat';
import type { AdManager } from '../ads/AdManager';
import type { AdOffers } from '../ads/AdOffers';
import type { Billboards } from '../world/Billboards';
import type { MissionManager } from '../missions/MissionManager';
import type { Pickups } from '../world/Pickups';
import type { Ramps } from '../world/Ramps';
import type { Breakables } from '../world/Breakables';
import type { ShopSystem } from '../shop/ShopSystem';
import type { ProgressSystem } from '../progress/ProgressSystem';
import type { StuntSystem } from '../vehicles/StuntSystem';
import type { GunShop } from '../world/GunShop';
import type { MilitaryBase } from '../world/MilitaryBase';
import type { Dialogue } from '../ai/Barks';
import type { Animals } from '../ai/Animals';
import type { IndiaAmbience } from '../world/india/IndiaAmbience';
import type { AmbientCrowd } from '../ai/AmbientCrowd';
import type { Birds } from '../ai/Birds';
import type { RoadEvents } from '../ai/RoadEvents';
import type { OnlineServices } from '../online/types';
import type { NpcChat } from '../dialogue/NpcChat';

/** Debug flags toggled from the debug panel. */
export interface DebugFlags {
  godMode: boolean;
  infiniteAmmo: boolean;
  physicsLines: boolean;
  freezeTime: boolean;
  noPolice: boolean;
  /** police interceptors just tail you like the rest (no cutting off at junctions) */
  noIntercept: boolean;
}

/**
 * Shared references every system can reach. Systems get the context in their constructor
 * instead of importing singletons. Fields are filled in by Game during boot.
 */
export interface GameContext {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  physics: Physics;
  bus: EventBus;
  input: Input;
  settings: Settings;
  quality: QualityProfile;
  layout: CityLayout;
  /** which city / country is loaded (see world/theme.ts) */
  theme: CityTheme;
  city: City;
  env: Environment;
  interiors: Interiors;
  effects: Effects;
  debris: Debris;
  skids: SkidMarks;
  respray: Respray;
  helipads: Helipads;
  streetProps: StreetProps;
  garage: Garage;
  /** buyable homes: For Sale signs, save points, garages / helipads / docks */
  properties: Properties;
  /** street food, hunger and clinics */
  food: Food;
  /** walk-in temples / mosques / churches / gurdwaras (Indian cities) */
  worship: Worship;
  /** clubs and pubs: opening hours, cover, bar, dance floor */
  nightlife: Nightlife;
  /** passenger rides in cabs / autos, rental stands */
  rides: Rides;
  phone: Phone;
  /** typed cheat codes + the pause menu's Cheats tab */
  cheats: Cheats;
  /** taxi / auto / app-cab fares and deliveries (J in the right vehicle) */
  sideJobs: SideJobs;
  bribe: Bribe;
  thief: Thief;
  /** muggings, hold-ups, crew shootouts, brawls, alms */
  street: StreetLife;
  fireworks: Fireworks;
  cricket: GullyCricket;
  news: NewsFlash;
  vigilante: Vigilante;
  /** Sasta City car meets (null in the Indian cities) */
  carMeet: CarMeet | null;
  /** monsoon puddles (Indian cities only) */
  waterlog: Waterlogging | null;
  harbor: HarborSystem;
  /** stunt park (west strip) + unique stunt jumps */
  stuntPark: StuntPark;
  /** airport, ferry terminal, passport + visas, trips between cities */
  travel: Travel;
  emergency: Emergency;
  races: StreetRaces;
  photo: PhotoMode;
  map: MapView;
  /** GPS line on the road + turn-by-turn HUD readout (follows ctx.map's waypoint) */
  gps: Gps;
  weaponWheel: WeaponWheel;
  audio: AudioSystem;
  hud: HUD;
  wanted: WantedState;
  player: Player;
  cameraRig: CameraRig;
  vehicles: VehicleManager;
  peds: Pedestrians;
  traffic: Traffic;
  police: Police;
  army: Army;
  combat: Combat;
  ads: AdManager;
  /** roadside billboards (made-up brands, and any that pay: ads/sponsors.ts) */
  billboards: Billboards;
  /** ads the player asks for: double pay, free stuff */
  offers: AdOffers;
  missions: MissionManager;
  pickups: Pickups;
  ramps: Ramps;
  breakables: Breakables;
  shop: ShopSystem;
  progress: ProgressSystem;
  stunts: StuntSystem;
  /** gun store (only in cities with theme.landmarks.gunShop) */
  gunShop?: GunShop;
  /** army base + restricted zone (only with theme.landmarks.militaryBase) */
  militaryBase?: MilitaryBase;
  /** ped speech bubbles: `dialogue.say(pedIndex, situation)` / `dialogue.showBubble(pedIndex, text, seconds)` */
  dialogue?: Dialogue;
  /** extra minimap / map blips other systems can push (landmarks); label shows on the full map */
  landmarkBlips?: { x: number; z: number; color: string; label?: string; kind?: string }[];
  /** stray dogs, cats, rats and cows (theme.animals) */
  animals: Animals;
  /** honks, temple bells, train horn, pothole jolts: only in Indian cities (else null) */
  ambience: IndiaAmbience | null;
  /** Indian cities: ambient crowds at hotspots, birds on the wires (null elsewhere) */
  crowd: AmbientCrowd | null;
  birds: Birds | null;
  /** Indian cities: baraat, breakdowns, street cricket, arguments, a cow in the road */
  roadEvents: RoadEvents | null;
  /** T-to-talk conversations with pedestrians */
  chat: NpcChat;
  /** accounts / cloud saves / Sasta Pass (absent or unconfigured = offline game) */
  online?: OnlineServices;
  debug: DebugFlags;
  /** seconds of simulated (fixed-step) time since boot */
  time: number;
  /** render interpolation alpha for the current frame */
  alpha: number;
  paused: boolean;
}
