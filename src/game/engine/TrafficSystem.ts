// City & highway traffic.
// - Pooled vehicles spawned around the player, recycled when too far.
// - Right-hand lanes, intersection turns along Bézier curves, traffic lights,
//   STOP signs on the ring road (full stop, then go once the priority road,
//   the junction and the crossing are clear), car following (safe gap),
//   yielding to the player, honking.
// - Jams: a group of cars stuck together for a long time (deadlock in a
//   junction, queue behind a rider standing in the lane…) vanishes in a flash
//   and the cars come back elsewhere on the road.
// - Rendering: the designer's car models (tenza_city.blend, see CarModels),
//   instanced per type (paint colour per instance, glass, trim, lights, police
//   light bar), their wheels spinning with the distance driven and the front
//   ones steering into the turns → ~25 draw calls for all the traffic. Simple
//   boxes stand in until the models are read (or if they cannot be).
// - Online (shared world): the game hosting the world runs the traffic around
//   every player of the world (they are followed like riders and kept clear
//   of spawns) and exports it; the other games show those cars (puppets,
//   smoothed) instead of running their own. A game that takes over the
//   hosting carries on with the cars it was showing.
import * as THREE from 'three';
import { iceAt } from '../../systems/Climate';
import type { NearCar } from '../../systems/SpeedRush';
import {
  BLOCK_SIZE, CITY_FENCE, CITY_HALF, LANE_INNER_CENTER, LANE_OUTER_CENTER, ROAD_HALF, HW_LANE_OFFSETS, isInCityArea,
} from '../../data/world';
import { HIGHWAY_LENGTH, getHighwayPointAtS, getHighwayS } from '../../utils/navigation';
import { HW_HALF_WIDTH, HW_START, REST, REST_AREAS, SLIP_ROADS, UTURNS, hwFrame, hwProject, restBayPose, restFreeBays, restPoint, type RestArea } from '../../data/highway';
import { ERABLES, ER_KERB } from '../../data/erables';
import { insideResidential } from '../../data/residential';
import {
  GAS_IN_LANE_X, GAS_STATIONS, GAS_STOPS, GAS_TRIGGER, fuelTimeOf, gasArrivePath, gasCarHeight, gasHeading, gasLeavePath, gasStationAt, gasStopAt, gasStopPose, gasToLocal, gasToWorld,
  pickGasStop, type GasStationDef,
} from '../../data/gasStations';
import {
  RES_WASH_DRIVES, RES_WASH_LANE_Z, WASH_DRIVES, isWashDrive, washArrivePath, washBayAt, washCarHeight, washDriveAt, washLeavePath, washTimeOf, washTurnX,
  type WashDrive,
} from '../../data/washDrive';
import { PLOW_DEPOT_PAST, atDepotGate } from '../../data/plowDepot';
import { erablesParkedCars } from '../world/ErablesBuilder';
import { POLICE_STATIONS, policeCars } from '../../data/police';
import { MT_HALF, WASH_BAY_OFF, WASH_STATIONS, mtProject, onMountain, roadSnowAt, type WashStation } from '../../data/mountain';
import { bendSpeed, carCruise, laneForCruise } from './NpcSpeeds';
import { YDE, YDE_CARS, Y_NET, Y_ONEWAY, Y_PAVED, insideYaounde, ydeFlow, ydeReady, ydeRush, ydeStreets, ydeStreetsNear } from '../../data/yaounde';
import { MAIN_UP, NET_LINKS, NET_NODES, hwLaneAt, linkPoint, linksFrom, nearestOnNet, netNode, netRoute, yaoundeLane, type NetLink } from './OuterNet';
import { getSignal, hasSignal, hasStopSign } from '../world/signals';
import { getGlowTexture } from '../world/textures';
import { mergeParts } from '../world/geometry';
import type { HoverboardPhysics } from './HoverboardPhysics';
import type { Tread } from './GroundPhysics';
import { carsOverlap, halfSpan } from './carBox';
import { senseBlindSpots, type NearbyVehicle, type VehicleTurn } from './AutopilotSystem';
import { followSpeed, lookAhead } from './drivingRules';
import { CAR_FIELDS, MAX_SHARED_CARS, MAX_SHARED_CHASE } from '../../multiplayer/protocol';
import { farView } from './farView';
import { stepWipers, windscreens, type WiperState } from './Wipers';
import { ALL_CAR_TYPES, CAR_DIMS, CarFleet, WHEEL_RADIUS, wheelLayout, type CarType } from './CarModels';
import { YDE_CAR_DIMS, YDE_PAINTS, isMoto } from './YaoundeFleet';
import { dakarVehicle } from './DakarTraffic';
import { isTaxi, ydeHabit, ydeRoom, ydeVehicle, ydeWayRound, type Seen } from './YaoundeTraffic';
import { DKR_PLATEAU, insideDakar, type DakarRoadSegment } from '../../data/dakar';
import { loadCityModels } from './CityModels';
import { RAMP_GAP_S, highwayOffset, isOnHighwayCarriageway, rampDownRoute, rampFromJunction, rampNear, rampUpRoute } from './RoutePlanner';
import { advanceRun, runDistTo, runLeft, runPose, startRun, type PathRun } from './PathRun';
import { RecordBuffer, encodeHeading, fitRecords } from '../../multiplayer/worldSync';
import { SIDEWALK_HEIGHT, getGroundHeight } from '../../data/world';
import { EXIT_LANE_X, TENZA_LOTS, arrivePath, carBayPose, leavePath, lotToLocal, lotToWorld, parkedCars, type TenzaLotDef } from '../../data/parking';

/** Wipers are drawn up to here from the camera (m). */
const WIPERS_DIST = 60;
/** Cars of each type parked in the TENZA car parks drawn at most (near the player), on top of the traffic. */
const PARKED_PER_TYPE = 30;
/** The cars parked on the drives of Les Érables: the city's own models, these types only (no taxi nor police at home). */
const HOME_TYPES: CarType[] = ['sedan', 'suv', 'van', 'sedan'];
/** Parked cars are drawn this near to the player (m). */
const PARKED_DRAW_DIST = 240;
/** Driver in: the car starts this long after being unlocked (s); backing out, then pulling away (m/s). */
const DEPART_DELAY = 2.4;
const REVERSE_SPEED = 1.5;
const LOT_SPEED = 4.2;
/** A car that drove off is back in its bay (someone else parked) after this long, while nobody is near (s, m). */
const REFILL_TIME = 150;
const REFILL_AWAY = 160;
/** An empty bay near the player: a car of the street turns in to park there now and then (share of the cars passing), a while after the last one left (s). */
const PARK_CHANCE = 0.6;
const PARK_AFTER = 20;
/** No car of the street came by: one comes along the lane from just past the junction (out of the players' sight this far, m). */
const ARRIVE_WAIT = 25;
const ARRIVE_UNSEEN = 38;
/** Snowplows: their speed (60 km/h), and how many on the roads at most (all players together). */
const PLOW_SPEED = 60 / 3.6;
const MAX_PLOWS = 6;

/** Gas stations: cars at one or on their way to it at most, how far from it they are picked (m), how near a player must be. */
const GAS_CARS = 4;
/** The same at a wash. */
const WASH_CARS = 2;
const GAS_PICK = 200;
const GAS_ACTIVE = 260;
/** Speed at which a car turns in at a gas station, and how long it looks for one before giving up (s). */
const GAS_TURN_SPEED = 4.6;
const GAS_SEEK_TIME = 150;

/** A car stopped at a pump (its driver, the hose: GasLife). */
export interface PumpCar {
  id: number;
  type: CarType;
  st: GasStationDef;
  lane: number;
  stop: number;
  /** Seconds since it stopped, and until it leaves in all. */
  t: number;
  total: number;
}

/** A car of a TENZA car park: parked, driving out to the street, or away (its bay empty). */
interface ParkedCar {
  lot: TenzaLotDef;
  bay: number;
  type: VehicleType;
  paint: number;
  color: THREE.Color;
  /** Its pose in the bay. */
  matrix: THREE.Matrix4;
  x: number;
  z: number;
  heading: number;
  flashUntil: number;
  /** The driver got in: it leaves at this time. */
  departAt?: number;
  /** Its driver has scraped the ice off it. */
  scraped?: boolean;
  /**
   * Driving out (or, `inbound`, a car of the street driving in to park): its
   * way (world), metres driven in reverse first, where it waits for a gap,
   * its pose now.
   */
  leave?: {
    run: PathRun; rev: number; hold: number; d: number; v: number; x: number; y: number; z: number; heading: number; spin: number; steer: number;
    inbound?: boolean; appear?: number;
    /** Seconds stopped behind something; seconds left squeezing past the other cars of the car park (two waiting for each other). */
    blockedT?: number; squeeze?: number;
  };
  /** Out in the traffic (bay empty) until then (s), and since when. */
  goneUntil?: number;
  wipe?: WiperState;
  awaySince?: number;
}

/** Another player of the shared world (host side). */
export interface OtherPlayer { x: number; z: number; heading: number; speed: number }

type VehicleType = CarType;
const TYPES = ALL_CAR_TYPES;
// Dakar's own: their meshes are only made when the first one appears (no memory spent elsewhere)
const LATE_TYPES = new Set<CarType>(['dktaxi', 'carrapide', 'ndiaga', 'charrette']);
/** How far right of a Dakar street's middle its lane is. */
const dakarLane = (width: number): number => Math.min(1.15, Math.max(0.35, width * 0.15));
const DIMS = CAR_DIMS;
const PAINTS: Record<VehicleType, number[]> = {
  taxi: [0xfacc15],
  police: [0x1d4ed8],
  sedan: [0x0f172a, 0xdc2626, 0x2563eb, 0x94a3b8, 0x10b981, 0x64748b, 0xf8fafc, 0x7c3aed],
  suv: [0x1e293b, 0xffffff, 0x0284c7, 0x57534e, 0x991b1b],
  van: [0x3b82f6, 0xf97316, 0xffffff, 0x16a34a],
  ...YDE_PAINTS,
};

/**
 * Speed from which a car stops braking evenly (~2.8 m/s², a little under to
 * allow for how a car's speed follows it: never above ~4 m/s²) about a metre
 * before the line `d` metres ahead (0 in the last metre: a car standing at the
 * line is never taken for one going through).
 */
export const stopSpeed = (d: number) => (d > 1 ? Math.max(0, Math.sqrt(2 * 2.8 * (d - 1)) - 0.5) : 0);

/**
 * A car coming to a junction with lights (not flashing), `dist` metres before
 * its stop line at `speed`: must it stop, and its choice on the amber (made
 * once per junction, kept until past it).
 *  - red: stop at the line (unless it had chosen to go on the amber and is
 *    nearly there: it finishes crossing, the all-red covers it);
 *  - amber: stop if it can be done braking normally (~3.2 m/s²), else go on;
 *  - green: go, unless there is no room on the far side (never block the junction).
 */
export function approachLight(sig: 'green' | 'yellow' | 'red', dist: number, speed: number, key: string, amber: { key: string; go: boolean } | undefined, exitBlocked: boolean): { stop: boolean; amber: { key: string; go: boolean } | undefined } {
  if (sig === 'yellow' && amber?.key !== key) amber = { key, go: (speed * speed) / (2 * 3.2) > dist + 0.6 };
  const committed = amber?.key === key && amber.go && dist < Math.max(2, speed * 1.5);
  let stop = (sig === 'red' && !committed) || (sig === 'yellow' && !amber?.go);
  if (!stop && sig === 'green' && dist < 12 && exitBlocked) stop = true;
  return { stop, amber };
}

/** Speed kept behind the one ahead (`gap` metres between their middles, at `leadSpeed`), as the autopilot does: 3 m + 0.55 s between the bumpers. */
export function followSpeedCity(target: number, length: number, speed: number, gap: number, leadSpeed: number): number {
  return Math.min(target, followSpeed(gap - length, leadSpeed, 3 + speed * 0.55));
}
/** The speed a city car reaches towards `target` in dt: brakes faster than it pulls away, and pulls away gently (2.6 m/s² at most). */
export const carSpeedStep = (speed: number, target: number, dt: number) =>
  target < speed ? speed + (target - speed) * Math.min(1, dt * 3.5) : speed + Math.min((target - speed) * Math.min(1, dt * 1.2), 2.6 * dt);

interface Vehicle {
  /** Stable id (shared world). */
  id: number;
  active: boolean;
  type: VehicleType;
  /** Index of the paint in PAINTS[type]. */
  paint: number;
  slot: number;
  highway: boolean;
  // City lane state
  axis: 'x' | 'z';
  dir: 1 | -1;
  road: number; // coordinate of the road centre line (perpendicular axis)
  lane: number; // lateral offset from the centre line
  s: number; // coordinate along the axis
  // Highway
  hs: number;
  hLane: number;
  hDir: 1 | -1;
  // Turning
  turning: boolean;
  bez: [THREE.Vector2, THREE.Vector2, THREE.Vector2] | null;
  bezT: number;
  bezLen: number;
  nextAxis: 'x' | 'z';
  nextDir: 1 | -1;
  nextRoad: number;
  lastIntersection: string;
  /** At an amber light: the junction and the choice made (stop, or go on through) — kept until past it. */
  amber?: { key: string; go: boolean };
  speed: number;
  cruise: number;
  x: number;
  z: number;
  heading: number;
  honk: number;
  /** Lane the car is moving to (smooth lane change); highway: hLaneTarget. */
  laneTarget: number;
  hLaneTarget: number;
  /** Seconds spent stuck behind a stopped rider. */
  blockedT: number;
  honkCooldown: number;
  color: THREE.Color;
  /** Waiting for another car in a junction, each in the other's way: this one goes first over it. */
  firstOut?: { key: string; over: number };
  /** Time spent at the line giving way to the cars crossing its way through the junction (s). */
  yieldT?: number;
  /** STOP sign: junction already stopped at, and time spent stopped at its line. */
  stopDone: string;
  stopWait: number;
  /** Seconds spent (nearly) stopped, for jam detection. */
  stuckT: number;
  /** Appear animation 0 → 1 after spawning. */
  appear: number;
  /** Vanish animation 0 → 1 (0 = not vanishing); released at 1. */
  vanish: number;
  /** Police: seconds of siren left after being hit. */
  siren: number;
  /** A police car after the rider (PoliceSystem drives it). */
  chase?: boolean;
  /** Shown from the host's game: held back a moment, a police car of a chase in its way here. */
  held?: boolean;
  /** After another player: their game runs it, shown here (online). */
  guest?: boolean;
  /** Its siren on for this long without a stop (s). */
  sirenOn?: number;
  /**
   * Yaoundé: where on the width of the street (m from its lane, right positive),
   * where it is going to, a number of its own; a taxi pulled over: how long
   * still, and for whom; when it may do so again.
   */
  side?: number;
  sideTo?: number;
  /** The way its nose points off the lane while it moves over (rad). */
  sideYaw?: number;
  seed?: number;
  /** Moved over to pass: not back before this long (s). */
  sideHold?: number;
  call?: { left: number; who: number; at: number };
  nextCall?: number;
  /** Wheels: turn (rad, with the distance driven), front wheels steering (rad), last heading seen. */
  spin?: number;
  steer?: number;
  /** Time stood still (s): pulling away after a real stop revs the engine (a sound). */
  stillT?: number;
  /** The swoosh of this car rushing past the rider has played (until they are 30 m apart again). */
  passed?: boolean;
  lastHeading?: number;
  /** Lane change decided: seconds of blinking before it moves over. */
  signalT?: number;
  /**
   * Lane the car keeps to when nothing is in its way (|offset|: city lane or
   * highway lane), from its speed: the slow ones on the left, the fast ones
   * on the right. Undefined: it stays where it is.
   */
  homeLane?: number;
  /** Seconds before it next looks to move back to its own lane. */
  homeT?: number;
  /** Way out of the next junction, chosen on the approach (the blinker shows it), and the turn being taken. */
  turnPlan?: { key: string; choice: 'straight' | 'left' | 'right' };
  turnSide?: 'left' | 'right';
  /** Blinker shown (puppets: from the host's frames): -1 left, 1 right, 0 none. */
  blink?: -1 | 0 | 1;
  /** Between the city and the highway: out to the carriageway (giving way before the merge) or off it in to the city. */
  ramp?: { k: number; up: boolean; run: PathRun; merge: number; curveEnd: number };
  /** On the lanes of Les Érables and of the road down to it (OuterNet): the lane, how far along it, the next one. */
  net?: { link: NetLink; along: number; next?: NetLink; stopT?: number };
  /**
   * Where the car is going: 'city' (a car of Les Érables driving into town:
   * up to the highway, off it at the interchange), 'home' (back to its house in
   * Les Érables: down the road, to its street, into its garage — `homeNode`).
   */
  trip?: 'city' | 'home';
  homeNode?: number;
  /** Gone into its garage (no flash). */
  garage?: boolean;
  /** A snowplow (60 km/h, beacons and hazard lights on, overtaken by the others): drawn with its own model. */
  plow?: boolean;
  /** A snowplow whose work is over: on its way back to the depot in town (see depotTurn). */
  plowHome?: boolean;
  /**
   * Stopping in a rest area: the bay it parks in (t along the car park), then
   * `phase` 'in' (turning into the bay, k 0 → 1), 'parked' (`wait` s left),
   * 'out' (reversing back to the lane, k 1 → 0).
   */
  park?: { area: RestArea; bay: number; phase?: 'in' | 'parked' | 'out'; k: number; wait: number; from?: { x: number; z: number; h: number } };
  /** Its wipers (looked after while it is in the picture). */
  wipe?: WiperState;
  /** Snow lying on it (0 … 1): it builds up while it snows and on the snowy roads, melts slowly, is washed off. */
  snow?: number;
  /** On ice: how far round its tail has swung (rad), how fast, and its heading and speed the frame before (drawn only). */
  skid?: { a: number; v: number; h: number; sp: number };
  /**
   * At a wash station of the mountain road (on the way up): `phase` 'in'
   * (moving over into the lay-by, k 0 → 1), 'wash' (`t` s left), 'out'
   * (back to the lane, k 1 → 0); `at`: along its lane, the bay.
   */
  wash?: { st: WashStation; at: number; phase: 'in' | 'wash' | 'out'; k: number; t: number };
  /** Wash stations already passed (not again). */
  washed?: Set<string>;
  /** Height of the road under it and its slope the way it faces (rad), outside the city. */
  y?: number;
  pitch?: number;
  /** Dakar: a short OSM road segment and position along it. */
  dakar?: { ax: number; az: number; bx: number; bz: number; t: number; dir: 1 | -1; lane: number };
  /** Running low, or dirty: the gas station or the wash it is driving to, and for how long (s). */
  fuel?: { st: GasStationDef; t: number };
  /**
   * At a gas station (or a wash: `lane` is its bay, 'fuel' the washing): its stop, its way (world), `phase` 'in' (from the
   * street to the pump), 'fuel' (`t` s stopped, `total` in all), 'out' (back
   * to the street, waiting at point `hold` for a gap, then `go`).
   */
  gas?: { st: GasStationDef; lane: number; stop: number; phase: 'in' | 'fuel' | 'out'; run: PathRun; hold: number; t: number; total: number; go?: boolean };
  /** In a district: the wash or gas station it is about to turn in at, its bay (pump lane, stop), where along its lane. */
  toSite?: { st: GasStationDef; lane: number; stop: number; at: number };
  /** ... and the one it is on its way to, for how long (s). */
  seekSite?: { st: GasStationDef; until: number };
  /** Has filled up or been washed (not again). */
  fuelled?: boolean;
  /** Shown from the host's game: seconds seen standing at a pump. */
  gasSeen?: number;
  /** Highway: gap whose exit was decided on, and the one it is taking (or not). */
  exitSeen?: number;
  exitPlan?: number;
}

/** Where a car stops at a station or a wash (world), and for how long. */
const stopPose = (st: GasStationDef, lane: number, stop: number) => (isWashDrive(st) ? { x: st.bays[lane].x, z: st.bays[lane].z, heading: Math.PI } : gasStopPose(st, lane, stop));
const stopTime = (st: GasStationDef, id: number) => (isWashDrive(st) ? washTimeOf(id) : fuelTimeOf(id));
/** Height of a car on the driveways and slabs of the stations and washes. */
const driveHeight = (x: number, z: number) => Math.max(gasCarHeight(x, z, SIDEWALK_HEIGHT), washCarHeight(x, z, SIDEWALK_HEIGHT));
/** The washes and gas stations beside an avenue of a district: one turns in there and comes back to the same lane. */
const AVENUE_SITES: GasStationDef[] = [...RES_WASH_DRIVES, ...GAS_STATIONS.filter((g) => g.loop)];
const onAvenue = (st: GasStationDef): boolean => (isWashDrive(st) ? st.res : Boolean(st.loop));
const siteWayIn = (st: GasStationDef, lane: number, stop: number) => (isWashDrive(st) ? washArrivePath(st, lane) : gasArrivePath(lane, stop, st.loop?.lane).slice(1).map((q) => gasToWorld(st, q.x, q.z)));
const siteWayOut = (st: GasStationDef, lane: number, stop: number) => {
  if (isWashDrive(st)) return washLeavePath(st, lane);
  const way = gasLeavePath(lane, stop, st.loop?.lane);
  return { pts: way.pts.map((q) => gasToWorld(st, q.x, q.z)), hold: way.hold };
};
/** The lane of the avenue in front of each (the one its cars turn in from). */
let siteLinks: Map<GasStationDef, NetLink> | null = null;
function siteLink(st: GasStationDef): NetLink {
  siteLinks ??= new Map(AVENUE_SITES.map((w) => {
    const p = siteWayIn(w, 0, 0)[0], h = gasHeading(w, 0), dx = Math.sin(h), dz = Math.cos(h);
    return [w, nearestOnNet(p.x, p.z, { reach: 3, filter: (l) => {
      const a = l.pts[0], b = l.pts[l.pts.length - 1];
      return (l.zone === 'res' || l.zone === 'erables') && l.kind === 'lane' && (b.x - a.x) * dx + (b.z - a.z) * dz > 0.9 * l.len;
    } })!.link];
  }));
  return siteLinks.get(st)!;
}
/** Where along that lane a point is. */
const siteAlongOf = (st: GasStationDef, p: { x: number; z: number }): number => {
  const l = siteLink(st), a = l.pts[0], b = l.pts[l.pts.length - 1];
  return ((p.x - a.x) * (b.x - a.x) + (p.z - a.z) * (b.z - a.z)) / Math.hypot(b.x - a.x, b.z - a.z);
};
/** The lanes that come straight on into that lane, through the crossing. */
const siteFeeders = (st: GasStationDef): NetLink[] => {
  const lane = siteLink(st);
  return NET_LINKS.filter((t) => t.to === lane.from && !t.turn).flatMap((t) => (t.kind === 'turn' ? NET_LINKS.filter((l) => l.to === t.from && l.kind === 'lane') : t.zone === 'exit' ? [t] : []));
};
const siteOn = (link: NetLink): GasStationDef | undefined => AVENUE_SITES.find((w) => siteLink(w) === link);
/** The wash or station of the lane a car is on, or of the one it comes to next (through the crossing). */
const siteAhead = (n: { link: NetLink; next?: NetLink }): GasStationDef | undefined => {
  if (n.link.kind === 'lane' && n.link.len > 60 && siteOn(n.link)) return siteOn(n.link);
  if (!n.next) return undefined;
  return siteOn(n.next) ?? linksFrom(n.next.to).map(siteOn).find(Boolean);
};
/** How far it still is from the start of that lane (negative: along it already). */
const siteDist = (st: GasStationDef, n: { link: NetLink; along: number; next?: NetLink }): number => {
  const lane = siteLink(st);
  if (n.link === lane) return -n.along;
  return n.link.len - n.along + (n.next && n.next !== lane ? n.next.len : 0);
};
/** Where along its lane one turns in for a bay (a pump lane); the first of these turns. */
const siteAlong = (st: GasStationDef, lane: number): number => {
  const way = siteWayIn(st, lane, 0);
  return siteAlongOf(st, way[0]);
};
const siteFirst = (st: GasStationDef): number => siteAlong(st, isWashDrive(st) ? 2 : 0);
/** Where a car is on that lane once out of the site. */
function siteLane(st: GasStationDef): { link: NetLink; along: number } {
  const pts = siteWayOut(st, 0, 0).pts;
  return { link: siteLink(st), along: siteAlongOf(st, pts[pts.length - 1]) };
}

// Shared record: id, type, paint (+ 8 blinking left, + 16 blinking right), x (dm),
// z (dm), heading (mrad), speed (dm/s), flags (1 honking, 2 siren, 4 highway,
// 8·k vanishing k/7)
const C_LAYOUT = { fields: CAR_FIELDS, lerp: [3, 4, 6], heading: 5, x: 3, z: 4, speed: 6 };
/** Added to the paint of a shared car: blinking left, none, right. */
const BLINK_CODE = [8, 0, 16];

/**
 * Is a horn at (hx, hz), from a rider facing `heading`, for this car? Close
 * enough, in front of the rider and going the same way.
 */
export function hornIsFor(car: { x: number; z: number; heading: number }, hx: number, hz: number, heading: number): boolean {
  const dx = car.x - hx, dz = car.z - hz;
  if (dx * dx + dz * dz > CAR_HEAR_RANGE * CAR_HEAR_RANGE) return false;
  return dx * Math.sin(heading) + dz * Math.cos(heading) >= 0 && Math.cos(car.heading - heading) >= 0.5;
}

/**
 * Blinker of a car (-1 left, 1 right, 0 none): the side of the turn it is
 * taking, of its lane change (lanes count to the right of the way it goes),
 * or of the turn it is about to take at the next junction.
 */
export function blinkSide(v: {
  turning: boolean; turnSide?: 'left' | 'right'; highway: boolean; hLane: number; hLaneTarget: number;
  lane: number; laneTarget: number; turnPlan?: { choice: 'straight' | 'left' | 'right' };
}): -1 | 0 | 1 {
  if (v.turning) return v.turnSide === 'left' ? -1 : v.turnSide === 'right' ? 1 : 0;
  if (v.highway) {
    const d = Math.abs(v.hLaneTarget) - Math.abs(v.hLane);
    return Math.abs(d) > 0.05 ? (d > 0 ? 1 : -1) : 0;
  }
  const d = v.laneTarget - v.lane;
  if (Math.abs(d) > 0.05) return d > 0 ? 1 : -1;
  if (v.turnPlan && v.turnPlan.choice !== 'straight') return v.turnPlan.choice === 'left' ? -1 : 1;
  return 0;
}

/** Seconds stuck before a group of cars (or, 1.6× longer, a single car) is cleared. */
export const JAM_TIME = 40;
/** Giving way this long (s) at a junction, a car goes another way through it. */
const YIELD_PATIENCE = 14;
/** Two ways through a junction closer than this (m) cross. */
const WAY_CLEARANCE = 2.5;
/** Seconds two cars may wait for each other in a junction before one goes. */
const STANDOFF_TIME = 2.5;
/** A car signals this long (s) before moving over to the next lane. */
const SIGNAL_TIME = 1.2;
/** A horn is understood by the cars this close (m, centre to centre: ~10 m bumper to rider). */
export const CAR_HEAR_RANGE = 12;
/** Blinkers: flashes per second. */
const BLINK_RATE = 1.5;
const UP = new THREE.Vector3(0, 1, 0);
const X_AXIS = new THREE.Vector3(1, 0, 0);
const Z_AXIS = new THREE.Vector3(0, 0, 1);
const ONE3 = new THREE.Vector3(1, 1, 1);
/** Ramps: share of the cars leaving the city by a ramp junction / of the inner carriageway taking an exit. */
const RAMP_UP_SHARE = 0.5;
const RAMP_EXIT_SHARE = 0.35;
/** Cars of Les Érables driving into town, and cars of the city going home there (shares). */
const ERABLES_TO_CITY = 0.4;
const CITY_TO_HOME = 0.6;

// --- Trips between Les Érables and the city (routes on OuterNet, kept once found) -------------
const hopCache = new Map<string, NetLink | null>();
/** The next link from node `from` on the cheapest way to node `to` (null: none). */
export function nextHop(from: number, to: number): NetLink | null {
  const k = `${from}>${to}`;
  let l = hopCache.get(k);
  if (l === undefined) {
    const r = netRoute(from, to);
    l = r && r.links.length && r.links[0].id >= 0 ? r.links[0] : null;
    hopCache.set(k, l);
  }
  return l;
}
let resLanes: NetLink[] | undefined;
let cityWay: { node: number; link: NetLink } | null | undefined;
/** Where the road up from Les Érables joins the carriageway to the city (the node, the carriageway's link there). */
export function cityEntry(): { node: number; link: NetLink } | null {
  if (cityWay !== undefined) return cityWay;
  const from = NET_LINKS.find((l) => l.zone === 'erables' && l.kind === 'lane')?.to ?? -1;
  let best: { node: number; link: NetLink; cost: number } | null = null;
  for (const l of NET_LINKS) {
    if (!l.hw || l.hw.side !== -1 || from < 0) continue;
    const r = netRoute(from, l.from);
    if (r && (!best || r.cost < best.cost)) best = { node: l.from, link: l, cost: r.cost };
  }
  return (cityWay = best ? { node: best.node, link: best.link } : null);
}
let homeNodes: number[] | null = null;
/** The street nodes of Les Érables next to its houses' drives (where a car turns in home). */
export function erablesHomes(): number[] {
  if (homeNodes) return homeNodes;
  const set = new Set<number>();
  for (const c of erablesParkedCars()) {
    const x = c.x + ERABLES.x, z = c.z + ERABLES.z;
    let best = -1, bd = Infinity;
    for (const l of NET_LINKS) {
      if (l.zone !== 'erables' || l.kind !== 'lane') continue;
      const n = NET_NODES[l.to];
      const d = Math.hypot(n.x - x, n.z - z);
      if (d < bd) { bd = d; best = l.to; }
    }
    if (best >= 0) set.add(best);
  }
  return (homeNodes = [...set]);
}
/** Speed limit on the ramps (70 km/h). */
const RAMP_SPEED = 19.4;
/** Les Érables: walking pace in the turns. */
const NET_TURN_SPEED = 4.2;
const _qI = new THREE.Quaternion();
const _one = new THREE.Vector3(1, 1, 1);
/** Share of the cars passing a rest area in the right-hand lane that stop there. */
export const REST_STOP_SHARE = 0.3;
/** Share of the cars of the right-hand lane with no trip of their own (not going home, not into town) that take a U-turn of km 10 back the way they came. */
export const UT_SHARE = 0.25;
/** Speed round the U-turn's loop and over its bridge (m/s, 60 km/h). */
const UT_SPEED = 16.6;
type UtLink = { l: NetLink; hw0: number; s: number; dir: 1 | -1 };
let utCache: UtLink[] | null = null;
/** The U-turns' links (km 10 of the A1, of the A1 Nord, one each way), where they leave the carriageway (s) and which way it is driven there. */
function utLinks(): UtLink[] {
  if (!utCache) {
    utCache = UTURNS.map((u) => {
      const l = NET_LINKS.find((q) => q.zone === 'ut' && q.name === u.id)!;
      const from = linksFrom(l.from).length ? NET_LINKS.find((q) => q.hw && q.to === l.from)! : null;
      return { l, hw0: from ? from.hw!.s1 : 0, s: u.s, dir: u.dir };
    });
  }
  return utCache;
}
/** Where the slip road from the city joins the carriageway to Les Érables (s), and where the loop to the city ends on the way in. */
const MERGE_S = hwProject(SLIP_ROADS.find((r) => r.id === MAIN_UP)!.pts.at(-1)!.x, SLIP_ROADS.find((r) => r.id === MAIN_UP)!.pts.at(-1)!.z, true)!.s;
const DOWN_LOOP_END = 80;
const _proj = { s: 0, off: 0, d: 0 };
const JAM_RADIUS = 30;
const VANISH_TIME = 0.8;
const APPEAR_TIME = 0.5;
const FLASHES = 10;

export interface JamCar { active: boolean; x: number; z: number; stuckT: number; vanish: number }

/**
 * Cars to take out of a jam around car `v`: `v` stuck for JAM_TIME with at
 * least one other car stuck for half that time within JAM_RADIUS → the whole
 * group; `v` stuck alone for 1.6 × JAM_TIME → just `v`; otherwise nobody. A
 * red light never holds a car more than about 30 s, so queues at lights stay.
 */
export function jamGroup<T extends JamCar & { plow?: boolean }>(cars: T[], v: T): T[] {
  if (!v.active || v.vanish > 0 || v.stuckT < JAM_TIME || v.plow) return [];
  const herd = cars.filter((o) => o.active && o.vanish === 0 && o.stuckT > JAM_TIME * 0.5 && Math.hypot(o.x - v.x, o.z - v.z) < JAM_RADIUS);
  if (herd.length >= 2) return herd;
  return v.stuckT > JAM_TIME * 1.6 ? [v] : [];
}

export interface HonkEvent {
  x: number;
  z: number;
  /** siren: a police car that was hit sounds its siren (4 s) instead of honking. */
  reason: 'blocked' | 'hit' | 'siren' | 'call';
  /** Which vehicle (the vans honk like trucks). */
  type: VehicleType;
}

/** A car pulling away near the player (after a real stop): its engine revs. */
export interface PullAwayEvent {
  x: number;
  z: number;
  type: VehicleType;
}

/** How long a police car that was hit keeps its siren on (s). */
export const POLICE_SIREN_SECONDS = 4;

function vehicleGeometries(type: VehicleType) {
  const { w, l, h } = DIMS[type];
  const low = type === 'van' ? h * 0.55 : h * 0.45;
  const body: THREE.BufferGeometry[] = [new THREE.BoxGeometry(w, low, l).translate(0, 0.35 + low / 2, 0)];
  const cabinL = type === 'van' ? l * 0.72 : l * 0.5;
  const cabinZ = type === 'van' ? -l * 0.1 : -l * 0.05;
  const cabinH = h - 0.35 - low;
  body.push(new THREE.BoxGeometry(w * 0.9, 0.08, cabinL).translate(0, h - 0.04, cabinZ));
  const dark: THREE.BufferGeometry[] = [
    new THREE.BoxGeometry(w * 0.88, cabinH, cabinL - 0.05).translate(0, 0.35 + low + cabinH / 2, cabinZ),
    new THREE.BoxGeometry(w * 0.5, 0.22, 0.06).translate(0, 0.35 + low * 0.55, l / 2 + 0.01),
  ];
  const wheel = new THREE.CylinderGeometry(0.36, 0.36, 0.26, 12).rotateZ(Math.PI / 2);
  for (const [x, z] of [[-w / 2, l * 0.32], [w / 2, l * 0.32], [-w / 2, -l * 0.32], [w / 2, -l * 0.32]]) dark.push(wheel.clone().translate(x, 0.36, z));
  const lightsParts: THREE.BufferGeometry[] = [];
  const colorOf: number[][] = [];
  const addLight = (g: THREE.BufferGeometry, c: number[]) => {
    lightsParts.push(g);
    colorOf.push(c);
  };
  for (const x of [-w * 0.34, w * 0.34]) {
    addLight(new THREE.BoxGeometry(0.34, 0.16, 0.06).translate(x, 0.35 + low * 0.7, l / 2 + 0.02), [1, 1, 0.92]);
    addLight(new THREE.BoxGeometry(0.32, 0.14, 0.06).translate(x, 0.35 + low * 0.75, -l / 2 - 0.02), [1, 0.08, 0.05]);
  }
  if (type === 'taxi') addLight(new THREE.BoxGeometry(0.7, 0.22, 0.3).translate(0, h + 0.1, cabinZ), [1, 0.85, 0.3]);
  const lights = mergeParts(lightsParts);
  // Per-vertex colours for the lights
  const count = lights.attributes.position.count;
  const col = new Float32Array(count * 3);
  let o = 0;
  lightsParts.forEach((g, i) => {
    const n = (g.index ? g.toNonIndexed() : g).attributes.position.count;
    for (let k = 0; k < n; k++) col.set(colorOf[i], (o + k) * 3);
    o += n;
  });
  lights.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const bar = type === 'police' ? new THREE.BoxGeometry(1.1, 0.16, 0.3).translate(0, h + 0.08, cabinZ) : null;
  return { body: mergeParts(body), dark: mergeParts(dark), lights, bar };
}

export interface TrafficCollision {
  impactSpeed: number;
  vehicleType: VehicleType | null;
  /** The car hit (0: one driving out of a car park). */
  id?: number;
  /** The part of it that is the rider's own speed (m/s): 0 when the car ran into them. */
  own?: number;
}
/** A police car on its beat, or after the rider. */
export interface PoliceCar { id: number; x: number; y: number; z: number; heading: number; speed: number }

/** The junction a car is in ('x,z'), or ''. */
function inJunction(c: { x: number; z: number }): string {
  const jx = Math.round(c.x / BLOCK_SIZE) * BLOCK_SIZE, jz = Math.round(c.z / BLOCK_SIZE) * BLOCK_SIZE;
  return Math.abs(c.x - jx) < ROAD_HALF + 2 && Math.abs(c.z - jz) < ROAD_HALF + 2 ? `${jx},${jz}` : '';
}

export class TrafficSystem {
  private vehicles: Vehicle[] = [];
  private closeBy: NearCar[] = [];
  /** The vehicles beside a rider (the speed effect's near misses): the gap to their side, their speed against the rider's. */
  near(x: number, z: number, y: number, vx: number, vz: number): readonly NearCar[] {
    this.closeBy.length = 0;
    const sp = Math.hypot(vx, vz) || 1;
    for (const v of this.vehicles) {
      if (!v.active) continue;
      const dx = v.x - x, dz = v.z - z;
      if (Math.abs(dx) > 14 || Math.abs(dz) > 14 || Math.abs((v.y ?? 0) - y) > 2.5) continue;
      const s = Math.sin(v.heading), c = Math.cos(v.heading), D = DIMS[v.type];
      // in the vehicle's own frame: how far outside its box (the rider is about 0.35 m wide each way)
      const along = Math.abs(dx * s + dz * c) - D.l / 2, across = Math.abs(dx * c - dz * s) - D.w / 2;
      const gap = Math.max(0, Math.hypot(Math.max(0, along), Math.max(0, across)) - 0.35);
      const rel = Math.hypot(vx - s * v.speed, vz - c * v.speed) * 3.6;
      // (right of the way the rider goes: +1)
      this.closeBy.push({ id: v.id, gap, rel, side: Math.max(-1, Math.min(1, (vx * dz - vz * dx) / sp / 2)) });
    }
    return this.closeBy;
  }
  private meshes: Record<VehicleType, { body: THREE.InstancedMesh; dark: THREE.InstancedMesh; lights: THREE.InstancedMesh; bar: THREE.InstancedMesh | null; free: number[] }>;
  private group = new THREE.Group();
  private cityTarget = 18;
  private highwayTarget = 10;
  private readonly capacityPerType = 24;
  /** (Yaoundé's own vehicles: any of them may be most of the traffic) */
  private slotsOf(t: VehicleType): number {
    return t in YDE_CAR_DIMS ? this.capacityPerType + PARKED_PER_TYPE : this.capacityPerType;
  }
  private m4 = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private qPitch = new THREE.Quaternion();
  private tmpV = new THREE.Vector3();
  private tmpV2 = new THREE.Vector3();
  private scaleV = new THREE.Vector3();
  private honkSprite: THREE.Sprite;
  private barMats: THREE.MeshBasicMaterial;
  /** Horns on/off (player setting). */
  hornsEnabled = true;
  private honkQueue: HonkEvent[] = [];
  private pullAwayQueue: PullAwayEvent[] = [];
  private nextHonkTime = 0;
  private now = 0;
  /** Diagnostics */
  totalHonks = 0;
  totalLaneChanges = 0;
  /** Cars that moved over because a rider honked (tests). */
  totalHornYields = 0;
  /**
   * Ramps (tests): cars that turned onto a ramp from the city, merged onto the
   * ring, left it down a ramp, got back to the city; on a ramp now.
   */
  readonly rampCount = { fromCity: 0, up: 0, down: 0, toCity: 0 };
  /** Trips done: cars of Les Érables into town, cars of the city down the road home. */
  readonly tripsDone = { toCity: 0, home: 0 };
  /** Cars on a trip now (tests): into town, going home; and on the carriageway towards Les Érables. */
  tripStats() {
    const a = this.vehicles.filter((v) => v.active);
    return { goingCity: a.filter((v) => v.trip === 'city').length, goingHome: a.filter((v) => v.trip === 'home').length, hwToErables: a.filter((v) => v.highway && v.hDir > 0).length, net: a.filter((v) => v.net).length };
  }
  get onRamps(): number {
    return this.vehicles.filter((v) => v.ramp).length;
  }
  totalStopSigns = 0;
  totalJamsCleared = 0;
  totalVanished = 0;
  private jamCheckT = 0;
  /** Cars cleared from a jam still to be brought back (their respawn gets a flash). */
  private respawnFlash = 0;
  private flashes: { sprite: THREE.Sprite; t: number }[] = [];
  private pedSource: (() => { x: number; z: number }[]) | null = null;
  private pedCache: { x: number; z: number }[] | null = null;
  private dakarRoadSource: ((x: number, z: number, reach: number) => DakarRoadSegment[]) | null = null;
  private riderSource: (() => { x: number; z: number; heading: number; speed: number }[]) | null = null;
  private riderCache: { x: number; z: number; heading: number; speed: number }[] | null = null;
  // Shared world
  private nextId = 1;
  private others: OtherPlayer[] = [];
  private shared: 'local' | 'puppet' = 'local';
  private feed = new RecordBuffer(C_LAYOUT);
  private puppets = new Map<number, Vehicle>();
  private puppetHonk = new Set<number>();
  private puppetSiren = new Set<number>();
  /** The designer's car models, once read (the boxes meanwhile). */
  private fleet: CarFleet | null = null;
  /** The cars parked in the TENZA car parks (data/parking): drawn with the traffic's models near the player; flashing a moment when unlocked, then driving off into the traffic. */
  private parked: ParkedCar[] = [];
  /** The cars on the drives of Les Érables (always there): drawn with the traffic's models near the player. */
  private homeCars: { type: CarType; color: THREE.Color; matrix: THREE.Matrix4; x: number; z: number }[] = [];
  /** A parked car left its bay (false) or is back in it (true): the car park's collider follows. */
  onParkedChange: ((lotId: string, bay: number, present: boolean) => void) | null = null;
  /** A car of the street just parked in a car park: its driver gets out. */
  onParkedArrive: ((lot: TenzaLotDef, bay: number) => void) | null = null;
  /** Cars of the street that turned in to park (tests). */
  carsParkedIn = 0;
  /** Cars of the street already passed by a car park (they will not turn in). */
  private passedLot = new Set<number>();
  private lastArriveCheck = 0;
  /** Cars that drove off a car park into the traffic (tests). */
  carsDrivenOff = 0;
  private viewX = 0;
  private viewZ = 0;
  private makeMeshes!: (t: VehicleType) => TrafficSystem['meshes'][VehicleType];

  constructor(scene: THREE.Scene, shadows: boolean) {
    this.group.name = 'traffic';
    scene.add(this.group);
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3, metalness: 0.55 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x0b1220, roughness: 0.25, metalness: 0.8 });
    const lightMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
    this.barMats = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    this.meshes = {} as typeof this.meshes;
    this.makeMeshes = (t) => {
      const g = vehicleGeometries(t);
      const mk = (geo: THREE.BufferGeometry, mat: THREE.Material, cast: boolean) => {
        const m = new THREE.InstancedMesh(geo, mat, this.slotsOf(t));
        m.count = 0;
        m.castShadow = cast && shadows;
        m.frustumCulled = false;
        m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.group.add(m);
        return m;
      };
      const body = mk(g.body, bodyMat, true);
      body.setColorAt(0, new THREE.Color(0xffffff));
      const dark = mk(g.dark, darkMat, true);
      const lights = mk(g.lights, lightMat, false);
      const bar = g.bar ? mk(g.bar, this.barMats, false) : null;
      if (bar) bar.setColorAt(0, new THREE.Color(0xffffff));
      const free: number[] = [];
      for (let i = this.slotsOf(t) - 1; i >= 0; i--) free.push(i);
      this.meshes[t] = { body, dark, lights, bar, free };
      if (this.fleet) for (const im of [body, dark, lights, bar]) if (im) im.visible = false;
      return this.meshes[t];
    };
    for (const t of TYPES) if (!LATE_TYPES.has(t)) this.makeMeshes(t);
    // Shared honk bubble
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 96;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = 'rgba(15,23,42,0.9)';
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 5;
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') ctx.roundRect(6, 6, 244, 84, 18);
    else ctx.rect(6, 6, 244, 84);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fbbf24';
    ctx.font = 'bold 34px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('📢 TÛÛÛT !', 128, 60);
    const tex = new THREE.CanvasTexture(c);
    this.honkSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
    this.honkSprite.scale.set(3.6, 1.35, 1);
    this.honkSprite.visible = false;
    this.honkSprite.renderOrder = 20;
    scene.add(this.honkSprite);
    // Teleport flashes (a jam being cleared, the cars coming back elsewhere)
    for (let i = 0; i < FLASHES; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({
        map: getGlowTexture(), color: 0x67e8f9, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
      }));
      sp.visible = false;
      sp.renderOrder = 15;
      this.group.add(sp);
      this.flashes.push({ sprite: sp, t: 0 });
    }
    for (const lot of TENZA_LOTS) {
      for (const c of parkedCars(lot)) {
        const pose = carBayPose(lot, c.bay);
        const matrix = new THREE.Matrix4().compose(new THREE.Vector3(pose.x, SIDEWALK_HEIGHT, pose.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), pose.heading), new THREE.Vector3(1, 1, 1));
        this.parked.push({ lot, bay: c.bay, type: c.type, paint: c.paint, color: new THREE.Color(c.paint), matrix, x: pose.x, z: pose.z, heading: pose.heading, flashUntil: 0 });
      }
    }
    erablesParkedCars().forEach((c, i) => {
      const x = c.x + ERABLES.x, z = c.z + ERABLES.z;
      const matrix = new THREE.Matrix4().compose(new THREE.Vector3(x, ER_KERB, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), c.h), new THREE.Vector3(1, 1, 1));
      this.homeCars.push({ type: HOME_TYPES[i % HOME_TYPES.length], color: new THREE.Color(c.color), matrix, x, z });
    });
    // (the patrol cars in front of the police stations)
    for (const st of POLICE_STATIONS) {
      for (const c of policeCars(st)) {
        const matrix = new THREE.Matrix4().compose(new THREE.Vector3(c.x, 0.32, c.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), c.heading), new THREE.Vector3(1, 1, 1));
        this.homeCars.push({ type: 'police', color: new THREE.Color(PAINTS.police[0]), matrix, x: c.x, z: c.z });
      }
    }
    void loadCityModels().then((models) => {
      if (!models) return;
      this.fleet = new CarFleet(models, this.capacityPerType + PARKED_PER_TYPE, shadows);
      this.group.add(this.fleet.group);
      for (const t of TYPES) {
        const m = this.meshes[t];
        if (!m) continue;
        for (const im of [m.body, m.dark, m.lights, m.bar]) if (im) im.visible = false;
      }
    });
  }

  /** Where the pedestrians are (cars at a STOP sign wait for the crossing to be clear). */
  setPedestrianSource(fn: () => { x: number; z: number }[]) {
    this.pedSource = fn;
  }

  setDakarRoadSource(source: (x: number, z: number, reach: number) => DakarRoadSegment[]) {
    this.dakarRoadSource = source;
  }

  private pedsNow() {
    return (this.pedCache ??= this.pedSource ? this.pedSource() : []);
  }

  /** A car of a TENZA car park unlocked by its driver: both blinkers flash a moment, then (running the city here) it drives off. */
  unlockParked(lotId: string, bay: number) {
    const c = this.parked.find((q) => q.lot.id === lotId && q.bay === bay);
    if (!c || c.goneUntil !== undefined || c.leave) return;
    c.flashUntil = this.now + 1.6;
    if (this.shared === 'local') c.departAt = this.now + DEPART_DELAY;
  }

  /** Is the car of this bay there (parked, not driving off nor away)? */
  parkedHere(lotId: string, bay: number): boolean {
    const c = this.parked.find((q) => q.lot.id === lotId && q.bay === bay);
    return Boolean(c) && c!.goneUntil === undefined && !c!.leave && c!.departAt === undefined;
  }

  /** Cars driving out of a car park now: where they are (tests, debug). */
  parkedLeaving(): { lot: string; bay: number; x: number; z: number; heading: number; v: number; reversing: boolean; inbound: boolean }[] {
    return this.parked.filter((c) => c.leave).map((c) => ({
      lot: c.lot.id, bay: c.bay, x: +c.leave!.x.toFixed(2), z: +c.leave!.z.toFixed(2), heading: +c.leave!.heading.toFixed(2), v: +c.leave!.v.toFixed(2),
      reversing: c.leave!.d < c.leave!.rev, inbound: Boolean(c.leave!.inbound),
    }));
  }

  /** Shared world (hosting): the bays whose car is out (car park index × 100 + bay). */
  parkedAway(): number[] {
    const out: number[] = [];
    for (const c of this.parked) if (c.leave || c.goneUntil !== undefined) out.push(TENZA_LOTS.indexOf(c.lot) * 100 + c.bay);
    return out;
  }

  /** Shared world (shown from the host's game): the bays whose car is out there. */
  setParkedAway(list: readonly number[]) {
    const away = new Set(list);
    for (const c of this.parked) {
      const out = away.has(TENZA_LOTS.indexOf(c.lot) * 100 + c.bay);
      const was = c.goneUntil !== undefined || Boolean(c.leave);
      if (out === was) continue;
      c.leave = undefined;
      c.departAt = undefined;
      // (taking the city over later: back in its bay a while after, as for any car driven off)
      c.goneUntil = out ? this.now + REFILL_TIME : undefined;
      c.awaySince = out ? this.now : undefined;
      this.onParkedChange?.(c.lot.id, c.bay, !out);
    }
  }

  /** The driver is in: the way out of its bay, into the street (world points). */
  private startLeaving(c: ParkedCar) {
    const path = leavePath(c.bay);
    const pts = path.pts.map((q) => lotToWorld(c.lot, q.x, q.z));
    c.leave = { run: startRun(pts), rev: path.rev, hold: path.hold, d: 0, v: 0, x: c.x, y: SIDEWALK_HEIGHT, z: c.z, heading: c.heading, spin: 0, steer: 0 };
    c.departAt = undefined;
    // (driving out of the car park: the engine is heard, near the player)
    this.pullAwayQueue.push({ x: c.x, z: c.z, type: c.type });
    this.onParkedChange?.(c.lot.id, c.bay, false);
  }

  /** Something (the player, a walker, a rider, a car) in the way of a car driving out, `reach` m ahead. */
  private lotBlocked(x: number, z: number, heading: number, reach: number, player: { x: number; z: number }, me?: ParkedCar, cars = true): boolean {
    const fx = Math.sin(heading), fz = Math.cos(heading);
    const near = (ox: number, oz: number, lat: number) => {
      const dx = ox - x, dz = oz - z;
      const ahead = dx * fx + dz * fz;
      return ahead > 0 && ahead < reach && Math.abs(-dx * fz + dz * fx) < lat;
    };
    if (near(player.x, player.z, 1.7)) return true;
    for (const p of this.pedsNow()) if (near(p.x, p.z, 1.6)) return true;
    for (const r of this.ridersNow()) if (near(r.x, r.z, 1.6)) return true;
    if (cars) for (const v of this.vehicles) if (v.active && near(v.x, v.z, 2.2)) return true;
    // the other cars driving in or out of the car park (two waiting for each other: one squeezes by)
    if (me && !((me.leave?.squeeze ?? 0) > 0)) for (const o of this.parked) if (o !== me && o.leave && near(o.leave.x, o.leave.z, 2)) return true;
    return false;
  }

  /** The street's lane free where a car pulls out into it (nothing coming within ~4 s, nobody there). */
  private laneFreeFor(axis: 'x' | 'z', dir: 1 | -1, road: number, lane: number, s: number, player: { x: number; z: number }): boolean {
    for (const v of this.vehicles) {
      if (!v.active || v.highway || v.ramp) continue;
      const along = axis === 'x' ? v.x : v.z, across = axis === 'x' ? v.z : v.x;
      const laneAt = axis === 'x' ? road + dir * lane : road - dir * lane;
      if (Math.abs(across - laneAt) > 2.6) continue;
      const behind = (s - along) * dir; // > 0: coming up to the merge point
      if (behind > -8 && behind < 14 + v.speed * 4) return false;
    }
    for (const r of this.ridersNow()) {
      const along = axis === 'x' ? r.x : r.z, across = axis === 'x' ? r.z : r.x;
      const laneAt = axis === 'x' ? road + dir * lane : road - dir * lane;
      if (Math.abs(across - laneAt) < 2.6 && Math.abs(s - along) < 12) return false;
    }
    const pl = axis === 'x' ? { along: player.x, across: player.z } : { along: player.z, across: player.x };
    const laneAt = axis === 'x' ? road + dir * lane : road - dir * lane;
    return !(Math.abs(pl.across - laneAt) < 2.6 && Math.abs(s - pl.along) < 12);
  }

  /** Cars of the car parks: leaving (after their driver got in), driving out, back in their bay after a while. */
  private updateParked(dt: number, player: { x: number; z: number }, centers: { x: number; z: number }[]) {
    if (this.now - this.lastArriveCheck > 0.5) {
      this.lastArriveCheck = this.now;
      this.turnIn(centers);
    }
    for (const c of this.parked) {
      if (c.goneUntil !== undefined && !c.leave) {
        if (this.now >= c.goneUntil && this.nearestPlayer(c.x, c.z, centers) > REFILL_AWAY) {
          c.goneUntil = undefined;
          c.scraped = undefined;
          this.onParkedChange?.(c.lot.id, c.bay, true);
        }
        continue;
      }
      if (c.departAt !== undefined && this.now >= c.departAt) {
        // one car at a time backing out where another is driving by; two at most leaving the same car park
        const busy = this.parked.filter((o) => o.lot === c.lot && o.leave && !o.leave.inbound).length >= 2
          || this.parked.some((o) => o !== c && o.leave && Math.hypot(o.leave.x - c.x, o.leave.z - c.z) < 9);
        // (under the ice of a freezing rain: the driver clears it first)
        if (this.glaze > 0.35 && !c.scraped) {
          c.scraped = true;
          c.departAt = this.now + 6 + Math.random() * 5;
        } else if (busy) c.departAt = this.now + 0.5 + Math.random();
        else this.startLeaving(c);
      }
      const L = c.leave;
      if (!L) continue;
      // backing out slowly, then pulling away along the aisle; waiting for a gap before the street
      // (driving in: slowing down into the turn, then into the bay)
      const reversing = L.d < L.rev;
      const atHold = !reversing && !L.inbound && L.run.i >= L.hold - 1 && L.run.i < L.hold + 1;
      let target = L.inbound ? Math.max(0.7, Math.min(L.run.i < 2 ? 8 : LOT_SPEED, 0.6 + runLeft(L.run) * 0.45)) : reversing ? REVERSE_SPEED : LOT_SPEED;
      const lookH = reversing ? L.heading + Math.PI : L.heading;
      if ((L.squeeze ?? 0) > 0) L.squeeze! -= dt;
      if (this.lotBlocked(L.x, L.z, lookH, reversing ? 3.2 : 4 + L.v, player, c)) {
        target = 0;
        L.blockedT = (L.blockedT ?? 0) + dt;
        // waiting long behind another car of the car park (it may be waiting for this one): squeeze by
        if (L.blockedT > 6 && !((L.squeeze ?? 0) > 0) && this.parked.some((o) => o !== c && o.leave && Math.hypot(o.leave.x - L.x, o.leave.z - L.z) < 8)) {
          L.squeeze = 5;
          L.blockedT = 0;
        }
      } else L.blockedT = 0;
      const end = L.run.pts[L.run.pts.length - 1];
      const endH = Math.atan2(end.x - L.run.pts[L.run.pts.length - 2].x, end.z - L.run.pts[L.run.pts.length - 2].z);
      const axis: 'x' | 'z' = Math.abs(Math.sin(endH)) > 0.5 ? 'x' : 'z';
      const dir = (axis === 'x' ? Math.sign(Math.sin(endH)) : Math.sign(Math.cos(endH))) as 1 | -1;
      const road = axis === 'x' ? Math.round(end.z / BLOCK_SIZE) * BLOCK_SIZE : Math.round(end.x / BLOCK_SIZE) * BLOCK_SIZE;
      const lane = axis === 'x' ? (end.z - road) * dir : (road - end.x) * dir;
      const sEnd = axis === 'x' ? end.x : end.z;
      if (atHold) {
        const toHold = runDistTo(L.run, L.hold);
        if (toHold < 3 && !this.laneFreeFor(axis, dir, road, lane, sEnd, player)) target = Math.min(target, Math.max(0, toHold - 0.3));
      }
      L.v += (target - L.v) * Math.min(1, dt * (target < L.v ? 4 : 1.6));
      if (L.v < 0.02 && target === 0) L.v = 0;
      if (L.appear !== undefined && L.appear < 1) L.appear = Math.min(1, L.appear + dt / APPEAR_TIME);
      const done = advanceRun(L.run, L.v * dt);
      L.d += L.v * dt;
      const q = runPose(L.run);
      const h = L.d < L.rev ? q.heading + Math.PI : q.heading;
      let dh = Math.atan2(Math.sin(h - L.heading), Math.cos(h - L.heading));
      L.heading += dh * Math.min(1, dt * 6);
      dh = Math.atan2(Math.sin(h - L.heading), Math.cos(h - L.heading));
      L.steer += (Math.max(-0.6, Math.min(0.6, dh * 2.5 * (L.d < L.rev ? -1 : 1))) - L.steer) * Math.min(1, dt * 6);
      L.spin = (L.spin + ((L.d < L.rev ? -1 : 1) * L.v * dt) / WHEEL_RADIUS) % (Math.PI * 2);
      L.x = q.x;
      L.z = q.z;
      L.y += (getGroundHeight(q.x, q.z) - L.y) * Math.min(1, dt * 5);
      if (!done) continue;
      if (L.inbound) {
        // Parked: locked (a flash), its driver gets out
        c.leave = undefined;
        c.goneUntil = undefined;
        c.scraped = undefined;
        c.flashUntil = this.now + 1;
        this.carsParkedIn++;
        this.onParkedChange?.(c.lot.id, c.bay, true);
        this.onParkedArrive?.(c.lot, c.bay);
        continue;
      }
      // In the street: one of the traffic's cars now
      if (this.joinTraffic(c, axis, dir, road, lane, sEnd, L.v)) {
        c.leave = undefined;
        c.goneUntil = this.now + REFILL_TIME * (0.8 + Math.random() * 0.6);
        c.awaySince = this.now;
        this.carsDrivenOff++;
      }
    }
  }

  /**
   * Empty bays near the players: a car of the street coming along the near
   * lane turns in to park there (now and then), the bay's car from now on.
   */
  private turnIn(centers: { x: number; z: number }[]) {
    for (const lot of TENZA_LOTS) {
      if (this.nearestPlayer(lot.x, lot.z, centers) > 220) continue;
      const free = this.parked.filter((c) => c.lot === lot && c.goneUntil !== undefined && !c.leave && this.now >= (c.awaySince ?? 0) + PARK_AFTER);
      if (!free.length || this.parked.filter((c) => c.lot === lot && c.leave?.inbound).length >= 2) continue;
      const yaw = (lot.dir * Math.PI) / 2;
      for (const v of this.vehicles) {
        if (!v.active || v.highway || v.ramp || v.turning || v.vanish > 0 || v.siren > 0 || v.speed < 2) continue;
        if (Math.abs(v.x - lot.x) > 60 || Math.abs(v.z - lot.z) > 60) continue;
        // in the near lane, going along the car park (local +z), just before the driveway
        const l = lotToLocal(lot, v.x, v.z);
        const dh = Math.atan2(Math.sin(v.heading - yaw), Math.cos(v.heading - yaw));
        // (either lane of that side: from the inner one it moves over first)
        if (Math.abs(dh) > 0.15 || l.x < EXIT_LANE_X - 1.2 || l.x > EXIT_LANE_X + 5.6) continue;
        const c = free[Math.floor(Math.random() * free.length)];
        const path = arrivePath(c.bay);
        if (l.z < path.start - 8 || l.z > path.start) continue;
        if (this.passedLot.has(v.id)) continue;
        this.passedLot.add(v.id);
        if (Math.random() > PARK_CHANCE) continue;
        // into the car park: out of the traffic, the bay's car now (its type and colour)
        const pts = [{ x: v.x, z: v.z }, ...path.pts.slice(1).map((q) => lotToWorld(lot, q.x, q.z))];
        c.type = v.type;
        c.color = v.color.clone();
        c.paint = v.color.getHex();
        c.leave = { run: startRun(pts), rev: 0, hold: -1, d: 0, v: v.speed, x: v.x, y: 0, z: v.z, heading: v.heading, spin: v.spin ?? 0, steer: 0, inbound: true };
        this.release(v);
        this.vehicles = this.vehicles.filter((o) => o !== v);
        break;
      }
      // Nobody came by for a while: a car (the bay's own) comes along the lane from just past the junction
      // (sooner, and two at a time, when the car park is getting empty)
      const mine = this.parked.filter((c) => c.lot === lot);
      const emptying = mine.filter((c) => c.goneUntil !== undefined || c.leave).length > mine.length * 0.4;
      if (mine.filter((c) => c.leave?.inbound).length >= (emptying ? 2 : 1) || mine.filter((c) => c.leave).length >= 3) continue;
      const late = free.filter((c) => this.now >= (c.awaySince ?? 0) + PARK_AFTER + (emptying ? 4 : ARRIVE_WAIT));
      if (!late.length) continue;
      const c = late[Math.floor(Math.random() * late.length)];
      const path = arrivePath(c.bay);
      const from = lotToWorld(lot, EXIT_LANE_X, -17);
      if (this.nearestPlayer(from.x, from.z, centers) < ARRIVE_UNSEEN) continue;
      if (this.vehicles.some((v) => v.active && Math.hypot(v.x - from.x, v.z - from.z) < 12)) continue;
      if (mine.some((o) => o.leave && Math.hypot(o.leave.x - from.x, o.leave.z - from.z) < 14)) continue;
      const pts = [from, ...path.pts.filter((q) => q.z > -16 || q.x < EXIT_LANE_X - 0.5).map((q) => lotToWorld(lot, q.x, q.z))];
      c.leave = { run: startRun(pts), rev: 0, hold: -1, d: 0, v: 7, x: from.x, y: 0, z: from.z, heading: yaw, spin: 0, steer: 0, inbound: true, appear: 0 };
    }
    if (this.passedLot.size > 400) this.passedLot.clear();
  }

  /** A car out of a car park becomes one of the traffic's, in lane `lane` of street (axis, dir, road) at `s`. */
  private joinTraffic(c: ParkedCar, axis: 'x' | 'z', dir: 1 | -1, road: number, lane: number, s: number, speed: number): boolean {
    const slot = this.allocate(c.type);
    if (slot === null) return false;
    // (the shared world counts in the traffic's paints: the nearest one)
    const paints = PAINTS[c.type];
    let paint = 0, best = Infinity;
    const want = new THREE.Color(c.paint);
    paints.forEach((hex, i) => {
      const k = new THREE.Color(hex);
      const d = (k.r - want.r) ** 2 + (k.g - want.g) ** 2 + (k.b - want.b) ** 2;
      if (d < best) {
        best = d;
        paint = i;
      }
    });
    const { x, z } = this.lanePos(axis, dir, road, lane, s);
    const cruise = carCruise(c.type, 'city', Math.random(), Math.random());
    const homeLane = laneForCruise(cruise, 'city') === 'left' ? LANE_INNER_CENTER : LANE_OUTER_CENTER;
    this.vehicles.push({
      id: this.nextId++, paint,
      active: true, type: c.type, slot, highway: false, axis, dir, road, lane, s,
      hs: 0, hLane: 0, hDir: 1,
      turning: false, bez: null, bezT: 0, bezLen: 1, nextAxis: axis, nextDir: dir, nextRoad: road,
      lastIntersection: '', speed: Math.max(1.5, speed), cruise, x, z, heading: this.headingOf(axis, dir), honk: 0,
      laneTarget: lane, hLaneTarget: 0, blockedT: 0, honkCooldown: 0, color: c.color.clone(),
      stopDone: '', stopWait: 0, stuckT: 0, appear: 1, vanish: 0, siren: 0, spin: c.leave?.spin ?? 0, homeLane,
    });
    return true;
  }

  // ---------------------------------------------------------------------------
  // Gas stations (data/gasStations): cars of the street that go and fill up
  // ---------------------------------------------------------------------------
  /** Stations a player came near (their first cars put at the pumps). */
  private stocked = new Set<string>();
  private lastGasCheck = 0;
  private gasStarted = false;
  /** Cars that turned in, filled up, drove off (tests). */
  readonly gasCount = { in: 0, fuelled: 0, out: 0 };
  /** The same at the washes. */
  readonly washCount = { in: 0, fuelled: 0, out: 0 };
  /** A bay taken by someone else: an NPC rider (PedestrianSystem). */
  private bayQuery: ((bay: string) => boolean) | null = null;
  setBayQuery(fn: (bay: string) => boolean) {
    this.bayQuery = fn;
  }
  /** The bays cars are in, or on their way to (their ids). */
  bayTaken(bay: string): boolean {
    if (this.shared === 'puppet') {
      // (the host's cars: known by where they are)
      const b = WASH_DRIVES.flatMap((w) => w.bays).find((w) => w.id === bay);
      return Boolean(b) && this.vehicles.some((v) => v.active && Math.abs(v.x - b!.x) < 2.5 && Math.abs(v.z - b!.z) < 9);
    }
    return this.vehicles.some((v) => v.active && ((v.gas && isWashDrive(v.gas.st) && v.gas.st.bays[v.gas.lane].id === bay && this.stillAt(v)) || (v.toSite && isWashDrive(v.toSite.st) && v.toSite.st.bays[v.toSite.lane].id === bay)));
  }
  /** A car at a wash is not yet out of its bay. */
  private stillAt(v: Vehicle): boolean {
    const G = v.gas!, b = (G.st as WashDrive).bays[G.lane];
    return G.phase !== 'out' || (Math.abs(v.x - b.x) < 2.5 && v.z - G.st.z > -9.6);
  }
  /** A bay a car can go to: no car, no rider, no player in it. */
  private bayFree(st: WashDrive, bay: number): boolean {
    const b = st.bays[bay];
    return !this.bayTaken(b.id) && !this.bayQuery?.(b.id) && this.nearestPlayer(b.x, b.z, [{ x: this.viewX, z: this.viewZ }, ...this.others]) > 5;
  }

  /** Metres left along the street before the end of the stretch where a car turns in to `st`; null: not on that street, in the near lane's direction, before it. */
  private gasAhead(v: Vehicle, st: GasStationDef): number | null {
    const l = gasToLocal(st, v.x, v.z);
    if (Math.abs(l.x - GAS_IN_LANE_X) > 6 || l.z > GAS_TRIGGER.z1 || l.z < -90) return null;
    if (Math.cos(v.heading - gasHeading(st, 0)) < 0.98) return null;
    return GAS_TRIGGER.z1 - l.z;
  }

  /** A stop of a station taken: a car there, on its way to it, or still pulling away in front of it. */
  private gasBusy(st: GasStationDef, lane: number, stop: number): boolean {
    if (isWashDrive(st)) return !this.bayFree(st, lane);
    return this.vehicles.some((v) => {
      if (v.active && v.toSite?.st === st && v.toSite.lane === lane && v.toSite.stop === stop) return true;
      const G = v.active ? v.gas : undefined;
      if (!G || G.st !== st || G.lane !== lane || G.stop !== stop) return false;
      return G.phase !== 'out' || gasToLocal(st, v.x, v.z).x > GAS_STOPS[0] - 6;
    });
  }

  /** The stations near the players: cars at the pumps when one comes into range, then cars of the streets around sent there. */
  private updateStations(centers: { x: number; z: number }[]) {
    if (this.now - this.lastGasCheck < 1 && this.gasStarted) return;
    this.lastGasCheck = this.now;
    for (const st of [...GAS_STATIONS, ...WASH_DRIVES]) {
      const wash = isWashDrive(st);
      const d = this.nearestPlayer(st.x, st.z, centers);
      if (d > GAS_ACTIVE + 60) this.stocked.delete(st.id);
      if (d > GAS_ACTIVE || this.cityTarget <= 0) continue;
      const want = Math.max(1, Math.min(wash ? WASH_CARS : GAS_CARS, Math.round(this.cityTarget / (wash ? 8 : 5))));
      if (!this.stocked.has(st.id)) {
        this.stocked.add(st.id);
        // (out of the player's sight, or as the game starts)
        if (wash) {
          if ((d > 60 || !this.gasStarted) && Math.random() < 0.85) this.spawnAtPump(st, Math.floor(Math.random() * st.bays.length), 0);
        } else if (d > 60 || !this.gasStarted) {
          const lane = Math.random() < 0.5 ? 0 : 1;
          this.spawnAtPump(st, lane, 0);
          if (want > 1 && Math.random() < 0.7) this.spawnAtPump(st, 1 - lane, 0);
          if (want > 2 && Math.random() < 0.4) this.spawnAtPump(st, lane, 1);
        }
      }
      if (onAvenue(st)) {
        // (its cars make up their minds as they come by: planSite; nobody there: one of the streets around goes)
        if (Math.random() < (wash ? 0.12 : 0.3)) this.sendToSite(st, centers);
        continue;
      }
      const mine = this.vehicles.filter((v) => v.active && (v.fuel?.st === st || (v.gas?.st === st && v.gas.phase !== 'out'))).length;
      if (mine >= want) continue;
      // the nearest car of the city's streets goes there next (straight on or turning, at its next junctions)
      let best: Vehicle | null = null, bd = GAS_PICK;
      for (const v of this.vehicles) {
        if (!v.active || v.highway || v.ramp || v.net || v.gas || v.fuel || v.fuelled || v.plow || v.trip || v.turning || v.turnPlan || v.vanish > 0 || v.siren > 0) continue;
        // (to a wash: the ones white with snow first)
        const dv = Math.hypot(v.x - st.x, v.z - st.z) * (wash ? 1 - 0.5 * (v.snow ?? 0) : 1);
        if (dv < bd) {
          bd = dv;
          best = v;
        }
      }
      if (!best) continue;
      best.fuel = { st, t: 0 };
      best.homeLane = LANE_OUTER_CENTER;
      best.homeT = 0;
    }
    this.gasStarted = true;
  }

  /** A car already filling up at a stop (the player just came near the station). */
  spawnAtPump(st: GasStationDef, lane: number, stop: number): boolean {
    const p = stopPose(st, lane, stop);
    if (this.gasBusy(st, lane, stop) || this.vehicles.some((v) => v.active && Math.hypot(v.x - p.x, v.z - p.z) < 6)) return false;
    const type = this.pickType();
    const slot = this.allocate(type);
    if (slot === null) return false;
    const paint = Math.floor(Math.random() * PAINTS[type].length);
    const cruise = carCruise(type, 'city', Math.random(), Math.random());
    const id = this.nextId++, total = stopTime(st, id);
    this.vehicles.push({
      id, paint, active: true, type, slot, highway: false, axis: 'x', dir: 1, road: 0, lane: LANE_OUTER_CENTER, s: 0,
      hs: 0, hLane: 0, hDir: 1,
      turning: true, bez: null, bezT: 0, bezLen: 1, nextAxis: 'x', nextDir: 1, nextRoad: 0,
      lastIntersection: '', speed: 0, cruise, x: p.x, z: p.z, heading: p.heading, honk: 0,
      laneTarget: LANE_OUTER_CENTER, hLaneTarget: 0, blockedT: 0, honkCooldown: 0, color: new THREE.Color(PAINTS[type][paint]),
      stopDone: '', stopWait: 0, stuckT: 0, appear: 1, vanish: 0, siren: 0,
      gas: { st, lane, stop, phase: 'fuel', run: startRun([p, p]), hold: 0, t: total * Math.random() * 0.8, total },
      ...(onAvenue(st) ? { turning: false, net: siteLane(st) } : {}),
    });
    return true;
  }

  /** A car looking for a pump, on the stretch of street where one turns in: to a free stop (true), or it drives on. */
  private turnInAtStation(v: Vehicle): boolean {
    const st = v.fuel!.st, l = gasToLocal(st, v.x, v.z);
    if (Math.abs(l.x - GAS_IN_LANE_X) > 1.2) return false; // (still in the far lane: round the block, unless it moves over)
    const free = isWashDrive(st) ? st.bays.map((_, i) => i).filter((i) => this.bayFree(st, i)) : [];
    const spot = isWashDrive(st) ? (free.length ? { lane: free[Math.floor(Math.random() * free.length)], stop: 0 } : null) : pickGasStop((lane, stop) => this.gasBusy(st, lane, stop), Math.random());
    if (!spot) {
      v.fuel = undefined;
      return false;
    }
    v.gas = { st, ...spot, phase: 'in', run: startRun([{ x: v.x, z: v.z }, ...siteWayIn(st, spot.lane, spot.stop)]), hold: 0, t: 0, total: stopTime(st, v.id) };
    v.fuel = undefined;
    v.turnPlan = undefined;
    v.amber = undefined;
    // (out of the lanes: the others see it where it is, no longer as a car of the street)
    v.turning = true;
    v.turnSide = 'right';
    v.bez = null;
    this.countAt(st).in++;
    return true;
  }
  private countAt(st: GasStationDef) {
    return isWashDrive(st) ? this.washCount : this.gasCount;
  }

  /** Nobody at a wash or a station of a district: the nearest car (the ones white with snow first) sets off for it; none on the way: one comes along from further up the street. */
  private sendToSite(st: GasStationDef, centers: { x: number; z: number }[]) {
    if (this.vehicles.some((v) => v.active && (v.gas?.st === st || v.toSite?.st === st || (v.seekSite?.st === st && v.seekSite.until > this.now)))) return;
    const lane = siteLink(st);
    let best: Vehicle | null = null, bd = 320;
    for (const v of this.vehicles) {
      if (!v.active || v.net?.link.zone !== lane.zone || v.net.link.kind !== 'lane' || v.gas || v.toSite || v.seekSite || v.fuelled || v.plow || v.trip || v.vanish > 0 || v.net.link.len - v.net.along < (lane.zone === 'res' ? 40 : 15)) continue;
      // (along the streets: not one past it already, nor one that would have to go round a whole block)
      let way = v.net.link === lane ? siteFirst(st) - v.net.along : v.net.link.len - v.net.along;
      if (v.net.link === lane && way < 40) continue;
      for (let n = v.net.link === lane ? lane.from : v.net.link.to, k = 0; n !== lane.from; k++) {
        const hop = k < 6 && way < bd ? nextHop(n, lane.from) : null;
        if (!hop) {
          way = Infinity;
          break;
        }
        way += hop.len;
        n = hop.to;
      }
      way *= 1 - 0.4 * (v.snow ?? 0);
      if (way < bd) {
        bd = way;
        best = v;
      }
    }
    if (!best) {
      const from = siteFirst(st) - (110 + Math.random() * 70);
      const up = from > 6 ? { link: lane, along: from } : siteFeeders(st).map((l) => ({ link: l, along: l.len + from })).filter((q) => q.along > 6)[0];
      if (this.vehicles.length > this.cityTarget || !up || !this.spawnNet(centers, st, up)) return;
      best = this.vehicles[this.vehicles.length - 1];
    }
    best.seekSite = { st, until: this.now + 90 };
    best.washed?.delete(st.id);
    best.net!.next = this.pickNetLink(best.net!.link, best);
  }

  /** In a district: a car on an avenue coming up to a wash turns in there, now and then (the snowier, the likelier); into a gas station too (on its way home as well). */
  private planSite(v: Vehicle) {
    const st = siteAhead(v.net!);
    if (!st || v.plow || (v.trip && (v.trip !== 'home' || isWashDrive(st))) || v.siren > 0 || v.fuelled || v.gas || v.washed?.has(st.id)) return;
    const here = this.vehicles.filter((o) => o.active && (o.toSite?.st === st || (o.gas?.st === st && o.gas.phase !== 'out'))).length;
    const lane = siteDist(st, v.net!), at0 = siteFirst(st) + lane;
    // (decided from 60 m off, or on the way into the avenue)
    if (at0 > 60) return;
    // (at a station one at a time on the way in: two in the same lane stop in the order they come)
    if (!isWashDrive(st) && this.vehicles.some((o) => o.active && o.toSite?.st === st)) return;
    (v.washed ??= new Set()).add(st.id);
    const sent = v.seekSite?.st === st;
    v.seekSite = undefined;
    if (!isWashDrive(st)) {
      if (here >= GAS_CARS || (!sent && Math.random() > (here ? 0.4 : 0.8))) return;
      const spot = pickGasStop((l, k) => this.gasBusy(st, l, k), Math.random());
      if (!spot) return;
      const at = siteAlong(st, spot.lane), d = at + lane;
      if (d > 0.5 && (v.speed * v.speed - GAS_TURN_SPEED * GAS_TURN_SPEED) / 5 < d) v.toSite = { st, ...spot, at };
      return;
    }
    if (here >= WASH_CARS || (!sent && Math.random() > (here ? 0.3 : 0.85) + 0.4 * (v.snow ?? 0))) return;
    // a free bay it can still slow down for
    const free = st.bays.map((_, i) => i).filter((i) => {
      const d = siteAlong(st, i) + lane;
      return d > 0.5 && (v.speed * v.speed - GAS_TURN_SPEED * GAS_TURN_SPEED) / 5 < d && this.bayFree(st, i);
    });
    if (!free.length) return;
    const bay = free[Math.floor(Math.random() * free.length)];
    v.toSite = { st, lane: bay, stop: 0, at: siteAlong(st, bay) };
  }

  /** At the turn into the bay (or the pump lane) it goes to: off its lane (its place on the avenue afterwards already known). */
  private turnInAtSite(v: Vehicle) {
    const { st, lane, stop } = v.toSite!;
    v.toSite = undefined;
    v.gas = { st, lane, stop, phase: 'in', run: startRun([{ x: v.x, z: v.z }, ...siteWayIn(st, lane, stop)]), hold: 0, t: 0, total: stopTime(st, v.id) };
    v.net = siteLane(st);
    this.countAt(st).in++;
  }

  /** Nothing coming along the avenue where a car leaves a site of a district. */
  private avenueFree(v: Vehicle, player: { x: number; z: number }): boolean {
    const N = v.net!, p = linkPoint(N.link, N.along);
    const near = (x: number, z: number, speed: number) => {
      const ahead = (x - p.x) * p.dx + (z - p.z) * p.dz, lat = Math.abs(-(x - p.x) * p.dz + (z - p.z) * p.dx);
      return lat < 2.6 && ahead < 9 && ahead > -(16 + speed * 4);
    };
    return !this.vehicles.some((o) => o !== v && o.active && near(o.x, o.z, o.speed)) && !this.ridersNow().some((r) => near(r.x, r.z, r.speed * 0.5)) && !near(player.x, player.z, 0);
  }

  /** A car at a gas station: in to its stop, filling up, out to the street when there is a gap. */
  private updateGas(v: Vehicle, dt: number, player: { x: number; z: number; speed: number; mounted?: boolean }) {
    const G = v.gas!;
    v.stuckT = 0;
    if (v.honk > 0) v.honk -= dt;
    if (v.honkCooldown > 0) v.honkCooldown -= dt;
    if (G.phase === 'fuel') {
      v.speed = 0;
      G.t += dt;
      if (isWashDrive(G.st)) v.snow = Math.max(0, (v.snow ?? 0) - dt * 0.12);
      if (G.t < G.total) return;
      // (behind another car: it leaves first)
      if (G.stop > 0 && this.gasBusy(G.st, G.lane, 0)) return;
      const way = siteWayOut(G.st, G.lane, G.stop);
      G.run = startRun([{ x: v.x, z: v.z }, ...way.pts.slice(1)]);
      G.hold = way.hold;
      G.phase = 'out';
      if (isWashDrive(G.st)) v.snow = 0;
      this.countAt(G.st).fuelled++;
      if (Math.hypot(v.x - player.x, v.z - player.z) < 45) this.pullAwayQueue.push({ x: v.x, z: v.z, type: v.type });
    }
    const inbound = G.phase === 'in';
    let target = inbound ? Math.max(0.7, Math.min(GAS_TURN_SPEED, 0.6 + runLeft(G.run) * 0.5)) : LOT_SPEED;
    if (this.lotBlocked(v.x, v.z, v.heading, DIMS[v.type].l / 2 + 1.6 + v.speed, player, undefined, false) || this.carOnWay(v, G.run)) {
      target = 0;
      v.blockedT += dt;
      // (honks at the player standing in the way)
      if (v.blockedT > 2.5 && Math.hypot(v.x - player.x, v.z - player.z) < 8) this.tryHonk(v, 'blocked');
    } else v.blockedT = 0;
    // (held up for good, someone standing in the driveway: cleared as in a jam)
    v.stuckT = v.blockedT;
    const pts = G.run.pts, end = pts[pts.length - 1], before = pts[pts.length - 2];
    const h = Math.atan2(end.x - before.x, end.z - before.z);
    const axis: 'x' | 'z' = Math.abs(Math.sin(h)) > 0.5 ? 'x' : 'z';
    const dir = (axis === 'x' ? Math.sign(Math.sin(h)) : Math.sign(Math.cos(h))) as 1 | -1;
    const road = Math.round((axis === 'x' ? end.z : end.x) / BLOCK_SIZE) * BLOCK_SIZE;
    const s = axis === 'x' ? end.x : end.z;
    if (!inbound && G.run.i < G.hold) {
      const toHold = runDistTo(G.run, G.hold);
      // (one at a time out of the station, when nothing is coming in the street)
      if (!G.go && toHold < 3) G.go = (v.net ? this.avenueFree(v, player) : this.laneFreeFor(axis, dir, road, LANE_OUTER_CENTER, s, player)) && !this.vehicles.some((o) => o !== v && o.active && o.gas?.st === G.st && o.gas.go);
      if (!G.go && toHold < 4) target = Math.min(target, Math.max(0, toHold - 0.3));
    }
    v.speed = carSpeedStep(v.speed, target, dt);
    if (v.speed < 0.03 && target === 0) v.speed = 0;
    const done = advanceRun(G.run, v.speed * dt);
    const q = runPose(G.run);
    v.x = q.x;
    v.z = q.z;
    const dh = Math.atan2(Math.sin(q.heading - v.heading), Math.cos(q.heading - v.heading));
    v.heading += dh * Math.min(1, dt * 7);
    if (!done) return;
    if (inbound) {
      const p = stopPose(G.st, G.lane, G.stop);
      v.heading = p.heading;
      v.speed = 0;
      G.phase = 'fuel';
      G.t = 0;
      return;
    }
    // In the street: a car of the traffic again
    v.gas = undefined;
    v.fuelled = true;
    this.countAt(G.st).out++;
    if (v.net) {
      // (on the avenue again: its lane from there on)
      v.blockedT = 0;
      this.advanceNet(v, player);
      return;
    }
    v.turning = false;
    v.turnSide = undefined;
    v.axis = v.nextAxis = axis;
    v.dir = v.nextDir = dir;
    v.road = v.nextRoad = road;
    v.lane = v.laneTarget = LANE_OUTER_CENTER;
    v.homeLane = laneForCruise(v.cruise, 'city') === 'left' ? LANE_INNER_CENTER : LANE_OUTER_CENTER;
    v.homeT = 4;
    v.s = s;
    v.heading = this.headingOf(axis, dir);
    v.lastIntersection = '';
    v.stopDone = '';
    v.blockedT = 0;
  }

  /** Another car on the way `run` of car `v`, near enough to brake for (seen along the curve it drives, not straight ahead). */
  private carOnWay(v: Vehicle, run: PathRun): boolean {
    const me = DIMS[v.type], reach = me.l / 2 + 1.2 + v.speed * 0.6 + (v.speed * v.speed) / 5;
    const near = this.vehicles.filter((o) => o !== v && o.active && Math.abs(o.x - v.x) < 16 && Math.abs(o.z - v.z) < 16);
    if (!near.length) return false;
    const probe: PathRun = { pts: run.pts, i: run.i, u: run.u };
    advanceRun(probe, me.l / 2);
    for (let d = me.l / 2; d <= reach; d += 0.7) {
      const p = runPose(probe);
      for (const o of near) {
        const D = DIMS[o.type], s = Math.sin(o.heading), c = Math.cos(o.heading), dx = p.x - o.x, dz = p.z - o.z;
        if (Math.abs(dx * s + dz * c) < D.l / 2 + 0.3 && Math.abs(dx * c - dz * s) < D.w / 2 + me.w / 2) return true;
      }
      if (advanceRun(probe, 0.7)) break;
    }
    return false;
  }

  /** The cars stopped at the pumps now (their drivers and hoses: GasLife), mine or the host's. */
  pumpCars(): PumpCar[] {
    const out: PumpCar[] = [];
    for (const v of this.vehicles) {
      if (!v.active || v.vanish > 0) continue;
      if (v.gas && isWashDrive(v.gas.st)) continue;
      if (v.gas?.phase === 'fuel') out.push({ id: v.id, type: v.type, st: v.gas.st, lane: v.gas.lane, stop: v.gas.stop, t: v.gas.t, total: v.gas.total });
      else if (v.gasSeen !== undefined) {
        const at = gasStopAt(v.x, v.z);
        if (at) out.push({ id: v.id, type: v.type, ...at, t: v.gasSeen, total: fuelTimeOf(v.id) });
      }
    }
    return out;
  }

  /** Cars at the stations or on their way (tests, debug). */
  gasCars(): { id: number; st: string; phase: string; x: number; z: number; speed: number }[] {
    return this.vehicles.filter((v) => v.active && (v.gas || v.fuel)).map((v) => ({
      id: v.id, st: (v.gas?.st ?? v.fuel!.st).id, phase: v.gas?.phase ?? 'coming', x: +v.x.toFixed(1), z: +v.z.toFixed(1), speed: +v.speed.toFixed(1),
    }));
  }

  /** NPC riders (bikes, hoverboards; some ride on the road): cars follow them. */
  setRiderSource(fn: () => { x: number; z: number; heading: number; speed: number }[]) {
    this.riderSource = fn;
  }

  private ridersNow() {
    // The other players of a shared world ride in the lanes like NPC riders
    return (this.riderCache ??= [...(this.riderSource ? this.riderSource() : []), ...this.others]);
  }

  private flashAt(x: number, y: number, z: number) {
    const f = this.flashes.find((q) => q.t <= 0) ?? this.flashes.reduce((a, b) => (a.t < b.t ? a : b));
    f.t = 1;
    f.sprite.position.set(x, y, z);
    f.sprite.visible = true;
  }

  setDensity(city: number, highway: number) {
    this.cityTarget = Math.max(0, Math.min(90, Math.round(city)));
    this.highwayTarget = Math.max(0, Math.min(30, Math.round(highway)));
  }

  get activeCount() {
    return this.vehicles.filter((v) => v.active).length;
  }

  /** Every vehicle (tests, debug). */
  fleetNow() {
    return this.vehicles.filter((v) => v.active).map((v) => ({ id: v.id, type: v.type, taxi: isTaxi(v), x: v.x, y: v.y ?? 0, z: v.z, heading: v.heading, speed: v.speed, side: v.side ?? 0, call: Boolean(v.call), d: Math.hypot(v.x - this.viewX, v.z - this.viewZ) }));
  }

  getVehiclePositions(): { x: number; z: number; heading: number; id: number; speed: number; police: boolean }[] {
    return this.vehicles.filter((v) => v.active).map((v) => ({ x: v.x, z: v.z, heading: v.heading, id: v.id, speed: v.speed, police: v.type === 'police' }));
  }

  private allocate(type: VehicleType): number | null {
    const pool = (this.meshes[type] ?? this.makeMeshes(type)).free;
    return pool.length ? pool.pop()! : null;
  }

  private release(v: Vehicle) {
    this.meshes[v.type].free.push(v.slot);
    v.active = false;
  }

  /** No police car drives around: the next car is more often one (town and districts: a patrol is never far). */
  private get patrolMissing() {
    return !this.vehicles.some((v) => v.active && v.type === 'police');
  }
  private pickType(): VehicleType {
    if (this.forceType) return this.forceType;
    const r = Math.random();
    if (r > 0.65 && this.patrolMissing) return 'police';
    return r < 0.3 ? 'taxi' : r < 0.39 ? 'police' : r < 0.7 ? 'sedan' : r < 0.87 ? 'suv' : 'van';
  }

  /** Someone is too slow on the highway, going this way (1: up it, -1: down; 0: nobody): the next patrol comes from behind them. */
  patrolDue: 0 | 1 | -1 = 0;
  /** On the highway: fewer patrols (one every few kilometres; the radars watch it). */
  private pickHighwayType(): VehicleType {
    if (this.forceType) return this.forceType;
    if (this.patrolDue && !this.vehicles.some((v) => v.active && v.highway && v.type === 'police' && v.hDir === this.patrolDue)) return 'police';
    const r = Math.random();
    return r < 0.22 ? 'taxi' : r < 0.25 ? 'police' : r < 0.62 ? 'sedan' : r < 0.84 ? 'suv' : 'van';
  }

  /** Distance to the nearest player (me and the others of a shared world). */
  private nearestPlayer(x: number, z: number, centers: { x: number; z: number }[]): number {
    let d = Infinity;
    for (const c of centers) d = Math.min(d, Math.hypot(x - c.x, z - c.z));
    return d;
  }

  private spawnCity(px: number, pz: number, centers: { x: number; z: number }[] = [{ x: px, z: pz }]): boolean {
    const type = this.pickType();
    const slot = this.allocate(type);
    if (slot === null) return false;
    for (let attempt = 0; attempt < 8; attempt++) {
      const axis: 'x' | 'z' = Math.random() < 0.5 ? 'x' : 'z';
      const dir: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
      const along = axis === 'x' ? px : pz;
      const perp = axis === 'x' ? pz : px;
      const road = Math.max(-CITY_HALF, Math.min(CITY_HALF, Math.round((perp + (Math.random() - 0.5) * 420) / BLOCK_SIZE) * BLOCK_SIZE));
      let s = along + (Math.random() - 0.5) * 420;
      s = Math.max(-CITY_HALF + 14, Math.min(CITY_HALF - 14, s));
      // Keep away from intersections and from the player
      const rel = ((s % BLOCK_SIZE) + BLOCK_SIZE) % BLOCK_SIZE;
      if (rel < 16 || rel > BLOCK_SIZE - 16) continue;
      // the slow ones on the left lane, the fast ones on the right one
      const cruise = carCruise(type, 'city', Math.random(), Math.random());
      const lane = laneForCruise(cruise, 'city') === 'left' ? LANE_INNER_CENTER : LANE_OUTER_CENTER;
      const { x, z } = this.lanePos(axis, dir, road, lane, s);
      const d = Math.hypot(x - px, z - pz);
      if (d > 240 || this.nearestPlayer(x, z, centers) < 60) continue;
      if (this.vehicles.some((o) => o.active && Math.hypot(o.x - x, o.z - z) < 12)) continue;
      const paintIdx = Math.floor(Math.random() * PAINTS[type].length);
      const paint = PAINTS[type][paintIdx];
      this.vehicles.push({
        id: this.nextId++, paint: paintIdx,
        active: true, type, slot, highway: false, axis, dir, road, lane, s,
        hs: 0, hLane: 0, hDir: 1,
        turning: false, bez: null, bezT: 0, bezLen: 1, nextAxis: axis, nextDir: dir, nextRoad: road,
        lastIntersection: '', speed: cruise * 0.8, cruise, x, z, heading: this.headingOf(axis, dir), honk: 0,
        laneTarget: lane, hLaneTarget: 0, blockedT: 0, honkCooldown: 0, color: new THREE.Color(paint),
        stopDone: '', stopWait: 0, stuckT: 0, appear: 0, vanish: 0, siren: 0, homeLane: lane,
      });
      this.onSpawned(x, z);
      return true;
    }
    this.meshes[type].free.push(slot);
    return false;
  }

  private spawnHighway(px: number, pz: number, centers: { x: number; z: number }[] = [{ x: px, z: pz }]): boolean {
    const type = this.pickHighwayType();
    const slot = this.allocate(type);
    if (slot === null) return false;
    const ps = getHighwayS(px, pz);
    for (let attempt = 0; attempt < 6; attempt++) {
      const due = type === 'police' ? this.patrolDue : 0;
      const hs = ps + (due ? -due : Math.random() < 0.5 ? 1 : -1) * (80 + Math.random() * 220);
      // (the highway is a line: not where the carriageways draw together at either end)
      if (hs < HW_START + 260 || hs > HIGHWAY_LENGTH - 260) continue;
      const hDir: 1 | -1 = due || (Math.random() < 0.5 ? 1 : -1);
      // 60 to 150 km/h, each driver their own pace: the slow ones on the left lane, the fast ones on the right one
      const cruise = carCruise(type, 'highway', Math.random(), Math.random());
      const home = HW_LANE_OFFSETS[laneForCruise(cruise, 'highway') === 'left' ? 0 : 1];
      const hLane = home * hDir;
      const p = getHighwayPointAtS(hs, hLane);
      if (this.nearestPlayer(p.x, p.z, centers) < 70) continue;
      if (this.vehicles.some((o) => o.active && (o.highway || o.chase) && Math.hypot(o.x - p.x, o.z - p.z) < (o.chase ? 60 : 25))) continue;
      const paintIdx = Math.floor(Math.random() * PAINTS[type].length);
      this.vehicles.push({
        id: this.nextId++, paint: paintIdx,
        active: true, type, slot, highway: true, axis: 'x', dir: 1, road: 0, lane: 0, s: 0,
        hs, hLane, hDir, turning: false, bez: null, bezT: 0, bezLen: 1, nextAxis: 'x', nextDir: 1, nextRoad: 0,
        lastIntersection: '', speed: cruise, cruise, x: p.x, z: p.z, heading: 0, honk: 0,
        laneTarget: 0, hLaneTarget: hLane, blockedT: 0, honkCooldown: 0,
        color: new THREE.Color(PAINTS[type][paintIdx]),
        stopDone: '', stopWait: 0, stuckT: 0, appear: 0, vanish: 0, siren: 0, homeLane: home,
        // (towards Les Érables: most of them are going home; towards the city: some live there, on their way into town)
        trip: hDir > 0 ? (Math.random() < CITY_TO_HOME ? 'home' : undefined) : Math.random() < ERABLES_TO_CITY ? 'city' : undefined,
      });
      this.spawnIntoRest(this.vehicles[this.vehicles.length - 1], centers);
      this.spawnIntoUTurn(this.vehicles[this.vehicles.length - 1], centers);
      this.onSpawned(p.x, p.z);
      return true;
    }
    this.meshes[type].free.push(slot);
    return false;
  }

  /**
   * A car that appears in the right-hand lane where the slip road of a rest
   * area leaves it is, as often as those that drive by, one that is stopping
   * there: it appears on the slip road (seen from the car park, cars keep
   * coming in although the highway's cars appear nearer than its start).
   */
  private spawnIntoRest(v: Vehicle, centers: { x: number; z: number }[]) {
    if (this.forceType) return; // (a snowplow being made: it does not stop)
    if (Math.abs(Math.abs(v.hLane) - HW_LANE_OFFSETS[1]) > 0.3 || Math.random() > REST_STOP_SHARE) return;
    for (let k = 0; k < REST_AREAS.length; k++) {
      const r = REST_AREAS[k];
      if (r.side !== v.hDir) continue;
      const along = (v.hs - (r.s - r.side * (REST.reach + 60))) * v.hDir;
      const link = NET_LINKS.find((l) => l.rest === r && l.exit);
      if (!link || along < 0 || along > link.len - 8) continue;
      const taken = new Set(this.vehicles.filter((o) => o.active && o.park?.area === r).map((o) => o.park!.bay));
      const free = restFreeBays(k).filter((t) => !taken.has(t));
      const q = linkPoint(link, along);
      if (!free.length || this.nearestPlayer(q.x, q.z, centers) < 70 || this.vehicles.some((o) => o !== v && o.active && Math.hypot(o.x - q.x, o.z - q.z) < 14)) return;
      v.highway = false;
      v.net = { link, along };
      v.park = { area: r, bay: free[Math.floor(Math.random() * free.length)], k: 0, wait: 0 };
      v.speed = Math.max(6, 24 - along * 0.075);
      v.x = q.x;
      v.z = q.z;
      v.heading = Math.atan2(q.dx, q.dz);
      return;
    }
  }

  /**
   * The same at the U-turns of km 10: a car that appears beside one, going
   * the way it serves, is now and then one already going round it (seen from
   * the loop, cars keep coming round).
   */
  private spawnIntoUTurn(v: Vehicle, centers: { x: number; z: number }[]) {
    if (this.forceType || !v.highway || v.trip !== undefined || v.park) return;
    const u = utLinks().find((q) => q.dir === v.hDir && (v.hs - q.hw0) * q.dir >= 0 && (v.hs - q.s) * q.dir <= 150);
    if (!u || Math.random() > UT_SHARE * 2) return;
    const l = u.l;
    const along = Math.random() * (l.len - 120);
    const q = linkPoint(l, along);
    if (this.nearestPlayer(q.x, q.z, centers) < 70 || this.vehicles.some((o) => o !== v && o.active && Math.hypot(o.x - q.x, o.z - q.z) < 25)) return;
    v.highway = false;
    v.net = { link: l, along };
    v.speed = UT_SPEED;
    v.x = q.x;
    v.z = q.z;
    v.heading = Math.atan2(q.dx, q.dz);
    // (its height: followed from the start of the way, which climbs onto the bridge)
    let y = getGroundHeight(l.pts[0].x, l.pts[0].z);
    for (let i = 1; i <= q.i; i++) y = getGroundHeight(l.pts[i].x, l.pts[i].z, y);
    v.y = y;
    this.settle(v);
  }

  /** A car somewhere between the city's gate and the highway, on its way out or in. */
  private spawnRamp(k: number, centers: { x: number; z: number }[]): boolean {
    const type = this.pickType();
    const slot = this.allocate(type);
    if (slot === null) return false;
    const up = Math.random() < 0.5;
    const pts = up ? rampUpRoute(k).pts : rampDownRoute(k).pts;
    const run = startRun(pts);
    const total = runLeft(run);
    advanceRun(run, total * (0.15 + Math.random() * 0.6));
    const p = runPose(run);
    if (this.nearestPlayer(p.x, p.z, centers) < 70 || this.vehicles.some((o) => o.active && Math.hypot(o.x - p.x, o.z - p.z) < 30)) {
      this.meshes[type].free.push(slot);
      return false;
    }
    const paintIdx = Math.floor(Math.random() * PAINTS[type].length);
    const v: Vehicle = {
      id: this.nextId++, paint: paintIdx,
      active: true, type, slot, highway: false, axis: 'x', dir: 1, road: 0, lane: 0, s: 0,
      hs: 0, hLane: 0, hDir: -1, turning: false, bez: null, bezT: 0, bezLen: 1, nextAxis: 'x', nextDir: 1, nextRoad: 0,
      lastIntersection: '', speed: RAMP_SPEED * 0.9, cruise: RAMP_SPEED, x: p.x, z: p.z, heading: p.heading, honk: 0,
      laneTarget: 0, hLaneTarget: 0, blockedT: 0, honkCooldown: 0,
      color: new THREE.Color(PAINTS[type][paintIdx]),
      stopDone: '', stopWait: 0, stuckT: 0, appear: 0, vanish: 0, siren: 0,
    };
    if (up) v.ramp = { k, up: true, run, merge: rampUpRoute(k).merge, curveEnd: pts.length };
    else {
      this.enterRampDown(v, k);
      v.ramp!.run = run;
    }
    // (its height: followed from the start of the way, which climbs onto the bridge)
    let y = 0;
    for (let i = 0; i <= run.i; i++) y = getGroundHeight(pts[i].x, pts[i].z, y);
    v.y = y;
    this.vehicles.push(v);
    return true;
  }

  /** Outside the city the roads have hills and a bridge: the height of the road under the car and its slope. */
  private settle(v: Vehicle) {
    if (v.gas || (v.net && v.net.link.zone !== 'rest' && v.net.link.zone !== 'mountain' && v.net.link.zone !== 'ut' && v.net.link.zone !== 'yde') || isInCityArea(v.x, v.z) || insideResidential(v.x, v.z)) {
      // (up the driveway of a gas station or of a wash: its slab)
      v.y = driveHeight(v.x, v.z);
      v.pitch = 0;
      if (v.y > 0 && v.y < SIDEWALK_HEIGHT) {
        const fx = Math.sin(v.heading) * 1.4, fz = Math.cos(v.heading) * 1.4;
        v.pitch = Math.atan2(driveHeight(v.x + fx, v.z + fz) - driveHeight(v.x - fx, v.z - fz), 2.8);
      }
      return;
    }
    const y = getGroundHeight(v.x, v.z, v.y ?? 0);
    const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
    v.pitch = Math.atan2(getGroundHeight(v.x + fx * 2, v.z + fz * 2, y) - getGroundHeight(v.x - fx * 2, v.z - fz * 2, y), 4);
    v.y = y;
  }

  /** Snow falling now and lying on the ground (0 … 1, from the weather): the cars get white, and careful. */
  private snowFalling = 0;
  private snowCover = 0;
  /** Deep snow on the roads (0 … 1, after a blizzard until the plows clear it): everyone crawls (jams). */
  private snowDeep = 0;
  /** The rain falling now, the water it leaves standing on the roads, and how much of the snow it has turned to slush (0 … 1). */
  private rain = 0;
  private water = 0;
  private slush = 0;
  setRain(rain: number, water: number, slush: number) {
    this.rain = rain;
    this.water = water;
    this.slush = slush;
  }
  private ice = 0;
  private glaze = 0;
  /** The ice on the roads and the glaze of the freezing rain on the cars (0 … 1; systems/Climate). */
  setIce(ice: number, glaze: number) {
    this.ice = ice;
    this.glaze = glaze;
  }
  /** The ice on a car: thick on the parked ones, half as much on those that drive (their engine is warm). */
  private iceOn(o: { x: number; z: number }, driving: boolean): number {
    return this.glaze * (driving ? 0.45 : 0.8 + 0.2 * Math.abs(Math.sin(o.x * 2.1 + o.z * 1.3)));
  }
  /**
   * A car on a sheet of ice: its tail swings out as it turns or brakes, then
   * comes back. Only how it is drawn: it stays on its way.
   */
  private skidOf(v: Vehicle, dt: number): number {
    const on = this.ice > 0.05 && Math.abs(v.speed) > 2.5 ? iceAt(this.ice, v.x, v.z) : 0;
    if (!on && !v.skid) return 0;
    const k = (v.skid ??= { a: 0, v: 0, h: v.heading, sp: v.speed }), h = Math.min(0.05, dt);
    if (h > 0) {
      const turn = Math.atan2(Math.sin(v.heading - k.h), Math.cos(v.heading - k.h)) / h, slow = Math.max(0, (k.sp - v.speed) / h);
      const wild = Math.sin(this.now * 1.7 + v.id * 2.4) * Math.min(1, Math.abs(v.speed) / 12);
      const push = on * (Math.max(-1, Math.min(1, turn)) * 3.2 + wild * (0.55 + 0.5 * Math.min(4, slow)));
      k.v += (push - (on ? 7 : 26) * k.a - (on ? 2.4 : 8) * k.v) * h;
      k.a = Math.max(-0.26, Math.min(0.26, k.a + k.v * h));
    }
    k.h = v.heading;
    k.sp = v.speed;
    if (!on && Math.abs(k.a) < 0.003 && Math.abs(k.v) < 0.01) v.skid = undefined;
    return k.a;
  }
  setSnow(falling: number, cover: number, deep = 0) {
    this.snowFalling = falling;
    this.snowCover = cover;
    this.snowDeep = deep;
  }
  /** The snow on a car: building up while it snows (the wind of its speed sweeps some off), melting after. */
  private snowOn(v: Vehicle, dt: number) {
    // (new in the streets: as white as the weather has made the others)
    v.snow ??= this.snowCover * (0.55 + 0.4 * ((v.id * 0.618) % 1));
    if (v.wash?.phase === 'wash' || (v.gas?.phase === 'fuel' && isWashDrive(v.gas.st))) return;
    const most = 1 - 0.3 * Math.min(1, v.speed / 20);
    if (this.snowFalling > 0.1) {
      if (v.snow < most) v.snow = Math.min(most, v.snow + dt * 0.011 * this.snowFalling);
    } else v.snow = Math.max(0, v.snow - dt * (0.0045 + 0.03 * this.rain)); // (the rain washes it off)
  }
  /** The snow on a parked car: the ground's, a little more or less from one to the next. */
  private parkedSnow(x: number, z: number): number {
    return this.snowCover * (0.82 + 0.18 * Math.abs(Math.sin(x * 1.7 + z * 2.3)));
  }
  /** How much of its speed a car keeps in the snow (deep snow: 28 %), in slush and on a flooded road (12 % less); the plows keep theirs. */
  private snowSlow(v: Vehicle): number {
    return v.plow ? 1 : (1 - 0.72 * this.snowDeep) * (1 - 0.12 * Math.max(this.water, this.slush * this.snowCover)) * (1 - 0.3 * this.ice);
  }
  /** Snowplows wanted round each player (set by the engine: in a blizzard and after it). */
  plowsWanted = 0;
  /** Snowplows back in the depot since the start. */
  plowsBackHome = 0;
  /**
   * A snowplow going home at junction (ix, iz), moving along `axis` in `dir`:
   * the way out that is first on the shortest way through the streets to the
   * depot's street going west, past its gate (to the junction west of it).
   */
  depotTurn(ix: number, iz: number, axis: 'x' | 'z', dir: 1 | -1): 'straight' | 'left' | 'right' {
    return this.wayTo(ix, iz, axis, dir, { x: PLOW_DEPOT_PAST.x, z: PLOW_DEPOT_PAST.z, a: 'x', d: -1 });
  }

  /** The same to a gas station: along the street its cars turn in from (never by a left turn, which ends in the far lane). */
  gasTurn(st: GasStationDef, ix: number, iz: number, axis: 'x' | 'z', dir: 1 | -1): 'straight' | 'left' | 'right' {
    const past = gasToWorld(st, BLOCK_SIZE / 2, BLOCK_SIZE / 2), h = gasHeading(st, 0);
    const alongX = Math.abs(Math.sin(h)) > 0.5;
    return this.wayTo(ix, iz, axis, dir, { x: past.x, z: past.z, a: alongX ? 'x' : 'z', d: Math.sign(alongX ? Math.sin(h) : Math.cos(h)) as 1 | -1 }, true);
  }

  /** The way out of junction (ix, iz) that is first on the shortest way to junction `to`, reached going its way (`noLeft`: not by a left turn at the end). */
  private wayTo(ix: number, iz: number, axis: 'x' | 'z', dir: 1 | -1, to: { x: number; z: number; a: 'x' | 'z'; d: 1 | -1 }, noLeft = false): 'straight' | 'left' | 'right' {
    type St = { x: number; z: number; a: 'x' | 'z'; d: 1 | -1 };
    const goal = (n: St) => n.a === to.a && n.d === to.d && Math.abs(n.x - to.x) < 1 && Math.abs(n.z - to.z) < 1;
    const moves = (p: St): { c: 'straight' | 'left' | 'right'; n: St }[] => {
      const out: { c: 'straight' | 'left' | 'right'; n: St }[] = [];
      for (const c of ['straight', 'left', 'right'] as const) {
        const a: 'x' | 'z' = c === 'straight' ? p.a : p.a === 'x' ? 'z' : 'x';
        // (the same sides as turnDir: moving +x, right is +z; moving +z, right is -x)
        const d = (c === 'straight' ? p.d : p.a === 'z' ? (c === 'right' ? -p.d : p.d) : c === 'right' ? p.d : -p.d) as 1 | -1;
        const n = { x: a === 'x' ? p.x + d * BLOCK_SIZE : p.x, z: a === 'z' ? p.z + d * BLOCK_SIZE : p.z, a, d };
        if (Math.abs(n.x) <= CITY_HALF && Math.abs(n.z) <= CITY_HALF && !(noLeft && c === 'left' && goal(n))) out.push({ c, n });
      }
      return out;
    };
    const key = (n: St) => `${n.x},${n.z},${n.a},${n.d}`;
    let best: 'straight' | 'left' | 'right' = 'straight', bestSteps = Infinity;
    for (const first of moves({ x: ix, z: iz, a: axis, d: dir })) {
      // breadth-first from there (the grid is 21 × 21 junctions: quick)
      let front = [first.n], steps = 1;
      const seen = new Set([key(first.n)]);
      while (front.length && steps < bestSteps) {
        if (front.some(goal)) break;
        const next: St[] = [];
        for (const p of front) for (const m of moves(p)) {
          const k = key(m.n);
          if (!seen.has(k)) {
            seen.add(k);
            next.push(m.n);
          }
        }
        front = next;
        steps++;
      }
      if (front.some(goal) && steps < bestSteps) {
        bestSteps = steps;
        best = first.c;
      }
    }
    return best;
  }
  /** Snowplows within 400 m of a player. */
  private plowsNear(c: { x: number; z: number }): number {
    return this.vehicles.filter((v) => v.active && v.plow && Math.abs(v.x - c.x) < 400 && Math.abs(v.z - c.z) < 400).length;
  }
  /** The snowplows on the roads now: where they are (drawn by SnowPlowModel). */
  plows(): { x: number; y: number; z: number; heading: number; speed: number; pitch: number; appear: number; left: boolean }[] {
    return this.vehicles.filter((v) => v.active && v.plow).map((v) => ({ x: v.x, y: v.y ?? 0, z: v.z, heading: v.heading, speed: v.speed, pitch: v.pitch ?? 0, appear: v.appear < 1 ? v.appear : 1 - Math.min(1, v.vanish), left: this.inLeftLane(v) }));
  }
  /**
   * In the left lane (the highway's fast lane, the inner lane in town): a
   * snowplow there turns its blade to throw the snow to the left (else to the right).
   */
  private inLeftLane(v: Vehicle): boolean {
    if (v.net || v.ramp) return false;
    if (v.highway) return Math.abs(v.hLane) < (HW_LANE_OFFSETS[0] + HW_LANE_OFFSETS[1]) / 2;
    return Math.abs(v.lane) < (LANE_INNER_CENTER + LANE_OUTER_CENTER) / 2;
  }
  /** The next car spawned is this type (a snowplow: drawn over a van's place). */
  forceType: VehicleType | null = null;
  /**
   * The car just spawned made a snowplow: 60 km/h (less where the road is
   * slower: town, Les Érables, the ramps), in the right / outer lane, going
   * nowhere in particular — on any road: town, highway, ramps, mountain, Les Érables.
   */
  private makePlow(v: Vehicle) {
    v.plow = true;
    v.cruise = v.net || v.ramp ? Math.min(PLOW_SPEED, v.cruise) : PLOW_SPEED;
    v.speed = Math.min(v.speed, v.cruise);
    v.trip = undefined;
    v.homeNode = undefined;
    if (v.highway) v.homeLane = HW_LANE_OFFSETS[1];
    else v.homeLane = LANE_OUTER_CENTER;
  }
  /** A car's speed on a new road (a snowplow: never above its 60 km/h). */
  private cruiseOf(v: Vehicle, zone: Parameters<typeof carCruise>[1]): number {
    const c = carCruise(v.type, zone, Math.random(), Math.random());
    return v.plow ? Math.min(PLOW_SPEED, c) : c;
  }
  /** How slippery it is under a car (0 dry … 1 packed snow or ice): the snow on the ground, the water of hard rain, the ice, the snowy mountain road. */
  private slipOf(v: Vehicle): number {
    const mt = v.net?.link.zone === 'mountain' ? roadSnowAt(v.y ?? 0) : 0;
    return Math.max(this.snowCover * (0.8 + 0.2 * this.slush), this.water * 0.5, this.ice, mt);
  }
  /** Wash stations of the way up: where their bay is along the lane going up (found once). */
  private washAlong: Map<string, { link: NetLink; along: number }> | null = null;
  private washSpots(): Map<string, { link: NetLink; along: number }> {
    if (this.washAlong) return this.washAlong;
    const m = new Map<string, { link: NetLink; along: number }>();
    const up = NET_LINKS.find((l) => l.zone === 'mountain' && l.kind === 'lane' && l.pts.length > 100 && Math.hypot(l.pts[0].x - ERABLES.x, l.pts[0].z - ERABLES.z) < 700);
    if (up) for (const w of WASH_STATIONS) {
      if (w.summit) continue;
      const h = nearestOnNet(w.x, w.z, { reach: 40, filter: (l) => l === up });
      if (h) m.set(w.id, { link: up, along: h.along });
    }
    this.washAlong = m;
    return m;
  }
  /** Cars at a wash station's bay right now (the builder shows the spray). */
  washBusy(): Set<string> {
    const out = new Set<string>();
    for (const v of this.vehicles) {
      if (!v.active || v.vanish > 0) continue;
      if (v.wash?.phase === 'wash') out.add(v.wash.st.id);
      else if (v.gas?.phase === 'fuel' && isWashDrive(v.gas.st)) out.add(v.gas.st.bays[v.gas.lane].id);
      else if (this.shared === 'puppet' && v.speed < 0.3) {
        // (a car of the host's game standing in a bay)
        const at = washBayAt(v.x, v.z);
        if (at) out.add(at.st.bays[at.bay].id);
      }
    }
    return out;
  }

  /** A car on the mountain road near a rider: going up or coming down, 70 to 160 m away. */
  private spawnMountain(c: { x: number; z: number }, centers: { x: number; z: number }[]): boolean {
    const h = mtProject(c.x, c.z, 260);
    if (!h) return false;
    const lanes = NET_LINKS.filter((l) => l.zone === 'mountain' && l.kind === 'lane' && l.len > 1000);
    if (!lanes.length) return false;
    const link = lanes[Math.floor(Math.random() * lanes.length)];
    const ds = (Math.random() < 0.5 ? -1 : 1) * (70 + Math.random() * 90);
    const pos = mtProject(c.x, c.z, 260)!;
    const q = nearestOnNet(pos.x, pos.z, { reach: 30, filter: (l) => l === link });
    if (!q) return false;
    const along = Math.max(10, Math.min(link.len - 10, q.along + ds));
    const p = linkPoint(link, along);
    if (this.nearestPlayer(p.x, p.z, centers) < 55 || this.vehicles.some((o) => o.active && Math.hypot(o.x - p.x, o.z - p.z) < 25)) return false;
    const r = Math.random();
    const type: VehicleType = this.forceType ?? (r < 0.42 ? 'suv' : r < 0.8 ? 'sedan' : r < 0.95 ? 'van' : 'police');
    const slot = this.allocate(type);
    if (slot === null) return false;
    const paintIdx = Math.floor(Math.random() * PAINTS[type].length);
    const cruise = carCruise(type, 'mountain', Math.random(), Math.random());
    const y = getGroundHeight(p.x, p.z);
    this.vehicles.push({
      id: this.nextId++, paint: paintIdx,
      active: true, type, slot, highway: false, axis: 'x', dir: 1, road: 0, lane: 0, s: 0,
      hs: 0, hLane: 0, hDir: 1, turning: false, bez: null, bezT: 0, bezLen: 1, nextAxis: 'x', nextDir: 1, nextRoad: 0,
      lastIntersection: '', speed: cruise * 0.8, cruise, x: p.x, z: p.z, heading: Math.atan2(p.dx, p.dz), honk: 0,
      laneTarget: 0, hLaneTarget: 0, blockedT: 0, honkCooldown: 0,
      color: new THREE.Color(PAINTS[type][paintIdx]),
      stopDone: '', stopWait: 0, stuckT: 0, appear: 0, vanish: 0, siren: 0,
      net: { link, along }, y,
    });
    return true;
  }

  /** The hour of the day (0 … 24): the rush hours of Yaoundé. */
  hour = 12;
  /**
   * The cars of Yaoundé round a player: as many as its streets carry in life
   * at that hour (cars per km by class of street), within what the quality
   * lets us draw; four in ten are the yellow shared taxis.
   */
  private fillYaounde(c: { x: number; z: number }, centers: { x: number; z: number }[]) {
    const st = ydeStreets();
    if (!st || Math.random() > 0.35) return;
    const near = ydeStreetsNear(c.x, c.z, 280).filter((e) => (st.fl[e] & Y_NET) !== 0 && st.len[e] > 14);
    let sum = 0;
    const load = near.map((e) => (sum += (st.len[e] / 1000) * YDE_CARS[st.k[e]]));
    const want = Math.min(this.cityTarget * 1.3, sum * (0.25 + 0.95 * ydeRush(this.hour)) * Math.min(1.2, this.cityTarget / 18));
    let here = 0;
    for (const v of this.vehicles) if (v.net?.link.zone === 'yde' && Math.abs(v.x - c.x) < 300 && Math.abs(v.z - c.z) < 300) here++;
    for (let n = 0; n < 2 && here < want; n++) {
      const r = Math.random() * sum, e = near[load.findIndex((q) => q >= r)];
      if (e === undefined) return;
      const link = yaoundeLane(e, st.fl[e] & Y_ONEWAY || Math.random() < 0.5 ? 0 : 1);
      if (!link || link.len < 6) continue;
      const along = 2 + Math.random() * (link.len - 4), p = linkPoint(link, along), d = this.nearestPlayer(p.x, p.z, centers);
      if (d < 70 || Math.hypot(p.x - c.x, p.z - c.z) > 285 || this.vehicles.some((o) => o.active && Math.hypot(o.x - p.x, o.z - p.z) < 11)) continue;
      let { type, paint } = ydeVehicle(st.k[e], (st.fl[e] & Y_PAVED) !== 0, Math.hypot(p.x - YDE.x, p.z - YDE.z), Math.random(), Math.random());
      if (this.forceType || (st.k[e] <= 4 && Math.random() > 0.85 && this.patrolMissing)) [type, paint] = [this.forceType ?? 'police', 0];
      const slot = this.allocate(type);
      if (slot === null) continue;
      const pace = (0.82 + Math.random() * 0.36) * (isMoto(type) ? 1.12 : type === 'lorry' ? 0.75 : 1), seed = Math.random();
      const side = ydeHabit(type, ydeRoom(st.half[e], (st.fl[e] & Y_ONEWAY) !== 0, DIMS[type].w).right, seed);
      this.vehicles.push({
        id: this.nextId++, paint, active: true, type, slot, highway: false, axis: 'x', dir: 1, road: 0, lane: 0, s: 0,
        hs: 0, hLane: 0, hDir: 1, turning: false, bez: null, bezT: 0, bezLen: 1, nextAxis: 'x', nextDir: 1, nextRoad: 0,
        lastIntersection: '', speed: ydeFlow(e) * pace * 0.8, cruise: pace, x: p.x, z: p.z, heading: Math.atan2(p.dx, p.dz), honk: 0,
        laneTarget: 0, hLaneTarget: 0, blockedT: 0, honkCooldown: 0, color: new THREE.Color(PAINTS[type][paint]),
        stopDone: '', stopWait: 0, stuckT: 0, appear: 0, vanish: 0, siren: 0, net: { link, along }, y: 0,
        seed, side, sideTo: side, nextCall: this.now + Math.random() * 25,
      });
      here++;
    }
  }
  private dakarSegments(x: number, z: number, reach: number) {
    const source = this.dakarRoadSource;
    if (!source) return [];
    const out: { road: DakarRoadSegment; ax: number; az: number; bx: number; bz: number; length: number }[] = [];
    for (const road of source(x, z, reach)) {
      if (road.kind > 5 || !(road.flags & 4)) continue;
      let ax = road.points[0]?.x, az = road.points[0]?.z, length = 0;
      for (let i = 1; i < road.points.length; i++) {
        const b = road.points[i], a = road.points[i - 1];
        length += Math.hypot(b.x - a.x, b.z - a.z);
        if (length < 45 && i < road.points.length - 1) continue;
        if (ax !== undefined && az !== undefined && length >= 28) {
          const mx = (ax + b.x) / 2, mz = (az + b.z) / 2;
          const chord = Math.hypot(b.x - ax, b.z - az);
          if (chord >= 28 && Math.hypot(mx - x, mz - z) <= reach + chord / 2) out.push({ road, ax, az, bx: b.x, bz: b.z, length: chord });
        }
        ax = b.x;
        az = b.z;
        length = 0;
      }
    }
    return out;
  }

  private fillDakar(c: { x: number; z: number }, centers: { x: number; z: number }[]) {
    if (this.cityTarget <= 0 || Math.random() > 0.4) return;
    const roads = this.dakarSegments(c.x, c.z, 300);
    if (!roads.length) return;
    let here = this.vehicles.filter((v) => v.dakar && Math.abs(v.x - c.x) < 330 && Math.abs(v.z - c.z) < 330).length;
    const want = Math.min(this.cityTarget * 1.1, Math.max(3, roads.reduce((sum, road) => sum + road.length, 0) / 120));
    for (let n = 0; n < 2 && here < want; n++) {
      const segment = roads[Math.floor(Math.random() * roads.length)], road = segment.road;
      const dir: 1 | -1 = road.flags & 2 || Math.random() < 0.5 ? 1 : -1;
      const t = 0.15 + Math.random() * 0.7, dx = (segment.bx - segment.ax) / segment.length * dir, dz = (segment.bz - segment.az) / segment.length * dir;
      const lane = dakarLane(road.width);
      const x = segment.ax + (segment.bx - segment.ax) * t - dz * lane;
      const z = segment.az + (segment.bz - segment.az) * t + dx * lane;
      if (this.nearestPlayer(x, z, centers) < 65 || this.vehicles.some((v) => v.active && Math.hypot(v.x - x, v.z - z) < 14)) continue;
      let { type, paint } = dakarVehicle(road.kind, (road.flags & 1) !== 0, Math.hypot(x - DKR_PLATEAU.x, z - DKR_PLATEAU.z), Math.random(), Math.random());
      if (this.forceType) [type, paint] = [this.forceType, 0];
      const slot = this.allocate(type);
      if (slot === null) return;
      // (a cart goes at a horse's trot; the motorcycles quicker than the rest)
      const cruise = type === 'charrette' ? 2.2 + Math.random() * 1.2 : carCruise(type, 'city', Math.random(), Math.random()) * (isMoto(type) ? 1.1 : 1);
      this.vehicles.push({
        id: this.nextId++, paint, active: true, type, slot, highway: false, axis: 'x', dir: 1, road: 0, lane: 0, s: 0,
        hs: 0, hLane: 0, hDir: 1, turning: false, bez: null, bezT: 0, bezLen: 1, nextAxis: 'x', nextDir: 1, nextRoad: 0,
        lastIntersection: '', speed: cruise * 0.65, cruise, x, z, heading: Math.atan2(dx, dz), honk: 0,
        laneTarget: 0, hLaneTarget: 0, blockedT: 0, honkCooldown: 0, color: new THREE.Color(PAINTS[type][paint]),
        stopDone: '', stopWait: 0, stuckT: 0, appear: 0, vanish: 0, siren: 0,
        dakar: { ax: segment.ax, az: segment.az, bx: segment.bx, bz: segment.bz, t, dir, lane },
      });
      here++;
    }
  }

  /** A street going on from (x, z), not the one just driven: the straightest of a few, or none (a dead end). */
  private dakarOnward(x: number, z: number, heading: number): Vehicle['dakar'] | null {
    let best: Vehicle['dakar'] | null = null, score = -0.6;
    for (const s of this.dakarSegments(x, z, 30)) {
      for (const dir of [1, -1] as const) {
        // (a one-way only along its points)
        if (dir < 0 && s.road.flags & 2) continue;
        const sx = dir > 0 ? s.ax : s.bx, sz = dir > 0 ? s.az : s.bz;
        if (Math.hypot(sx - x, sz - z) > 6) continue;
        const turn = Math.cos(Math.atan2(dir * (s.bx - s.ax), dir * (s.bz - s.az)) - heading) + Math.random() * 0.9;
        if (turn > score) {
          score = turn;
          best = { ax: s.ax, az: s.az, bx: s.bx, bz: s.bz, t: dir > 0 ? 0 : 1, dir, lane: dakarLane(s.road.width) };
        }
      }
    }
    return best;
  }

  private updateDakar(v: Vehicle, dt: number) {
    let road = v.dakar!;
    const length = Math.hypot(road.bx - road.ax, road.bz - road.az) || 1;
    const ux = (road.bx - road.ax) / length, uz = (road.bz - road.az) / length;
    const makePose = (t: number, dir: 1 | -1) => ({
      x: road.ax + (road.bx - road.ax) * t - uz * road.lane * dir,
      z: road.az + (road.bz - road.az) * t + ux * road.lane * dir,
    });
    const endT = road.dir > 0 ? 1 : 0, end = makePose(endT, road.dir);
    const heading = Math.atan2(ux * road.dir, uz * road.dir);
    let target = v.cruise;
    for (const other of this.vehicles) {
      if (other === v || !other.active || !other.dakar) continue;
      const dx = other.x - v.x, dz = other.z - v.z;
      const ahead = dx * Math.sin(heading) + dz * Math.cos(heading);
      const lateral = -dx * Math.cos(heading) + dz * Math.sin(heading);
      if (ahead > 0 && ahead < 20 && Math.abs(lateral) < (DIMS[v.type].w + DIMS[other.type].w) * 0.6) {
        target = Math.min(target, Math.max(0, other.speed + (ahead - DIMS[v.type].l / 2 - 3) * 0.5));
      }
    }
    v.speed = carSpeedStep(v.speed, target, dt);
    const current = makePose(road.t, road.dir), distance = Math.hypot(end.x - current.x, end.z - current.z);
    const travel = Math.min(distance, v.speed * dt);
    road.t = Math.max(0, Math.min(1, road.t + road.dir * travel / length));
    let p = makePose(road.t, road.dir), nextHeading = heading;
    if (distance <= travel + 0.05) {
      const next = this.dakarOnward(road.dir > 0 ? road.bx : road.ax, road.dir > 0 ? road.bz : road.az, heading);
      if (next) {
        v.dakar = road = next;
        const l = Math.hypot(road.bx - road.ax, road.bz - road.az) || 1;
        nextHeading = Math.atan2(((road.bx - road.ax) / l) * road.dir, ((road.bz - road.az) / l) * road.dir);
        // (over to the new lane without a jump)
        p = { x: v.x + Math.sin(nextHeading) * travel, z: v.z + Math.cos(nextHeading) * travel };
      } else {
        road.dir = road.dir === 1 ? -1 : 1;
        p = makePose(road.t, road.dir);
        nextHeading = heading + Math.PI;
      }
    }
    v.x = p.x;
    v.z = p.z;
    const turn = Math.atan2(Math.sin(nextHeading - v.heading), Math.cos(nextHeading - v.heading));
    v.steer = Math.max(-0.45, Math.min(0.45, turn * 1.5));
    v.heading += turn * Math.min(1, dt * 5);
    v.spin = (v.spin ?? 0) + travel / WHEEL_RADIUS;
  }

  /** Whoever waits at the roadside for a taxi (the people's system says who), and who has just got in one. */
  hailing: (() => { id: number; x: number; z: number }[]) | null = null;
  onBoard: ((id: number, x: number, z: number) => void) | null = null;
  /**
   * How a vehicle of Yaoundé uses the street: the motorcycles along the edge
   * and between the cars, everyone round whoever stands at the roadside, the
   * taxis over to the edge for a passenger. Returns the speed it may go at.
   */
  private useStreet(v: Vehicle, dt: number, link: NetLink, left: number, target: number, gap: { dist: number; speed: number }, player: { x: number; z: number; speed: number; heading?: number }): number {
    const st = ydeStreets()!, e = link.street!, me = DIMS[v.type], moto = isMoto(v.type);
    const room = ydeRoom(st.half[e], (st.fl[e] & Y_ONEWAY) !== 0, me.w);
    const lane = link.kind === 'lane', habit = ydeHabit(v.type, room.right, v.seed ?? 0.5);
    if (v.call) {
      v.call.left -= dt * (v.speed < 0.6 ? 1 : 0.15);
      v.stuckT = 0;
      if (v.call.who && lane && v.speed < 0.5 && v.call.left < 3) {
        // (in by the door on their side)
        this.onBoard?.(v.call.who, v.x - Math.cos(v.heading) * 0.95 - Math.sin(v.heading) * 0.6, v.z + Math.sin(v.heading) * 0.95 - Math.cos(v.heading) * 0.6);
        v.call.who = 0;
      }
      if (v.call.left <= 0 || !lane) {
        v.call = undefined;
        v.nextCall = this.now + 18 + Math.random() * 45;
        v.sideTo = habit;
      } else {
        v.sideTo = Math.min(room.right, 1.5);
        const to = v.call.at - v.net!.along;
        return Math.min(target, to < 0.4 ? 0 : Math.sqrt(2 * 2 * to));
      }
    } else if (lane && isTaxi(v) && this.now > (v.nextCall ?? 0) && left > 34 && v.speed > 2) {
      // someone waiting on this side, a little further on: over to them, with a short hoot
      const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
      for (const w of this.hailing?.() ?? []) {
        const dx = w.x - v.x, dz = w.z - v.z, ahead = dx * fx + dz * fz, right = -dx * fz + dz * fx;
        if (ahead < 12 || ahead > 30 || right < 0 || right > st.half[e] + 4 || this.vehicles.some((o) => o.call?.who === w.id)) continue;
        v.call = { left: 3 + Math.random() * 3.5, who: w.id, at: v.net!.along + ahead - 0.4 };
        this.hoot(v, player);
        break;
      }
    }
    // (now and then a taxi hoots at the people walking: a seat free)
    if (isTaxi(v) && Math.random() < dt * 0.02) this.hoot(v, player);
    if (!lane) {
      v.sideTo = Math.max(room.left, Math.min(room.right, moto ? habit : 0));
      return target;
    }
    // something slow in the way: round it, if there is room
    const slowed = gap.dist < me.l / 2 + 5 + v.speed * 1.6 && gap.speed < target * 0.75;
    if (slowed && left > 14 && (v.sideHold ?? 0) <= 0) {
      const all: Seen[] = [], fx = Math.sin(v.heading), fz = Math.cos(v.heading);
      const see = (x: number, z: number, h: number, sp: number, w: number, l: number) => {
        const dx = x - v.x, dz = z - v.z, ahead = dx * fx + dz * fz;
        if (Math.abs(ahead) < 60) all.push({ ahead, right: -dx * fz + dz * fx, w, l, v: sp * Math.cos(h - v.heading) });
      };
      for (const o of this.vehicles) if (o !== v && o.active && Math.abs(o.x - v.x) < 60 && Math.abs(o.z - v.z) < 60) see(o.x, o.z, o.heading, o.speed, DIMS[o.type].w, DIMS[o.type].l);
      see(player.x, player.z, player.heading ?? v.heading, player.speed, 0.8, 1);
      for (const r of this.ridersNow()) if (Math.abs(r.x - v.x) < 60 && Math.abs(r.z - v.z) < 60) see(r.x, r.z, r.heading, r.speed, 0.7, 1);
      const slow = all.filter((o) => o.ahead > 0 && Math.abs(o.right) < (o.w + me.w) / 2 + 0.25).sort((a, b) => a.ahead - b.ahead)[0];
      // (a car goes round what stands still, not round the queue at a junction)
      const to = slow && (moto || (Math.abs(slow.v) < 0.8 && left > slow.ahead + 22)) ? ydeWayRound({ w: me.w, l: me.l, moto, now: v.side ?? 0 }, slow, all, room) : null;
      if (to !== null) {
        v.sideTo = to;
        v.sideHold = 1.6;
      }
    } else if ((v.sideHold ?? 0) > 0) v.sideHold! -= dt;
    else {
      // back to its place once past it
      const back = habit - (v.side ?? 0);
      if (Math.abs(back) > 0.1 && !this.vehicles.some((o) => {
        if (o === v || !o.active) return false;
        const dx = o.x - v.x, dz = o.z - v.z, ahead = dx * Math.sin(v.heading) + dz * Math.cos(v.heading), right = -dx * Math.cos(v.heading) + dz * Math.sin(v.heading);
        return ahead > -(me.l + DIMS[o.type].l) / 2 - 1.5 && ahead < (me.l + DIMS[o.type].l) / 2 + 2 && right * back > 0 && Math.abs(right) < Math.abs(back) + (me.w + DIMS[o.type].w) / 2 + 0.2;
      })) v.sideTo = habit;
    }
    v.sideTo = Math.max(room.left, Math.min(room.right, v.sideTo ?? habit));
    return target;
  }
  /** A short hoot, heard near the rider only. */
  private hoot(v: Vehicle, player: { x: number; z: number }) {
    if (!this.hornsEnabled || this.now < this.nextHonkTime || Math.hypot(v.x - player.x, v.z - player.z) > 45) return;
    this.nextHonkTime = this.now + 1.6;
    this.honkQueue.push({ x: v.x, z: v.z, reason: 'call', type: v.type });
  }

  /**
   * Coming to a junction of Yaoundé: way to give? To whoever is already in it,
   * and to the bigger street's cars; after a few seconds one edges out anyway,
   * as drivers do there.
   */
  private giveWay(v: Vehicle, link: NetLink, player: { x: number; z: number; speed: number }): boolean {
    const st = ydeStreets()!, end = link.pts[link.pts.length - 1], mine = st.k[link.street!];
    for (const o of this.vehicles) {
      if (o === v || !o.active || Math.abs(o.x - end.x) > 45 || Math.abs(o.z - end.z) > 45) continue;
      const l = o.net?.link;
      if (!l || l.zone !== 'yde') continue;
      if (l.kind !== 'lane') {
        if (l.from !== link.to && Math.hypot(o.x - end.x, o.z - end.z) < 10) return true;
      } else if (l !== link && st.k[l.street!] < mine) {
        const q = l.pts[l.pts.length - 1];
        if (Math.hypot(q.x - end.x, q.z - end.z) < 16 && l.len - o.net!.along < 5 + o.speed * 2 && o.speed > 1) return true;
      }
    }
    return player.speed > 1.5 && Math.hypot(player.x - end.x - 3 * Math.sin(v.heading), player.z - end.z - 3 * Math.cos(v.heading)) < 5;
  }

  /** A car on a street of Les Érables (or of the residential district, round `near`), driving slowly. */
  private spawnNet(centers: { x: number; z: number }[], near?: { x: number; z: number }, at?: { link: NetLink; along: number }): boolean {
    let link: NetLink, along: number;
    if (at) ({ link, along } = at);
    else if (near) {
      // the district is wide: a lane passing within reach of the rider, at a point of it in reach
      resLanes ??= NET_LINKS.filter((l) => l.zone === 'res' && l.kind === 'lane' && l.len > 30);
      const close = resLanes.filter((l) => {
        const a = l.pts[0], b = l.pts[l.pts.length - 1];
        return Math.min(a.x, b.x) - 260 < near.x && Math.max(a.x, b.x) + 260 > near.x && Math.min(a.z, b.z) - 260 < near.z && Math.max(a.z, b.z) + 260 > near.z;
      });
      if (!close.length) return false;
      link = close[Math.floor(Math.random() * close.length)];
      const a = link.pts[0], b = link.pts[link.pts.length - 1];
      const t = Math.max(0, Math.min(1, ((near.x - a.x) * (b.x - a.x) + (near.z - a.z) * (b.z - a.z)) / (link.len * link.len)));
      along = Math.max(6, Math.min(link.len - 6, t * link.len + (Math.random() - 0.5) * 400));
    } else {
      const lanes = NET_LINKS.filter((l) => l.zone === 'erables' && l.kind === 'lane' && l.len > 30);
      link = lanes[Math.floor(Math.random() * lanes.length)];
      along = 6 + Math.random() * (link.len - 12);
    }
    const p = linkPoint(link, along);
    if (near && Math.hypot(p.x - near.x, p.z - near.z) > 280) return false;
    if (this.nearestPlayer(p.x, p.z, centers) < 55 || this.vehicles.some((o) => o.active && Math.hypot(o.x - p.x, o.z - p.z) < 22)) return false;
    const r = Math.random();
    const type: VehicleType = this.forceType ?? (r > 0.7 && this.patrolMissing ? 'police' : r < 0.48 ? 'sedan' : r < 0.79 ? 'suv' : r < 0.91 ? 'van' : r < 0.96 ? 'taxi' : 'police');
    const slot = this.allocate(type);
    if (slot === null) return false;
    const paintIdx = Math.floor(Math.random() * PAINTS[type].length);
    const cruise = carCruise(type, 'erables', Math.random(), Math.random());
    this.vehicles.push({
      id: this.nextId++, paint: paintIdx,
      active: true, type, slot, highway: false, axis: 'x', dir: 1, road: 0, lane: 0, s: 0,
      hs: 0, hLane: 0, hDir: 1, turning: false, bez: null, bezT: 0, bezLen: 1, nextAxis: 'x', nextDir: 1, nextRoad: 0,
      lastIntersection: '', speed: cruise, cruise, x: p.x, z: p.z, heading: Math.atan2(p.dx, p.dz), honk: 0,
      laneTarget: 0, hLaneTarget: 0, blockedT: 0, honkCooldown: 0,
      color: new THREE.Color(PAINTS[type][paintIdx]),
      stopDone: '', stopWait: 0, stuckT: 0, appear: 0, vanish: 0, siren: 0,
      net: { link, along }, y: 0,
      // (some are on their way into town)
      trip: !near && Math.random() < ERABLES_TO_CITY && cityEntry() ? 'city' : undefined,
    });
    return true;
  }

  /**
   * The lane a car of Les Érables takes after the one it is on: on a trip, the
   * way to where it goes (into town: up to the carriageway; home: its street);
   * else straight on mostly, sometimes a turn, hardly ever back.
   */
  private pickNetLink(link: NetLink, v?: Vehicle): NetLink | undefined {
    if (v?.trip === 'city') {
      const way = cityEntry();
      if (way) {
        if (link.to === way.node) return way.link;
        const hop = nextHop(link.to, way.node);
        if (hop) return hop;
      }
      v.trip = undefined;
    } else if (v?.trip === 'home' && link.zone !== 'highway') {
      v.homeNode ??= erablesHomes()[Math.floor(Math.random() * Math.max(1, erablesHomes().length))];
      if (v.homeNode !== undefined) {
        if (link.to === v.homeNode && link.zone === 'erables') return undefined; // home: into the garage (see updateNet)
        const hop = nextHop(link.to, v.homeNode);
        if (hop) return hop;
      }
      v.trip = undefined;
    }
    if (v?.seekSite) {
      const lane = siteLink(v.seekSite.st);
      const hop = v.seekSite.until < this.now ? null : link.to === lane.from ? lane : nextHop(link.to, lane.from);
      if (hop) return hop;
      v.seekSite = undefined;
    }
    // (through a rest area: its lane, then back onto the carriageway)
    const outs = linksFrom(link.to).filter((l) => (link.zone === 'rest' ? l.zone === 'rest' || Boolean(l.hw) : l.zone === 'erables' || l.zone === 'res' || l.zone === 'mountain' || l.zone === 'exit' || l.zone === 'highway' || l.zone === 'yde'));
    if (!outs.length) return undefined;
    let sum = 0;
    const w = outs.map((l) => {
      let k = l.turn === 'uturn' ? (outs.length > 1 ? 0.04 : 1) : l.turn ? 2 : 3;
      // (Yaoundé: the main streets draw them, few go down the small ones)
      if (l.zone === 'yde' && l.turn !== 'uturn') {
        const e = linksFrom(l.to)[0]?.street, c = e === undefined ? 5 : ydeStreets()!.k[e];
        k *= 0.15 + YDE_CARS[c] / 20;
      }
      // (one that has not been to a wash yet: or a station: rather by the one round the corner)
      if (v && (l.zone === 'res' || l.zone === 'erables') && l.turn !== 'uturn' && !v.fuelled && !v.plow) {
        const st = linksFrom(l.to).map(siteOn).find(Boolean);
        if (st && !v.washed?.has(st.id)) k *= 5;
      }
      sum += k;
      return k;
    });
    let r = Math.random() * sum;
    for (let i = 0; i < outs.length; i++) {
      r -= w[i];
      if (r <= 0) return outs[i];
    }
    return outs[outs.length - 1];
  }

  /** Moves over across the street, no faster than its wheels let it. */
  private moveOver(v: Vehicle, dt: number) {
    const to = v.sideTo ?? 0, d = to - (v.side ?? 0), most = Math.min(isMoto(v.type) ? 1.9 : 1.3, v.speed * 0.42);
    const step = Math.max(-most * dt, Math.min(most * dt, d * Math.min(1, dt * 2.5)));
    v.side = (v.side ?? 0) + step;
    const yaw = Math.atan2(step / Math.max(dt, 1e-3), Math.max(2.5, v.speed));
    v.sideYaw = (v.sideYaw ?? 0) + (yaw - (v.sideYaw ?? 0)) * Math.min(1, dt * 6);
  }
  /** On the lanes of Les Érables: slowly, stopping at the STOP signs, following whoever is in front. */
  private updateNet(v: Vehicle, dt: number, player: { x: number; z: number; speed: number; y?: number }) {
    const N = v.net!;
    if (v.park?.phase) {
      this.updateParking(v, dt, player);
      return;
    }
    N.next ??= this.pickNetLink(N.link, v);
    const link = N.link;
    const left = link.len - N.along;
    if (v.wash) {
      this.updateWash(v, dt, player);
      return;
    }
    if (link.zone === 'rest') {
      this.updateRestLane(v, dt, player);
      if (!v.net || v.park?.phase) return;
    } else {
      this.updateNetSpeed(v, dt, player, link, left);
      if (v.gas) return;
      if (link.zone === 'yde') this.moveOver(v, dt);
    }
    this.advanceNet(v, player);
  }

  /** Through a rest area: slowing down the slip road, 20 km/h past the bays, up to speed again on the way out; into its bay when it gets there. */
  private updateRestLane(v: Vehicle, dt: number, player: { x: number; z: number; speed: number; y?: number }) {
    const N = v.net!, link = N.link;
    const out = link.kind === 'ramp' && !link.exit;
    let target = link.kind === 'rest' ? 5.5 : out ? 7 + N.along * 0.11 : Math.max(6, 24 - N.along * 0.075);
    // the bay: on the lane past the car park, t runs with the lane (the first link ends at t = 0)
    if (v.park && link.kind === 'rest') {
      const t = link.to === netNode(`REST:${v.park.area.id}`) ? N.along - link.len : N.along;
      const d = v.park.bay - 4 - t;
      if (d <= 0.3) {
        v.park.phase = 'in';
        v.park.k = 0;
        v.park.from = { x: v.x, z: v.z, h: v.heading };
        v.speed = 0;
        return;
      }
      target = Math.min(target, 1.2 + d * 0.5);
    }
    const gap = this.gapAhead(v, player);
    if (gap.dist < Infinity) {
      const safe = DIMS[v.type].l + 2.5 + v.speed * 0.9;
      if (gap.dist < safe) target = Math.min(target, Math.max(0, gap.speed * 0.9 - (safe - gap.dist) * 1.2));
    }
    v.speed += (target - v.speed) * Math.min(1, dt * (target < v.speed ? 2.2 : 0.9));
    N.along += Math.max(0, v.speed) * dt;
  }

  /** In and out of a bay of a rest area: a quarter turn in, a while parked, backing out when the lane is clear. */
  private updateParking(v: Vehicle, dt: number, player: { x: number; z: number; speed: number; y?: number }) {
    const P = v.park!, from = P.from!, bay = restBayPose(P.area, P.bay);
    // the turn: from where it left the lane, round the corner of the lane in front of the bay
    const c = restPoint(P.area, P.bay, REST.roadW);
    const place = (k: number, reversing: boolean) => {
      const u = 1 - k;
      v.x = u * u * from.x + 2 * u * k * c.x + k * k * bay.x;
      v.z = u * u * from.z + 2 * u * k * c.z + k * k * bay.z;
      const dx = 2 * u * (c.x - from.x) + 2 * k * (bay.x - c.x), dz = 2 * u * (c.z - from.z) + 2 * k * (bay.z - c.z);
      v.heading = k < 0.02 ? from.h : k > 0.98 ? bay.heading : Math.atan2(dx, dz);
      void reversing;
    };
    v.stuckT = 0;
    v.blockedT = 0;
    if (P.phase === 'in') {
      P.k = Math.min(1, P.k + dt / 3.2);
      v.speed = P.k < 1 ? 2.6 : 0;
      place(P.k, false);
      if (P.k >= 1) {
        P.phase = 'parked';
        P.wait = 14 + Math.random() * 30;
      }
    } else if (P.phase === 'parked') {
      v.speed = 0;
      place(1, false);
      P.wait -= dt;
      // (backs out when nobody is coming along the lane, nor standing behind it)
      if (P.wait <= 0) {
        const busy = Math.hypot(player.x - from.x, player.z - from.z) < 7 || Math.hypot(player.x - c.x, player.z - c.z) < 5 || this.vehicles.some((o) => o !== v && o.active && o.net && !o.park?.phase && Math.hypot(o.x - c.x, o.z - c.z) < 16);
        if (!busy) P.phase = 'out';
      }
    } else {
      P.k = Math.max(0, P.k - dt / 3.6);
      v.speed = 0;
      place(P.k, true);
      if (P.k <= 0) {
        v.park = undefined;
        v.heading = from.h;
        // off again: the engine is heard (near the player)
        if (Math.hypot(v.x - player.x, v.z - player.z) < 45) this.pullAwayQueue.push({ x: v.x, z: v.z, type: v.type });
      }
    }
    if (v.honk > 0) v.honk -= dt;
    if (v.honkCooldown > 0) v.honkCooldown -= dt;
  }

  /** The speed of a car of Les Érables (or of the road down to it) on its lane. */
  private updateNetSpeed(v: Vehicle, dt: number, player: { x: number; z: number; speed: number; y?: number }, link: NetLink, left: number) {
    const N = v.net!;
    // 30 km/h in the streets (70 then 50 on the road down from the highway), turns taken gently
    let target = link.zone === 'exit' ? (link.len - N.along < 160 || N.along < 120 ? 12 : 17) : link.kind === 'lane' ? v.cruise : NET_TURN_SPEED;
    // (a snowplow: never above its 60 km/h, on the road down from the highway too)
    if (v.plow) target = Math.min(target, PLOW_SPEED);
    const slip = this.slipOf(v);
    if (link.zone === 'yde') {
      // (their pace on the street they are on; straight over a junction without slowing much; slower in the rush)
      if (link.kind === 'lane' || !link.turn) target = ydeFlow(link.street ?? N.next?.street ?? 0) * v.cruise * (1 - 0.3 * Math.max(0, ydeRush(this.hour) - 0.6));
      if (link.kind === 'lane') {
        target = Math.min(target, this.bendAhead(link, N.along, 1));
        if (left < 18 && N.next && N.next.kind !== 'lane') {
          if ((N.stopT ?? 0) < 4 && this.giveWay(v, link, player)) {
            target = Math.min(target, Math.max(0, (left - 1.2) * 0.8));
            if (v.speed < 0.6) N.stopT = (N.stopT ?? 0) + dt;
          }
        }
      }
    }
    // a U-turn at km 10: slowing down off the carriageway, 60 km/h round the loop and over the bridge, up to speed to join the other one
    if (link.zone === 'ut') target = Math.min(N.along < 260 ? 27 - N.along * 0.04 : link.len - N.along < 320 ? 27 : UT_SPEED, this.bendAhead(link, N.along, 1));
    if (link.zone === 'mountain' && link.kind === 'lane') {
      // the mountain road: slower through the bends ahead (the hairpins), and on the snow
      const grip = 1 - 0.45 * slip;
      target = Math.min(target * (1 - 0.25 * slip), this.bendAhead(link, N.along, grip));
      this.planWash(v, link, N.along);
    } else if (slip > 0) target *= 1 - 0.2 * slip;
    if ((link.zone === 'res' || link.zone === 'erables' || link.zone === 'exit') && !v.toSite) this.planSite(v);
    if (v.toSite) {
      const d = v.toSite.at + siteDist(v.toSite.st, N);
      if (d <= 0.15) {
        this.turnInAtSite(v);
        return;
      }
      target = Math.min(target, Math.sqrt(GAS_TURN_SPEED * GAS_TURN_SPEED + 2 * 2.4 * d));
    }
    target *= this.snowSlow(v);
    if (link.kind === 'lane' && N.next && N.next.kind !== 'lane' && !(N.next.kind === 'turn' && !N.next.turn)) target = Math.min(target, NET_TURN_SPEED + left * 0.35);
    if (N.next?.stop && link.kind === 'lane') {
      // STOP: a full stop at the line, a second, then on when nobody is in the junction
      if ((N.stopT ?? 0) < 1) {
        target = Math.min(target, Math.max(0, (left - 0.6) * 0.9));
        if (left < 1.5 && v.speed < 0.4) N.stopT = (N.stopT ?? 0) + dt;
      } else {
        const j = N.next.stop;
        const busy = this.vehicles.some((o) => o !== v && o.active && o.net && o.net.link.kind !== 'lane' && Math.hypot(o.x - j.x, o.z - j.z) < 11);
        if (busy || (Math.hypot(player.x - j.x, player.z - j.z) < 8 && player.speed > 1)) target = 0;
      }
    }
    const gap = this.gapAhead(v, player), yde = link.zone === 'yde';
    if (yde) target = this.useStreet(v, dt, link, left, target, gap, player);
    if (gap.dist < Infinity) {
      // (more room on the snow: it takes longer to stop; in Yaoundé they drive close together)
      const safe = DIMS[v.type].l + (yde ? 1.4 : 2.5) + v.speed * (yde ? 0.6 : 0.9) * (1 + slip * 0.8);
      if (gap.dist < safe) target = Math.min(target, Math.max(0, gap.speed * 0.9 - (safe - gap.dist) * 1.2));
    }
    // (on the snow it speeds up and slows down more gently: the tyres would spin, or slide)
    v.speed += (target - v.speed) * Math.min(1, dt * (target < v.speed ? 3.5 : 1.1) * (1 - 0.45 * slip));
    if (v.honk > 0) v.honk -= dt;
    if (v.honkCooldown > 0) v.honkCooldown -= dt;
    N.along += Math.max(0, v.speed) * dt;
  }

  /** Speed for the tightest bend in the next 60 m of the lane (m/s). */
  private bendAhead(link: NetLink, along: number, grip: number): number {
    let best = Infinity;
    const a = linkPoint(link, along);
    let h0 = Math.atan2(a.dx, a.dz);
    for (let d = 8; d <= 60; d += 8) {
      if (along + d >= link.len) break;
      const b = linkPoint(link, along + d);
      const h1 = Math.atan2(b.dx, b.dz);
      let dh = Math.abs(h1 - h0);
      if (dh > Math.PI) dh = Math.PI * 2 - dh;
      h0 = h1;
      if (dh < 1e-3) continue;
      // (a bend of radius r turns 8 / r rad every 8 m; the speed must be down to it a little before)
      const v = bendSpeed(8 / dh, grip) + (d - 8) * 0.18;
      if (v < best) best = v;
    }
    return best;
  }

  /** On the way up the mountain: now and then a car white with snow stops at the next wash station. */
  private planWash(v: Vehicle, link: NetLink, along: number) {
    if (v.plow) return;
    const spots = this.washSpots();
    for (const [id, w] of spots) {
      if (w.link !== link || v.washed?.has(id)) continue;
      const before = w.along - along;
      if (before < 40 || before > 60) continue;
      (v.washed ??= new Set()).add(id);
      // (the snowier the car, the likelier; a few clean ones stop too)
      if (Math.random() > 0.15 + 0.75 * (v.snow ?? 0)) continue;
      if (this.vehicles.some((o) => o !== v && o.wash?.st.id === id)) continue;
      v.wash = { st: WASH_STATIONS.find((q) => q.id === id)!, at: w.along, phase: 'in', k: 0, t: 0 };
    }
  }

  /** In and out of a wash station's lay-by: slowing down and moving over, washed (its snow gone), back to the lane. */
  private updateWash(v: Vehicle, dt: number, player: { x: number; z: number; speed: number; y?: number }) {
    const N = v.net!, W = v.wash!;
    const toBay = W.at - N.along;
    let target = v.cruise;
    if (W.phase === 'in') {
      target = Math.max(0, Math.min(v.cruise, 1 + toBay * 0.3));
      // moving over to the bay over the last 40 m
      W.k = Math.max(W.k, Math.min(1, 1 - (toBay - 2) / 40));
      if (toBay < 0.5 && v.speed < 0.6) {
        W.phase = 'wash';
        W.t = 9 + Math.random() * 6;
        v.speed = 0;
      }
    } else if (W.phase === 'wash') {
      target = 0;
      v.speed = 0;
      W.t -= dt;
      v.snow = Math.max(0, (v.snow ?? 0) - dt * 0.12);
      if (W.t <= 0) {
        v.snow = 0;
        // (out when nobody comes along the lane just behind)
        const busy = this.vehicles.some((o) => o !== v && o.active && o.net?.link === N.link && !o.wash && N.along - o.net.along > 0 && N.along - o.net.along < 30)
          || Math.hypot(player.x - v.x, player.z - v.z) < 4;
        if (!busy) W.phase = 'out';
      }
    } else {
      target = v.cruise * 0.6;
      W.k = Math.max(0, W.k - (v.speed * dt) / 30);
      if (W.k <= 0) v.wash = undefined;
    }
    v.speed += (target - v.speed) * Math.min(1, dt * (target < v.speed ? 2.5 : 0.9));
    N.along += Math.max(0, v.speed) * dt;
    if (v.honk > 0) v.honk -= dt;
    if (v.honkCooldown > 0) v.honkCooldown -= dt;
    this.advanceNet(v, player);
  }

  /** On to the next lane when the end of this one is reached; back onto the highway where the lane joins it. */
  private advanceNet(v: Vehicle, player: { x: number; z: number; speed: number; y?: number }) {
    const N = v.net!;
    void player;
    while (N.along >= N.link.len) {
      const next = N.next ?? this.pickNetLink(N.link, v);
      if (!next) {
        // (home: it turns into its drive and is gone into the garage, without a flash)
        if (v.trip === 'home') v.garage = true;
        v.vanish = Math.max(v.vanish, 0.01);
        N.along = N.link.len;
        break;
      }
      N.along -= N.link.len;
      // (from the streets onto the mountain road, or back: the speed of the road)
      if (next.kind === 'lane' && next.zone !== N.link.zone && (next.zone === 'mountain' || next.zone === 'erables')) {
        const lastLane = N.link.kind === 'lane' ? N.link.zone : undefined;
        if (lastLane !== next.zone) v.cruise = this.cruiseOf(v, next.zone === 'mountain' ? 'mountain' : 'erables');
      }
      N.link = next;
      N.next = undefined;
      N.stopT = 0;
      if (next.hw) {
        // Out of Les Érables and up the road: onto the carriageway to the city
        v.net = undefined;
        v.highway = true;
        v.hDir = next.hw.side;
        v.hs = next.hw.s0 + next.hw.side * N.along;
        v.hLane = v.hLaneTarget = HW_LANE_OFFSETS[1] * next.hw.side;
        v.cruise = this.cruiseOf(v, 'highway');
        v.homeLane = HW_LANE_OFFSETS[laneForCruise(v.cruise, 'highway') === 'left' ? 0 : 1];
        v.exitSeen = undefined;
        v.exitPlan = undefined;
        v.park = undefined;
        this.placeOnHighway(v);
        return;
      }
    }
    const p = linkPoint(N.link, N.along);
    v.x = p.x;
    v.z = p.z;
    v.heading = Math.atan2(p.dx, p.dz);
    if (N.link.zone === 'yde' && v.side !== undefined) {
      v.x -= p.dz * v.side;
      v.z += p.dx * v.side;
      v.heading -= v.sideYaw ?? 0;
    }
    if (v.wash) {
      // in the lay-by: moved over to the bay, right of its lane
      const k = v.wash.k * v.wash.k * (3 - 2 * v.wash.k), off = (WASH_BAY_OFF - MT_HALF / 2) * k;
      v.x -= p.dz * off;
      v.z += p.dx * off;
      v.heading += (v.wash.phase === 'in' ? -0.12 : v.wash.phase === 'out' ? 0.12 : 0) * Math.sin(Math.PI * k);
    }
    // (on the U-turn the height is kept: settle() needs it to stay on the bridge)
    if (N.link.zone !== 'ut') v.y = 0;
    v.pitch = 0;
  }

  /** Where a highway car is from (hs, hLane): the carriageways draw together over the last 200 m. */
  private placeOnHighway(v: Vehicle) {
    const off = hwLaneAt(v.hs, v.hLane);
    const p = getHighwayPointAtS(v.hs, off);
    const q = getHighwayPointAtS(v.hs + v.hDir * 1.5, hwLaneAt(v.hs + v.hDir * 1.5, v.hLane));
    v.x = p.x;
    v.z = p.z;
    v.heading = Math.atan2(q.x - p.x, q.z - p.z);
  }

  /** A car taken out of a jam comes back here (flash). */
  private onSpawned(x: number, z: number) {
    if (this.respawnFlash <= 0) return;
    this.respawnFlash--;
    this.flashAt(x, 1.2, z);
  }

  private headingOf(axis: 'x' | 'z', dir: 1 | -1) {
    return axis === 'x' ? (dir > 0 ? Math.PI / 2 : -Math.PI / 2) : dir > 0 ? 0 : Math.PI;
  }

  /** Right-hand lane position. */
  private lanePos(axis: 'x' | 'z', dir: 1 | -1, road: number, lane: number, s: number) {
    if (axis === 'x') return { x: s, z: road + dir * lane };
    return { x: road - dir * lane, z: s };
  }

  /** Horns since the last call (drained by the engine for sound + HUD). */
  /** Cars that pulled away near the player since the last call. */
  drainPullAways(): PullAwayEvent[] {
    const q = this.pullAwayQueue;
    this.pullAwayQueue = [];
    return q;
  }

  drainHonks(): HonkEvent[] {
    const q = this.honkQueue;
    this.honkQueue = [];
    return q;
  }

  /**
   * A car honks when it is held up by the rider (stopped in its lane for a
   * couple of seconds with no way round) or when it is hit, and never more
   * than once every 2.5 s overall (a given car: every 6 s).
   */
  private tryHonk(v: Vehicle, reason: HonkEvent['reason']) {
    if (v.type === 'police') {
      // Police cars never honk: hit, they sound their siren for a few seconds
      if (reason === 'hit' && v.siren <= 0) {
        v.siren = POLICE_SIREN_SECONDS;
        this.honkQueue.push({ x: v.x, z: v.z, reason: 'siren', type: v.type });
      }
      return;
    }
    if (!this.hornsEnabled || v.honkCooldown > 0 || this.now < this.nextHonkTime) return;
    v.honk = 1.4;
    v.honkCooldown = 6;
    this.nextHonkTime = this.now + 2.5;
    this.honkQueue.push({ x: v.x, z: v.z, reason, type: v.type });
    this.totalHonks++;
  }

  /** Lateral lane offset of a point relative to a city road, and its coordinate along the road. */
  private laneCoords(axis: 'x' | 'z', dir: 1 | -1, road: number, x: number, z: number) {
    return axis === 'x' ? { lane: (z - road) * dir, s: x } : { lane: (road - x) * dir, s: z };
  }

  /** Out of its own lane, the way clear: true now and then (every ~3 s) to try moving back. */
  private backHome(v: Vehicle, dt: number, away: boolean): boolean {
    if (!away || v.homeLane === undefined || v.blockedT > 0) return false;
    v.homeT = (v.homeT ?? 0) - dt;
    if (v.homeT > 0) return false;
    v.homeT = 3;
    return true;
  }

  /** Blocked car tries the other lane of its carriageway (city). */
  private tryCityLaneChange(v: Vehicle, player: { x: number; z: number }) {
    if (v.plow) return false;
    const other = v.lane > (LANE_INNER_CENTER + LANE_OUTER_CENTER) / 2 ? LANE_INNER_CENTER : LANE_OUTER_CENTER;
    for (const o of this.vehicles) {
      if (o === v || !o.active || o.highway) continue;
      if (o.turning) {
        // (turning off, into a gas station or coming out of it: where it is now)
        const q = this.laneCoords(v.axis, v.dir, v.road, o.x, o.z);
        if (Math.abs(q.lane - other) < 2.6 && Math.abs(q.s - v.s) < 14) return false;
        continue;
      }
      if (o.axis !== v.axis || o.dir !== v.dir || o.road !== v.road) continue;
      if (Math.abs(o.laneTarget - other) < 1 && Math.abs(o.s - v.s) < 14) return false;
    }
    const p = this.laneCoords(v.axis, v.dir, v.road, player.x, player.z);
    if (Math.abs(p.lane - other) < 2.2 && Math.abs(p.s - v.s) < 14) return false;
    if (!this.sideFree(v, other < v.lane ? 'left' : 'right', player)) return false;
    v.laneTarget = other;
    v.signalT = SIGNAL_TIME;
    this.totalLaneChanges++;
    return true;
  }

  /** Room on that side, as the autopilot checks it: nobody in the blind spot, nobody coming up fast behind (the player and the riders too). */
  private sideFree(v: Vehicle, side: 'left' | 'right', player: { x: number; z: number; heading?: number; speed?: number }): boolean {
    const others = (): NearbyVehicle[] => {
      const out: NearbyVehicle[] = [{ x: player.x, z: player.z, heading: player.heading ?? v.heading, speed: player.speed ?? 0, rider: true }];
      for (const o of this.vehicles) if (o !== v && o.active && Math.abs(o.x - v.x) < 90 && Math.abs(o.z - v.z) < 90) out.push({ x: o.x, z: o.z, heading: o.heading, speed: o.speed });
      for (const o of this.ridersNow()) out.push({ ...o, rider: true });
      return out;
    };
    const b = senseBlindSpots({ x: v.x, z: v.z, heading: v.heading, vehicles: others }, v.speed)[side];
    return !b.near && !b.closing;
  }

  /** Blocked car moves to the other highway lane (same direction). */
  private tryHighwayLaneChange(v: Vehicle, player: { x: number; z: number }) {
    if (v.plow) return false; // (the plow keeps to its lane: the others go round it)
    const cur = Math.abs(v.hLane);
    const other = (cur > (HW_LANE_OFFSETS[0] + HW_LANE_OFFSETS[1]) / 2 ? HW_LANE_OFFSETS[0] : HW_LANE_OFFSETS[1]) * v.hDir;
    for (const o of this.vehicles) {
      if (o === v || !o.active || !o.highway || o.hDir !== v.hDir) continue;
      if (Math.abs(o.hLaneTarget - other) < 1.5 && Math.abs(o.hs - v.hs) < 30) return false;
    }
    const ps = getHighwayS(player.x, player.z);
    const lp = getHighwayPointAtS(ps, other);
    if (Math.hypot(lp.x - player.x, lp.z - player.z) < 2.6) return false;
    if (!this.sideFree(v, Math.abs(other) < cur ? 'left' : 'right', player)) return false;
    v.hLaneTarget = other;
    v.signalT = SIGNAL_TIME;
    this.totalLaneChanges++;
    return true;
  }

  /**
   * A horn at (x, z), from a rider facing `heading`: the cars close by
   * understand it. The one it is for (in front of the rider, going the same
   * way) moves over to the other lane of its carriageway, blinker first, when
   * that lane is free. Returns how many cars moved over.
   */
  hearHorn(x: number, z: number, heading: number): number {
    if (this.shared === 'puppet') return 0; // the host's cars: the host hears it
    let moved = 0;
    for (const v of this.vehicles) {
      if (!v.active || v.vanish > 0 || v.turning || v.ramp || !hornIsFor(v, x, z, heading)) continue;
      const by = { x, z };
      if (v.highway ? Math.abs(v.hLaneTarget - v.hLane) < 0.01 && this.tryHighwayLaneChange(v, by) : Math.abs(v.laneTarget - v.lane) < 0.01 && this.tryCityLaneChange(v, by)) moved++;
    }
    this.totalHornYields += moved;
    return moved;
  }

  /** Blinker of a car now (puppets: as the host sends it). */
  private blinkOf(v: Vehicle): -1 | 0 | 1 {
    if (this.shared === 'puppet') return v.blink ?? 0;
    // on a ramp: right for the merge (going up) and for the turn off the carriageway (coming down)
    if (v.ramp) return (v.ramp.up ? v.ramp.run.i >= v.ramp.merge - 25 : v.ramp.run.i < v.ramp.curveEnd) ? 1 : 0;
    if (v.net?.link.zone === 'yde') {
      if (v.call) return 1;
      const n = v.net.link.turn ?? (v.net.link.len - v.net.along < 24 ? v.net.next?.turn : undefined);
      return n ? (n === 'right' ? 1 : -1) : 0;
    }
    if (v.gas) return v.gas.phase === 'in' ? (v.gas.run.i < 9 ? 1 : 0) : v.gas.phase === 'out' && v.gas.run.i >= v.gas.hold - 1 ? 1 : 0;
    if (v.toSite) return v.net && v.toSite.at + siteDist(v.toSite.st, v.net) < 30 ? 1 : 0;
    if (v.fuel && !v.turning && (this.gasAhead(v, v.fuel.st) ?? Infinity) < 30) return 1;
    if (v.highway && v.exitPlan !== undefined && Math.abs(v.hLaneTarget - v.hLane) < 0.01) return 1;
    return blinkSide(v);
  }

  update(dt: number, time: number, player: { x: number; z: number; heading: number; speed: number; mounted: boolean }) {
    const px = player.x, pz = player.z;
    this.now = time;
    this.viewX = px;
    this.viewZ = pz;
    if (this.shared === 'puppet') {
      this.updatePuppets(dt, px, pz);
      this.otherSirens(dt, px, pz);
      this.updateFlashes(dt);
      this.render(time, dt);
      return;
    }
    this.playerHw = isOnHighwayCarriageway(px, pz) ? highwayOffset(px, pz) : null;
    // Around me and, in a shared world that I host, around the other players
    const centers = [{ x: px, z: pz }, ...this.others];
    // Remove far vehicles
    this.vehicles = this.vehicles.filter((v) => {
      if (!v.active) return false;
      if (v.chase) return true; // (the police system lets it go)
      const d = this.nearestPlayer(v.x, v.z, centers);
      if (d > (v.highway || v.ramp || v.net?.link.zone === 'ut' || v.net?.link.zone === 'exit' ? 420 : 300)) {
        this.release(v);
        return false;
      }
      return true;
    });
    let budgetCity = 3, budgetHw = 2;
    for (const c of centers) {
      if (insideDakar(c.x, c.z)) {
        this.fillDakar(c, centers);
        continue;
      }
      const yde = insideYaounde(c.x, c.z, 600);
      if (yde) {
        if (this.cityTarget > 0 && ydeReady()) this.fillYaounde(c, centers);
        continue;
      }
      const nearHighway = (!isInCityArea(c.x, c.z) && !onMountain(c.x, c.z, 400) && !insideResidential(c.x, c.z, -350)) || rampNear(c.x, c.z, 300) >= 0;
      const insideCity = Math.max(Math.abs(c.x), Math.abs(c.z)) < CITY_FENCE + 34;
      let city = 0, hw = 0;
      for (const v of this.vehicles) {
        if (Math.abs(v.x - c.x) > 300 || Math.abs(v.z - c.z) > 300) continue;
        if (v.highway) hw++;
        else city++;
      }
      while (budgetCity > 0 && insideCity && city < this.cityTarget) {
        budgetCity--;
        if (!this.spawnCity(c.x, c.z, centers)) break;
        city++;
      }
      while (budgetHw > 0 && nearHighway && hw < this.highwayTarget) {
        budgetHw--;
        if (!this.spawnHighway(c.x, c.z, centers)) break;
        hw++;
      }
      // Snowplows (a blizzard, and after it): now and then round each player, on whatever road is there —
      // in town, on the highway, its ramps, the mountain road, the streets of Les Érables
      if (this.plowsWanted > 0 && Math.random() < 0.03 && this.plowsNear(c) < this.plowsWanted && this.vehicles.filter((v) => v.active && v.plow).length < MAX_PLOWS) {
        const ramp = rampNear(c.x, c.z, 300);
        const where: (() => boolean)[] = [];
        if (insideCity) where.push(() => this.spawnCity(c.x, c.z, centers));
        if (nearHighway) where.push(() => this.spawnHighway(c.x, c.z, centers));
        if (ramp >= 0) where.push(() => this.spawnRamp(ramp, centers));
        if (onMountain(c.x, c.z, 250)) where.push(() => this.spawnMountain(c, centers));
        if (Math.hypot(c.x - ERABLES.x, c.z - ERABLES.z) < 520) where.push(() => this.spawnNet(centers));
        if (insideResidential(c.x, c.z, 150)) where.push(() => this.spawnNet(centers, c));
        if (where.length) {
          this.forceType = 'van';
          const n = this.vehicles.length;
          const ok = where[Math.floor(Math.random() * where.length)]();
          this.forceType = null;
          if (ok && this.vehicles.length > n) this.makePlow(this.vehicles[this.vehicles.length - 1]);
        }
      }
      // A few cars between the gate and the highway when the player is near, going out or in
      const k = rampNear(c.x, c.z);
      if (k >= 0 && this.highwayTarget > 0 && this.vehicles.filter((v) => v.ramp?.k === k).length < 3 && Math.random() < 0.05) this.spawnRamp(k, centers);
      // The mountain road: cars going up and coming down round the rider
      if (this.highwayTarget > 0 && onMountain(c.x, c.z, 250)) {
        const near = this.vehicles.filter((v) => v.net?.link.zone === 'mountain' && Math.abs(v.x - c.x) < 300 && Math.abs(v.z - c.z) < 300).length;
        if (near < Math.max(4, Math.round(this.highwayTarget * 0.5)) && Math.random() < 0.15) this.spawnMountain(c, centers);
      }
      // Les Érables: a few cars in its streets
      if (this.highwayTarget > 0 && Math.hypot(c.x - ERABLES.x, c.z - ERABLES.z) < 520) {
        const want = Math.max(3, Math.round(this.cityTarget * 0.22));
        if (this.vehicles.filter((v) => v.net).length < want && Math.random() < 0.2) this.spawnNet(centers);
      }
      // The residential district: a few cars in the streets round the rider
      if (this.highwayTarget > 0 && insideResidential(c.x, c.z, 150)) {
        const want = Math.max(3, Math.round(this.cityTarget * 0.18));
        const here = this.vehicles.filter((v) => v.net?.link.zone === 'res' && Math.abs(v.x - c.x) < 300 && Math.abs(v.z - c.z) < 300).length;
        if (here < want && Math.random() < 0.2) this.spawnNet(centers, c);
      }
    }

    // Snowplows: their work over (none wanted), back to the depot in town — from the highway,
    // Les Érables or the mountain by way of town; out again when wanted
    for (const v of this.vehicles) {
      if (!v.active || !v.plow) continue;
      const home = this.plowsWanted === 0;
      if (home === Boolean(v.plowHome)) continue;
      v.plowHome = home;
      v.trip = home && (v.highway || v.net || v.ramp?.up) ? 'city' : undefined;
      v.turnPlan = undefined;
    }

    this.pedCache = null;
    this.riderCache = null;
    this.updateParked(dt, player, centers);
    this.updateStations(centers);
    this.findChasing();
    for (const v of this.vehicles) {
      if (v.appear < 1) v.appear = Math.min(1, v.appear + dt / APPEAR_TIME);
      if (v.siren > 0 && !v.chase) v.siren -= dt;
      if (v.vanish > 0) {
        // Leaving the jam: shrink away on the spot, then back to the pool
        v.vanish += dt / VANISH_TIME;
        v.speed = 0;
        if (v.vanish >= 1) {
          this.release(v);
          if (!v.garage) {
            this.totalVanished++;
            this.respawnFlash = Math.min(FLASHES, this.respawnFlash + 1);
          }
        }
        continue;
      }
      if (v.chase) {
        // (driven by the police system)
        this.settle(v);
        this.snowOn(v, dt);
        v.stuckT = 0;
        continue;
      }
      if (this.chasing.length) this.brakeForChase(v, dt);
      if (v.dakar) this.updateDakar(v, dt);
      else this.stepBeside(v, () => {
        if (v.gas) this.updateGas(v, dt, player);
        else if (v.ramp) this.updateRamp(v, dt, player);
        else if (v.net) this.updateNet(v, dt, player);
        else if (v.highway) this.updateHighway(v, dt, player);
        else this.updateCity(v, dt, time, player);
      });
      // (a snowplow back at the depot: in at the gate, gone without a flash; it waits in the yard)
      if (v.plowHome && !v.ramp && !v.net && !v.highway && !v.turning && v.axis === 'x' && v.dir === -1 && v.vanish === 0 && atDepotGate(v.x, v.z)) {
        v.garage = true;
        v.vanish = 0.01;
        this.plowsBackHome++;
      }
      if (v.active) {
        this.settle(v);
        this.snowOn(v, dt);
      }
      // Time spent (nearly) stopped: a red light never lasts more than ~30 s,
      // a stop-and-go queue that barely moves keeps counting.
      if (v.speed < 0.5) v.stuckT += v.net?.link.zone === 'yde' ? dt * 0.5 : dt;
      else if (v.speed > 2) v.stuckT = 0;
    }
    this.clearJams(dt);
    this.otherSirens(dt, px, pz);
    this.updateFlashes(dt);
    this.render(time, dt);
  }

  /**
   * A car stuck for JAM_TIME with other stuck cars around it: the whole group
   * vanishes (the spawner brings the cars back elsewhere on the road). A car
   * stuck alone goes after 1.6 × JAM_TIME.
   */
  private clearJams(dt: number) {
    this.jamCheckT -= dt;
    if (this.jamCheckT > 0) return;
    this.jamCheckT = 0.5;
    for (const v of this.vehicles) {
      const group = jamGroup(this.vehicles, v);
      if (!group.length) continue;
      for (const o of group) {
        o.vanish = 1e-3;
        if (o.net?.link.zone !== 'yde') this.flashAt(o.x, DIMS[o.type].h * 0.6, o.z);
      }
      this.totalJamsCleared++;
    }
  }

  private updateFlashes(dt: number) {
    for (const f of this.flashes) {
      if (f.t <= 0) continue;
      f.t -= dt / 0.9;
      if (f.t <= 0) {
        f.sprite.visible = false;
        continue;
      }
      const k = 1 - f.t; // 0 → 1
      const size = 2 + 7 * Math.sin(Math.min(1, k * 1.4) * Math.PI * 0.5);
      f.sprite.scale.set(size, size * 1.3, 1);
      (f.sprite.material as THREE.SpriteMaterial).opacity = Math.min(1, f.t * 1.6);
    }
  }

  /** Test hook: stops the `n` cars nearest to (x, z) for good (to build a jam); returns where they are. */
  debugFreeze(x: number, z: number, n: number): { x: number; z: number; heading: number }[] {
    const cars = this.vehicles.filter((v) => v.active && v.vanish === 0).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z));
    return cars.slice(0, n).map((v) => {
      v.cruise = 0;
      return { x: v.x, z: v.z, heading: v.heading };
    });
  }

  /** The police cars in a chase, and where they are on the highway (the angle: across its way): this frame. */
  private chasing: { v: Vehicle; hw: { s: number; off: number; turn: number } | null }[] = [];
  private findChasing() {
    this.chasing.length = 0;
    for (const v of this.vehicles) {
      if (!v.active || !v.chase) continue;
      const p = isInCityArea(v.x, v.z) ? null : hwProject(v.x, v.z);
      this.chasing.push({ v, hw: p && Math.abs(p.off) <= HW_HALF_WIDTH + 3 ? { s: p.s, off: p.off, turn: v.heading - hwFrame(p.s).h } : null });
    }
  }
  /**
   * A police car of a chase in this car's way (it may stand across the road):
   * the room left between the two (m, < 0: side by side), its speed that way.
   */
  private chaseAhead(v: Vehicle, far: number): { gap: number; speed: number } | null {
    const me = DIMS[v.type], fx = Math.sin(v.heading), fz = Math.cos(v.heading);
    let best: { gap: number; speed: number } | null = null;
    for (const { v: o, hw } of this.chasing) {
      if (o === v || Math.abs((o.y ?? 0) - (v.y ?? 0)) > 3) continue;
      let ahead: number, lat: number, turn = o.heading - v.heading;
      if (v.highway && hw) {
        // (along the road, its bends included; the lane it is moving to counts as well)
        ahead = (hw.s - v.hs) * v.hDir;
        lat = Math.min(Math.abs(hw.off - hwLaneAt(v.hs, v.hLane)), Math.abs(hw.off - hwLaneAt(v.hs, v.hLaneTarget)));
        turn = hw.turn + (v.hDir < 0 ? Math.PI : 0);
      } else {
        const dx = o.x - v.x, dz = o.z - v.z;
        ahead = dx * fx + dz * fz;
        lat = Math.abs(dx * fz - dz * fx);
      }
      if (ahead <= 0 || ahead > far) continue;
      const d = DIMS[o.type], half = halfSpan(turn, d.l, d.w), gap = ahead - half.along - me.l / 2;
      if (lat > half.across + me.w / 2 + (gap > 0 ? 0.25 : 0) || (best && gap >= best.gap)) continue;
      best = { gap, speed: o.speed * Math.cos(turn) };
    }
    return best;
  }
  /** There (turned that way), would it be in one of them, further than now? */
  private intoChase(v: Vehicle, to: { x: number; z: number }, heading = v.heading): boolean {
    const { l, w } = DIMS[v.type];
    return this.chasing.some(({ v: o }) => {
      const box = { x: o.x, z: o.z, heading: o.heading, l: DIMS[o.type].l, w: DIMS[o.type].w };
      return Math.abs((o.y ?? 0) - (v.y ?? 0)) < 3 && carsOverlap({ ...to, heading, l, w }, box) > Math.max(0.01, carsOverlap({ x: v.x, z: v.z, heading: v.heading, l, w }, box));
    });
  }
  /** Moved over to there, would it touch someone on foot beside it (the officer, a passer-by)? */
  private intoSomeone(v: Vehicle, to: { x: number; z: number }): boolean {
    const { l, w } = DIMS[v.type], fx = Math.sin(v.heading), fz = Math.cos(v.heading);
    const across = (c: { x: number; z: number }, p: { x: number; z: number }) => Math.abs((p.x - c.x) * fz - (p.z - c.z) * fx);
    return this.pedsNow().some((p) => Math.abs((p.x - to.x) * fx + (p.z - to.z) * fz) < l / 2 + 0.4 && across(to, p) < w / 2 + 0.5 && across(to, p) < across(v, p));
  }
  /** Its step on its way (as `move` makes it), taken back if it goes (further) into one of them: a car turning a corner beside it. */
  private stepBeside(v: Vehicle, move: () => void) {
    if (!this.chasing.some(({ v: o }) => Math.abs(o.x - v.x) < 9 && Math.abs(o.z - v.z) < 9)) return move();
    const { x, z, heading, s, lane, hs, hLane, highway, turning, bez, bezT, bezLen, axis, dir, road, nextAxis, nextDir, nextRoad, lastIntersection, trip, y } = v;
    const at = {
      x, z, heading, s, lane, hs, hLane, highway, turning, bez, bezT, bezLen, axis, dir, road, nextAxis, nextDir, nextRoad, lastIntersection, trip, y,
      net: v.net && { ...v.net }, ramp: v.ramp && { ...v.ramp, run: { ...v.ramp.run } }, gas: v.gas && { ...v.gas, run: { ...v.gas.run } }, park: v.park && { ...v.park },
    };
    move();
    if (!v.active) return;
    const now = { x: v.x, z: v.z }, turned = v.heading;
    v.x = x;
    v.z = z;
    v.heading = heading;
    if (this.intoChase(v, now, turned)) Object.assign(v, at, { speed: 0 });
    else Object.assign(v, now, { heading: turned });
  }
  /** One of them cuts in: braking as hard as it takes, and never on into it. */
  private brakeForChase(v: Vehicle, dt: number) {
    const o = this.chaseAhead(v, v.turning ? 9 : 90);
    if (!o) return;
    const its = Math.max(0, o.speed), top = its + Math.sqrt(2 * 7 * Math.max(0, o.gap - 0.8));
    if (v.speed > top) v.speed = Math.max(top, v.speed - 11 * dt);
    if ((v.speed - o.speed) * dt > o.gap) v.speed = Math.max(0, Math.min(v.speed, o.speed + Math.max(0, o.gap) / dt));
  }

  /** Distance to the nearest obstacle ahead in the same lane (vehicles + player). */
  /** Where the player is on the highway (metres along it, metres off the median), null elsewhere: this frame. */
  private playerHw: { s: number; off: number } | null = null;
  /**
   * A rider standing beside the car (not in front of its nose), its side clear
   * of them: they are letting it by. (Each waited for the other in the junction.)
   */
  private letsBy(v: Vehicle, r: { x: number; z: number; speed: number }, ahead: number, lat: number): boolean {
    const { l, w } = DIMS[v.type], side = w / 2 + 0.3;
    if (r.speed > 0.3 || ahead > l / 2 + 0.2 || lat < side) return false;
    if (!v.turning || !v.bez) return true;
    // (its tail cuts the corner)
    const [a, b, c] = v.bez;
    for (let k = 0; k <= 4; k++) {
      const t = Math.min(1, v.bezT + (k * 1.2) / v.bezLen), u = 1 - t;
      if (Math.hypot(u * u * a.x + 2 * u * t * b.x + t * t * c.x - r.x, u * u * a.y + 2 * u * t * b.y + t * t * c.y - r.z) < side + 0.2) return false;
    }
    return true;
  }

  private gapAhead(v: Vehicle, player: { x: number; z: number; speed: number; y?: number }): { dist: number; speed: number; isPlayer: boolean } {
    const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
    let best = Infinity, bestSpeed = 0, isPlayer = false;
    // (as far as the autopilot looks: on the highway along the road, its bends included)
    const far = Math.max(35, Math.min(400, lookAhead(v.speed)));
    const hw = v.highway && !v.ramp, inYde = v.net?.link.zone === 'yde';
    for (const o of this.vehicles) {
      if (o === v || !o.active || (o.chase && !v.turning)) continue;
      const dx = o.x - v.x, dz = o.z - v.z;
      if (hw && o.highway && !o.ramp) {
        const d = (o.hs - v.hs) * v.hDir;
        if (o.hDir !== v.hDir || d <= 0 || d > far || d >= best || Math.min(Math.abs(o.hLane - v.hLane), Math.abs(o.hLaneTarget - v.hLane)) > 2.2) continue;
        best = d;
        bestSpeed = o.speed;
        isPlayer = false;
        continue;
      }
      // (turning in a junction: the cars on the curve it drives, looked at below, not those straight ahead of its nose)
      if (v.turning && v.bez && !o.gas) continue;
      // (Yaoundé's narrow streets: an oncoming car squeezes by)
      if (inYde && o.net && Math.cos(o.heading - v.heading) < -0.6) continue;
      if (this.standoff(v, o)) continue;
      if (o.gas && o.gas.phase !== 'fuel' && Math.abs(dx) < 40 && Math.abs(dz) < 40) {
        // turning in at a gas station, or out of it: its nose or its tail still in the lane
        const ex = Math.sin(o.heading) * DIMS[o.type].l / 2, ez = Math.cos(o.heading) * DIMS[o.type].l / 2;
        for (const k of [-1, 0, 1]) {
          const a = (dx + k * ex) * fx + (dz + k * ez) * fz;
          // (pulling out: let in from the moment it starts, unless it would come out beside me)
          if (a <= 0 || a > 35 || Math.abs(-(dx + k * ex) * fz + (dz + k * ez) * fx) > (o.gas.go && a > 5.5 ? 8 : 2.2)) continue;
          if (a < best) {
            best = a;
            bestSpeed = o.speed * Math.max(0, Math.cos(o.heading - v.heading));
            isPlayer = false;
          }
        }
        continue;
      }
      const ahead = dx * fx + dz * fz;
      if (ahead <= 0 || ahead > (hw ? 35 : far)) continue;
      const lat = Math.abs(-dx * fz + dz * fx);
      if (lat > (inYde ? (DIMS[v.type].w + DIMS[o.type].w) / 2 + 0.15 : 2.2)) continue;
      if (Math.abs((o.y ?? 0) - (v.y ?? 0)) > 3) continue; // on the bridge, or under it
      if (ahead < best) {
        best = ahead;
        bestSpeed = o.speed;
        isPlayer = false;
      }
    }
    // the police cars of a chase, however they stand
    const police = this.chasing.length && !v.turning ? this.chaseAhead(v, hw ? far : Math.min(60, far)) : null;
    if (police && police.gap + DIMS[v.type].l < best) {
      best = Math.max(0.1, police.gap + DIMS[v.type].l);
      bestSpeed = Math.max(0, police.speed);
      isPlayer = false;
    }
    // NPC riders in the lane (hoverboards riding on the road)
    for (const r of this.ridersNow()) {
      const dx = r.x - v.x, dz = r.z - v.z;
      const ahead = dx * fx + dz * fz, lat = Math.abs(-dx * fz + dz * fx);
      if (ahead <= 0 || ahead > 35 || lat > (inYde ? DIMS[v.type].w / 2 + 0.7 : 1.9)) continue;
      if (this.letsBy(v, r, ahead, lat)) continue;
      if (ahead < best) {
        best = ahead;
        bestSpeed = r.speed * Math.max(0, Math.cos(r.heading - v.heading));
        isPlayer = false;
      }
    }
    if (v.turning && v.bez) {
      // Turning across an intersection: look along the curve actually driven
      // (not straight ahead, where a rider waiting beside the curve would make
      // both of them wait for each other, or be missed while in the curve).
      const [a, b, c] = v.bez;
      for (let k = 1; k <= 7; k++) {
        const t = v.bezT + (k * 1.6) / v.bezLen;
        if (t > 1.15) break;
        const u = Math.min(1, t), w = 1 - u;
        const qx = w * w * a.x + 2 * w * u * b.x + u * u * c.x + (t > 1 ? (t - 1) * v.bezLen * Math.sin(v.heading) : 0);
        const qz = w * w * a.y + 2 * w * u * b.y + u * u * c.y + (t > 1 ? (t - 1) * v.bezLen * Math.cos(v.heading) : 0);
        for (const o of this.vehicles) {
          if (o === v || !o.active || o.gas || o.highway || k * 1.6 >= best || Math.abs(o.x - qx) > 6 || Math.abs(o.z - qz) > 6) continue;
          if (this.standoff(v, o)) continue;
          // (its nose, its middle or its tail on the curve)
          const h = DIMS[o.type].l * 0.38, sx = Math.sin(o.heading), sz = Math.cos(o.heading);
          if ((o.x - v.x) * Math.sin(v.heading) + (o.z - v.z) * Math.cos(v.heading) <= 0 || ![0, -h, h].some((e) => Math.hypot(o.x + sx * e - qx, o.z + sz * e - qz) < 1.8)) continue;
          const along = Math.max(0, Math.cos(o.heading - v.heading));
          best = k * 1.6 + (DIMS[o.type].l / 2) * along;
          bestSpeed = o.speed * along;
          isPlayer = false;
        }
        // (a car just ahead turning in at a gas station: it slows down right after the junction)
        for (const o of this.vehicles) {
          if (o === v || !o.active || o.gas?.phase !== 'in' || k * 1.6 >= best) continue;
          const back = DIMS[o.type].l / 2;
          if (Math.hypot(o.x - Math.sin(o.heading) * back - qx, o.z - Math.cos(o.heading) * back - qz) > 2) continue;
          best = k * 1.6 + back;
          bestSpeed = o.speed;
          isPlayer = false;
        }
        if (Math.hypot(player.x - qx, player.z - qz) < 2.1) {
          const d = k * 1.6;
          if (d < best) {
            best = d;
            bestSpeed = player.speed;
            isPlayer = true;
          }
          break;
        }
      }
      return { dist: best, speed: bestSpeed, isPlayer };
    }
    // (the player on the bridge over the highway, or under it: not in this car's way)
    if (player.y !== undefined && Math.abs(player.y - (v.y ?? 0)) > 3.5) return { dist: best, speed: bestSpeed, isPlayer };
    const dx = player.x - v.x, dz = player.z - v.z;
    const ahead = dx * fx + dz * fz;
    const lat = Math.abs(-dx * fz + dz * fx);
    if (ahead > 0 && ahead < 30 && lat < (inYde ? DIMS[v.type].w / 2 + 0.8 : 2.4) && ahead < best) {
      best = ahead;
      bestSpeed = player.speed;
      isPlayer = true;
    } else if (hw && this.playerHw) {
      const d = (this.playerHw.s - v.hs) * v.hDir;
      if (d >= 30 && d < far && d < best && Math.abs(this.playerHw.off - v.hLane) < 2.4) {
        best = d;
        bestSpeed = player.speed;
        isPlayer = true;
      }
    }
    return { dist: best, speed: bestSpeed, isPlayer };
  }

  private updateCity(v: Vehicle, dt: number, time: number, player: { x: number; z: number; heading: number; speed: number }) {
    const { l } = DIMS[v.type];
    let target = v.cruise * this.snowSlow(v);
    if (v.fuel) {
      v.fuel.t += dt;
      if (v.fuel.t > GAS_SEEK_TIME) v.fuel = undefined;
      else {
        // coming up to the station: slowing down, then turning in
        const d = this.gasAhead(v, v.fuel.st);
        if (d !== null && d < 45) target = Math.min(target, Math.sqrt(GAS_TURN_SPEED * GAS_TURN_SPEED + 2 * 2.4 * Math.max(0, d)));
        if (d !== null && d <= GAS_TRIGGER.z1 - GAS_TRIGGER.z0 && this.turnInAtStation(v)) return;
      }
    }
    const gap = this.gapAhead(v, player);
    if (gap.dist < Infinity) target = followSpeedCity(target, l, v.speed, gap.dist, gap.speed);
    // Held up by a rider standing still in the lane?
    const heldByPlayer = gap.isPlayer && gap.dist < 16 && player.speed < 1.5 && !v.turning;
    let redStop = false;

    if (!v.turning) {
      // Next intersection along the direction of travel
      const nextI = v.dir > 0 ? Math.ceil((v.s + 0.5) / BLOCK_SIZE) * BLOCK_SIZE : Math.floor((v.s - 0.5) / BLOCK_SIZE) * BLOCK_SIZE;
      const stopLine = nextI - v.dir * (ROAD_HALF + 4.6); // before the zebra crossing
      const distToStop = (stopLine - v.s) * v.dir;
      const ix = v.axis === 'x' ? nextI : v.road;
      const iz = v.axis === 'x' ? v.road : nextI;
      const key = `${ix},${iz}`;
      const beyondCity = Math.abs(nextI) > CITY_HALF;
      const axisName = v.axis === 'x' ? 'ew' : 'ns';
      if (!beyondCity && distToStop > -0.5 && distToStop < 30 && key !== v.lastIntersection) {
        const sig = hasSignal(ix, iz) ? getSignal(ix, iz, axisName, time) : null;
        if (sig && sig !== 'flash') {
          // (the amber choice is made once; on a green, the room beyond the junction is checked)
          const r = approachLight(sig, distToStop, v.speed, key, v.amber, sig === 'green' && distToStop < 12 && this.exitBlocked(v, nextI));
          v.amber = r.amber;
          if (r.stop) {
            // the speed from which it stops at the line braking evenly (no sudden stop)
            target = Math.min(target, stopSpeed(distToStop));
            redStop = true;
          }
        } else if ((sig === 'flash' || hasStopSign(ix, iz, axisName)) && v.stopDone !== key) {
          // (a STOP sign, or lights flashing amber: give way the same way)
          // STOP sign: full stop at the line, then go once the ring road is clear
          target = Math.min(target, Math.max(0, distToStop * 0.45 - 0.2));
          redStop = true;
          if (distToStop < 2.5 && v.speed < 0.3) {
            v.stopWait += dt;
            if (v.stopWait > 1.2 && this.junctionClear(v, ix, iz, player)) {
              v.stopDone = key;
              v.stopWait = 0;
              this.totalStopSigns++;
            }
          }
        }
      }
      // On the approach: choose the way out (the blinker shows it); at the line, take it
      if (!beyondCity && distToStop < 30 && key !== v.lastIntersection && v.turnPlan?.key !== key) v.turnPlan = { key, choice: this.chooseTurn(v, ix, iz) };
      // (its way through is not free: it waits at the line, never in the middle; kept waiting too long, it goes another way)
      if (!beyondCity && distToStop > -0.5 && distToStop < 24 && !redStop && key !== v.lastIntersection && (v.speed * v.speed) / 10 < distToStop + 1 && this.wayTaken(v, ix, iz, distToStop, v.turnPlan?.choice ?? 'straight', player)) {
        target = Math.min(target, stopSpeed(distToStop));
        redStop = true;
        v.yieldT = (v.yieldT ?? 0) + dt;
        if (distToStop > 4) v.yieldT = 0;
        if (v.yieldT > YIELD_PATIENCE && !v.plow && !v.fuel) {
          v.yieldT = 0;
          v.turnPlan = { key, choice: this.chooseTurn(v, ix, iz) };
        }
      }
      if (!beyondCity && distToStop <= 0.4 && key !== v.lastIntersection && target > 0.5) {
        v.yieldT = 0;
        v.lastIntersection = key;
        const choice = v.turnPlan?.key === key ? v.turnPlan.choice : this.chooseTurn(v, ix, iz);
        v.turnPlan = undefined;
        this.planTurn(v, ix, iz, choice);
      }
      if (beyondCity && distToStop <= 0) {
        // City edge: U-turn into the opposite direction
        v.dir = (v.dir * -1) as 1 | -1;
        v.heading = this.headingOf(v.axis, v.dir);
      }
    }

    if (heldByPlayer && !redStop) v.blockedT += dt;
    else v.blockedT = Math.max(0, v.blockedT - dt * 2);
    // First try to go round the rider, honk only if that is impossible.
    if (v.blockedT > 1.2 && Math.abs(v.laneTarget - v.lane) < 0.01) {
      if (this.tryCityLaneChange(v, player)) { v.blockedT = 0; v.homeT = 6; }
    }
    // Way clear again: back to its own lane (slow on the left, fast on the right), not in the middle of a turn
    if (this.backHome(v, dt, Math.abs(v.laneTarget - v.lane) < 0.01 && Math.abs(v.lane - (v.homeLane ?? v.lane)) > 0.5 && !v.turnPlan)) {
      this.tryCityLaneChange(v, player);
    }
    if (v.blockedT > 1.8) this.tryHonk(v, 'blocked');

    v.speed = carSpeedStep(v.speed, target, dt);
    // Pulling away after a real stop (a red light, a STOP sign, a jam), near the player: the engine revs
    if (v.speed < 0.6) v.stillT = (v.stillT ?? 0) + dt;
    else if (v.speed > 2.2) {
      if ((v.stillT ?? 0) > 1.2 && Math.hypot(v.x - player.x, v.z - player.z) < 45) this.pullAwayQueue.push({ x: v.x, z: v.z, type: v.type });
      v.stillT = 0;
    }
    if (v.honk > 0) v.honk -= dt;
    if (v.honkCooldown > 0) v.honkCooldown -= dt;

    if (v.turning && v.bez) {
      v.bezT += (v.speed * dt) / v.bezLen;
      const t = Math.min(1, v.bezT);
      const [a, b, c] = v.bez;
      const x = (1 - t) * (1 - t) * a.x + 2 * (1 - t) * t * b.x + t * t * c.x;
      const z = (1 - t) * (1 - t) * a.y + 2 * (1 - t) * t * b.y + t * t * c.y;
      const tx = 2 * (1 - t) * (b.x - a.x) + 2 * t * (c.x - b.x);
      const tz = 2 * (1 - t) * (b.y - a.y) + 2 * t * (c.y - b.y);
      v.x = x;
      v.z = z;
      if (Math.hypot(tx, tz) > 1e-4) v.heading = Math.atan2(tx, tz);
      if (t >= 1) {
        v.turning = false;
        v.axis = v.nextAxis;
        v.dir = v.nextDir;
        v.road = v.nextRoad;
        v.s = v.axis === 'x' ? v.x : v.z;
        v.heading = this.headingOf(v.axis, v.dir);
      }
    } else {
      v.s += v.dir * v.speed * dt;
      const dl = v.laneTarget - v.lane;
      // Blinker on for a moment, then over to the next lane
      if ((v.signalT ?? 0) > 0 && Math.abs(dl) > 0.01) v.signalT! -= dt;
      else {
        // (slower from a standstill; not over into a police car beside it, nor someone on foot)
        const rate = Math.min(1.8, 0.9 + v.speed * 0.4) * dt, lane = v.lane + Math.max(-rate, Math.min(rate, dl));
        const q = this.lanePos(v.axis, v.dir, v.road, lane, v.s);
        if (!this.intoChase(v, q) && !this.intoSomeone(v, q)) v.lane = lane;
      }
      const p = this.lanePos(v.axis, v.dir, v.road, v.lane, v.s);
      // Its nose a little towards the lane it moves to, turned as a car turns (never sideways, even hardly moving)
      const h = this.headingOf(v.axis, v.dir), left = (p.x - v.x) * Math.cos(h) - (p.z - v.z) * Math.sin(h);
      const nose = Math.abs(dl) > 0.01 ? Math.max(-0.35, Math.min(0.35, Math.atan2(left, Math.max(1e-3, v.speed * dt)))) : 0;
      const off = Math.atan2(Math.sin(h + nose - v.heading), Math.cos(h + nose - v.heading));
      v.heading = Math.abs(off) > 0.8 ? h : v.heading + Math.max(-1.2 * dt, Math.min(1.2 * dt, off));
      v.x = p.x;
      v.z = p.z;
    }
  }

  /**
   * Two cars in a junction waiting for each other (their ways crossing): true
   * for the one that goes first, till it is out of the junction.
   */
  private standoff(v: Vehicle, o: Vehicle): boolean {
    // (asked for every pair of cars, each frame: the usual case, cars that move, costs nothing)
    if (v.firstOut === undefined && v.stuckT < STANDOFF_TIME) return false;
    if (v.firstOut !== undefined) {
      if (v.firstOut.key === inJunction(v)) return v.firstOut.over === o.id;
      v.firstOut = undefined;
    }
    if (v.stuckT < STANDOFF_TIME || o.stuckT < STANDOFF_TIME || v.id > o.id || o.vanish > 0 || o.firstOut?.over === v.id) return false;
    if (Math.cos(o.heading - v.heading) > 0.7) return false; // (one behind the other: a queue)
    if (Math.hypot(o.x - v.x, o.z - v.z) > 9) return false;
    const key = inJunction(v);
    if (!key || key !== inJunction(o)) return false;
    v.firstOut = { key, over: o.id };
    return true;
  }

  /** Points of a car's way through junction (ix, iz), from its line (or from where it is on its turn) to past the far side. */
  private wayThrough(v: Vehicle, ix: number, iz: number, choice: 'straight' | 'left' | 'right'): { x: number; z: number }[] {
    const out: { x: number; z: number }[] = [];
    const N = 8;
    const curve = (a: THREE.Vector2, b: THREE.Vector2, c: THREE.Vector2, from: number) => {
      for (let k = 0; k <= N; k++) {
        const t = from + ((1 - from) * k) / N, w = 1 - t;
        out.push({ x: w * w * a.x + 2 * w * t * b.x + t * t * c.x, z: w * w * a.y + 2 * w * t * b.y + t * t * c.y });
      }
    };
    if (v.turning && v.bez) {
      curve(v.bez[0], v.bez[1], v.bez[2], Math.min(1, v.bezT));
      return out;
    }
    const along = v.axis === 'x' ? ix : iz, far = along + v.dir * (ROAD_HALF + 1);
    if (choice === 'straight') {
      for (let k = 0; k <= N; k++) out.push(this.lanePos(v.axis, v.dir, v.road, v.laneTarget, v.s + ((far - v.s) * k) / N));
      return out;
    }
    const nextAxis: 'x' | 'z' = v.axis === 'x' ? 'z' : 'x', nextDir = this.turnDir(v, choice);
    const lane = choice === 'right' ? LANE_OUTER_CENTER : LANE_INNER_CENTER;
    const e = this.lanePos(nextAxis, nextDir, nextAxis === 'x' ? iz : ix, lane, (nextAxis === 'x' ? ix : iz) + nextDir * (ROAD_HALF + 1));
    const end = new THREE.Vector2(e.x, e.z), start = new THREE.Vector2(v.x, v.z);
    curve(start, v.axis === 'x' ? new THREE.Vector2(end.x, start.y) : new THREE.Vector2(start.x, end.y), end, 0);
    return out;
  }

  /**
   * Car `v`, `dist` metres before its line at junction (ix, iz): is its way
   * through taken? By a car still in the junction whose way crosses its own,
   * by one coming the other way that goes first (straight on before a turn, a
   * right turn before a left one), or by one standing where it would come out.
   */
  private wayTaken(v: Vehicle, ix: number, iz: number, dist: number, choice: 'straight' | 'left' | 'right', player: { x: number; z: number; heading: number; speed: number }): boolean {
    if (choice !== 'straight') {
      // (a rider going straight on in the lane it would turn across: they met in the middle of the junction)
      const x = v.axis === 'x', to = this.turnDir(v, choice);
      const beside = (r: { x: number; z: number; heading: number; speed: number }) => {
        const side = (x ? r.z - v.z : r.x - v.x) * to, ahead = (x ? r.x - v.x : r.z - v.z) * v.dir;
        return side > 1.4 && side < 6 && ahead > -(5 + r.speed * 3) && ahead < Math.max(0, dist) + ROAD_HALF * 2 && Math.cos(r.heading - v.heading) > 0.8;
      };
      if (beside(player) || this.ridersNow().some(beside)) return true;
    }
    let mine: { x: number; z: number }[] | null = null;
    const crosses = (o: Vehicle, c: 'straight' | 'left' | 'right') => {
      mine ??= this.wayThrough(v, ix, iz, choice);
      const his = this.wayThrough(o, ix, iz, c);
      return mine.some((a) => his.some((b) => Math.hypot(a.x - b.x, a.z - b.z) < WAY_CLEARANCE));
    };
    const rank = { straight: 0, right: 1, left: 2 };
    const key = `${ix},${iz}`;
    const box = ROAD_HALF + 1;
    for (const o of this.vehicles) {
      if (o === v || !o.active || o.highway || o.ramp || o.net || o.gas || o.vanish > 0) continue;
      const dx = o.x - ix, dz = o.z - iz;
      if (Math.abs(dx) > 45 || Math.abs(dz) > 45) continue;
      const left = ((o.axis === 'x' ? ix : iz) - o.dir * (ROAD_HALF + 4.6) - o.s) * o.dir;
      const onRoad = o.road === (o.axis === 'x' ? iz : ix);
      if ((Math.abs(dx) < box && Math.abs(dz) < box) || (o.lastIntersection === key && (o.turning || (onRoad && left > -5 && left < 1)))) {
        // (the one just ahead in the same lane, going the same way: followed as usual)
        if (!o.turning && o.axis === v.axis && o.dir === v.dir && Math.abs(o.lane - v.lane) < 1.6) continue;
        if (crosses(o, 'straight')) return true;
        continue;
      }
      if (choice !== 'straight' && !o.turning && o.speed < 1.5) {
        // standing just past the junction in the lane it turns into
        const nextAxis = v.axis === 'x' ? 'z' : 'x', nextDir = this.turnDir(v, choice);
        const along = (nextAxis === 'x' ? dx : dz) * nextDir - ROAD_HALF;
        const lane = choice === 'right' ? LANE_OUTER_CENTER : LANE_INNER_CENTER;
        if (o.axis === nextAxis && o.dir === nextDir && Math.abs(nextAxis === 'x' ? dz : dx) < ROAD_HALF && Math.abs(o.lane - lane) < 1.6
          && along > -2 && along < DIMS[v.type].l + 2.5 + DIMS[o.type].l / 2) return true;
      }
      // coming the other way, about to go in
      if (o.turning || o.axis !== v.axis || o.road !== v.road) continue;
      // (or beside it in the other lane, when it would turn across it)
      if (o.dir === v.dir && (choice === 'straight' || Math.abs(o.lane - v.lane) < 1.6)) continue;
      if (left < -3 || left > Math.max(5, o.speed * 3.5) || (o.speed < 0.5 && (o.stillT ?? 0) > 2.5)) continue;
      const his = o.turnPlan?.choice ?? 'straight';
      const first = rank[his] !== rank[choice] ? rank[his] < rank[choice] : Math.abs(left - dist) > 2 ? left < dist : o.id < v.id;
      if (first && crosses(o, his)) return true;
    }
    return false;
  }

  /**
   * No room just beyond the junction in this car's lane (a car standing
   * there): going in would leave it stuck in the middle of the junction.
   */
  private exitBlocked(v: Vehicle, nextI: number): boolean {
    const need = DIMS[v.type].l + 2.5;
    for (const o of this.vehicles) {
      if (o === v || !o.active || o.highway || o.turning || o.axis !== v.axis || o.dir !== v.dir || Math.abs(o.road - v.road) > 1) continue;
      if (Math.abs(o.lane - v.lane) > 1.6) continue;
      const beyond = (o.s - nextI) * v.dir - ROAD_HALF; // its position past the far side of the junction
      if (beyond > -2 && beyond < need + DIMS[o.type].l / 2 && o.speed < 1.5) return true;
    }
    return false;
  }

  /** Vehicles coming to each junction, by axis (for the light controllers). */
  signalDemand(player?: { x: number; z: number; heading: number; speed: number; mounted?: boolean }): Map<string, { ns: number; ew: number }> {
    const out = new Map<string, { ns: number; ew: number }>();
    const add = (ix: number, iz: number, ax: 'ns' | 'ew') => {
      const k = `${ix},${iz}`;
      const e = out.get(k) ?? { ns: 0, ew: 0 };
      e[ax]++;
      out.set(k, e);
    };
    for (const v of this.vehicles) {
      if (!v.active || v.highway || v.ramp || v.turning || v.vanish > 0) continue;
      const nextI = v.dir > 0 ? Math.ceil((v.s + 0.5) / BLOCK_SIZE) * BLOCK_SIZE : Math.floor((v.s - 0.5) / BLOCK_SIZE) * BLOCK_SIZE;
      const d = (nextI - v.dir * (ROAD_HALF + 4.6) - v.s) * v.dir;
      if (d < -0.5 || d > 60) continue;
      add(v.axis === 'x' ? nextI : v.road, v.axis === 'x' ? v.road : nextI, v.axis === 'x' ? 'ew' : 'ns');
    }
    // the rider counts too (on the road, riding along it towards a junction)
    if (player && player.mounted && player.speed > 1 && Math.max(Math.abs(player.x), Math.abs(player.z)) < CITY_HALF) {
      const fx = Math.sin(player.heading), fz = Math.cos(player.heading);
      const alongX = Math.abs(fx) > 0.8, alongZ = Math.abs(fz) > 0.8;
      if (alongX || alongZ) {
        const s = alongX ? player.x : player.z, dir = Math.sign(alongX ? fx : fz);
        const road = Math.round((alongX ? player.z : player.x) / BLOCK_SIZE) * BLOCK_SIZE;
        const nextI = dir > 0 ? Math.ceil((s + 0.5) / BLOCK_SIZE) * BLOCK_SIZE : Math.floor((s - 0.5) / BLOCK_SIZE) * BLOCK_SIZE;
        if ((nextI - s) * dir < 60) add(alongX ? nextI : road, alongX ? road : nextI, alongX ? 'ew' : 'ns');
      }
    }
    return out;
  }

  /**
   * STOP sign at junction (ix, iz) for car `v`: nobody in the junction, nobody
   * on the crossing in front of it, no car or rider coming along the ring road
   * (the priority road) who would get there within about 5 s.
   */
  private junctionClear(v: Vehicle, ix: number, iz: number, player: { x: number; z: number; heading: number; speed: number }): boolean {
    const box = ROAD_HALF + 1.5;
    const mainAlongX = v.axis === 'z'; // the ring road crosses our street
    const mainRoad = mainAlongX ? iz : ix;
    for (const o of this.vehicles) {
      if (o === v || !o.active || o.highway || o.vanish > 0) continue;
      if (Math.abs(o.x - ix) < box && Math.abs(o.z - iz) < box) return false;
      if (o.turning || o.axis === v.axis || o.road !== mainRoad) continue;
      const toward = ((o.axis === 'x' ? ix : iz) - o.s) * o.dir;
      if (toward < -box) continue; // gone past
      if (o.speed < 0.5 && toward - ROAD_HALF > 4) continue; // standing still further back: not coming
      if (toward - ROAD_HALF < Math.max(14, o.speed * 5)) return false;
    }
    const pdx = player.x - ix, pdz = player.z - iz;
    if (Math.abs(pdx) < box && Math.abs(pdz) < box) return false;
    if (player.speed > 1 && (mainAlongX ? Math.abs(pdz) : Math.abs(pdx)) < ROAD_HALF) {
      const d = mainAlongX ? Math.abs(pdx) : Math.abs(pdz);
      const closing = mainAlongX ? -Math.sign(pdx) * Math.sin(player.heading) * player.speed : -Math.sign(pdz) * Math.cos(player.heading) * player.speed;
      if (closing > 0.5 && d - ROAD_HALF < Math.max(14, closing * 5)) return false;
    }
    for (const r of this.ridersNow()) if (Math.abs(r.x - ix) < box && Math.abs(r.z - iz) < box) return false;
    for (const p of this.pedsNow()) {
      const along = mainAlongX ? p.z - iz : p.x - ix, lat = mainAlongX ? p.x - ix : p.z - iz;
      if (Math.abs(lat) < ROAD_HALF + 0.5 && Math.abs(along) < ROAD_HALF + 4.5) return false;
    }
    return true;
  }

  /** New direction (±1 along the other axis) for a turn at a junction. */
  private turnDir(v: Vehicle, choice: 'left' | 'right'): 1 | -1 {
    return v.axis === 'z'
      ? (((choice === 'right' ? -1 : 1) * v.dir) as 1 | -1) // moving +z, right = -x
      : (((choice === 'right' ? 1 : -1) * v.dir) as 1 | -1); // moving +x, right = +z
  }

  /** Way out of junction (ix, iz): straight on more often, turns where the city goes on. */
  private chooseTurn(v: Vehicle, ix: number, iz: number): 'straight' | 'left' | 'right' {
    if (v.plow && v.plowHome) return this.depotTurn(ix, iz, v.axis, v.dir);
    if (v.fuel) return this.gasTurn(v.fuel.st, ix, iz, v.axis, v.dir);
    const curAlong = v.axis === 'x' ? ix : iz;
    const straightOk = Math.abs(curAlong + v.dir * BLOCK_SIZE) <= CITY_HALF;
    const turnOk = (choice: 'left' | 'right') => {
      const along = v.axis === 'x' ? iz : ix; // coordinate along the new axis
      return Math.abs(along + this.turnDir(v, choice) * BLOCK_SIZE) <= CITY_HALF;
    };
    const options: ('straight' | 'left' | 'right')[] = [];
    // (right turns from the right lane, left turns from the left one — unless it can only turn there)
    const outer = v.laneTarget > (LANE_INNER_CENTER + LANE_OUTER_CENTER) / 2;
    if (straightOk) options.push('straight', 'straight', 'straight');
    if (turnOk('right') && (outer || !straightOk)) options.push('right');
    if (turnOk('left') && (!outer || !straightOk)) options.push('left');
    // At a ramp junction, straight on is up the ramp to the highway
    if (!straightOk && this.rampAhead(v, ix, iz) >= 0) {
      if (Math.random() < RAMP_UP_SHARE) return 'straight';
    }
    return options.length ? options[Math.floor(Math.random() * options.length)] : 'straight';
  }

  private planTurn(v: Vehicle, ix: number, iz: number, choice: 'straight' | 'left' | 'right') {
    const curAlong = v.axis === 'x' ? ix : iz;
    if (choice === 'straight' && Math.abs(curAlong + v.dir * BLOCK_SIZE) > CITY_HALF) {
      const k = this.rampAhead(v, ix, iz);
      if (k >= 0) {
        this.enterRampUp(v, k);
        this.rampCount.fromCity++;
        return;
      }
      // Dead end (should not happen on the grid): U-turn.
      v.dir = (v.dir * -1) as 1 | -1;
      return;
    }
    if (choice === 'straight') return;
    const turnDir = (c: 'left' | 'right') => this.turnDir(v, c);
    v.turnSide = choice;
    const nextAxis: 'x' | 'z' = v.axis === 'x' ? 'z' : 'x';
    const nextDir = turnDir(choice);
    const nextRoad = nextAxis === 'x' ? iz : ix;
    const nextAlong = nextAxis === 'x' ? ix : iz;
    const exitS = nextAlong + nextDir * (ROAD_HALF + 1);
    const lane = choice === 'right' ? LANE_OUTER_CENTER : LANE_INNER_CENTER;
    v.laneTarget = lane;
    const start = new THREE.Vector2(v.x, v.z);
    const endP = this.lanePos(nextAxis, nextDir, nextRoad, lane, exitS);
    const end = new THREE.Vector2(endP.x, endP.z);
    // Control point: intersection of the two lane lines
    const ctrl = v.axis === 'x' ? new THREE.Vector2(end.x, start.y) : new THREE.Vector2(start.x, end.y);
    v.bez = [start, ctrl, end];
    v.bezT = 0;
    v.bezLen = start.distanceTo(ctrl) + ctrl.distanceTo(end);
    v.turning = true;
    v.nextAxis = nextAxis;
    v.nextDir = nextDir;
    v.nextRoad = nextRoad;
    v.lane = lane;
  }

  private updateHighway(v: Vehicle, dt: number, player: { x: number; z: number; speed: number }) {
    let target = Math.min(v.cruise * this.snowSlow(v), this.planExit(v, player));
    if (v.ramp) return; // off round the loop to the city (see planExit)
    if (v.hDir > 0 && v.hs > HIGHWAY_LENGTH - 620) {
      // The end: into the right-hand lane (the two draw together), slowing down for the road to Les Érables
      if (Math.abs(v.hLaneTarget - HW_LANE_OFFSETS[1]) > 0.05 && Math.abs(v.hLaneTarget - v.hLane) < 0.01 && !this.tryHighwayLaneChange(v, player) && v.hs > HIGHWAY_LENGTH - 330) {
        target = Math.min(target, 9);
      }
      target = Math.min(target, 17 + Math.max(0, HIGHWAY_LENGTH - 250 - v.hs) * 0.04);
    }
    if (v.hDir < 0 && v.hs < HW_START + 620) {
      // The north end of the A1 Nord: into the right-hand lane (the two draw together), slowing down for the road on to the district
      if (Math.abs(v.hLaneTarget + HW_LANE_OFFSETS[1]) > 0.05 && Math.abs(v.hLaneTarget - v.hLane) < 0.01 && !this.tryHighwayLaneChange(v, player) && v.hs < HW_START + 330) {
        target = Math.min(target, 9);
      }
      target = Math.min(target, 17 + Math.max(0, v.hs - HW_START - 250) * 0.04);
    }
    const gap = this.gapAhead(v, player);
    if (gap.dist < Infinity) {
      // (as the autopilot, its safety distance at 20 m)
      target = Math.min(target, followSpeed(gap.dist - DIMS[v.type].l, gap.speed, 7 + v.speed * 0.55));
    }
    const held = gap.isPlayer && gap.dist < 30 && player.speed < 3;
    if (held) v.blockedT += dt;
    else v.blockedT = Math.max(0, v.blockedT - dt * 2);
    if (v.blockedT > 0.8 && Math.abs(v.hLaneTarget - v.hLane) < 0.01) {
      if (this.tryHighwayLaneChange(v, player)) { v.blockedT = 0; v.homeT = 8; }
    }
    // Way clear again: back to its own lane (slow on the left, fast on the right), except at the end where all keep right
    const nearEnd = (v.hDir > 0 && v.hs > HIGHWAY_LENGTH - 620) || (v.hDir < 0 && v.hs < HW_START + 700);
    if (this.backHome(v, dt, !nearEnd && v.exitPlan === undefined && !v.park && Math.abs(v.hLaneTarget - v.hLane) < 0.01 && Math.abs(Math.abs(v.hLane) - (v.homeLane ?? Math.abs(v.hLane))) > 0.5)) {
      if (gap.dist > 40) this.tryHighwayLaneChange(v, player);
    }
    if (v.blockedT > 1.5) this.tryHonk(v, 'blocked');
    v.speed += (target - v.speed) * Math.min(1, dt * (target < v.speed ? 3 : 0.8));
    if (v.honk > 0) v.honk -= dt;
    if (v.honkCooldown > 0) v.honkCooldown -= dt;
    if ((v.signalT ?? 0) > 0 && Math.abs(v.hLaneTarget - v.hLane) > 0.01) v.signalT! -= dt;
    else {
      const lane = v.hLane + Math.max(-1.6 * dt, Math.min(1.6 * dt, v.hLaneTarget - v.hLane));
      if (lane !== v.hLane && !(this.chasing.length && this.intoChase(v, getHighwayPointAtS(v.hs, hwLaneAt(v.hs, lane))))) v.hLane = lane;
    }
    const hs0 = v.hs;
    v.hs += v.hDir * v.speed * dt;
    // The U-turns at km 10: now and then a car of the right-hand lane with no trip of its own turns back the way it came
    if (!v.plow && v.trip === undefined && v.exitPlan === undefined && Math.abs(v.hLane * v.hDir - HW_LANE_OFFSETS[1]) < 0.3 && Math.abs(v.hLaneTarget - v.hLane) < 0.01) {
      const link = utLinks().find((q) => q.dir === v.hDir && (hs0 - q.hw0) * q.dir < 0 && (v.hs - q.hw0) * q.dir >= 0);
      if (link && Math.random() < UT_SHARE) {
        const s0 = link.hw0;
        v.highway = false;
        v.net = { link: link.l, along: Math.min(link.l.len, (v.hs - s0) * link.dir) };
        this.updateNet(v, 0, player);
        return;
      }
    }
    // A rest area ahead: now and then a car of the right-hand lane turns off to park there a while
    if (Math.abs(Math.abs(v.hLane) - HW_LANE_OFFSETS[1]) < 0.3 && Math.abs(v.hLaneTarget - v.hLane) < 0.01 && v.exitPlan === undefined) {
      for (let k = 0; k < REST_AREAS.length; k++) {
        const r = REST_AREAS[k];
        if (r.side !== v.hDir) continue;
        const s0 = r.s - r.side * (REST.reach + 60);
        if ((hs0 - s0) * v.hDir >= 0 || (v.hs - s0) * v.hDir < 0) continue;
        if (v.plow || Math.random() > REST_STOP_SHARE) break;
        const taken = new Set(this.vehicles.filter((o) => o.active && o.park?.area === r).map((o) => o.park!.bay));
        const free = restFreeBays(k).filter((t) => !taken.has(t));
        const link = NET_LINKS.find((l) => l.rest === r && l.exit);
        if (!free.length || !link) break;
        v.highway = false;
        v.net = { link, along: Math.min(link.len, Math.abs(v.hs - s0)) };
        v.park = { area: r, bay: free[Math.floor(Math.random() * free.length)], k: 0, wait: 0 };
        this.updateNet(v, 0, player);
        return;
      }
    }
    if (v.hDir < 0 && v.hs <= HW_START) {
      // the road on to the residential district carries on from the carriageway
      const link = linksFrom(netNode(`B:${HW_START}`))[0];
      if (!link) {
        this.release(v);
        return;
      }
      v.highway = false;
      v.net = { link, along: Math.min(link.len, HW_START - v.hs) };
      v.cruise = this.cruiseOf(v, 'erables');
      v.exitPlan = undefined;
      this.updateNet(v, 0, player);
      return;
    }
    if (v.hDir > 0 && v.hs >= HIGHWAY_LENGTH) {
      // the road down to Les Érables carries on from the carriageway
      const link = linksFrom(netNode(`A:${HIGHWAY_LENGTH}`))[0];
      v.highway = false;
      v.net = { link, along: Math.min(link.len, v.hs - HIGHWAY_LENGTH) };
      v.cruise = this.cruiseOf(v, 'erables');
      v.exitPlan = undefined;
      if (v.trip === 'home') this.tripsDone.home++;
      this.updateNet(v, 0, player);
      return;
    }
    this.placeOnHighway(v);
  }

  /** Ramp going on from junction (ix, iz) the way the car drives (-1: none). */
  private rampAhead(v: Vehicle, ix: number, iz: number): number {
    return rampFromJunction(ix, iz, v.axis === 'x' ? v.dir : 0, v.axis === 'z' ? v.dir : 0);
  }

  /** From the gate's junction out to the highway (from where the car is). */
  private enterRampUp(v: Vehicle, k: number) {
    const r = rampUpRoute(k);
    v.ramp = { k, up: true, run: startRun([{ x: v.x, z: v.z }, ...r.pts]), merge: r.merge + 1, curveEnd: r.pts.length };
    v.turning = false;
    v.bez = null;
    v.turnPlan = undefined;
  }

  /** Off the carriageway to the city: round the loop, over the bridge and in by the gate. */
  private enterRampDown(v: Vehicle, k: number) {
    const r = rampDownRoute(k);
    v.ramp = { k, up: false, run: startRun(r.pts), merge: 0, curveEnd: r.turnEnd };
    v.highway = false;
    v.exitPlan = undefined;
  }

  /** Nothing on the right lane of the carriageway to Les Érables about to pass where the slip road joins it (nor the player). */
  private mergeClear(v: Vehicle, _k: number, player: { x: number; z: number; speed: number }): boolean {
    const g = MERGE_S;
    // travelling +s: those coming have a smaller s; the lanes join over the 110 m after g
    const coming = (s: number, lane: number) => s > g - 100 && s < g + 30 && Math.abs(lane - HW_LANE_OFFSETS[1]) < 3;
    for (const o of this.vehicles) if (o !== v && o.active && o.highway && o.hDir === 1 && coming(o.hs, o.hLane)) return false;
    // riders and the player: where they are across the carriageway
    const onRoad = (x: number, z: number) => {
      const p = hwProject(x, z, false, _proj);
      return Boolean(p && Math.abs(p.off) <= HW_HALF_WIDTH && coming(p.s, p.off));
    };
    for (const r of this.ridersNow()) if (onRoad(r.x, r.z)) return false;
    if (onRoad(player.x, player.z)) return false;
    const end = rampUpRoute(0).pts.at(-1)!;
    if (Math.hypot(player.x - end.x, player.z - end.z) < 12) return false;
    return true;
  }

  /** Between the gate and the highway: following the car in front, giving way before the merge, slowing down for the loop and the city. */
  private updateRamp(v: Vehicle, dt: number, player: { x: number; z: number; heading: number; speed: number }) {
    const R = v.ramp!;
    let target = R.up ? RAMP_SPEED : RAMP_SPEED * 0.85;
    const gap = this.gapAhead(v, player);
    if (gap.dist < Infinity) {
      const safe = DIMS[v.type].l + 3 + v.speed * 0.9;
      if (gap.dist < safe) target = Math.min(target, Math.max(0, gap.speed * 0.9 - (safe - gap.dist) * 1.2));
    }
    if (R.up) {
      // give way to the carriageway before merging (then speed up onto it)
      const toMerge = runDistTo(R.run, R.merge);
      if (toMerge > 0 && toMerge < 70 && !this.mergeClear(v, R.k, player)) target = Math.min(target, Math.max(0, (toMerge - 3) * 0.45));
      else if (toMerge <= 0) target = 24;
    } else {
      // off the carriageway the loop is taken at 50 km/h, then over the bridge and in to the city junction
      if (R.run.i < DOWN_LOOP_END) target = Math.min(target, 13);
      target = Math.min(target, 6 + runLeft(R.run) * 0.12);
    }
    v.speed += (target - v.speed) * Math.min(1, dt * (target < v.speed ? 3 : 1.2));
    if (v.honk > 0) v.honk -= dt;
    if (v.honkCooldown > 0) v.honkCooldown -= dt;
    const done = advanceRun(R.run, Math.max(0, v.speed) * dt);
    const p = runPose(R.run);
    v.x = p.x;
    v.z = p.z;
    v.heading = p.heading;
    if (!done) return;
    v.ramp = undefined;
    if (R.up) {
      // on the carriageway
      const r = rampUpRoute(R.k);
      v.highway = true;
      this.rampCount.up++;
      v.hs = r.s;
      v.hDir = r.hDir;
      v.hLane = v.hLaneTarget = r.hLane;
      v.cruise = this.cruiseOf(v, 'highway');
      v.homeLane = HW_LANE_OFFSETS[laneForCruise(v.cruise, 'highway') === 'left' ? 0 : 1];
      v.exitSeen = R.k;
      v.exitPlan = undefined;
      // (most of the cars leaving town by this road live in Les Érables: on their way home)
      v.trip = v.plow ? (v.plowHome ? 'city' : undefined) : Math.random() < CITY_TO_HOME ? 'home' : undefined;
      v.homeNode = undefined;
      v.garage = false;
    } else {
      // back in the city, in the lane towards the junction
      const d = rampDownRoute(R.k);
      this.rampCount.toCity++;
      if (v.trip === 'city') this.tripsDone.toCity++;
      v.trip = undefined;
      v.highway = false;
      v.axis = v.nextAxis = d.axis;
      v.dir = v.nextDir = d.dir;
      v.road = v.nextRoad = d.road;
      v.lane = v.laneTarget = d.lane;
      v.s = d.s;
      v.lastIntersection = '';
      v.stopDone = '';
      v.turnPlan = undefined;
      v.cruise = this.cruiseOf(v, 'city');
      v.homeLane = !v.plow && laneForCruise(v.cruise, 'city') === 'left' ? LANE_INNER_CENTER : LANE_OUTER_CENTER;
    }
  }

  /**
   * Carriageway to the city: about a third of the cars leave it at the
   * interchange (the others go on into the tunnel). They signal, get into the
   * right lane, slow down and leave it round the loop. Returns a speed limit
   * for the way to the exit.
   */
  private planExit(v: Vehicle, player: { x: number; z: number }): number {
    if (v.hDir !== -1) return Infinity;
    // metres to where the cars leave the carriageway
    const d = v.hs - (RAMP_GAP_S[0] + 30);
    if (d < 0) return Infinity; // past it
    if (d < 260 && v.exitSeen !== 0) {
      v.exitSeen = 0;
      // (a car of Les Érables on its way into town always leaves here)
      v.exitPlan = v.trip === 'city' || Math.random() < RAMP_EXIT_SHARE ? 0 : undefined;
    }
    if (v.exitPlan === undefined) return Infinity;
    const k = v.exitPlan;
    const inRight = Math.abs(v.hLane + HW_LANE_OFFSETS[1]) < 0.05;
    if (!inRight && d > 50 && d < 260 && Math.abs(v.hLaneTarget - v.hLane) < 0.01) this.tryHighwayLaneChange(v, player);
    if (d > 300) {
      // went past it
      v.exitPlan = undefined;
      return Infinity;
    }
    if (d < Math.max(1, v.speed * 0.05)) {
      if (inRight) {
        this.enterRampDown(v, k);
        this.rampCount.down++;
      } else v.exitPlan = undefined;
      return Infinity;
    }
    return 14 + d * 0.12;
  }

  /** Wheels: turning with the distance driven, the front ones steering with the turn of the car. */
  private animateWheels(v: Vehicle, dt: number) {
    let dh = v.heading - (v.lastHeading ?? v.heading);
    dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    v.lastHeading = v.heading;
    const yaw = dt > 0 ? dh / dt : 0;
    // Angle of the front wheels for this rate of turn (wheelbase 0.64 × length),
    // shown 1.6 times wider so it reads from the board (up to 35°)
    const target = Math.max(-0.61, Math.min(0.61, 1.6 * Math.atan((DIMS[v.type].l * 0.64 * yaw) / Math.max(1, v.speed))));
    v.steer = (v.steer ?? 0) + (target - (v.steer ?? 0)) * Math.min(1, dt * 10);
    v.spin = ((v.spin ?? 0) + (v.speed * dt) / wheelLayout(v.type).y) % (Math.PI * 2);
  }

  /** Is its engine running? (not at a pump, in a wash, or in a bay of a rest area) */
  private engineOn(v: Vehicle): boolean {
    return v.gas?.phase !== 'fuel' && v.gasSeen === undefined && v.wash?.phase !== 'wash' && v.park?.phase !== 'parked';
  }
  /** The wipers of a car in the picture, a frame on; `snow`: lying on it. */
  private wipersOf(c: { wipe?: WiperState }, id: number, on: boolean, snow: number): WiperState {
    return (c.wipe = stepWipers(c.wipe, this.now, id, on, Math.max(snow, windscreens.wet.value) > 0.15));
  }

  private render(time: number, dt: number) {
    const fleet = this.fleet;
    // Instance slots are stable per vehicle; unused slots are collapsed to zero scale.
    if (fleet) fleet.begin();
    else {
      for (const t of TYPES) {
        const m = this.meshes[t];
        if (!m) continue;
        m.body.count = m.dark.count = m.lights.count = this.slotsOf(t);
        if (m.bar) m.bar.count = this.slotsOf(t);
      }
    }
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    const used = Object.fromEntries(TYPES.map((t) => [t, new Set<number>()])) as Record<VehicleType, Set<number>>;
    let honking: Vehicle | null = null;
    for (const v of this.vehicles) {
      if (!v.active) continue;
      this.animateWheels(v, dt);
      // Appearing: grows in; vanishing: squeezed thin and tall, then gone
      const a = v.appear < 1 ? 1 - Math.pow(1 - v.appear, 3) : 1;
      const k = v.vanish > 0 ? Math.min(1, v.vanish) : 0;
      const sxz = a * (1 - k * k), sy = a * (1 + k * 0.6) * (1 - k * k * k);
      const skid = this.skidOf(v, dt);
      this.q.setFromAxisAngle(UP, v.heading + skid + k * k * 2.5);
      if (v.pitch) this.q.multiply(this.qPitch.setFromAxisAngle(X_AXIS, -v.pitch));
      // (a motorcycle leans into its turns)
      if (v.steer && isMoto(v.type)) this.q.multiply(this.qPitch.setFromAxisAngle(Z_AXIS, -Math.max(-0.4, Math.min(0.4, v.steer * Math.min(v.speed, 9) * 0.16))));
      this.tmpV.set(v.x, (v.y ?? 0) + k * 0.8, v.z);
      if (skid) {
        // (round its front axle: it is the tail that goes)
        const f = DIMS[v.type].l * 0.3;
        this.tmpV.x += f * (Math.sin(v.heading) - Math.sin(v.heading + skid));
        this.tmpV.z += f * (Math.cos(v.heading) - Math.cos(v.heading + skid));
      }
      this.m4.compose(this.tmpV, this.q, this.scaleV.set(Math.max(1e-3, sxz), Math.max(1e-3, sy), Math.max(1e-3, sxz)));
      // Light bar: slow blink, fast red / blue flashing while the siren sounds
      const barRed = Math.sin(time * (v.siren > 0 ? 26 : 12) + v.slot) > 0;
      if (v.honk > 0 && !honking) honking = v;
      if (v.plow) continue; // (drawn with its own model, see SnowPlowModel)
      if (fleet) {
        const lod = farView.level(v.x, (v.y ?? 0) + 1, v.z, 3.5);
        if (!lod) continue;
        const blinkOn = (time * BLINK_RATE + v.slot * 0.29) % 1 < 0.55;
        const snow = v.snow ?? this.parkedSnow(v.id, 0);
        fleet.set({
          far: lod === 2, type: v.type, matrix: this.m4, color: v.color, spin: v.spin ?? 0, steer: v.steer ?? 0, barRed, blink: this.blinkOf(v), blinkOn, snow, ice: this.iceOn(v, true),
          wipe: this.wipersOf(v, v.id, this.engineOn(v), snow), blades: lod === 1 && farView.within(v.x, v.y ?? 0, v.z, WIPERS_DIST),
        });
        continue;
      }
      const m = this.meshes[v.type];
      m.body.setMatrixAt(v.slot, this.m4);
      m.body.setColorAt(v.slot, v.color);
      m.dark.setMatrixAt(v.slot, this.m4);
      m.lights.setMatrixAt(v.slot, this.m4);
      if (m.bar) {
        m.bar.setMatrixAt(v.slot, this.m4);
        m.bar.setColorAt(v.slot, new THREE.Color(barRed ? 0xef4444 : 0x3b82f6));
      }
      used[v.type].add(v.slot);
    }
    if (fleet) {
      // the cars parked in the TENZA car parks near the player (both blinkers flashing a moment when
      // unlocked), and those driving out (blinking right to pull out into the street)
      for (const c of this.parked) {
        const L = c.leave;
        if (c.goneUntil !== undefined && !L) continue;
        if (Math.abs(c.x - this.viewX) > PARKED_DRAW_DIST || Math.abs(c.z - this.viewZ) > PARKED_DRAW_DIST) continue;
        const lod = L ? farView.level(L.x, L.y + 1, L.z, 3.5) : farView.level(c.x, c.matrix.elements[13] + 1, c.z, 3.5), far = lod === 2;
        if (!lod) continue;
        // (its driver in, its engine runs)
        const snow = this.parkedSnow(c.x, c.z), wipe = this.wipersOf(c, c.x * 0.37 + c.z, Boolean(L) || c.departAt !== undefined, snow);
        const blades = !far && farView.within(L?.x ?? c.x, c.matrix.elements[13], L?.z ?? c.z, WIPERS_DIST);
        if (L) {
          // (a car coming along from past the junction grows in, as the traffic's cars do)
          const a = L.appear === undefined ? 1 : 1 - Math.pow(1 - L.appear, 3);
          this.m4.compose(this.tmpV.set(L.x, L.y, L.z), this.q.setFromAxisAngle(UP, L.heading), this.scaleV.set(Math.max(1e-3, a), Math.max(1e-3, a), Math.max(1e-3, a)));
          const blinkOn = (time * BLINK_RATE) % 1 < 0.55;
          // (blinking right: pulling out into the street, or turning in from it)
          const blink = L.inbound ? (L.run.i < 8 ? 1 : 0) : L.d >= L.rev ? 1 : 0;
          fleet.set({ far, type: c.type, matrix: this.m4, color: c.color, spin: L.spin, steer: L.steer, barRed: false, blink, blinkOn, snow, ice: this.iceOn(c, true), wipe, blades });
          continue;
        }
        const flashing = c.flashUntil > this.now;
        fleet.set({ far, type: c.type, matrix: c.matrix, color: c.color, spin: 0, steer: 0, barRed: false, blink: flashing ? 2 : 0, blinkOn: flashing && (c.flashUntil - this.now) % 0.5 > 0.22, snow, ice: this.iceOn(c, Boolean(c.scraped)), wipe, blades });
      }
      // the cars parked on the drives of Les Érables (the same models as in town)
      for (const c of this.homeCars) {
        if (Math.abs(c.x - this.viewX) > PARKED_DRAW_DIST || Math.abs(c.z - this.viewZ) > PARKED_DRAW_DIST) continue;
        const lod = farView.level(c.x, c.matrix.elements[13] + 1, c.z, 3.5), snow = this.parkedSnow(c.x, c.z);
        if (!lod) continue;
        fleet.set({
          far: lod === 2, type: c.type, matrix: c.matrix, color: c.color, spin: 0, steer: 0, barRed: false, blink: 0, blinkOn: false, snow, ice: this.iceOn(c, false),
          blades: lod === 1 && farView.within(c.x, c.matrix.elements[13], c.z, WIPERS_DIST),
        });
      }
      fleet.end();
    } else {
      for (const t of TYPES) {
        const m = this.meshes[t];
        if (!m) continue;
        for (let i = 0; i < this.slotsOf(t); i++) {
          if (used[t].has(i)) continue;
          m.body.setMatrixAt(i, zero);
          m.dark.setMatrixAt(i, zero);
          m.lights.setMatrixAt(i, zero);
          m.bar?.setMatrixAt(i, zero);
        }
        for (const inst of [m.body, m.dark, m.lights, m.bar]) {
          if (!inst) continue;
          inst.instanceMatrix.needsUpdate = true;
          if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
        }
      }
    }
    if (honking) {
      this.honkSprite.visible = true;
      this.honkSprite.position.set(honking.x, DIMS[honking.type].h + 1.6, honking.z);
    } else {
      this.honkSprite.visible = false;
    }
  }

  /**
   * Player vs vehicles (oriented boxes). Pushes the rider out and applies an
   * impulse; the vehicle stops and honks.
   */
  collidePlayer(phys: HoverboardPhysics, radius: number): TrafficCollision {
    let worst = 0, id = 0, own = 0;
    let type: VehicleType | null = null;
    for (const v of this.vehicles) {
      if (!v.active || v.vanish > 0.3) continue; // dematerialising: no longer solid
      // A car shown from the host's game may be a little behind: only the
      // rider's own speed makes the hit (it never runs into a rider by lag)
      const vn = this.shove(phys, radius, v.x, v.z, phys.y - (v.y ?? 0), v.heading, v.type, this.shared === 'puppet' ? 0 : v.speed);
      if (vn < 0) continue;
      if (vn > worst) {
        worst = vn;
        type = v.type;
        id = v.id;
        own = this.shoveOwn;
      }
      if (vn > 1.5) this.tryHonk(v, 'hit');
      v.speed = Math.min(v.speed, 1);
    }
    // the cars driving out of a car park
    for (const c of this.parked) {
      const L = c.leave;
      if (!L) continue;
      const vn = this.shove(phys, radius, L.x, L.z, phys.y - L.y, L.heading, c.type, L.d < L.rev ? -L.v : L.v);
      if (vn < 0) continue;
      if (vn > worst) {
        worst = vn;
        type = c.type;
        id = 0;
        own = this.shoveOwn;
      }
      L.v = Math.min(L.v, 0.5);
    }
    return { impactSpeed: worst, vehicleType: type, id, own };
  }

  /** The rider's own speed into the car of the last `shove` (m/s). */
  private shoveOwn = 0;
  /**
   * Pushes the rider out of a car (its pose, type and speed along its heading;
   * `above`: how high the rider is over the car's ground). Returns the speed
   * of the hit (≥ 0), or -1 when not touching.
   */
  private shove(phys: HoverboardPhysics, radius: number, x: number, z: number, above: number, heading: number, kind: VehicleType, carSpeed: number): number {
    const dx = phys.x - x, dz = phys.z - z;
    if (Math.abs(dx) > 6 || Math.abs(dz) > 6) return -1;
    if (above > DIMS[kind].h + 0.1 || above < -2.5) return -1; // jumped over the roof (or the car is on the bridge above)
    const s = Math.sin(heading), c = Math.cos(heading);
    const lx = dx * c - dz * s; // local x (right-left)
    const lz = dx * s + dz * c; // local z (forward)
    const hw = DIMS[kind].w / 2 + radius;
    const hl = DIMS[kind].l / 2 + radius;
    if (Math.abs(lx) >= hw || Math.abs(lz) >= hl) return -1;
    const penX = hw - Math.abs(lx), penZ = hl - Math.abs(lz);
    let nlx = 0, nlz = 0, depth: number;
    if (penX < penZ) {
      nlx = Math.sign(lx) || 1;
      depth = penX;
    } else {
      nlz = Math.sign(lz) || 1;
      depth = penZ;
    }
    // Local → world normal
    const nx = nlx * c + nlz * s;
    const nz = -nlx * s + nlz * c;
    phys.x += nx * depth;
    phys.z += nz * depth;
    const cvx = Math.sin(heading) * carSpeed, cvz = Math.cos(heading) * carSpeed;
    const rvx = phys.vx - cvx, rvz = phys.vz - cvz;
    const vn = -(rvx * nx + rvz * nz);
    this.shoveOwn = Math.max(0, -(phys.vx * nx + phys.vz * nz));
    if (vn > 0) {
      phys.vx += 1.3 * vn * nx;
      phys.vz += 1.3 * vn * nz;
    }
    return Math.max(0, vn);
  }

  /**
   * Vehicles within `r` metres (position, heading, speed) for the autopilot,
   * with the curve of the turn for those turning at a junction (where they
   * will really be in a moment).
   */
  getNearby(x: number, z: number, r: number): NearbyVehicle[] {
    const out: NearbyVehicle[] = [];
    for (const v of this.vehicles) {
      if (!v.active || Math.abs(v.x - x) > r || Math.abs(v.z - z) > r) continue;
      const size = { id: v.id, y: v.y ?? 0, late: v.guest || undefined, l: DIMS[v.type].l, w: DIMS[v.type].w };
      if (v.turning && v.bez) {
        const [a, b, c] = v.bez;
        out.push({ x: v.x, z: v.z, heading: v.heading, speed: v.speed, ...size, turn: { ax: a.x, az: a.y, bx: b.x, bz: b.y, cx: c.x, cz: c.y, t: v.bezT, len: v.bezLen } });
      } else out.push({ x: v.x, z: v.z, heading: v.heading, speed: v.speed, ...size });
    }
    return out;
  }

  /** What the vehicles' tyres go over (tracks in the snow, puddles): each always under the same key. */
  treads(x: number, z: number, r: number): Tread[] {
    const out: Tread[] = [];
    for (const v of this.vehicles) {
      if (!v.active || Math.abs(v.x - x) > r || Math.abs(v.z - z) > r) continue;
      out.push({ key: `c${v.id}`, kind: v.plow ? 'plow' : 'car', x: v.x, y: v.y ?? 0, z: v.z, heading: v.heading, speed: v.speed, w: DIMS[v.type].w });
    }
    return out;
  }

  /** The cars stopping in the rest areas now: where they are and what they are doing (tests, debug). */
  restParking(): { x: number; z: number; area: string; bay: number; phase: string }[] {
    return this.vehicles.filter((v) => v.active && v.park).map((v) => ({ x: Math.round(v.x * 10) / 10, z: Math.round(v.z * 10) / 10, area: v.park!.area.id, bay: v.park!.bay, phase: v.park!.phase ?? 'coming' }));
  }

  /** The nearest vehicle driving (faster than `minSpeed` m/s) within `r` m of a point, or null. */
  nearestMoving(x: number, z: number, r: number, minSpeed = 2): { x: number; z: number; dist: number; speed: number } | null {
    let best: Vehicle | null = null;
    let bestD = r;
    for (const v of this.vehicles) {
      if (!v.active || v.speed < minSpeed || Math.abs(v.x - x) > r || Math.abs(v.z - z) > r) continue;
      const d = Math.hypot(v.x - x, v.z - z);
      if (d < bestD) {
        best = v;
        bestD = d;
      }
    }
    return best ? { x: best.x, z: best.z, dist: bestD, speed: best.speed } : null;
  }

  /**
   * A car and the rider rushing past each other: a vehicle within 7 m whose
   * speed relative to the rider's (vx, vz, m/s) is over 16 m/s (about
   * 58 km/h). Each car once per meeting. Null if none.
   */
  passingBy(x: number, z: number, vx: number, vz: number): { x: number; z: number; rel: number } | null {
    let hit: { x: number; z: number; rel: number } | null = null;
    for (const v of this.vehicles) {
      if (!v.active) continue;
      const dx = v.x - x, dz = v.z - z;
      if (Math.abs(dx) > 30 || Math.abs(dz) > 30) {
        v.passed = false;
        continue;
      }
      if (v.passed || dx * dx + dz * dz > 49) continue;
      const rel = Math.hypot(Math.sin(v.heading) * v.speed - vx, Math.cos(v.heading) * v.speed - vz);
      if (rel < 16) continue;
      v.passed = true;
      if (!hit || rel > hit.rel) hit = { x: v.x, z: v.z, rel };
    }
    return hit;
  }

  /** Nearest vehicle ahead of a point along a direction (for ACC / autopilot). */
  distanceAhead(x: number, z: number, fx: number, fz: number, maxDist: number, lateral = 2): number {
    let best = Infinity;
    for (const v of this.vehicles) {
      if (!v.active) continue;
      const dx = v.x - x, dz = v.z - z;
      const ahead = dx * fx + dz * fz;
      if (ahead <= 0 || ahead > maxDist) continue;
      if (Math.abs(-dx * fz + dz * fx) > lateral) continue;
      best = Math.min(best, ahead - DIMS[v.type].l / 2);
    }
    return best;
  }

  // ---------------------------------------------------------------------------
  // Police after the rider (driven by PoliceSystem)
  // ---------------------------------------------------------------------------
  /** In a world I follow, the cars after me are my own: kept beside the host's. */
  private chasers: Vehicle[] = [];
  private nextChaseId = 1_000_000;
  /** The police cars on their beat within `r` m, the nearest first. */
  policeOnBeat(x: number, z: number, r: number): PoliceCar[] {
    const out: (PoliceCar & { d: number })[] = [];
    for (const v of this.vehicles) {
      if (!v.active || v.type !== 'police' || v.chase || v.vanish > 0) continue;
      const d = Math.hypot(v.x - x, v.z - z);
      if (d <= r) out.push({ id: v.id, x: v.x, y: v.y ?? 0, z: v.z, heading: v.heading, speed: v.speed, d });
    }
    return out.sort((a, b) => a.d - b.d);
  }
  /** Following a world: the host's police cars that took up my chase (it lets them go when it hears of it): not shown twice. */
  private taken = new Map<number, number>();
  /** A police car of the traffic takes up the chase (not one at the pumps, or already after someone). */
  chaseWith(id: number): boolean {
    const v = this.vehicles.find((o) => o.id === id);
    if (!v || !v.active || v.type !== 'police' || v.chase || v.gas || v.vanish > 0) return false;
    if (this.shared === 'puppet') {
      // (not one at the pumps in the host's game: the host keeps it there, it would be seen twice)
      if (v.siren > 0 || v.gasSeen !== undefined || gasStationAt(v.x, v.z) || !this.puppets.delete(id)) return false;
      this.taken.set(id, Infinity);
      this.chasers.push(v);
    }
    this.toChase(v);
    return true;
  }
  /** A police car arrives (its place, on a road); its id, 0 when there is no room for one more. */
  chaseSpawn(x: number, y: number, z: number, heading: number, speed: number): number {
    const slot = this.allocate('police');
    if (slot === null) return 0;
    const v = this.policeCar(this.shared === 'puppet' ? this.nextChaseId++ : this.nextId++, slot, x, y, z, heading, speed);
    this.toChase(v);
    if (this.shared === 'puppet') this.chasers.push(v);
    this.vehicles.push(v);
    return v.id;
  }
  private policeCar(id: number, slot: number, x: number, y: number, z: number, heading: number, speed: number): Vehicle {
    return {
      id, paint: 0, active: true, type: 'police', slot, highway: false, axis: 'x', dir: 1, road: 0, lane: 0, s: 0, hs: 0, hLane: 0, hDir: 1,
      turning: false, bez: null, bezT: 0, bezLen: 1, nextAxis: 'x', nextDir: 1, nextRoad: 0, lastIntersection: '',
      speed, cruise: 0, x, y, z, heading, honk: 0, laneTarget: 0, hLaneTarget: 0, blockedT: 0, honkCooldown: 0, color: new THREE.Color(PAINTS.police[0]),
      stopDone: '', stopWait: 0, stuckT: 0, appear: 0, vanish: 0, siren: 0,
    };
  }
  private toChase(v: Vehicle) {
    Object.assign(v, { chase: true, turning: false, bez: null, highway: false, trip: undefined, homeNode: undefined, net: undefined, ramp: undefined, park: undefined, wash: undefined, fuel: undefined, toSite: undefined, seekSite: undefined, turnPlan: undefined, turnSide: undefined, exitPlan: undefined });
    // (on no lane of its own: the others go by where it is)
    v.road = v.nextRoad = 1e7;
    v.lane = v.laneTarget = v.s = 0;
    v.y ??= 0;
  }
  /** Where a car after the rider is now (null: gone). */
  chaseCar(id: number): PoliceCar | null {
    const v = this.vehicles.find((o) => o.id === id && o.active && o.chase);
    return v ? { id, x: v.x, y: v.y ?? 0, z: v.z, heading: v.heading, speed: v.speed } : null;
  }
  /** Moves it (the police system drives); its lights flash with the siren. */
  chaseMove(id: number, x: number, z: number, heading: number, speed: number, siren: boolean) {
    const v = this.vehicles.find((o) => o.id === id && o.chase);
    if (!v) return;
    v.x = x;
    v.z = z;
    v.heading = heading;
    v.speed = speed;
    v.siren = siren ? 1 : 0;
  }
  /** One of the traffic's cars, there, hit by a police car: nearly stopped. */
  chaseHit(x: number, z: number) {
    for (const v of this.vehicles) if (!v.chase && Math.abs(v.x - x) < 0.3 && Math.abs(v.z - z) < 0.3) v.speed = Math.min(v.speed, 1);
  }
  /** Its siren sounds (a few seconds), and the cars in its way move over. */
  chaseSiren(id: number) {
    const v = this.vehicles.find((o) => o.id === id && o.chase);
    if (!v) return;
    this.honkQueue.push({ x: v.x, z: v.z, reason: 'siren', type: v.type });
    this.hearHorn(v.x, v.z, v.heading);
  }
  /** The chase is over for this car: back on its beat if it is on a lane (`join`), else gone (false: neither yet). */
  chaseEnd(id: number, how: 'join' | 'gone'): boolean {
    const v = this.vehicles.find((o) => o.id === id && o.chase);
    if (!v) return true;
    if (how === 'join') {
      if (this.shared === 'puppet' || !isInCityArea(v.x, v.z) || !this.adopt(v)) return false;
      v.chase = undefined;
      return true;
    }
    this.release(v);
    this.vehicles = this.vehicles.filter((o) => o !== v);
    this.chasers = this.chasers.filter((o) => o !== v);
    // (the host still has it a while later: back on its beat)
    if (this.taken.has(id)) this.taken.set(id, performance.now() + 4000);
    return true;
  }

  // --- The police after the other players (online) ---
  /** Cars that the other players' games run, by player and number. */
  private guests = new Map<string, Vehicle>();
  /** Following a world: the host's patrol cars that joined another player's chase. */
  private hidden = new Set<number>();
  private otherSirenT = 0;
  /** Following a world: the cars after me, for the others (records of CHASE_FIELDS numbers), and the host's among them. */
  exportChase(): { pc: number[]; pt: number[] } {
    const pc: number[] = [];
    for (const v of this.chasers.slice(0, MAX_SHARED_CHASE)) pc.push(v.id, Math.round(v.x * 10), Math.round(v.z * 10), encodeHeading(v.heading), Math.round(v.speed * 10), v.siren > 0 ? 1 : 0);
    return { pc, pt: [...this.taken.keys()].slice(0, MAX_SHARED_CHASE) };
  }
  /**
   * The police after the other players, as their games run it: shown, solid,
   * the traffic goes round it. `taken`: hosting, my patrol cars that joined
   * their chase (their game runs them from now on).
   */
  setGuestChases(list: { key: string; x: number; z: number; cars: { id: number; x: number; z: number; heading: number; speed: number; siren: boolean }[]; taken: number[] }[]) {
    const alive = new Set<string>();
    this.hidden.clear();
    for (const o of list) {
      for (const c of o.cars) {
        const key = `${o.key}:${c.id}`;
        let v = this.guests.get(key);
        if (!v) {
          if (this.shared === 'puppet' && Math.hypot(c.x - this.viewX, c.z - this.viewZ) > 450) continue;
          const slot = this.allocate('police');
          if (slot === null) continue;
          v = this.policeCar(this.nextChaseId++, slot, c.x, 0, c.z, c.heading, c.speed);
          // (one of the traffic, a moment ago: simply there)
          if (o.taken.includes(c.id)) v.appear = 1;
          v.guest = true;
          this.toChase(v);
          this.guests.set(key, v);
          this.vehicles.push(v);
        }
        alive.add(key);
        Object.assign(v, { x: c.x, z: c.z, heading: c.heading, speed: c.speed, siren: c.siren ? 1 : 0 });
      }
      // (a patrol of the host's traffic, shown from their game now: the same car, never twice)
      for (const id of o.taken) {
        if (!this.guests.has(`${o.key}:${id}`)) continue;
        // (on its way to the pumps too: their game took it first)
        const v = this.vehicles.find((c) => c.id === id && c.active && c.type === 'police' && !c.chase);
        if (v && Math.hypot(v.x - o.x, v.z - o.z) > 1500) continue;
        if (this.shared === 'puppet') this.hidden.add(id);
        if (!v) continue;
        this.release(v);
        this.puppets.delete(id);
        this.vehicles = this.vehicles.filter((c) => c !== v);
      }
    }
    for (const [key, v] of this.guests) {
      if (alive.has(key)) continue;
      this.release(v);
      this.guests.delete(key);
      this.vehicles = this.vehicles.filter((c) => c !== v);
    }
  }
  /** Is it a police car after another player? */
  private afterAnother(v: Vehicle): boolean {
    return v.active && v.type === 'police' && v.siren > 0 && (v.guest === true || (this.shared === 'puppet' && !v.chase && (v.sirenOn ?? 0) > 5));
  }
  /** The police cars after the other players (the maps; the autopilot makes way for them). */
  othersPolice(): { x: number; z: number; heading: number; speed: number }[] {
    return this.vehicles.filter((v) => this.afterAnother(v)).map((v) => ({ x: v.x, z: v.z, heading: v.heading, speed: v.speed }));
  }
  /** Their sirens: the nearest one sounds, again and again as long as it chases. */
  private otherSirens(dt: number, px: number, pz: number) {
    this.otherSirenT -= dt;
    let best: Vehicle | null = null, bd = 130;
    for (const v of this.vehicles) {
      if (v.type !== 'police') continue;
      v.sirenOn = v.siren > 0 ? (v.sirenOn ?? 0) + dt : 0;
      const d = Math.hypot(v.x - px, v.z - pz);
      if (d < bd && this.afterAnother(v)) [best, bd] = [v, d];
    }
    if (!best || this.otherSirenT > 0) return;
    this.otherSirenT = 4.1;
    this.honkQueue.push({ x: best.x, z: best.z, reason: 'siren', type: 'police' });
    this.hearHorn(best.x, best.z, best.heading);
  }

  // ---------------------------------------------------------------------------
  // Shared world (online)
  // ---------------------------------------------------------------------------
  /** Hosting a shared world: the other players (followed like riders, spawns kept clear). */
  setOthers(list: OtherPlayer[]) {
    this.others = list;
  }

  /**
   * 'local': this game runs the traffic (solo, or hosting); 'puppet': it shows
   * the host's. Taking over the hosting carries on with the cars shown.
   */
  setShared(mode: 'local' | 'puppet') {
    if (mode === this.shared) return;
    this.shared = mode;
    this.feed.clear();
    this.puppetHonk.clear();
    this.puppetSiren.clear();
    this.taken.clear();
    // (the police after the others comes back with their next frame; mine stays with me)
    for (const v of this.guests.values()) this.release(v);
    this.vehicles = this.vehicles.filter((v) => v.active);
    this.guests.clear();
    if (mode === 'puppet') {
      this.chasers = this.vehicles.filter((v) => v.chase);
      for (const v of this.vehicles) if (!v.chase) this.release(v);
      this.vehicles = [...this.chasers];
      this.puppets.clear();
      return;
    }
    const kept: Vehicle[] = [];
    for (const v of this.puppets.values()) {
      if (v.active && this.adopt(v)) kept.push(v);
      else if (v.active) this.release(v);
    }
    kept.push(...this.chasers);
    this.chasers = [];
    this.vehicles = kept;
    this.puppets.clear();
    this.nextId = Math.max(this.nextId, ...kept.map((v) => v.id + 1));
  }

  get sharedMode() {
    return this.shared;
  }

  /** Hosting: the cars nearest to the players, within `budget` bytes of JSON. */
  exportShared(budget: number, centers: { x: number; z: number }[]): number[] {
    const recs: { d: number; rec: number[] }[] = [];
    for (const v of this.vehicles) {
      if (!v.active || v.guest) continue; // (the police after another player: their game sends it)
      const flags = (v.honk > 0 ? 1 : 0) | (v.siren > 0 ? 2 : 0) | (v.highway ? 4 : 0) | ((v.vanish > 0 ? Math.max(1, Math.min(7, Math.round(v.vanish * 7))) : 0) << 3);
      recs.push({
        d: this.nearestPlayer(v.x, v.z, centers),
        rec: [v.id, TYPES.indexOf(v.type), v.paint + BLINK_CODE[this.blinkOf(v) + 1], Math.round(v.x * 10), Math.round(v.z * 10), encodeHeading(v.heading), Math.round(v.speed * 10), flags],
      });
    }
    return fitRecords(recs, MAX_SHARED_CARS, budget);
  }

  /** Following: a frame of the host's cars arrived (local time `at`, ms). */
  pushShared(flat: number[], at: number) {
    this.feed.push(at, flat);
  }

  private updatePuppets(dt: number, px: number, pz: number) {
    const first = this.puppets.size === 0;
    const recs = this.feed.sample(performance.now());
    this.findChasing();
    for (const [id, until] of this.taken) if (until < performance.now()) this.taken.delete(id);
    for (const [id, r] of recs) {
      if (this.taken.has(id) || this.hidden.has(id)) continue;
      const type = TYPES[r[1]] ?? 'sedan';
      let v = this.puppets.get(id);
      if (v && v.type !== type) {
        this.release(v);
        this.puppets.delete(id);
        v = undefined;
      }
      const known = v !== undefined;
      if (!v) {
        const slot = this.allocate(type);
        if (slot === null) continue;
        const paint = Math.max(0, Math.min(PAINTS[type].length - 1, Math.round(r[2]) & 7));
        v = {
          id, paint, active: true, type, slot, highway: false, axis: 'x', dir: 1, road: 0, lane: 0, s: 0, hs: 0, hLane: 0, hDir: 1,
          turning: false, bez: null, bezT: 0, bezLen: 1, nextAxis: 'x', nextDir: 1, nextRoad: 0, lastIntersection: '',
          speed: 0, cruise: 0, x: 0, z: 0, heading: 0, honk: 0, laneTarget: 0, hLaneTarget: 0, blockedT: 0, honkCooldown: 0,
          color: new THREE.Color(PAINTS[type][paint]), stopDone: '', stopWait: 0, stuckT: 0,
          // The cars already there when the frames start are simply there
          appear: first ? 1 : 0, vanish: 0, siren: 0,
        };
        this.puppets.set(id, v);
      }
      const flags = Math.round(r[7]);
      this.showPuppet(v, r[3] / 10, r[4] / 10, r[5] / 1000, r[6] / 10, known, dt);
      v.highway = (flags & 4) !== 0;
      v.vanish = ((flags >> 3) & 7) / 7;
      this.settle(v);
      // (standing at a pump: its driver out, as in the host's game; there before me: well into it)
      if (v.speed < 0.3 && (v.y ?? 0) > 0 && gasStopAt(v.x, v.z)) v.gasSeen = v.gasSeen === undefined ? (first ? 7 : 0) : v.gasSeen + dt;
      else v.gasSeen = undefined;
      const code = Math.round(r[2]);
      v.blink = code & 8 ? -1 : code & 16 ? 1 : 0;
      if (v.appear < 1) v.appear = Math.min(1, v.appear + dt / APPEAR_TIME);
      // Horn / siren of the host's cars: heard here when they start, nearby
      const near = Math.hypot(v.x - px, v.z - pz) < 70;
      const honking = (flags & 1) !== 0;
      v.honk = honking ? 1 : 0;
      if (honking && !this.puppetHonk.has(id) && near && this.hornsEnabled && v.type !== 'police') this.honkQueue.push({ x: v.x, z: v.z, reason: 'blocked', type: v.type });
      if (honking) this.puppetHonk.add(id);
      else this.puppetHonk.delete(id);
      const siren = (flags & 2) !== 0;
      v.siren = siren ? 1 : 0;
      if (siren && !this.puppetSiren.has(id) && near) this.honkQueue.push({ x: v.x, z: v.z, reason: 'siren', type: v.type });
      if (siren) this.puppetSiren.add(id);
      else this.puppetSiren.delete(id);
    }
    for (const [id, v] of this.puppets) {
      if (recs.has(id)) continue;
      this.release(v);
      this.puppets.delete(id);
      this.puppetHonk.delete(id);
      this.puppetSiren.delete(id);
    }
    // (the police after me: mine alone)
    for (const v of [...this.chasers, ...this.guests.values()]) {
      if (v.appear < 1) v.appear = Math.min(1, v.appear + dt / APPEAR_TIME);
      this.settle(v);
    }
    this.vehicles = [...this.puppets.values(), ...this.chasers, ...this.guests.values()];
  }

  /**
   * A car of the host's, where it is there. The host hears of the police cars of
   * my chase a moment late: one in its way here stops it here, then it catches up.
   */
  private showPuppet(v: Vehicle, x: number, z: number, heading: number, speed: number, known: boolean, dt: number) {
    v.speed = speed;
    const d = Math.hypot(x - v.x, z - v.z);
    if (known && d < 15) {
      const k = v.held && d > 0.05 ? Math.min(1, ((speed + 12) * dt) / d) : 1;
      const to = { x: v.x + (x - v.x) * k, z: v.z + (z - v.z) * k };
      if (this.chasing.length && this.intoChase(v, to, heading)) {
        v.held = true;
        v.speed = 0;
        return;
      }
      [x, z] = [to.x, to.z];
      v.held = k < 1;
    } else v.held = false;
    v.x = x;
    v.z = z;
    v.heading = heading;
  }

  /** A car shown from the host's game becomes one of mine (its lane found from where it is). */
  private adopt(v: Vehicle): boolean {
    if (v.vanish > 0) return false;
    const at = v.gasSeen !== undefined ? gasStopAt(v.x, v.z) : null;
    if (!at && !v.highway && Math.max(Math.abs(v.x), Math.abs(v.z)) > CITY_HALF + 25) return false; // between the gate and the highway, or in Les Érables
    const sx = Math.sin(v.heading), cz = Math.cos(v.heading);
    v.turning = false;
    v.bez = null;
    v.stopDone = '';
    v.stopWait = 0;
    v.stuckT = 0;
    v.blockedT = 0;
    v.honkCooldown = 0;
    v.honk = 0;
    v.siren = 0;
    v.appear = 1;
    // (at a pump: it carries on filling up; driving in or out of the station: let go)
    if (at) {
      const p = gasStopPose(at.st, at.lane, at.stop);
      v.gas = { ...at, phase: 'fuel', run: startRun([p, p]), hold: 0, t: v.gasSeen!, total: fuelTimeOf(v.id) };
      v.gasSeen = undefined;
      v.x = p.x;
      v.z = p.z;
      v.heading = p.heading;
      if (at.st.loop) v.net = siteLane(at.st);
      else v.turning = true;
      v.cruise = this.cruiseOf(v, at.st.loop ? 'erables' : 'city');
      return true;
    }
    const bay = v.speed < 0.3 ? washBayAt(v.x, v.z) : null;
    if (bay && !bay.st.res) {
      const p = stopPose(bay.st, bay.bay, 0), total = washTimeOf(v.id);
      v.gas = { st: bay.st, lane: bay.bay, stop: 0, phase: 'fuel', run: startRun([p, p]), hold: 0, t: total * 0.5, total };
      v.turning = true;
      v.cruise = this.cruiseOf(v, 'city');
      return true;
    }
    if (!v.highway && (gasStationAt(v.x, v.z) || washDriveAt(v.x, v.z))) return false;
    if (v.highway) {
      const hs = getHighwayS(v.x, v.z);
      const a = getHighwayPointAtS(hs, 0), b = getHighwayPointAtS(hs + 2, 0);
      const hDir: 1 | -1 = (b.x - a.x) * sx + (b.z - a.z) * cz >= 0 ? 1 : -1;
      let best = Infinity, lane = HW_LANE_OFFSETS[0] * hDir;
      for (const off of HW_LANE_OFFSETS) {
        const p = getHighwayPointAtS(hs, off * hDir);
        const d = Math.hypot(p.x - v.x, p.z - v.z);
        if (d < best) {
          best = d;
          lane = off * hDir;
        }
      }
      if (best > 3.5) return false;
      v.hs = hs;
      v.hDir = hDir;
      v.hLane = v.hLaneTarget = lane;
      v.cruise = Math.max(24, Math.min(32, v.speed || 26));
      return true;
    }
    const alongX = Math.abs(Math.abs(sx) - 1) < 0.03, alongZ = Math.abs(Math.abs(cz) - 1) < 0.03;
    if (!alongX && !alongZ) return false; // in the middle of a turn
    const axis: 'x' | 'z' = alongX ? 'x' : 'z';
    const dir: 1 | -1 = alongX ? (sx > 0 ? 1 : -1) : cz > 0 ? 1 : -1;
    const road = Math.round((axis === 'x' ? v.z : v.x) / BLOCK_SIZE) * BLOCK_SIZE;
    if (Math.abs(road) > CITY_HALF) return false;
    const lc = this.laneCoords(axis, dir, road, v.x, v.z);
    if (lc.lane < 0 || lc.lane > ROAD_HALF) return false;
    v.axis = v.nextAxis = axis;
    v.dir = v.nextDir = dir;
    v.road = v.nextRoad = road;
    v.lane = lc.lane;
    v.laneTarget = Math.abs(lc.lane - LANE_INNER_CENTER) < Math.abs(lc.lane - LANE_OUTER_CENTER) ? LANE_INNER_CENTER : LANE_OUTER_CENTER;
    v.s = lc.s;
    // (its heading: brought into line as it goes, see updateCity)
    // Already inside a junction box: that junction is behind it
    const rel = ((lc.s % BLOCK_SIZE) + BLOCK_SIZE) % BLOCK_SIZE;
    if (rel < ROAD_HALF || rel > BLOCK_SIZE - ROAD_HALF) {
      const ix = axis === 'x' ? Math.round(lc.s / BLOCK_SIZE) * BLOCK_SIZE : road;
      const iz = axis === 'x' ? road : Math.round(lc.s / BLOCK_SIZE) * BLOCK_SIZE;
      v.lastIntersection = `${ix},${iz}`;
    } else v.lastIntersection = '';
    v.cruise = this.cruiseOf(v, 'city');
    return true;
  }

  dispose() {
    this.group.removeFromParent();
    this.honkSprite.removeFromParent();
  }
}
