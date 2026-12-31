// TENZA HOVER — game engine orchestrator.
// Owns the Three.js renderer/scene and every runtime system. React state is
// read through `getState()` (a ref) and updated through low-frequency
// `onTick` commits (4 Hz) and discrete `onEvent` notifications; high-frequency
// values go to the telemetry store (20 Hz).
import { SpeedRush, rushLevel, speedBanner, speedFxOn } from '../../systems/SpeedRush';
import { SpeedLines } from './SpeedLines';
import { OfficerModel } from './OfficerModel';
import { SnowPlowFleet } from './SnowPlowModel';
import { addSnowLayer } from './SnowLayer';
import * as THREE from 'three';
import type { FallMode } from './FallMotion';
import { getGlowTexture } from '../world/textures';
import { hoverboardAudioPlayer } from '../../utils/hoverboardAudioPlayer';
import { remoteMusic } from '../../utils/remoteMusic';
import { hornPlayer } from '../../utils/hornSound';
import { DEFAULT_HORN } from '../../data/horns';
import { SHARED_TRACK_RE } from '../../multiplayer/protocol';
import type { GameState, HoverboardCustomization, QualityMode, WeatherType } from '../../types';
import { HOVERBOARD_MODELS, getAutopilotModule, getHoverboard } from '../../data/hoverboards';
import { ALL_CHARGERS, HOME_CHARGER, chargerRadius } from '../../data/curbChargers';
import { ERABLES_GATE, IC, restParkedCars } from '../../data/highway';
import { CITY_HALF, SIDEWALK_HEIGHT, WORLD_BOUNDS, distanceToWorldEdge, getGroundHeight, getSurfaceKind, isInCityArea, isInsideWorld, isOnHighwayZone, zoneAt } from '../../data/world';
import { DRIVE_MODES, overdriveTopSpeed, getEffectiveStats, getGameplayModifiers, getBoardCustomization, getBoardParts, getBoardHealth, upgradesOf } from '../../utils/stats';
import { audioEngine } from '../../utils/audio';
import { telemetryStore, type Telemetry } from '../../systems/telemetry';
import { SPAWN_POINT, SPAWN_ROTATION } from '../../systems/SaveSystem';
import { buildCity, CityBuildResult } from '../world/CityBuilder';
import { erablesDistance, insideErables } from '../../data/erables';
import { Yaounde } from '../world/YaoundeBuilder';
import { YAOUNDE, insideYaounde, yaoundeGroundHeight } from '../../data/yaounde';
import { DAKAR_KIT, YAOUNDE_KIT } from '../world/cityKits';
import { DAKAR, dakarGroundHeight, dakarLandAt, dakarRoadsNear, insideDakar } from '../../data/dakar';
import { skyOver, worldAt, dakarArrival, dakarTemp, dakarHospital, dakarPolice, yaoundeTemp, ydeArrival, ydeHospital, ydePolice, ydePose, type Pose, type WorldId } from '../../data/worlds';
import {
  ESKATE_ID, SKATE_MODES, SKATE_REVERSE_KMH, STILL, buttonLight, flipDirection, ledLevel, signalBars, skateDrive,
  skateModeOf, skateSettingsOf, stepLink, stepPower, type LinkState, type PowerState, type SkateTelemetry,
} from '../../data/eskate';
import { ESKATE_HEIGHT } from './ESkateModel';
import { boardParams, type BoardParamsInput } from './boardParams';
import { NY_HEIGHT, NY_ID, NY_SUMMIT_STAND, nearSummitStand } from '../../data/newYear';
import { Fireworks } from './Fireworks';
import { newYearLook } from './NewYearModel';
import { noelLook } from './NoelModel';
import { buildChristmasDecor, type ChristmasDecor } from '../world/ChristmasDecor';
import { isChristmasSeason } from '../../components/christmas';
import { BoardMesh, boardLook } from './BoardMesh';
import { createLabelTexture } from '../world/textures';
import { showsSupporterBadge } from '../../systems/Supporter';
import { WORLD_SHOTS, nextShot, shotPose, type ShotId, type ShotMemory } from '../cinematic';
import { ErablesLife } from './ErablesLife';
import { buildErables, type ErablesBuildResult } from '../world/ErablesBuilder';
import { buildResidential, type ResidentialBuildResult } from '../world/ResidentialBuilder';
import { HOME_CLICK_REACH, HomeSystem } from './HomeSystem';
import { homeShare } from '../homeShare';
import { BoardFireFx } from './BoardFire';
import { isSkyboxMode } from '../../data/skybox';
import { FIRE_REACH, FIRE_SEC, SMOKE_SEC, heatRate, scrapesGround, startsSmoking } from '../../systems/Hospital';
import { RES, RES_KERB } from '../../data/residential';
import { inRect, planOf } from '../../data/homePlan';
import { homeToLocal, localToHome } from '../../data/residentialLots';
import { FACING_DIR } from '../../data/erablesLots';
import { buildHighway, HighwayBuildResult } from '../world/HighwayBuilder';
import { buildMountain, type MountainBuildResult } from '../world/MountainBuilder';
import { MountainRiders } from './MountainRiders';
import { GrimeLayer } from './GrimeLayer';
import { IceShell } from './IceShell';
import { CLEAN, grimeLoad, grimeStep, groundGrip, hoverExposure, slushDrag, washed, wetGrip, type Grime } from '../../systems/Grime';
import {
  BOARD_STUCK, DEFROST_SEC, FREEZING_AT, HURT_FROM, RIDDEN_ICE, SHIVER_FROM, WARM, WATER_BEARS, blowsLeft, boardIceStep, coldStep, defrostTime, feltTemp, gearWarmth, iceAt, iceWorst, naturalTemp, roadState, shiverOf, strikeIce,
  type Chill,
} from '../../systems/Climate';
import type { ClimateHud } from '../../systems/telemetry';
import { playerHealth } from '../../systems/Hospital';
import { pondDepth } from '../../data/waters';
import { WASH_SECONDS, inMountainLand, mountainSurface, mountainTerrain, washStationAt } from '../../data/mountain';
import { buildSpeedSigns } from '../world/SpeedSignBuilder';
import { buildStations, animateStations, StationVisuals } from '../world/StationBuilder';
import { StoreSystem, type StoreFrame } from './StoreSystem';
import { storeChargerId } from '../../data/store';
import { buildParkings, type ParkingVisuals } from '../world/ParkingBuilder';
import { buildCityWashes, type CityWashVisuals } from '../world/CityWashBuilder';
import { buildPlowDepot } from '../world/PlowDepotBuilder';
import { buildHospital } from '../world/HospitalBuilder';
import { buildGasStations, type GasStationVisuals } from '../world/GasStationBuilder';
import { buildMetro, type MetroVisuals } from '../world/MetroBuilder';
import { MetroSystem } from './MetroSystem';
import { METRO_STATIONS, atMetroStairs, inMetro, metroArrival, metroCellAt, metroEntranceAt, metroFront, metroStation, metroStreet } from '../../data/metro';
import { GAS_ROOM, GAS_STATIONS, gasShopAt } from '../../data/gasStations';
import { GasLife } from './GasLife';
import { CAR_DIMS } from './CarModels';
import { isMoto } from './YaoundeFleet';
import { HOSPITAL_EXIT, atHospitalDesk } from '../../data/hospital';
import { nearestTownHospital, townHospitalAt } from '../../data/yaoundePlaces';
import { nearestPoliceStation, policeExit, policeStationAt } from '../../data/police';
import { buildPolice, type PoliceVisuals } from '../world/PoliceBuilder';
import { PoliceSystem, type PoliceEvent, type PoliceRider } from './PoliceSystem';
import { PoliceFilm } from './PoliceFilm';
import { Flight, type FlightPhase } from './Flight';
import { Plane } from './PlaneModel';
import { AirportView } from '../world/AirportBuilder';
import { TRACK_DRAG, TrackGround, type TrackKind } from '../world/TrackGround';
import { Y_PAVED, ydeStreetAt, ydeStreets } from '../../data/yaounde';
import { ydeStoreAt } from '../../data/yaoundeStores';
import { AIRPORTS, airportAt } from '../../data/airports';
import type { CinemaKind } from './CinemaCamera';
import { policeMinKmh, type SlowRide } from './IdentityCheck';
import { appearanceOf, type Appearance } from './PoliceDescription';
import { looksLikeCard } from '../../systems/IdentityCard';
import { commit as commitOffence, type WantedMemory } from '../../systems/Wanted';
import { PLOW_DEPOT } from '../../data/plowDepot';
import { atLotBays, heatedAt, lotAt, nearestFreeBay, takenBays } from '../../data/parking';
import type { SupportedLanguage } from '../../utils/i18n';
import { priceTtc } from '../../systems/GameRules';
import { fmtMoney, isImperial, prefsFromState } from '../../utils/units';
import { controlJunctions, getSignal, ranRedLight, redLightAhead, tickJunctions } from '../world/signals';
import { TrafficLights } from '../world/TrafficLights';
import { PED_CLEARANCE } from './PedestrianSystem';
import { CollisionWorld, type Contact } from './CollisionSystem';
import { GroundPhysics, type GroundRider, type GroundState, type Tread } from './GroundPhysics';
import { HoverboardPhysics, BoardParams, ControlInput, holdThrottle } from './HoverboardPhysics';
import { PlayerModel, getBoardBodyStyle, DecalPattern } from './PlayerModel';
import { CameraController } from './CameraController';
import { Environment } from './Environment';
import { POLICE_SIREN_SECONDS, TrafficSystem } from './TrafficSystem';
import { PedestrianSystem, type MovingThing } from './PedestrianSystem';
import { CollectibleSystem, TOTAL_ORBS } from './CollectibleSystem';
import { PilotRide, hasTenzaPilot } from './PilotRide';
import type { PassNews } from '../../ai/overtake';
import type { RoadKind, TripKind } from './PilotTrip';
import { experiences } from '../../systems/experiences';
import type { ExperienceRecorder } from '../../ai/ExperienceRecorder';
import { castFan } from '../../ai/observation';
import { stopFor, type RiddenMoment } from '../../ai/riddenLine';
import type { Mover } from '../../ai/observation';
import { AP_SENSOR_RANGE, AutopilotSystem, computeNavGuide, senseBlindSpots, type NearbyVehicle } from './AutopilotSystem';
import { LaneKeeper, followGapFor, type KeepLane, type KeepTurn, type TurnRequest } from './LaneKeeper';
import { RemotePlayers } from './RemotePlayers';
import { mp, type RemoteRide, type RideState, type WorldRole } from '../../multiplayer/service';
import { WORLD_DELAY, WORLD_PERIOD } from '../../multiplayer/worldSync';
import type { OtherPlayer } from './TrafficSystem';
import { BoardEffects } from './BoardEffects';
import { VOLT_X_ID, voltXTrail } from './VoltXModel';
import { RIDE_X_HEIGHT } from './RideXModel';
import { BOARD_R, OutBoards, REMOTE_RANGE, boardGap, boardPoints, pointToBoard, remoteStep } from './OutBoards';
import type { BoardOut } from '../../systems/BoardsOut';
/** Below 15 % (systems/Hospital): no levitation left, the board's underside on the road. */
const SCRAPE_HEIGHT = 0.035;
import { InputManager, GameAction } from './InputManager';
import { TouchInput } from './TouchInput';
import { TouchpadInput, type RadialView } from './TouchpadInput';
import type { PadControls, RadialItem } from './touchpadGestures';
import type { Intent, TouchControls } from './touchGestures';
import { touchModeFor } from '../../utils/device';
import { farView } from './farView';
import { setGlassDetail, windscreens } from './Wipers';
import { liteShadingOn, useLiteShading } from './liteShading';
import { AutoQuality, DynamicResolution, getQualityLook, getQualityProfile, lowerQuality, QUALITY_ORDER, QualityProfile } from './quality';
import { PostFx } from './PostFx';
import { Toe } from './Toe';
import { DEFAULT_LOOK, encodeLook, isDefaultLook } from '../../data/character';
import { phoneBatteryOf, phoneCharging, phoneClock, phonePoseEase, phonePoseStep, phoneSettingsOf, uses24h } from '../../systems/Phone';
import { screenWall, type PhoneScreenInfo } from './PhoneModel';
import { PHONE_CASE_ID } from '../../data/accessories';
import { fpPhoneScreen, type FpScreenRect } from '../fpPhoneScreen';
import { homeTvScreen, type Corners } from '../homeTvScreen';
import { padSteer } from '../padSteer';

const NY_BLUE = new THREE.Color(0.25, 0.6, 1);

export interface SimTick {
  x: number;
  y: number;
  z: number;
  heading: number;
  speedKmh: number;
  distanceKm: number;
  batteryUsedKm: number;
  wear: { thruster: number; levitation: number; coupling: number };
  moneyEarned: number;
  overdriveEnergy: number;
  overdriveActive: boolean;
  overdriveActivations: number;
  maxSpeedKmh: number;
  playSeconds: number;
  hour: number;
  throttlePercent: number;
  /** Throttle held by a middle click (no spring back). */
  throttleHeld?: boolean;
  /** Snow and dirt on the board (systems/Grime.ts), and how well it holds the ground. */
  grime?: Grime & { ice?: number };
  grip?: number;
  /** What makes the road slippery: slush, the water of hard rain, ice. */
  slick?: 'slush' | 'water' | 'ice' | null;
  /** Health (%) lost to the cold since the last tick (negative), or given back by the warmth (systems/Climate). */
  coldHealth?: number;
  /** TENZA E-SKATE: what its X-REMOTE shows (only while it is the board). */
  skate?: SkateTelemetry;
  physicsDebug: NonNullable<GameState['physicsDebug']>;
  /** On foot: where the board waits (null: on it). */
  parked?: { x: number; z: number; heading: number } | null;
}

export interface Interaction {
  kind: 'station' | 'npc' | 'board' | 'store' | 'wash' | 'nyStand' | 'home' | 'hospital' | 'police' | 'metro' | 'ice' | 'airport';
  id?: string;
  label: string;
}

/**
 * Where boards set down by the rider go, in their frame (m to the right, m
 * ahead): side by side in rows 1.5 m apart (their board is on their left), the
 * nearest first; enough for every board owned (Supporter Pack).
 */
const OUT_SPOTS: [number, number][] = (() => {
  const list: [number, number][] = [];
  for (const b of [0, 2.8, -2.8, 5.6, -5.6, 8.4]) for (const a of [1.4, 2.9, -2.8, 4.4, -4.3, 5.9, -5.8, 7.4, -7.3, 8.9, -8.8]) list.push([a, b]);
  // (beside the rider first, then the row ahead, further out, behind; the right side before the left)
  return list.sort((p, q) => Math.hypot(p[0], p[1] * 1.1) + (p[0] < 0 ? 0.2 : 0) - (Math.hypot(q[0], q[1] * 1.1) + (q[0] < 0 ? 0.2 : 0)));
})();

export type EngineEvent =
  | { type: 'collect'; count: number }
  | { type: 'impact'; speedKmh: number; g: number; tag: string; damaging: boolean }
  | { type: 'fall'; reason: 'balance' | 'impact' | 'landing'; impactKmh: number }
  | { type: 'recovered' }
  | { type: 'honk'; reason: 'blocked' | 'hit' }
  | { type: 'autopilotPlan'; route: { x: number; z: number }[] }
  | { type: 'stationZone'; stationId: string | null }
  | { type: 'interaction'; interaction: Interaction | null }
  /** The police: an offence seen, found, lost, arrested… (engine/PoliceSystem); what it remembers (the save). */
  | { type: 'police'; event: PoliceEvent }
  /** The trip by plane (engine/Flight): its phase now; `done`: out of the plane (`failed`: back where it left from, the other world did not come). */
  | { type: 'flight'; phase: FlightPhase; from: WorldId; to: WorldId; failed?: boolean }
  /** A police film starts or ends (engine/PoliceFilm; null: none). */
  | { type: 'film'; kind: CinemaKind | null }
  | { type: 'wanted'; memory: WantedMemory | null }
  /** Walked into (store id) or out of (null) a TENZA Store. */
  | { type: 'storeInside'; storeId: string | null }
  /** The equipped board overheating: smoking, on fire, burnt out (riderDied: it killed the rider). */
  | { type: 'boardFire'; stage: 'smoke' | 'fire' | 'out'; boardId: number; riderDied: boolean }
  /** On the board as it caught fire, or walked into its flames: the rider is dead. */
  | { type: 'riderBurned' }
  /** A click on a board of one's garage's rack (on foot, near it): take it. */
  | { type: 'homeBoard'; boardId: number }
  /** A visit of a home for sale is over (2:30): the visitor was shown out. */
  | { type: 'homeVisitOver'; address: string }
  /** Before the metro's gates without a ticket: the trip is to be paid (then `metroPaid`). */
  | { type: 'metroFare' }
  /** A police officer has stopped the rider: off the board, on their feet, till the fine is answered. */
  | { type: 'stopped' }
  /** Boards out driven with the remote have stopped: their new places (systems/BoardsOut). */
  | { type: 'boardsOutMoved'; poses: BoardOut[] }
  | { type: 'autopilotStatus'; status: string }
  | { type: 'autopilotOff'; reason: string }
  | { type: 'autopilotRouteIndex'; index: number }
  | { type: 'autopilotTurnDone' }
  | { type: 'autopilotExitDone' }
  /** "Take the highway": ramp chosen and distance to it; then on the carriageway (or nothing to do). */
  | { type: 'autopilotEntryPlanned'; k: number; dist: number }
  | { type: 'autopilotEntryDone' }
  /** TENZA PILOT in "Auto" mode: what decides who drives now, and the length of the trip. */
  | { type: 'pilotTrip'; kind: TripKind | RoadKind; km: number }
  | { type: 'laneKeepShift'; lane: KeepLane | 'edge' | null }
  | { type: 'laneKeepTurn'; turn: KeepTurn; result: TurnRequest }
  | { type: 'boardArrived' }
  /** The rider is cold (shivering, losing health, warm again); the board stuck in the ice (the remote pressed), or free of it by itself. */
  | { type: 'cold'; stage: 'shiver' | 'hurt' | 'dying' | 'dead' | 'warm' }
  | { type: 'boardIce'; what: 'stuck' | 'thawed' }
  /** A wash at a wash station is over (the board is clean). */
  | { type: 'washDone' }
  /**
   * TENZA E-SKATE: BOARD READY (powered on), refused (switching off or
   * turning the direction while it moves), the direction chosen, the remote's
   * link lost / back.
   */
  /** Mode tournage: the cinematic camera's shot (null: the normal camera). */
  | { type: 'filmShot'; shot: ShotId | null }
  | { type: 'skate'; what: 'ready' | 'moving' | 'dirMoving' | 'forward' | 'reverse' | 'linkLost' | 'linkBack' }
  /** Still too slow at the lowest resolution: the quality one step lighter is suggested. */
  | { type: 'autoQuality'; mode: QualityMode }
  | { type: 'arrived' }
  | { type: 'batteryEmpty' }
  | { type: 'cruiseOff' }
  | { type: 'jump' }
  | { type: 'webglLost' }
  /** Shared world: the host's weather and day / night cycle (its hour is applied here). */
  | { type: 'worldSky'; weather: WeatherType; auto: boolean }
  /** On the way to a world of the game, there, or its files did not come (data/worlds.ts). */
  | { type: 'world'; world: WorldId; phase: 'loading' | 'ready' | 'error' }
  | { type: 'autopilotBlocked'; first: boolean }
  /** Reached the waypoint riding by hand (the autopilot has its own `arrived`). */
  | { type: 'waypointReached' }
  /** The autopilot holds back: a vehicle in the blind spot on the side it wanted to move to. */
  | { type: 'blindSpot'; side: 'left' | 'right' }
  /** The "Overtake" button: what becomes of it. */
  | { type: 'autopilotPass'; what: PassNews }
  | { type: 'autopilotGiveWay' }
  /** Middle click: throttle held where it is (×1) or back to 0 % (×2). */
  | { type: 'throttle'; held: boolean; percent: number }
  /** Free camera speed changed with the wheel (m/s). */
  | { type: 'freeCamSpeed'; mps: number }
  /** Touch: tilt steering gave no reading (no gyroscope / refused), or its zero was set again. */
  | { type: 'tiltUnavailable' }
  | { type: 'tiltCalibrated' }
  /** Touchpad: its radial menu (open / ring / highlighted sector), and a touchpad seen in mouse mode. */
  | { type: 'radial'; open: boolean; ring: 0 | 1; sel: number }
  | { type: 'touchpadDetected' };

export interface EngineCallbacks {
  getState: () => GameState;
  onTick: (t: SimTick) => void;
  onEvent: (e: EngineEvent) => void;
  onAction: (a: GameAction) => void;
}

export interface EngineDebugInfo {
  /** The homes of the Quartier des Cèdres (tests): the one the rider is at, its access, E there, the ceiling over them; the rider and the camera. */
  home?: { id: number | null; access: string; host?: string | null; prompt: string | null; ceiling: number | null; garageOpen: boolean; rider: number[]; cam: number[] };
  /** The speed effect (tests): its strength, the lines drawn, the step reached, the cars brushed in a row. */
  rush?: { level: number; lines: number; ring: boolean; centre: number[]; tier: number; combo: number };
  /** The phone in the hand (tests): pose, glance, model ready, detail level, LED lit, drawn, first person. */
  phone?: { pose: number; glance: number; look: number; ready: boolean; level: number; lit: boolean; shown: boolean; fp: boolean; docked?: { ready: boolean; shown: boolean; pos: number[] | null } };
  /** The mountain road (tests): NPC hoverboarders near the rider, pieces built, the grip, the board's snow and dirt, a wash going on. */
  mountain?: { riders: number; pieces: number; grip: number; grime: Grime; washing: string | null };
  /** Traffic lights (tests): drawn, with the detailed model, lit per colour, pedestrian figures. */
  trafficLights?: ReturnType<TrafficLights["stats"]>;
  /** TENZA E-SKATE (tests): the remote's view, its LEDs lit, the brake. */
  skate?: (SkateTelemetry & { leds: number; brake: number }) | null;
  /** TENZA NEW YEAR 2027 (tests): fireworks going on, how far the summit's stand is (m). */
  newYear?: { fireworks: boolean; standDistance: number };
  fps: number;
  stepMs: number;
  renderMs: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  vehicles: number;
  pedestrians: number;
  /** The gas stations near the player: cars at them or coming, drivers out, hoses. */
  wash: { busy: string[]; count: { in: number; fuelled: number; out: number } };
  gas: { cars: ReturnType<TrafficSystem['gasCars']>; drivers: number; hoses: number; count: { in: number; fuelled: number; out: number } };
  /** The residents of Les Érables in sight: [x, z]. */
  residents: number[][];
  /** Their dogs: [x, z, heading]. */
  dogs: number[][];
  /** Cars of the highway stopping in a rest area. */
  restParking: { x: number; z: number; area: string; bay: number; phase: string }[];
  orbs: number;
  colliders: number;
  buildings: number;
  quality: QualityMode;
  liteShading: boolean;
  position: { x: number; y: number; z: number };
  speedKmh: number;
  mounted: boolean;
  ragdoll: boolean;
  paused: boolean;
  inputEnabled: boolean;
  nearestOrb: { x: number; z: number; dist: number } | null;
  simTime: number;
  honks: number;
  /** My horn: cars that moved over, people who heard it, times it sounded. */
  hornYields: number;
  /** Ramps, cars and fast NPC riders: onto a ramp from the city, merged onto the ring, off it, back in the city; cars on a ramp / riders on the ring now. */
  /** `trips`: cars of Les Érables that drove into town, cars of the city that went down the road home. */
  /** The snow (cover, deep snow, on the roads, cleared by the plows) and the snowplows near the player. */
  snow: { cover: number; depth: number; road: number; clear: number; blizzard: number; water: number; slush: number; plows: { x: number; z: number; heading: number; speed: number }[] };
  ramps: { cars: { fromCity: number; up: number; down: number; toCity: number; on: number }; trips: { toCity: number; home: number; goingCity: number; goingHome: number; hwToErables: number; net: number }; riders: { fromCity: number; up: number; down: number; toCity: number; highway: number } };
  hornHeard: number;
  hornCount: number;
  /** K held down: my horn sounding until let go. */
  hornHeld: boolean;
  /** Renderer pixel ratio (dynamic on touch devices) and touch mode. */
  pixelRatio: number;
  touch: boolean;
  /** RIDE-X: how far the rider rocks (rad, + forwards). */
  riderBalance: number;
  laneChanges: number;
  /** Traffic: cars that stopped at a STOP sign then went, jams cleared, cars taken out of jams. */
  stopSigns: number;
  jamsCleared: number;
  vanished: number;
  autopilot: { status: string; targetKmh: number; blocked: boolean; sensors: number[] };
  hour: number;
  camera: { x: number; y: number; z: number; firstPerson: boolean; free: boolean; freeSpeed: number; fov: number; yaw: number };
  heading: number;
  nearVehicles: { x: number; z: number; heading: number; speed: number }[];
  lastImpact: { t: number; x: number; z: number; tag: string; kmh: number; status: string } | null;
  /** World pose of the board mesh (tests check it stays aligned with the rider). */
  board: { x: number; z: number; yaw: number };
  /** TENZA Stores: the one the rider is in, how open each door is, the presentation camera. */
  store: { inside: string | null; doors: number[]; presenting: boolean };
}

const tmpV = new THREE.Vector3();
/** Weather on the wire (shared world): index in this list. */
const WEATHER_CODES: WeatherType[] = ['clear', 'rain', 'fog', 'snow', 'blizzard', 'freezing'];
// Regenerative braking: share of the energy used that braking may give back,
// cap of that reserve (share of the battery), and what a stop from the
// board's top speed gives back (share of the battery)
/** Regenerative braking on (wheel = accelerator): the lever holds this long after the last notch… */
const LEVER_HOLD = 0.45;
/** The e-skate rolling to the rider when called (m/s, about 32 km/h). */
const SKATE_ROLL_SPEED = 9;
/** …then springs back to 0 % at this rate (%/s): 100 % → 0 in about 0.6 s. */
const LEVER_RETURN = 160;
/** Touch: how fast the throttle lever opens / closes (%/s). */
const TOUCH_LEVER_UP = 80;
const TOUCH_LEVER_DOWN = 200;

const REGEN_BANK_SHARE = 0.6;
const REGEN_BANK_MAX = 0.08;
const REGEN_SHARE = 0.03;
/** A horn held down: the people and cars around hear it again this often (s). */
const HORN_REHEAR = 1.2;

export class GameEngine {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private collisions = new CollisionWorld();
  private city: CityBuildResult;
  private highway: HighwayBuildResult;
  private erables: ErablesBuildResult;
  private residential: ResidentialBuildResult;
  /** The homes of the Quartier des Cèdres, inside (doors, garage, furniture). */
  private homes: HomeSystem;
  /** The prompt shown now is a home's (touch: the tap works it). */
  private homePromptNow = false;
  private erablesLife = new ErablesLife();
  private gasLife = new GasLife();
  private gasStations: GasStationVisuals;
  private metroVisuals: MetroVisuals;
  private metro = new MetroSystem();
  /** The board goes along in the metro: it waits at the exit of the station one is in. */
  private metroBoard = false;
  /** How near the rider is to falling, -1 … 1 (last frame): the arms wave. */
  private balanceRatio = 0;
  /** The Route du Mont Givré and its hoverboarders. */
  private mountain: MountainBuildResult;
  private mountainRiders: MountainRiders;
  /** The player washing the board at a wash station (its id), and how long is left. */
  private washing: { id: string; t: number } | null = null;
  /** Snow and dirt on the board being ridden (its id), shown on it. */
  private grime: Grime = { ...CLEAN };
  private grimeBoard = -1;
  // --- TENZA E-SKATE (data/eskate.ts): its power sequence, the remote's link, the direction ---
  private skPower: PowerState = { phase: 'off', t: 0 };
  /** The board's power as last seen (null: not the e-skate; the sequence starts from the save, without playing). */
  private skPowered: boolean | null = null;
  private skLink: LinkState = { link: 'disconnected', t: 0 };
  private skDir: 1 | -1 = 1;
  private skBrake = 0;
  private skTrip = 0;
  private skBump = 0;
  private skVy = 0;
  private skTelemetry: SkateTelemetry | null = null;
  // --- TENZA NEW YEAR 2027: the golden fireworks, the stand at the summit of the Mont Givré ---
  private fireworks!: Fireworks;
  /** Christmas outside (lights, big trees, snowmen), in season. */
  private xmas!: ChristmasDecor;
  private xmasSeason = isChristmasSeason();
  private nyTrail = new THREE.Color();
  private nyStand!: { group: THREE.Group; turn: THREE.Group; bm: BoardMesh; led: THREE.Color };
  // --- Mode tournage (src/game/cinematic.ts): the shot, how long it has run, what it chose ---
  private filmShot: ShotId | null = null;
  private filmT = 0;
  private filmMem: ShotMemory = {};
  private filmCut = false;
  /** Notches turned on the HUD's X-REMOTE thumb wheel since the last frame (the same lever as the mouse wheel). */
  private remoteWheel = 0;
  private grimeLayer = new GrimeLayer();
  // --- The cold (systems/Climate): the ice under the board (0 … 1), on the board, how cold the rider is ---
  private iceUnder = 0;
  private boardIce = 0;
  private iceShell = new IceShell();
  /** The board called while stuck in the ice: its heating frees it, then it comes. */
  private defrosting = false;
  private struckAt = -10;
  private stuckTold = -10;
  private chill: Chill = { ...WARM };
  private coldStage: 'warm' | 'shiver' | 'hurt' = 'warm';
  private dyingTold = false;
  private felt = 8;
  private shiver = 0;
  /** The day of the shared world (its host's), for its temperatures. */
  private sharedDay: number | null = null;
  private fanPos = new THREE.Vector3();
  private fanSide = new THREE.Vector3();
  private fanRight = new THREE.Vector3();
  /** How well the board holds the ground now (1 dry … ~0.5 packed snow), for the HUD and the tests. */
  groundGrip = 1;
  private lastPass = -10;
  /** The officers filling up their car nearby: Agent Lucas, a copy each (two at most; the others, and he till he is fetched, as the drivers). */
  private pumpOfficers: { who: number; model: OfficerModel }[] = [];
  private updatePumpOfficers(dt: number, near: boolean) {
    if (!near && !this.pumpOfficers.length) return;
    while (near && this.pumpOfficers.length < 2) {
      const model = new OfficerModel(this.quality.shadows);
      model.preload(this.qualityMode === 'high' || this.qualityMode === 'ultra');
      this.scene.add(model.group);
      this.pumpOfficers.push({ who: -1, model });
    }
    const out = this.gasLife.people.filter((p) => p.role === 'officer' && Math.hypot(p.x - this.phys.x, p.z - this.phys.z) < 110);
    for (const o of this.pumpOfficers) if (!out.some((p) => p.id === o.who)) o.who = -1;
    for (const p of out) {
      const o = this.pumpOfficers.find((q) => q.who === p.id) ?? this.pumpOfficers.find((q) => q.who < 0);
      if (!o) continue;
      o.who = p.id;
      p.hidden = o.model.ready;
    }
    for (const o of this.pumpOfficers) {
      const p = out.find((q) => q.id === o.who);
      o.model.update(dt, p ? { x: p.x, y: p.y, z: p.z, heading: p.heading, sink: 0, cuffT: null, calm: true, grip: p.grip } : null);
    }
  }

  /** The residents of Les Érables: every frame (they walk), next to nothing far from the neighbourhood. */
  private updateLife(dt: number) {
    const was = this.erablesLife.people.length > 0;
    this.erablesLife.update(Math.min(0.1, dt), this.time, this.phys.x, this.phys.z, this.env.nightFactor);
    this.peds.locals = this.erablesLife.people;
    // (the drivers filling up at the gas stations, their hoses)
    const pumping = this.traffic.pumpCars();
    this.gasLife.update(pumping, (type) => CAR_DIMS[type]);
    this.updatePumpOfficers(Math.min(0.1, dt), pumping.some((c) => c.type === 'police' && Math.hypot(c.st.x - this.phys.x, c.st.z - this.phys.z) < 130));
    // (and the one at the till of the shops nearby)
    const shops = GAS_STATIONS.map((st, id) => ({ st, id })).filter(({ st }) => Math.hypot(st.x - this.phys.x, st.z - this.phys.z) < 45);
    this.peds.drivers = shops.length ? [...this.gasLife.people, ...GasLife.clerks(shops)] : this.gasLife.people;
    this.gasStations.setHoses(this.gasLife.hoses);
    if (this.metro.inside) this.peds.drivers = this.metro.people(this.phys.x);
    // (the mountain's hoverboarders: drawn by the people renderer, the same as the city's)
    this.peds.mountainRiders = this.mountainRiders.drawList;
    if (was || this.erablesLife.people.length > 0) this.erables.setLife(this.erablesLife.dogs, this.erablesLife.jets);
  }
  private stations: StationVisuals;
  private stores: StoreSystem;
  /** The TENZA Stores' car parks (built once, always there). */
  private parkings: ParkingVisuals;
  private cityWashes: CityWashVisuals;
  /** The snowplow depot's yard and roofs (the snow lies on them). */
  private depotGround: THREE.MeshStandardMaterial;
  private trafficLights: TrafficLights;
  /** TENZA NEW YEAR 2027's sounds: read, was it on (null: not known yet), its startup music playing until. */
  private nyAudioLoaded = false;
  private nyWasOn: boolean | null = null;
  private nyStartupUntil = 0;
  /** Light controllers: when they were last placed round the rider, time gathered for their next step. */
  private lastControl = -10;
  private signalStep = 0;
  /** "ATTENTION : FEU ROUGE" shown (a red light ahead of the rider), held a moment. */
  private redLightT = 0;
  private storeFrame: StoreFrame | null = null;
  /** The thunders on their way (after their flash). */
  private thunders: { at: number; x: number; z: number; dist: number }[] = [];
  /** TENZA Store's studio: what is being tried on the rider's board (shop › customisation). */
  private studioPreview: Partial<HoverboardCustomization> | null = null;
  private studioRefs: unknown[] = [];
  private labelRefs: unknown[] = [];
  private presentAt = new THREE.Vector3();
  private env: Environment;
  private model: PlayerModel;
  /** Other players (multiplayer). */
  private remote!: RemotePlayers;
  private phys: HoverboardPhysics;
  /** Snow, puddles and water: what the ground does under what moves on it. */
  private ground: GroundPhysics;
  private landed = 0;
  private cam: CameraController;
  private effects: BoardEffects;
  private traffic: TrafficSystem;
  private police: PoliceSystem;
  private policeTouch: Contact[] = [];
  private policeVisuals: PoliceVisuals;
  private lastWanted = 'null';
  /** The snowplows' model, where the traffic's snowplows are. */
  private plowFleet = new SnowPlowFleet();
  private officerModel!: OfficerModel;
  /** The police films: a check of the papers, a chase that begins (engine/PoliceFilm). */
  private film!: PoliceFilm;
  private peds: PedestrianSystem;
  private orbs: CollectibleSystem;
  private autopilot = new AutopilotSystem();
  /** TENZA PILOT, at the autopilot's controls (Elite Ultra insurance). */
  private pilotRide = new PilotRide();
  /** Records seconds of riding for the pilot's trainings: only while the player agrees (settings). */
  private recorder: ExperienceRecorder | null = null;
  private input: InputManager;
  /** Touch controls (phones, tablets): invisible zones, gestures only. */
  private touch: TouchInput;
  private touchOn = false;
  /** Something to interact with now (or stopped on the board): a centre tap interacts. */
  private interactNow = false;
  /** Touch devices: the pixel ratio follows the frame rate. */
  private dynRes = new DynamicResolution(1);
  private autoQuality = new AutoQuality();
  /** Laptop touchpad controls (no mouse, no keyboard). */
  private pad: TouchpadInput;
  private padOn = false;
  private quality: QualityProfile;
  private qualityMode: QualityMode;
  private raf = 0;
  private last = performance.now();
  private disposed = false;
  private paused = false;
  /** A menu hides the whole picture (App): not drawn while paused. */
  covered = false;
  private time = 0;
  private resizeObs: ResizeObserver | null = null;
  /** HIGH and ULTRA: the picture worked over (glow, colours). */
  private postFx!: PostFx;
  /** TENZA OPTIMIZATION ENGINE: what is drawn round the player, against the computer's speed. */
  private toe = new Toe();

  // Runtime rider state
  private mounted = true;
  private ragdoll = false;
  /** The equipped board overheating (systems/Hospital): where it burns, how long into its stage. */
  private fire: { boardId: number; stage: 'smoke' | 'fire'; t: number; x: number; y: number; z: number; killed: boolean } | null = null;
  private fireFx!: BoardFireFx;
  /** Burnt: lying there until revived (the hospital's bill answered). */
  private dead = false;
  private ragdollT = 0;
  private recoverDelay = 2.4;
  private recovering = 0;
  private fallDir = 1;
  private fallMode: FallMode = 'side';
  private fallHard = 0.4;
  private parked = { x: 0, z: 0, heading: 0 };
  /** Visual hop when getting on / off the board (see PlayerModel.applyHop). */
  private hop: { t: number; x: number; z: number; yaw: number } | null = null;
  private boardDetached = false;
  /**
   * Board flying back to the rider (called from the TENZA app): 'vanish' (far boards:
   * lift off and disappear in a flash) → 'fly' (arc from the start point, or
   * from where it reappears near the rider, down to 1.6 m in front of them).
   */
  private summon: {
    phase: 'vanish' | 'fly' | 'roll'; t: number; dur: number;
    from: { x: number; y: number; z: number; h: number };
    appear: boolean;
  } | null = null;
  private summonFlash!: THREE.Sprite;
  /** The e-skate rolling to the rider by itself: its speed (m/s, its wheels turn with it). */
  private summonRoll = 0;
  /** The boards set down besides the equipped one (systems/BoardsOut), and the state's list last seen. */
  private outBoards = new OutBoards(this.scene);
  /** The anime speed effect: its rules, its lines. */
  private rush = new SpeedRush();
  private speedLines = new SpeedLines();
  private outSeen: { list: unknown; customs: unknown } = { list: null, customs: null };
  /** TENZA app › Remote: the board driven (-1: the equipped one, parked) and the buttons held; the parked board's speed. */
  private remoteCtl: { target: number; throttle: number; steer: number } | null = null;
  private remoteSpeed = 0;
  private summonTrail!: THREE.Points;
  private trailAge = 99;
  private lever = 0; // throttle lever -100..100 (below 0: brake, then reverse)
  /** When the last car pulling away was heard (s): one at a time. */
  private lastPullAway = -1e9;
  /** The phone is out (see setPhoneOpen); its horn button held down. */
  private phoneOpen = false;
  private uiOpen = false;
  /** The phone in the hand: the pose 0 … 1 (out of the pocket, held, looked at). */
  private phonePose = 0;
  /** The newest notification seen (a new one: the phone's LED blinks); -1 before the first look. */
  private lastNotifId = -1;
  /** What the phone in the hand shows (rebuilt when the minute, the wallpaper or the board's colour change). */
  private phoneScreen: PhoneScreenInfo = { clock: '', wall: ['#030712', '#1e1b4b', '#0e7490'], led: '#22d3ee', battery: 1 };
  private phoneScreenKey = '';
  /** The phone put on the board: its screen (the one above, with its own battery and the charging badge). */
  private dockScreen: PhoneScreenInfo | null = null;
  private dockScreenKey = '';
  /** First person, phone out: its screen on the page (written each frame for the phone's interface). */
  private fpRect: FpScreenRect = { x: 0, y: 0, w: 0, h: 0, alpha: 0 };
  private lastInside: string | null = null;
  private phoneHorn = false;
  /** Touch, automatic acceleration: the throttle is opening by itself; it then eases back to touchBase (where the lever was). */
  private touchPedal = false;
  private touchBase = 0;
  /** Regenerative braking on: seconds the lever still holds after the last wheel notch (then it springs back). */
  private leverHold = 0;
  /** Middle click ×1: the lever is held where it is (no spring back) until a double click. */
  private leverLocked = false;
  private cruiseI = 0; // cruise control integral term
  private lastMusicPos = -1;
  private stepMs = 0;
  /** Test hook: >1 runs several fixed simulation steps per frame and renders less. */
  private timeScale = 1;
  private renderSkip = 0;
  private avgThrottle = 0.75;
  private holdBrake = false;
  private laneKeeper = new LaneKeeper();
  private lkStatus = '';
  private lkLane = '';
  private lkTurn = '';
  /** Regenerative braking: energy that braking may give back (battery km), total given back, HUD flash. */
  private regenBank = 0;
  private regenTotalKm = 0;
  private regenFlash = 0;
  private lastApTarget = 0;
  private lastImpact: EngineDebugInfo['lastImpact'] = null;
  private renderMs = 0;
  private burst = 0;
  private overdriveEnergy = 100;
  private lastCommittedEnergy = 100;
  private overdriveWasActive = false;
  private hour = 9;
  private lastCommittedHour = 9;
  private lastImpactTime = 0;
  private pendingJump = false;
  private walkPhase = 0;

  // Accumulators flushed at each tick
  private acc = { dist: 0, battery: 0, wear: { thruster: 0, levitation: 0, coupling: 0 }, money: 0, moneyDist: 0, activations: 0, maxSpeed: 0, play: 0, cold: 0 };
  private lastTick = 0;
  private lastTelemetry = 0;
  private lastCull = 0;
  private lastSignals = 0;
  // Shared world (online): the other riders of my world, who runs the traffic
  // and the NPCs, the clock of the traffic lights (the host's when following)
  private rides: RemoteRide[] = [];
  private othersNow: OtherPlayer[] = [];
  private worldRole: WorldRole = 'solo';
  private worldClock = 0;
  private lastRemoteMusic = 0;
  private apBlocked = false;
  private apSensors = [-1, -1, -1, -1];
  private apSensorPeople = [false, false, false, false];
  /** Blind spots (left, right) for the HUD, and the last time the autopilot waited for one (beep). */
  private blindSpots = [0, 0];
  private blindWaitSide = 0;
  private apBlockedAlert = 0;
  /** Waypoint already reached (riding there by hand): told once. */
  private wpReached = '';
  private lastSkySent = '';
  private lastSkyAt = 0;
  private signalOffset = 0;
  private lastFrameAt = -1;
  private worldSeq = 0;
  private lastWorldSent = 0;
  private lastRide: RideState | null = null;
  /** My board out in the world (parked, flying back): x, y, z, yaw, scale, as placed last frame (sent to the others). */
  private boardWorld: number[] | null = null;
  /** My horn (K): how many times it sounded (the others hear each new one) and which one. */
  private hornCount = 0;
  private hornId = DEFAULT_HORN;
  /** K held down: my horn sounds on; the people and cars around hear it again every HORN_REHEAR s. */
  private hornHeld = false;
  /** Free camera as last seen in the game state. */
  private freeCamState = false;
  /** Test hook: a fixed camera (screenshots of places the chase camera cannot frame). */
  private debugView: { pos: THREE.Vector3; look: THREE.Vector3; fov: number; smooth: boolean; cut: boolean } | null = null;
  /** The home TV: the see-through pass on its screen (the YouTube player is behind the canvas). */
  private tvHole: { scene: THREE.Scene; mesh: THREE.Mesh } | null = null;
  /** A video just started on the home TV: the view framed on it, from the sofa, till the rider moves. */
  private tvView: { pos: THREE.Vector3; look: THREE.Vector3; fov: number; smooth: boolean; cut: boolean; x: number; z: number } | null = null;
  private tvToken = 0;
  private hornRehear = 0;
  /** The other players' horns held down (they sound until let go): time to their next "heard again". */
  private hornsHeld = new Map<string, number>();
  private lastHornCheck = 0;
  /** The other players' honk counts seen so far. */
  private hornsSeen = new Map<string, number>();
  /** My board's horn, its sound file got ready. */
  private preparedHorn = '';
  private fpsFrames = 0;
  private fpsTime = 0;
  private fps = 0;

  // Change detection for events
  private lastStation: string | null = null;
  private lastInteractionKey = '';
  private lastApStatus = '';
  private lastRouteIndex = -1;
  private batteryEmptyNotified = false;
  private impactG = 1;
  private lastState: GameState;

  // Navigation visuals
  private waypoint = new THREE.Group();
  private waypointDiamond: THREE.Mesh;
  private routeLine: THREE.Line;
  private routeKey = '';
  private navArrow: THREE.Mesh;
  private ledColor = new THREE.Color();

  constructor(private container: HTMLElement, private cb: EngineCallbacks) {
    const s = cb.getState();
    this.lastState = s;
    this.qualityMode = s.performanceMode || 'standard';
    this.quality = getQualityProfile(this.qualityMode);
    const q = this.quality;

    // Weak devices: the lighter shading, for the whole session (set before anything is drawn)
    if (this.qualityMode === 'mobile' || this.qualityMode === 'light') useLiteShading();
    // (alpha: only the home TV's screen is ever see-through, on the YouTube player behind)
    this.renderer = new THREE.WebGLRenderer({ antialias: q.antialias, powerPreference: 'high-performance', stencil: false, alpha: true });
    this.renderer.setClearAlpha(1);
    // (textures seen at a slant: fewer samples on a weak device, more on HIGH and ULTRA)
    const look = getQualityLook(this.qualityMode), hwAniso = this.renderer.capabilities.getMaxAnisotropy();
    if (liteShadingOn()) this.renderer.capabilities.getMaxAnisotropy = () => Math.min(hwAniso, look.maxAnisotropy || 2);
    THREE.Texture.DEFAULT_ANISOTROPY = Math.min(hwAniso, look.anisotropy);
    this.postFx = new PostFx(this.renderer);
    this.postFx.setLook(look);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, q.pixelRatioCap));
    this.dynRes.reset(Math.min(window.devicePixelRatio || 1, q.pixelRatioCap));
    this.renderer.setSize(container.clientWidth || 1, container.clientHeight || 1);
    this.renderer.shadowMap.enabled = q.shadows;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.innerHTML = '';
    container.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.outline = 'none';
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost, false);

    this.camera = new THREE.PerspectiveCamera(62, (container.clientWidth || 1) / (container.clientHeight || 1), 0.1, Math.max(700, q.viewDistance * 1.15));

    // --- World --------------------------------------------------------------------
    this.city = buildCity(this.scene, this.collisions, { shadows: q.shadows, skyline: q.farSkyline });
    this.highway = buildHighway(this.scene, this.collisions, { shadows: q.shadows, lightPoolMaterial: this.city.lightPoolMaterial, detail: Math.max(0.35, Math.min(1, q.viewDistance / 900)) });
    this.erables = buildErables(this.scene, this.collisions, { shadows: q.shadows, lightPoolMaterial: this.city.lightPoolMaterial, detail: Math.max(0.6, Math.min(1.2, q.viewDistance / 750)) });
    this.residential = buildResidential(this.scene, this.collisions, { shadows: q.shadows, lightPoolMaterial: this.city.lightPoolMaterial, detail: Math.max(0.6, Math.min(1.2, q.viewDistance / 750)) });
    this.homes = new HomeSystem(this.residential);
    this.xmas = buildChristmasDecor(this.scene, this.collisions, { ...this.city.decor, heads: this.city.streetlightHeads }, { shadows: q.shadows, lite: this.qualityMode === 'light' || this.qualityMode === 'mobile' });
    this.mountain = buildMountain(this.scene, this.collisions, { shadows: q.shadows, detail: Math.max(0.35, Math.min(1, q.viewDistance / 900)) });
    this.fireworks = new Fireworks(this.scene);
    this.scene.add(this.speedLines.group);
    this.nyStand = this.buildNewYearStand(q.shadows);
    this.mountainRiders = new MountainRiders(this.scene, q.shadows);
    buildSpeedSigns(this.scene, this.collisions);
    this.stations = buildStations(this.scene, this.collisions, { shadows: q.shadows });
    const lightQ = this.qualityMode === 'light' || this.qualityMode === 'mobile';
    this.stores = new StoreSystem(this.scene, this.collisions, {
      shadows: q.shadows, lights: !lightQ, customers: lightQ ? 2 : 5,
      glassTransmission: this.qualityMode === 'high' || this.qualityMode === 'ultra',
    });
    this.stores.interiorShowDist = lightQ ? 40 : 70;
    this.parkings = buildParkings(this.scene, this.collisions, { shadows: q.shadows, logoTex: this.stores.visuals.logoTex });
    this.cityWashes = buildCityWashes(this.scene, this.collisions, { shadows: q.shadows });
    this.depotGround = buildPlowDepot(this.scene, this.collisions, { shadows: q.shadows }).ground;
    buildHospital(this.scene, this.collisions, { shadows: q.shadows });
    this.addAirport('tenza');
    this.policeVisuals = buildPolice(this.scene, this.collisions, { shadows: q.shadows });
    this.gasStations = buildGasStations(this.scene, this.collisions, { shadows: q.shadows });
    this.metroVisuals = buildMetro(this.scene, this.collisions, { shadows: q.shadows });
    // (the traffic lights: the designer's model for the nearest ones, more of them in higher qualities)
    this.trafficLights = new TrafficLights(this.scene, { detail: ({ mobile: 0, light: 4, standard: 8, high: 16, ultra: 24 } as Record<string, number>)[this.qualityMode] ?? 16, shadows: q.shadows, lite: !q.shadows });
    this.env = new Environment(this.scene, this.renderer, q);
    // (the painted skies: the light pictures on phones and light quality)
    this.env.loadSkyboxes(this.qualityMode === 'mobile' || this.qualityMode === 'light');
    this.setupToe();
    this.tenzaLights = [...this.city.streetlightHeads, ...this.highway.lightHeads, ...this.erables.lightHeads, ...this.residential.lightHeads, ...this.stations.anchors, ...this.stores.visuals.anchors, ...this.parkings.lampHeads, ...this.gasStations.lightHeads];
    this.env.setLightCandidates(this.tenzaLights);
    this.yaounde = new Yaounde(this.scene, this.collisions, { shadows: q.shadows, quality: this.qualityMode, lightPoolMaterial: this.city.lightPoolMaterial }, YAOUNDE_KIT);
    this.dakar = new Yaounde(this.scene, this.collisions, { shadows: q.shadows, quality: this.qualityMode, lightPoolMaterial: this.city.lightPoolMaterial }, DAKAR_KIT);

    // --- Player -------------------------------------------------------------------
    newYearLook.lite = this.qualityMode === 'mobile' || this.qualityMode === 'light';
    noelLook.hd = this.qualityMode === 'high' || this.qualityMode === 'ultra';
    this.model = new PlayerModel(q.shadows, { own: true });
    this.model.board.add(this.grimeLayer.group, this.iceShell.group);
    this.scene.add(this.iceShell.shards);
    this.model.setPhoneQuality(this.qualityMode);
    this.remote = new RemotePlayers(this.scene);
    this.remote.onOfficer = (cue, x, z) => this.policeCue(cue, x, z);
    this.remote.setQuality(this.qualityMode);
    this.model.headlight.castShadow = false;
    this.model.root.name = 'player';
    this.scene.add(this.model.root);
    this.phys = new HoverboardPhysics(this.collisions);
    this.ground = new GroundPhysics(this.scene, this.renderer, q);
    this.phys.water = this.ground.under;
    const p = s.playerPosition || SPAWN_POINT;
    const startBlocked = !isInsideWorld(p.x, p.z) || this.collisions.isBlocked(p.x, p.z, 0.6, getGroundHeight(p.x, p.z, p.y));
    if (startBlocked) this.phys.teleport(SPAWN_POINT.x, SPAWN_POINT.z, SPAWN_ROTATION);
    else this.phys.teleport(p.x, p.z, s.playerRotation ?? 0, p.y);
    // (left in Yaoundé: its files first, then there)
    // (Dakar is for the admins' test page only)
    if (insideYaounde(this.phys.x, this.phys.z) || insideDakar(this.phys.x, this.phys.z)) {
      this.arrival = { x: p.x, z: p.z, heading: s.playerRotation ?? 0 };
      this.arrivalWorld = insideDakar(this.phys.x, this.phys.z) ? 'dakar' : 'yaounde';
    }
    this.mounted = s.isMounted !== false;
    this.parked = { x: this.phys.x, z: this.phys.z, heading: this.phys.heading };
    // (back on foot as left: the board where it was put down, if still a free spot near by)
    const pb = s.parkedBoard;
    if (!this.mounted && !startBlocked && pb && Math.hypot(pb.x - this.phys.x, pb.z - this.phys.z) < 400 && isInsideWorld(pb.x, pb.z)
      && !this.collisions.isBlocked(pb.x, pb.z, 0.4, getGroundHeight(pb.x, pb.z, p.y))) this.parked = { ...pb };
    this.overdriveEnergy = s.overdriveEnergy ?? 100;
    this.lastCommittedEnergy = this.overdriveEnergy;
    this.hour = s.timeOfDay ?? 9;
    this.lastCommittedHour = this.hour;

    this.cam = new CameraController(this.camera, this.collisions);
    this.cam.groundAt = (x, z) => (insideDakar(x, z) ? dakarGroundHeight(x, z) : insideYaounde(x, z) ? yaoundeGroundHeight(x, z) : !isInCityArea(x, z) && !insideErables(x, z) && inMountainLand(x, z) ? mountainTerrain(x, z) : null);
    this.effects = new BoardEffects(this.scene, q.trailParticles, q.supporterTrail);
    this.fireFx = new BoardFireFx(this.scene);
    this.traffic = new TrafficSystem(this.scene, q.shadows);
    this.police = new PoliceSystem(this.traffic, (a, b, y) => {
      const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz);
      return d < 0.5 || this.collisions.castRay(a.x, a.z, dx / d, dz / d, d, 0.15, y) >= d - 0.4;
    }, Math.random, {
      solid: (q, r, y) => this.collisions.resolveCircle(q, r, y, this.policeTouch) > 0,
      ranRed: (a, b) => ranRedLight(a, b, this.signalTime),
      // (the board set down: the officer goes round it)
      things: () => (this.mounted ? [] : [{ x: this.parked.x, z: this.parked.z, heading: this.parked.heading, l: 1.4, w: 0.7 }]),
      people: (x, z, r) => {
        const near = (m: { x: number; z: number }) => Math.abs(m.x - x) < r && Math.abs(m.z - z) < r;
        return [...this.walkersNear(x, z, r), ...this.peds.getRiders().filter(near)];
      },
    });
    this.scene.add(this.plowFleet.group);
    this.officerModel = new OfficerModel(q.shadows);
    this.film = new PoliceFilm(this.police, {
      reach: (ax, az, bx, bz, y) => {
        const dx = bx - ax, dz = bz - az, d = Math.hypot(dx, dz);
        return d < 0.1 ? d : Math.min(d, this.collisions.castRay(ax, az, dx / d, dz / d, d, 0.25, y - 0.3));
      },
      ground: (x, z, y) => this.cam.groundAt?.(x, z) ?? getGroundHeight(x, z, y),
    });
    this.scene.add(this.officerModel.group, this.film.card);
    this.peds = new PedestrianSystem(this.scene, q.shadows);
    this.peds.setDakarRoadSource(dakarRoadsNear);
    this.traffic.setDakarRoadSource(dakarRoadsNear);
    // (the police officers on foot too, mine and the other players')
    this.traffic.setPedestrianSource(() => {
      const officers = [this.police.officer, ...this.rides.map((r) => r.officer)].filter((o) => o != null);
      return officers.length ? [...this.peds.getPositions(), ...officers] : this.peds.getPositions();
    });
    this.traffic.setRiderSource(() => [...this.peds.getRiders(), ...this.mountainRiders.moving()]);
    // One at a time in a bay of a wash: cars, the city's hoverboarders, those of the district
    this.traffic.setBayQuery((bay) => this.peds.bayTaken(bay) || this.mountainRiders.bayTaken(bay));
    this.peds.setBayQuery((bay) => this.traffic.bayTaken(bay));
    this.mountainRiders.setSources((bay) => this.traffic.bayTaken(bay), () => this.traffic.getNearby(this.phys.x, this.phys.z, 330));
    // A driver unlocking their car in a TENZA car park: it flashes, then drives off into the traffic
    // (its bay's collider off meanwhile; the people only head for the cars still there)
    this.peds.onCarUnlock = (lot, bay) => this.traffic.unlockParked(lot.id, bay);
    this.peds.setCarQuery((lot, bay) => this.traffic.parkedHere(lot.id, bay));
    this.traffic.onParkedChange = (lotId, bay, present) => this.parkings.setCarSolid(lotId, bay, present);
    // A car of the street parking there: its driver gets out
    this.traffic.onParkedArrive = (lot, bay) => this.peds.driverOut(lot, bay);
    this.peds.setLanguage((s.language || 'fr') as SupportedLanguage);
    this.peds.setScenery(this.collisions);
    this.peds.stallsNear = (x, z, r) => (insideDakar(x, z) ? this.dakar : this.yaounde).stallsNear(x, z, r);
    this.traffic.hailing = () => this.peds.hailing();
    this.traffic.onBoard = (id, x, z) => this.peds.board(id, x, z);
    // NPC riders follow the cars (and, hosting a shared world, the other players)
    this.peds.setVehicleSource(() => (this.worldRole === 'host'
      ? [...this.traffic.getNearby(this.phys.x, this.phys.z, 3000), ...this.othersNow]
      : this.traffic.getNearby(this.phys.x, this.phys.z, 230)));
    this.orbs = new CollectibleSystem(this.scene);
    this.applyDensity(s);

    // --- Navigation visuals -------------------------------------------------------------
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.8, 1.3, 60, 16, 1, true).translate(0, 30, 0),
      new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
    );
    this.waypoint.add(beam);
    const ring = new THREE.Mesh(new THREE.RingGeometry(1.6, 2.3, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.85, side: THREE.DoubleSide, toneMapped: false }));
    ring.position.y = 0.08;
    this.waypoint.add(ring);
    this.waypointDiamond = new THREE.Mesh(new THREE.OctahedronGeometry(1.2), new THREE.MeshBasicMaterial({ color: 0xfbbf24, toneMapped: false }));
    this.waypointDiamond.position.y = 6;
    this.waypoint.add(this.waypointDiamond);
    this.waypoint.visible = false;
    this.scene.add(this.waypoint);
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3 * 400), 3));
    lineGeo.setDrawRange(0, 0);
    this.routeLine = new THREE.Line(lineGeo, new THREE.LineDashedMaterial({ color: 0xf59e0b, dashSize: 2, gapSize: 1.2, toneMapped: false }));
    this.routeLine.frustumCulled = false;
    this.scene.add(this.routeLine);
    this.navArrow = new THREE.Mesh(new THREE.ConeGeometry(0.35, 1.1, 8).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xf59e0b, toneMapped: false }));
    this.navArrow.visible = false;
    this.scene.add(this.navArrow);
    // Board recall effects: flash when it (dis)appears, glowing trail in flight
    this.summonFlash = new THREE.Sprite(new THREE.SpriteMaterial({ map: getGlowTexture(), color: 0x7dd3fc, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    this.summonFlash.visible = false;
    this.scene.add(this.summonFlash);
    const trailGeo = new THREE.BufferGeometry();
    trailGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3 * 40), 3));
    trailGeo.setDrawRange(0, 0);
    this.summonTrail = new THREE.Points(trailGeo, new THREE.PointsMaterial({ map: getGlowTexture(), color: 0x22d3ee, size: 0.9, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    this.summonTrail.frustumCulled = false;
    this.summonTrail.visible = false;
    this.scene.add(this.summonTrail);

    // --- Input ----------------------------------------------------------------------------
    this.input = new InputManager(this.renderer.domElement, this.handleAction, () => this.cb.onAction('pause'));
    this.input.onWorldClick = (x, y) => this.clickWorld(x, y);
    this.input.pointerLockEnabled = s.settings?.mouseLook !== false;
    this.input.setMouseEnabled(s.settings?.mouseControls !== false);
    this.touch = new TouchInput(this.renderer.domElement, this.handleAction, this.handleTouchIntent);
    this.pad = new TouchpadInput(this.renderer.domElement, this.handleAction, this.handlePadIntent, () => this.input.isIgnoringClick);

    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(container);
    (window as unknown as { __TENZA_DEBUG__?: () => EngineDebugInfo }).__TENZA_DEBUG__ = () => this.getDebugInfo();
    // Test hook (automated browser tests): place the rider without going through the map.
    // (keepBoard: the rider moves on foot and the parked board stays where it is)
    (window as unknown as { __TENZA_DEBUG_TELEPORT__?: (x: number, z: number, h?: number, keepBoard?: boolean) => void }).__TENZA_DEBUG_TELEPORT__ = (x, z, h, keepBoard) => {
      const parked = { ...this.parked };
      this.teleport(x, z, h);
      if (keepBoard && !this.mounted) this.parked = parked;
    };
    // Test hook: to the other world; what is drawn of Yaoundé
    (window as unknown as { __TENZA_DEBUG_WORLD__?: (w?: WorldId, x?: number, z?: number, h?: number) => object }).__TENZA_DEBUG_WORLD__ = (w, x, z, h) => {
      if (w) this.travel(w, x === undefined || z === undefined ? null : { x, z, heading: h ?? 0 });
      return { x: this.phys.x, y: this.phys.y, z: this.phys.z, world: this.world, arriving: this.arrival !== null, ...this.yaounde.stats(), dakar: this.dakar.stats() };
    };
    // Test hook: the boards off the rider (the equipped one parked: -1; the ones out), as the remote's radar sees them
    (window as unknown as { __TENZA_DEBUG_BOARDS__?: () => ReturnType<GameEngine['boardsLive']> }).__TENZA_DEBUG_BOARDS__ = () => this.boardsLive();
    // Test hook: what the optimization engine does (things looked after, put away, worlds shown, PC factor)
    (window as unknown as { __TENZA_DEBUG_TOE__?: () => ReturnType<Toe['stats']> }).__TENZA_DEBUG_TOE__ = () => this.toe.stats();
    // Test hook: the worked-over picture of another quality, the rest kept (pictures on a slow test machine)
    (window as unknown as { __TENZA_DEBUG_LOOK__?: (mode: QualityMode) => boolean }).__TENZA_DEBUG_LOOK__ = (mode) => {
      this.postFx.setLook(getQualityLook(mode));
      return this.postFx.on;
    };
    // Test hook: the chase camera's pitch (radians above the horizon) and zoom, as the mouse and the wheel set them
    (window as unknown as { __TENZA_DEBUG_CAM__?: (pitch: number, zoom: number) => void }).__TENZA_DEBUG_CAM__ = (pitch, zoom) => {
      this.cam.pitch = pitch;
      this.cam.zoom = zoom;
    };
    (window as unknown as { __TENZA_DEBUG_VIEW__?: (p: number[] | null, l?: number[], fov?: number) => void }).__TENZA_DEBUG_VIEW__ = (p, l, fov) => {
      this.debugView = p && l ? { pos: new THREE.Vector3(p[0], p[1], p[2]), look: new THREE.Vector3(l[0], l[1], l[2]), fov: fov ?? 70, smooth: false, cut: true } : null;
    };
    // Test hook: a check on the motorway: a patrol there now, behind the rider (`go`: at once); the card's match, its step
    (window as unknown as { __TENZA_DEBUG_CHECK__?: (go?: boolean) => unknown }).__TENZA_DEBUG_CHECK__ = (go) => {
      const { x, y, z, heading } = this.phys;
      if (go && !this.police.check) {
        const id = this.traffic.chaseSpawn(x - Math.sin(heading) * 32, y, z - Math.cos(heading) * 32, heading, this.phys.speed);
        if (id) this.police.startCheck(id);
      }
      const c = this.police.check;
      return { check: c && { phase: c.phase, t: c.t, stars: c.stars, photo: c.photo, unit: c.unit }, film: this.film.kind, slow: { ...this.slowRide, t: this.police.slow.t, due: this.police.slow.due }, patrolDue: this.police.patrolDue, looks: this.police.desc.level, fov: this.camera.fov };
    };
    // Test hook: the police after the rider (`hit`: as if the rider had run into that, or had been seen speeding or running a red light)
    (window as unknown as { __TENZA_DEBUG_POLICE__?: (hit?: 'vehicle' | 'police' | 'person' | 'speed' | 'red') => unknown }).__TENZA_DEBUG_POLICE__ = (hit) => {
      if (hit === 'speed' || hit === 'red') this.police.wanted = commitOffence(this.police.wanted, hit, hit === 'speed' ? 30 : 0);
      else if (hit) this.police.hit(hit, 9, { ...this.policeRider(this.cb.getState()), vx: 9, autopilot: false });
      return { ...this.police.wanted, seen: this.police.seen, across: this.police.across, arrest: this.police.arrest, officer: this.police.officer && { ...this.police.officer }, units: this.police.units.map((u) => ({ id: u.id, mode: u.mode, ...this.traffic.chaseCar(u.id) })), beat: this.traffic.policeOnBeat(this.phys.x, this.phys.z, 900), time: this.signalTime };
    };
    // Test hook: the player's home in the Quartier des Cèdres (null: none), until HoverHome sells them
    (window as unknown as { __TENZA_DEBUG_HOME__?: (id: number | null) => void }).__TENZA_DEBUG_HOME__ = (id) => this.setOwnedHome(id);
    (window as unknown as { __TENZA_DEBUG_SPEED__?: (k: number) => void }).__TENZA_DEBUG_SPEED__ = (k) => {
      this.timeScale = Math.max(1, Math.min(16, Math.round(k)));
    };
    // Test hook: what each part of the scene costs (visible objects, triangles drawn), heaviest first
    // (tests: what the ground under a point is made of — the meshes hit straight down, their material)
    (window as unknown as { __TENZA_DEBUG_PICK__?: (x: number, z: number) => unknown }).__TENZA_DEBUG_PICK__ = (x, z) => {
      const ray = new THREE.Raycaster(new THREE.Vector3(x, 400, z), new THREE.Vector3(0, -1, 0));
      ray.camera = this.camera;
      return ray.intersectObjects(this.scene.children, true).filter((h) => h.object.visible && (h.object.parent?.visible ?? true)).slice(0, 5).map((h) => {
        const m = (h.object as THREE.Mesh).material as THREE.MeshStandardMaterial;
        let path = '';
        for (let o: THREE.Object3D | null = h.object; o; o = o.parent) path = `${o.name || o.type}/${path}`;
        return { path, y: Math.round(h.point.y * 100) / 100, mat: m?.type, vc: m?.vertexColors, snow: String(m?.onBeforeCompile).includes('uSnowCover') };
      });
    };
    (window as unknown as { __TENZA_DEBUG_SCENE__?: () => unknown }).__TENZA_DEBUG_SCENE__ = () => {
      const out: { name: string; objects: number; tris: number }[] = [];
      for (const c of this.scene.children) {
        let objects = 0, tris = 0;
        const walk = (o: THREE.Object3D) => {
          if (!o.visible) return;
          const m = o as THREE.Mesh;
          if ((m.isMesh || (o as THREE.Points).isPoints) && m.geometry) {
            const g = m.geometry, n = g.index ? g.index.count : g.getAttribute('position')?.count ?? 0;
            const inst = (o as THREE.InstancedMesh).isInstancedMesh ? (o as THREE.InstancedMesh).count : 1;
            objects++;
            tris += (m.isMesh ? n / 3 : n) * inst;
          }
          o.children.forEach(walk);
        };
        walk(c);
        if (objects) out.push({ name: c.name || c.type, objects, tris: Math.round(tris) });
      }
      return out.sort((a, b) => b.tris - a.tris);
    };
    // Test hook: the scene itself (what each part costs to draw)
    (window as unknown as { __TENZA_DEBUG_THREE__?: () => unknown }).__TENZA_DEBUG_THREE__ = () => ({ scene: this.scene, renderer: this.renderer, camera: this.camera });
    // Test hook: stops the n cars nearest to the rider for good (builds a jam)
    (window as unknown as { __TENZA_DEBUG_JAM__?: (n: number) => { x: number; z: number; heading: number }[] }).__TENZA_DEBUG_JAM__ = (n) => this.traffic.debugFreeze(this.phys.x, this.phys.z, n);
    // Test hook: shop boards ridden by the NPC hoverboarders around the rider
    (window as unknown as { __TENZA_DEBUG_NPC_BOARDS__?: () => unknown }).__TENZA_DEBUG_NPC_BOARDS__ = () => this.peds.getRiderBoards();
    (window as unknown as { __TENZA_DEBUG_NPC_STATS__?: () => unknown }).__TENZA_DEBUG_NPC_STATS__ = () => this.peds.getRiderStats();
    // Test hook: where the NPCs around the rider are (walkers, joggers, cyclists, hoverboarders)
    (window as unknown as { __TENZA_DEBUG_PEOPLE__?: () => unknown }).__TENZA_DEBUG_PEOPLE__ = () => this.peds.getPositions();
    // Test hook: what the autopilot sees moving around the rider (vehicles, riders, players)
    // The cold (tests): the air, the ice on the roads / the waters / the vehicles / the board, how cold the rider is — set at once, read back
    (window as unknown as { __TENZA_DEBUG_CLIMATE__?: unknown }).__TENZA_DEBUG_CLIMATE__ = (o: { air?: number; road?: number; water?: number; glaze?: number; board?: number; cold?: number } = {}) => {
      const e = this.env;
      if (o.air !== undefined) e.air = o.air;
      if (o.road !== undefined) e.roadIce = { ...e.roadIce, ice: o.road };
      if (o.water !== undefined) e.waterIce = o.water;
      if (o.glaze !== undefined) e.glaze = o.glaze;
      if (o.board !== undefined) this.boardIce = o.board;
      if (o.cold !== undefined) this.chill = { ...this.chill, cold: o.cold };
      return { ...this.climateNow(), glaze: e.glaze, waterIce: e.waterIce, iceUnder: this.iceUnder, natural: e.natural, frozen: this.boardFrozen, blows: blowsLeft(this.boardIce), lost: this.chill.lost, slip: Math.abs(this.phys.vz * Math.sin(this.phys.heading) - this.phys.vx * Math.cos(this.phys.heading)) };
    };
    (window as unknown as { __TENZA_DEBUG_BEHIND__?: unknown }).__TENZA_DEBUG_BEHIND__ = (h: number) => this.cam.behind(this.phys.x, this.phys.z, h);
    (window as unknown as { __TENZA_DEBUG_METRO__?: unknown }).__TENZA_DEBUG_METRO__ = this.metro;
    (window as unknown as { __TENZA_DEBUG_MOVERS__?: () => unknown }).__TENZA_DEBUG_MOVERS__ = () => this.nearbyMovers(this.phys.x, this.phys.z);
    (window as unknown as { __TENZA_DEBUG_NPC_FALL__?: () => unknown }).__TENZA_DEBUG_NPC_FALL__ = () => this.peds.debugFall(this.phys.x, this.phys.z);
    // Test hooks: what the city's people are up to; send the nearest one somewhere (a door, the store, their car, a charging post)
    (window as unknown as { __TENZA_DEBUG_NPC_BRAIN__?: () => unknown }).__TENZA_DEBUG_NPC_BRAIN__ = () => this.peds.getBrainStats();
    (window as unknown as { __TENZA_DEBUG_NPC_GOAL__?: (k: 'home' | 'work' | 'store' | 'car' | 'charge') => unknown }).__TENZA_DEBUG_NPC_GOAL__ = (k) => this.peds.debugGoal(k, this.phys.x, this.phys.z);
    // Test hook: where the board is parked (a TENZA car park's bay, a store's rack…)
    // (ice on the board, 0 … 1; its outline)
    (window as unknown as { __TENZA_DEBUG_ICE__?: unknown }).__TENZA_DEBUG_ICE__ = (ice: number) => {
      this.boardIce = ice;
      const at = this.model.board.getWorldPosition(new THREE.Vector3());
      return { at: { x: at.x, y: at.y, z: at.z }, edge: this.grimeLayer.outline };
    };
    // (new cars of this type only, till null; one at a pump of that station now; who is at the pumps)
    (window as unknown as { __TENZA_DEBUG_CARS__?: unknown }).__TENZA_DEBUG_CARS__ = (type?: TrafficSystem['forceType'], at?: string) => {
      if (type !== undefined) this.traffic.forceType = type;
      const st = GAS_STATIONS.find((g) => g.id === at);
      if (st) this.traffic.spawnAtPump(st, 1, 0);
      return this.gasLife.people.map((p) => ({ ...p }));
    };
    // Test hook: every vehicle there now
    (window as unknown as { __TENZA_DEBUG_FLEET__?: () => unknown }).__TENZA_DEBUG_FLEET__ = () => this.traffic.fleetNow();
    (window as unknown as { __TENZA_DEBUG_PARKED__?: () => unknown }).__TENZA_DEBUG_PARKED__ = () => ({ ...this.parked, mounted: this.mounted });
    // Test hook: the TENZA car parks' cars (driven off into the traffic so far, bays away now)
    (window as unknown as { __TENZA_DEBUG_LOT_CARS__?: () => unknown }).__TENZA_DEBUG_LOT_CARS__ = () => ({ drivenOff: this.traffic.carsDrivenOff, parkedIn: this.traffic.carsParkedIn, away: this.traffic.parkedAway(), leaving: this.traffic.parkedLeaving() });
    // Test hook: the pilot's model in this browser (n pilots deciding for a while; it drives nobody)
    (window as unknown as { __TENZA_DEBUG_PILOT_AI__?: unknown }).__TENZA_DEBUG_PILOT_AI__ = (n = 80, seconds = 5) => import('../../ai/pilotEngine').then((m) => m.probePilot(n, seconds));
    // Test hook: TENZA PILOT at the controls (who drives, for how long)
    // (`true`: whatever the speed of this machine)
    (window as unknown as { __TENZA_DEBUG_NPC_PILOTS__?: unknown }).__TENZA_DEBUG_NPC_PILOTS__ = (force?: boolean) => {
      if (force !== undefined) this.peds.pilots.anySpeed = force;
      return this.peds.pilots.status();
    };
    (window as unknown as { __TENZA_DEBUG_PILOT_RIDE__?: unknown }).__TENZA_DEBUG_PILOT_RIDE__ = () => ({ status: this.pilotRide.status(), trip: this.pilotRide.kind, tripM: this.pilotRide.trip.length, ...this.pilotRide.co.time, sensors: this.model.sensorsDebug(), view: this.pilotRide.view() });
    // Test hook: the experiences recorded for the pilot (the player agreed), waiting, sent
    (window as unknown as { __TENZA_DEBUG_EXPERIENCES__?: unknown }).__TENZA_DEBUG_EXPERIENCES__ = (flush?: boolean) => {
      if (flush) void experiences.flush();
      return experiences.status();
    };
    // Test hook: multiplayer state and the other riders drawn here
    (window as unknown as { __TENZA_DEBUG_MP__?: () => unknown }).__TENZA_DEBUG_MP__ = () => ({
      ...mp.getSnapshot(),
      rides: mp.remoteRides(performance.now()).map((r) => ({ name: r.name, x: r.pose.x, z: r.pose.z, friend: r.friend, mounted: r.p.m === 1, board: r.p.bd ?? null })),
      drawn: this.remote.count,
      // their boards as drawn here (out where they left them, or under them)
      boards: this.remote.debugBoards(),
      officers: this.remote.debugOfficers(),
      // Shared world: who runs it here, the cars (as shown here) and the NPCs
      worldRole: this.worldRole,
      shared: this.traffic.sharedMode,
      cars: this.traffic.getVehiclePositions(),
      npcs: this.peds.count,
      signalTime: this.signalTime,
    });

    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  // ---------------------------------------------------------------------------------------
  // Public API (used by React)
  // ---------------------------------------------------------------------------------------
  /** The phone is out (React): the cursor is freed for it and the rider takes it out of the pocket. */
  setPhoneOpen(open: boolean) {
    this.phoneOpen = open;
    this.input.setPhoneOpen(open || this.uiOpen);
    // (the phone put away: the remote lets go)
    if (!open) this.remoteCtl = null;
  }

  /** A sheet over the game that needs the cursor (a TENZA Store's board sheet, studio, presentation). */
  setUiOpen(open: boolean) {
    this.uiOpen = open;
    this.input.setPhoneOpen(open || this.phoneOpen);
  }

  /** The phone's horn button: pressed = the horn sounds (as K does), released = it stops. */
  setPhoneHorn(on: boolean) {
    if (on && !this.phoneHorn) this.handleAction('horn');
    this.phoneHorn = on;
  }

  setPaused(p: boolean) {
    if (p === this.paused) return;
    this.paused = p;
    this.input.enabled = !p;
    if (p) {
      // (a check does not wait behind the menus)
      this.police.cancelCheck(this.policeRider(this.cb.getState()));
      this.releaseHorn();
      this.input.releasePointerLock();
      audioEngine.stopAllGameSounds();
      // (the music stays on the board, as heard when the game paused)
    }
    this.last = performance.now();
  }

  /** A police officer has the rider. */
  get arrested(): boolean {
    return this.police.officer?.holding ?? false;
  }

  teleport(x: number, z: number, heading?: number, y?: number) {
    const to = worldAt(x, z);
    // (Yaoundé: its files, then the ground and the walls there first)
    if (to === 'yaounde' && (this.world !== 'yaounde' || this.yaounde.state !== 'ready' || Math.hypot(x - this.phys.x, z - this.phys.z) > 80)) {
      this.travel('yaounde', { x, z, heading: heading ?? this.phys.heading });
      return;
    }
    if (to === 'dakar' && (this.world !== 'dakar' || this.dakar.state !== 'ready' || Math.hypot(x - this.phys.x, z - this.phys.z) > 80)) {
      this.travel('dakar', { x, z, heading: heading ?? this.phys.heading });
      return;
    }
    const left = to === 'tenza' && this.world !== 'tenza';
    this.arrival = null;
    this.arrivalWorld = null;
    this.arriving = false;
    this.put(x, z, heading, y);
    if (left) {
      this.enterWorld('tenza');
      this.cb.onEvent({ type: 'world', world: 'tenza', phase: 'ready' });
    }
  }
  /** Puts the rider down there, in the world they are in. */
  private put(x: number, z: number, heading?: number, y?: number) {
    if (this.arrested) this.police.officer!.release();
    this.police.cancelCheck(this.policeRider(this.cb.getState()));
    const hx = Math.max(WORLD_BOUNDS.minX, Math.min(WORLD_BOUNDS.maxX, x));
    const hz = Math.max(WORLD_BOUNDS.minZ, Math.min(WORLD_BOUNDS.maxZ, z));
    this.phys.teleport(hx, hz, heading ?? this.phys.heading, y);
    this.parked = { x: this.phys.x, z: this.phys.z, heading: this.phys.heading };
    this.ragdoll = false;
    this.recovering = 0;
    this.hop = null;
    this.summon = null;
    this.autopilot.reset();
    this.cam.snap();
  }

  // --- Worlds: TENZA City, Yaoundé and Dakar ---------------------------------------------------------
  private yaounde: Yaounde;
  private dakar: Yaounde;
  private tenzaLights: THREE.Vector3[] = [];
  private lightsOf = '';
  /** On the way into Yaoundé: where to; the game waits until its files are read and the ground is there. */
  private arrival: Pose | null = null;
  private arrivalWorld: WorldId | null = null;
  private arriving = false;
  private arrived = false;
  /** The snow and the ice left lying in TENZA City (none in Yaoundé). */
  private leftWeather: { air: number; snowCover: number; snowDepth: number; roadClear: number; waterIce: number; glaze: number } | null = null;
  get world(): WorldId {
    return this.arrival ? this.arrivalWorld ?? 'yaounde' : worldAt(this.phys.x, this.phys.z);
  }
  /** To the other world, where the player left it (or its first place). */
  travel(world: WorldId, to?: Pose | null) {
    if (world === 'yaounde' || world === 'dakar') {
      this.arrivalWorld = world;
      this.arrival = to && (world === 'yaounde' ? insideYaounde(to.x, to.z) : insideDakar(to.x, to.z)) ? to : { x: NaN, z: NaN, heading: 0 };
      this.arriving = false;
      return;
    }
    this.arrival = null;
    this.arrivalWorld = null;
    this.arriving = false;
    const ok = to && isInsideWorld(to.x, to.z) && !insideYaounde(to.x, to.z) && !insideDakar(to.x, to.z) && !inMetro(to.x, to.z) && !this.collisions.isBlocked(to.x, to.z, 0.6, getGroundHeight(to.x, to.z));
    if (ok) this.put(to.x, to.z, to.heading);
    else this.resetTenza();
    this.enterWorld('tenza');
    this.cb.onEvent({ type: 'world', world: 'tenza', phase: 'ready' });
  }
  private enterWorld(world: WorldId) {
    const e = this.env;
    if (world === 'yaounde' || world === 'dakar') {
      this.leftWeather ??= { air: e.air, snowCover: e.snowCover, snowDepth: e.snowDepth, roadClear: e.roadClear, waterIce: e.waterIce, glaze: e.glaze };
      e.snowCover = e.snowDepth = e.roadClear = e.waterIce = e.glaze = 0;
      e.roadIce.ice = 0;
      e.ground.slush = 0;
      const s = this.cb.getState();
      const weather = skyOver(world, s.weather);
      e.air = e.natural = world === 'dakar'
        ? dakarTemp(s.currentInGameDay ?? 1, this.hour, weather)
        : yaoundeTemp(s.currentInGameDay ?? 1, this.hour, weather);
      this.boardIce = 0;
    } else {
      if (this.leftWeather) Object.assign(e, this.leftWeather);
      this.leftWeather = null;
      this.env.setLightCandidates(this.tenzaLights);
      this.lightsOf = '';
    }
  }
  // --- The airports, the trip by plane ---
  private airports: Partial<Record<WorldId, AirportView>> = {};
  private flight: Flight | null = null;
  private plane: Plane | null = null;
  private flightCam = { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 50, smooth: false, cut: true };
  private addAirport(w: WorldId) {
    if (this.airports[w]) return;
    const v = (this.airports[w] = new AirportView(w, (x, z) => (w === 'tenza' && !isInCityArea(x, z) ? 0 : getGroundHeight(x, z)), this.collisions, this.quality.shadows));
    this.scene.add(v.group);
    if (w === 'yaounde') this.toe.addWorld(v.group, 'yaounde');
  }
  /** What the optimization engine looks after: TENZA City's parts as a whole (away in Yaoundé), its decor and buildings one by one. */
  private setupToe() {
    const TENZA = ['city', 'traffic-lights', 'stations', 'tenza-stores', 'gas-stations', 'highway', 'tenza-car-parks', 'christmas', 'speed-signs', 'airport:tenza', 'city-washes', 'plow-depot', 'hospital', 'residential', 'erables', 'mountain', 'mountain-riders', 'metro'];
    for (const o of [...this.scene.children]) if (TENZA.includes(o.name)) this.toe.addWorld(o, 'tenza');
    const byName = (n: string) => this.scene.getObjectByName(n);
    // (decor: near the player only; buildings: within the view; chargers, police, lights, signs, doors: never)
    for (const n of ['christmas', 'city-washes', 'plow-depot']) { const g = byName(n); if (g) this.toe.addChildren(g, 'detail'); }
    for (const n of ['tenza-stores', 'gas-stations', 'tenza-car-parks']) { const g = byName(n); if (g) this.toe.addChildren(g, 'landmark'); }
    this.toe.setDistances(this.quality.detailDistance, this.quality.viewDistance, this.qualityMode === 'high' || this.qualityMode === 'ultra' ? 1.2 : 1);
  }
  /** The rain, rings and snowflakes of the quality, as many as the computer keeps up with. */
  private applyParticles() {
    const q = this.quality, f = this.toe.particles;
    this.env.setParticles({ ...q, rainParticles: Math.round(q.rainParticles * f), rainRings: Math.round(q.rainRings * f), snowParticles: Math.round(q.snowParticles * f) });
  }
  get flying(): boolean {
    return this.flight !== null;
  }
  private tracks: TrackGround | null = null;
  /** Tracks where the rider passes: in the snow of TENZA City, in Yaoundé's wet earth (high qualities only). */
  private updateTracks(dt: number, s: GameState) {
    const fine = this.qualityMode === 'high' || this.qualityMode === 'ultra';
    if (!fine) {
      this.tracks?.dispose();
      this.tracks = null;
      this.phys.mire = 0;
      return;
    }
    const x = this.phys.x, z = this.phys.z, y = this.phys.y;
    const ground = (px: number, pz: number) => getGroundHeight(px, pz, y + 0.5);
    let kind: TrackKind | null = null;
    // (outdoors, on the ground: not in a shop, the metro or the air)
    if (!this.storeInside && !inMetro(x, z) && !this.flight && !this.ragdoll && y - ground(x, z) < 1.2) {
      if (this.world === 'tenza') kind = this.env.snowCover > 0.3 ? 'snow' : null;
      else if (this.world === 'yaounde' && this.env.wetness > 0.35) {
        // (not on a paved street, nor on its sides)
        const at = ydeStreetAt(x, z, 2.2);
        kind = at && ydeStreets()!.fl[at.e] & Y_PAVED ? null : 'mud';
      }
    }
    this.tracks ??= new TrackGround(this.scene);
    this.ground.onBoot ??= (bx, bz, heading, left) => this.tracks?.boot(bx, bz, heading, left);
    const how = !this.mounted ? 'foot' : s.equippedHoverboardId === ESKATE_ID ? 'wheels' : 'board';
    // Test hook: the tracks' ground and how many marks it took
    (window as unknown as { __TENZA_DEBUG_TRACKS__?: () => object }).__TENZA_DEBUG_TRACKS__ = () => ({ on: this.tracks?.on ?? null, marks: this.tracks?.stamps ?? 0, mire: this.phys.mire });
    this.tracks.update(dt, kind, { x, z, heading: this.phys.heading, speed: this.phys.speed, how }, ground, this.env.nightFactor);
  }
  /** The police is after the rider: no travelling away (plane, teleport, metro, back to the start). */
  get chased(): boolean {
    return this.arrested || Boolean(this.police.check) || this.police.wanted.stars > 0;
  }
  /** At the doors of an airport: on board, for the other world. `wanted`: the police looks for the rider, nobody lets them in. */
  fly(to: WorldId): 'ok' | 'wanted' | 'no' {
    const here = airportAt(this.phys.x, this.phys.z, 16), from = this.world;
    if (this.flight || !here || here.world !== from || to === from || this.ragdoll || this.dead || this.arrival) return 'no';
    if (this.chased) return 'wanted';
    this.setFilmShot(null);
    this.summon = null;
    this.flight = new Flight(from, to, (x, z) => (from === 'tenza' && !isInCityArea(x, z) ? 0 : getGroundHeight(x, z)));
    if (!this.plane) {
      this.plane = new Plane(this.quality.shadows);
      this.scene.add(this.plane.group);
    }
    this.phys.teleport(here.exit.x, here.exit.z, here.exit.heading);
    this.parked = { x: here.exit.x, z: here.exit.z, heading: here.exit.heading };
    this.input.enabled = false;
    this.input.releasePointerLock();
    this.cb.onEvent({ type: 'flight', phase: 'board', from, to });
    audioEngine.playPlane('idle');
    return 'ok';
  }
  /** Tap or key: on to the map of the trip, then out of the plane. */
  skipFlight() {
    const p = this.flight?.skip();
    if (p) this.flightPhase(p);
  }
  private flightPhase(p: FlightPhase, failed = false) {
    const f = this.flight!;
    const from = f.from.world, to = f.to.world;
    if (p === 'away') this.travel(to, f.to.exit);
    if (p === 'takeoff' || p === 'land') audioEngine.playPlane(p);
    else if (p.startsWith('up') || p.startsWith('down')) audioEngine.playFlightStep(p.startsWith('up'));
    if (p === 'down1') {
      // (the ground there from now on)
      this.flight = new Flight(from, to, (x, z) => (to === 'tenza' && !isInCityArea(x, z) ? 0 : getGroundHeight(x, z)));
      this.flight.phase = p;
      this.flight.all = f.all;
    }
    if (p === 'done') this.endFlight();
    this.cb.onEvent({ type: 'flight', phase: p, from, to, failed });
  }
  private endFlight() {
    this.flight = null;
    if (this.plane) this.plane.group.visible = false;
    this.input.enabled = !this.paused;
    this.cam.cine = null;
    this.cam.behind(this.phys.x, this.phys.z, this.phys.heading, true);
    this.cam.snap();
  }
  private stepFlight(dt: number) {
    const f = this.flight;
    if (!f) return;
    this.input.enabled = false;
    const there = f.phase === 'away' && f.t > 0;
    if (there && !this.arrival && this.world !== f.to.world) {
      // (its files did not come: back to the doors one left from)
      const { x, z, heading } = f.from.exit;
      this.put(x, z, heading);
      this.flightPhase('done', true);
      return;
    }
    const p = f.update(dt, there && !this.arrival && this.world === f.to.world);
    if (p) this.flightPhase(p);
    const at = this.flight?.plane() ?? null;
    if (!this.plane) return;
    this.plane.group.visible = at !== null;
    if (!at) return;
    this.plane.place(at.x, at.y + 0.1, at.z, at.heading, at.pitch);
    this.plane.set(at.gear, at.stairs, true);
  }
  /** Waiting for another city's map (true: nothing else moves meanwhile). */
  private stepArrival(): boolean {
    const a = this.arrival;
    if (!a) return false;
    const world = this.arrivalWorld ?? 'yaounde';
    const city = world === 'dakar' ? this.dakar : this.yaounde;
    if (!this.arriving) {
      this.arriving = true;
      this.arrived = false;
      this.cb.onEvent({ type: 'world', world, phase: 'loading' });
      city.load().then(() => {
        // (gone elsewhere meanwhile)
        if (this.disposed || this.arrival !== a) return;
        const to = Number.isFinite(a.x) ? a : world === 'dakar' ? dakarArrival() : ydeArrival();
        this.arrival = to;
        this.put(to.x, to.z, to.heading);
        this.arrived = true;
        this.addAirport(world);
        this.enterWorld(world);
      }, () => {
        if (this.disposed || this.arrival !== a) return;
        this.arriving = false;
        this.arrival = null;
        this.arrivalWorld = null;
        this.cb.onEvent({ type: 'world', world, phase: 'error' });
        // (it did not come: never left in the void)
        if (insideYaounde(this.phys.x, this.phys.z) || insideDakar(this.phys.x, this.phys.z)) this.resetTenza();
      });
    }
    // (read: the ground and the walls round the arrival, then go)
    if (this.arrived) {
      city.update(this.phys.x, this.phys.z, this.quality.viewDistance, this.env.nightFactor, this.env.wetness, 30);
      if (city.ready(this.phys.x, this.phys.z)) {
        const p = { x: this.phys.x, z: this.phys.z };
        const g = getGroundHeight(p.x, p.z);
        if (this.collisions.isBlocked(p.x, p.z, 0.6, g)) {
          const near = this.freeSpot(p.x, p.z, world === 'dakar' ? 'dakar' : 'yaounde');
          this.put(near.x, near.z, near.heading);
        } else this.put(p.x, p.z, this.arrival!.heading, g);
        this.arrival = null;
        this.arrivalWorld = null;
        this.arriving = false;
        this.cb.onEvent({ type: 'world', world, phase: 'ready' });
        return false;
      }
    }
    return true;
  }
  /** On a street, clear of everything, near a point in an open-data city. */
  private freeSpot(x: number, z: number, world: 'yaounde' | 'dakar' = 'yaounde'): Pose {
    if (world === 'dakar') {
      for (let r = 0; r < 160; r += 12) for (let k = 0; k < (r ? 8 : 1); k++) {
        const px = x + Math.cos(k * 0.785) * r, pz = z + Math.sin(k * 0.785) * r;
        if (insideDakar(px, pz) && dakarLandAt(px, pz) && !this.collisions.isBlocked(px, pz, 0.6, getGroundHeight(px, pz))) {
          return { x: px, z: pz, heading: 0 };
        }
      }
      return dakarArrival();
    }
    for (let r = 0; r < 160; r += 12) {
      for (let k = 0; k < (r ? 8 : 1); k++) {
        const p = ydePose(x + Math.cos(k * 0.785) * r, z + Math.sin(k * 0.785) * r);
        if (!this.collisions.isBlocked(p.x, p.z, 0.6, getGroundHeight(p.x, p.z))) return p;
      }
    }
    return ydeArrival();
  }
  private flightView() {
    const v = this.flight?.view();
    if (!v) return null;
    const c = this.flightCam;
    c.pos.set(v.pos.x, v.pos.y, v.pos.z);
    c.look.set(v.look.x, v.look.y, v.look.z);
    c.fov = v.fov;
    if (Math.abs(this.camera.fov - v.fov) > 0.05) {
      this.camera.fov = v.fov;
      this.camera.updateProjectionMatrix();
    }
    c.cut = true;
    return c;
  }
  private skyFor: { s: GameState; w: GameState } | null = null;
  /** The state as this world sees it: the snow of TENZA City falls as rain in Yaoundé. */
  private hereState(s: GameState): GameState {
    const world = this.world;
    if (world !== 'yaounde' && world !== 'dakar') return s;
    const weather = skyOver(world, s.weather);
    if (weather === s.weather) return s;
    if (this.skyFor?.s !== s || this.skyFor.w.weather !== weather) this.skyFor = { s, w: { ...s, weather } };
    return this.skyFor!.w;
  }

  /** Emergency reset: back to the central spawn, upright, never stuck. */
  resetPosition() {
    if (this.world === 'yaounde' && this.yaounde.state === 'ready') {
      const a = this.freeSpot(this.phys.x, this.phys.z, 'yaounde');
      this.teleport(a.x, a.z, a.heading);
      return;
    }
    if (this.world === 'dakar' && this.dakar.state === 'ready') {
      const a = this.freeSpot(this.phys.x, this.phys.z, 'dakar');
      this.teleport(a.x, a.z, a.heading);
      return;
    }
    this.resetTenza();
  }
  private resetTenza() {
    this.put(SPAWN_POINT.x, SPAWN_POINT.z, SPAWN_ROTATION);
  }

  /** Previous rider pose expressed in the current rider frame (animated back to zero). */
  private makeHop(fromX: number, fromZ: number, fromHeading: number) {
    const h = this.phys.heading;
    const dx = fromX - this.phys.x, dz = fromZ - this.phys.z;
    if (Math.hypot(dx, dz) > 6) return null; // teleport, not a hop
    const yaw = Math.atan2(Math.sin(fromHeading - h), Math.cos(fromHeading - h));
    return { t: 0, x: dx * Math.cos(h) - dz * Math.sin(h), z: dx * Math.sin(h) + dz * Math.cos(h), yaw };
  }

  /** Where a recalled board lands: 1.6 m in front of the rider, facing their way. */
  private summonTarget() {
    const h = this.phys.heading;
    const x = this.phys.x + Math.sin(h) * 1.6, z = this.phys.z + Math.cos(h) * 1.6;
    const blocked = this.collisions.isBlocked(x, z, 0.5);
    return { x: blocked ? this.phys.x : x, z: blocked ? this.phys.z : z, h };
  }

  /** Calls a far-away parked board back: it flies to the rider (see `summon`). */
  summonBoard() {
    if (this.summon || this.mounted || inMetro(this.phys.x, this.phys.z)) return;
    if (this.cb.getState().equippedHoverboardId === ESKATE_ID) {
      this.rollSkate();
      return;
    }
    const gy = getGroundHeight(this.parked.x, this.parked.z);
    const from = { x: this.parked.x, y: gy + 0.3, z: this.parked.z, h: this.parked.heading };
    const dist = Math.hypot(this.parked.x - this.phys.x, this.parked.z - this.phys.z);
    if (dist > 60) {
      this.summon = { phase: 'vanish', t: 0, dur: 0.55, from, appear: false };
    } else {
      this.summon = { phase: 'fly', t: 0, dur: Math.min(2, 0.8 + dist / 30), from, appear: false };
    }
    this.trailAge = 0;
    this.summonTrail.geometry.setDrawRange(0, 0);
  }

  /**
   * The e-skate does not fly: it rolls on the ground to the rider, straight
   * from where it is when the way is clear (up to 60 m); else it shows up
   * at an open spot 15 m away and rolls in from there.
   */
  private rollSkate() {
    const tgt = this.summonTarget();
    const dx = this.parked.x - tgt.x, dz = this.parked.z - tgt.z;
    const d = Math.hypot(dx, dz);
    const clear = d <= 60 && (d < 1 || this.collisions.raycast(tgt.x, tgt.z, dx / d, dz / d, d, 0.4, 0.3) >= d - 0.6);
    let from = { x: this.parked.x, y: 0, z: this.parked.z, h: this.parked.heading };
    if (!clear) {
      from = this.summonAppearPoint(15);
      this.parked = { x: from.x, z: from.z, heading: from.h };
    }
    const dist = Math.hypot(from.x - tgt.x, from.z - tgt.z);
    this.summon = { phase: 'roll', t: 0, dur: Math.max(1, 0.6 + dist / SKATE_ROLL_SPEED), from, appear: !clear };
    this.summonRoll = 0;
    this.summonTrail.geometry.setDrawRange(0, 0);
  }

  /** True while the e-skate rolls to the rider (a recall). */
  isSkateRolling(): boolean {
    return this.summon?.phase === 'roll';
  }

  /** Far board: reappears in the sky `reach` m from the rider, in view (ahead first), in the most open direction. */
  private summonAppearPoint(reach = 24): { x: number; y: number; z: number; h: number } {
    let best = { x: this.phys.x, z: this.phys.z, d: -1, a: 0 };
    for (const off of [0.35, -0.35, 0.8, -0.8, 1.3, -1.3, 2, -2]) {
      const a = this.phys.heading + off; // ahead of the rider first (the camera looks that way)
      const dx = Math.sin(a), dz = Math.cos(a);
      const d = Math.min(reach, this.collisions.raycast(this.phys.x, this.phys.z, dx, dz, reach, 0.6, 0.3));
      if (d > best.d + 2) best = { x: this.phys.x + dx * d * 0.9, z: this.phys.z + dz * d * 0.9, d, a };
    }
    return { x: best.x, y: getGroundHeight(best.x, best.z) + 9, z: best.z, h: best.a + Math.PI };
  }

  /** True while a recalled board is flying back. */
  isBoardFlying(): boolean {
    return this.summon !== null;
  }

  /** On the hoverboard bays of a TENZA car park: the free bay the board goes into when the rider steps off there. */
  private lotBayFor(x: number, z: number): { x: number; z: number; heading: number } | null {
    const lot = lotAt(x, z);
    if (!lot || !atLotBays(lot, x, z)) return null;
    const b = nearestFreeBay(lot, x, z, takenBays(lot));
    return b ? { x: b.x, z: b.z, heading: b.heading } : null;
  }

  distanceToBoard(): number {
    if (this.mounted) return 0;
    if (this.summon) return Infinity; // still on its way
    return Math.hypot(this.parked.x - this.phys.x, this.parked.z - this.phys.z);
  }

  /** Board pose during a recall; returns true while the animation runs. */
  private updateSummon(dt: number, hover: number): boolean {
    const sm = this.summon;
    if (!sm) return false;
    const b = this.model.board;
    sm.t += dt / sm.dur;
    const k = Math.min(1, sm.t);
    let px: number, py: number, pz: number;
    if (sm.phase === 'roll') {
      // On its wheels: speeds up, rolls along the ground and slows down in front of the rider (who may move)
      const tgt = this.summonTarget();
      const e = k * k * (3 - 2 * k);
      // from behind the rider it goes round them (by the side it comes from), not between their feet
      const fx = Math.sin(tgt.h), fz = Math.cos(tgt.h);
      const rx = sm.from.x - this.phys.x, rz = sm.from.z - this.phys.z;
      let cx = (sm.from.x + tgt.x) / 2, cz = (sm.from.z + tgt.z) / 2;
      if (rx * fx + rz * fz < 0) {
        const side = rx * fz - rz * fx >= 0 ? 1 : -1;
        cx = this.phys.x + fz * side * 2.4;
        cz = this.phys.z - fx * side * 2.4;
      }
      const u = 1 - e;
      px = u * u * sm.from.x + 2 * u * e * cx + e * e * tgt.x;
      pz = u * u * sm.from.z + 2 * u * e * cz + e * e * tgt.z;
      py = getGroundHeight(px, pz) + hover;
      const first = sm.t * sm.dur <= dt + 1e-6;
      const mx = px - b.position.x, mz = pz - b.position.z;
      const step = first ? 0 : Math.hypot(mx, mz);
      this.summonRoll = step / Math.max(dt, 1e-3);
      // it turns towards the way it rolls
      let yaw = first ? sm.from.h : b.rotation.y;
      if (step > 1e-4) {
        // along the way it rolls; at the end, the rider's way (ready to step on)
        const want = k > 0.75 ? tgt.h : Math.atan2(mx, mz);
        yaw += Math.atan2(Math.sin(want - yaw), Math.cos(want - yaw)) * Math.min(1, dt * 8);
      }
      b.rotation.set(0, yaw, 0);
      b.scale.setScalar(sm.appear ? Math.min(1, 0.05 + k * 8) : 1);
      b.position.set(px, py, pz);
      this.flashAt(px, py + 0.2, pz, sm.appear ? Math.max(0, 1 - k * 8) * 0.6 : 0);
      if (k >= 1) {
        this.parked = { x: tgt.x, z: tgt.z, heading: yaw };
        this.summon = null;
        this.summonRoll = 0;
        b.scale.setScalar(1);
        this.cb.onEvent({ type: 'boardArrived' });
      }
      return this.summon !== null;
    }
    if (sm.phase === 'vanish') {
      // Lift off, spin up and disappear in a flash
      px = sm.from.x;
      pz = sm.from.z;
      py = sm.from.y + 2.5 * k * k;
      b.rotation.set(-0.2 * k, sm.from.h + k * k * 9, 0);
      b.scale.setScalar(Math.max(0.001, 1 - k * k));
      this.flashAt(px, py, pz, k > 0.7 ? (k - 0.7) / 0.3 : 0);
      if (k >= 1) {
        const ap = this.summonAppearPoint();
        const d = Math.hypot(ap.x - this.phys.x, ap.z - this.phys.z);
        this.summon = { phase: 'fly', t: 0, dur: 0.9 + d / 30, from: ap, appear: true };
        this.parked = { x: ap.x, z: ap.z, heading: ap.h };
        this.summonTrail.geometry.setDrawRange(0, 0);
        audioEngine.playOverdriveSound();
      }
    } else {
      // Arc down to the rider (the landing point follows them), banking in the turn
      const tgt = this.summonTarget();
      const e = k * k * (3 - 2 * k);
      const gy = getGroundHeight(tgt.x, tgt.z);
      const dist = Math.hypot(tgt.x - sm.from.x, tgt.z - sm.from.z);
      px = sm.from.x + (tgt.x - sm.from.x) * e;
      pz = sm.from.z + (tgt.z - sm.from.z) * e;
      const arc = sm.appear ? 0.8 : 1.2 + dist * 0.12;
      py = sm.from.y + (gy + hover - sm.from.y) * e + arc * Math.sin(Math.PI * e);
      const dh = Math.atan2(Math.sin(tgt.h - sm.from.h), Math.cos(tgt.h - sm.from.h));
      const yaw = sm.from.h + dh * e;
      const climb = (py - (b.position.y || py)) / Math.max(dt, 1e-3);
      b.rotation.set(Math.max(-0.5, Math.min(0.5, -climb * 0.05)), yaw, -Math.sign(dh) * Math.sin(Math.PI * e) * 0.45);
      b.scale.setScalar(sm.appear ? Math.min(1, 0.05 + k * 4) : 1);
      this.flashAt(px, py, pz, sm.appear ? Math.max(0, 1 - k * 5) : 0);
      if (k >= 1) {
        this.parked = { x: tgt.x, z: tgt.z, heading: tgt.h };
        this.summon = null;
        b.scale.setScalar(1);
        audioEngine.playLanding(0.35);
        this.cb.onEvent({ type: 'boardArrived' });
      }
    }
    b.position.set(px, py, pz);
    // Glowing trail behind the flying board
    const attr = this.summonTrail.geometry.attributes.position as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    const n = Math.min(40, (this.summonTrail.geometry.drawRange.count || 0) + 1);
    arr.copyWithin(3, 0, 3 * 39);
    arr[0] = px;
    arr[1] = py - 0.1;
    arr[2] = pz;
    attr.needsUpdate = true;
    this.summonTrail.geometry.setDrawRange(0, n);
    return this.summon !== null;
  }

  private flashAt(x: number, y: number, z: number, strength: number) {
    const f = this.summonFlash;
    f.visible = strength > 0.01;
    if (!f.visible) return;
    f.position.set(x, y, z);
    f.scale.setScalar(1.5 + strength * 6);
    (f.material as THREE.SpriteMaterial).opacity = strength;
  }

  zoom(f: number) {
    this.cam.zoomBy(f);
  }

  // --- TENZA Stores ------------------------------------------------------------------------
  /** The board whose sheet is open (lifted, brighter); null: none. */
  storeSelect(boardId: number | null) {
    this.stores.select(boardId);
  }

  /** A board bought in a store goes down from its table; the rider's board waits on a rack outside. */
  storeBought(boardId: number) {
    this.stores.bought(boardId);
    const st = this.storeFrame?.inside;
    if (st && !this.mounted && !this.summon) this.parked = this.stores.rackOf(st);
  }

  /** The studio's turntable: a customisation tried on the rider's board (null: as it is). */
  setStudioPreview(p: Partial<HoverboardCustomization> | null) {
    this.studioPreview = p;
  }

  /** Presentation camera turning round a board on display or the studio's turntable (null: back behind the rider). True when started. */
  setPresentation(target: number | 'studio' | null): boolean {
    if (target === null) {
      this.cam.setPresent(null);
      return false;
    }
    const p = target === 'studio' ? this.stores.studioWorld(this.presentAt) : this.stores.boardWorld(target, this.presentAt);
    if (!p) return false;
    this.cam.setPresent(p, Math.atan2(this.camera.position.x - p.x, this.camera.position.z - p.z));
    return true;
  }

  presentLook(dx: number, dy: number) {
    this.cam.presentLook(dx, dy);
  }

  presentZoom(f: number) {
    this.cam.presentZoom(f);
  }

  /** Snow and dirt on the board now (0 … 1). */
  get boardGrime(): Grime {
    return { ...this.grime };
  }
  /** Stuck in the ice of a freezing rain: it does not start until the ice is broken. */
  get boardFrozen(): boolean {
    return !this.mounted && this.boardIce >= BOARD_STUCK;
  }
  /** A blow on the ice of the board within reach: the blows still needed (0: free), or null (too far, or too soon after the last one). */
  strikeBoardIce(): number | null {
    if (!this.boardFrozen || this.ragdoll || this.distanceToBoard() > 3.5 || this.time - this.struckAt < 0.42) return null;
    this.struckAt = this.time;
    this.boardIce = strikeIce(this.boardIce);
    this.defrosting = false;
    // (turned to the board, then the blow)
    this.phys.heading = Math.atan2(this.parked.x - this.phys.x, this.parked.z - this.phys.z);
    const left = blowsLeft(this.boardIce), y = getGroundHeight(this.parked.x, this.parked.z, this.phys.y);
    this.iceShell.burst(this.parked.x, y + 0.12, this.parked.z, left ? 9 : 22);
    this.cam.addShake(left ? 0.1 : 0.18);
    audioEngine.playIceHit(left === 0);
    return left;
  }
  /** Calls a board stuck in the ice: it warms itself free (the thicker the ice, the longer), then comes. In how long (s). */
  defrostAndCall(): number {
    if (this.boardFrozen) this.defrosting = true;
    return defrostTime(this.boardIce);
  }
  /** Is the board under a roof: in a garage, or on its rack at a store. */
  private boardSheltered(): boolean {
    if (this.mounted) return this.cam.indoor || this.storeInside !== null;
    if (this.storeInside) return true;
    const { x, z } = this.parked, h = this.homes.home;
    if (!h) return false;
    const p = planOf(h), at = localToHome(h, x - RES.x, z - RES.z);
    return inRect(p.garage, at.x, at.z) || inRect(p.living, at.x, at.z);
  }
  /** The cold this frame: the season's temperature, the ice under the board and on it, the rider. */
  private coldStep(dt: number, s: GameState) {
    const env = this.env, snap = mp.getSnapshot(), online = snap.status === 'online';
    env.natural = this.world === 'yaounde' ? yaoundeTemp(s.currentInGameDay ?? 1, this.hour, skyOver('yaounde', s.weather))
      : this.world === 'dakar' ? dakarTemp(s.currentInGameDay ?? 1, this.hour, skyOver('dakar', s.weather))
        : naturalTemp((online ? this.sharedDay : null) ?? s.currentInGameDay ?? 1, this.hour, online ? `world:${snap.me.world}` : 'solo');
    const { x, z } = this.phys, roof = this.cam.indoor || this.storeInside !== null || this.metro.inside;
    this.ground.water.ice = env.waterIce;
    const under = roof || (env.roadIce.ice > 0.02 && heatedAt(x, z)) ? 0 : pondDepth(x, z) > 0.02 ? env.waterIce : iceAt(env.roadIce.ice, x, z);
    this.iceUnder += (under - this.iceUnder) * Math.min(1, dt * 8);
    if (this.iceUnder < 0.01 && under === 0) this.iceUnder = 0;

    // --- the board ---
    const was = this.boardFrozen;
    // (ridden again whatever the way — back from the hospital, put back on the road: it is free)
    if (this.mounted) {
      this.defrosting = false;
      if (this.boardIce >= BOARD_STUCK) this.boardIce = RIDDEN_ICE;
    }
    if (this.washing) this.boardIce = Math.max(0, this.boardIce - dt * 0.4);
    else if (this.defrosting) this.boardIce = Math.max(0, this.boardIce - dt / DEFROST_SEC);
    else this.boardIce = boardIceStep(this.boardIce, dt, { freezing: env.freezeFactor, temp: env.air, sheltered: this.boardSheltered(), running: this.mounted && s.isBoardPowered !== false });
    if (this.defrosting && this.boardIce < 0.2) {
      this.defrosting = false;
      this.boardIce = 0;
      if (!this.mounted && this.distanceToBoard() > 3.5) this.summonBoard();
      this.cb.onEvent({ type: 'boardIce', what: 'thawed' });
    } else if (was && !this.boardFrozen && !this.mounted && this.time - this.struckAt > 1) this.cb.onEvent({ type: 'boardIce', what: 'thawed' });

    // --- the rider ---
    const kmh = this.phys.speed * 3.6;
    this.felt = roof ? Math.max(env.air, 16) : feltTemp(env.air, Math.max(this.mounted ? kmh : 0, Math.hypot(env.windX, env.windZ) * 2.4));
    const safe = this.dead || Boolean(s.testDrive);
    const c = coldStep(this.chill, dt, { felt: this.felt, speedKmh: this.mounted && !this.ragdoll ? kmh : 0, sheltered: roof || safe, warmth: gearWarmth(s.equippedAccessoryIds), health: playerHealth(s) });
    this.chill = c.chill;
    if (playerHealth(s) >= 99.9) this.chill.lost = 0;
    if (!safe) this.acc.cold += c.health;
    const left = playerHealth(s) + this.acc.cold;
    if (left > FREEZING_AT + 10) this.dyingTold = false;
    if (!safe && c.health < 0 && left <= 0.05 && !s.pendingBill) {
      this.cb.onEvent({ type: 'cold', stage: 'dead' });
      this.chill = { ...WARM };
      this.coldStage = 'warm';
      this.faint();
      return;
    }
    if (!safe && c.health < 0 && left < FREEZING_AT && !this.dyingTold) {
      this.dyingTold = true;
      this.cb.onEvent({ type: 'cold', stage: 'dying' });
    }
    this.shiver += (shiverOf(this.chill.cold) - this.shiver) * Math.min(1, dt * 2);
    const { cold } = this.chill, hurt = cold > HURT_FROM && c.health < 0;
    const stage = hurt ? 'hurt' : cold > SHIVER_FROM ? (this.coldStage === 'hurt' && cold > HURT_FROM - 0.1 ? 'hurt' : 'shiver') : cold < 0.12 ? 'warm' : this.coldStage;
    if (stage !== this.coldStage) {
      // (told when it gets worse, and once it is over)
      if (stage === 'hurt' || this.coldStage === 'warm' || stage === 'warm') this.cb.onEvent({ type: 'cold', stage });
      this.coldStage = stage;
    }
    if (this.shiver > 0.15) audioEngine.updateTeeth(this.shiver);
  }
  /** At a wash station: wash the board (a few seconds; the spray shows). False when not at one, or already washing. */
  startWash(): boolean {
    const w = washStationAt(this.phys.x, this.phys.z);
    if (!w || this.washing || this.ragdoll || (!this.mounted && this.distanceToBoard() > 4)) return false;
    this.washing = { id: w.id, t: WASH_SECONDS };
    return true;
  }
  /** The player's home (HoverHome), or null: its sign, its doors, the boards in its garage. */
  setOwnedHome(id: number | null) {
    this.homes.owned = id;
    this.residential.setOwned(id);
  }
  /** The homes other players have (HoverHome's register). */
  setTakenHomes(ids: ReadonlySet<number>) {
    this.homes.taken = ids;
    this.residential.setTaken(ids);
  }
  /** The active home's TV lit (a video plays on the overlay) or off. */
  /** The anime speed effect: lines, steps of speed, cars brushed past (off: film, free camera, on foot, falling). */
  private updateRush(dt: number, s: GameState, boosting: boolean, freeCam: boolean) {
    const kmh = this.phys.speed * 3.6;
    const on = speedFxOn(s.settings) && this.mounted && !this.ragdoll && !s.isFilmMode && !freeCam && !this.cam.cine;
    const level = on ? rushLevel(kmh, boosting) : 0;
    if (!on) this.rush.reset();
    else {
      const cars = kmh > 30 ? this.traffic.near(this.phys.x, this.phys.z, this.phys.y, this.phys.vx, this.phys.vz) : [];
      for (const e of this.rush.update(dt, kmh, cars, isImperial(), s.maxSpeedKmhRecord ?? 0)) {
        if (e.type === 'tier') {
          this.speedLines.burst();
          this.cam.addKick(7 + e.tier);
          audioEngine.playSpeedTier(e.tier);
        } else if (e.type === 'near') audioEngine.playNearMiss(e.side, e.combo);
        else audioEngine.playSpeedTier(5, 0.5);
        speedBanner.show(e);
      }
    }
    this.cam.rush = level * 7;
    if (level > 0.55) this.cam.tremble((level - 0.55) * 0.12);
    const v = this.phys.speed || 1;
    this.speedLines.update(dt, level, this.rush.tier, this.phys.vx / v, this.phys.vz / v, this.camera, s.performanceMode ?? 'standard');
  }

  setHomeTv(on: boolean) {
    this.residential.setTv(on);
    if (!on) this.tvView = null;
  }
  /** The scene, then the home TV's screen made see-through (the YouTube player shows there) and its corners on the page. */
  private renderFrame() {
    this.postFx.night = this.env.nightFactor;
    if (!this.postFx.render(this.scene, this.camera)) this.renderer.render(this.scene, this.camera);
    const tv = homeTvScreen.on ? this.residential.tvScreen() : null;
    const corners = tv && tv.visible ? this.tvCorners(tv) : null;
    if (corners && tv) {
      if (!this.tvHole) {
        const mesh = new THREE.Mesh(tv.geometry, new THREE.MeshBasicMaterial({
          color: 0x000000, opacity: 0, blending: THREE.NoBlending, depthWrite: false, fog: false, toneMapped: false,
          polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4,
        }));
        mesh.matrixAutoUpdate = false;
        mesh.frustumCulled = false;
        const scene = new THREE.Scene();
        scene.add(mesh);
        this.tvHole = { scene, mesh };
      }
      const { scene, mesh } = this.tvHole;
      mesh.geometry = tv.geometry;
      mesh.matrix.copy(tv.matrixWorld);
      mesh.matrixWorldNeedsUpdate = true;
      const auto = this.renderer.autoClear;
      this.renderer.autoClear = false;
      this.renderer.render(scene, this.camera);
      this.renderer.autoClear = auto;
    }
    if (corners || homeTvScreen.corners) homeTvScreen.setCorners(corners);
  }
  private tvPts = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  /** The TV screen's corners on the page (TL, TR, BR, BL, CSS px), or null when not all before the camera. */
  private tvCorners(tv: THREE.Mesh): Corners | null {
    const pos = tv.geometry.getAttribute('position');
    if (!pos || pos.count < 4) return null;
    this.camera.updateMatrixWorld();
    const w = this.container.clientWidth || 1, h = this.container.clientHeight || 1;
    const out: [number, number][] = [];
    // (the quad's vertices: bottom left, bottom right, top right, top left)
    for (const i of [3, 2, 1, 0]) {
      const v = this.tvPts[i].fromBufferAttribute(pos, i).applyMatrix4(tv.matrixWorld);
      tmpV.copy(v).applyMatrix4(this.camera.matrixWorldInverse);
      if (tmpV.z > -this.camera.near) return null;
      tmpV.copy(v).project(this.camera);
      out.push([((tmpV.x + 1) / 2) * w, ((1 - tmpV.y) / 2) * h]);
    }
    return out as Corners;
  }
  /** Just after a video starts: the view on the TV, from the sofa side (the rider out of the picture) till one moves. */
  private updateTvView() {
    const tv = homeTvScreen.on ? this.residential.tvScreen() : null;
    if (!tv) {
      this.tvView = null;
      this.tvToken = homeTvScreen.watchToken;
      return null;
    }
    if (this.tvToken !== homeTvScreen.watchToken && !this.mounted && !this.ragdoll) {
      this.tvToken = homeTvScreen.watchToken;
      const pos = tv.geometry.getAttribute('position');
      const p = this.tvPts.map((v, i) => v.fromBufferAttribute(pos, i).applyMatrix4(tv.matrixWorld).clone());
      const centre = p[0].clone().add(p[1]).add(p[2]).add(p[3]).multiplyScalar(0.25);
      const n = p[1].clone().sub(p[0]).cross(p[3].clone().sub(p[0])).normalize();
      if (n.x * (this.phys.x - centre.x) + n.z * (this.phys.z - centre.z) < 0) n.negate();
      const width = p[0].distanceTo(p[1]);
      // (far enough that the screen fills about two thirds of the view)
      const back = Math.min(4.2, Math.max(2.6, width * 1.75));
      this.tvView = {
        pos: centre.clone().addScaledVector(n, back).add(new THREE.Vector3(0, 0.12, 0)),
        look: centre.clone(), fov: 50, smooth: true, cut: false, x: this.phys.x, z: this.phys.z,
      };
    }
    if (this.tvView && (this.mounted || this.ragdoll || Math.hypot(this.phys.x - this.tvView.x, this.phys.z - this.tvView.z) > 0.35)) this.tvView = null;
    return this.tvView;
  }
  /** Watching the TV in its framed view (the rider stepped out of the picture). */
  get watchingTv(): boolean {
    return this.tvView !== null;
  }
  /** E at a home: opens or shuts its garage (false: nothing to do there). */
  homeInteract(): boolean {
    return this.homes.interact();
  }
  /**
   * A board of the garage's rack taken (the one by the rider, or `id`): it is
   * put down before the rack, where the rider's board was; the one ridden till
   * now takes its slot (the game state equips it: its id, or null).
   */
  homeTakeBoard(id?: number): number | null {
    if (this.mounted || this.ragdoll) return null;
    const spot = this.homes.takeBoard(id);
    if (!spot) return null;
    this.summon = null;
    this.parked = { x: spot.x, z: spot.z, heading: spot.heading };
    return spot.id;
  }
  private pickRay = new THREE.Raycaster();
  /** A click on the 3D view: on a board of one's garage's rack, near enough, takes it. */
  private clickWorld(x: number, y: number) {
    if (this.mounted || this.ragdoll || this.homes.access !== 'owner' || !this.homes.home) return;
    this.pickRay.setFromCamera(new THREE.Vector2(x, y), this.camera);
    this.pickRay.far = 30;
    const hit = this.residential.pickBoard(this.pickRay);
    if (!hit) return;
    const p = this.pickRay.ray.at(hit.distance, new THREE.Vector3());
    if (Math.hypot(p.x - this.phys.x, p.z - this.phys.z) > HOME_CLICK_REACH) return;
    this.cb.onEvent({ type: 'homeBoard', boardId: hit.id });
  }
  get isWashing(): boolean {
    return this.washing !== null;
  }

  /** The rider put somewhere (test rides): on their board there, or on foot with the board at `board`. */
  placeRider(x: number, z: number, heading: number, board?: { x: number; z: number; heading: number }) {
    this.teleport(x, z, heading);
    if (board) this.parked = { ...board };
  }

  /** E at a metro entrance or at the foot of its stairs: down to the platform, or back up to the street with the board. */
  metroUse(): 'down' | 'up' | null {
    if (this.ragdoll || this.dead || this.summon) return null;
    if (inMetro(this.phys.x, this.phys.z)) {
      if (!atMetroStairs(this.phys.x, this.phys.z)) return null;
      const f = metroFront(metroStation(metroCellAt(this.phys.x))), left = { ...this.parked }, taken = this.metroBoard;
      this.teleport(f.x, f.z, f.heading);
      // (the board beside the rider, where there is room)
      if (taken) {
        this.parked = { x: f.x + 500, z: f.z, heading: f.heading };
        this.parked = this.boardOutSpot() ?? { x: f.x, z: f.z, heading: f.heading };
      } else this.parked = left;
      this.metroBoard = false;
      this.cam.behind(f.x, f.z, f.heading, true);
      return 'up';
    }
    const i = metroEntranceAt(this.phys.x, this.phys.z, 4);
    if (i < 0) return null;
    const left = { ...this.parked };
    this.metroBoard = this.mounted || Math.hypot(left.x - this.phys.x, left.z - this.phys.z) < 30;
    this.mounted = false;
    const a = metroArrival(i);
    this.teleport(a.x, a.z, a.heading);
    this.cam.behind(a.x, a.z, a.heading);
    this.parked = this.metroBoard ? metroFront(METRO_STATIONS[i]) : left;
    return 'down';
  }

  /** The trip is paid: the gates open. */
  metroPaid() {
    this.metro.ticket = true;
  }

  /** A free spot on a store's racks (world pose). */
  storeRack(storeId: string): { x: number; z: number; heading: number } | null {
    const st = this.stores.stores.find((x) => x.id === storeId);
    return st ? this.stores.rackOf(st) : null;
  }

  // --- TENZA app › Remote: the boards out, and driving one from the phone ---------------------
  /** Where a board set down by the rider (on foot) goes: beside them, clear of walls and of the other boards, on their level; null if no room. */
  boardOutSpot(taken: { x: number; z: number; heading: number }[] = []): { x: number; z: number; heading: number } | null {
    if (this.mounted || this.ragdoll || this.dead || inMetro(this.phys.x, this.phys.z)) return null;
    const h = this.phys.heading, fx = Math.sin(h), fz = Math.cos(h), rx = -fz, rz = fx;
    const here = getGroundHeight(this.phys.x, this.phys.z);
    // (upstairs, the boards are not set down: they would stand on the ground floor)
    if (Math.abs(this.phys.y - here) > 0.6) return null;
    // (the ones just set down count too, before they show)
    // (`taken`: places just chosen for boards set down together)
    const others = [this.parked, ...this.outBoards.ids().map((id) => this.outBoards.pose(id)!), ...(this.cb.getState().boardsOut ?? []), ...taken];
    for (const [a, b] of OUT_SPOTS) {
      const spot = { x: this.phys.x + rx * a + fx * b, z: this.phys.z + rz * a + fz * b, heading: h };
      if (!isInsideWorld(spot.x, spot.z) || Math.abs(getGroundHeight(spot.x, spot.z) - here) > 0.3) continue;
      if (boardPoints(spot).some(([x, z]) => this.collisions.isBlocked(x, z, 0.45, getGroundHeight(x, z)))) continue;
      if (pointToBoard(this.phys.x, this.phys.z, spot) < BOARD_R + 0.35) continue;
      if (others.some((o) => boardGap(o, spot) < 2 * BOARD_R + 0.15)) continue;
      return spot;
    }
    return null;
  }

  /** On foot by a board out (3.5 m): it becomes the one ridden; returns where the board ridden till now is left (to keep it out there), or null. */
  takeOutBoard(id: number): { x: number; z: number; heading: number } | null {
    if (this.mounted || this.ragdoll || this.dead || this.summon) return null;
    const p = this.outBoards.pose(id);
    if (!p || Math.hypot(p.x - this.phys.x, p.z - this.phys.z) > 3.5) return null;
    const left = { x: this.parked.x, z: this.parked.z, heading: this.parked.heading };
    this.parked = { x: p.x, z: p.z, heading: p.heading };
    this.remoteCtl = null;
    this.remoteSpeed = 0;
    // (the board left behind shows at once where it stood, without growing in)
    this.outBoards.placeNow(this.cb.getState().equippedHoverboardId);
    return left;
  }

  /** TENZA app › Remote: drives a board (-1: the equipped one, parked; else a board out) with the buttons held (throttle and steer −1 … 1, + right); null lets go. */
  setRemote(target: number | null, throttle = 0, steer = 0) {
    this.remoteCtl = target === null ? null : { target, throttle, steer };
  }

  /** Can the remote drive `target` now: 'ok', or why not. */
  remoteStatus(target: number): 'ok' | 'mounted' | 'busy' | 'far' | 'off' | 'empty' | 'flying' | 'gone' {
    if (this.mounted) return 'mounted';
    if (this.ragdoll || this.dead) return 'busy';
    const s = this.cb.getState();
    if (target === -1) {
      if (this.summon) return 'flying';
      if (Math.hypot(this.parked.x - this.phys.x, this.parked.z - this.phys.z) > REMOTE_RANGE) return 'far';
      if (s.isBoardPowered === false) return 'off';
      if ((s.currentBatteryKm ?? 0) <= 0) return 'empty';
      return 'ok';
    }
    const p = this.outBoards.pose(target);
    if (!p) return 'gone';
    if (Math.hypot(p.x - this.phys.x, p.z - this.phys.z) > REMOTE_RANGE) return 'far';
    if (!this.outPowered(target)) return 'empty';
    return 'ok';
  }

  /** The boards for the remote's radar: the equipped one (-1, when off it) and the ones out, with their distance to the rider. */
  boardsLive(): { id: number; x: number; z: number; heading: number; d: number; moving: boolean }[] {
    const out: { id: number; x: number; z: number; heading: number; d: number; moving: boolean }[] = [];
    if (!this.mounted) out.push({ id: -1, x: this.parked.x, z: this.parked.z, heading: this.parked.heading, d: Math.hypot(this.parked.x - this.phys.x, this.parked.z - this.phys.z), moving: this.remoteSpeed !== 0 });
    for (const id of this.outBoards.ids()) {
      const p = this.outBoards.pose(id)!;
      out.push({ id, x: p.x, z: p.z, heading: p.heading, d: Math.hypot(p.x - this.phys.x, p.z - this.phys.z), moving: p.speed !== 0 });
    }
    return out;
  }

  private outPowered(id: number): boolean {
    const s = this.cb.getState();
    return (s.hoverboardBatteries?.[id] ?? getHoverboard(id).autonomyKm) > 0;
  }

  /** One frame of the remote: the board driven moves; the others glide to a stop. */
  private updateRemote(dt: number) {
    const ctl = this.remoteCtl;
    const others = (self: number) => {
      const list: { x: number; z: number; heading: number }[] = [];
      if (self !== -1 && !this.mounted) list.push(this.parked);
      for (const id of this.outBoards.ids()) if (id !== self) list.push(this.outBoards.pose(id)!);
      return list;
    };
    const walled = (p: { x: number; z: number; heading: number }) => boardPoints(p).some(([x, z]) => !isInsideWorld(x, z) || this.collisions.isBlocked(x, z, 0.4, getGroundHeight(x, z)));
    const blocked = (self: number, from: { x: number; z: number; heading: number }) => (x: number, z: number, heading: number) => {
      const to = { x, z, heading };
      if (Math.abs(getGroundHeight(x, z) - getGroundHeight(from.x, from.z)) > 0.3) return true;
      // (a board already against a wall may move away from it)
      if (walled(to) && !walled(from)) return true;
      // it stops short of the rider and of the other boards; moving away is fine
      const dr = pointToBoard(this.phys.x, this.phys.z, to);
      if (dr < BOARD_R + 0.3 && dr < pointToBoard(this.phys.x, this.phys.z, from)) return true;
      return others(self).some((o) => {
        const g = boardGap(o, to);
        return g < 2 * BOARD_R + 0.05 && g < boardGap(o, from);
      });
    };
    // the equipped board, parked
    const driveMain = ctl?.target === -1 && this.remoteStatus(-1) === 'ok' && !this.boardFrozen;
    if (ctl?.target === -1 && this.boardFrozen && (ctl.throttle || ctl.steer) && this.time - this.stuckTold > 5) {
      this.stuckTold = this.time;
      this.cb.onEvent({ type: 'boardIce', what: 'stuck' });
    }
    if (!this.mounted && !this.summon && (driveMain || this.remoteSpeed !== 0)) {
      const p = this.parked;
      const n = remoteStep({ ...p, speed: this.remoteSpeed }, driveMain ? ctl!.throttle : 0, driveMain ? ctl!.steer : 0, dt, blocked(-1, p));
      this.parked = { x: n.x, z: n.z, heading: n.heading };
      this.remoteSpeed = n.speed;
    } else if (this.mounted || this.summon) this.remoteSpeed = 0;
    // the boards out
    for (const id of this.outBoards.ids()) {
      const p = this.outBoards.pose(id)!;
      const drive = ctl?.target === id && this.remoteStatus(id) === 'ok';
      if (!drive && p.speed === 0) continue;
      this.outBoards.setPose(id, remoteStep(p, drive ? ctl!.throttle : 0, drive ? ctl!.steer : 0, dt, blocked(id, p)));
    }
    const stopped = this.outBoards.takeStopped();
    if (stopped.length) this.cb.onEvent({ type: 'boardsOutMoved', poses: stopped });
  }

  /** The store the rider is inside (null: outside). */
  /** Down in the metro: no board there. */
  get underground(): boolean {
    return inMetro(this.phys.x, this.phys.z);
  }

  get storeInside(): string | null {
    return this.storeFrame?.inside?.id ?? null;
  }

  /** The studio shows the rider's board as tried on; the price tags show the rider's own prices. */
  private syncStore(s: GameState) {
    const custom = s.boardCustomizations?.[s.equippedHoverboardId] ?? s.customization;
    const sr = this.studioRefs;
    if (sr[0] !== s.equippedHoverboardId || sr[1] !== custom || sr[2] !== this.studioPreview) {
      this.studioRefs = [s.equippedHoverboardId, custom, this.studioPreview];
      this.stores.setStudio(s.equippedHoverboardId, this.studioPreview ? { ...(custom || {}), ...this.studioPreview } as HoverboardCustomization : custom);
    }
    const lr = this.labelRefs;
    if (lr[0] !== s.subscriptionTier || lr[1] !== s.ownedHoverboardIds || lr[2] !== s.settings || lr[3] !== s.language) {
      this.labelRefs = [s.subscriptionTier, s.ownedHoverboardIds, s.settings, s.language];
      prefsFromState(s);
      this.peds.setLanguage((s.language || 'fr') as SupportedLanguage);
      this.stores.setLabels(HOVERBOARD_MODELS.map((b) => ({
        id: b.id, name: b.name, owned: s.ownedHoverboardIds.includes(b.id),
        price: fmtMoney(priceTtc(s, 'hoverboard', b.price, b.id), { cents: false }),
      })));
    }
  }

  /** Dynamic markers for the minimap / big map. */
  getMapDynamics(): { orbs: { x: number; z: number }[]; vehicles: { x: number; z: number; police?: boolean }[]; police: { x: number; z: number }[]; time: number } {
    return { orbs: this.orbs.getPositions(), vehicles: this.traffic.getVehiclePositions(), police: [...this.police.positions(), ...this.traffic.othersPolice()], time: this.signalTime };
  }

  /** The outlines of the buildings of a 500 m square of Yaoundé (the maps). */
  yaoundeFootprints(tx: number, tz: number) {
    return this.yaounde.footprints(tx, tz);
  }

  /** The same for Dakar. */
  dakarFootprints(tx: number, tz: number) {
    return this.dakar.footprints(tx, tz);
  }

  /** Clock of the traffic lights (the host's in a shared world, as far in the past as its cars are shown). */
  private get signalTime() {
    return this.worldClock + this.signalOffset;
  }

  getDebugInfo(): EngineDebugInfo {
    const info = this.renderer.info;
    return {
      phone: { pose: this.phonePose, glance: this.model.phoneGlance, look: this.cam.phoneLook, ...this.model.phoneDebug(), docked: this.model.dockedPhoneDebug() },
      store: { inside: this.storeFrame?.inside?.id ?? null, doors: this.stores.visuals.doors.map((d) => Math.round(d.open * 100) / 100), presenting: this.cam.present !== null },
      skate: this.skTelemetry ? { ...this.skTelemetry, leds: ledLevel(this.skPower), brake: this.skBrake } : null,
      newYear: { fireworks: this.fireworks.active, standDistance: Math.round(Math.hypot(this.phys.x - NY_SUMMIT_STAND.x, this.phys.z - NY_SUMMIT_STAND.z)) },
      trafficLights: this.trafficLights.stats(),
      mountain: { riders: this.mountainRiders.count, pieces: this.mountain.built(), grip: Math.round(this.groundGrip * 100) / 100, grime: { ...this.grime }, washing: this.washing?.id ?? null },
      home: {
        id: this.homes.home?.id ?? null, access: this.homes.access, host: this.homes.host?.name ?? null, prompt: this.homes.prompt, ceiling: this.homes.ceiling, garageOpen: this.homes.garageOpen,
        rider: [this.phys.x, this.phys.y, this.phys.z].map((v) => Math.round(v * 100) / 100), cam: this.camera.position.toArray().map((v) => Math.round(v * 100) / 100),
      },
      fps: this.fps,
      stepMs: Math.round(this.stepMs * 100) / 100,
      renderMs: Math.round(this.renderMs * 100) / 100,
      drawCalls: info.render.calls,
      triangles: info.render.triangles,
      geometries: info.memory.geometries,
      textures: info.memory.textures,
      vehicles: this.traffic.activeCount,
      pedestrians: this.peds.count,
      wash: { busy: [...this.traffic.washBusy(), ...this.peds.washBusy(), ...this.mountainRiders.washBusy()], count: { ...this.traffic.washCount } },
      gas: { cars: this.traffic.gasCars(), drivers: this.gasLife.people.length, hoses: this.gasLife.hoses.length, count: { ...this.traffic.gasCount } },
      residents: this.erablesLife.people.map((q) => [Math.round(q.x * 10) / 10, Math.round(q.z * 10) / 10]),
      restParking: this.traffic.restParking(),
      dogs: this.erablesLife.dogs.map((q) => [Math.round(q.x * 10) / 10, Math.round(q.z * 10) / 10, Math.round(q.heading * 100) / 100]),
      orbs: this.orbs.activeCount,
      colliders: this.collisions.count,
      buildings: this.city.buildingCount,
      quality: this.qualityMode,
      liteShading: liteShadingOn(),
      position: { x: this.phys.x, y: this.phys.y, z: this.phys.z },
      speedKmh: this.phys.speed * 3.6,
      rush: { ...this.speedLines.state, tier: this.rush.tier, combo: this.rush.combo },
      mounted: this.mounted,
      ragdoll: this.ragdoll,
      paused: this.paused,
      inputEnabled: this.input.enabled,
      simTime: Math.round(this.time * 10) / 10,
      honks: this.traffic.totalHonks,
      hornYields: this.traffic.totalHornYields,
      snow: { cover: Math.round(this.env.snowCover * 100) / 100, depth: Math.round(this.env.snowDepth * 100) / 100, road: Math.round(this.env.roadSnow * 100) / 100, clear: Math.round(this.env.roadClear * 100) / 100, blizzard: Math.round(this.env.blizzardFactor * 100) / 100, water: Math.round(this.env.ground.water * 100) / 100, slush: Math.round(this.env.ground.slush * 100) / 100, plows: this.traffic.plows() },
      ramps: { cars: { ...this.traffic.rampCount, on: this.traffic.onRamps }, trips: { ...this.traffic.tripsDone, ...this.traffic.tripStats() }, riders: this.peds.rampStats },
      hornHeard: this.peds.hornHeard,
      hornCount: this.hornCount,
      hornHeld: this.hornHeld,
      pixelRatio: this.renderer.getPixelRatio(),
      touch: this.touchOn,
      riderBalance: Math.round(this.model.balancer.angle * 1000) / 1000,
      laneChanges: this.traffic.totalLaneChanges,
      stopSigns: this.traffic.totalStopSigns,
      jamsCleared: this.traffic.totalJamsCleared,
      vanished: this.traffic.totalVanished,
      autopilot: { status: this.lastApStatus, targetKmh: this.lastApTarget, blocked: this.apBlocked, sensors: this.apSensors },
      heading: this.phys.heading,
      hour: Math.round(this.hour * 100) / 100,
      camera: { x: this.camera.position.x, y: this.camera.position.y, z: this.camera.position.z, firstPerson: this.cam.firstPerson, free: this.cam.free, freeSpeed: this.cam.freeSpeed, fov: this.camera.fov, yaw: (() => { const d = this.camera.getWorldDirection(new THREE.Vector3()); return Math.atan2(d.x, d.z); })() },
      nearVehicles: this.traffic.getNearby(this.phys.x, this.phys.z, 25),
      board: (() => {
        this.model.board.updateWorldMatrix(true, false);
        const p = this.model.board.getWorldPosition(new THREE.Vector3());
        const d = this.model.board.getWorldDirection(new THREE.Vector3());
        return { x: p.x, z: p.z, yaw: Math.atan2(d.x, d.z) };
      })(),
      lastImpact: this.lastImpact,
      nearestOrb: this.orbs.getPositions().reduce<{ x: number; z: number; dist: number } | null>((best, o) => {
        const dist = Math.hypot(o.x - this.phys.x, o.z - this.phys.z);
        return !best || dist < best.dist ? { x: o.x, z: o.z, dist } : best;
      }, null),
    };
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.outBoards.dispose();
    this.fireFx.dispose();
    this.postFx.dispose();
    this.toe.dispose();
    this.speedLines.dispose();
    if (fpPhoneScreen.present) fpPhoneScreen.set(null);
    this.input.dispose();
    this.touch.dispose();
    this.pad.dispose();
    remoteMusic.stopAll();
    audioEngine.updateNewYearRiding(false);
    audioEngine.updateFanWhir(0, 0);
    this.resizeObs?.disconnect();
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.env.dispose();
    this.ground.dispose();
    this.traffic.dispose();
    this.tracks?.dispose();
    this.remote.dispose();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
      else mat?.dispose();
    });
    this.renderer.dispose();
    audioEngine.stopAllGameSounds();
    const w = window as unknown as { __TENZA_DEBUG__?: unknown };
    if (w.__TENZA_DEBUG__) delete w.__TENZA_DEBUG__;
    delete (window as unknown as { __TENZA_DEBUG_TELEPORT__?: unknown }).__TENZA_DEBUG_TELEPORT__;
    delete (window as unknown as { __TENZA_DEBUG_WORLD__?: unknown }).__TENZA_DEBUG_WORLD__;
    delete (window as unknown as { __TENZA_DEBUG_SPEED__?: unknown }).__TENZA_DEBUG_SPEED__;
    delete (window as unknown as { __TENZA_DEBUG_POLICE__?: unknown }).__TENZA_DEBUG_POLICE__;
    delete (window as unknown as { __TENZA_DEBUG_CAM__?: unknown }).__TENZA_DEBUG_CAM__;
    delete (window as unknown as { __TENZA_DEBUG_TRACKS__?: unknown }).__TENZA_DEBUG_TRACKS__;
    delete (window as unknown as { __TENZA_DEBUG_BOARDS__?: unknown }).__TENZA_DEBUG_BOARDS__;
    delete (window as unknown as { __TENZA_DEBUG_JAM__?: unknown }).__TENZA_DEBUG_JAM__;
    delete (window as unknown as { __TENZA_DEBUG_NPC_BOARDS__?: unknown }).__TENZA_DEBUG_NPC_BOARDS__;
    delete (window as unknown as { __TENZA_DEBUG_NPC_STATS__?: unknown }).__TENZA_DEBUG_NPC_STATS__;
    delete (window as unknown as { __TENZA_DEBUG_MOVERS__?: unknown }).__TENZA_DEBUG_MOVERS__;
    delete (window as unknown as { __TENZA_DEBUG_NPC_FALL__?: unknown }).__TENZA_DEBUG_NPC_FALL__;
    delete (window as unknown as { __TENZA_DEBUG_PILOT_AI__?: unknown }).__TENZA_DEBUG_PILOT_AI__;
    delete (window as unknown as { __TENZA_DEBUG_PILOT_RIDE__?: unknown }).__TENZA_DEBUG_PILOT_RIDE__;
    delete (window as unknown as { __TENZA_DEBUG_MP__?: unknown }).__TENZA_DEBUG_MP__;
  }

  // ---------------------------------------------------------------------------------------
  private handleContextLost = (e: Event) => {
    e.preventDefault();
    this.cb.onEvent({ type: 'webglLost' });
  };

  private lastSize = '';
  private resize() {
    const w = this.container.clientWidth || 1, h = this.container.clientHeight || 1;
    // (nothing changed: no new drawing buffer, it is costly)
    const key = `${w}x${h}@${this.renderer.getPixelRatio()}`;
    if (key === this.lastSize) return;
    this.lastSize = key;
    this.dynRes.setHeight(h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    // (a phone held upright: a wider angle, the road still fills the view)
    this.cam?.setViewAspect(w / h);
    this.renderer.setSize(w, h);
  }

  private applyDensity(s: GameState) {
    const q = this.quality;
    const cars = (s.maxNpcTraffic ?? 18) * q.trafficMultiplier;
    this.traffic.setDensity(cars, Math.max(4, cars * 0.5));
    this.peds.setTarget((s.settings?.maxPedestrians ?? 30) * q.pedestrianMultiplier);
    this.peds.pilots.max = q.npcPilots;
  }

  private applyQuality(mode: QualityMode) {
    // (a lighter one because it was too slow: the resolution stays where it is, and climbs back by itself)
    const lighter = QUALITY_ORDER.indexOf(mode) < QUALITY_ORDER.indexOf(this.qualityMode);
    this.qualityMode = mode;
    this.quality = getQualityProfile(mode);
    const q = this.quality;
    this.dynRes.reset(Math.min(window.devicePixelRatio || 1, q.pixelRatioCap), lighter);
    this.renderer.setPixelRatio(this.dynRes.ratio);
    this.autoQuality.reset();
    this.resize();
    if (this.renderer.shadowMap.enabled !== q.shadows) {
      this.renderer.shadowMap.enabled = q.shadows;
      this.scene.traverse((o) => {
        const m = o as THREE.Mesh;
        const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
        for (const mat of mats) mat.needsUpdate = true;
      });
    }
    this.postFx.setLook(getQualityLook(mode));
    this.env.configureShadows(q);
    this.env.setLightPoolSize(q.dynamicLights);
    this.toe.setDistances(q.detailDistance, q.viewDistance, mode === 'high' || mode === 'ultra' ? 1.2 : 1);
    this.applyParticles();
    this.ground.setQuality(q);
    this.effects?.setSupporterSegments(q.supporterTrail);
    newYearLook.lite = mode === 'mobile' || mode === 'light';
    noelLook.hd = mode === 'high' || mode === 'ultra';
    this.stores.interiorShowDist = mode === 'mobile' || mode === 'light' ? 40 : 70;
    this.model.setPhoneQuality(mode);
    this.remote.setQuality(mode);
    this.yaounde.setQuality(mode, q.shadows);
    this.dakar.setQuality(mode, q.shadows);
    this.camera.far = Math.max(700, q.viewDistance * 1.15);
    this.camera.updateProjectionMatrix();
    this.applyDensity(this.cb.getState());
  }

  /** The temperatures, the wind and the road, for the HUD and the weather app. */
  private climateNow(): ClimateHud {
    const e = this.env, r1 = (v: number) => Math.round(v * 10) / 10, r2 = (v: number) => Math.round(v * 100) / 100;
    return {
      temp: r1(e.air), felt: r1(this.felt), wind: Math.round(Math.hypot(e.windX, e.windZ) * 3.6), cold: r2(this.chill.cold), roadIce: r2(e.roadIce.ice), boardIce: r2(this.boardIce),
      road: roadState({ ice: e.roadIce.ice, snow: e.roadSnow, water: e.ground.water, wet: e.wetness }), pondIce: e.waterIce >= WATER_BEARS, day: this.sharedDay, world: this.world,
    };
  }
  /** The weather on the ground, for the snow, the puddles and the water. */
  private groundState(): GroundState {
    const e = this.env, g = this.groundNow, dry = this.metro.inside;
    g.snowCover = dry ? 0 : e.snowCover;
    g.snowDeep = dry ? 0 : e.snowDepth;
    g.roadSnow = dry ? 0 : e.roadSnow;
    g.roadDeep = dry ? 0 : e.roadDeep;
    g.snowFalling = e.snowFactor;
    g.water = dry ? 0 : e.ground.water;
    g.rain = dry ? 0 : e.rainStrength;
    g.windX = e.windX;
    g.windZ = e.windZ;
    g.light = 1 - e.nightFactor * 0.8;
    g.sun = e.toSun;
    g.sunlight = e.sunlight;
    g.dressed = this.xmasOn;
    return g;
  }
  /** The Christmas decorations are out (a tree stands on each park's fountain). */
  private xmasOn = false;
  private groundNow: GroundState = { snowCover: 0, snowDeep: 0, roadSnow: 0, roadDeep: 0, snowFalling: 0, water: 0, rain: 0, windX: 0, windZ: 0, light: 1, sun: new THREE.Vector3(0, 1, 0), sunlight: 1, dressed: false };
  /** The player as the ground feels them. */
  private groundRider(wheeled: boolean, hoverCm: number): GroundRider {
    const p = this.phys;
    return {
      x: p.x, y: p.y, z: p.z, vx: p.vx, vz: p.vz, heading: p.heading, speed: p.speed, forwardWay: p.forwardSpeed < -0.4 ? -1 : 1, mounted: this.mounted, fallen: this.ragdoll,
      airborne: this.mounted ? p.airborne : p.y > p.groundHeight + 0.08, landing: this.landed, lateralG: p.lateralG, wheeled, hoverCm, sheltered: this.cam.indoor || this.storeInside !== null,
    };
  }
  /** Everything else that goes over the ground near the player. */
  private treads(): Tread[] {
    const { x, z } = this.phys, r = 40;
    return [
      ...this.traffic.treads(x, z, r), ...this.peds.treads(x, z, r), ...this.mountainRiders.treads(x, z, r),
      ...this.rides.filter((o) => Math.abs(o.pose.x - x) < r && Math.abs(o.pose.z - z) < r)
        .map((o): Tread => ({ key: `r${o.key}`, kind: o.p.m === 1 && o.p.rg === 0 ? 'board' : 'foot', x: o.pose.x, y: o.pose.y, z: o.pose.z, heading: o.pose.h, speed: Math.abs(o.pose.sp) })),
    ];
  }

  /** Moving things around (x, z) for the driving aids: cars, NPC riders (bikes, hoverboards) and the other players riding. */
  private nearbyMovers(px: number, pz: number): NearbyVehicle[] {
    // As far as the autopilot's sensors reach (200 m), plus the length of what is there
    const R = AP_SENSOR_RANGE + 40;
    return [
      ...this.traffic.getNearby(px, pz, R),
      ...this.peds.getRiders().filter((r) => Math.abs(r.x - px) < R && Math.abs(r.z - pz) < R).map((r) => ({ ...r, rider: true })),
      ...this.rides.filter((r) => r.p.m === 1 && r.p.rg === 0 && Math.abs(r.pose.x - px) < R && Math.abs(r.pose.z - pz) < R)
        .map((r) => ({ x: r.pose.x, z: r.pose.z, heading: r.pose.h, speed: r.pose.sp, rider: true })),
    ];
  }

  /** What the cameras and sensors of TENZA PILOT see now (null: it is not at work). */
  pilotView() {
    return this.pilotRide.view();
  }

  /** People on foot around (x, z): NPC walkers and the other players on foot or fallen. */
  private walkersNear(px: number, pz: number, r: number): MovingThing[] {
    return [
      ...this.peds.getWalkers().filter((w) => Math.abs(w.x - px) < r && Math.abs(w.z - pz) < r),
      ...this.rides.filter((o) => (o.p.m === 0 || o.p.rg === 1) && Math.abs(o.pose.x - px) < r && Math.abs(o.pose.z - pz) < r).map((o) => ({ x: o.pose.x, z: o.pose.z, heading: o.pose.h, speed: o.pose.sp })),
    ];
  }

  /**
   * Shared world (online): who runs the traffic and the NPCs of my world
   * (solo, host or follower), the host's frames when following (with its
   * traffic-light clock), my frames for the others when hosting.
   */
  private shareWorld(s: GameState) {
    const now = performance.now();
    this.rides = mp.remoteRides(now);
    // The music of the other boards (a few times a second)
    if (now - this.lastRemoteMusic > 200) {
      this.lastRemoteMusic = now;
      const on = mp.othersMusicOn;
      remoteMusic.update(on ? this.rides.filter((r) => r.music && !mp.isMuted(r.p.code)).map((r) => ({
        key: r.key, x: r.pose.x, y: r.pose.y, z: r.pose.z, track: r.music!.track, time: r.music!.time, at: r.music!.at,
      })) : [], this.phys, now);
    }
    // (the players of the other world — TENZA City, Yaoundé — share theirs between them)
    const here = this.world, away = new Set(this.rides.filter((r) => worldAt(r.pose.x, r.pose.z) !== here).map((r) => r.key));
    const world = mp.updateWorld(now, away);
    this.worldRole = world.role;
    if (world.role !== 'follower') this.sharedDay = null;
    this.otherHorns(Math.min(0.5, Math.max(0, (now - this.lastHornCheck) / 1000)));
    this.lastHornCheck = now;
    const mode = world.role === 'follower' ? 'puppet' : 'local';
    this.traffic.setShared(mode);
    this.peds.setShared(mode);
    this.othersNow = world.role === 'host' ? this.rides.filter((r) => !away.has(r.key)).map((r) => ({ x: r.pose.x, z: r.pose.z, heading: r.pose.h, speed: r.pose.sp })) : [];
    this.traffic.setOthers(this.othersNow);
    this.peds.setOthers(this.othersNow);
    // The police after the others (their games run it)
    this.traffic.setGuestChases(this.rides.filter((r) => r.chase?.length || r.p.pt?.length).map((r) => ({ key: r.key, x: r.pose.x, z: r.pose.z, cars: r.chase ?? [], taken: r.p.pt ?? [] })));
    const f = world.frame;
    if (world.role === 'follower' && f && f.at !== this.lastFrameAt) {
      this.lastFrameAt = f.at;
      this.traffic.pushShared(f.w.c, f.at);
      this.traffic.setParkedAway(f.w.pk ?? []);
      this.peds.pushShared(f.w.p, f.at);
      const target = f.w.k + (now - f.at - WORLD_DELAY) / 1000 - this.worldClock;
      if (Math.abs(target - this.signalOffset) > 3) this.signalOffset = target;
      else this.signalOffset += (target - this.signalOffset) * 0.2;
      // The sky of the host: its hour, its weather, its day / night cycle
      if (f.w.h !== undefined) this.hour = f.w.h;
      this.sharedDay = f.w.d ?? null;
      const weather = f.w.e === undefined ? null : WEATHER_CODES[f.w.e];
      const auto = f.w.a === undefined ? null : f.w.a === 1;
      if ((weather && weather !== s.weather) || (auto !== null && auto !== Boolean(s.isDayNightAutoCycle))) {
        const key = `${weather}|${auto}`;
        if (key !== this.lastSkySent || now - this.lastSkyAt > 2000) {
          this.lastSkySent = key;
          this.lastSkyAt = now;
          this.cb.onEvent({ type: 'worldSky', weather: weather ?? s.weather, auto: auto ?? Boolean(s.isDayNightAutoCycle) });
        }
      }
    }
    if (world.role === 'host' && now - this.lastWorldSent >= WORLD_PERIOD) {
      this.lastWorldSent = now;
      const centers = [{ x: this.phys.x, z: this.phys.z }, ...this.othersNow];
      const budget = mp.worldBudget;
      mp.publishWorld({
        s: ++this.worldSeq,
        k: Math.round(this.signalTime * 1000) / 1000,
        c: this.traffic.exportShared(budget * 0.45, centers),
        p: this.peds.exportShared(budget * 0.45, centers),
        h: Math.round(this.hour * 1000) / 1000,
        e: Math.max(0, WEATHER_CODES.indexOf(s.weather)),
        a: s.isDayNightAutoCycle ? 1 : 0,
        d: Math.max(1, Math.floor(s.currentInGameDay || 1)),
        pk: this.traffic.parkedAway(),
      });
    }
  }

  /** In a menu while online: the shared world goes on (the others see it, and it hosts for them). */
  private stepWorldWhilePaused(dt: number, s: GameState) {
    this.shareWorld(s);
    if (this.worldRole === 'solo') return;
    const player = { x: this.phys.x, z: this.phys.z, y: this.phys.y, heading: this.phys.heading, speed: 0, mounted: this.mounted };
    this.traffic.update(dt, this.signalTime, player);
    this.traffic.drainHonks();
    this.updateLife(dt);
    this.peds.update(dt, this.signalTime, player);
    this.remote.update(this.rides, this.time, dt, this.env.nightFactor, this.phys, this.camera.position);
    if (this.lastRide) mp.publishRide({ ...this.lastRide, sp: 0, ...(this.lastRide.of ? { of: this.lastRide.of.map((n, i) => (i === 4 ? 0 : n)) } : {}) });
  }

  private stoppedTold = false;
  /** Since the officer has held the rider for the arrest, and since the fine should have been asked (s). */
  private grabT = 0;
  private helpedAt = -10;
  private lastFilm: CinemaKind | null = null;
  private heldT = 0;
  /** A sound of a police officer at (x, z). */
  private policeCue(cue: 'door' | 'cuffs' | 'click', x?: number, z?: number) {
    const d = x !== undefined && z !== undefined ? Math.hypot(x - this.camera.position.x, z - this.camera.position.z) : 8;
    if (d < 60) audioEngine.playPoliceCue(cue, Math.min(1, 7 / Math.max(5, d)));
  }
  /** The arrest: its sounds, the camera round to see it; nothing asked for the fine: the rider is let go. */
  private watchArrest(dt: number) {
    const o = this.police.officer;
    for (const cue of this.police.drainCues()) this.policeCue(cue, o?.x, o?.z);
    const grabbed = o !== null && (o.state === 'grab' || o.state === 'cuff' || o.state === 'held');
    if (grabbed && this.grabT === 0) {
      const f = o.state === 'grab' ? Math.atan2(this.phys.x - o.x, this.phys.z - o.z) : o.heading;
      this.cam.showFrom(this.phys.x, this.phys.z, f);
    }
    this.grabT = grabbed ? this.grabT + dt : 0;
    this.cam.closeUp = grabbed;
    this.heldT = o?.state === 'held' && !this.cb.getState().pendingBill ? this.heldT + dt : 0;
    if (this.heldT > 1.5) this.police.reset();
  }

  /** The hardest hit of this frame with something that moves (m/s). */
  private moverHit = { v: 0, tag: '' };

  /** The rider as the police sees them. */
  private policeRider(s: GameState): PoliceRider {
    return {
      x: this.phys.x, y: this.phys.y, z: this.phys.z, heading: this.phys.heading, vx: this.phys.vx, vz: this.phys.vz, mounted: this.mounted, ragdoll: this.ragdoll,
      hidden: this.dead || Boolean(s.testDrive) || Boolean(this.storeFrame?.inside) || this.homes.ceiling !== null,
      autopilot: Boolean(s.isAutopilotOn),
      appearance: this.appearance(s), slow: this.slowRide, matches: looksLikeCard(s),
    };
  }
  /** How the rider looks to the police (made again only when something changes). */
  private appearance(s: GameState): Appearance {
    const custom = s.boardCustomizations?.[s.equippedHoverboardId] ?? s.customization, k = this.looksSeen;
    if (!k.now || k.look !== s.characterLook || k.gear !== s.equippedAccessoryIds || k.board !== s.equippedHoverboardId || k.custom !== custom) {
      this.looksSeen = { look: s.characterLook, gear: s.equippedAccessoryIds, board: s.equippedHoverboardId, custom, now: appearanceOf(s.characterLook ?? DEFAULT_LOOK, s.equippedAccessoryIds, s.equippedHoverboardId, custom) };
    }
    return this.looksSeen.now!;
  }
  private looksSeen: { look?: unknown; gear?: unknown; board?: number; custom?: unknown; now: Appearance | null } = { now: null };
  /** The rider's pace on the motorway, for the police: refilled each step. */
  private slowRide: SlowRide = { min: 0, topKmh: 0, kmh: 0, excused: true };
  /** `top`: what the board can do at best, in its fastest mode (km/h); `stopped`: a breakdown. */
  private paceOnHighway(top: number, stopped: boolean) {
    const r = this.slowRide, { x, z } = this.phys;
    r.min = this.mounted && !this.ragdoll ? policeMinKmh(x, z) : 0;
    if (r.min <= 0) return;
    r.kmh = Math.abs(this.phys.forwardSpeed) * 3.6;
    r.topKmh = top;
    // a breakdown, ice, deep snow, a snowstorm, the autopilot held up by someone, a jam or someone slow ahead
    const e = this.env, fx = Math.sin(this.phys.heading), fz = Math.cos(this.phys.heading);
    r.excused = stopped || this.phys.airborne || this.apBlocked || this.iceUnder > 0.15 || e.roadIce.ice > 0.3 || e.blizzardFactor > 0.3 || e.roadSnow > 0.45
      || (r.kmh < r.min && this.traffic.distanceAhead(x, z, fx, fz, 12 + r.kmh * 0.4, 1.8) < Infinity);
  }
  /** The player's answer to the officer: their papers, or off they go. */
  answerCheck(a: 'papers' | 'leave') {
    this.police.check?.answer(a);
  }
  /** The opening of a chase, skipped. */
  skipFilm(): boolean {
    return this.film.opening.skip();
  }
  /** From the save (a new game loaded, another account). */
  restoreWanted(m: WantedMemory | null | undefined) {
    this.police.restore(m);
    this.lastWanted = JSON.stringify(this.police.memory);
  }
  /** The fine answered (paid or put off), or paid at a station: the police lets the rider go; `station`: out of the nearest one. */
  releasedByPolice(station: boolean) {
    // (a fine after a check: nobody holds them)
    if (!station && !this.arrested) return;
    this.police.reset();
    if (!station) return;
    const e = this.world === 'yaounde' ? ydePolice() : this.world === 'dakar' ? dakarPolice() : policeExit(nearestPoliceStation(this.phys.x, this.phys.z));
    this.teleport(e.x, e.z, e.heading);
    this.parked = { x: e.x + Math.cos(e.heading) * 1.6, z: e.z - Math.sin(e.heading) * 1.6, heading: e.heading };
  }

  /** Riding: cars, passers-by and other players, after each small step of the board. */
  private hitMovers = () => {
    const hit = this.moverHit;
    const keep = (v: number, tag: string) => {
      if (v > hit.v) {
        hit.v = v;
        hit.tag = tag;
      }
    };
    const car = this.traffic.collidePlayer(this.phys, 0.55);
    keep(car.impactSpeed, 'vehicle');
    // (the rider's own fault only: not when run into)
    // (nor in a film: the board goes by itself)
    if (car.impactSpeed > 0 && !this.film.safe) this.police.hit(car.vehicleType === 'police' ? 'police' : 'vehicle', Math.min(car.impactSpeed, car.own ?? 0), this.policeRider(this.cb.getState()));
    const mine = this.phys.speed, person = this.peds.collidePlayer(this.phys, true);
    if (person > 0 && !this.film.safe) this.police.hit('person', Math.min(person, mine), this.policeRider(this.cb.getState()));
    keep(person * 0.5, 'pedestrian');
    // The other players (online): softer than a car
    if (mp.collisionsOn && this.rides.length) keep(this.collidePlayers(true) * 0.7, 'rider');
  };

  /**
   * Me vs the other players of my world (online, bumping on): pushed apart and
   * bounced off each other. Returns the closing speed (m/s).
   */
  private collidePlayers(mounted: boolean): number {
    let worst = 0;
    for (const r of this.rides) {
      const o = r.pose;
      if (Math.abs(o.y - this.phys.y) > 1.6) continue;
      const dx = this.phys.x - o.x, dz = this.phys.z - o.z;
      if (Math.abs(dx) > 2 || Math.abs(dz) > 2) continue;
      const d = Math.hypot(dx, dz);
      const rad = (mounted ? 0.55 : 0.35) + (r.p.m === 1 && r.p.rg === 0 ? 0.55 : 0.35);
      if (d >= rad || d < 1e-4) continue;
      const nx = dx / d, nz = dz / d;
      this.phys.x += nx * (rad - d);
      this.phys.z += nz * (rad - d);
      const ovx = Math.sin(o.h) * o.sp, ovz = Math.cos(o.h) * o.sp;
      const vn = -((this.phys.vx - ovx) * nx + (this.phys.vz - ovz) * nz);
      if (vn > 0) {
        this.phys.vx += 1.1 * vn * nx;
        this.phys.vz += 1.1 * vn * nz;
        worst = Math.max(worst, vn);
      }
    }
    return worst;
  }

  /** Free camera keys, with the touch joystick / two fingers as analog moves. */
  private freeMove(tc: TouchControls | null, pc: PadControls | null) {
    const k = this.input.freeCamKeys();
    if (tc || pc) {
      k.ax = (tc?.freeX ?? 0) + (pc?.freeX ?? 0);
      k.ay = (tc?.freeY ?? 0) + (pc?.freeY ?? 0);
      k.az = (tc?.freeZ ?? 0) + (pc?.freeZ ?? 0);
    }
    return k;
  }

  /**
   * Touchpad intents that are not plain game actions: the two-finger click (the
   * middle-click throttle logic, on the board only), its radial menu, and a
   * touchpad seen while in mouse mode.
   */
  private handlePadIntent = (i: 'twoFingerClick' | 'touchpadDetected' | 'radial', view?: RadialView, pick?: RadialItem) => {
    if (i === 'twoFingerClick') {
      if (this.mounted && !this.ragdoll && !this.cam.free) this.input.registerMiddleClick();
      return;
    }
    if (i === 'touchpadDetected') {
      this.cb.onEvent({ type: 'touchpadDetected' });
      return;
    }
    if (view) this.cb.onEvent({ type: 'radial', open: view.open, ring: view.ring, sel: view.sel });
    if (pick) this.radialPick(pick);
  };

  /**
   * TENZA NEW YEAR 2027, Golden Fireworks: rockets and golden stars round the
   * rider, the board's own fireworks and its emblem lighting up (the first
   * time it is equipped, or bought at the summit).
   */
  celebrate() {
    this.fireworks.celebrate(this.phys.x, this.phys.y, this.phys.z);
    this.model.celebrate();
    audioEngine.playFireworks();
    // the cinematic startup music (the riding music waits for it to end)
    audioEngine.preloadNewYear();
    // (not while its POWER ON film plays: the film has the same music)
    if (this.lastState?.nyIntroPlayed) {
      audioEngine.playNewYearStartup();
      this.nyStartupUntil = this.time + 9;
    }
  }

  /** The stand at the summit: a black and gold pedestal, the board turning on it, its sign. */
  private buildNewYearStand(shadows: boolean) {
    const st = NY_SUMMIT_STAND;
    const group = new THREE.Group();
    group.position.set(st.x, st.y, st.z);
    group.rotation.y = st.heading;
    const black = new THREE.MeshStandardMaterial({ color: 0x0b0b0e, roughness: 0.3, metalness: 0.6 });
    const gold = new THREE.MeshStandardMaterial({ color: 0xd4a84a, roughness: 0.25, metalness: 1, emissive: 0x4a3008, emissiveIntensity: 0.4 });
    const base = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.15, 1.0, 32), black);
    base.position.y = 0.5;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.02, 0.04, 8, 48).rotateX(Math.PI / 2), gold);
    ring.position.y = 1.0;
    for (const m of [base, ring]) {
      m.castShadow = shadows;
      m.receiveShadow = shadows;
      group.add(m);
    }
    const turn = new THREE.Group();
    turn.position.y = 1.02 + NY_HEIGHT;
    const bm = new BoardMesh(shadows);
    turn.add(bm.group);
    group.add(turn);
    // the sign behind the pedestal (facing the middle of the plateau)
    const tex = createLabelTexture('TENZA NEW YEAR 2027', 'Édition limitée · 200 000 $ · E pour acheter', '#ffc24a', 640, 170);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 0.9), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
    sign.position.set(0, 2.45, -1.4);
    const post = new THREE.Mesh(new THREE.BoxGeometry(3.6, 1.1, 0.08), black);
    post.position.set(0, 2.45, -1.45);
    const legs = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.9, 0.12), gold);
    legs.position.set(0, 0.95, -1.45);
    group.add(sign, post, legs);
    group.name = 'ny-stand';
    this.scene.add(group);
    this.collisions.addCircle(st.x, st.z, 1.2, st.y + 1.1, 'prop');
    return { group, turn, bm, led: new THREE.Color(0xffc24a) };
  }

  /** Mode tournage: show this shot (null: the normal camera). */
  setFilmShot(shot: ShotId | null) {
    this.filmShot = shot;
    this.filmT = 0;
    this.filmMem = {};
    this.filmCut = true;
    this.cb.onEvent({ type: 'filmShot', shot });
  }

  /** The HUD's X-REMOTE: its thumb wheel turned (notches: + forwards, accelerating; - backwards, braking). */
  turnRemoteWheel(notches: number) {
    this.remoteWheel += Math.max(-4, Math.min(4, notches));
  }

  /** The HUD's X-REMOTE power button held a second (on; off standing still). */
  holdRemotePower() {
    this.handleAction('power');
  }

  /** The autopilot's "Overtake" button (pressed again: never mind). */
  askPass() {
    this.pilotRide.passing.ask();
  }

  /** A game action from the interface (Pause › Controls list): as if its key was pressed. */
  runAction(a: GameAction) {
    this.handleAction(a);
  }

  /** A radial menu item: the same game action as its key (menus free the cursor first). */
  private radialPick(item: RadialItem) {
    // (the board is switched on in the TENZA app only: the item opens it)
    const action: GameAction | null = item === 'more' ? null : item === 'power' ? 'tenzaApp' : item;
    if (!action) return;
    if (action === 'pause' || action === 'map' || action === 'chat' || action === 'help') this.input.releaseCursor();
    this.handleAction(action);
  }

  /** Touch intents that are not game actions: camera recentring, tilt. */
  private handleTouchIntent = (i: Intent | 'tiltUnavailable') => {
    switch (i) {
      case 'recenter':
        this.cam.recenter();
        return;
      case 'calibrate':
        this.cb.onEvent({ type: 'tiltCalibrated' });
        return;
      case 'tiltUnavailable':
        this.cb.onEvent({ type: 'tiltUnavailable' });
        return;
      default:
        // (the horn held by two fingers is read from the touch controls each frame)
        return;
    }
  };

  private handleAction = (a: GameAction) => {
    const s = this.cb.getState();
    const skate = s.equippedHoverboardId === ESKATE_ID;
    switch (a) {
      case 'interact':
        // (touch: one tap for everything — on foot at a home, its things)
        if (this.touchOn === true && this.homePromptNow && !this.mounted) {
          this.cb.onAction('homeUse');
          return;
        }
        this.cb.onAction(a);
        return;
      case 'power':
        // (switched off only standing still)
        if (skate && s.isBoardPowered !== false && this.mounted && Math.abs(this.phys.forwardSpeed) > STILL) {
          audioEngine.playBuzzer();
          this.cb.onEvent({ type: 'skate', what: 'moving' });
          return;
        }
        this.cb.onAction(a);
        return;
      case 'skateDirection': {
        if (!skate) return;
        const d = flipDirection(this.skDir, this.mounted ? this.phys.forwardSpeed : 0);
        if (d === null) {
          audioEngine.playBuzzer();
          this.cb.onEvent({ type: 'skate', what: 'dirMoving' });
          return;
        }
        this.skDir = d;
        audioEngine.playChime();
        this.cb.onEvent({ type: 'skate', what: d > 0 ? 'forward' : 'reverse' });
        return;
      }
      case 'skateRemote':
      case 'skateLights':
      case 'skateStance':
        if (skate) this.cb.onAction(a);
        return;
      case 'filmShot':
        // F10: the next shot (it switches the mode tournage on as well)
        this.setFilmShot(nextShot(this.filmShot));
        if (!s.isFilmMode && this.filmShot) this.cb.onAction('filmMode');
        return;
      case 'filmMode':
        // F9: the App hides the interface; leaving it, back to the normal camera
        if (s.isFilmMode) this.setFilmShot(null);
        this.cb.onAction(a);
        return;
      case 'jump':
        if (!this.paused) this.pendingJump = true;
        return;
      case 'horn':
        this.honk(s);
        return;
      case 'freeCamReset':
        this.cam.resetFree();
        return;
      case 'zoomIn':
        this.cam.zoomBy(0.85);
        return;
      case 'zoomOut':
        this.cam.zoomBy(1.18);
        return;
      case 'throttleZero':
        // Middle click ×1 (regenerative braking off): throttle at 0 %
        if (!this.mounted) return;
        this.lever = 0;
        this.leverLocked = false;
        return;
      case 'throttleMax':
        // ×2: full throttle
        if (!this.mounted) return;
        this.lever = 100;
        this.leverHold = LEVER_HOLD;
        this.leverLocked = false;
        audioEngine.playOverdriveSound();
        return;
      case 'throttleReverse':
        // ×3: full reverse
        if (!this.mounted) return;
        this.lever = -100;
        this.leverHold = LEVER_HOLD;
        this.leverLocked = false;
        audioEngine.playBuzzer();
        return;
      case 'throttleHold':
        // Middle click ×1 with regenerative braking on: the throttle stays where
        // it is (no spring back) until a double click; the wheel still moves it
        if (!this.mounted) return;
        this.leverLocked = true;
        audioEngine.playChime();
        this.cb.onEvent({ type: 'throttle', held: true, percent: Math.round(this.lever) });
        return;
      case 'throttleReset':
        // Middle click ×2 with regenerative braking on: back to 0 %, no longer held
        if (!this.mounted) return;
        this.lever = 0;
        this.leverLocked = false;
        audioEngine.playChime();
        this.cb.onEvent({ type: 'throttle', held: false, percent: 0 });
        return;
      case 'overdriveBurst':
        if (upgradesOf(s).overdriveBoost && this.mounted && !this.ragdoll && this.overdriveEnergy > 10) {
          this.burst = 3;
          audioEngine.playOverdriveSound();
        }
        return;
      case 'laneKeepLeft':
      case 'laneKeepRight':
        // Z / X with lane keeping: one lane to the left / right (App tells the rider)
        this.cb.onEvent({ type: 'laneKeepShift', lane: this.laneKeeper.shift(a === 'laneKeepLeft' ? -1 : 1) });
        return;
      case 'laneKeepTurnLeft':
      case 'laneKeepTurnRight': {
        // A / D with lane keeping: turn at the next junction
        const turn: KeepTurn = a === 'laneKeepTurnLeft' ? 'left' : 'right';
        this.cb.onEvent({ type: 'laneKeepTurn', turn, result: this.laneKeeper.queueTurn(turn) });
        return;
      }
      default:
        this.cb.onAction(a);
    }
  };

  /**
   * K: the horn of my board (riding), the one chosen for this board in the
   * shop. The people and the cars around understand it (see hearHorn); the
   * other players hear it come out of my board.
   */
  private honk(s: GameState) {
    if (this.paused || !this.mounted || this.ragdoll) return;
    const custom = s.boardCustomizations?.[s.equippedHoverboardId] || s.customization;
    this.hornId = custom?.horn || DEFAULT_HORN;
    hornPlayer.press('me', this.hornId, { x: this.phys.x, y: this.phys.y, z: this.phys.z });
    this.hornHeld = true;
    this.hornRehear = HORN_REHEAR;
    this.hornCount++;
    this.hearHorn(this.phys.x, this.phys.z, this.phys.heading);
  }

  /**
   * K held: the horn sounds on, and those around hear it again now and then
   * (a long honk insists); let go (or off the board, or the menu), it stops.
   */
  private holdHorn(held: boolean, dt: number) {
    if (!this.hornHeld) return;
    if (!held || this.paused || !this.mounted || this.ragdoll) {
      this.releaseHorn();
      return;
    }
    this.hornRehear -= dt;
    if (this.hornRehear <= 0) {
      this.hornRehear = HORN_REHEAR;
      this.hearHorn(this.phys.x, this.phys.z, this.phys.heading);
    }
  }

  private releaseHorn() {
    if (!this.hornHeld) return;
    this.hornHeld = false;
    hornPlayer.release('me');
  }

  /**
   * The other players' horns: each new honk is heard out of their board (not
   * those I muted, nor from too far), and when I run the world for everyone
   * my people and cars understand it as they do mine.
   */
  private otherHorns(dt: number) {
    const keep = new Set<string>();
    for (const r of this.rides) {
      keep.add(r.key);
      const hn = r.p.hn;
      if (hn === undefined) continue;
      const seen = this.hornsSeen.get(r.key);
      this.hornsSeen.set(r.key, hn);
      if (seen === undefined) hornPlayer.prepare(r.key, r.p.hk);
      // held down (hh) it sounds until they let go; a short press (or an older game), the whole sound once
      const holding = r.p.hh === 1;
      if (seen !== undefined && hn !== seen) {
        const near = Math.hypot(r.pose.x - this.phys.x, r.pose.z - this.phys.z) < 250;
        if (near && !mp.isMuted(r.p.code)) hornPlayer.press(r.key, r.p.hk, r.pose);
        if (this.worldRole === 'host') this.hearHorn(r.pose.x, r.pose.z, r.pose.h);
        this.hornsHeld.set(r.key, HORN_REHEAR);
      }
      if (!holding && this.hornsHeld.has(r.key)) {
        this.hornsHeld.delete(r.key);
        hornPlayer.release(r.key);
      } else if (holding && this.hornsHeld.has(r.key)) {
        const left = this.hornsHeld.get(r.key)! - dt;
        this.hornsHeld.set(r.key, left > 0 ? left : HORN_REHEAR);
        if (left <= 0 && this.worldRole === 'host') this.hearHorn(r.pose.x, r.pose.z, r.pose.h);
      }
      hornPlayer.follow(r.key, r.pose);
    }
    for (const key of [...this.hornsSeen.keys()]) {
      if (keep.has(key)) continue;
      this.hornsSeen.delete(key);
      this.hornsHeld.delete(key);
      hornPlayer.stop(key);
    }
  }

  /** A horn at (x, z), from a rider facing `heading`: the people and the cars close by understand it. */
  private hearHorn(x: number, z: number, heading: number) {
    this.traffic.hearHorn(x, z, heading);
    this.peds.hearHorn(x, z);
    this.mountainRiders.hearHorn(x, z);
  }

  // ---------------------------------------------------------------------------------------
  // Main loop
  // ---------------------------------------------------------------------------------------
  private frame = (now: number) => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.frame);
    const realDt = Math.max(0, (now - this.last) / 1000);
    // Clamp so a hitch (tab switch, GC) never teleports the board; the physics
    // sub-steps keep 10 fps playable.
    // (touchpad radial menu open, playing alone: the game slows down to choose)
    const dt = Math.min(0.1, realDt) * (this.padOn && this.pad.radialOpen && mp.getSnapshot().status !== 'online' ? 0.3 : 1) * this.film.pace;
    this.last = now;
    this.fpsFrames++;
    this.fpsTime += Math.min(realDt, 1);
    if (this.fpsTime >= 1) {
      this.fps = Math.round(this.fpsFrames / this.fpsTime);
      // Every device: lower the resolution when the frame rate drops, raise it back after;
      // still too slow at the lowest one: a lighter quality (App decides)
      if (!this.paused && !document.hidden) {
        if (this.toe.sample(this.fps, this.fpsTime)) this.applyParticles();
        if (this.dynRes.sample(this.fps, this.fpsTime)) {
          this.renderer.setPixelRatio(this.dynRes.ratio);
          this.resize();
        }
        if (this.autoQuality.sample(this.fps, this.fpsTime, this.dynRes.atFloor)) {
          const next = lowerQuality(this.qualityMode);
          if (next) this.cb.onEvent({ type: 'autoQuality', mode: next });
        }
      } else this.autoQuality.reset();
      this.fpsFrames = 0;
      this.fpsTime = 0;
    }
    // Hidden (other app, incoming call): nothing to draw
    if (document.hidden) return;
    try {
      const s = this.hereState(this.cb.getState());
      if ((s.performanceMode || 'standard') !== this.qualityMode) this.applyQuality(s.performanceMode || 'standard');
      this.input.setMouseEnabled(touchModeFor(s.settings?.touchControls) || Boolean(s.settings?.touchpadControls) || s.settings?.mouseControls !== false);
      if (s.maxNpcTraffic !== this.lastState.maxNpcTraffic || s.settings?.maxPedestrians !== this.lastState.settings?.maxPedestrians) this.applyDensity(s);
      this.worldClock += this.timeScale > 1 ? this.timeScale / 30 : dt;
      this.stepFlight(Math.min(0.1, realDt));
      this.toe.update(this.phys.x, this.phys.z, this.world, 120, this.flight !== null);
      if (this.stepArrival()) {
        this.lastState = s;
        return;
      }
      if (this.paused) {
        // Keep drawing (menus are translucent) but skip the simulation (online,
        // the shared world goes on)
        this.stepWorldWhilePaused(dt, s);
        if (this.fpsFrames % 4 === 0 && !this.covered) this.renderFrame();
        this.lastState = s;
        return;
      }
      const t0 = performance.now();
      if (this.timeScale > 1) {
        // Fast-forward (automated tests): fixed steps, render one frame in 8.
        for (let i = 0; i < this.timeScale; i++) {
          this.time += 1 / 30;
          this.step(1 / 30, s);
        }
      } else {
        this.time += dt;
        this.step(dt, s);
      }
      const t1 = performance.now();
      if (this.timeScale <= 1 || this.renderSkip++ % 8 === 0) this.renderFrame();
      const t2 = performance.now();
      this.stepMs += (t1 - t0 - this.stepMs) * 0.1;
      this.renderMs += (t2 - t1 - this.renderMs) * 0.1;
      this.lastState = s;
    } catch (err) {
      // Never let one bad frame kill the loop.
      if (!(this as unknown as { _warned?: boolean })._warned) {
        (this as unknown as { _warned?: boolean })._warned = true;
        console.error('[TENZA] frame error', err);
      }
    }
  };

  private step(dt: number, s: GameState) {
    farView.set(this.camera, this.qualityMode, this.quality.shadows ? this.quality.shadowRange : 0);
    // Online: the other riders, and who runs the traffic and the NPCs
    this.shareWorld(s);
    const board = getHoverboard(s.equippedHoverboardId);
    const stats = getEffectiveStats(s);
    const mods = getGameplayModifiers(s);
    const mode = DRIVE_MODES[s.drivingMode || 'standard'];
    const custom = getBoardCustomization(s);
    const parts = getBoardParts(s);
    const health = getBoardHealth(parts);
    // (its fans stuck in the ice: as good as off)
    const powered = s.isBoardPowered !== false && !this.boardFrozen;
    const battery = s.currentBatteryKm ?? 0;
    const indestructible = Boolean(board.isIndestructible);
    const limp = !indestructible && battery <= 0.001;

    // --- External state changes -------------------------------------------------------
    if (Math.abs((s.timeOfDay ?? this.hour) - this.lastCommittedHour) > 0.05) {
      this.hour = s.timeOfDay ?? this.hour;
      this.lastCommittedHour = this.hour;
    }
    if (s.isDayNightAutoCycle) this.hour = (this.hour + dt * (0.1 / 5)) % 24;
    if (Math.abs((s.overdriveEnergy ?? 100) - this.lastCommittedEnergy) > 5) {
      this.overdriveEnergy = s.overdriveEnergy ?? 100;
      this.lastCommittedEnergy = this.overdriveEnergy;
    }
    // (stopped by a police officer: off the board, once back on their feet)
    const officer = this.police.officer, stopped = this.arrested && !this.ragdoll;
    if (stopped && s.isMounted !== false && !this.stoppedTold) this.cb.onEvent({ type: 'stopped' });
    this.stoppedTold = stopped;
    // (never on a board in the metro, whatever asks for it)
    const wantMounted = s.isMounted !== false && !inMetro(this.phys.x, this.phys.z) && !stopped;
    if (wantMounted !== this.mounted) {
      const fromX = this.phys.x, fromZ = this.phys.z, fromHeading = this.phys.heading;
      if (wantMounted) {
        // Hop onto the parked board: the rider takes the board's exact pose
        // (position and heading) so both stay aligned while riding.
        this.phys.x = this.parked.x;
        this.phys.z = this.parked.z;
        this.phys.heading = this.parked.heading;
        this.phys.vx = this.phys.vz = 0;
        this.phys.unstick();
      } else {
        this.parked = { x: this.phys.x, z: this.phys.z, heading: this.phys.heading };
        // Ridden up to a TENZA Store: the board goes onto one of its racks; in a TENZA car park, into a free bay
        const rack = this.stores.rackFor(this.phys.x, this.phys.z) ?? this.lotBayFor(this.phys.x, this.phys.z);
        if (rack) this.parked = rack;
        const rx = -Math.cos(this.phys.heading), rz = Math.sin(this.phys.heading);
        const sx = this.phys.x + rx * 1.3, sz = this.phys.z + rz * 1.3;
        if (!this.collisions.isBlocked(sx, sz, 0.4)) {
          this.phys.x = sx;
          this.phys.z = sz;
        }
        this.phys.vx = this.phys.vz = 0;
        this.ragdoll = false;
      }
      this.hop = this.makeHop(fromX, fromZ, fromHeading);
      this.mounted = wantMounted;
    }
    // (dead: down, whatever the board does)
    if (this.dead && !this.ragdoll) this.knockDown();
    const freeCam = Boolean(s.isFreeCam);
    this.cam.setFree(freeCam);
    // (the input switches by itself on F8 / B; here only when the state changes)
    if (freeCam !== this.freeCamState) {
      this.freeCamState = freeCam;
      this.input.setFreeCam(freeCam);
    }
    this.cam.firstPerson = Boolean(s.isFirstPersonView) && !stopped;
    // Touch mode (phones / tablets): no pointer lock, the mouse settings do not apply
    const touchOn = touchModeFor(s.settings?.touchControls);
    this.touchOn = touchOn;
    this.input.touchMode = touchOn;
    this.input.pointerLockEnabled = !touchOn && s.settings?.mouseLook !== false;
    this.input.mounted = this.mounted;
    this.input.regenMode = Boolean(s.isRegenOn);
    this.input.autopilotOn = Boolean(s.isAutopilotOn);
    this.input.laneKeepOn = Boolean(s.isLaneKeepOn) && !s.isAutopilotOn;

    const inp = this.input.snapshot();
    // Touch: gestures on the 3D view (TouchInput / touchGestures.ts), merged with the keys and the mouse
    this.touch.enabled = touchOn && this.input.enabled;
    this.touch.configure({
      mode: freeCam ? 'free' : this.mounted && !this.ragdoll ? 'ride' : 'walk',
      leftHanded: Boolean(s.settings?.touchLeftHanded),
      sensitivity: s.settings?.touchSensitivity ?? 1,
      tilt: s.settings?.touchSteering === 'tilt',
      autoAccel: s.settings?.touchAutoAccel === true,
      interactAvailable: this.interactNow,
      speedKmh: Math.abs(this.phys.forwardSpeed) * 3.6,
      haptics: s.settings?.touchHaptics !== false,
    });
    const tc: TouchControls | null = touchOn ? this.touch.update(performance.now(), dt) : null;
    // Laptop touchpad: its gestures (TouchpadInput / touchpadGestures.ts), merged the same way
    const padOn = !touchOn && Boolean(s.settings?.touchpadControls);
    this.padOn = padOn;
    this.input.touchpadMode = padOn;
    this.pad.active = padOn;
    this.pad.playing = padOn && this.input.enabled;
    this.pad.configure({
      mode: freeCam ? 'free' : this.mounted && !this.ragdoll ? 'ride' : 'walk',
      sensitivity: s.settings?.touchpadSensitivity ?? 1,
      steerReturn: s.settings?.touchpadSteerReturn !== false,
      scrollUpAccelerates: s.settings?.touchpadScrollUpAccelerates !== false,
      canInteract: this.interactNow,
      speedKmh: Math.abs(this.phys.forwardSpeed) * 3.6,
      laneKeep: Boolean(s.isLaneKeepOn) && !s.isAutopilotOn,
    }, this.input.pointerLocked);
    padSteer.set(padOn && this.mounted && !this.ragdoll && !freeCam ? this.pad.steer : null);
    const pc: PadControls | null = padOn ? this.pad.update(performance.now(), dt) : null;
    if (pc) {
      const pl = this.pad.consumeLook();
      if (pl.dx || pl.dy) this.cam.addLook(pl.dx, pl.dy, s.settings?.cameraSensitivity ?? 1, Boolean(s.settings?.invertY));
      const z = this.pad.consumeZoom();
      if (z !== 1 && z > 0) this.cam.zoomBy(z);
      const fs = this.pad.consumeFreeSpeed();
      if (fs !== 0 && freeCam) {
        this.cam.freeSpeedBy(fs);
        this.cb.onEvent({ type: 'freeCamSpeed', mps: this.cam.freeSpeed });
      }
    }
    this.holdHorn(inp.horn || Boolean(tc?.horn) || this.phoneHorn, dt);
    const look = this.input.consumeMouseDelta();
    if (look.dx || look.dy) this.cam.addLook(look.dx, look.dy, s.settings?.cameraSensitivity ?? 1, Boolean(s.settings?.invertY));
    const tLook = this.touch.consumeLook();
    const pinch = this.touch.consumePinch();
    if (tc) {
      const k = s.settings?.touchSensitivity ?? 1;
      if (tLook.dx || tLook.dy) this.cam.addLook(tLook.dx * k, tLook.dy * k, s.settings?.cameraSensitivity ?? 1, Boolean(s.settings?.invertY));
      if (pinch !== 1 && pinch > 0) {
        if (freeCam) {
          // pinch: how fast the free camera flies
          this.cam.freeSpeedBy(Math.log(pinch) / Math.log(1.25));
          this.cb.onEvent({ type: 'freeCamSpeed', mps: this.cam.freeSpeed });
        } else this.cam.zoomBy(1 / pinch);
      }
    }
    // The board is driven with the mouse: wheel = throttle lever (-100 % … 100 %),
    // middle click ×1 / ×2 / ×3 = 0 % / 100 % / -100 % (with regenerative braking on:
    // ×1 = hold the throttle where it is · ×2 = back to 0 %), left / right button = feet.
    // (touchpad: two fingers scrolled up / down move the same throttle lever;
    // touch screen: the left half slid up / down)
    const padLever = this.pad.consumeLever();
    const touchLever = this.touch.consumeLever();
    const remoteWheel = this.remoteWheel;
    this.remoteWheel = 0;
    const wheel = this.input.consumeWheel() + (pc && !freeCam ? padLever : 0) + (tc && !freeCam ? touchLever : 0) + (freeCam ? 0 : remoteWheel);
    if (wheel !== 0 && freeCam) {
      // Free camera: the wheel sets how fast it flies
      this.cam.freeSpeedBy(wheel);
      this.cb.onEvent({ type: 'freeCamSpeed', mps: this.cam.freeSpeed });
    } else if (wheel !== 0 && this.mounted) {
      const step = s.isPreciseThrottleMode || inp.middle ? 1 : 12.5;
      this.lever = Math.max(-100, Math.min(100, this.lever + wheel * step));
      if (this.touchPedal) this.touchBase = Math.max(-100, Math.min(100, this.touchBase + wheel * step));
      this.leverHold = LEVER_HOLD;
      if (s.isCruiseControlOn) this.cb.onEvent({ type: 'cruiseOff' });
    }
    // With regenerative braking on, the wheel is an accelerator pedal: rolling
    // it up opens the throttle, let go (no notch for a moment) and the lever
    // springs back to 0 %, where the board brakes (and charges the battery).
    if (!this.mounted) this.leverLocked = false;
    const onePedal = Boolean(s.isRegenOn) && this.mounted && !s.isCruiseControlOn && !this.leverLocked;
    if (onePedal && this.lever !== 0) {
      if (this.leverHold > 0) this.leverHold -= dt;
      else this.lever = Math.sign(this.lever) * Math.max(0, Math.abs(this.lever) - LEVER_RETURN * dt);
    }
    // Touch: the left half's lever (its notches, above) sets the speed like
    // the mouse wheel. With the automatic acceleration the throttle opens by
    // itself while no finger is on that half; a finger there takes the speed
    // back by hand (the lever eases back to where it was, then follows it).
    if (tc && this.mounted && !this.ragdoll && !s.isAutopilotOn && !(this.holdBrake && this.touch.fingers === 0)) {
      const pedal = tc.throttle > 0;
      if (pedal && !this.touchPedal) {
        this.touchPedal = true;
        this.touchBase = this.lever;
      }
      if (this.touchPedal && !s.isCruiseControlOn) {
        const target = pedal ? Math.max(tc.throttle * 100, this.touchBase) : this.touchBase;
        const rate = target > this.lever ? TOUCH_LEVER_UP : TOUCH_LEVER_DOWN;
        this.lever += Math.max(-rate * dt, Math.min(rate * dt, target - this.lever));
        // back where the lever had been put: it is free again
        if (!pedal && Math.abs(this.lever - this.touchBase) < 0.01) {
          this.lever = this.touchBase;
          this.touchPedal = false;
        }
        this.leverHold = LEVER_HOLD;
      }
    } else {
      this.touchPedal = false;
    }

    // --- TENZA E-SKATE: E held, the power sequence, the remote's link ---------------------
    const isSkate = s.equippedHoverboardId === ESKATE_ID;
    const skSet = skateSettingsOf(s.eskate);
    const skMode = SKATE_MODES[skateModeOf(s.drivingMode)];
    this.skateStep(dt, s, isSkate, powered, skSet.remoteOn);

    // --- Board parameters ---------------------------------------------------------------
    // (the e-skate: the top speed of its mode, ECO / STREET / SPORT)
    let maxSpeed = isSkate ? skMode.kmh / 3.6 : (stats.totalMaxSpeed / 3.6) * mode.topSpeedMult;
    if (limp) maxSpeed = Math.min(maxSpeed, 6 / 3.6);
    if (parts.levitation <= 0 && !indestructible) maxSpeed = Math.min(maxSpeed, 12 / 3.6);
    // (below 15 %: no levitation left, it rubs on the road, slower; see systems/Hospital)
    const scraping = scrapesGround(s.equippedHoverboardId, health);
    if (scraping) maxSpeed *= 0.7;
    const wet = this.env.wetness;
    const fogGrip = s.weather === 'fog' ? 0.95 : 1;

    const burstActive = this.burst > 0;
    if (burstActive) this.burst -= dt;
    const wantsBoost = (inp.boost || Boolean(tc?.boost) || Boolean(pc?.boost) || burstActive) && !s.isAutopilotOn;
    const overdrive = wantsBoost && this.mounted && !this.ragdoll && powered && !limp && this.overdriveEnergy > 2 && battery > 0.2 && !isSkate;
    if (overdrive) {
      // (the board's full speed stays for SPORT)
      maxSpeed = overdriveTopSpeed(maxSpeed, stats.totalMaxSpeed / 3.6, mods.overdrivePowerMult, s.drivingMode);
      this.overdriveEnergy = Math.max(0, this.overdriveEnergy - dt * mods.overdriveDrainRate * (burstActive && !inp.boost ? 0.6 : 1));
    } else {
      this.overdriveEnergy = Math.min(100, this.overdriveEnergy + dt * mods.overdriveRechargeRate * (this.mounted ? 1 : 1.5));
    }
    if (overdrive && !this.overdriveWasActive) {
      this.acc.activations++;
      audioEngine.playOverdriveSound();
    }
    this.overdriveWasActive = overdrive;

    const wheeled = Boolean(board.wheelInches);
    // --- Snow and dirt on the board; how well it holds the ground ----------------------------
    if (this.grimeBoard !== s.equippedHoverboardId) {
      this.grimeBoard = s.equippedHoverboardId;
      const g0 = s.boardGrime?.[s.equippedHoverboardId];
      this.grime = g0 ? { snow: g0.snow, dirt: g0.dirt } : { ...CLEAN };
      this.boardIce = g0?.ice ?? 0;
      this.defrosting = false;
    }
    this.coldStep(dt, s);
    const surf = zoneAt(this.phys.x, this.phys.z) === 'mountain' ? mountainSurface(this.phys.x, this.phys.z) : { snow: 0, mud: 0, gravel: false };
    if (this.washing) {
      // at a wash station: the lance takes the snow and the mud off
      this.washing.t -= dt;
      const k = Math.min(1, dt / Math.max(0.2, this.washing.t + dt));
      this.grime = { snow: this.grime.snow * (1 - k), dirt: this.grime.dirt * (1 - k) };
      if (this.washing.t <= 0) {
        this.grime = washed();
        this.washing = null;
        this.cb.onEvent({ type: 'washDone' });
      }
    } else {
      this.grime = grimeStep(this.grime, dt, {
        snowFalling: this.env.snowFactor, snowCover: this.env.snowCover, rain: this.env.rainFactor,
        roadSnow: this.mounted ? surf.snow : 0, mud: this.mounted ? surf.mud : 0, gravel: this.mounted && surf.gravel,
        speedKmh: this.mounted ? this.phys.speed * 3.6 : 0, indoors: this.storeInside !== null,
      });
    }
    const hoverCm = (board.floatingHeightCm ?? 10) * mods.hoverHeightMult * (limp ? 0.35 : 1);
    // (what the ground does to it: all of it on wheels, nothing for a board that floats clear of it)
    const touch = wheeled ? 1 : hoverExposure(hoverCm);
    const rainGrip = wetGrip(this.env.wetness, mods.rainPenaltyMult, wheeled, hoverCm);
    // (the snow on the roads: less where the plows went by; deep snow after a blizzard costs more)
    const gripOn = (ice: number) => groundGrip({ snowCover: this.env.roadSnow * mods.snowMult, deep: this.env.roadDeep * mods.snowMult, roadSnow: surf.snow * mods.snowMult, mud: surf.mud, gravel: surf.gravel, wet: 0, boardSnow: this.grime.snow, wheeled, hoverCm,
      // (hard rain: the road is slippery, less so with the gear for it; on snow it makes slush)
      water: this.env.ground.water * mods.rainPenaltyMult, slush: this.env.ground.slush, ice: ice * mods.iceMult * (0.6 + 0.4 * mods.rainPenaltyMult), speedKmh: this.phys.speed * 3.6 });
    const mu = gripOn(this.iceUnder);
    const slushy = this.env.ground.slush * this.env.roadSnow;
    this.groundGrip = mu;
    const load = grimeLoad(this.grime);
    // (fresh snow brakes the board; it planes on it once fast, and goes easier in a track)
    const snowRide = this.ground.stepRide(dt, this.groundRider(wheeled, hoverCm), this.groundState());
    maxSpeed *= (1 - load.drag) * (1 - slushDrag(slushy, wheeled, hoverCm)) * (1 - snowRide.drag);
    // (deep snow and mud slow the feet; mud also the e-skate, the snow already does: snowRide)
    const mire = this.tracks?.on ? TRACK_DRAG[this.tracks.on] : 0;
    this.phys.mire = mire;
    if (isSkate && this.tracks?.on === 'mud') maxSpeed *= 1 - mire;
    // Levitating boards: low when slow, higher and higher as they speed up (hoverLift)
    const ratedHover = Math.max(0.03, ((board.floatingHeightCm ?? 10) / 100) * mods.hoverHeightMult * (limp ? 0.35 : 1));
    // (on wheels: on the ground whatever the levitation upgrades; a little hop at most)
    const now: BoardParamsInput = {
      board, mode, mods, maxSpeed, overdrive, mu, rainGrip, fogGrip, ratedHover, health,
      // (the autopilot's steering holds the slide better than a foot does)
      ice: this.iceUnder * mods.iceMult * touch * (s.isAutopilotOn ? 0.4 : 1),
      skate: isSkate ? { accel: skMode.accel, reverse: SKATE_REVERSE_KMH / 3.6 } : null,
      fixedHeight: isSkate ? ESKATE_HEIGHT : board.id === NY_ID ? NY_HEIGHT : wheeled ? RIDE_X_HEIGHT : scraping ? SCRAPE_HEIGHT : null,
      speed: this.phys.speed, extraKg: load.extraKg, gyro: s.isGyroEnabled !== false, antiFall: Boolean(upgradesOf(s).gyroAntiFall), levitation: parts.levitation,
    };
    const params = boardParams(now);
    // (the autopilots brake for what is ahead: a sheet of ice may be there)
    const icy = s.isAutopilotOn ? iceWorst(this.env.roadIce.ice) * mods.iceMult * touch : 0;
    if (icy > 0) params.brakeAhead = boardParams({ ...now, mu: Math.min(mu, gripOn(iceWorst(this.env.roadIce.ice))), ice: icy * 0.4 }).brakeDecel;

    params.hoverHeight += snowRide.lift;

    // --- Controls --------------------------------------------------------------------------
    const control: ControlInput = { throttle: 0, brake: 0, steer: 0, jump: false, feetActive: false };
    // Only the mouse drives the board; the keyboard takes over when the mouse is
    // switched off for the game (";"), so the board can always be ridden.
    const keysDrive = s.settings?.mouseControls === false;
    const keyFwd = keysDrive && inp.forward, keyBack = keysDrive && inp.back;
    const keySteer = keysDrive ? (inp.right ? 1 : 0) - (inp.left ? 1 : 0) : 0;
    const feetSteer = inp.leftFoot && !inp.rightFoot ? -0.75 : inp.rightFoot && !inp.leftFoot ? 0.75 : 0;
    const touchSteer = (tc ? tc.steer : 0) + (pc ? pc.steer : 0);
    control.steer = Math.max(-1, Math.min(1, keySteer + feetSteer + touchSteer));
    control.feetActive = inp.leftFoot || inp.rightFoot || keySteer !== 0 || Math.abs(touchSteer) > 0.05;
    const fwdSpeed = this.phys.forwardSpeed;

    let apTargetKmh = 0;
    this.pilotRide.prepare(s);
    this.recorder = experiences.recorder(s.settings?.pilotData === true);
    // (never with another player around: nobody asked them)
    this.recorder?.tick(dt, this.rides.some((r) => Math.hypot(r.pose.x - this.phys.x, r.pose.z - this.phys.z) < 190));
    this.pilotRide.record(this.recorder);
    experiences.tickLesson(dt);
    this.peds.pilots.recorder = this.recorder;
    if (this.mounted && !this.ragdoll && s.isAutopilotOn) {
      const px = this.phys.x, pz = this.phys.z;
      let vehCache: ReturnType<TrafficSystem['getNearby']> | null = null;
      let pedCache: { x: number; z: number }[] | null = null;
      // Same height rule as the physics (anything taller than the board's underside blocks it)
      const bottom = this.phys.y + 0.05;
      const hit = (a: { x: number; z: number }, b: { x: number; z: number }, thick: number) => {
        const len = Math.hypot(b.x - a.x, b.z - a.z);
        if (len < 0.05) return Infinity;
        return this.collisions.raycast(a.x, a.z, (b.x - a.x) / len, (b.z - a.z) / len, len, thick, bottom);
      };
      const lanes = this.pilotRide.lanes(dt, { highwayLane: s.highwayLane || 'right', cityLane: s.autopilotCityLane ?? 'outer' }, maxSpeed * 0.98,
        { x: px, z: pz, heading: this.phys.heading, speed: Math.max(0, fwdSpeed) }, this.traffic.othersPolice());
      const pace = (1 - 0.35 * this.env.roadIce.ice * touch) * this.pilotRide.way.pace;
      const out = this.autopilot.update(dt, {
        x: this.phys.x, z: this.phys.z, y: this.phys.y, heading: this.phys.heading, speed: Math.max(0, fwdSpeed), boardMaxSpeed: maxSpeed, boardAccel: params.accel, boardBrake: params.brakeDecel, boardSteerRate: params.steerRate,
        module: getAutopilotModule(s.equippedHoverboardId, s.subscriptionTier) || 'basic',
        // (icy roads: slower, as anyone careful; not for a board the ice cannot touch)
        cruiseKmh: (s.cruiseSpeedKmh ?? 40) * pace,
        highwayKmh: (s.autopilotHighwayKmh ?? 110) * pace,
        safetyDistance: s.autopilotSafetyDistance ?? 20,
        ...lanes,
        destination: s.pinnedWaypoint ? { x: s.pinnedWaypoint.x, z: s.pinnedWaypoint.z } : null,
        queuedTurn: s.autopilotQueuedTurn ?? null,
        roam: Boolean(s.autopilotRoam),
        exitRequested: Boolean(s.autopilotHighwayExitQueued),
        entryRequested: Boolean(s.autopilotHighwayEntryQueued),
        time: this.signalTime,
        // NPC riders (bikes, hoverboards) are moving vehicles for the autopilot, people on foot pedestrians
        vehicles: () => (vehCache ??= this.nearbyMovers(px, pz)),
        pedestrians: () => (pedCache ??= this.walkersNear(px, pz, AP_SENSOR_RANGE + 10)),
        staticHit: (a, b) => hit(a, b, 0.5),
        isClear: (a, b) => hit(a, b, 0.75) === Infinity,
      });
      if (out.plan) this.cb.onEvent({ type: 'autopilotPlan', route: out.plan });
      let movers: Mover[] | null = null;
      this.pilotRide.drive(dt, this.autopilot, out, {
        body: this.phys, params, movers: () => (movers ??= [
          ...(vehCache ??= this.nearbyMovers(px, pz)).map((m) => ({ x: m.x, z: m.z, heading: m.heading, speed: m.speed, hl: m.rider ? 0.45 : (m.l ?? 4.5) / 2, hw: m.rider ? 0.35 : (m.w ?? 2) / 2 })),
          ...this.walkersNear(px, pz, 80).map((m) => ({ ...m, hl: 0.45, hw: 0.35 })),
        ]),
        ray: (dx, dz, reach, r = 0.4, x = px, z = pz) => this.collisions.castRay(x, z, dx, dz, reach, r, this.phys.y + 0.1),
        distance: s.autopilotSafetyDistance,
      }, s.pinnedWaypoint, isOnHighwayZone(px, pz));
      if (this.pilotRide.way.news()) this.cb.onEvent({ type: 'autopilotGiveWay' });
      const pass = this.pilotRide.passing.news();
      if (pass) this.cb.onEvent({ type: 'autopilotPass', what: pass });
      const news = this.pilotRide.news();
      if (news) this.cb.onEvent({ type: 'pilotTrip', ...news });
      Object.assign(control, out.control);
      apTargetKmh = out.targetKmh;
      this.lastApTarget = out.targetKmh;
      // Blocked: told at once, then a beep every few seconds while it lasts
      if (out.blocked && !this.apBlocked) this.cb.onEvent({ type: 'autopilotBlocked', first: true });
      else if (out.blocked && this.time - this.apBlockedAlert > 6) this.cb.onEvent({ type: 'autopilotBlocked', first: false });
      if (out.blocked && (!this.apBlocked || this.time - this.apBlockedAlert > 6)) this.apBlockedAlert = this.time;
      this.apBlocked = out.blocked;
      const z = out.sensors;
      this.apSensors = [z.front, z.right, z.rear, z.left].map((d) => (d === null ? -1 : Math.round(d * 10) / 10));
      this.apSensorPeople = [z.people.front, z.people.right, z.people.rear, z.people.left];
      // Blind spots: told when the autopilot holds back because of one (not again while it lasts)
      this.blindSpots = [...out.blindSpots];
      const waitSide = out.blindSpots[0] === 2 ? 1 : out.blindSpots[1] === 2 ? 2 : 0;
      if (waitSide && waitSide !== this.blindWaitSide) this.cb.onEvent({ type: 'blindSpot', side: waitSide === 1 ? 'left' : 'right' });
      this.blindWaitSide = waitSide;
      if (out.status !== this.lastApStatus) {
        this.lastApStatus = out.status;
        this.cb.onEvent({ type: 'autopilotStatus', status: out.status });
      }
      if (out.turnConsumed) this.cb.onEvent({ type: 'autopilotTurnDone' });
      if (out.exitDone) this.cb.onEvent({ type: 'autopilotExitDone' });
      if (out.entryPlanned) this.cb.onEvent({ type: 'autopilotEntryPlanned', ...out.entryPlanned });
      if (out.entryDone) this.cb.onEvent({ type: 'autopilotEntryDone' });
      if (s.pinnedWaypoint && out.routeIndex !== this.lastRouteIndex) {
        this.lastRouteIndex = out.routeIndex;
        this.cb.onEvent({ type: 'autopilotRouteIndex', index: out.routeIndex });
      }
      if (out.arrived) {
        // Arrived: the board is brought to a standstill and stays there (throttle
        // lever back to 0 %, cruise control off) until the rider gives an order.
        this.holdBrake = true;
        this.lever = 0;
        this.leverLocked = false;
        this.autopilot.reset();
        this.cb.onEvent({ type: 'arrived' });
      } else if (out.disengage) {
        this.autopilot.reset();
        this.cb.onEvent({ type: 'autopilotOff', reason: out.disengage });
      }
    } else {
      if (this.mounted && !this.ragdoll && fwdSpeed > 2) this.pilotRide.mishap('takeover');
      this.pilotRide.release(Boolean(s.isAutopilotOn));
      if (this.lastApStatus) {
        this.lastApStatus = '';
        this.autopilot.reset();
      }
      this.apBlocked = false;
      this.apSensors = [-1, -1, -1, -1];
      if (this.holdBrake) {
        // After an autopilot arrival: brake to 0 km/h and stay stopped until the
        // rider takes over (keys, or the throttle lever moved off 0 %).
        if (keyFwd || keyBack || this.lever !== 0 || !this.mounted) this.holdBrake = false;
        else control.brake = 1;
      }
      if (this.holdBrake) control.throttle = 0;
      else if (keyFwd) {
        control.throttle = 1;
      } else if (keyBack) {
        if (fwdSpeed > 0.6) control.brake = 1;
        else control.throttle = -1;
        if (s.isCruiseControlOn) this.cb.onEvent({ type: 'cruiseOff' });
      } else if (s.isCruiseControlOn) {
        // Precise cruise: feed-forward throttle that holds the set speed on this
        // board + PI correction; gentle braking only when clearly too fast.
        const target = Math.min(maxSpeed, (s.cruiseSpeedKmh ?? 25) / 3.6);
        const diff = target - fwdSpeed;
        if (diff < -0.4) {
          control.brake = Math.min(1, (-diff - 0.2) * 0.6);
          this.cruiseI = 0;
        } else {
          // integral only near the set speed (no wind-up while accelerating)
          if (Math.abs(diff) < 1) this.cruiseI = Math.max(-1, Math.min(1, this.cruiseI + diff * dt));
          const th = holdThrottle(target, params.accel, params.maxSpeed) + diff * 0.9 + this.cruiseI * 0.35;
          // Below the smallest throttle the board coasts, which brings a slight
          // overshoot back down quickly (a trickle of throttle would hold it)
          control.throttle = th < 0.012 ? 0 : Math.min(1, th);
        }
        // Adaptive cruise control radar (boards with ACC)
        if ((board.accTier ?? 'none') !== 'none') {
          const fx = Math.sin(this.phys.heading), fz = Math.cos(this.phys.heading);
          const range = board.accTier === 'advanced' ? 40 : 25;
          const d = Math.min(
            this.traffic.distanceAhead(this.phys.x, this.phys.z, fx, fz, range, 1.8),
            this.collisions.raycast(this.phys.x, this.phys.z, fx, fz, Math.min(range, 20), 0.6, this.phys.y + 0.3),
          );
          if (d < range) {
            // Gap from the safety distance the rider sets (↑ / ↓): 4 m at the default 20 m
            const allowed = Math.sqrt(2 * 5 * Math.max(0, d - 4 * ((s.autopilotSafetyDistance ?? 20) / 20)));
            if (fwdSpeed > allowed) {
              control.throttle = 0;
              control.brake = Math.min(1, (fwdSpeed - allowed) * 0.4);
            }
          }
        }
      } else if (this.lever !== 0) {
        control.throttle = this.lever / 100;
      }
    }
    // Lane keeping (J, every board): the rider sets the speed, the board steers
    // itself to stay in its lane (turning at junctions on request) and slows
    // down behind whoever is ahead like an adaptive cruise control; steering
    // by hand overrides it.
    if (this.mounted && !this.ragdoll && powered && s.isLaneKeepOn && !s.isAutopilotOn) {
      const px = this.phys.x, pz = this.phys.z;
      let movers: ReturnType<GameEngine['nearbyMovers']> | null = null;
      const lk = this.laneKeeper.update({ x: px, z: pz, heading: this.phys.heading }, fwdSpeed, keySteer !== 0 || feetSteer !== 0 || Math.abs(touchSteer) > 0.05, dt,
        () => (movers ??= this.nearbyMovers(px, pz)), params.steerRate,
        () => this.walkersNear(px, pz, 60),
        followGapFor(s.autopilotSafetyDistance ?? 20));
      if (lk.steer !== null) {
        control.steer = lk.steer;
        control.feetActive = true;
      }
      if (lk.maxSpeed < Infinity && fwdSpeed > -0.2) {
        const lim = lk.maxSpeed;
        if (fwdSpeed > lim + 0.15 || lim < 0.3) {
          // Too fast for the gap / the curve: off the throttle and brake, held still behind a stopped one
          control.throttle = 0;
          control.brake = Math.max(control.brake, lim < 0.3 ? 1 : Math.min(1, (fwdSpeed - lim) * 0.6 + 0.1));
        } else if (control.throttle > 0) {
          control.throttle = Math.min(control.throttle, Math.max(0, holdThrottle(lim, params.accel, params.maxSpeed) + (lim - fwdSpeed) * 0.5));
        }
      }
      this.lkStatus = lk.status;
      this.lkLane = lk.lane ?? '';
      this.lkTurn = lk.turn ?? '';
    } else if (this.lkStatus) {
      this.laneKeeper.reset();
      this.lkStatus = '';
      this.lkLane = '';
      this.lkTurn = '';
    }
    // Blind spots for the rider without the autopilot (city and highway: the lights in the mirrors)
    if (!(this.mounted && !this.ragdoll && s.isAutopilotOn)) {
      this.blindWaitSide = 0;
      if (this.mounted && !this.ragdoll && powered && fwdSpeed > 1.5) {
        const px = this.phys.x, pz = this.phys.z;
        const b = senseBlindSpots({ x: px, z: pz, heading: this.phys.heading, vehicles: () => this.nearbyMovers(px, pz) }, fwdSpeed);
        this.blindSpots = [b.left.near || b.left.closing ? 1 : 0, b.right.near || b.right.closing ? 1 : 0];
      } else this.blindSpots = [0, 0];
    }
    // Regenerative braking (Q): lifting off (throttle at 0 %) slows the board
    // like an engine brake, and every braking gives energy back (see below)
    const regenOn = Boolean(s.isRegenOn) && this.mounted && !this.ragdoll && powered && !indestructible;
    this.regenFlash = Math.max(0, this.regenFlash - dt);
    // (not under the autopilot: it plans its own gentle braking, which still gives energy back)
    const apDriving = this.mounted && !this.ragdoll && Boolean(s.isAutopilotOn);
    if (regenOn && !apDriving && fwdSpeed > 1 && Math.abs(control.throttle) <= 0.001 && !this.holdBrake) {
      const decel = Math.min(3.8, 1.3 + 0.05 * fwdSpeed); // (firmer the faster: a real engine brake, down to a gentle stop)
      control.brake = Math.max(control.brake, decel / Math.max(1, params.brakeDecel));
    } else if (regenOn && !apDriving && onePedal && fwdSpeed > -0.3 && Math.abs(control.throttle) <= 0.001 && !this.holdBrake) {
      // Wheel let go, almost stopped: the board comes to a standstill and stays there
      control.brake = 1;
    }
    control.jump = this.pendingJump && this.mounted && !this.ragdoll;
    if (tc && this.mounted) control.brake = Math.max(control.brake, tc.brake);
    // TENZA E-SKATE: the remote drives it. Forwards on the wheel (the throttle)
    // pulls only once the board is ready and the remote linked (else it
    // brakes gently on its own); backwards on it brakes, progressively; the
    // direction button chooses forwards or backwards (no reverse otherwise).
    if (isSkate && this.mounted && !this.ragdoll) {
      const on = this.skPower.phase === 'on';
      const fwdIn = Math.max(0, control.throttle);
      const brakeIn = Math.max(control.brake, Math.max(0, -control.throttle));
      const d = skateDrive(on ? fwdIn : 0, on ? this.skLink.link : 'disconnected', this.skDir);
      const want = Math.max(brakeIn, d.failsafe && Math.abs(fwdSpeed) > 0.2 ? d.brake : 0);
      // (the brake comes on progressively, lets go quickly)
      this.skBrake += (want - this.skBrake) * Math.min(1, dt * (want > this.skBrake ? 3.2 : 9));
      control.throttle = d.throttle;
      control.brake = this.skBrake < 0.01 ? 0 : this.skBrake;
    } else this.skBrake = 0;

    // The police: too slow for the motorway; pulled over, the board stops by itself (engine/PoliceFilm)
    this.paceOnHighway(isSkate ? SKATE_MODES.sport.kmh : stats.totalMaxSpeed, limp || !powered || scraping || parts.levitation <= 0);
    if (this.film.safe && this.mounted && !this.ragdoll) {
      if (this.police.check) {
        this.lever = 0;
        this.leverLocked = false;
        if (s.isAutopilotOn) control.throttle = 0;
      }
      const { x, z, heading } = this.phys;
      this.film.drive(control, { x, z, heading, v: Math.max(0, fwdSpeed), steerRate: params.steerRate, brakeDecel: params.brakeDecel }, () => this.blindSpots[1] === 0);
    }

    if (this.film.safe) this.recorder?.player(null);
    else if (this.recorder) this.recordRide(this.recorder, s, params, control, powered && !limp && !isSkate);

    // --- Simulation ------------------------------------------------------------------------
    const prevX = this.phys.x, prevZ = this.phys.z, fallingAt = -this.phys.vy;
    this.phys.wade = this.mounted ? 0 : Math.max(this.ground.under.depth(this.phys.x, this.phys.z) / 0.6, this.cam.indoor ? 0 : this.ground.snowAt(this.phys.x, this.phys.z, this.groundState()) / 0.55);
    this.phys.slick = this.mounted && !this.ragdoll ? 0 : this.iceUnder;
    let impact = 0;
    let impactTag = '';
    if (this.ragdoll) {
      this.phys.stepSliding(dt);
      this.ragdollT += dt;
      if (this.ragdollT > this.recoverDelay && !this.dead) {
        this.recovering = Math.min(1, this.recovering + dt / 1.1);
        if (this.recovering >= 1) {
          this.ragdoll = false;
          this.recovering = 0;
          this.phys.balance = 0;
          this.phys.balanceVel = 0;
          this.phys.unstick();
          this.cb.onEvent({ type: 'recovered' });
        }
      }
    } else if (this.mounted) {
      const poweredEff = powered;
      // What moves is hit all along the way, not only where the frame ends (slow devices)
      const hit = this.moverHit;
      hit.v = 0;
      hit.tag = '';
      const ev = this.phys.stepMounted(dt, control, params, poweredEff, this.hitMovers);
      if (ev.jumped) {
        audioEngine.playJump();
        this.cb.onEvent({ type: 'jump' });
      }
      impact = ev.impactSpeed;
      impactTag = ev.impactTag ?? '';
      if (hit.v > impact) {
        impact = hit.v;
        impactTag = hit.tag;
      }
      if (ev.landingSpeed > 6) {
        audioEngine.playLanding(Math.min(1, ev.landingSpeed / 16));
        this.cam.addShake(Math.min(0.8, ev.landingSpeed / 20));
        this.phys.kickBalance((Math.random() < 0.5 ? -1 : 1) * (ev.landingSpeed - 6) * 0.35);
      }
      if (ev.stepHit) this.cam.addShake(0.08);

      let fell: null | 'balance' | 'impact' | 'landing' = ev.fell ? 'balance' : null;
      if (!params.fallImmune && ev.landingSpeed > 15) fell = 'landing';
      if (this.film.safe) {
        // (a film: nobody falls, nor is hurt)
        fell = null;
        impact = 0;
        this.phys.balance = this.phys.balanceVel = 0;
      }
      if (impact > 2.5) this.handleImpact(impact, impactTag, params, s, (reason) => { fell = reason; });
      if (fell) this.startFall(fell, impact * 3.6, mods.recoveryTimeMult);
    } else {
      // Walking: relative to where the camera looks (its direction, not where it
      // stands: in first person it is at the eyes, a little in front)
      this.camera.getWorldDirection(tmpV);
      const camYaw = Math.atan2(tmpV.x, tmpV.z);
      const f = Math.max(-1, Math.min(1, (inp.forward ? 1 : 0) - (inp.back ? 1 : 0) + (tc ? tc.walkY : 0) + (pc ? pc.walkY : 0)));
      const r = Math.max(-1, Math.min(1, (inp.right ? 1 : 0) - (inp.left ? 1 : 0) + (tc ? tc.walkX : 0) + (pc ? pc.walkX : 0)));
      const fx = Math.sin(camYaw), fz = Math.cos(camYaw);
      const rx = -Math.cos(camYaw), rz = Math.sin(camYaw);
      // (turning round a board on display: the rider stays where they are)
      const k = this.cam.present || stopped || this.police.check ? 0 : 1;
      const ride = this.metro.carry(this.phys);
      if (ride) this.cam.shift(ride);
      if (this.metro.inside) this.metroVisuals.setDoors(this.metro.clock, this.phys.x, this.metro.gateOpen);
      const w = this.phys.stepWalking(dt, (fx * f + rx * r) * k, (fz * f + rz * r) * k, inp.boost || Boolean(pc?.run), this.pendingJump && k > 0);
      if (stopped && officer?.rider && officer.state !== 'stop') {
        // (held: turned round, then the handcuffs)
        [this.phys.x, this.phys.z, this.phys.heading] = [officer.rider.x, officer.rider.z, officer.rider.heading];
        this.phys.vx = this.phys.vz = 0;
      }
      this.peds.collidePlayer(this.phys, false);
      // (cars are solid on foot too: walked round, not through)
      const car = this.traffic.collidePlayer(this.phys, 0.35);
      if (car.impactSpeed > 2.5) audioEngine.playImpact(Math.min(0.6, car.impactSpeed / 14));
      if (mp.collisionsOn && this.rides.length) this.collidePlayers(false);
      this.metro.hold(this.phys);
      if (this.metro.gates(this.phys)) this.cb.onEvent({ type: 'metroFare' });
      this.walkPhase += dt;
      if (w.walking) audioEngine.playFootstepOnPavement(this.phys.x, this.phys.y, this.phys.z, this.camera.position.x, this.camera.position.y, this.camera.position.z, w.speed);
    }
    this.pendingJump = false;

    this.landed = fallingAt > 2 && this.phys.vy > -0.6 ? fallingAt : 0;

    // --- Energy, distance, wear, economy -----------------------------------------------------
    const moved = Math.hypot(this.phys.x - prevX, this.phys.z - prevZ);
    // The speed shown and kept is the hoverboard's only: on foot (or thrown off) it reads 0
    const speedKmh = this.mounted && !this.ragdoll ? this.phys.speed * 3.6 : 0;
    if (this.mounted && !this.ragdoll && moved < 50) {
      const km = moved / 1000;
      this.acc.dist += km;
      this.acc.maxSpeed = Math.max(this.acc.maxSpeed, speedKmh);
      if (powered && !indestructible) {
        // Motor effort: pushing forward, or reversing; braking with the lever costs nothing
        const push = control.throttle > 0 ? control.throttle : fwdSpeed < 0.5 ? -control.throttle : 0;
        const effort = push * (fwdSpeed < maxSpeed * 0.95 ? 1 : 0.6);
        const load = 0.55 + 0.6 * effort + (overdrive ? 1.2 : 0);
        const weatherDrain = s.weather === 'rain' ? 1.1 : s.weather === 'freezing' ? 1.18 : s.weather === 'blizzard' ? 1.2 : s.weather === 'snow' ? 1.12 : s.weather === 'fog' ? 1.03 : 1;
        const drain = km * load * mode.drainMult * mods.batteryDrainMult * mods.couplingLeakMult * weatherDrain + dt * 0.00008;
        this.acc.battery += drain;
        // What braking may give back: 60 % of the energy used (never more than
        // was spent, so braking cannot create energy), at most 8 % of the battery
        this.regenBank = Math.min(stats.totalMaxAutonomy * REGEN_BANK_MAX, this.regenBank + drain * REGEN_BANK_SHARE);
      }
      // Regenerative braking: the speed lost braking goes back into the battery
      // (a stop from the board's top speed gives back up to 3 % of it)
      if (regenOn && impact < 1) {
        const v0 = Math.max(0, fwdSpeed), v1 = Math.max(0, this.phys.forwardSpeed);
        if ((control.brake > 0 || control.throttle < -0.01) && v0 > v1 && v0 > 0.5) {
          const vmax = Math.max(1, maxSpeed);
          const raw = REGEN_SHARE * stats.totalMaxAutonomy * ((v0 * v0 - v1 * v1) / (vmax * vmax));
          const got = Math.min(this.regenBank, raw);
          if (got > 0) {
            this.regenBank -= got;
            this.acc.battery -= got;
            this.regenTotalKm += got;
            this.regenFlash = 0.5;
          }
        }
      }
      if (!indestructible && km > 0) {
        const q = Math.min(1, Math.max(0.15, Math.sqrt(30 / Math.max(30, board.autonomyKm))));
        const k = km * q * (overdrive ? 1.8 : 1) * (s.drivingMode === 'sport' ? 1.25 : 1);
        this.acc.wear.thruster += 0.5 * k;
        this.acc.wear.levitation += 0.35 * k;
        this.acc.wear.coupling += 0.6 * k;
      }
      // Paid every 10 m ridden, depending on speed (same rate per km as the
      // original 100 m rule: a tenth of it every 10 m).
      this.acc.moneyDist += km;
      while (this.acc.moneyDist >= 0.01) {
        this.acc.moneyDist -= 0.01;
        let reward = 0;
        if (speedKmh >= 5 && speedKmh < 20) reward = 1;
        else if (speedKmh >= 20 && speedKmh < 100) reward = Math.max(1, Math.floor(50 * ((speedKmh - 20) / 80)));
        else if (speedKmh >= 100) reward = Math.min(100, Math.floor(50 + 50 * ((speedKmh - 100) / 100)));
        if (overdrive) reward *= 1.25;
        this.acc.money += (reward * 0.4) / 10;
      }
    } else if (!this.mounted && powered && !indestructible) {
      this.acc.battery += dt * 0.00003; // standby
    }
    this.acc.play += dt;
    if (limp && !this.batteryEmptyNotified && this.mounted) {
      this.batteryEmptyNotified = true;
      this.cb.onEvent({ type: 'batteryEmpty' });
    }
    if (!limp) this.batteryEmptyNotified = false;

    // --- World systems ----------------------------------------------------------------------
    const player = { x: this.phys.x, z: this.phys.z, y: this.phys.y, heading: this.phys.heading, speed: this.phys.speed, mounted: this.mounted };
    this.traffic.hornsEnabled = s.settings?.carHorns !== false;
    this.traffic.hour = this.hour;
    this.traffic.setSnow(this.env.snowFactor, this.env.roadSnow, this.env.roadDeep);
    this.traffic.setRain(this.env.rainStrength * (1 - this.env.freezeFactor), this.env.ground.water, this.env.ground.slush);
    this.traffic.setIce(this.env.roadIce.ice, this.env.glaze);
    // (the vehicles' wipers, and what falls on their glass)
    windscreens.update(dt, { rain: this.env.rainStrength, snow: this.env.snowFactor, blizzard: this.env.blizzardFactor });
    setGlassDetail(this.qualityMode !== 'mobile' && this.qualityMode !== 'light');
    // Snowplows: out during a blizzard (three), and after the snow while it lies deep on the roads (two);
    // they clear the roads and the sidewalks as they go
    const env = this.env;
    this.traffic.plowsWanted = env.blizzardFactor > 0.3 && env.snowCover > 0.3 ? 3 : env.roadDeep > 0.25 || (env.snowFactor < 0.3 && env.roadSnow > 0.15) ? 2 : 0;
    const plows = this.traffic.plows();
    env.plowsAtWork = plows.length;
    this.plowFleet.update(plows, this.time, env.roadSnow);
    // (the depot's yard: the snowplows not out on the roads wait there)
    const nearDepot = Math.hypot(this.phys.x - PLOW_DEPOT.x, this.phys.z - PLOW_DEPOT.z) < 500;
    this.plowFleet.setParked(nearDepot ? Math.max(0, 3 - plows.length) : 0);
    this.updateTracks(dt, s);
    // The police: what it sees, the stars, its cars after the rider (moved here, drawn by the traffic)
    this.police.enabled = s.settings?.police !== false;
    this.police.update(dt, this.policeRider(s));
    this.traffic.patrolDue = this.police.patrolDue;
    this.film.update(dt, { x: this.phys.x, z: this.phys.z, speed: Math.abs(this.phys.forwardSpeed), on: s.settings?.policeFilms !== false && this.mounted && !this.ragdoll && !this.filmShot, alone: mp.getSnapshot().status !== 'online' });
    // (time is up: the officer has them get off)
    if (this.police.check?.helpOff && this.mounted && this.time - this.helpedAt > 1) {
      this.helpedAt = this.time;
      this.cb.onEvent({ type: 'stopped' });
    }
    const filmed = this.film.kind;
    if (filmed !== this.lastFilm) {
      this.lastFilm = filmed;
      if (filmed === 'check') this.input.releaseCursor();
      this.cb.onEvent({ type: 'film', kind: filmed });
    }
    this.policeVisuals.flash(this.police.flash);
    if (this.police.stars > 0 || this.police.check) this.officerModel.preload(this.qualityMode === 'high' || this.qualityMode === 'ultra');
    this.officerModel.update(dt, this.police.officer);
    this.watchArrest(dt);
    for (const k of this.police.drainCrashes()) {
      const d = Math.hypot(k.x - this.camera.position.x, k.z - this.camera.position.z);
      if (d > 90) continue;
      audioEngine.playCarCrash(Math.min(1, k.v / 14) * Math.min(1, 9 / Math.max(5, d)));
      this.fireFx.sparks(k.x, k.y + 0.5, k.z, Math.min(12, 3 + Math.round(k.v)));
    }
    for (const event of this.police.drain()) {
      if (event.type === 'offence' && event.offence === 'radar') audioEngine.playRadarFlash();
      this.cb.onEvent({ type: 'police', event });
    }
    const memory = this.police.memory, wantedKey = JSON.stringify(memory);
    if (wantedKey !== this.lastWanted) {
      this.lastWanted = wantedKey;
      this.cb.onEvent({ type: 'wanted', memory });
    }
    this.traffic.update(dt, this.signalTime, player);
    this.mountainRiders.snowFalling = this.env.snowFactor;
    this.mountainRiders.update(dt, this.time, player, (s.maxNpcTraffic ?? 18) > 0);
    for (const h of this.traffic.drainHonks()) {
      // Pan relative to the camera so the horn comes from where the car is on screen.
      this.camera.getWorldDirection(tmpV);
      const rx = -tmpV.z, rz = tmpV.x; // camera right on the ground plane
      const dx = h.x - this.camera.position.x, dz = h.z - this.camera.position.z;
      const dist = Math.hypot(dx, dz);
      const rl = Math.hypot(rx, rz) || 1;
      const pan = dist > 0.5 ? Math.max(-1, Math.min(1, (dx * rx + dz * rz) / (dist * rl))) : 0;
      if (h.reason === 'siren') {
        audioEngine.playPoliceSiren(pan, Math.min(1.3, 12 / Math.max(4, dist)), POLICE_SIREN_SECONDS);
        continue;
      }
      audioEngine.playShortCarHorn(pan, Math.min(1.3, 10 / Math.max(4, dist)), h.type === 'van' || h.type === 'lorry' ? 'truck' : isMoto(h.type) ? 'moto' : h.reason === 'call' ? 'taxi' : 'car');
      if (h.reason !== 'call') this.cb.onEvent({ type: 'honk', reason: h.reason });
    }
    // The cars' own sounds (the player's recordings), from where each car is on screen
    {
      this.camera.getWorldDirection(tmpV);
      const cx = this.camera.position.x, cz = this.camera.position.z;
      const rx = -tmpV.z, rz = tmpV.x, rl = Math.hypot(rx, rz) || 1;
      const panOf = (x: number, z: number, d: number) => (d > 0.5 ? Math.max(-1, Math.min(1, ((x - cx) * rx + (z - cz) * rz) / (d * rl))) : 0);
      // the engine of the nearest car driving near the rider, higher the faster it goes
      const car = this.traffic.nearestMoving(cx, cz, 45);
      if (car) audioEngine.updateTrafficEngine(true, panOf(car.x, car.z, car.dist), Math.min(1.2, 9 / Math.max(4, car.dist)) * Math.min(1, 0.45 + car.speed / 18), 0.8 + Math.min(0.5, car.speed / 60));
      else audioEngine.updateTrafficEngine(false, 0, 0);
      // engines ticking over: right next to the cars parked in a rest area
      let idle: { x: number; z: number } | null = null, idleD = 13;
      if (zoneAt(this.phys.x, this.phys.z) === 'highway') {
        for (const c of restParkedCars()) {
          if (Math.abs(c.x - this.phys.x) > idleD || Math.abs(c.z - this.phys.z) > idleD) continue;
          const d = Math.hypot(c.x - this.phys.x, c.z - this.phys.z);
          if (d < idleD) { idle = c; idleD = d; }
        }
      }
      if (idle) audioEngine.updateIdleCars(true, panOf(idle.x, idle.z, Math.hypot(idle.x - cx, idle.z - cz)), Math.min(1, 3.5 / Math.max(2.5, idleD)));
      else audioEngine.updateIdleCars(false, 0, 0);
      // a car and the rider rushing past each other: the swoosh
      const pass = this.mounted ? this.traffic.passingBy(this.phys.x, this.phys.z, this.phys.vx, this.phys.vz) : null;
      if (pass && this.time - this.lastPass > 0.7) {
        this.lastPass = this.time;
        audioEngine.playCarPass(panOf(pass.x, pass.z, Math.hypot(pass.x - cx, pass.z - cz)), Math.min(1, 0.45 + (pass.rel - 16) / 30));
      }
    }
    // Cars pulling away near the rider: the engine revs (one at a time, the nearest)
    const starts = this.traffic.drainPullAways();
    if (starts.length && this.time - this.lastPullAway > 2.5) {
      let best = starts[0], bestD = Infinity;
      for (const p of starts) {
        const d = Math.hypot(p.x - this.camera.position.x, p.z - this.camera.position.z);
        if (d < bestD) { best = p; bestD = d; }
      }
      this.camera.getWorldDirection(tmpV);
      const rx = -tmpV.z, rz = tmpV.x;
      const dx = best.x - this.camera.position.x, dz = best.z - this.camera.position.z;
      const rl = Math.hypot(rx, rz) || 1;
      const pan = bestD > 0.5 ? Math.max(-1, Math.min(1, (dx * rx + dz * rz) / (bestD * rl))) : 0;
      if (bestD < 60) {
        audioEngine.playCarPullAway(pan, Math.min(1.2, 12 / Math.max(5, bestD)));
        this.lastPullAway = this.time;
      }
    }
    this.peds.setNight(this.env.nightFactor);
    this.updateLife(dt);
    this.peds.update(dt, this.signalTime, player);
    // The other players run into the NPCs too (they fall)
    if (this.rides.length) this.peds.collideOthers(this.rides.map((r) => ({ x: r.pose.x, y: r.pose.y, z: r.pose.z, heading: r.pose.h, speed: r.pose.sp, riding: r.p.m === 1 && r.p.rg === 0 })));
    const collected = this.orbs.update(dt, this.time, { x: this.phys.x, y: this.phys.y, z: this.phys.z });
    if (collected > 0) {
      audioEngine.playCollectibleSound();
      this.overdriveEnergy = Math.min(100, this.overdriveEnergy + 25 * collected);
      this.cb.onEvent({ type: 'collect', count: collected });
    }

    // Stations & interactions (in a TENZA Store: its workshop and charging corner, the points of the shop)
    const sf = this.stores.update(dt, this.time, { x: this.phys.x, z: this.phys.z, heading: this.phys.heading, mounted: this.mounted, ragdoll: this.ragdoll }, this.env.nightFactor, this.peds.getDoorWalkers());
    this.storeFrame = sf;
    this.syncStore(s);
    const insideId = sf.inside?.id ?? null;
    if (insideId !== this.lastInside) {
      this.lastInside = insideId;
      this.cb.onEvent({ type: 'storeInside', storeId: insideId });
    }
    let station: string | null = null;
    let stationIdx = -1;
    let stationDist = Infinity;
    ALL_CHARGERS.forEach((st, i) => {
      const d = Math.hypot(st.x - this.phys.x, st.z - this.phys.z);
      if (d < chargerRadius(st) && d < stationDist) {
        stationDist = d;
        station = st.id;
        stationIdx = i;
      }
    });
    if (sf.inside && sf.zone) station = sf.zone === 'workshop' ? sf.inside.id : storeChargerId(sf.inside);
    // (at home, by the garage's charging point: where the homes had the rider the frame before)
    if (!station && this.homes.atCharger) station = HOME_CHARGER.id;
    if (station !== this.lastStation) {
      this.lastStation = station;
      this.cb.onEvent({ type: 'stationZone', stationId: station });
    }
    // the homes of the Quartier des Cèdres: the one the rider is at (the boards not ridden wait in its garage)
    // (the boards out are not on the racks)
    // (online: the other players' homes, their door, their TV; mine locked or not)
    this.homes.locked = homeShare.locked;
    this.homes.hosted = mp.remoteHomes().map((h) => ({ id: h.id, name: h.name, locked: h.locked, tv: h.tv !== null }));
    this.homes.update(dt, this.phys.x, this.phys.y, this.phys.z, () => s.ownedHoverboardIds.filter((id) => id !== s.equippedHoverboardId && !(s.boardsOut ?? []).some((b) => b.id === id)).map((id) => ({ id, custom: s.boardCustomizations?.[id] ?? null })), this.mounted || this.ragdoll || this.summon ? undefined : this.distanceToBoard());
    {
      // (the phone: my garage opened or shut from afar, at home)
      const order = homeShare.takeGarageOrder();
      if (order !== null) this.homes.setGarage(order);
      const mine = this.homes.access === 'owner' && this.homes.home !== null;
      homeShare.setMine(mine, mine && this.homes.garageOpen);
    }
    {
      const host = this.homes.host, code = host ? mp.remoteHomes().find((h) => h.id === host.id)?.code ?? '' : '';
      homeShare.setHere(host && this.homes.home?.id === host.id ? { id: host.id, code, name: host.name, locked: host.locked, tv: host.tv } : null);
    }
    // (a visit over: the visitor is shown out, before the front door, facing the street)
    if (this.homes.showOut && this.homes.home) {
      const h = this.homes.home, p = planOf(h), f = FACING_DIR[h.facing];
      const out = homeToLocal(h, p.pathX, p.doorZ + 3);
      // (one's board left inside comes out too; one left outside stays where it is)
      const board = { ...this.parked }, b = localToHome(h, board.x - RES.x, board.z - RES.z);
      const keep = !this.mounted && !inRect(p.garage, b.x, b.z) && !inRect(p.living, b.x, b.z);
      this.teleport(RES.x + out.x, RES.z + out.z, Math.atan2(f.x, f.z));
      if (keep) this.parked = board;
      this.homes.showOut = false;
      this.cb.onEvent({ type: 'homeVisitOver', address: h.address });
    }
    let interaction: Interaction | null = null;
    const outNear = this.mounted ? null : this.outBoards.nearest(this.phys.x, this.phys.z, 2.2);
    const npc = sf.inside ? null : this.peds.nearestStoryNpc(this.phys.x, this.phys.z, 6);
    const metroAt = this.ragdoll || this.dead || this.summon ? -1 : metroEntranceAt(this.phys.x, this.phys.z);
    if (inMetro(this.phys.x, this.phys.z)) {
      // (underground: the stairs only, the board is not there)
      if (this.metroBoard) this.parked = metroFront(metroStation(metroCellAt(this.phys.x)));
      if (!this.ragdoll && !this.dead && atMetroStairs(this.phys.x, this.phys.z)) interaction = { kind: 'metro', id: 'up', label: metroStation(metroCellAt(this.phys.x)).name };
    } else if (metroAt >= 0 && Math.abs(this.phys.forwardSpeed) < 3) interaction = { kind: 'metro', id: 'down', label: METRO_STATIONS[metroAt].name };
    else if (sf.inside) {
      // inside: the shop's points only (the board waits outside)
      if (sf.point) interaction = { kind: 'store', id: sf.point.id, label: sf.inside.name };
    } else if (npc) interaction = { kind: 'npc', id: npc.npc.id, label: npc.npc.name };
    else if (station && stationIdx >= 0) interaction = { kind: 'station', id: station, label: ALL_CHARGERS[stationIdx].name };
    else if (!this.ragdoll && !this.dead && Math.abs(this.phys.forwardSpeed) < 3 && ydeStoreAt(this.phys.x, this.phys.z)) interaction = { kind: 'store', id: 'boutique', label: ydeStoreAt(this.phys.x, this.phys.z)!.name };
    else if (!this.ragdoll && Math.abs(this.phys.forwardSpeed) < 2 && washStationAt(this.phys.x, this.phys.z)) {
      // at a wash station's bay: wash the board (on it, or on foot with the board beside)
      const w = washStationAt(this.phys.x, this.phys.z)!;
      interaction = { kind: 'wash', id: w.id, label: this.washing ? 'washing' : w.name };
    }
    else if (this.mounted && sf.front && !this.ragdoll && Math.abs(this.phys.forwardSpeed) < 3) interaction = { kind: 'store', id: 'park', label: sf.front.name };
    else if (this.mounted && !this.ragdoll && Math.abs(this.phys.forwardSpeed) < 3 && this.lotBayFor(this.phys.x, this.phys.z)) interaction = { kind: 'store', id: 'lot', label: lotAt(this.phys.x, this.phys.z)?.name ?? '' };
    else if (!this.ragdoll && Math.abs(this.phys.forwardSpeed) < 2 && nearSummitStand(this.phys.x, this.phys.z)) interaction = { kind: 'nyStand', label: 'TENZA NEW YEAR 2027' };
    else if (!this.ragdoll && !this.dead && this.homes.chargerNow && Math.abs(this.phys.forwardSpeed) < 2) interaction = { kind: 'station', id: HOME_CHARGER.id, label: HOME_CHARGER.name };
    else if (!this.ragdoll && this.homes.prompt) interaction = { kind: 'home', id: this.homes.prompt, label: this.homes.rackBoard ? getHoverboard(this.homes.rackBoard.id).name : this.homes.home?.address ?? '' };
    // (on foot at Hôpital TENZA's doors: the desk, the injuries cared for)
    else if (!this.mounted && !this.ragdoll && !this.dead && (this.world === 'tenza' ? atHospitalDesk(this.phys.x, this.phys.z) : townHospitalAt(this.world, this.phys.x, this.phys.z))) interaction = { kind: 'hospital', label: 'desk' };
    // (at a police station's doors, with a fine to pay: pay it there, for less)
    else if (!this.ragdoll && !this.dead && this.police.wanted.fine > 0 && Math.abs(this.phys.forwardSpeed) < 2 && policeStationAt(this.phys.x, this.phys.z)) interaction = { kind: 'police', label: policeStationAt(this.phys.x, this.phys.z)!.name };
    // (by a board out, nearer than one's own: take it, the one ridden till now stays there)
    else if (!this.mounted && !this.ragdoll && !this.dead && !this.summon && outNear && outNear.d < this.distanceToBoard()) interaction = { kind: 'board', id: `out:${outNear.id}`, label: getHoverboard(outNear.id).name };
    // (one's own board within reach, stuck in the ice: break it first)
    else if (!this.ragdoll && !this.dead && this.boardFrozen && !this.summon && this.distanceToBoard() < 3.5) interaction = { kind: 'ice', label: String(blowsLeft(this.boardIce)) };
    else if (!this.mounted) interaction = { kind: 'board', label: this.summon ? 'arriving' : this.distanceToBoard() < 3.5 ? 'mount' : 'summon' };
    // (at the doors of an airport: the flights)
    if (!this.ragdoll && !this.dead && (!interaction || interaction.kind === 'board') && Math.abs(this.phys.forwardSpeed) < 3) {
      const air = airportAt(this.phys.x, this.phys.z);
      if (air) interaction = { kind: 'airport', id: air.id, label: air.name };
    }
    if (this.arrested || this.police.check || this.flight) interaction = null;
    this.homePromptNow = interaction?.kind === 'home';
    // (touch: a tap in the middle interacts, also to step off a stopped board)
    this.interactNow = interaction !== null || (this.mounted && !this.ragdoll && Math.abs(this.phys.forwardSpeed) < 0.8);
    const key = interaction ? `${interaction.kind}:${interaction.id ?? ''}:${interaction.label}` : '';
    if (key !== this.lastInteractionKey) {
      this.lastInteractionKey = key;
      this.cb.onEvent({ type: 'interaction', interaction });
    }

    // --- Visuals -----------------------------------------------------------------------------
    const style = getBoardBodyStyle(s.equippedHoverboardId);
    this.ledColor.set(custom.customLedColor || board.ledColor);
    const speedRatio = Math.min(1.5, this.phys.speed / Math.max(1, maxSpeed));
    this.model.root.position.set(this.phys.x, this.phys.y, this.phys.z);
    this.model.root.rotation.y = this.phys.heading;
    // (on their way up into the plane)
    const toPlane = this.flight?.walker() ?? null;
    if (toPlane) {
      this.model.root.position.set(toPlane.x, toPlane.y, toPlane.z);
      this.model.root.rotation.y = toPlane.heading;
    }
    const batteryRatio = stats.totalMaxAutonomy > 0 ? battery / stats.totalMaxAutonomy : 1;
    if (this.hop) {
      this.hop.t += dt / 0.4;
      if (this.hop.t >= 1 || this.ragdoll) this.hop = null;
    }
    // The phone in the hand (Settings › Phone in hand): out while the phone is
    // open, put away at once by a fall; a new notification makes its LED blink
    const phoneSet = phoneSettingsOf(s);
    const holding = this.phoneOpen && phoneSet.showInHand && this.cam.present === null;
    this.phonePose = phonePoseStep(this.phonePose, holding ? 1 : 0, dt, this.ragdoll);
    let notifId = 0;
    for (const n of s.notifications ?? []) if (n.id > notifId) notifId = n.id;
    if (notifId > this.lastNotifId) {
      if (this.lastNotifId >= 0) this.model.phoneNotify(this.time);
      this.lastNotifId = notifId;
    }
    if (holding || this.phonePose > 0 || s.phoneDocked) {
      const led = `#${this.ledColor.getHexString()}`;
      const minute = Math.floor(this.hour * 60);
      const key = `${minute}|${phoneSet.clock24h}|${s.language}|${led}|${JSON.stringify(phoneSet.wallpaperHome)}|${Math.round(batteryRatio * 20)}`;
      if (key !== this.phoneScreenKey) {
        this.phoneScreenKey = key;
        this.phoneScreen = {
          clock: phoneClock(this.hour, uses24h(s.language || 'fr', phoneSet.clock24h)),
          wall: screenWall(phoneSet.wallpaperHome, led), led, battery: Math.max(0, Math.min(1, batteryRatio)),
        };
      }
    }
    // (put on the board: the phone lies on the deck, its screen showing its own battery charging)
    if (s.phoneDocked) {
      const pct = phoneBatteryOf(s), charging = phoneCharging(s) && pct < 100;
      const key = `${this.phoneScreenKey}|${Math.round(pct)}|${charging}`;
      if (key !== this.dockScreenKey || !this.dockScreen) {
        this.dockScreenKey = key;
        this.dockScreen = { ...this.phoneScreen, battery: pct / 100, dock: { pct, charging } };
      }
    } else this.dockScreen = null;
    this.model.update({
      phone: this.phonePose, autopilot: Boolean(s.isAutopilotOn), phoneFrame: phoneSet.frame, phoneScreen: this.phoneScreen, dockedPhone: this.dockScreen,
      phoneCase: (s.equippedAccessoryIds || []).includes(PHONE_CASE_ID),
      look: s.characterLook,
      time: this.time, dt, mounted: this.mounted && !this.ragdoll, ragdoll: this.ragdoll, ragdollT: this.ragdollT, recovering: this.recovering,
      arrested: this.grabT > 0 ? { t: this.police.officer?.cuffT ?? 0, since: this.grabT } : null,
      powered: powered && (!limp || this.time % 1 < 0.5), boardId: s.equippedHoverboardId, ledColor: this.ledColor, animatedLed: Boolean(board.animatedLed),
      lowBattery: batteryRatio < 0.2 && !indestructible, overdrive, speed: fwdSpeed, speedRatio, steer: control.steer,
      pitch: this.phys.pitch, roll: this.phys.roll, boardY: 0, groundOffset: Math.max(0, this.phys.heightAboveGround), headlightOn: Boolean(s.isHeadlightOn),
      headlightLevel: custom.headlightLevel ?? 1, headlightColor: custom.headlightColor || '#ffffff',
      accessories: s.equippedAccessoryIds || [], walking: toPlane !== null || (!this.mounted && this.phys.speed > 0.3), walkSpeed: toPlane?.speed ?? this.phys.speed,
      decal: (custom.decalPattern || 'standard') as DecalPattern, isUltimate: Boolean(board.isUltimate),
      bodyColor: style[0], bodyMetal: style[1], bodyRough: style[2], airborne: this.phys.airborne, fallDir: this.fallDir, fallMode: this.fallMode, fallHard: this.fallHard,
      shiver: this.shiver, strike: this.time - this.struckAt, wobble: this.balanceRatio, parkedRoll: this.summonRoll || this.remoteSpeed,
      headlightRange: board.headlightRangeM ?? 10, darkness: this.env.nightFactor, hop: this.hop, battery: batteryRatio,
      glow: board.isUltimate ? 'cosmic_tachyon' : custom.thrusterGlow || 'standard',
      noelMotifs: s.noelMotifs, gear: custom.gear,
      sensors: !hasTenzaPilot(s) ? 'none' : this.pilotRide.status() === 'pilot' ? 'driving' : 'idle',
      skate: isSkate ? {
        leds: ledLevel(this.skPower), button: buttonLight(this.skPower, 0), ledsOn: skSet.ledsOn,
        brake: this.skBrake, bump: this.skBump, regular: skSet.stance === 'regular',
        remote: {
          on: skSet.remoteOn, speedKmh: Math.abs(fwdSpeed) * 3.6, battery: Math.max(0, Math.min(1, batteryRatio)), mode: skMode.label,
          link: this.skLink.link, bars: this.skTelemetry?.bars ?? 0, wheel: Math.max(-1, Math.min(1, control.throttle * this.skDir - control.brake)),
        },
      } : undefined,
    });
    this.grimeLayer.update(this.grime, String(s.equippedHoverboardId), this.model.board, this.time, this.boardIce > 0.12);
    this.model.setBoardGrime(this.grime.dirt, this.grime.snow, this.boardIce);
    // (the ground in the board's frame: right under it, floating or not)
    const boardAt = this.model.board.getWorldPosition(this.fanPos);
    this.iceShell.update(this.boardIce, this.grimeLayer.outline, this.mounted ? this.grimeLayer.box.min.y - 0.1 : getGroundHeight(boardAt.x, boardAt.z, this.phys.y + 0.5) - boardAt.y);
    this.iceShell.fly(dt, getGroundHeight(this.parked.x, this.parked.z, this.phys.y + 0.5));
    this.model.setFirstPerson(this.cam.firstPerson && !this.ragdoll && !this.cam.cine);
    // (turning round a board in a store: the rider steps out of the picture)
    this.model.root.visible = this.cam.present === null && !this.tvView && (!this.flight || toPlane !== null);
    // Multiplayer: my ride for the others (the service sends ~12 per second),
    // and the others of my world, smoothed
    this.lastRide = {
      x: this.phys.x, y: this.phys.y, z: this.phys.z, h: this.phys.heading, sp: this.mounted ? fwdSpeed : this.phys.speed,
      b: s.equippedHoverboardId, led: `#${this.ledColor.getHexString()}`,
      dc: custom.decalPattern || 'standard',
      m: this.mounted ? 1 : 0, rg: this.ragdoll ? 1 : 0, pw: powered ? 1 : 0, hl: s.isHeadlightOn ? 1 : 0, od: overdrive ? 1 : 0,
      ult: board.isUltimate ? 1 : 0, st: control.steer, pi: this.phys.pitch, ro: this.phys.roll,
      // the phone in my hand (the others see it too)
      ph: holding ? 1 : 0,
    };
    // My board while I am off it (parked, or flying back to me): the others see it where it is
    // (as placed in the world last frame: the rider's model puts it back beside them meanwhile)
    if (!this.mounted && this.boardWorld) this.lastRide.bd = [...this.boardWorld];
    // The music out of my board, for the players around (tracks they have too)
    const music = powered ? hoverboardAudioPlayer.sharedNowPlaying() : null;
    if (music && SHARED_TRACK_RE.test(music.id)) {
      this.lastRide.mu = music.id;
      this.lastRide.mt = music.time;
    }
    // My horn: ready to sound at once, heard on my board (it follows it) and by the others
    const myHorn = custom.horn || DEFAULT_HORN;
    if (myHorn !== this.preparedHorn) {
      this.preparedHorn = myHorn;
      hornPlayer.prepare('me', myHorn);
    }
    hornPlayer.follow('me', this.phys);
    // (sent from the start: the others count my honks from there, the first one included)
    this.lastRide.hk = this.hornCount ? this.hornId : myHorn;
    this.lastRide.hn = this.hornCount;
    this.lastRide.hh = this.hornHeld ? 1 : 0;
    // My rider's looks (the others draw it)
    if (s.characterLook && !isDefaultLook(s.characterLook)) this.lastRide.lk = encodeLook(s.characterLook);
    // The objects screwed on my board
    if (custom.gear) this.lastRide.gr = custom.gear;
    // My SUPPORTER badge, unless hidden
    if (showsSupporterBadge(s)) this.lastRide.sb = 1;
    // The police after me: my stars, and its cars (hosting, they go with the traffic)
    if (this.police.stars > 0) this.lastRide.wl = this.police.stars;
    if (this.worldRole === 'follower') Object.assign(this.lastRide, this.traffic.exportChase());
    if (this.police.officer) this.lastRide.of = this.police.officer.shared;
    mp.publishRide(this.lastRide);
    this.remote.update(this.rides, this.time, dt, this.env.nightFactor, this.phys, this.camera.position);
    // The boards out (systems/BoardsOut) and the TENZA app's remote
    if (s.boardsOut !== this.outSeen.list || s.boardCustomizations !== this.outSeen.customs) {
      this.outSeen = { list: s.boardsOut, customs: s.boardCustomizations };
      this.outBoards.sync(s.boardsOut ?? [], s.boardCustomizations);
    }
    this.updateRemote(dt);
    this.outBoards.update(dt, this.time, this.phys.x, this.phys.z, (id) => this.outPowered(id));
    // Parked board stays where the rider stepped off.
    if (!this.mounted && !this.ragdoll) {
      if (!this.boardDetached) {
        this.model.root.remove(this.model.board);
        this.scene.add(this.model.board);
        this.boardDetached = true;
      }
      const gy = getGroundHeight(this.parked.x, this.parked.z);
      // (a board on wheels stands on them)
      const hover = params.wheeled || scraping ? params.hoverHeight : powered ? Math.max(0.05, ratedHover * 0.6) + Math.sin(this.time * 2) * 0.02 : 0.06;
      if (!this.updateSummon(dt, hover) && !this.summon) {
        this.model.board.position.set(this.parked.x, gy + hover, this.parked.z);
        this.model.board.rotation.set(0, this.parked.heading, 0);
        this.model.board.scale.setScalar(1);
      }
      const b = this.model.board;
      this.boardWorld = [b.position.x, b.position.y, b.position.z, b.rotation.y, b.scale.x];
    } else if (this.boardDetached) {
      // Back under the rider: drop the parked world yaw, the root carries the heading.
      this.scene.remove(this.model.board);
      this.model.root.add(this.model.board);
      this.model.board.rotation.set(0, 0, 0);
      this.model.board.scale.setScalar(1);
      this.boardDetached = false;
      this.boardWorld = null;
    }
    this.updateFire(dt, s, health, powered);
    // Trail fades out after the landing
    this.trailAge = this.summon ? 0 : this.trailAge + dt;
    this.summonTrail.visible = this.trailAge < 0.6;
    const trailMat = this.summonTrail.material as THREE.PointsMaterial;
    trailMat.opacity = 0.9 * Math.max(0, 1 - this.trailAge / 0.6);
    trailMat.color.copy(this.ledColor);
    if (!this.summon) this.flashAt(0, 0, 0, 0);

    this.effects.update(dt, {
      x: this.phys.x, y: this.phys.y, z: this.phys.z, heading: this.phys.heading, speed: this.phys.speed, speedRatio: Math.min(1, speedRatio),
      // (a board on wheels has no thrusters: no particle trail nor neon ribbon)
      riding: this.mounted && !this.ragdoll && powered && !params.wheeled, boosting: overdrive, driveMode: s.drivingMode || 'standard',
      glow: board.isUltimate ? 'cosmic_tachyon' : custom.thrusterGlow || 'standard', wet, lowBattery: batteryRatio < 0.2, time: this.time,
      // TENZA VOLT-X: energy trail from 40 km/h, in the colour of its core
      // (TENZA NEW YEAR 2027: with the boost, a trail of gold and blue light)
      energy: board.id === VOLT_X_ID ? voltXTrail(this.phys.speed) : board.id === NY_ID && overdrive ? 1 : 0,
      energyColor: board.id === NY_ID ? this.nyTrail.setRGB(1, 0.76, 0.29).lerp(NY_BLUE, 0.5 + 0.5 * Math.sin(this.time * 3)) : this.model.coreGlow,
      supporterTrail: custom.thrusterGlow === 'supporter_trail',
    });

    this.fireworks.update(dt);
    for (const v of Object.values(this.airports)) {
      // (seen from afar, from the sky too)
      v.group.visible = v.a.world === this.world;
      if (v.group.visible) v.update(dt, this.env.nightFactor, this.flight !== null);
    }
    {
      const mode = s.settings?.outdoorXmas ?? 'auto';
      this.xmasOn = mode === 'on' || (mode === 'auto' && this.xmasSeason);
      this.xmas.update(this.time, this.xmasOn, this.env.nightFactor, this.camera.position, Math.min(this.quality.viewDistance, this.env.fog.far + 60));
    }
    const down = inMetro(this.phys.x, this.phys.z), room = down ? this.metro.cameraBox(this.phys.x) : null;
    this.cam.box = room;
    this.env.underground = down;
    const inShop = gasShopAt(this.phys.x, this.phys.z) !== null;
    this.cam.indoor = Boolean(sf.inside) || this.homes.ceiling !== null || inShop || down;
    this.cam.ceiling = room ? room.top : this.homes.ceiling !== null ? RES_KERB + this.homes.ceiling - 0.3 : inShop ? SIDEWALK_HEIGHT + GAS_ROOM.ceiling - 0.3 : null;
    // First person, phone out: the eyes go down to its screen (Settings › Phone in hand), up to the road when glancing
    // (in first person the eyes stay on it: the phone's interface is drawn on its screen)
    this.cam.phoneLook = phoneSet.fpHeadDown && phoneSet.showInHand ? phonePoseEase(this.phonePose) : 0;
    this.cam.phoneDist = this.model.fpPhoneDistance(this.camera.fov);
    const policeShot = this.film.camera(dt, this.phys, this.mounted, Math.abs(this.phys.forwardSpeed), this.camera.aspect);
    if (policeShot?.cut) {
      this.camera.fov = policeShot.fov;
      this.camera.updateProjectionMatrix();
    }
    // Mode tournage: the cinematic camera's shot (the rider keeps riding under it)
    if (this.filmShot && !s.isFilmMode) this.setFilmShot(null);
    if (this.filmShot && !freeCam) {
      this.filmT += dt;
      const g = (x: number, z: number) => this.cam.groundAt?.(x, z) ?? getGroundHeight(x, z);
      const p = shotPose(this.filmShot, this.filmT, { x: this.phys.x, y: this.phys.y, z: this.phys.z, heading: this.phys.heading, speed: this.phys.forwardSpeed }, this.filmMem, g);
      const c = this.cam.cine ?? { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: p.fov, smooth: p.smooth, cut: true };
      c.pos.set(p.pos.x, p.pos.y, p.pos.z);
      c.look.set(p.look.x, p.look.y, p.look.z);
      // (round the rider: in front of the buildings between them, as the chase camera)
      if (!WORLD_SHOTS.has(this.filmShot)) {
        const dx = c.pos.x - this.phys.x, dz = c.pos.z - this.phys.z, len = Math.hypot(dx, dz);
        if (len > 0.5 && c.pos.y < 60) {
          const hit = this.collisions.raycast(this.phys.x, this.phys.z, dx / len, dz / len, len, 0.35, c.pos.y * 0.6, 0.6);
          if (hit < len) {
            const k = Math.max(1.2, hit - 0.4) / len;
            c.pos.x = this.phys.x + dx * k;
            c.pos.z = this.phys.z + dz * k;
            c.pos.y += (1 - k) * 2;
          }
        }
      }
      c.fov = p.fov;
      c.smooth = p.smooth;
      if (this.filmCut) c.cut = true;
      this.filmCut = false;
      this.cam.cine = c;
    } else this.cam.cine = this.debugView ?? this.flightView() ?? policeShot ?? this.updateTvView();
    this.cam.update(dt, {
      x: this.phys.x, y: this.phys.y, z: this.phys.z, heading: this.phys.heading, speed: this.phys.speed, maxSpeed,
      boosting: overdrive, mounted: this.mounted, ragdoll: this.ragdoll,
    }, freeCam ? this.freeMove(tc, pc) : null);
    this.updateRush(dt, s, overdrive, freeCam);
    if (this.cam.firstPerson && !this.ragdoll && !this.cam.cine) this.model.placeFirstPerson(this.cam.fpEye, this.cam.fpYaw, this.cam.phoneDist);
    // First person, looking at the phone: where its screen is on the page
    let onScreen = false;
    if (this.cam.firstPerson && !this.ragdoll && this.phonePose > 0 && phoneSet.fpHeadDown && phoneSet.showInHand && !freeCam) {
      this.camera.updateMatrixWorld();
      onScreen = this.model.fpScreenRect(this.camera, this.container.clientWidth || 1, this.container.clientHeight || 1, this.fpRect);
      this.fpRect.alpha = phonePoseEase(this.phonePose);
    }
    if (onScreen) fpPhoneScreen.set(this.fpRect);
    else if (fpPhoneScreen.present) fpPhoneScreen.set(null);

    // The music plays out of the hoverboard (camera = listener), ~20 times a second
    if (this.time - this.lastMusicPos > 0.05) {
      this.lastMusicPos = this.time;
      const bp = this.boardDetached ? this.model.board.position : { x: this.phys.x, y: this.phys.y + 0.3, z: this.phys.z };
      this.camera.getWorldDirection(tmpV);
      hoverboardAudioPlayer.setBoardPosition(
        { x: bp.x, y: bp.y, z: bp.z },
        { x: this.camera.position.x, y: this.camera.position.y, z: this.camera.position.z, fx: tmpV.x, fy: tmpV.y, fz: tmpV.z },
      );
    }

    {
      // high up the mountain: the camera sees farther (down to the valley), the fog draws back
      const up = Math.max(0, this.camera.position.y - 40);
      // (from above a plane: clear down to the ground)
      this.env.extraView = this.flight ? up * 3 : Math.min(1400, up * 0.8);
      const far = Math.max(700, this.quality.viewDistance * 1.15) + Math.min(3200, up * 1.7);
      // (and the paint of a runway stays on it, from 1 km up)
      const near = this.flight && up > 60 ? 8 : 0.1;
      if (Math.abs(this.camera.far - far) > 40 || this.camera.near !== near) {
        this.camera.far = far;
        this.camera.near = near;
        this.camera.updateProjectionMatrix();
      }
    }
    // Snow lying on the ground and the roads (each material gets the layer once; thinner on the roads)
    {
      const [road, inter, walk] = this.city.groundMaterials;
      // (the mountain's snowy road: its own white, only the tracks are added)
      if (this.quality.trackMap > 0) addSnowLayer(this.mountain.snowRoad, 0, true, -1e4, true);
      addSnowLayer(road, 0.8, true); addSnowLayer(inter, 0.8, true); addSnowLayer(walk, 1, true); addSnowLayer(this.city.grassMaterial, 1);
      addSnowLayer(this.highway.surfaceMaterial, 0.8, true);
      for (const m of this.highway.landMaterials) addSnowLayer(m, 1);
      // (the mountain's land: its foot, round Les Érables, is green until the snow lies)
      for (const m of this.mountain.landMaterials) addSnowLayer(m, 1, false, -1e4, true);
      // (the roofs of the city's buildings, its cornices, its trees)
      for (const m of this.city.roofMaterials) addSnowLayer(m, 1);
      const [erGround, erRoad, erLawns] = this.erables.groundMaterials;
      if (erGround) addSnowLayer(erGround, 1);
      if (erRoad) addSnowLayer(erRoad, 0.8, true);
      // (the gardens, and the tops of what stands in them: roofs, walls' copings, hedges)
      if (erLawns) addSnowLayer(erLawns, 1);
      const [resGround, resRoad, resStands] = this.residential.groundMaterials;
      addSnowLayer(resGround, 1); addSnowLayer(resRoad, 0.8, true); addSnowLayer(resStands, 1);
      addSnowLayer(this.depotGround, 1);
    }
    this.env.sheltered = this.cam.indoor;
    this.env.skyboxMode = isSkyboxMode(s.skybox) ? s.skybox : 'auto';
    // (underground: the light of its lamps, at any hour)
    this.env.update(dt, this.time, down ? 12 : this.hour, s.weather, this.camera, tmpV.set(this.phys.x, this.phys.y, this.phys.z), {
      facadeMaterials: this.city.facadeMaterials,
      groundMaterials: [...this.city.groundMaterials, this.highway.surfaceMaterial],
      snowMaterials: [...this.highway.landMaterials, ...this.erables.groundMaterials, ...this.residential.groundMaterials, ...this.mountain.landMaterials],
      neonMaterial: this.city.neonMaterial,
      lampMaterials: [this.city.lampMaterial, this.highway.lampMaterial],
      lightPoolMaterial: this.city.lightPoolMaterial,
      beaconMaterial: this.city.beaconMaterial,
      railGlowMaterial: this.highway.railGlowMaterial,
    });
    this.ground.update(dt, this.groundRider(Boolean(board.wheelInches), hoverCm), this.groundState(), () => this.treads(), this.camera);
    animateStations(this.stations, this.time, stationIdx, Boolean(s.isCharging));
    {
      // the wash stations' spray: a car, a hoverboarder or the player washing there
      const washing = new Set([...this.traffic.washBusy(), ...this.mountainRiders.washBusy(), ...this.peds.washBusy()]);
      if (this.washing) washing.add(this.washing.id);
      this.mountain.animate(dt, this.time, washing);
      this.cityWashes.animate(this.time, washing);
      // the stand at the summit: its board turning, lit (only near it)
      const sd = Math.hypot(this.phys.x - NY_SUMMIT_STAND.x, this.phys.z - NY_SUMMIT_STAND.z);
      this.nyStand.group.visible = sd < 900;
      if (sd < 400) {
        this.nyStand.turn.rotation.y += dt * 0.6;
        const look = boardLook(NY_ID, null);
        this.nyStand.bm.update({
          time: this.time, dt, boardId: NY_ID, ...look, ledColor: this.nyStand.led, lowBattery: false, powered: true, mounted: false, ragdoll: false,
          speed: 0, speedRatio: 0, overdrive: false, headlightOn: false, groundOffset: NY_HEIGHT, yawRate: 0,
        });
      }
    }
    this.updateNavigation(s);
    this.updateSignals(dt);
    this.cull();
    // (underground, on every frame: the trains run)
    if (inMetro(this.phys.x, this.phys.z)) this.metroVisuals.update(this.phys.x, this.phys.z, 0, this.metro.clock, dt, this.metro.gateOpen);

    // Steam vents
    for (const pts of this.city.steam) {
      const a = (pts.geometry.attributes.position as THREE.BufferAttribute).array as Float32Array;
      for (let i = 1; i < a.length; i += 3) {
        a[i] += 1.6 * dt;
        if (a[i] > 5) a[i] = 0.1;
      }
      (pts.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    }

    // --- Audio ---------------------------------------------------------------------------------
    audioEngine.updateEngineSpatial(
      s.equippedHoverboardId, this.phys.x, this.phys.y, this.phys.z, this.camera.position.x, this.camera.position.y, this.camera.position.z,
      this.phys.speed * 3.6, Math.max(10, stats.totalMaxSpeed), this.mounted && powered && !limp, this.ragdoll, board.floatingHeightCm ?? 10,
    );
    // the fans under the board: their whir (louder close to the camera; silent while paused or when the board is off)
    {
      const bp = this.model.board.getWorldPosition(this.fanPos);
      const d = bp.distanceTo(this.camera.position);
      this.fanSide.copy(bp).sub(this.camera.position).normalize();
      const right = this.fanRight.set(1, 0, 0).applyQuaternion(this.camera.quaternion);
      audioEngine.updateFanWhir(this.paused || !powered || !this.model.root.visible ? 0 : this.model.fanSpeed, Math.min(1, 4 / Math.max(2, d)), this.fanSide.dot(right) * 0.7);
    }
    audioEngine.updateChargingSound(Boolean(s.isCharging), this.phys.x, this.phys.y, this.phys.z, this.camera.position.x, this.camera.position.y, this.camera.position.z);
    {
      // (the better qualities: the recorded rain and wind, following the storm as it is seen; the thunder after its flash, at the speed of sound)
      const fine = this.quality.lightningBolts;
      const indoor = this.cam.indoor;
      audioEngine.updateWeatherAmbient(down ? 'clear' : s.weather, this.phys.speed * 3.6, fine ? { rain: down ? 0 : this.env.rainStrength, gust: down ? 0 : this.env.gust, blizzard: down ? 0 : this.env.blizzardFactor, indoor, visor: this.cam.firstPerson } : undefined);
      for (const k of this.env.drainStrikes()) if (fine && !down) this.thunders.push({ at: this.time + k.dist / 343, ...k });
      for (const k of this.thunders) {
        if (this.time < k.at || this.paused) continue;
        k.at = Infinity;
        const dx = k.x - this.camera.position.x, dz = k.z - this.camera.position.z, d = Math.hypot(dx, dz) || 1;
        this.camera.getWorldDirection(tmpV);
        audioEngine.playThunder(k.dist, (dx * -tmpV.z + dz * tmpV.x) / d, indoor);
      }
      this.thunders = this.thunders.filter((k) => k.at !== Infinity);
    }
    // A TENZA Store's soft music: inside, and fading out within a few metres of its door (not over the rider's music)
    {
      const st = this.storeFrame?.inside;
      let level = st ? 1 : 0;
      if (!st) {
        const f = this.storeFrame?.front;
        if (f) level = 0.35;
      }
      {
        const m = down ? this.metro.sounds() : null;
        audioEngine.updateMetroAmbient(m && !this.paused ? 1 : 0, m?.speed ?? 0);
        if (m?.chime && !this.paused) audioEngine.playMetroDoors(m.chime === 'open');
      }
      audioEngine.updateStoreAmbient(this.paused || hoverboardAudioPlayer.playing ? 0 : level);
      // Les Érables: its calm music and its birds, fading in over the last 150 m before the hedge
      const near = 1 - Math.min(1, erablesDistance(this.phys.x, this.phys.z) / 150);
      this.env.warmth += (near - this.env.warmth) * Math.min(1, dt * 0.8);
      audioEngine.updateErablesAmbient(this.paused || hoverboardAudioPlayer.playing ? 0 : near, 1 - this.env.nightFactor);
    }
    if (this.mounted && !s.isCharging && !indestructible) audioEngine.playBatteryWarningBeep(batteryRatio);
    {
      // TENZA NEW YEAR 2027: its sound when switched on, its music while ridden (not over the rider's own music)
      const ny = s.equippedHoverboardId === NY_ID;
      if (ny && !this.nyAudioLoaded) {
        this.nyAudioLoaded = true;
        audioEngine.preloadNewYear();
      }
      const nyOn = ny && s.isBoardPowered !== false;
      // (the first time it is switched on, its POWER ON film plays instead, with its own sound)
      if (this.nyWasOn === false && nyOn && s.nyIntroPlayed) audioEngine.playNewYearPowerOn();
      this.nyWasOn = nyOn;
      audioEngine.updateNewYearRiding(nyOn && Boolean(s.nyIntroPlayed) && this.mounted && !this.ragdoll && !this.paused && !hoverboardAudioPlayer.playing && this.time > this.nyStartupUntil);
    }

    // --- Telemetry (20 Hz) & state tick (4 Hz) ----------------------------------------------------
    const nearDist = this.collisions.nearestDistance(this.phys.x, this.phys.z, 6);
    const boundaryDist = distanceToWorldEdge(this.phys.x, this.phys.z);
    if (this.time - this.lastTelemetry > 0.05) {
      this.lastTelemetry = this.time;
      const nav = computeNavGuide(s.pinnedWaypoint ? s.autopilotRoute : null, this.phys.x, this.phys.z, this.phys.heading);
      // Range estimate uses a slowly averaged throttle (never below a typical
      // cruising load) so it does not jump when the rider lifts off.
      this.avgThrottle += (Math.abs(control.throttle) - this.avgThrottle) * 0.02;
      const rangeFactor = (0.55 + 0.6 * Math.max(0.75, this.avgThrottle)) * mode.drainMult * mods.batteryDrainMult * mods.couplingLeakMult;
      // (in the metro: on the map, before the entrance of the station)
      const onMap = metroStreet(this.phys.x, this.phys.z);
      telemetryStore.publish({
        x: onMap.x, y: this.phys.y, z: onMap.z, heading: this.phys.heading, speedKmh,
        maxKmh: powered ? maxSpeed * 3.6 : 0,
        targetKmh: s.isCruiseControlOn ? s.cruiseSpeedKmh ?? 0 : 0,
        throttle: control.throttle - control.brake,
        balance: (this.balanceRatio = Math.max(-1, Math.min(1, this.phys.balance / params.balanceTolerance))),
        overdriveEnergy: this.overdriveEnergy, overdriveActive: overdrive,
        batteryKm: battery, batteryRatio: Math.min(1, batteryRatio),
        rangeKm: indestructible ? Infinity : battery / Math.max(0.3, rangeFactor),
        airborne: this.phys.airborne, heightAboveGround: this.phys.heightAboveGround, lateralG: this.phys.lateralG,
        impactG: this.impactG, surface: getSurfaceKind(this.phys.x, this.phys.z), distanceToBoundary: boundaryDist,
        nearObstacle: nearDist < 2.5, onHighway: isOnHighwayZone(this.phys.x, this.phys.z), fps: this.fps,
        drawCalls: this.renderer.info.render.calls, triangles: this.renderer.info.render.triangles,
        vehicles: this.traffic.activeCount, pedestrians: this.peds.count, orbs: this.orbs.activeCount,
        boardX: this.mounted ? this.phys.x : this.parked.x, boardZ: this.mounted ? this.phys.z : this.parked.z,
        ragdoll: this.ragdoll, mounted: this.mounted, autopilotTargetKmh: apTargetKmh, autopilotBlocked: Boolean(s.isAutopilotOn) && this.apBlocked, passing: this.pilotRide.passing.state, tenzaPilot: this.pilotRide.status(), pilotTrip: this.pilotRide.kind, pilotTripKm: (this.pilotRide.trip.length ?? 0) / 1000, apSensors: this.apSensors, apSensorPeople: this.apSensorPeople, blindSpots: this.blindSpots,
        navNextTurn: nav?.nextTurn ?? null, navDistToTurn: nav?.distToTurn ?? 0, navRemaining: nav?.remaining ?? 0, limpMode: limp, redLight: this.redLightT > 0,
        laneKeepStatus: this.lkStatus, laneKeepLane: this.lkLane, laneKeepTurn: this.lkTurn,
        regenActive: this.regenFlash > 0, regenPct: stats.totalMaxAutonomy > 0 ? (this.regenTotalKm / stats.totalMaxAutonomy) * 100 : 0,
        skate: isSkate ? this.skTelemetry : null,
        homeVisitLeft: this.homes.visitLeft,
        climate: this.climateNow(),
        metro: this.metro.hud(this.phys.x),
        police: this.policeHud(s),
        cinema: this.film.hud(),
      });
      this.impactG += (1 - this.impactG) * 0.1;
    }
    if (this.time - this.lastTick > 0.25) {
      this.lastTick = this.time;
      const fallStatus = !this.mounted ? 'DISMOUNTED' : this.ragdoll ? 'RAGDOLL_IMPACT' : boundaryDist < 6 ? 'BOUNDARY_HIT' : Math.abs(this.phys.balance) > 0.35 ? 'BALANCING' : 'STABLE';
      // (saved in the metro: one comes back in the street, before its station)
      const street = metroStreet(this.phys.x, this.phys.z);
      this.cb.onTick({
        x: street.x, y: this.phys.y, z: street.z, heading: this.phys.heading, speedKmh,
        distanceKm: this.acc.dist, batteryUsedKm: this.acc.battery, wear: { ...this.acc.wear }, moneyEarned: this.acc.money,
        overdriveEnergy: this.overdriveEnergy, overdriveActive: overdrive, overdriveActivations: this.acc.activations,
        maxSpeedKmh: this.acc.maxSpeed, playSeconds: this.acc.play, hour: this.hour, throttlePercent: Math.round(this.lever), throttleHeld: this.leverLocked,
        grime: { snow: Math.round(this.grime.snow * 1000) / 1000, dirt: Math.round(this.grime.dirt * 1000) / 1000, ice: Math.round(this.boardIce * 1000) / 1000 }, grip: Math.round(mu * 100) / 100,
        coldHealth: this.acc.cold || undefined,
        slick: this.iceUnder > 0.4 ? 'ice' : slushy > 0.25 ? 'slush' : this.env.ground.water > 0.3 && slushy < 0.05 && this.env.roadSnow < 0.3 ? 'water' : null,
        skate: isSkate && this.skTelemetry ? { ...this.skTelemetry } : undefined,
        parked: !this.mounted && !this.ragdoll ? { x: Math.round(this.parked.x * 100) / 100, z: Math.round(this.parked.z * 100) / 100, heading: Math.round(this.parked.heading * 1000) / 1000 } : null,
        physicsDebug: {
          collisionBoundaryAlert: boundaryDist < 25,
          distanceToBoundary: Math.round(boundaryDist),
          impactForceG: Math.round(this.impactG * 10) / 10,
          fallStatus,
          autoFallOnCollision: s.physicsDebug?.autoFallOnCollision ?? true,
          nearObstacle: nearDist < 2.5,
          emergencyAutoEject: s.physicsDebug?.emergencyAutoEject ?? true,
        },
      });
      this.lastCommittedEnergy = this.overdriveEnergy;
      this.lastCommittedHour = this.hour;
      this.acc = { dist: 0, battery: 0, wear: { thruster: 0, levitation: 0, coupling: 0 }, money: 0, moneyDist: this.acc.moneyDist, activations: 0, maxSpeed: 0, play: 0, cold: 0 };
    }
  }

  /**
   * TENZA E-SKATE, each frame: the power-on
   * sequence (button lit, the LEDs one after the other, BOARD READY) follows
   * the board's power, and the X-REMOTE pairs with the board once both are
   * on (weak far from it, lost out of range).
   */
  private skateStep(dt: number, s: GameState, isSkate: boolean, powered: boolean, remoteOn: boolean) {
    if (!isSkate) {
      this.skPowered = null;
      this.skDir = 1;
      this.skTelemetry = null;
      return;
    }
    // The power sequence follows the board's power (the TENZA app, the X-REMOTE)
    if (this.skPowered === null) {
      this.skPowered = powered;
      this.skPower = { phase: powered ? 'on' : 'off', t: 0 };
    } else if (powered !== this.skPowered) {
      this.skPowered = powered;
      this.skPower = { phase: powered ? 'booting' : 'shutting', t: 0 };
      audioEngine.playSkatePower(powered ? 'boot' : 'off');
    }
    const st = stepPower(this.skPower, dt);
    this.skPower = st.state;
    if (st.ready) {
      audioEngine.playSkatePower('ready');
      this.cb.onEvent({ type: 'skate', what: 'ready' });
    }
    // The remote's link (the rider on the board: right by it; on foot: how far from the parked board)
    const distance = this.mounted ? 0 : Math.hypot(this.phys.x - this.parked.x, this.phys.z - this.parked.z);
    const was = this.skLink.link;
    this.skLink = stepLink(this.skLink, dt, { remoteOn, boardOn: this.skPower.phase === 'on', distance });
    const live = (l: string) => l === 'connected' || l === 'low';
    if (this.mounted && this.skPower.phase === 'on' && remoteOn) {
      if (live(was) && this.skLink.link === 'disconnected') this.cb.onEvent({ type: 'skate', what: 'linkLost' });
    }
    // Trip on it, jolts for its springs (landing, bumps)
    if (this.mounted) this.skTrip += (Math.abs(this.phys.forwardSpeed) * dt) / 1000;
    const dv = this.phys.vy - this.skVy;
    this.skVy = this.phys.vy;
    this.skBump = this.mounted && !this.phys.airborne && dv > 1.5 ? Math.min(0.5, dv * 0.06) : 0;
    const set = skateSettingsOf(s.eskate);
    this.skTelemetry = {
      power: this.skPower.phase, link: this.skLink.link, bars: signalBars(this.skLink.link, distance), dir: this.skDir,
      mode: skateModeOf(s.drivingMode), remoteOn, ledsOn: set.ledsOn, stance: set.stance,
      distance: Math.round(distance * 10) / 10, tripKm: Math.round(this.skTrip * 100) / 100,
    };
  }

  /** What the HUD shows of the police (null: nothing). */
  private policeHud(s: GameState): Telemetry['police'] {
    const p = this.police, w = p.wanted;
    const r = p.radarAhead(this.policeRider(s));
    const slow = p.slow.warned && !p.check;
    if (!w.stars && !p.searching && !r && !slow && !p.desc.level) return null;
    return {
      stars: w.stars, fine: w.fine, seen: p.seen, across: p.across, searching: p.searching, arrest: p.arrest,
      radar: r ? { dist: Math.round(r.dist / 10) * 10, limit: r.limit } : null,
      disguise: p.desc.level, slow,
    };
  }

  private handleImpact(vn: number, tag: string, p: BoardParams, s: GameState, setFall: (r: 'impact') => void) {
    const kmh = vn * 3.6;
    const g = 1 + vn / (9.81 * 0.12);
    this.impactG = Math.max(this.impactG, g);
    this.cam.addShake(Math.min(1, vn / 10));
    const now = this.time;
    if (now - this.lastImpactTime < 0.35) return;
    this.lastImpact = { t: now, x: this.phys.x, z: this.phys.z, tag, kmh, status: this.lastApStatus };
    this.lastImpactTime = now;
    if (vn > 2.5) this.mishap(s, 'hit');
    audioEngine.playImpact(Math.min(1, vn / 12));
    const damaging = kmh > 15;
    this.rush.reset();
    this.cb.onEvent({ type: 'impact', speedKmh: kmh, g, tag, damaging });
    if (this.touchOn) this.touch.buzz(damaging ? [30, 40, 60] : 30);
    this.phys.kickBalance((Math.random() < 0.5 ? -1 : 1) * vn * 0.45);
    const autoFall = s.physicsDebug?.autoFallOnCollision ?? true;
    const threshold = 5.0 * (1 + (p.balanceTolerance - 1) * 0.9);
    if (!p.fallImmune && autoFall && vn > threshold) setFall('impact');
  }

  /** The player riding by themselves in the city's streets, as TENZA PILOT will be shown it (ExperienceRecorder; the player agreed). */
  private recordRide(rec: ExperienceRecorder, s: GameState, params: BoardParams, control: ControlInput, able: boolean) {
    const b = this.phys, { x, z } = b;
    const alone = able && this.mounted && !this.ragdoll && !b.airborne && !s.isAutopilotOn && !s.isLaneKeepOn && Math.max(Math.abs(x), Math.abs(z)) < CITY_HALF && this.storeInside === null;
    const stop = alone ? stopFor(x, z, b.heading, Math.max(0, b.forwardSpeed), this.signalTime) : undefined;
    rec.player(stop === undefined ? null : (): RiddenMoment => ({
      body: { x, z, heading: b.heading, vx: b.vx, vz: b.vz, yawRate: b.yawRate, balance: b.balance, balanceVel: b.balanceVel, lateralG: b.lateralG, pitch: b.pitch, airborne: b.airborne },
      params, stop,
      rays: castFan(b.heading, (dx, dz, reach) => this.collisions.castRay(x, z, dx, dz, reach, 0.4, b.y + 0.1)),
      movers: [
        ...this.nearbyMovers(x, z).filter((m) => Math.hypot(m.x - x, m.z - z) < 75).map((m) => ({ x: m.x, z: m.z, heading: m.heading, speed: m.speed, hl: m.rider ? 0.45 : (m.l ?? 4.5) / 2, hw: m.rider ? 0.35 : (m.w ?? 2) / 2 })),
        ...this.walkersNear(x, z, 75).map((m) => ({ ...m, hl: 0.45, hw: 0.35 })),
      ],
      drive: Math.max(-1, Math.min(1, control.throttle - control.brake)), steer: control.steer,
    }));
  }
  /** The board hit something or its rider fell: worth learning from, whoever was driving. */
  private mishap(s: GameState, kind: 'hit' | 'fall') {
    if (!this.recorder) return;
    if (s.isAutopilotOn) this.pilotRide.mishap(kind);
    else this.recorder.mishap(kind);
  }

  /** Down on the ground (no fall event: no damage, no count). */
  private knockDown() {
    this.ragdoll = true;
    this.ragdollT = 0;
    this.recovering = 0;
    this.recoverDelay = Infinity;
    this.fallDir = this.phys.balance >= 0 ? 1 : -1;
    // (fainting: down slowly, on a side)
    this.fallMode = 'side';
    this.fallHard = 0;
  }

  /**
   * The equipped board below 15 %, ridden on the road (no levitation left): it
   * smokes (SMOKE_SEC, sooner the faster it goes), then burns
   * (FIRE_SEC) where it is, then is burnt out. On it as it catches fire, or
   * nearer than FIRE_REACH to its flames on foot: the rider dies.
   */
  private updateFire(dt: number, s: GameState, health: number, powered: boolean) {
    const id = s.equippedHoverboardId;
    // (ridden on the road, no levitation left: the rubbing heats it)
    const kmh = this.mounted && !this.ragdoll ? Math.abs(this.phys.speed) * 3.6 : 0;
    if (!this.fire && !s.testDrive && this.mounted && !this.ragdoll && !this.dead && powered && startsSmoking(id, health, kmh)) {
      this.fire = { boardId: id, stage: 'smoke', t: 0, x: this.phys.x, y: this.phys.y, z: this.phys.z, killed: false };
      this.cb.onEvent({ type: 'boardFire', stage: 'smoke', boardId: id, riderDied: false });
    }
    const f = this.fire;
    if (!f) {
      this.fireFx.update(dt, null);
      return;
    }
    // (it burns where the board is: under the rider, or parked)
    if (id === f.boardId) {
      this.model.board.updateWorldMatrix(true, false);
      const p = this.model.board.getWorldPosition(new THREE.Vector3());
      f.x = p.x;
      f.y = p.y;
      f.z = p.z;
    }
    f.t += f.stage === 'smoke' && id === f.boardId ? dt * heatRate(kmh) : dt;
    if (f.stage === 'smoke' && f.t >= SMOKE_SEC) {
      f.stage = 'fire';
      f.t = 0;
      this.cam.addShake(0.5);
      audioEngine.playImpact(0.8);
      this.cb.onEvent({ type: 'boardFire', stage: 'fire', boardId: f.boardId, riderDied: false });
    }
    if (f.stage === 'fire' && !this.dead && (this.mounted || Math.hypot(this.phys.x - f.x, this.phys.z - f.z) < FIRE_REACH)) {
      this.dead = true;
      f.killed = true;
      this.knockDown();
      audioEngine.playFallSound();
      this.cb.onEvent({ type: 'riderBurned' });
    }
    if (f.stage === 'fire' && f.t >= FIRE_SEC) this.endFire();
    const scrape = id === f.boardId && kmh >= 3 ? Math.min(1, kmh / 25) : 0;
    this.fireFx.update(dt, this.fire ? { x: f.x, y: f.y, z: f.z, stage: f.stage, k: Math.min(1, f.t / (f.stage === 'smoke' ? SMOKE_SEC : FIRE_SEC)), scrape, night: this.env.nightFactor } : null);
  }

  private endFire() {
    const f = this.fire;
    if (!f) return;
    this.fire = null;
    this.cb.onEvent({ type: 'boardFire', stage: 'out', boardId: f.boardId, riderDied: f.killed });
  }

  /** Out of the hospital (its bill answered): standing in front of Hôpital TENZA, the board beside (what burnt is out). */
  revive() {
    if (this.fire) this.endFire();
    this.dead = false;
    // (abroad: the nearest of the town's hospitals, facing the street)
    const h = this.world === 'tenza' ? null : nearestTownHospital(this.world, this.phys.x, this.phys.z);
    const town = h && (this.world === 'dakar' ? DAKAR : YAOUNDE).pose(h.x, h.z);
    const out = town ?? (this.world === 'yaounde' ? ydeHospital() : this.world === 'dakar' ? dakarHospital() : HOSPITAL_EXIT);
    this.teleport(out.x, out.z, out.heading);
    // (the board waits beside, not under the rider)
    this.parked = { x: out.x + 1.6, z: out.z, heading: out.heading };
  }

  /** The rider fainted (no health left: too many falls, the cold): lies there until taken to the hospital. */
  faint() {
    if (this.dead) return;
    this.dead = true;
    this.knockDown();
  }
  get isDead() {
    return this.dead;
  }

  private startFall(reason: 'balance' | 'impact' | 'landing', impactKmh: number, recoveryMult: number) {
    if (this.ragdoll) return;
    this.ragdoll = true;
    this.ragdollT = 0;
    this.recovering = 0;
    this.recoverDelay = Math.max(0.8, 2.4 * recoveryMult);
    if (reason !== 'impact') this.mishap(this.cb.getState(), 'fall');
    this.fallDir = this.phys.balance >= 0 ? 1 : -1;
    // Losing the balance: to that side; a hit or a hard landing throws the rider
    // over the front, a hit that stopped or pushed the board back: onto the back
    this.fallMode = reason === 'balance' ? 'side' : reason === 'impact' && this.phys.forwardSpeed < -1 ? 'back' : 'front';
    this.fallHard = Math.min(1, Math.max(Math.abs(this.phys.speed) * 3.6, impactKmh) / 60);
    this.cam.addShake(0.6);
    audioEngine.playFallSound();
    this.cb.onEvent({ type: 'fall', reason, impactKmh });
  }

  private updateNavigation(s: GameState) {
    const wp = s.pinnedWaypoint;
    // Riding there by hand: once close enough, the waypoint is done (map and world
    // marker go away; the autopilot says so itself when it arrives)
    const wpKey = wp ? `${wp.x},${wp.z}` : '';
    if (wp && wpKey !== this.wpReached && !s.isAutopilotOn && Math.hypot(wp.x - this.phys.x, wp.z - this.phys.z) < 14) {
      this.wpReached = wpKey;
      this.cb.onEvent({ type: 'waypointReached' });
    }
    this.waypoint.visible = Boolean(wp) && wpKey !== this.wpReached;
    if (wp) {
      this.waypoint.position.set(wp.x, getGroundHeight(wp.x, wp.z), wp.z);
      this.waypointDiamond.rotation.y += 0.03;
      this.waypointDiamond.position.y = 6 + Math.sin(this.time * 3) * 0.5;
    }
    const route = wp ? s.autopilotRoute || [] : [];
    const key = route.length ? `${route.length}:${route[0].x},${route[0].z}:${route[route.length - 1].x}` : '';
    if (key !== this.routeKey) {
      this.routeKey = key;
      const attr = this.routeLine.geometry.attributes.position as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      const n = Math.min(route.length, arr.length / 3);
      for (let i = 0; i < n; i++) {
        arr[i * 3] = route[i].x;
        arr[i * 3 + 1] = getGroundHeight(route[i].x, route[i].z) + 0.25;
        arr[i * 3 + 2] = route[i].z;
      }
      attr.needsUpdate = true;
      this.routeLine.geometry.setDrawRange(0, n);
      this.routeLine.computeLineDistances();
    }
    this.routeLine.visible = route.length > 1;
    // Arrow above the rider pointing to the next route point / waypoint
    if (wp) {
      let tx = wp.x, tz = wp.z;
      const idx = Math.min(route.length - 1, (s.autopilotRouteIndex ?? 0) + 1);
      if (route.length > 1 && idx > 0) {
        // Pick the first route point at least 15 m away
        for (let i = Math.max(0, idx - 1); i < route.length; i++) {
          if (Math.hypot(route[i].x - this.phys.x, route[i].z - this.phys.z) > 15) {
            tx = route[i].x;
            tz = route[i].z;
            break;
          }
        }
      }
      this.navArrow.visible = true;
      this.navArrow.position.set(this.phys.x, this.phys.y + 3.1 + Math.sin(this.time * 4) * 0.12, this.phys.z);
      this.navArrow.rotation.y = Math.atan2(tx - this.phys.x, tz - this.phys.z);
    } else {
      this.navArrow.visible = false;
    }
  }

  /**
   * The traffic lights: a controller for every junction round the rider
   * (placed once a second), stepped four times a second with the traffic
   * coming and the walkers on the crossings, drawn as they are; and the red
   * light ahead of the rider (a warning, never a hold on the controls).
   */
  private updateSignals(dt: number) {
    const t = this.signalTime;
    if (this.time - this.lastControl >= 1) {
      this.lastControl = this.time;
      controlJunctions(this.phys.x, this.phys.z, t, this.hour);
    }
    this.signalStep += dt;
    if (this.signalStep >= 0.25) {
      const step = Math.min(1, this.signalStep);
      this.signalStep = 0;
      const demand = this.traffic.signalDemand({ x: this.phys.x, z: this.phys.z, heading: this.phys.heading, speed: this.phys.forwardSpeed, mounted: this.mounted });
      const walkers = this.peds.crossingWalkers();
      tickJunctions(step, (ix, iz) => {
        const k = `${ix},${iz}`, d = demand.get(k), w = walkers.get(k);
        return { ns: d?.ns ?? 0, ew: d?.ew ?? 0, walkNS: w?.ns ?? 0, walkEW: w?.ew ?? 0 };
      });
    }
    this.trafficLights.update(t, this.phys.x, this.phys.z, PED_CLEARANCE);
    if (this.redLightAhead(t)) this.redLightT = 1.2;
    else this.redLightT = Math.max(0, this.redLightT - dt);
  }

  /** A red light ahead of the rider (signals.redLightAhead), not while the autopilot rides. */
  private redLightAhead(t: number): boolean {
    if (!this.mounted || this.ragdoll || this.lastState?.isAutopilotOn) return false;
    return redLightAhead(this.phys.x, this.phys.z, this.phys.heading, this.phys.forwardSpeed, t) !== null;
  }

  private cull() {
    // Yaoundé, Dakar: a little of them made each frame round the rider
    for (const y of [this.yaounde, this.dakar]) {
      y.update(this.phys.x, this.phys.z, Math.min(this.quality.viewDistance, this.env.fog.far + 60), this.env.nightFactor, this.env.wetness);
      const key = `${y.group.name}${y.version}`;
      if (y.group.visible && this.lightsOf !== key) {
        this.lightsOf = key;
        this.env.setLightCandidates(y.lightHeads);
      }
    }
    if (this.time - this.lastCull < 0.2) return;
    this.lastCull = this.time;
    const cx = this.camera.position.x, cz = this.camera.position.z;
    const q = this.quality;
    const far = Math.min(q.viewDistance, this.env.fog.far + 60);
    // The highway and the land round it: built piece by piece as the rider comes near
    // (a flight of the mode tournage: the world is built round the camera)
    const world = this.filmShot !== null && WORLD_SHOTS.has(this.filmShot) && this.cam.cine !== null;
    const sx = world ? cx : this.phys.x, sz = world ? cz : this.phys.z;
    this.highway.update(sx, sz, far);
    this.erables.update(sx, sz, far, this.env.nightFactor);
    this.residential.update(sx, sz, far, this.env.nightFactor);
    this.mountain.update(sx, sz, far);
    this.cityWashes.update(cx, cz, far);
    this.gasStations.update(cx, cz, far);
    if (!inMetro(this.phys.x, this.phys.z)) this.metroVisuals.update(this.phys.x, this.phys.z, far, null);
    this.policeVisuals.update(cx, cz, far);
    // (the mountain, its coarse land 50 km² included: not drawn from far away, the fog hides it anyway)
    this.mountain.group.visible = inMountainLand(cx, cz, far + 200);
    for (const ch of this.city.chunks) {
      const d = Math.hypot(ch.cx - cx, ch.cz - cz);
      ch.mass.visible = d < far + ch.radius;
      ch.detail.visible = d < q.detailDistance + ch.radius * 0.6;
    }
    // (the charging stations, stores and car parks, area by area: past the fog there is nothing to see)
    for (const g of [this.stations.group, this.stores.visuals.group, this.parkings.group]) {
      for (const o of g.children) {
        const m = o as THREE.Mesh;
        if (!m.userData.area) continue;
        const s = m.geometry.boundingSphere!;
        m.visible = Math.hypot(s.center.x - cx, s.center.z - cz) < far + s.radius;
      }
    }
    if (this.city.skyline) this.city.skyline.visible = !this.yaounde.group.visible && !this.dakar.group.visible && q.farSkyline && this.env.fogFactor < 0.5
      // (its towers have no roof: not from above)
      && !(this.flight && this.camera.position.y > 120);
  }
}

export { TOTAL_ORBS };
