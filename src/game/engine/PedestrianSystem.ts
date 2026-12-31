// Ambient NPCs (pedestrians, joggers, cyclists, hoverboarders) + the five
// story NPCs you can talk to.
// Ambient NPCs are generated around the player and recycled when far away;
// walkers follow the sidewalk ring of each block and cross at crosswalks
// when the lights allow it. Riders ride hoverboard models from the shop
// (deck colour, LED colour, hover height, speed from the model): they use the
// two-way hover lanes (with the traffic next to the kerb, or the other way on
// the other half), and some of those on a board of 35 km/h or more ride on
// the road with the cars. Riders obey the rules of the road: red lights,
// full stop at STOP signs, following distance, pedestrians crossing, and at
// the junctions they go straight on or turn (a left turn gives way to the
// traffic coming the other way, see RiderNav). Hoverboarders all ride on
// autopilot: TENZA PILOT, the AI, for the nearest ones (NpcPilots), the usual
// steady way for the others. ('manual', wobbling, may still come from the
// world of a player on an older version.)
// Rendering: the designer's characters (tenza_city.blend, see PeopleModels),
// articulated and posed every frame (walking, jogging, pedalling the bike of
// the .blend, riding a board of the game), each with their own looks (skin,
// clothes, hair, backpack, headband, bike helmet), all instanced (~30 draw
// calls); simple shapes stand in until the models are read. The story NPCs
// are the .blend's too, on a board of the game, their marker above them.
// Each one is someone (NpcBrain): their own clothes and colours, a first name,
// a temper and somewhere to go. Walkers plan their way block by block (which
// corner, which street to cross; waiting at the light as long as their
// patience lasts, otherwise the other way or a detour) to a door of a house or
// a building (they go in), a TENZA Store (in through its sliding door, a look
// at the boards, out again), their car in a TENZA car park (it flashes as they
// unlock it), a park, a block further on; some come out of the doors. Riders
// ride to a junction across town, choosing their turns; hoverboarders low on
// battery ride to a kerbside post, put their board on the pavement beside it
// and wait while it charges.
// Online (shared world): the game hosting the world runs the NPCs around every
// player of the world (they step aside for all of them) and exports them; the
// other games show those NPCs (smoothed) instead of their own.
import { AIRPORTS, AIRPORT_BLOCK } from '../../data/airports';
import * as THREE from 'three';
import {
  BLOCK_SIZE, CITY_HALF, HW_LANE_OFFSETS, LANE_OUTER_CENTER, ROAD_HALF, SIDEWALK_HEIGHT, blockCenterOf, getDistrict, getGroundHeight, streetName, zoneAt,
} from '../../data/world';
import { dakarGroundHeight, dakarLandAt, insideDakar, type DakarRoadSegment } from '../../data/dakar';
import { HIGHWAY_LENGTH, getHighwayPointAtS, getHighwayS } from '../../utils/navigation';
import { HW_START } from '../../data/highway';
import { hwLaneAt, linksFrom, netNode } from './OuterNet';
import { Y_NET, Y_ONEWAY, Y_PAVED, insideYaounde, yaoundeGroundHeight, ydeNearestStreet, ydeReady, ydeStreets, ydeStreetsNear } from '../../data/yaounde';
import { cyclistCruise, riderCruise } from './NpcSpeeds';
import type { LocalPerson } from './ErablesLife';
import { RAMP_GAP_S, rampDownRoute, rampFromJunction, rampJunction, rampNear, rampUpRoute } from './RoutePlanner';
import { advanceRun, runDistTo, runLeft, runPose, startRun, type PathRun } from './PathRun';
import { HOVERBOARD_MODELS } from '../../data/hoverboards';
import { hoverLift } from './hoverLift';
import { NPCS_LIST, NPCData } from '../../data/npcs';
import { getSignal, hasSignal, hasStopSign, isFlashing, pedSignal } from '../world/signals';
import { getBoardBodyStyle } from './PlayerModel';
import { BoardMesh, type DecalPattern } from './BoardMesh';
import { boardLogoGeometry, boardLogoMaterial } from './BoardLogo';
import { mergeParts } from '../world/geometry';
import { createLabelTexture } from '../world/textures';
import type { HoverboardPhysics } from './HoverboardPhysics';
import type { Tread } from './GroundPhysics';
import { lanePos, leftTurnClear, nextJunction, turnOptions, turnPath, turnPoint, type TurnKind, type TurnPath } from './RiderNav';
import { MAX_SHARED_PEDS, PED_FIELDS } from '../../multiplayer/protocol';
import { loadCityModels, type CityModels } from './CityModels';
import { farView } from './farView';
import {
  BIKE_WHEEL_RADIUS, BOARD_TOP, BodyPose, CRANK_PER_M, JOG_PHASE_PER_M, PeopleRenderer, WALK_PHASE_PER_M, boardGeometries, fallLift, poseCycle, poseFall,
  poseRide, poseWalk, rootMatrix, type Look,
} from './PeopleModels';
import type { CollisionWorld, Contact } from './CollisionSystem';
import { NPC_PILOT_NEAR, NpcPilots } from './NpcPilots';
import type { Mover } from '../../ai/observation';
import { fallDirection, fallFrame, type FallFrame } from './FallMotion';
import { RecordBuffer, encodeHeading, fitRecords } from '../../multiplayer/worldSync';
import {
  CORNER_SIGNS, CORNER_U, PERIM, RING, chooseTurn, crossJunction, crossTo, crossingHelps, hash01, lotGateU, outfitDkr, outfitOf, outfitYde, personaOf, pickChargeGoal, pickWashGoal,
  pickRideGoal, pickWalkGoal, planCrossing, ringDirTo, ringGap, ringPos, ringUFacing, rideGoalReached, storeGateU, wrapU, browseSpot,
  type LaneLike, type Persona, type RideGoal, type WalkGoal,
} from './NpcBrain';
import { doorsOf } from '../../data/cityLots';
import { STORE_FRONT, TENZA_STORES, toWorld, toWorldHeading } from '../../data/store';
import { TENZA_LOTS, boardBayPose, carBayPose, lotOfBlock, lotToWorld, parkedBoards, parkedCars, walkToCar, type TenzaLotDef } from '../../data/parking';
import { CITY_WASH_DRIVES, riderTurnX, riderWashIn, riderWashOut, washBayAt, washDriveAt } from '../../data/washDrive';
import { t as tr, type SupportedLanguage } from '../../utils/i18n';

type Kind = 'walker' | 'jogger' | 'cyclist' | 'hoverboarder';
const KINDS: Kind[] = ['walker', 'jogger', 'cyclist', 'hoverboarder'];
const PALETTE = [0xef4444, 0x3b82f6, 0x22c55e, 0xf59e0b, 0xa855f7, 0xe5e7eb, 0x0ea5e9, 0xf472b6, 0x78716c, 0x14b8a6];
// Shared record: id, kind, x (dm), y (cm), z (dm), heading (mrad), speed (dm/s), colour,
// board, flags (1 riding by themselves, 2 crossing, 4 on the road), stumble / its length (ds)
const P_LAYOUT = { fields: PED_FIELDS, lerp: [2, 3, 4, 6], heading: 5, x: 2, z: 4, speed: 6 };
const MAX = 80;
/** Hoverboards drawn at most: ridden, parked by a post, left in the TENZA car parks. */
const MAX_BOARDS = MAX + 48;
// Lanes of the riders (distance right of the direction of travel)
const HOVER_WITH = 11.2; // hover lane, half next to the kerb (with the traffic)
const HOVER_AGAINST = -9.95; // hover lane on the left of the road, the other half (two-way lane)
const FALL_TIME = 3.6; // s on the ground after a fall (getting up included)
/** A driver's hand on the nozzle, their elbow down (person's frame). */
const _hand = new THREE.Vector3();
const _elbow = new THREE.Vector3(0.3, -1, -0.2);
/** Bumped into: a fall from this closing speed (m/s), a stagger below (down to BUMP_STAGGER). */
export const BUMP_FALL = 1.2;
const BUMP_STAGGER = 0.3;
/** Two NPCs running into each other: both fall from this closing speed (m/s) (walkers passing close only stagger). */
export const NPC_BUMP_FALL = 2.2;
const STAGGER_TIME = 0.6;
/** Body radius of a person on foot / on a ride (m). */
const BODY_R = 0.3;
const RIDE_R = 0.6;
const NPC_RIDE_R = 0.45;
/** Walkers see each other coming and step aside; this share of the meetings, one is looking elsewhere: they bump. */
const DISTRACTED = 0.2;
/** How far ahead they see someone in their way (m), and the room they leave (m). */
const SEE_AHEAD = 3.5;
const PASS_ROOM = 0.75;
/** Share of the hoverboarders whose board needs a wash. */
const DIRTY_BOARDS = 0.35;
/** LEDs of a board charging. */
const CHARGE_GREEN = new THREE.Color(0x22c55e);
/** A horn is understood by the people this close (m), and they react this long (s). */
export const PEOPLE_HEAR_RANGE = 10;
const HEARD_TIME = 2.5;
/** Hoverboarders hear a horn behind them from further (m), on the highway further still. */
export const RIDER_HEAR_RANGE = 18;
const HW_HEAR_RANGE = 32;
/** Honked at from behind: they ride HURRY_KMH faster for HURRY_SEC, then ease off for EASE_SEC … */
export const HURRY_KMH = 8;
export const HURRY_SEC = 4;
const EASE_SEC = 2.5;
/** … or change lane (LANE_SLIDE m/s sideways), and come back after LANE_BACK s. */
const LANE_SLIDE = 2;
const LANE_BACK = 9;
/** Scenery: how far they are pushed off their way at most (m), and the share of the things in their way they do not see. */
const MAX_OFF = 1.8;
const UNSEEN = 0.12;
/** A car, as they run into it (half length, half width, m). */
const CAR_HL = 2.2;
const CAR_HW = 0.9;
/** Boards this fast (km/h) or more may ride the highway, and how many such riders around a player near it. */
export const HIGHWAY_BOARD_KMH = 60;
const HW_RIDERS = 4;
/** Share of the fast riders going up a ramp at a ramp junction / leaving the inner carriageway at an exit. */
const RIDER_RAMP_UP = 0.45;
const RIDER_EXIT = 0.35;
/** Riders on or heading to one ramp at a time; their speed up it (m/s). */
const RAMP_RIDERS = 2;
const RIDER_RAMP_SPEED = 19.4;
/** Off the carriageway to the city: the loop (taken slowly) is over after this many points of the way in. */
const RIDER_LOOP_END = 80;
/** `ramp.k` of a rider on its way home into Les Érables from the end of the highway. */
const HOME_RUN = 9;
const homePts = new Map<string, { x: number; z: number }[]>();
/** From an end of the highway (carriageway node `from`) down the road on, along the main street and into the first street on the right. */
function homeRun(from: string): { x: number; z: number }[] {
  const had = homePts.get(from);
  if (had) return had;
  const pts: { x: number; z: number }[] = [];
  let l = linksFrom(netNode(from))[0];
  for (let i = 0; i < 4 && l; i++) {
    const cut = i === 3 ? Math.ceil(l.pts.length * 0.55) : l.pts.length;
    for (let j = 0; j < cut; j++) if (!pts.length || Math.hypot(pts[pts.length - 1].x - l.pts[j].x, pts[pts.length - 1].z - l.pts[j].z) > 0.25) pts.push(l.pts[j]);
    const outs = linksFrom(l.to);
    l = (i === 1 ? outs.find((q) => q.turn === 'right') : outs[0]) ?? outs[0];
  }
  homePts.set(from, pts);
  return pts;
}
/** Room kept for them (and the riders on the ring) when the city is full of people. */
const FAST_RESERVE = 6;
const topKmh = (p: { boardId: number }) => HOVERBOARD_MODELS.find((b) => b.id === p.boardId)?.maxSpeedKmh ?? 0;
const TURN_SPEED = { right: 3.6, left: 5.5 }; // m/s through the junction
/**
 * Shop boards ridden by NPCs: the cheap ones more often, and the new ones too
 * (VOLT-X, RIDE-X, HOVERBOARD-X, NEW YEAR, NOËL, the Godmode / Hyperion
 * boards); not the e-skate (ridden another way). The nearest riders are drawn
 * on their board's real model (NEAR_REAL_BOARDS), the others on the classic deck.
 */
const NEW_BOARD_WEIGHT = 2.5;
/**
 * Boards the NPCs never ride: the e-skate (not a hoverboard) and the two
 * season boards (NEW YEAR 2027, NOËL 2026: the player's own to win).
 */
export const NPC_NO_BOARDS = new Set([17, 18, 19]);
// (every other board of the game: the simple ones most, the dearer ones less, but all of them seen)
const BOARD_WEIGHTS = HOVERBOARD_MODELS.map((b) => (NPC_NO_BOARDS.has(b.id) ? 0 : b.category === 'x' ? NEW_BOARD_WEIGHT : b.isUltimate ? 1.2 : 5 / (1 + b.id * 0.4)));
/** Riders drawn on their board's real model at most, and how near the player (m). */
const NEAR_REAL_BOARDS = 6;
const REAL_BOARD_DIST = 55;
const BOARD_WEIGHT_SUM = BOARD_WEIGHTS.reduce((a, b) => a + b, 0);
function pickBoard(): number {
  let r = Math.random() * BOARD_WEIGHT_SUM;
  for (let i = 0; i < BOARD_WEIGHTS.length; i++) {
    r -= BOARD_WEIGHTS[i];
    if (r <= 0) return HOVERBOARD_MODELS[i].id;
  }
  return 0;
}
export interface MovingThing { x: number; z: number; heading: number; speed: number }
/** Seconds a rider waits for a vehicle right in front of the board (at least). */
const CAR_PATIENCE = 8;
/** Going on as it does, would the rider touch this vehicle within half a second (from standing: within 0.6 m)? */
export function noseOn(p: { x: number; z: number; heading: number; v: number }, c: MovingThing): boolean {
  const dx = p.x - c.x, dz = p.z - c.z, reach = 0.6 + p.v * 0.5;
  if (Math.abs(dx) > 4 + reach || Math.abs(dz) > 4 + reach) return false;
  const s = Math.sin(c.heading), k = Math.cos(c.heading), fx = Math.sin(p.heading), fz = Math.cos(p.heading);
  // (how deep in its outline, the same as in collideThings with a hand's width more)
  const into = (d: number) => {
    const x = dx + fx * d, z = dz + fz * d, r = NPC_RIDE_R * 0.5 + 0.1;
    return Math.min(CAR_HL + r - Math.abs(x * s + z * k), CAR_HW + r - Math.abs(-x * k + z * s));
  };
  const now = Math.max(0, into(0));
  for (let d = 0.2; d < reach + 0.2; d += 0.4) if (into(d) > now) return true;
  return false;
}
/** What the NPCs run into: the world's colliders (CollisionWorld). */
type Scenery = CollisionWorld;
/** The player as seen by the NPCs (heading / speed when riding). */
interface Player { x: number; z: number; heading?: number; speed?: number }

interface Ped {
  /** In Yaoundé: along street e, the way of its points (1) or back (-1), so far, that far right of its middle (m); where that is, eased. */
  yde?: { e: number; dir: 1 | -1; at: number; off: number; x: number; z: number; h: number;
    /** Staying there this long yet (s): waiting for a taxi (`hail`), talking, keeping a stall; facing this way. */
    still?: number; hail?: boolean; stall?: string; face?: number;
    /** Getting in the taxi that stopped for them: where its door is, how long they have been going. */
    door?: { x: number; z: number; t: number };
  };
  dakar?: { ax: number; az: number; bx: number; bz: number; dir: 1 | -1 };
  /** On their way to or from the airport's doors: the points left to walk to; a suitcase, its colour (an index). */
  trip?: { pts: { x: number; z: number }[]; i: number; out: boolean; bag: number };
  /** Stable id (shared world), colour of the clothes (PALETTE). */
  id: number;
  colorIdx: number;
  kind: Kind;
  // walkers: block ring
  bx: number;
  bz: number;
  u: number; // position along the ring perimeter
  dirU: 1 | -1;
  crossing: { fx: number; fz: number; tx: number; tz: number; t: number; len: number; nbx: number; nbz: number; nu: number } | null;
  // riders: road lanes
  axis: 'x' | 'z';
  dir: 1 | -1;
  road: number;
  s: number;
  speed: number;
  x: number;
  y: number;
  z: number;
  heading: number;
  phase: number;
  stumble: number;
  color: THREE.Color;
  avoid: number;
  // riders: shop board, lane (right of travel), cruising / current speed, STOP sign
  boardId: number;
  laneOff: number;
  onRoad: boolean;
  cruise: number;
  v: number;
  stopDone: string;
  stopWait: number;
  /** Hoverboarders: on autopilot (all of them now); 'manual': by themselves (wobble, can fall), from an older game's shared world. */
  pilot: 'auto' | 'manual';
  /** Way out of the next junction (planKey), its curve, the curve being ridden (tu: 0 … 1). */
  plan: TurnKind;
  planKey: string;
  planPath: TurnPath | null;
  /** Riders: seconds held up by one stopped across their way (see riderTarget). */
  jamT?: number;
  /** Seconds held by a vehicle right in front of the board. */
  carT?: number;
  /** Riders: seconds waited for the traffic facing them before a left turn. */
  leftT?: number;
  /** Riders: metres to the line where they have to stop, as their rules see it now (Infinity: none). */
  holdD?: number;
  /** Riders: just off the model (NpcPilots): what is left of their angle to the lane; how much their board leans with it. */
  slipH?: number;
  lean?: number;
  turn: TurnPath | null;
  tu: number;
  /** Length of the current stumble / fall (the pose is drawn from it). */
  stumbleMax: number;
  seed: number;
  /** Junction where a left turn already had to wait (tests). */
  yieldKey: string;
  deck: THREE.Color;
  led: THREE.Color;
  hover: number;
  /** Top speed of their board (m/s): it hovers low when slow, higher up to it (hoverLift). */
  vmax?: number;
  /** Shown from the host's game: a stumble caused here (bumped into), seconds left. */
  localStumble?: number;
  /** A fall: which way the body goes down (world heading), on the back or the front, how hard (0 … 1). */
  fallYaw?: number;
  fallBack?: boolean;
  fallHard?: number;
  /** On foot: which side to step to (+1: their right) to pass someone in the way, this frame. */
  passSide?: number;
  /** Who they just bumped into: they get past each other without falling again. */
  bumped?: number;
  /** How they look (from their id: the same in every game of a shared world). */
  look?: Look;
  /** Hoverboarders on a board of 75 km/h or more: on the ring (s, signed lane offset, direction), on a ramp, or going for one. */
  hw?: { hs: number; hLane: number; hDir: 1 | -1; exitSeen?: number; exitPlan?: number };
  ramp?: { k: number; up: boolean; run: PathRun; merge: number; curveEnd: number };
  rampPlan?: number;
  /** Heard a horn: seconds left, where it came from; riders: how far they moved over to let it pass. */
  heard?: number;
  heardX?: number;
  heardZ?: number;
  yieldOff?: number;
  /** Hoverboarders honked at from behind: seconds since they started to hurry; moving over into another lane (m left to go), on the ring too; seconds before going back to theirs. */
  hurryT?: number;
  shift?: number;
  backIn?: number;
  /** Scenery in their way: how far they are pushed off their path (m), where that left them, seconds before they can bump again. */
  offX?: number;
  offZ?: number;
  atX?: number;
  atZ?: number;
  bumpWait?: number;
  // --- Who they are, where they are going (NpcBrain) ---
  persona?: Persona;
  /** Walkers / joggers: where to, the street crossing planned on this block, metres left to stroll round it. */
  goal?: WalkGoal;
  route?: { corner: number; along: 'x' | 'z' };
  lapLeft?: number;
  /** Riders: the junction they ride to (or the kerbside post they go and charge at), junctions passed on the way. */
  ride?: RideGoal;
  junctions?: number;
  /** Following a set way (into / out of a building, a store, a car park; a board to its post and back). */
  walk?: { run: PathRun; then: Then };
  /** Standing still a moment: at a red light, looking at the boards, at their car, charging their board. */
  stay?: { kind: 'light' | 'browse' | 'car' | 'charge' | 'wash'; t: number; dur: number; heading: number; then?: Then };
  /** Hoverboarders: battery (0 … 1); while charging, their board by the post. */
  battery?: number;
  parkedBoard?: { x: number; z: number; y: number; heading: number };
  /** Has washed their board (or found every bay taken): not again. */
  washed?: boolean;
  /** At a wash: seconds held up by someone in the way. */
  heldT?: number;
  /** Gone into a building or a car: removed at the end of the frame. */
  gone?: boolean;
  /** Shown from the host's game: waving at the taxis. */
  hails?: boolean;
  /** (the same: with a suitcase) */
  bagged?: boolean;
  /** Shown from the host's game: standing off their board (charging). */
  offBoard?: boolean;
}

/** What happens at the end of a walk or a stay. */
interface Then {
  kind: 'vanish' | 'ring' | 'browse' | 'car' | 'walk' | 'charge' | 'lane' | 'wash';
  /** lane: another street than the one they left; the point of the way where they wait for a gap. */
  lane?: LaneLike;
  hold?: number;
  /** ring: back on the pavement ring of block (bx, bz) at u. */
  bx?: number;
  bz?: number;
  u?: number;
  /** browse / walk: the way out afterwards (and what comes after it); car: the car park and the bay; charge / lane: where along the post's street. */
  pts?: { x: number; z: number }[];
  next?: Then;
  heading?: number;
  lot?: TenzaLotDef;
  bay?: number;
  s?: number;
}

/** p.phase grows by 3.2 per metre travelled. */
const PHASE_PER_M = 3.2;
/** A rider's board height now: low when slow, higher as they speed up (hoverLift). */
const riderHover = (p: Ped): number => Math.max(0.03, p.hover * hoverLift(p.v, p.vmax ?? p.cruise));
/** The mountain riders' boards: full lift from this speed (m/s). */
const MOUNTAIN_VMAX = 45 / 3.6;

/** Walkers cross the streets at this speed at least (m/s). */
const CROSS_SPEED = 1.35;
/**
 * Red time a walker needs to reach the far kerb at the crossing speed: the
 * pedestrian lights show the green man only while that much is left.
 */
export const PED_CLEARANCE = (0.84 * (60 - 2 * 15.4)) / CROSS_SPEED + 0.5;

/** How NPC `p` looks: from their id (the same in every game of a shared world), see NpcBrain. */
/** An officer out of their car, seen from afar or while Agent Lucas is being fetched: the uniform. */
const UNIFORM: Look = {
  body: 'm', skin: new THREE.Color('#b98261'), shirt: new THREE.Color('#1b2540'), pants: new THREE.Color('#12161f'), hair: new THREE.Color('#141a2b'),
  sole: new THREE.Color('#0c0d10'), style: 'cap', sleeves: 'long', pack: null, headband: null, helmet: null, bike: null, accent: new THREE.Color('#1b2540'),
};

function lookOf(p: Ped): Look {
  const o = insideDakar(p.x, p.z) ? outfitDkr(p.id, p.kind) : insideYaounde(p.x, p.z) ? outfitYde(p.id, p.kind) : outfitOf(p.id, p.kind);
  const c = (hex: number | null) => (hex === null ? null : new THREE.Color(hex));
  return {
    body: o.body, skin: new THREE.Color(o.skin), shirt: new THREE.Color(o.shirt), pants: new THREE.Color(o.pants), hair: new THREE.Color(o.hair),
    sole: new THREE.Color(o.sole), style: o.style, sleeves: o.sleeves, pack: c(o.pack), headband: c(o.headband), helmet: c(o.helmet), bike: c(o.bike),
    accent: new THREE.Color(o.accent), code: o.code, size: o.size,
    ...(o.skirt !== undefined ? { skirt: new THREE.Color(o.skirt) } : {}), ...(o.load !== undefined ? { load: new THREE.Color(o.load) } : {}),
    ...(o.robe !== undefined ? { robe: new THREE.Color(o.robe) } : {}), ...(o.wrap !== undefined ? { wrap: new THREE.Color(o.wrap) } : {}), ...(o.kufi !== undefined ? { kufi: new THREE.Color(o.kufi) } : {}),
  };
}

/** Turns heading `a` towards `b` by at most `max` (rad). */
function turnToward(a: number, b: number, max: number): number {
  const d = Math.atan2(Math.sin(b - a), Math.cos(b - a));
  return a + Math.max(-max, Math.min(max, d));
}
const sameBlock = (ax: number, az: number, bx: number, bz: number) => Math.abs(ax - bx) < 1 && Math.abs(az - bz) < 1;
/** A number per junction (riders' draws there stay the same: their habits). */
const junctionSalt = (ix: number, iz: number) => 500 + (Math.round(ix / BLOCK_SIZE) + 10) * 21 + Math.round(iz / BLOCK_SIZE) + 10;

export interface NpcInteraction {
  npc: NPCData;
  dist: number;
}

const _sc = new THREE.Vector3(1, 1, 1);
/** The colours of the suitcases. */
const BAGS = [0x1f2937, 0xb91c1c, 0x1d4ed8, 0x0f766e, 0x9ca3af, 0x7c2d12].map((c) => new THREE.Color(c));
const _wave = new THREE.Vector3(), _bent = new THREE.Vector3();
export class PedestrianSystem {
  private peds: Ped[] = [];
  private target = 30;
  private body: THREE.InstancedMesh;
  private legL: THREE.InstancedMesh;
  private legR: THREE.InstancedMesh;
  private bikes: THREE.InstancedMesh;
  private boards: THREE.InstancedMesh;
  private boardLogos: THREE.InstancedMesh;
  private boardLeds: THREE.InstancedMesh;
  private vehicleSource: (() => MovingThing[]) | null = null;
  private dakarRoadSource: ((x: number, z: number, reach: number) => DakarRoadSegment[]) | null = null;
  private vehicleCache: MovingThing[] | null = null;
  // Shared world
  private nextId = 1;
  private others: MovingThing[] = [];
  private shared: 'local' | 'puppet' = 'local';
  /** Where the player is (the car parks' boards are drawn near them). */
  private viewX = 0;
  private viewZ = 0;
  private feed = new RecordBuffer(P_LAYOUT);
  private puppets = new Map<number, Ped>();
  /** Counters for the tests: turns taken, falls, left turns that waited for oncoming traffic. */
  private riderStats = { turns: 0, falls: 0, leftYields: 0 };
  /** Bumps (tests): NPCs knocked down by a player, by another player, by each other; staggers. */
  bumpStats = { byPlayer: 0, byOthers: 0, byNpc: 0, byThings: 0, byCars: 0, staggers: 0 };
  /** Hoverboarders honked at from behind: how many hurried, how many changed lane (tests). */
  hornStats = { hurried: 0, movedOver: 0 };
  private scenery: Scenery | null = null;
  /** People who heard a horn (tests). */
  hornHeard = 0;
  /** What the city's people did (tests, debug): goals chosen, gone in, out of doors, store visits, cars, charges. */
  private brain = { goals: {} as Record<string, number>, entered: 0, cameOut: 0, browsed: 0, cars: 0, charged: 0, washed: 0, detours: 0, waitedLight: 0 };
  /** A car of a TENZA car park unlocked by its driver (it flashes, then drives off): the engine passes it on to the traffic. */
  onCarUnlock: ((lot: TenzaLotDef, bay: number) => void) | null = null;
  /** Is the car of a TENZA car park's bay there (the traffic knows: some drive off)? */
  private carQuery: ((lot: TenzaLotDef, bay: number) => boolean) | null = null;
  private night = 0;
  private lang: SupportedLanguage = 'fr';
  /** The label over the nearest passer-by: their name and what they are up to. */
  private focusSprite: THREE.Sprite;
  private focusCanvas: HTMLCanvasElement | null = null;
  private focusTex: THREE.CanvasTexture | null = null;
  private focusKey = '';
  /** Boards left in the TENZA car parks (drawn near the player). */
  private lotBoards = new Map<string, { x: number; z: number; heading: number; deck: THREE.Color; led: THREE.Color }[]>();
  /** Fast riders (tests): onto a ramp from the city, merged onto the ring, off it down a ramp, back in the city; on the ring now. */
  private rampCount = { fromCity: 0, up: 0, down: 0, toCity: 0 };
  get rampStats() {
    return { ...this.rampCount, highway: this.peds.filter((p) => p.hw).length };
  }
  private story = new THREE.Group();
  private storyParts: { npc: NPCData; group: THREE.Group; figure: THREE.Object3D[]; badge: THREE.Mesh; prompt: THREE.Sprite }[] = [];
  /** The designer's passers-by, once read (the simple shapes meanwhile). */
  private people: PeopleRenderer | null = null;
  private pose = new BodyPose();
  private rootM = new THREE.Matrix4();
  private boardM = new THREE.Matrix4();
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private v = new THREE.Vector3();
  private one = new THREE.Vector3(1, 1, 1);
  private zero = new THREE.Matrix4().makeScale(0, 0, 0);
  private ledTmp = new THREE.Color();

  constructor(scene: THREE.Scene, shadows: boolean) {
    this.realScene = scene;
    const bodyGeo = mergeParts([
      new THREE.BoxGeometry(0.44, 0.62, 0.26).translate(0, 1.22, 0),
      new THREE.SphereGeometry(0.16, 10, 8).translate(0, 1.72, 0),
      new THREE.BoxGeometry(0.1, 0.55, 0.12).translate(-0.29, 1.2, 0),
      new THREE.BoxGeometry(0.1, 0.55, 0.12).translate(0.29, 1.2, 0),
    ]);
    const legGeo = new THREE.BoxGeometry(0.16, 0.86, 0.18).translate(0, -0.43, 0);
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 });
    const legMat = new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.8 });
    this.body = new THREE.InstancedMesh(bodyGeo, bodyMat, MAX);
    this.body.setColorAt(0, new THREE.Color());
    this.legL = new THREE.InstancedMesh(legGeo, legMat, MAX);
    this.legR = new THREE.InstancedMesh(legGeo, legMat, MAX);
    const bikeGeo = mergeParts([
      new THREE.TorusGeometry(0.34, 0.04, 6, 16).rotateY(Math.PI / 2).translate(0, 0.34, 0.55),
      new THREE.TorusGeometry(0.34, 0.04, 6, 16).rotateY(Math.PI / 2).translate(0, 0.34, -0.55),
      new THREE.BoxGeometry(0.05, 0.05, 1.1).translate(0, 0.62, 0),
      new THREE.BoxGeometry(0.05, 0.45, 0.05).translate(0, 0.62, 0.45),
      new THREE.BoxGeometry(0.5, 0.04, 0.04).translate(0, 0.86, 0.45),
    ]);
    this.bikes = new THREE.InstancedMesh(bikeGeo, new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.7, roughness: 0.3 }), MAX);
    // Board: deck in the model's body colour + LED band in its LED colour
    const boardGeo = new THREE.BoxGeometry(0.72, 0.1, 1.75).translate(0, 0.07, 0);
    this.boards = new THREE.InstancedMesh(boardGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3, metalness: 0.7 }), MAX);
    this.boards.setColorAt(0, new THREE.Color());
    const ledGeo = mergeParts([
      new THREE.BoxGeometry(0.76, 0.035, 1.79).translate(0, 0.015, 0),
      new THREE.BoxGeometry(0.5, 0.02, 0.06).translate(0, 0.13, 0.84),
    ]);
    this.boardLeds = new THREE.InstancedMesh(ledGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), MAX);
    this.boardLeds.setColorAt(0, new THREE.Color());
    // the TENZA logo on top of the deck
    this.boardLogos = new THREE.InstancedMesh(boardLogoGeometry(0.62, 0.1225), boardLogoMaterial(), MAX);
    this.boardLogos.renderOrder = 2;
    const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < MAX; i++) this.boardLogos.setMatrixAt(i, hidden);
    for (const im of [this.body, this.legL, this.legR, this.bikes, this.boards, this.boardLeds, this.boardLogos]) {
      im.frustumCulled = false;
      im.castShadow = shadows && im !== this.boards && im !== this.boardLeds && im !== this.boardLogos;
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      scene.add(im);
    }
    this.buildStoryNpcs(scene);
    this.focusSprite = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthTest: false, depthWrite: false, opacity: 0 }));
    this.focusSprite.scale.set(2.6, 0.69, 1);
    this.focusSprite.renderOrder = 14;
    this.focusSprite.visible = false;
    scene.add(this.focusSprite);
    void loadCityModels().then((models) => {
      if (!models) return;
      try {
        this.people = new PeopleRenderer(models, MAX, shadows, MAX_BOARDS);
      } catch (e) {
        console.warn('[TENZA] passers-by models not used', e);
        return;
      }
      scene.add(this.people.group);
      for (const im of [this.body, this.legL, this.legR, this.bikes, this.boards, this.boardLeds, this.boardLogos]) im.visible = false;
      this.upgradeStoryNpcs(models, shadows);
    });
  }

  private buildStoryNpcs(scene: THREE.Scene) {
    scene.add(this.story);
    const beamGeo = new THREE.CylinderGeometry(0.6, 1.1, 26, 12, 1, true).translate(0, 13, 0);
    for (const npc of NPCS_LIST) {
      const g = new THREE.Group();
      g.position.set(npc.position.x, SIDEWALK_HEIGHT, npc.position.z);
      const col = new THREE.Color(npc.avatarColor);
      // Simple figure on its deck until the designer's model is read
      const figure: THREE.Object3D[] = [];
      const part = (o: THREE.Mesh, x: number, y: number, z = 0) => {
        o.position.set(x, y, z);
        g.add(o);
        figure.push(o);
      };
      const suit = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4, metalness: 0.3 });
      const glow = new THREE.MeshBasicMaterial({ color: col, toneMapped: false });
      part(new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.12, 2.1), new THREE.MeshStandardMaterial({ color: 0x12131a, metalness: 0.8, roughness: 0.3 })), 0, 0.25);
      part(new THREE.Mesh(new THREE.BoxGeometry(0.94, 0.04, 2.14), glow), 0, 0.2);
      for (const x of [-0.18, 0.18]) part(new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.09, 0.85), suit), x, 0.75);
      part(new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.72, 0.3), suit), 0, 1.5);
      part(new THREE.Mesh(new THREE.CircleGeometry(0.12, 6), glow), 0, 1.6, 0.16);
      part(new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.32, 0.32), suit), 0, 2.05);
      part(new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.1, 0.18), glow), 0, 2.07, 0.1);
      const beam = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.18, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
      g.add(beam);
      const badge = new THREE.Mesh(new THREE.OctahedronGeometry(0.42), new THREE.MeshBasicMaterial({ color: col, wireframe: true, toneMapped: false }));
      badge.position.y = 2.9;
      g.add(badge);
      const nameTex = createLabelTexture(`PNJ • ${npc.badge.toUpperCase()}`, npc.name, npc.avatarColor, 384, 128);
      const name = new THREE.Sprite(new THREE.SpriteMaterial({ map: nameTex, depthTest: false, transparent: true }));
      name.scale.set(3.6, 1.2, 1);
      name.position.y = 3.7;
      name.renderOrder = 15;
      g.add(name);
      const promptTex = createLabelTexture('[E]', 'PARLER', npc.avatarColor, 256, 110);
      const prompt = new THREE.Sprite(new THREE.SpriteMaterial({ map: promptTex, depthTest: false, transparent: true }));
      prompt.scale.set(2.4, 1.03, 1);
      prompt.position.y = 4.8;
      prompt.visible = false;
      prompt.renderOrder = 16;
      g.add(prompt);
      this.story.add(g);
      this.storyParts.push({ npc, group: g, figure, badge, prompt });
    }
  }

  /**
   * The story NPCs as the designer made them (tenza_city.blend: helmet and
   * visor, suit, their tools) standing on a board of the game (dark deck, LEDs
   * in their colour), the .blend's wireframe icosahedron floating above them.
   */
  private upgradeStoryNpcs(models: CityModels, shadows: boolean) {
    const marker = models.get('story/marker');
    const board = boardGeometries();
    const mats = {
      lit: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.1 }),
      shiny: new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.4, clearcoat: 0.6, clearcoatRoughness: 0.1 }),
      glow: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
      holo: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }),
    };
    const deckMat = new THREE.MeshStandardMaterial({ color: 0x121a2a, roughness: 0.25, metalness: 0.8 });
    const fixedMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.7 });
    for (const s of this.storyParts) {
      if (!models.has(`story/${s.npc.id}/lit`)) continue;
      for (const o of s.figure) s.group.remove(o);
      s.figure = [];
      const add = (o: THREE.Mesh, cast: boolean) => {
        o.castShadow = cast && shadows;
        s.group.add(o);
        s.figure.push(o);
        return o;
      };
      for (const k of ['lit', 'shiny', 'glow', 'holo'] as const) {
        const geo = models.get(`story/${s.npc.id}/${k}`);
        if (geo) add(new THREE.Mesh(geo, mats[k]), k === 'lit' || k === 'shiny');
      }
      // their feet are 0.31 m up: the deck top is there
      const led = new THREE.MeshBasicMaterial({ color: new THREE.Color(s.npc.avatarColor), toneMapped: false });
      for (const [geo, mat] of [[board.deck, deckMat], [board.fixed, fixedMat], [board.led, led]] as [THREE.BufferGeometry, THREE.Material][]) {
        add(new THREE.Mesh(geo, mat), mat === deckMat).position.y = 0.31 - BOARD_TOP;
      }
      const logo = add(new THREE.Mesh(boardLogoGeometry(0.84, BOARD_TOP + 0.0025), boardLogoMaterial()), false);
      logo.position.y = 0.31 - BOARD_TOP;
      logo.renderOrder = 2;
      if (marker) {
        s.badge.geometry = marker;
        s.badge.material = new THREE.MeshBasicMaterial({ color: new THREE.Color(s.npc.avatarColor), toneMapped: false });
      }
    }
  }

  setTarget(n: number) {
    this.target = Math.max(0, Math.min(MAX, Math.round(n)));
  }

  get count() {
    return this.peds.length;
  }

  setDakarRoadSource(source: (x: number, z: number, reach: number) => DakarRoadSegment[]) {
    this.dakarRoadSource = source;
  }

  private spawnDakar(px: number, pz: number, centers: { x: number; z: number }[]): boolean {
    const source = this.dakarRoadSource;
    if (!source) return false;
    const roads = source(px, pz, 190).flatMap((road) => road.points.slice(1).map((b, i) => ({
      kind: road.kind, flags: road.flags, width: road.width, ax: road.points[i].x, az: road.points[i].z, bx: b.x, bz: b.z,
    }))).filter((road) => Math.hypot(road.bx - road.ax, road.bz - road.az) > 12);
    if (!roads.length) return false;
    for (let attempt = 0; attempt < 8; attempt++) {
      const r = Math.random();
      const kind: Kind = r < 0.66 ? 'walker' : r < 0.84 ? 'jogger' : r < 0.94 ? 'cyclist' : 'hoverboarder';
      const candidates = kind === 'walker' || kind === 'jogger' ? roads : roads.filter((road) => (road.flags & 4) !== 0);
      if (!candidates.length) return false;
      const road = candidates[Math.floor(Math.random() * candidates.length)];
      const length = Math.hypot(road.bx - road.ax, road.bz - road.az);
      const nx = -(road.bz - road.az) / length, nz = (road.bx - road.ax) / length;
      const side = kind === 'walker' || kind === 'jogger' ? (Math.random() < 0.5 ? -1 : 1) : 0;
      const offset = side * ((road.kind === 7 ? 0 : road.width / 2 + 0.8) + (side ? Math.random() * 0.5 : 0));
      const ax = road.ax + nx * offset, az = road.az + nz * offset;
      const bx = road.bx + nx * offset, bz = road.bz + nz * offset;
      const u = 0.12 + Math.random() * 0.76, dir: 1 | -1 = Math.random() < 0.5 ? -1 : 1;
      const x = ax + (bx - ax) * u, z = az + (bz - az) * u;
      if (!dakarLandAt(x, z) || Math.hypot(x - px, z - pz) > 190 || centers.some((c) => Math.hypot(x - c.x, z - c.z) < 28)) continue;
      const id = this.nextId++, persona = personaOf(id), colorIdx = Math.floor(Math.random() * PALETTE.length);
      const board = kind === 'hoverboarder' ? HOVERBOARD_MODELS.find((b) => b.id === pickBoard())! : null;
      const style = board ? getBoardBodyStyle(board.id) : null;
      const cruise = board ? riderCruise(board.maxSpeedKmh, 28, Math.random(), Math.random()) : kind === 'cyclist' ? cyclistCruise(Math.random(), Math.random()) : 0;
      const h = Math.atan2((bx - ax) * dir, (bz - az) * dir);
      const no = this.noBoard();
      this.peds.push({
        id, colorIdx, kind, bx: 0, bz: 0, u: 0, dirU: 1, crossing: null, axis: 'x', dir: 1, road: 0, s: 0,
        speed: (kind === 'jogger' ? 2.6 + Math.random() * 0.8 : 1.1 + Math.random() * 0.4) * persona.pace,
        x, y: dakarGroundHeight(x, z) + 0.05, z, heading: h, phase: Math.random() * 10, stumble: 0,
        color: new THREE.Color(PALETTE[colorIdx]), avoid: 0, ...no, persona,
        dakar: { ax, az, bx, bz, dir },
        ...(board && style ? {
          boardId: board.id, deck: new THREE.Color(style[0]), led: new THREE.Color(board.ledColor),
          hover: Math.max(0.06, Math.min(0.6, (board.floatingHeightCm ?? 10) / 100)),
          vmax: board.maxSpeedKmh / 3.6, cruise, v: cruise * 0.55, pilot: 'auto' as const,
        } : kind === 'cyclist' ? { cruise, v: cruise * 0.55 } : {}),
      });
      return true;
    }
    return false;
  }

  private spawn(px: number, pz: number, centers: { x: number; z: number }[] = [{ x: px, z: pz }]): boolean {
    const r = Math.random();
    const kind: Kind = this.washDue ? 'hoverboarder' : r < 0.56 ? 'walker' : r < 0.72 ? 'jogger' : r < 0.84 ? 'cyclist' : 'hoverboarder';
    const colorIdx = Math.floor(Math.random() * PALETTE.length);
    const color = new THREE.Color(PALETTE[colorIdx]);
    for (let attempt = 0; attempt < 6; attempt++) {
      const ox = (Math.random() - 0.5) * 300, oz = (Math.random() - 0.5) * 300;
      const x0 = px + ox, z0 = pz + oz;
      if (Math.abs(x0) > CITY_HALF - 20 || Math.abs(z0) > CITY_HALF - 20) continue;
      if (centers.some((c) => Math.hypot(x0 - c.x, z0 - c.z) < 45)) continue;
      if (kind === 'walker' || kind === 'jogger') {
        const bx = blockCenterOf(x0), bz = blockCenterOf(z0);
        if (Math.abs(bx) > CITY_HALF || Math.abs(bz) > CITY_HALF) continue;
        const d = getDistrict(bx, bz);
        if (d === 'park' && Math.random() < 0.5) continue;
        const id = this.nextId++;
        const persona = personaOf(id);
        const u = Math.random() * PERIM;
        const p = ringPos(bx, bz, u);
        const ped: Ped = {
          id, colorIdx,
          kind, bx, bz, u, dirU: Math.random() < 0.5 ? 1 : -1, crossing: null,
          axis: 'x', dir: 1, road: 0, s: 0,
          speed: (kind === 'jogger' ? 2.6 + Math.random() * 0.8 : 1.12 + Math.random() * 0.3) * persona.pace,
          x: p.x, y: SIDEWALK_HEIGHT, z: p.z, heading: p.heading, phase: Math.random() * 10, stumble: 0, color, avoid: 0,
          ...this.noBoard(), persona,
        };
        ped.goal = this.newGoalFor(ped);
        // some come out of a door of their block: their house, a building, the TENZA Store, a car just parked
        if (kind === 'walker' && Math.random() < 0.32) this.comeOut(ped);
        this.peds.push(ped);
      } else {
        const axis: 'x' | 'z' = Math.random() < 0.5 ? 'x' : 'z';
        const dir: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
        const road = Math.round((axis === 'x' ? z0 : x0) / BLOCK_SIZE) * BLOCK_SIZE;
        const s = axis === 'x' ? x0 : z0;
        // Keep away from junction boxes
        const rel = ((s % BLOCK_SIZE) + BLOCK_SIZE) % BLOCK_SIZE;
        if (rel < 18 || rel > BLOCK_SIZE - 18) continue;
        let boardId = 0, laneOff = HOVER_WITH, onRoad = false, cruise: number;
        if (kind === 'hoverboarder') {
          boardId = pickBoard();
          const top = HOVERBOARD_MODELS.find((b) => b.id === boardId)!.maxSpeedKmh;
          // Boards of 35 km/h or more: some ride on the road with the cars
          onRoad = !this.washDue && top >= 35 && Math.random() < 0.55;
          laneOff = onRoad ? LANE_OUTER_CENTER : !this.washDue && Math.random() < 0.3 ? HOVER_AGAINST : HOVER_WITH;
          cruise = riderCruise(top, onRoad ? 50 : 36, Math.random(), Math.random());
        } else {
          laneOff = Math.random() < 0.25 ? HOVER_AGAINST : HOVER_WITH;
          cruise = cyclistCruise(Math.random(), Math.random());
        }
        const model = HOVERBOARD_MODELS.find((b) => b.id === boardId)!;
        const style = getBoardBodyStyle(boardId);
        const p = axis === 'x' ? { x: s, z: road + dir * laneOff } : { x: road - dir * laneOff, z: s };
        const id = this.nextId++;
        const persona = personaOf(id);
        const ped: Ped = {
          id, colorIdx,
          kind, bx: 0, bz: 0, u: 0, dirU: 1, crossing: null, axis, dir, road, s,
          speed: cruise,
          x: p.x, y: 0, z: p.z, heading: axis === 'x' ? (dir > 0 ? Math.PI / 2 : -Math.PI / 2) : dir > 0 ? 0 : Math.PI,
          phase: Math.random() * 10, stumble: 0, color, avoid: 0,
          boardId, laneOff, onRoad, cruise, v: cruise * 0.8, stopDone: '', stopWait: 0,
          pilot: kind === 'hoverboarder' ? 'auto' : 'manual',
          plan: 'straight', planKey: '', planPath: null, turn: null, tu: 0, stumbleMax: 0, seed: Math.random() * 100, yieldKey: '',
          deck: new THREE.Color(style[0]), led: new THREE.Color(model.ledColor), hover: Math.max(0.06, Math.min(0.6, (model.floatingHeightCm ?? 10) / 100)), vmax: model.maxSpeedKmh / 3.6,
          persona, junctions: 0,
        };
        // where they ride to; hoverboarders low on battery: to a kerbside post first
        const j = nextJunction(ped, s);
        ped.ride = pickRideGoal(j.ix, j.iz, Math.random);
        if (kind === 'hoverboarder') {
          ped.battery = persona.battery;
          if (this.washDue) {
            ped.ride = pickWashGoal(p.x, p.z) ?? ped.ride;
            this.washDue = false;
          } else if (!onRoad && laneOff > 0 && ped.battery < persona.chargeAt) ped.ride = pickChargeGoal(p.x, p.z) ?? ped.ride;
          else if (this.wantsWash(ped)) ped.ride = this.washGoal(ped) ?? ped.ride;
        }
        this.peds.push(ped);
      }
      return true;
    }
    return false;
  }

  /** Someone of Yaoundé: on foot beside a street, or riding (a board, a bicycle) at its edge. */
  /** The stalls near a point (the town's builder knows them). */
  stallsNear: ((x: number, z: number, r: number) => { x: number; z: number; h: number; kind: number }[]) | null = null;
  /** Those of Yaoundé waiting at the roadside for a taxi. */
  hailing(): { id: number; x: number; z: number }[] {
    return this.peds.filter((p) => p.yde?.hail && p.yde.still && !p.yde.door && p.stumble <= 0);
  }
  /** A taxi has stopped for one of them: they get in. */
  board(id: number, x: number, z: number) {
    const p = this.peds.find((q) => q.id === id);
    if (p?.yde?.still) p.yde.door = { x, z, t: 0 };
  }
  private spawnYaounde(px: number, pz: number, centers: { x: number; z: number }[]): boolean {
    const st = ydeStreets()!, near = ydeStreetsNear(px, pz, 110).filter((e) => st.len[e] > 6);
    if (!near.length) return false;
    // someone at each stall first
    const free = this.stallsNear?.(px, pz, 120).find((s) => !this.peds.some((p) => p.yde?.stall === `${s.x},${s.z}`) && !centers.some((c) => Math.hypot(s.x - c.x, s.z - c.z) < 25));
    if (free && Math.random() < 0.6) {
      const back = free.kind === 2 ? -0.35 : 0.85, x = free.x - Math.sin(free.h) * back, z = free.z - Math.cos(free.h) * back;
      this.addYde('walker', { e: near[0], dir: 1, at: 0, off: 0, x, z, h: free.h, still: Infinity, face: free.h, stall: `${free.x},${free.z}` }, 0);
      return true;
    }
    for (let attempt = 0; attempt < 6; attempt++) {
      const e = near[Math.floor(Math.random() * near.length)], r = Math.random();
      const kind: Kind = r < 0.92 || !(st.fl[e] & Y_NET) ? 'walker' : r < 0.94 ? 'jogger' : r < 0.955 ? 'cyclist' : 'hoverboarder';
      const foot = kind === 'walker' || kind === 'jogger', side = foot && Math.random() < 0.5 ? -1 : 1;
      const dir: 1 | -1 = !foot && st.fl[e] & Y_ONEWAY ? 1 : Math.random() < 0.5 ? 1 : -1, at = Math.random() * st.len[e];
      const off = foot ? side * this.besideStreet(e) : Math.max(0.5, st.half[e] - 0.7);
      const p = this.onStreet(e, dir, at, off);
      if (Math.hypot(p.x - px, p.z - pz) > 150 || centers.some((c) => Math.hypot(p.x - c.x, p.z - c.z) < 40)) continue;
      if (this.scenery?.resolveCircle({ x: p.x, z: p.z }, 0.3, yaoundeGroundHeight(p.x, p.z) + 0.3, _contacts)) continue;
      // (on the main streets, one in four stands there: waiting for a taxi, or talking to somebody)
      if (kind === 'walker' && st.k[e] <= 4 && Math.random() < 0.26) {
        const edge = side * (st.half[e] + 0.5), q = this.onStreet(e, dir, at, edge), hail = Math.random() < 0.65;
        const toRoad = q.h + side * (Math.PI / 2);
        const wait = 25 + Math.random() * 60;
        this.addYde('walker', { e, dir, at, off: edge, x: q.x, z: q.z, h: toRoad, still: wait, hail, face: toRoad }, 1 + Math.random() * 0.35);
        // (two or three together)
        for (let n = 1; n < 3 && Math.random() < 0.5; n++) {
          const o = this.onStreet(e, dir, Math.min(st.len[e], at + n * 0.95), edge + (Math.random() - 0.3) * 0.5);
          this.addYde('walker', { e, dir, at, off: edge, x: o.x, z: o.z, h: toRoad, still: wait + Math.random() * 9, hail: hail && Math.random() < 0.4, face: toRoad + (hail ? 0 : n % 2 ? 1.2 : -1.2) }, 1 + Math.random() * 0.35);
        }
        return true;
      }
      const id = this.nextId++, persona = personaOf(id), colorIdx = Math.floor(Math.random() * PALETTE.length);
      const board = kind === 'hoverboarder' ? HOVERBOARD_MODELS.find((b) => b.id === pickBoard())! : null;
      const cruise = board ? riderCruise(board.maxSpeedKmh, 36, Math.random(), Math.random()) : cyclistCruise(Math.random(), Math.random());
      const speed = foot ? (kind === 'jogger' ? 2.6 + Math.random() * 0.8 : 1 + Math.random() * 0.35) * persona.pace : cruise;
      const no = this.noBoard(), style = board ? getBoardBodyStyle(board.id) : null;
      this.peds.push({
        id, colorIdx, kind, bx: 0, bz: 0, u: 0, dirU: 1, crossing: null, axis: 'x', dir: 1, road: 0, s: 0, speed,
        x: p.x, y: yaoundeGroundHeight(p.x, p.z) + 0.05, z: p.z, heading: p.h, phase: Math.random() * 10, stumble: 0, color: new THREE.Color(PALETTE[colorIdx]), avoid: 0,
        ...no, persona,
        ...(board && style ? { boardId: board.id, deck: new THREE.Color(style[0]), led: new THREE.Color(board.ledColor), hover: Math.max(0.06, Math.min(0.6, (board.floatingHeightCm ?? 10) / 100)), vmax: board.maxSpeedKmh / 3.6 } : {}),
        ...(foot ? {} : { cruise, v: cruise * 0.8, seed: Math.random() * 100 }),
        yde: { e, dir, at, off, x: p.x, z: p.z, h: p.h },
      });
      return true;
    }
    return false;
  }
  // --- Travellers (data/airports) ---
  private nextTraveller = 0;
  /** Near an airport's doors: now and then somebody comes out with their suitcase, or somebody of the street goes in. */
  private travellers(dt: number, centers: { x: number; z: number }[]) {
    this.nextTraveller -= dt;
    if (this.nextTraveller > 0) return;
    this.nextTraveller = 0.6;
    for (const a of Object.values(AIRPORTS)) {
      const c = centers.find((q) => Math.hypot(q.x - a.door.x, q.z - a.door.z) < 150);
      if (!c) continue;
      const now = this.peds.filter((p) => p.trip).length;
      if (now >= 9) continue;
      this.nextTraveller = 2.2 + Math.random() * 2.6;
      const way = a.walks[Math.floor(Math.random() * a.walks.length)], shift = (Math.random() - 0.5) * 1.4;
      const pts = way.map((q) => ({ x: q.x + shift * Math.sin(a.terminal.heading + 1.57), z: q.z + shift * Math.cos(a.terminal.heading + 1.57) }));
      const bag = Math.floor(Math.random() * BAGS.length);
      const near = this.peds.filter((p) => !p.trip && p.kind === 'walker' && !p.crossing && !p.stay && !p.walk && p.stumble <= 0 && !p.yde?.stall && !p.yde?.door && Math.hypot(p.x - pts[0].x, p.z - pts[0].z) < (a.world === 'yaounde' ? 45 : 9) && Math.hypot(p.x - c.x, p.z - c.z) > 6);
      if (near.length && Math.random() < 0.55) {
        near[0].trip = { pts, i: 0, out: false, bag: Math.hypot(near[0].x - c.x, near[0].z - c.z) > 35 ? bag : -1 };
        continue;
      }
      // (from the doors: they slide open on somebody)
      const id = this.nextId++, persona = personaOf(id), colorIdx = Math.floor(Math.random() * PALETTE.length), at = pts[pts.length - 1];
      this.peds.push({
        id, colorIdx, kind: 'walker', bx: 0, bz: 0, u: 0, dirU: 1, crossing: null, axis: 'x', dir: 1, road: 0, s: 0, speed: 1.15 + Math.random() * 0.35,
        x: at.x, y: getGroundHeight(at.x, at.z), z: at.z, heading: a.terminal.heading, phase: Math.random() * 10, stumble: 0, color: new THREE.Color(PALETTE[colorIdx]), avoid: 0,
        ...this.noBoard(), persona, trip: { pts: [...pts].reverse(), i: 1, out: true, bag },
      });
    }
  }
  private stepTrip(p: Ped, dt: number, player: Player) {
    const T = p.trip!;
    if (p.stumble > 0) {
      p.stumble -= dt;
      return;
    }
    const q = T.pts[T.i], dx = q.x - p.x, dz = q.z - p.z, d = Math.hypot(dx, dz), blocked = this.blockerAhead(p, player);
    const turn = Math.atan2(dx, dz) - p.heading;
    p.heading += Math.atan2(Math.sin(turn), Math.cos(turn)) * Math.min(1, dt * 5);
    // (round whoever is in the way)
    const side = blocked ? -Math.sign(blocked.lateral || 1) * 0.7 : 0, go = Math.min(d, p.speed * (blocked ? 0.6 : 1) * dt), h = Math.atan2(dx, dz) + side;
    p.x += Math.sin(h) * go;
    p.z += Math.cos(h) * go;
    p.y = getGroundHeight(p.x, p.z);
    p.phase += go * PHASE_PER_M;
    if (d > 0.5) return;
    if (++T.i < T.pts.length) return;
    if (!T.out) {
      p.gone = true;
      return;
    }
    // back among the others: along the street there, or round the block
    p.trip = undefined;
    if (insideDakar(p.x, p.z)) {
      p.gone = true;
      return;
    }
    if (insideYaounde(p.x, p.z)) {
      const n = ydeNearestStreet(p.x, p.z, 60), st = ydeStreets();
      if (!n || !st) {
        p.gone = true;
        return;
      }
      let at = 0;
      for (let i = st.from[n.e]; i + 1 < st.from[n.e + 1]; i++) {
        const l = Math.hypot(st.px[i + 1] - st.px[i], st.pz[i + 1] - st.pz[i]), u = ((n.x - st.px[i]) * (st.px[i + 1] - st.px[i]) + (n.z - st.pz[i]) * (st.pz[i + 1] - st.pz[i])) / (l || 1);
        const ox = st.px[i] + ((st.px[i + 1] - st.px[i]) * u) / (l || 1), oz = st.pz[i] + ((st.pz[i + 1] - st.pz[i]) * u) / (l || 1);
        if (u >= -0.01 && u <= l + 0.01 && Math.hypot(ox - n.x, oz - n.z) < 0.2) {
          at += u;
          break;
        }
        at += l;
      }
      const dir = Math.random() < 0.5 ? 1 : -1, right = (-(p.x - n.x) * n.dz + (p.z - n.z) * n.dx) * dir;
      p.yde = { e: n.e, dir, at: dir > 0 ? at : st.len[n.e] - at, off: Math.sign(right || 1) * this.besideStreet(n.e), x: p.x, z: p.z, h: p.heading };
      return;
    }
    p.bx = AIRPORT_BLOCK.x;
    p.bz = AIRPORT_BLOCK.z;
    p.u = ringUFacing({ x: p.x, z: p.z, nx: 1, nz: 0, bx: p.bx, bz: p.bz, home: false });
  }
  private addYde(kind: Kind, yde: NonNullable<Ped['yde']>, speed: number) {
    const id = this.nextId++, persona = personaOf(id), colorIdx = Math.floor(Math.random() * PALETTE.length);
    this.peds.push({
      id, colorIdx, kind, bx: 0, bz: 0, u: 0, dirU: 1, crossing: null, axis: 'x', dir: 1, road: 0, s: 0, speed,
      x: yde.x, y: yaoundeGroundHeight(yde.x, yde.z) + 0.05, z: yde.z, heading: yde.h, phase: Math.random() * 10, stumble: 0, color: new THREE.Color(PALETTE[colorIdx]), avoid: 0,
      ...this.noBoard(), persona, yde,
    });
  }
  /** Where people walk beside a street: on its pavement, else along its edge. */
  private besideStreet(e: number): number {
    const st = ydeStreets()!;
    if (st.k[e] === 7) return Math.random() * 0.5;
    return st.half[e] + (st.fl[e] & Y_PAVED && st.k[e] <= 3 ? 0.4 + Math.random() * 0.8 : -0.5 + Math.random() * 0.8);
  }
  private onStreet(e: number, dir: 1 | -1, at: number, off: number): { x: number; z: number; h: number } {
    const st = ydeStreets()!, a = st.from[e], b = st.from[e + 1] - 1;
    let left = dir > 0 ? at : st.len[e] - at;
    for (let i = a; i < b; i++) {
      const dx = st.px[i + 1] - st.px[i], dz = st.pz[i + 1] - st.pz[i], l = Math.hypot(dx, dz) || 1e-6;
      if (left > l && i + 1 < b) {
        left -= l;
        continue;
      }
      const t = Math.max(0, Math.min(1, left / l)), ux = (dx / l) * dir, uz = (dz / l) * dir;
      return { x: st.px[i] + dx * t - uz * off, z: st.pz[i] + dz * t + ux * off, h: Math.atan2(ux, uz) };
    }
    return { x: st.px[a], z: st.pz[a], h: 0 };
  }
  /** One step of theirs along their street; at its end, down another one. */
  private stepYaounde(p: Ped, dt: number, player: Player) {
    const st = ydeStreets(), Y = p.yde!;
    if (!st) return;
    const foot = p.kind === 'walker' || p.kind === 'jogger';
    let speed = foot ? p.speed : p.v;
    if (Y.door && p.stumble <= 0) {
      // to the taxi's door, in, and away with it
      const dx = Y.door.x - Y.x, dz = Y.door.z - Y.z, d = Math.hypot(dx, dz), go = Math.min(d, 1.7 * dt);
      Y.door.t += dt;
      if (d < 0.35 || Y.door.t > 3.5) {
        p.gone = true;
        return;
      }
      Y.x += (dx / d) * go;
      Y.z += (dz / d) * go;
      p.x = Y.x;
      p.z = Y.z;
      p.heading = Y.h = Math.atan2(dx, dz);
      p.y = yaoundeGroundHeight(p.x, p.z) + 0.05;
      p.phase += go * PHASE_PER_M;
      return;
    }
    if (Y.still && p.stumble <= 0) {
      Y.still -= dt;
      const t = (Y.face ?? Y.h) + Math.sin(this.realTime * 0.3 + p.id) * 0.35 - Y.h;
      Y.h += Math.atan2(Math.sin(t), Math.cos(t)) * Math.min(1, dt * 2);
      p.heading = Y.h;
      if (Y.still <= 0) {
        Y.still = undefined;
        Y.hail = false;
        Y.off = Math.sign(Y.off || 1) * this.besideStreet(Y.e);
      }
      return;
    }
    if (p.stumble > 0) {
      p.stumble -= dt;
      if (foot || p.v <= 0) return;
      p.v = speed = Math.max(0, p.v - 8 * dt);
    } else {
      const blocker = this.blockerAhead(p, player), heard = (p.heard ?? 0) > 0;
      if (heard) p.heard! -= dt;
      if (blocker) p.avoid = Math.max(-0.9, Math.min(0.9, p.avoid - Math.sign(blocker.lateral || 1) * dt * 2));
      else if (heard && p.heardX !== undefined) p.avoid = Math.max(-0.9, Math.min(0.9, p.avoid + Math.sign(Y.off) * dt * 2));
      else if (p.passSide) p.avoid = Math.max(-0.9, Math.min(0.9, p.avoid + p.passSide * dt * 1.6));
      else p.avoid *= Math.exp(-dt * 1.5);
      if (foot) speed *= blocker ? 0.2 : heard ? 1.25 : 1;
      else {
        const target = this.fastTarget(p, blocker ? 1 : Math.min(p.cruise, 2.5 + Math.max(0, st.len[Y.e] - Y.at) * 0.5), player);
        p.v += (target - p.v) * Math.min(1, dt * 2);
        speed = Math.max(0, p.v);
      }
    }
    Y.at += speed * dt;
    if (Y.at >= st.len[Y.e]) {
      const j = Y.dir > 0 ? st.b[Y.e] : st.a[Y.e], outs: number[] = [];
      for (let i = st.armFrom[j]; i < st.armFrom[j + 1]; i++) {
        const f = st.arm[i];
        if (f === Y.e || (!foot && (!(st.fl[f] & Y_NET) || (st.fl[f] & Y_ONEWAY && st.a[f] !== j)))) continue;
        outs.push(f);
      }
      const e = outs.length ? outs[Math.floor(Math.random() * outs.length)] : Y.e;
      Y.at = Math.min(st.len[e], Math.max(0, Y.at - st.len[Y.e]));
      if (e === Y.e) Y.dir = Y.dir > 0 ? -1 : 1;
      else Y.dir = st.a[e] === j ? 1 : -1;
      Y.e = e;
      Y.off = foot ? Math.sign(Y.off || 1) * this.besideStreet(e) : Math.max(0.5, st.half[e] - 0.7);
    }
    const q = this.onStreet(Y.e, Y.dir, Y.at, Y.off + p.avoid);
    // (round the corners of the streets: eased, never faster than they go by much)
    const dx = q.x - Y.x, dz = q.z - Y.z, d = Math.hypot(dx, dz), most = speed * dt * 1.6 + 0.004;
    const k = d > most ? most / d : 1;
    Y.x += dx * k;
    Y.z += dz * k;
    if (speed > 0.05 && d > 0.002) {
      const h = d > most * 2 ? Math.atan2(dx, dz) : q.h, t = Math.atan2(Math.sin(h - Y.h), Math.cos(h - Y.h));
      Y.h += t * Math.min(1, dt * (foot ? 6 : 4));
    }
    p.x = Y.x;
    p.z = Y.z;
    p.heading = Y.h;
    p.y = yaoundeGroundHeight(p.x, p.z) + 0.05;
    p.phase += dt * speed * PHASE_PER_M;
  }

  private noBoard() {
    return {
      boardId: 0, laneOff: 0, onRoad: false, cruise: 0, v: 0, stopDone: '', stopWait: 0,
      pilot: 'manual' as const, plan: 'straight' as TurnKind, planKey: '', planPath: null, turn: null, tu: 0, stumbleMax: 0, seed: 0, yieldKey: '',
      deck: new THREE.Color(), led: new THREE.Color(), hover: 0,
    };
  }

  /** The cars of the TENZA car parks that are there (parked: not driven off). */
  setCarQuery(fn: (lot: TenzaLotDef, bay: number) => boolean) {
    this.carQuery = fn;
  }

  /** A car someone can go and drive off in: there, and nobody else on their way to it. */
  private carFree(lot: TenzaLotDef, bay: number, me?: Ped): boolean {
    if (this.carQuery && !this.carQuery(lot, bay)) return false;
    for (const o of this.peds) if (o !== me && o.goal?.kind === 'car' && o.goal.lot === lot && o.goal.carBay === bay) return false;
    return true;
  }

  /** Where a walker goes next (not back into what they just left: `avoid`). */
  private newGoalFor(p: Ped, avoid?: string): WalkGoal {
    const P = (p.persona ??= personaOf(p.id));
    const hasCar = (lot: TenzaLotDef, bay: number) => this.carFree(lot, bay, p);
    let g = pickWalkGoal(p.kind, P, p.bx, p.bz, Math.random, this.night, hasCar);
    for (let k = 0; k < 3 && g.kind === avoid; k++) g = pickWalkGoal(p.kind, P, p.bx, p.bz, Math.random, this.night, hasCar);
    this.brain.goals[g.kind] = (this.brain.goals[g.kind] ?? 0) + 1;
    p.route = undefined;
    p.lapLeft = undefined;
    return g;
  }

  /** Someone coming out of a door of their block: a house or a building, the TENZA Store, a car just parked. */
  private comeOut(p: Ped) {
    const district = getDistrict(p.bx, p.bz);
    let pts: { x: number; z: number }[];
    let u: number;
    if (district === 'store') {
      const st = TENZA_STORES.find((q) => sameBlock(q.x, q.z, p.bx, p.bz));
      if (!st) return;
      pts = [{ x: 0, z: 3.4 }, { x: 0, z: STORE_FRONT + 0.4 }, { x: 0, z: 11.2 }, { x: 0, z: RING }].map((q) => toWorld(st, q.x, q.z));
      u = storeGateU(st);
      if (p.goal?.kind === 'store') p.goal = this.newGoalFor(p, 'store');
    } else if (district === 'parking') {
      const lot = lotOfBlock(p.bx, p.bz);
      const cars = lot ? parkedCars(lot).filter((c) => !this.carQuery || this.carQuery(lot, c.bay)) : [];
      if (!lot || !cars.length) return;
      // just parked: most of them are off to the store next door
      pts = walkToCar(cars[Math.floor(Math.random() * cars.length)].bay).reverse().map((q) => lotToWorld(lot, q.x, q.z));
      u = lotGateU(lot);
      if (Math.random() < 0.7) p.goal = { kind: 'store', bx: lot.store.x, bz: lot.store.z, u: storeGateU(lot.store), store: lot.store };
      else if (p.goal?.kind === 'car') p.goal = this.newGoalFor(p, 'car');
    } else {
      const doors = doorsOf(p.bx, p.bz);
      if (!doors.length) return;
      const d = doors[Math.floor(Math.random() * doors.length)];
      u = ringUFacing(d);
      const rp = ringPos(p.bx, p.bz, u);
      pts = [{ x: d.x - d.nx * 0.6, z: d.z - d.nz * 0.6 }, { x: d.x + d.nx * 0.35, z: d.z + d.nz * 0.35 }, { x: rp.x, z: rp.z }];
    }
    p.walk = { run: startRun(pts), then: { kind: 'ring', bx: p.bx, bz: p.bz, u } };
    p.x = pts[0].x;
    p.z = pts[0].z;
    p.heading = Math.atan2(pts[1].x - pts[0].x, pts[1].z - pts[0].z);
    this.brain.cameOut++;
  }

  /** A car of the street just parked in a TENZA car park: its driver gets out (most often off to the store next door). */
  driverOut(lot: TenzaLotDef, bay: number) {
    if (this.shared !== 'local' || this.peds.length >= MAX) return;
    const id = this.nextId++;
    const persona = personaOf(id);
    const pts = walkToCar(bay).reverse().map((q) => lotToWorld(lot, q.x, q.z));
    const p: Ped = {
      id, colorIdx: Math.floor(Math.random() * PALETTE.length), kind: 'walker', bx: lot.x, bz: lot.z, u: lotGateU(lot), dirU: Math.random() < 0.5 ? 1 : -1, crossing: null,
      axis: 'x', dir: 1, road: 0, s: 0, speed: (1.12 + Math.random() * 0.3) * persona.pace,
      x: pts[0].x, y: SIDEWALK_HEIGHT, z: pts[0].z, heading: Math.atan2(pts[1].x - pts[0].x, pts[1].z - pts[0].z), phase: Math.random() * 10, stumble: 0,
      color: new THREE.Color(), avoid: 0, ...this.noBoard(), persona,
    };
    p.color.set(PALETTE[p.colorIdx]);
    p.goal = Math.random() < 0.7 ? { kind: 'store', bx: lot.store.x, bz: lot.store.z, u: storeGateU(lot.store), store: lot.store } : this.newGoalFor(p, 'car');
    p.walk = { run: startRun(pts), then: { kind: 'ring', bx: lot.x, bz: lot.z, u: lotGateU(lot) } };
    this.peds.push(p);
    this.brain.cameOut++;
  }

  /** The night (0 … 1): more people go home, fewer to work or the park. */
  setNight(n: number) {
    this.night = n;
  }

  /** Language of the label over the nearest passer-by. */
  setLanguage(lang: SupportedLanguage) {
    if (lang === this.lang) return;
    this.lang = lang;
    this.focusKey = '';
  }

  /** Nearby vehicles (riders follow them and give way at STOP signs). */
  setVehicleSource(fn: () => MovingThing[]) {
    this.vehicleSource = fn;
  }

  /** TENZA PILOT for the hoverboarders near the player (quality: how many). */
  readonly pilots = new NpcPilots<Ped>();
  private pilotReady = (p: Ped) => !p.gone && p.kind === 'hoverboarder' && !p.hw && !p.ramp && !p.walk && !p.stay && !p.shift && p.stumble <= 0 && Math.abs(p.yieldOff ?? 0) < 0.05 && (p.jamT ?? 0) < 2.5
    // (going to a post or a wash, near the edge of the city: their own ways)
    && p.ride?.kind !== 'charge' && p.ride?.kind !== 'wash' && p.rampPlan === undefined && (p.s * p.dir < CITY_HALF - 60 || Boolean(p.turn));
  private runPilots(dt: number) {
    this.pilots.onRelease ??= (p, r) => {
      // Back on their line little by little (collideThings lets the offset go)
      const b = r.body, bend = p.turn ? turnPoint(p.turn, p.tu) : null, at = bend ?? lanePos(p, p.s);
      p.offX = b.x - at.x;
      p.offZ = b.z - at.z;
      p.atX = p.atZ = undefined;
      const h = bend ? Math.atan2(bend.tx, bend.tz) : p.axis === 'x' ? (p.dir > 0 ? Math.PI / 2 : -Math.PI / 2) : p.dir > 0 ? 0 : Math.PI;
      p.slipH = Math.atan2(Math.sin(b.heading - h), Math.cos(b.heading - h));
      p.lean = undefined;
    };
    this.pilots.update(dt, this.scenery, () => {
      const out: { p: Ped; d: number }[] = [];
      for (const p of this.peds) {
        if (p.kind !== 'hoverboarder' || p.yde) continue;
        const d = Math.hypot(p.x - this.viewX, p.z - this.viewZ);
        if (d < NPC_PILOT_NEAR + 25) out.push({ p, d });
      }
      return out;
      // (not in a turn, right by a vehicle, nor too fast for the line ahead)
    }, this.pilotReady, (p) => !p.turn && (p.holdD ?? Infinity) > 1.5 + (p.v * p.v) / 5 && !this.vehiclesNow().some((c) => Math.hypot(c.x - p.x, c.z - p.z) < 9));
  }
  /** What a rider with the model sees moving round them. */
  private moversFor(p: Ped, player: Player): Mover[] {
    const out: Mover[] = [];
    const fx = Math.sin(p.heading), fz = Math.cos(p.heading), near = (x: number, z: number) => Math.abs(x - p.x) < 70 && Math.abs(z - p.z) < 70;
    for (const c of this.vehiclesNow()) if (near(c.x, c.z)) out.push({ x: c.x, z: c.z, heading: c.heading, speed: c.speed, hl: CAR_HL, hw: CAR_HW });
    for (const o of this.peds) {
      if (o === p || !near(o.x, o.z)) continue;
      if (onFoot(o)) {
        // (those on the pavement are not in the way)
        if (o.crossing) out.push({ x: o.x, z: o.z, heading: o.heading, speed: o.stumble > 0 ? 0 : o.speed, hl: 0.35, hw: 0.35 });
        continue;
      }
      if (o.stay || o.offBoard) continue;
      // (the other half of a hover lane, the other way: they pass 1.25 m apart)
      const side = Math.abs(-(o.x - p.x) * fz + (o.z - p.z) * fx);
      if (side > 0.9 && Math.sin(o.heading) * fx + Math.cos(o.heading) * fz < -0.8) continue;
      out.push({ x: o.x, z: o.z, heading: o.heading, speed: o.stumble > 0 ? 0 : o.v, hl: 0.45, hw: 0.35 });
    }
    for (const q of [player, ...this.others] as Player[]) if (near(q.x, q.z)) out.push({ x: q.x, z: q.z, heading: q.heading ?? 0, speed: q.speed ?? 0, hl: 0.45, hw: 0.35 });
    return out;
  }

  /** The world's colliders: people go round them, or bump into them. */
  setScenery(world: Scenery) {
    this.scenery = world;
  }

  private vehiclesNow() {
    return (this.vehicleCache ??= this.vehicleSource ? this.vehicleSource() : []);
  }

  update(dt: number, time: number, player: Player) {
    const px = player.x, pz = player.z;
    this.viewX = px;
    this.viewZ = pz;
    this.vehicleCache = null;
    if (this.shared === 'puppet') {
      this.updatePuppets(dt);
      this.render(time);
      this.updateFocus(dt, player);
      this.updateStory(dt, time, player);
      return;
    }
    // Around me and, in a shared world that I host, around the other players
    const centers = [{ x: px, z: pz }, ...this.others];
    this.peds = this.peds.filter((p) => !p.gone && centers.some((c) => Math.hypot(p.x - c.x, p.z - c.z) < 200));
    this.checkWashes(dt, centers);
    let budget = 4;
    for (const c of centers) {
      if (budget <= 0 || this.peds.length >= Math.min(MAX - FAST_RESERVE, this.target * centers.length)) break;
      if (insideYaounde(c.x, c.z)) {
        if (!ydeReady()) continue;
        let near = 0;
        for (const p of this.peds) if (Math.abs(p.x - c.x) < 200 && Math.abs(p.z - c.z) < 200) near++;
        while (budget > 0 && near < this.target) {
          budget--;
          if (!this.spawnYaounde(c.x, c.z, centers)) break;
          near++;
        }
        continue;
      }
      if (insideDakar(c.x, c.z)) {
        if (!this.dakarRoadSource) continue;
        let near = 0;
        for (const p of this.peds) if (Math.abs(p.x - c.x) < 200 && Math.abs(p.z - c.z) < 200) near++;
        while (budget > 0 && near < this.target) {
          budget--;
          if (!this.spawnDakar(c.x, c.z, centers)) break;
          near++;
        }
        continue;
      }
      if (Math.max(Math.abs(c.x), Math.abs(c.z)) >= 640) continue;
      let near = 0;
      for (const p of this.peds) if (Math.abs(p.x - c.x) < 200 && Math.abs(p.z - c.z) < 200) near++;
      while (budget > 0 && near < this.target) {
        budget--;
        if (!this.spawn(c.x, c.z, centers)) break;
        near++;
      }
    }
    // On the highway: a few fast hoverboarders around the players on it or beside it
    for (const c of centers) {
      if (zoneAt(c.x, c.z) !== 'highway' || this.peds.length >= MAX) continue;
      const near = this.peds.filter((p) => p.hw && Math.hypot(p.x - c.x, p.z - c.z) < 200).length;
      if (near < HW_RIDERS && Math.random() < 0.05) this.spawnHighwayRider(c.x, c.z, centers);
    }
    // Near the gate and the interchange: a few of them on their way out from the city, or coming in
    for (const c of centers) {
      const k = rampNear(c.x, c.z, 200);
      if (k < 0 || this.peds.length >= MAX || Math.random() > 0.03) continue;
      if (this.peds.filter((p) => p.ramp?.k === k || p.rampPlan === k).length < RAMP_RIDERS) this.spawnRampRider(k, centers);
    }
    this.travellers(dt, centers);
    this.stepAside();
    this.runPilots(dt);
    for (const p of this.peds) {
      this.step(p, dt, time, player);
      this.collideThings(p, dt);
    }
    this.collideNpcs();
    // gone into a building or a car this frame
    if (this.peds.some((p) => p.gone)) this.peds = this.peds.filter((p) => !p.gone);
    this.render(time);
    this.updateFocus(dt, player);
    this.updateStory(dt, time, player);
  }

  /** A hoverboarder on a board of 75 km/h or more at (x, z) (where it rides is up to the caller). */
  private fastRider(x: number, z: number, heading: number): Ped | null {
    const fast = HOVERBOARD_MODELS.filter((b) => b.maxSpeedKmh >= HIGHWAY_BOARD_KMH && b.category !== 'x');
    if (!fast.length) return null;
    const model = fast[Math.floor(Math.random() * fast.length)];
    const colorIdx = Math.floor(Math.random() * PALETTE.length);
    const style = getBoardBodyStyle(model.id);
    const cruise = Math.max(HIGHWAY_BOARD_KMH / 3.6, riderCruise(model.maxSpeedKmh, 220, 0.3 + Math.random() * 0.7, Math.random()));
    return {
      id: this.nextId++, colorIdx, kind: 'hoverboarder',
      bx: 0, bz: 0, u: 0, dirU: 1, crossing: null, axis: 'x', dir: 1, road: 0, s: 0,
      speed: cruise, x, y: 0, z, heading, phase: Math.random() * 10, stumble: 0, color: new THREE.Color(PALETTE[colorIdx]), avoid: 0,
      boardId: model.id, laneOff: LANE_OUTER_CENTER, onRoad: true, cruise, v: cruise, stopDone: '', stopWait: 0,
      pilot: 'auto', plan: 'straight', planKey: '', planPath: null, turn: null, tu: 0, stumbleMax: 0, seed: Math.random() * 100, yieldKey: '',
      deck: new THREE.Color(style[0]), led: new THREE.Color(model.ledColor), hover: Math.max(0.06, Math.min(0.6, (model.floatingHeightCm ?? 10) / 100)), vmax: model.maxSpeedKmh / 3.6,
    };
  }

  /**
   * A fast hoverboarder on a carriageway near (px, pz): in the left lane from
   * 110 km/h (up to what the board can do, 220 at most), else in the right
   * lane, up to 108 km/h.
   */
  private spawnHighwayRider(px: number, pz: number, centers: { x: number; z: number }[]) {
    const hDir: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
    const hs = getHighwayS(px, pz) + (Math.random() < 0.5 ? 1 : -1) * (70 + Math.random() * 110);
    if (hs < HW_START + 260 || hs > HIGHWAY_LENGTH - 260) return;
    const probe = getHighwayPointAtS(hs, HW_LANE_OFFSETS[1] * hDir);
    if (centers.some((c) => Math.hypot(probe.x - c.x, probe.z - c.z) < 60) || this.peds.some((o) => Math.hypot(o.x - probe.x, o.z - probe.z) < 25)) return;
    const p = this.fastRider(probe.x, probe.z, 0);
    if (!p) return;
    const left = p.cruise * 3.6 >= 112;
    if (!left) p.cruise = p.speed = p.v = Math.min(p.cruise, 108 / 3.6);
    const hLane = HW_LANE_OFFSETS[left ? 0 : 1] * hDir;
    const at = getHighwayPointAtS(hs, hLane);
    p.x = at.x;
    p.z = at.z;
    p.hw = { hs, hLane, hDir };
    p.y = getGroundHeight(at.x, at.z);
    this.peds.push(p);
  }

  /**
   * Near the gate: a fast hoverboarder on the boulevard out to it, set to go on
   * to the highway, or somewhere on the way out or in.
   */
  private spawnRampRider(k: number, centers: { x: number; z: number }[]) {
    const seen = (x: number, z: number) => centers.some((c) => Math.hypot(x - c.x, z - c.z) < 190);
    const free = (x: number, z: number) => !centers.some((c) => Math.hypot(x - c.x, z - c.z) < 45) && !this.peds.some((o) => Math.hypot(o.x - x, o.z - z) < 20);
    if (Math.random() < 0.5) {
      const J = rampJunction(k);
      const axis: 'x' | 'z' = Math.abs(J.nx) > 0.5 ? 'x' : 'z';
      const dir = (axis === 'x' ? J.nx : J.nz) as 1 | -1;
      const road = axis === 'x' ? J.z : J.x;
      const s = (axis === 'x' ? J.x : J.z) - dir * (70 + Math.random() * 130);
      const at = axis === 'x' ? { x: s, z: road + dir * LANE_OUTER_CENTER } : { x: road - dir * LANE_OUTER_CENTER, z: s };
      if (!seen(at.x, at.z) || !free(at.x, at.z)) return;
      const p = this.fastRider(at.x, at.z, axis === 'x' ? (dir > 0 ? Math.PI / 2 : -Math.PI / 2) : dir > 0 ? 0 : Math.PI);
      if (!p) return;
      Object.assign(p, { axis, dir, road, s, rampPlan: k });
      p.cruise = p.v = Math.min(topKmh(p) * 0.7, 48) / 3.6;
      this.peds.push(p);
      return;
    }
    const up = Math.random() < 0.5;
    const pts = up ? rampUpRoute(k).pts : rampDownRoute(k).pts;
    const spots: number[] = [];
    for (let i = 0; i < pts.length; i += 3) if (seen(pts[i].x, pts[i].z) && free(pts[i].x, pts[i].z)) spots.push(i);
    if (!spots.length) return;
    const run = startRun(pts);
    advanceRun(run, runDistTo(run, spots[Math.floor(Math.random() * spots.length)]));
    const q = runPose(run);
    const p = this.fastRider(q.x, q.z, q.heading);
    if (!p) return;
    p.v = up ? RIDER_RAMP_SPEED * 0.9 : RIDER_RAMP_SPEED * 0.8;
    p.ramp = { k, up, run, merge: up ? rampUpRoute(k).merge : 0, curveEnd: up ? pts.length : RIDER_LOOP_END };
    // (its height: followed from the start of the way, which climbs onto the bridge)
    let y = 0;
    for (let i = 0; i <= run.i; i++) y = getGroundHeight(pts[i].x, pts[i].z, y);
    p.y = y;
    this.peds.push(p);
  }

  /** Speed a fast rider can keep: its cruise, behind the cars, riders and players ahead of it. */
  private fastTarget(p: Ped, cruise: number, player: Player): number {
    let target = cruise;
    const fx = Math.sin(p.heading), fz = Math.cos(p.heading);
    const lead = (x: number, z: number, v: number, lat: number) => {
      const dx = x - p.x, dz = z - p.z;
      const ahead = dx * fx + dz * fz;
      if (ahead <= 0 || ahead > 50 || Math.abs(-dx * fz + dz * fx) > lat) return;
      const safe = 5 + p.v * 0.9;
      if (ahead < safe) target = Math.min(target, Math.max(0, v * 0.9 - (safe - ahead) * 1.2));
    };
    for (const c of this.vehiclesNow()) lead(c.x, c.z, c.speed * Math.max(0, Math.cos(c.heading - p.heading)), 1.9);
    for (const o of this.peds) if (o !== p && (o.hw || o.ramp)) lead(o.x, o.z, o.v, 1.2);
    for (const o of [player, ...this.others]) lead(o.x, o.z, Math.max(0, o.speed ?? 0), 1.3);
    return target;
  }

  /** Nothing coming in the right lane of the carriageway to where the slip road merges into it. */
  private riderMergeClear(p: Ped, k: number, player: Player): boolean {
    const end = rampUpRoute(k).pts.at(-1)!;
    const coming = (x: number, z: number, heading: number) => {
      const fx = Math.sin(heading), fz = Math.cos(heading);
      const dx = end.x - x, dz = end.z - z;
      const ahead = dx * fx + dz * fz;
      return ahead > -6 && ahead < 110 && Math.abs(-dx * fz + dz * fx) < 4;
    };
    for (const c of this.vehiclesNow()) if (coming(c.x, c.z, c.heading)) return false;
    for (const o of this.peds) if (o !== p && o.hw && coming(o.x, o.z, o.heading)) return false;
    if (player.heading !== undefined && coming(player.x, player.z, player.heading)) return false;
    return Math.hypot(player.x - end.x, player.z - end.z) > 12;
  }

  /** Out from the gate's junction to the highway (from where the rider is). */
  private riderRampUp(p: Ped, k: number) {
    const r = rampUpRoute(k);
    p.ramp = { k, up: true, run: startRun([{ x: p.x, z: p.z }, ...r.pts]), merge: r.merge + 1, curveEnd: r.pts.length };
    p.rampPlan = undefined;
    p.turn = null;
    p.planPath = null;
    this.rampCount.fromCity++;
  }

  /** A fast rider on the highway, or between it and the city (or on its way into Les Érables). */
  private stepFast(p: Ped, dt: number, player: Player) {
    if (p.stumble > 0) p.stumble -= dt;
    if (p.ramp) {
      const R = p.ramp;
      let target = this.fastTarget(p, R.up ? RIDER_RAMP_SPEED : RIDER_RAMP_SPEED * 0.85, player);
      if (R.up) {
        const toMerge = runDistTo(R.run, R.merge);
        if (toMerge > 0 && toMerge < 70 && !this.riderMergeClear(p, R.k, player)) target = Math.min(target, Math.max(0, (toMerge - 3) * 0.45));
      } else {
        if (R.run.i < R.curveEnd) target = Math.min(target, R.k === HOME_RUN ? 8 : 12);
        target = Math.min(target, 5 + runLeft(R.run) * 0.12);
      }
      // (knocked down: slides to a stop)
      if (p.stumble > 0 && p.stumbleMax > 2) target = 0;
      p.v += (target - p.v) * Math.min(1, dt * (p.stumble > 0 ? 3 : 1.8));
      const done = advanceRun(R.run, Math.max(0, p.v) * dt);
      const q = runPose(R.run);
      p.x = q.x;
      p.z = q.z;
      p.heading = q.heading;
      p.y = getGroundHeight(q.x, q.z, p.y);
      p.phase += dt * p.v * PHASE_PER_M;
      if (!done) return;
      p.ramp = undefined;
      if (R.k === HOME_RUN) {
        // home, in Les Érables
        p.gone = true;
        return;
      }
      if (R.up) {
        const r = rampUpRoute(R.k);
        p.hw = { hs: r.s, hLane: r.hLane, hDir: r.hDir, exitSeen: R.k };
        // (coming up the slip road: the right lane, up to 108 km/h)
        p.cruise = Math.max(HIGHWAY_BOARD_KMH / 3.6, riderCruise(topKmh(p), 108, 0.3 + Math.random() * 0.7, Math.random()));
        this.rampCount.up++;
      } else {
        // back in the city, on the road towards the junction
        const d = rampDownRoute(R.k);
        p.axis = d.axis;
        p.dir = d.dir;
        p.road = d.road;
        p.laneOff = d.lane;
        p.onRoad = true;
        p.s = d.s;
        p.planKey = '';
        p.plan = 'straight';
        p.stopDone = '';
        p.cruise = Math.min(topKmh(p) * 0.7, 48) / 3.6;
        this.rampCount.toCity++;
      }
      return;
    }
    const h = p.hw!;
    this.shiftLane(p, dt, LANE_SLIDE * 1.4);
    let target = this.fastTarget(p, this.hurried(p, dt), player);
    // Carriageway to the city: some leave it at the interchange (slowing down for the loop), the others go on into the tunnel
    if (h.hDir === -1) {
      const d = h.hs - (RAMP_GAP_S[0] + 30);
      // (only from the right lane: the left lane's riders go on into the tunnel)
      if (d >= 0 && d < 260 && h.exitSeen !== 0 && Math.abs(h.hLane) > HW_LANE_OFFSETS[0] + 1) {
        h.exitSeen = 0;
        h.exitPlan = Math.random() < RIDER_EXIT ? 0 : undefined;
      }
      if (h.exitPlan !== undefined) {
        if (d < 0) h.exitPlan = undefined;
        else if (d < Math.max(1, p.v * 0.05)) {
          const r = rampDownRoute(0);
          p.ramp = { k: 0, up: false, run: startRun(r.pts), merge: 0, curveEnd: RIDER_LOOP_END };
          p.hw = undefined;
          this.rampCount.down++;
          return;
        } else target = Math.min(target, 13 + d * 0.12);
      }
      // (the north end of the A1 Nord: slowing down for the road on to the district)
      if (h.hs < HW_START + 300) target = Math.min(target, 15 + Math.max(0, h.hs - HW_START - 60) * 0.05);
    } else if (h.hs > HIGHWAY_LENGTH - 300) target = Math.min(target, 15 + Math.max(0, HIGHWAY_LENGTH - 60 - h.hs) * 0.05);
    // (knocked down: slides to a stop)
    if (p.stumble > 0 && p.stumbleMax > 2) target = 0;
    p.v += (target - p.v) * Math.min(1, dt * (p.stumble > 0 ? 3 : 1.5));
    h.hs += h.hDir * p.v * dt;
    if (h.hDir < 0 && h.hs <= HW_START) {
      // the north end: on to the residential district, and home in one of its streets
      p.hw = undefined;
      p.ramp = { k: HOME_RUN, up: false, run: startRun(homeRun(`B:${HW_START}`)), merge: 0, curveEnd: Infinity };
      return;
    }
    if (h.hDir > 0 && h.hs >= HIGHWAY_LENGTH) {
      // the end of the highway: down the road to Les Érables, and home in one of its streets
      p.hw = undefined;
      p.ramp = { k: HOME_RUN, up: false, run: startRun(homeRun(`A:${HIGHWAY_LENGTH}`)), merge: 0, curveEnd: Infinity };
      return;
    }
    const a = getHighwayPointAtS(h.hs, hwLaneAt(h.hs, h.hLane + (p.shift ?? 0))), b = getHighwayPointAtS(h.hs + h.hDir * 1.5, hwLaneAt(h.hs + h.hDir * 1.5, h.hLane + (p.shift ?? 0)));
    p.x = a.x;
    p.z = a.z;
    p.heading = Math.atan2(b.x - a.x, b.z - a.z);
    p.y = getGroundHeight(a.x, a.z, p.y);
    p.phase += dt * p.v * PHASE_PER_M;
  }

  /** The person right in front of an NPC (me, or another player of a shared world). */
  private blockerAhead(p: Ped, player: Player): { lateral: number } | null {
    const fx = Math.sin(p.heading), fz = Math.cos(p.heading);
    for (const o of [player, ...this.others]) {
      const dx = o.x - p.x, dz = o.z - p.z;
      const ahead = dx * fx + dz * fz;
      const lateral = -dx * fz + dz * fx;
      if (ahead > 0 && ahead < 3.5 && Math.abs(lateral) < 1.2) return { lateral };
    }
    return null;
  }

  private step(p: Ped, dt: number, time: number, player: Player) {
    if (p.trip) {
      this.stepTrip(p, dt, player);
      return;
    }
    if (p.yde) {
      this.stepYaounde(p, dt, player);
      return;
    }
    if (p.dakar) {
      this.stepDakar(p, dt, player);
      return;
    }
    if (p.hw || p.ramp) {
      this.stepFast(p, dt, player);
      return;
    }
    const rider = p.kind === 'cyclist' || p.kind === 'hoverboarder';
    if (p.stumble > 0) {
      p.stumble -= dt;
      // A rider who fell slides to a stop, then gets back up and rides on
      if (rider && p.v > 0 && !p.walk && !p.stay) {
        p.v = Math.max(0, p.v - 8 * dt);
        this.moveRider(p, dt, time, player);
      }
      return;
    }
    // Step aside / wait if a player is right in front.
    const blocker = this.blockerAhead(p, player);
    let speed = p.speed;
    // A horn heard: where it came from, across (+ = on the right) and along the way
    const heard = (p.heard ?? 0) > 0 && p.heardX !== undefined;
    let hornLat = 0, hornAhead = 0;
    if (heard) {
      p.heard! -= dt;
      const fx = Math.sin(p.heading), fz = Math.cos(p.heading);
      const dx = p.heardX! - p.x, dz = p.heardZ! - p.z;
      hornLat = -dx * fz + dz * fx;
      hornAhead = dx * fx + dz * fz;
    }
    if (blocker) {
      const lateral = blocker.lateral;
      speed *= 0.2;
      p.avoid = Math.max(-0.9, Math.min(0.9, p.avoid - Math.sign(lateral || 1) * dt * 2));
    } else if (heard && (p.kind === 'walker' || p.kind === 'jogger')) {
      // Startled: a quicker step, aside, away from the horn
      speed *= 1.25;
      p.avoid = Math.max(-0.9, Math.min(0.9, p.avoid - Math.sign(hornLat || 1) * dt * 2.5));
    } else if (p.passSide) {
      // Someone in the way: past them, a little aside
      p.avoid = Math.max(-0.9, Math.min(0.9, p.avoid + p.passSide * dt * 1.6));
    } else if (Math.hypot(player.x - p.x, player.z - p.z) > 1.7) {
      // (still beside them: not back on their way yet)
      p.avoid *= Math.exp(-dt * 1.5);
    }
    if (p.kind === 'cyclist' || p.kind === 'hoverboarder') {
      // Riders the horn comes up behind keep to the right of their lane for a moment
      const want = heard && hornAhead < 0 && p.hurryT === undefined && !p.shift ? 0.7 : 0;
      p.yieldOff = (p.yieldOff ?? 0) + Math.max(-dt * 1.2, Math.min(dt * 1.2, want - (p.yieldOff ?? 0)));
    }
    if (p.kind === 'walker' || p.kind === 'jogger') {
      this.stepWalker(p, dt, time, speed);
    } else if (p.walk || p.stay) {
      this.stepRiderAside(p, dt, time, player);
    } else {
      if (!p.turn) this.planJunction(p);
      const yieldK = (p.heard ?? 0) > 0 && (p.yieldOff ?? 0) > 0.05 ? 0.8 : 1;
      this.shiftLane(p, dt, LANE_SLIDE);
      const want = this.riderTarget(p, dt, time, player) * yieldK, ai = this.pilots.rides.get(p);
      if (ai) {
        // The model rides (NpcPilots): the board moves by the game's physics, their rules follow it along the street
        const ev = ai.step(p, dt, this.pilots.clock(), {
          target: want, stop: (p.holdD ?? Infinity) < Infinity ? p.holdD! : null, turnSpeed: TURN_SPEED[(p.turn ?? p.planPath)?.kind ?? 'left'] * (p.pilot === 'manual' ? 1.15 : 1),
          hurry: p.hurryT !== undefined && p.hurryT < HURRY_SEC ? HURRY_KMH / 3.6 : 0,
        }, this.moversFor(p, player));
        const b = ai.body;
        this.moveRider(p, dt, time, player);
        if (!p.turn && !p.walk && !p.ramp) p.s = p.axis === 'x' ? b.x : b.z;
        p.x = b.x;
        p.z = b.z;
        p.heading = b.heading;
        p.lean = b.roll;
        if (ev.impactSpeed > 1.5) {
          this.bumpStats.byThings++;
          this.pilots.hit(p, 'things');
          const c = b.lastContacts[0];
          this.knock(p, c?.nx ?? 0, c?.nz ?? 0, ev.impactSpeed, NPC_BUMP_FALL);
        }
      } else {
        p.v += (want - p.v) * Math.min(1, dt * 2.2);
        this.moveRider(p, dt, time, player);
        if (p.slipH) {
          p.heading += p.slipH;
          p.slipH = Math.abs(p.slipH) < 0.005 ? undefined : p.slipH * Math.exp(-dt * 4);
        }
      }
      p.phase += dt * p.v * 3.2;
      // the battery goes down as they ride (1 % every 250 m)
      if (p.battery !== undefined) p.battery = Math.max(0, p.battery - (p.v * dt) / 25000);
      // Riding by themselves (no autopilot), hoverboarders sometimes lose their
      // balance, more often in the turns.
      if (p.kind === 'hoverboarder' && p.pilot === 'manual' && p.v > 1 && !p.walk && Math.random() < 0.004 * (0.5 + p.v / 8) * (p.turn ? 4 : 1) * dt) this.fall(p);
    }
  }

  private stepDakar(p: Ped, dt: number, player: Player) {
    const dakar = p.dakar!;
    const rider = p.kind === 'cyclist' || p.kind === 'hoverboarder';
    if (p.stumble > 0) {
      p.stumble = Math.max(0, p.stumble - dt);
      if (rider) p.v = Math.max(0, p.v - 8 * dt);
      return;
    }
    if (rider) p.v = Math.min(p.cruise, p.v + 2.5 * dt);
    const tx = dakar.dir > 0 ? dakar.bx : dakar.ax, tz = dakar.dir > 0 ? dakar.bz : dakar.az;
    const dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz);
    const blocked = !rider && this.blockerAhead(p, player);
    const speed = rider ? p.v : p.speed;
    const go = Math.min(d, speed * (blocked ? 0.35 : 1) * dt);
    const heading = Math.atan2(dx, dz);
    p.x += Math.sin(heading) * go;
    p.z += Math.cos(heading) * go;
    p.heading = turnToward(p.heading, heading, dt * (rider ? 3 : 5));
    p.y = dakarGroundHeight(p.x, p.z) + 0.05 + (p.kind === 'hoverboarder' ? riderHover(p) : 0);
    p.phase += go * PHASE_PER_M;
    if (d < 0.6) dakar.dir = dakar.dir === 1 ? -1 : 1;
  }

  // ---------------------------------------------------------------------------
  // Walkers: on their way (NpcBrain), block by block, into doors, stores, car parks
  // ---------------------------------------------------------------------------
  private stepWalker(p: Ped, dt: number, time: number, speed: number) {
    const P = (p.persona ??= personaOf(p.id));
    if (p.stay) {
      this.standStill(p, dt, time);
      return;
    }
    const step = speed * dt;
    p.phase += step * PHASE_PER_M;
    if (p.walk) {
      const done = advanceRun(p.walk.run, step);
      const q = runPose(p.walk.run);
      p.x = q.x;
      p.z = q.z;
      p.y = SIDEWALK_HEIGHT;
      p.heading = turnToward(p.heading, q.heading, dt * 7);
      if (done) this.walkDone(p);
      return;
    }
    if (p.crossing) {
      // (crossing the street, the slow ones hurry a little)
      const c = p.crossing;
      c.t += (step * Math.max(1, CROSS_SPEED / Math.max(0.1, p.speed))) / c.len;
      const t = Math.min(1, c.t);
      p.x = c.fx + (c.tx - c.fx) * t;
      p.z = c.fz + (c.tz - c.fz) * t;
      // (aside from someone coming the other way: + = their right)
      const side = (p.avoid * Math.min(1, 5 * t, 5 * (1 - t))) / Math.max(0.1, c.len);
      p.x -= (c.tz - c.fz) * side;
      p.z += (c.tx - c.fx) * side;
      p.y = t > 0.08 && t < 0.92 ? 0 : SIDEWALK_HEIGHT;
      p.heading = turnToward(p.heading, Math.atan2(c.tx - c.fx, c.tz - c.fz), dt * 7);
      if (t >= 1) {
        p.bx = c.nbx;
        p.bz = c.nbz;
        p.u = c.nu;
        p.crossing = null;
        p.route = undefined;
        // Already at a corner: is there a street to cross right here on the way?
        const g = p.goal;
        const corner = CORNER_U.indexOf(c.nu);
        if (g && corner >= 0 && !sameBlock(p.bx, p.bz, g.bx, g.bz)) {
          const first: 'x' | 'z' = P.axisBias >= 0.5 ? 'x' : 'z';
          for (const along of [first, first === 'x' ? 'z' : 'x'] as const) {
            if (!crossingHelps(p.bx, p.bz, corner, along, g.bx, g.bz)) continue;
            p.route = { corner, along };
            this.atCorner(p, time);
            break;
          }
        }
      }
      return;
    }
    // On the pavement ring of their block: round to the corner they cross at, or to where they are going
    if (!p.goal) p.goal = this.newGoalFor(p);
    const g = p.goal;
    const here = sameBlock(p.bx, p.bz, g.bx, g.bz);
    let target: number | null = null;
    if (here) {
      if (g.u !== undefined) target = g.u;
      else {
        // a park, a stroll, a run: round the block a while, then somewhere else
        p.lapLeft = (p.lapLeft ?? g.laps ?? 0) - step;
        if (p.lapLeft <= 0) p.goal = this.newGoalFor(p);
      }
    } else {
      if (!p.route) {
        const salt = hash01(p.id, 900 + Math.round(p.bx / BLOCK_SIZE) * 41 + Math.round(p.bz / BLOCK_SIZE));
        p.route = planCrossing(p.bx, p.bz, g.bx, g.bz, p.u, P, salt) ?? undefined;
      }
      if (p.route) target = CORNER_U[p.route.corner];
    }
    if (target !== null) {
      const best = ringDirTo(p.u, target, P.keep);
      if (best.dir !== p.dirU && ringGap(p.u, target, p.dirU) > best.dist + 3) p.dirU = best.dir;
      if (ringGap(p.u, target, p.dirU) <= step + 1e-6) {
        p.u = target;
        this.placeOnRing(p, dt);
        if (here) this.arrive(p);
        else this.atCorner(p, time);
        return;
      }
    }
    p.u = wrapU(p.u + p.dirU * step);
    this.placeOnRing(p, dt);
  }

  /** On the ring at p.u, a little to their right (their habit) and aside from people in the way. */
  private placeOnRing(p: Ped, dt: number) {
    const rp = ringPos(p.bx, p.bz, p.u);
    const off = (p.avoid + (p.persona?.keep ?? 0)) * p.dirU;
    const nx = -Math.cos(rp.heading), nz = Math.sin(rp.heading); // right side of the path (growing u)
    p.x = rp.x + nx * off;
    p.z = rp.z + nz * off;
    p.y = SIDEWALK_HEIGHT;
    p.heading = turnToward(p.heading, p.dirU > 0 ? rp.heading : rp.heading + Math.PI, dt * 8);
  }

  /** Can they cross from this corner along x / z now: inside the city, the cross traffic red long enough. */
  private crossOpen(bx: number, bz: number, corner: number, along: 'x' | 'z', time: number, speed: number): boolean {
    const n = crossTo(bx, bz, corner, along);
    if (Math.abs(n.bx) > CITY_HALF || Math.abs(n.bz) > CITY_HALF) return false;
    const j = crossJunction(bx, bz, corner, along);
    // A junction flashing amber (no lights): across when nothing comes on that road
    if (isFlashing(j.ix, j.iz)) return this.roadClear(j.ix, j.iz, j.traffic);
    // The green man (shown while the cross traffic has red long enough for them to reach the far kerb)
    void speed;
    return pedSignal(j.ix, j.iz, j.traffic, time, PED_CLEARANCE) === 'walk';
  }

  /** Nothing on (or coming within ~5 s along) the road carrying `traffic` at junction (ix, iz). */
  private roadClear(ix: number, iz: number, traffic: 'ns' | 'ew'): boolean {
    for (const c of this.vehiclesNow()) {
      const dx = c.x - ix, dz = c.z - iz;
      const along = traffic === 'ns' ? dz : dx, lat = traffic === 'ns' ? dx : dz;
      if (Math.abs(lat) > ROAD_HALF + 2) continue;
      if (Math.abs(along) < ROAD_HALF + 3) return false;
      const toward = traffic === 'ns' ? -Math.sign(dz) * Math.cos(c.heading) : -Math.sign(dx) * Math.sin(c.heading);
      if (toward > 0.3 && Math.abs(along) < ROAD_HALF + 3 + Math.max(8, c.speed * 5)) return false;
    }
    return true;
  }

  /** People on the street crossings now, by junction and by the traffic whose road they cross (the light controllers wait for them). */
  crossingWalkers(): Map<string, { ns: number; ew: number }> {
    const out = new Map<string, { ns: number; ew: number }>();
    for (const p of this.peds) {
      const c = p.crossing;
      if (!c) continue;
      const alongX = Math.abs(c.tx - c.fx) > Math.abs(c.tz - c.fz);
      // (the junction next to the crossing: on the road crossed, at the end of the block)
      const jx = alongX ? Math.round((c.fx + c.tx) / 2 / BLOCK_SIZE) * BLOCK_SIZE : Math.round(c.fx / BLOCK_SIZE) * BLOCK_SIZE;
      const jz = alongX ? Math.round(c.fz / BLOCK_SIZE) * BLOCK_SIZE : Math.round((c.fz + c.tz) / 2 / BLOCK_SIZE) * BLOCK_SIZE;
      const k = `${jx},${jz}`;
      const e = out.get(k) ?? { ns: 0, ew: 0 };
      // walking along x crosses the north-south road (its traffic: 'ns')
      if (alongX) e.ns++;
      else e.ew++;
      out.set(k, e);
    }
    return out;
  }

  /**
   * The street to cross now at their corner, if any: the planned one, or the
   * other one when it also brings them nearer (whichever light turns first);
   * past their patience, some take any green they get (a detour).
   */
  private crossNow(p: Ped, time: number, waited: number): 'x' | 'z' | null {
    const r = p.route;
    if (!r) return null;
    const P = (p.persona ??= personaOf(p.id));
    if (this.crossOpen(p.bx, p.bz, r.corner, r.along, time, p.speed)) return r.along;
    const other: 'x' | 'z' = r.along === 'x' ? 'z' : 'x';
    const g = p.goal;
    const helps = Boolean(g) && crossingHelps(p.bx, p.bz, r.corner, other, g!.bx, g!.bz);
    const open = this.crossOpen(p.bx, p.bz, r.corner, other, time, p.speed);
    if (helps && open) return other;
    if (waited > P.patience && open && hash01(p.id, 70 + Math.floor(waited / 4)) < 0.2 + P.wander) {
      this.brain.detours++;
      return other;
    }
    return null;
  }

  /** At the corner where they cross: off they go, or they wait for the light (facing the street). */
  private atCorner(p: Ped, time: number) {
    const r = p.route;
    if (!r) return;
    const along = this.crossNow(p, time, 0);
    if (along) {
      this.startCross(p, r.corner, along);
      return;
    }
    const [sx, sz] = CORNER_SIGNS[r.corner];
    p.stay = { kind: 'light', t: 0, dur: Infinity, heading: r.along === 'x' ? Math.atan2(sx, 0) : Math.atan2(0, sz) };
    this.brain.waitedLight++;
  }

  /** Crossing from a ring corner to the facing corner of the neighbouring block. */
  private startCross(p: Ped, corner: number, along: 'x' | 'z') {
    const [sx, sz] = CORNER_SIGNS[corner];
    const n = crossTo(p.bx, p.bz, corner, along);
    const fx = p.bx + sx * RING, fz = p.bz + sz * RING;
    const tx = along === 'x' ? n.bx - sx * RING : fx;
    const tz = along === 'x' ? fz : n.bz - sz * RING;
    p.crossing = { fx, fz, tx, tz, t: 0, len: Math.hypot(tx - fx, tz - fz), nbx: n.bx, nbz: n.bz, nu: CORNER_U[n.corner] };
    p.stay = undefined;
    p.route = undefined;
  }

  /** Standing a moment (red light, the boards in a store, at their car, charging), then what comes next. */
  private standStill(p: Ped, dt: number, time: number) {
    const st = p.stay!;
    st.t += dt;
    p.heading = turnToward(p.heading, st.heading, dt * 5);
    if (st.kind === 'light') {
      const along = this.crossNow(p, time, st.t);
      if (along && p.route) this.startCross(p, p.route.corner, along);
      else if (!p.route || st.t > 90) {
        p.stay = undefined;
        p.route = undefined;
      }
      return;
    }
    if (st.t < st.dur) return;
    p.stay = undefined;
    if (st.then) this.doThen(p, st.then);
  }

  /** At the place they were going to on this block: in through its door, into the store, to their car. */
  private arrive(p: Ped) {
    const g = p.goal!;
    if ((g.kind === 'home' || g.kind === 'work') && g.door) {
      const d = g.door;
      const pts = [{ x: p.x, z: p.z }, { x: d.x + d.nx * 0.35, z: d.z + d.nz * 0.35 }, { x: d.x - d.nx * 0.6, z: d.z - d.nz * 0.6 }];
      p.walk = { run: startRun(pts), then: { kind: 'vanish' } };
      return;
    }
    if (g.kind === 'store' && g.store) {
      const st = g.store;
      const spot = browseSpot(Math.random);
      const inside = [{ x: 0, z: RING }, { x: 0, z: 11.2 }, { x: 0, z: STORE_FRONT + 0.4 }, ...spot.pts];
      const w = (q: { x: number; z: number }) => toWorld(st, q.x, q.z);
      p.walk = {
        run: startRun([{ x: p.x, z: p.z }, ...inside.map(w)]),
        then: { kind: 'browse', heading: toWorldHeading(st, spot.heading), pts: [...inside].reverse().map(w), next: { kind: 'ring', bx: st.x, bz: st.z, u: storeGateU(st) } },
      };
      return;
    }
    if (g.kind === 'car' && g.lot && g.carBay !== undefined) {
      const lot = g.lot, bay = g.carBay;
      const pts = walkToCar(bay).map((q) => lotToWorld(lot, q.x, q.z));
      const car = carBayPose(lot, bay);
      const end = pts[pts.length - 1];
      p.walk = { run: startRun([{ x: p.x, z: p.z }, ...pts]), then: { kind: 'car', lot, bay, heading: Math.atan2(car.x - end.x, car.z - end.z) } };
      return;
    }
    p.goal = this.newGoalFor(p);
  }

  private walkDone(p: Ped) {
    const then = p.walk!.then;
    p.walk = undefined;
    this.doThen(p, then);
  }

  private doThen(p: Ped, then: Then) {
    switch (then.kind) {
      case 'vanish':
        p.gone = true;
        if (p.goal?.kind !== 'car') this.brain.entered++;
        return;
      case 'ring': {
        p.bx = then.bx!;
        p.bz = then.bz!;
        p.u = then.u!;
        p.route = undefined;
        // (back out of where they were going: somewhere else now)
        const g = p.goal;
        if (g && g.u !== undefined && sameBlock(g.bx, g.bz, p.bx, p.bz) && Math.min(ringGap(p.u, g.u, 1), ringGap(p.u, g.u, -1)) < 1) p.goal = this.newGoalFor(p, g.kind);
        return;
      }
      case 'browse':
        p.stay = { kind: 'browse', t: 0, dur: 8 + (p.persona?.curiosity ?? 0.5) * 26, heading: then.heading ?? p.heading, then: { kind: 'walk', pts: then.pts, next: then.next } };
        this.brain.browsed++;
        return;
      case 'walk':
        if (p.parkedBoard) {
          // back on their board (beside the post)
          p.x = p.parkedBoard.x;
          p.z = p.parkedBoard.z;
          p.y = p.parkedBoard.y;
          p.heading = p.parkedBoard.heading;
          p.parkedBoard = undefined;
        }
        p.walk = { run: startRun([{ x: p.x, z: p.z }, ...(then.pts ?? [])]), then: then.next ?? { kind: 'ring', bx: p.bx, bz: p.bz, u: p.u } };
        return;
      case 'car': {
        const lot = then.lot!, bay = then.bay!;
        if (this.carQuery && !this.carQuery(lot, bay)) {
          // (no car there any more: back out of the car park, somewhere else)
          p.goal = this.newGoalFor(p, 'car');
          p.walk = { run: startRun([{ x: p.x, z: p.z }, ...walkToCar(bay).reverse().map((q) => lotToWorld(lot, q.x, q.z))]), then: { kind: 'ring', bx: lot.x, bz: lot.z, u: lotGateU(lot) } };
          return;
        }
        // unlocked (it flashes), in they get, and off it drives
        p.stay = { kind: 'car', t: 0, dur: 1.5, heading: then.heading ?? p.heading, then: { kind: 'vanish' } };
        this.onCarUnlock?.(lot, bay);
        this.brain.cars++;
        return;
      }
      case 'charge':
        this.plugIn(p, then.s!);
        return;
      case 'wash': {
        const site = p.ride!.site!, out = riderWashOut(site, p.ride!.bay!), end = out.pts[out.pts.length - 1];
        p.v = 0;
        p.stay = {
          kind: 'wash', t: 0, dur: 7 + (p.persona?.curiosity ?? 0.5) * 7, heading: Math.PI,
          then: { kind: 'walk', pts: out.pts.slice(1), next: { kind: 'lane', s: end.x, lane: { axis: 'x', dir: 1, road: site.z - BLOCK_SIZE / 2 }, hold: out.hold } },
        };
        p.washed = true;
        this.brain.washed++;
        return;
      }
      case 'lane': {
        if (then.lane) Object.assign(p, then.lane);
        p.s = then.s!;
        p.planKey = '';
        p.planPath = null;
        p.turn = null;
        p.plan = 'straight';
        p.stopDone = '';
        p.y = 0;
        p.v = Math.min(p.v, 3);
        if (!then.lane) p.battery = 1;
        const j = nextJunction(p, p.s);
        p.ride = pickRideGoal(j.ix, j.iz, Math.random);
        p.junctions = 0;
        return;
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Riders off the lane: to a kerbside post, charging there, back into the lane
  // ---------------------------------------------------------------------------
  /** Leaving the lane for the pavement beside the post at `S` along the street (the board stops just past it). */
  private pullOver(p: Ped, S: number) {
    const l = { axis: p.axis, dir: p.dir, road: p.road, laneOff: p.laneOff };
    const d = p.dir;
    const ahead = (S - p.s) * d;
    const pts = [lanePos(l, p.s), lanePos(l, S - d * Math.min(4.5, ahead - 1.5), 0.3), lanePos(l, S - d * 1.8, 1.0), lanePos(l, S + d * 0.9, 1.3), lanePos(l, S + d * 1.7, 1.3)];
    p.walk = { run: startRun(pts), then: { kind: 'charge', s: S } };
    p.planPath = null;
    p.planKey = '';
    p.turn = null;
  }

  /** At the post: off the board (left hovering low beside it), plugged in, standing by the post. */
  private plugIn(p: Ped, S: number) {
    const l = { axis: p.axis, dir: p.dir, road: p.road, laneOff: p.laneOff };
    const d = p.dir;
    p.parkedBoard = { x: p.x, z: p.z, y: p.y, heading: p.axis === 'x' ? (d > 0 ? Math.PI / 2 : -Math.PI / 2) : d > 0 ? 0 : Math.PI };
    const stand = lanePos(l, S + d * 0.6, 1.9);
    p.x = stand.x;
    p.z = stand.z;
    p.y = SIDEWALK_HEIGHT;
    p.v = 0;
    const post = p.ride?.post;
    const face = post ? Math.atan2(post.x - p.x, post.z - p.z) : p.heading;
    const back = [lanePos(l, S + d * 5, 0.8), lanePos(l, S + d * 10, 0.15), lanePos(l, S + d * 13, 0)];
    p.stay = { kind: 'charge', t: 0, dur: 10 + (p.persona?.curiosity ?? 0.5) * 22, heading: face, then: { kind: 'walk', pts: back, next: { kind: 'lane', s: S + d * 13 } } };
    this.brain.charged++;
  }

  /** Into the bay of the wash they came for (the board stays under their feet). */
  private turnInToWash(p: Ped) {
    const g = p.ride!;
    p.walk = { run: startRun([{ x: p.x, z: p.z }, ...riderWashIn(g.site!, g.bay!).slice(1)]), then: { kind: 'wash' } };
    p.heldT = 0;
    p.planPath = null;
    p.planKey = '';
    p.turn = null;
  }
  /** Coming up to the wash they are going to: how far the turn into their bay is (a free bay chosen on the way there; none: another day). */
  private washAhead(p: Ped, player: Player): number | null {
    const g = p.ride;
    if (g?.kind !== 'wash' || !g.lane || p.axis !== g.lane.axis || p.dir !== g.lane.dir || Math.abs(p.road - g.lane.road) > 1) return null;
    const site = g.site!, d = (bay: number) => (site.x + riderTurnX(bay) - p.s) * p.dir;
    if (g.bay === undefined) {
      if (d(2) > 30) return null;
      const free = [0, 1, 2].filter((i) => d(i) > 3 && this.bayFree(site.bays[i], player));
      if (!free.length) {
        p.washed = true;
        const j = nextJunction(p, p.s);
        p.ride = pickRideGoal(j.ix, j.iz, Math.random);
        p.junctions = 0;
        return null;
      }
      g.bay = free[Math.floor(Math.random() * free.length)];
    }
    return d(g.bay);
  }
  /** The bays with a car in them, or one on its way (the traffic). */
  private bayQuery: ((bay: string) => boolean) | null = null;
  setBayQuery(fn: (bay: string) => boolean) {
    this.bayQuery = fn;
  }
  private bayFree(b: { id: string; x: number; z: number }, player: Player): boolean {
    return !this.bayTaken(b.id) && !this.bayQuery?.(b.id) && ![player, ...this.others].some((q) => Math.hypot(q.x - b.x, q.z - b.z) < 4);
  }
  /** One of the riders is in this wash bay, or on their way to it. */
  bayTaken(bay: string): boolean {
    return this.peds.some((p) => p.ride?.kind === 'wash' && p.ride.bay !== undefined && p.ride.site!.bays[p.ride.bay].id === bay);
  }
  /** The bays where an NPC washes their board now (shown from the host's game too). */
  washBusy(): Set<string> {
    const out = new Set<string>();
    for (const p of this.peds) {
      if (p.stay?.kind === 'wash') out.add(p.ride!.site!.bays[p.ride!.bay!].id);
      else if (this.shared === 'puppet' && p.kind === 'hoverboarder' && p.v < 0.3) {
        const at = washBayAt(p.x, p.z);
        if (at) out.add(at.st.bays[at.bay].id);
      }
    }
    return out;
  }
  /** Someone or something right in front of a rider at a wash. */
  private wayBlocked(p: Ped, player: Player): boolean {
    const fx = Math.sin(p.heading), fz = Math.cos(p.heading);
    const near = (x: number, z: number, reach: number, lat: number) => {
      const dx = x - p.x, dz = z - p.z, a = dx * fx + dz * fz;
      return a > 0 && a < reach && Math.abs(-dx * fz + dz * fx) < lat;
    };
    return near(player.x, player.z, 2.6, 0.9) || this.others.some((o) => near(o.x, o.z, 2.6, 0.9)) || this.peds.some((o) => o !== p && near(o.x, o.z, 2.2, 0.8)) || this.vehiclesNow().some((c) => near(c.x, c.z, 4.5, 1.8));
  }

  /** Nobody coming along the lane to where a rider rejoins it at `s`. */
  private laneClear(p: LaneLike & { laneOff: number }, s: number): boolean {
    for (const o of this.peds) {
      if (o === p || o.walk || o.stay || (o.kind !== 'cyclist' && o.kind !== 'hoverboarder')) continue;
      if (o.axis !== p.axis || o.dir !== p.dir || Math.abs(o.road - p.road) > 1 || Math.abs(o.laneOff - p.laneOff) > 1) continue;
      const behind = (s - o.s) * p.dir;
      if (behind > -4 && behind < 22) return false;
    }
    return true;
  }

  private stepRiderAside(p: Ped, dt: number, time: number, player: Player) {
    if (p.stay) {
      const st = p.stay;
      if (st.kind === 'charge') {
        p.battery = Math.min(1, (p.battery ?? 0) + (dt * 1.1) / st.dur);
        // done: back on the board once the lane is clear
        if (st.t + dt >= st.dur && st.then?.next?.s !== undefined && !this.laneClear(p, st.then.next.s)) st.t = Math.max(0, st.dur - dt - 0.25);
      }
      this.standStill(p, dt, time);
      return;
    }
    const w = p.walk!;
    const left = runLeft(w.run);
    const washing = w.then.kind === 'wash' || Boolean(w.then.lane);
    let target = w.then.kind === 'lane' ? Math.min(p.cruise, 2 + p.v + dt * 3) : Math.min(p.cruise, 0.6 + left * 0.75);
    if (washing) {
      target = Math.min(target, 3.2);
      const hold = w.then.lane && w.run.i < w.then.hold! ? runDistTo(w.run, w.then.hold!) : Infinity;
      if (hold < 3 && !this.laneClear({ ...w.then.lane!, laneOff: p.laneOff }, w.then.s!)) target = 0;
      // (someone in the way: waits, then past them at a walking pace)
      p.heldT = this.wayBlocked(p, player) ? (p.heldT ?? 0) + dt : 0;
      if (p.heldT > 0) target = p.heldT > 6 ? Math.min(target, 0.8) : 0;
    }
    p.v += (target - p.v) * Math.min(1, dt * 2.5);
    const done = advanceRun(w.run, Math.max(washing ? 0 : 0.3, p.v) * dt);
    const q = runPose(w.run);
    p.x = q.x;
    p.z = q.z;
    p.heading = turnToward(p.heading, q.heading, dt * 4);
    p.y += (getGroundHeight(q.x, q.z) - p.y) * Math.min(1, dt * 8);
    p.phase += dt * p.v * PHASE_PER_M;
    if (done) this.walkDone(p);
  }

  private fall(p: Ped) {
    p.stumble = p.stumbleMax = FALL_TIME;
    // (their own fall: over the front of the board, a bit to a side)
    p.fallYaw = p.heading + (Math.random() - 0.5) * 1.2;
    p.fallBack = false;
    p.fallHard = Math.min(1, 0.3 + p.v / 15);
    this.riderStats.falls++;
  }

  /**
   * Someone ran into `p` (pushed along dx, dz at `closing` m/s): a fall away
   * from the push, on the front or the back, or a stagger if it was soft.
   * Returns true if they fell.
   */
  private knock(p: Ped, dx: number, dz: number, closing: number, fallAt = BUMP_FALL): boolean {
    if (p.stumble > 0 || (p.localStumble ?? 0) > 0 || p.offBoard || p.gone) return false;
    const falls = closing >= fallAt;
    if (!falls && closing < BUMP_STAGGER) return false;
    const t = falls ? FALL_TIME + Math.min(1.2, closing * 0.12) : STAGGER_TIME;
    p.stumble = p.stumbleMax = t;
    if (this.shared === 'puppet') p.localStumble = t; // (shown from the host's game: played here only)
    if (falls) {
      // (riders keep going a little: the push and their own speed)
      const riding = p.kind === 'cyclist' || p.kind === 'hoverboarder';
      const vx = dx * closing + (riding ? Math.sin(p.heading) * p.v * 0.5 : 0);
      const vz = dz * closing + (riding ? Math.cos(p.heading) * p.v * 0.5 : 0);
      const d = fallDirection(p.heading, vx, vz);
      p.fallYaw = d.yaw;
      p.fallBack = d.back;
      p.fallHard = Math.min(1, closing / 8);
    } else this.bumpStats.staggers++;
    return falls;
  }

  /** Calls `f` for every two NPCs in the same or neighbouring cells of `size` m. */
  private eachPair(size: number, f: (a: Ped, b: Ped) => void) {
    const cells = new Map<string, Ped[]>();
    for (const p of this.peds) {
      if (p.gone || p.offBoard) continue;
      const cx = Math.floor(p.x / size), cz = Math.floor(p.z / size);
      // (against those already in the grid: each pair once)
      for (let ox = -1; ox <= 1; ox++) for (let oz = -1; oz <= 1; oz++) {
        const c = cells.get(`${cx + ox},${cz + oz}`);
        if (c) for (const q of c) f(q, p);
      }
      const k = `${cx},${cz}`;
      const c = cells.get(k);
      if (c) c.push(p);
      else cells.set(k, [p]);
    }
  }

  /** People on foot step aside for someone in their way (coming, slower, or on the ground), unless one is looking elsewhere. */
  private stepAside() {
    for (const p of this.peds) p.passSide = 0;
    const see = (p: Ped, o: Ped) => {
      if (!onFoot(p) || p.stay || p.stumble > 0) return;
      const fx = Math.sin(p.heading), fz = Math.cos(p.heading);
      const dx = o.x - p.x, dz = o.z - p.z;
      const ahead = dx * fx + dz * fz;
      if (ahead < -0.2 || ahead > SEE_AHEAD) return;
      const lateral = -dx * fz + dz * fx;
      if (Math.abs(lateral) >= PASS_ROOM) return;
      const [ovx, ovz] = velocityOf(o);
      if (p.speed - (ovx * fx + ovz * fz) < 0.1) return; // (going the same way, as fast)
      // away from them; face to face, each to their right
      p.passSide = Math.abs(lateral) < 0.12 ? 1 : -Math.sign(lateral);
    };
    this.eachPair(SEE_AHEAD, (a, b) => {
      if (onFoot(a) && onFoot(b) && distracted(a, b)) return;
      see(a, b);
      see(b, a);
    });
  }

  /** Honked at from behind, a hoverboarder changes lane (when the one beside is free) or rides a little faster, then eases off. */
  private honkedAt(p: Ped) {
    if (p.hurryT !== undefined || p.shift || p.backIn !== undefined) return;
    if (Math.random() < 0.75 && this.changeLane(p)) {
      p.backIn = LANE_BACK;
      this.hornStats.movedOver++;
      return;
    }
    p.hurryT = 0;
    this.hornStats.hurried++;
  }

  /** The speed they want on a clear way: their own, a little more while they hurry, a little less just after. */
  private hurried(p: Ped, dt: number): number {
    if (p.hurryT === undefined) return p.cruise;
    p.hurryT += dt;
    if (p.hurryT < HURRY_SEC) return Math.max(p.cruise, Math.min(topKmh(p) / 3.6, p.cruise + HURRY_KMH / 3.6));
    if (p.hurryT < HURRY_SEC + EASE_SEC) return p.cruise * 0.8;
    p.hurryT = undefined;
    return p.cruise;
  }

  /** Into the lane beside (road ↔ hover lane; the other lane of the carriageway), if nobody is there. They slide over (shift → 0). */
  private changeLane(p: Ped): boolean {
    const fx = Math.sin(p.heading), fz = Math.cos(p.heading);
    // (`side`: how far to their right the other lane is)
    const free = (side: number, back: number, front: number) => {
      const busy = (x: number, z: number) => {
        const dx = x - p.x, dz = z - p.z, a = dx * fx + dz * fz;
        return a > -back && a < front && Math.abs(-dx * fz + dz * fx - side) < 1.7;
      };
      return !this.vehiclesNow().some((c) => busy(c.x, c.z)) && !this.peds.some((o) => o !== p && busy(o.x, o.z));
    };
    if (p.hw) {
      const h = p.hw, [inner, outer] = HW_LANE_OFFSETS, sign = Math.sign(h.hLane);
      if (h.exitPlan !== undefined) return false;
      const to = Math.abs(h.hLane) > (inner + outer) / 2 ? inner : outer;
      if (!free(to - Math.abs(h.hLane), 30, 25)) return false;
      p.shift = h.hLane - sign * to;
      h.hLane = sign * to;
      return true;
    }
    // in the city: not while turning or close to the junction, nor on the way to a post, a wash or a ramp
    if (p.ramp || p.turn || p.rampPlan !== undefined || p.ride?.kind !== 'ride' || p.laneOff < 0) return false;
    const j = nextJunction(p, p.s);
    if ((j.at - p.s) * p.dir < 20 + p.v * 1.9 || (p.s - (j.at - p.dir * BLOCK_SIZE)) * p.dir < 16) return false;
    const to = p.onRoad ? HOVER_WITH : LANE_OUTER_CENTER;
    if (!free(to - p.laneOff, 14, 9)) return false;
    p.shift = p.laneOff - to;
    p.laneOff = to;
    p.onRoad = !p.onRoad;
    if (p.planPath) p.planPath = turnPath(p, j.ix, j.iz, p.plan as 'left' | 'right');
    return true;
  }

  /** Sliding over into the new lane; later on, back to the one they had. */
  private shiftLane(p: Ped, dt: number, rate: number) {
    if (p.shift) p.shift = Math.abs(p.shift) <= rate * dt ? 0 : p.shift - Math.sign(p.shift) * rate * dt;
    if (p.backIn === undefined) return;
    p.backIn -= dt;
    if (p.backIn <= 0 && !p.shift) p.backIn = this.changeLane(p) ? undefined : p.backIn < -40 ? undefined : p.backIn;
  }

  /**
   * The scenery (trees, poles, benches, walls…) and the cars: people go round
   * what they see in their way; what they do not see, or are pushed into, they
   * bump into (a stagger, or a fall when they are quick).
   */
  private collideThings(p: Ped, dt: number) {
    if (p.bumpWait !== undefined) p.bumpWait = p.bumpWait > dt ? p.bumpWait - dt : undefined;
    // (not moved since: lying there, standing still; going in or out of a door, a car, a post, a bay: their way is made for it)
    if (p.gone || p.offBoard || (p.x === p.atX && p.z === p.atZ)) return;
    if (p.walk) {
      p.offX = p.offZ = 0;
      p.atX = p.atZ = undefined;
      return;
    }
    const R = onFoot(p) ? BODY_R : NPC_RIDE_R;
    const fx = Math.sin(p.heading), fz = Math.cos(p.heading);
    const speed = p.stumble > 0 ? 0 : onFoot(p) ? p.speed : p.v;
    let ox = p.offX ?? 0, oz = p.offZ ?? 0;
    const baseX = p.x, baseZ = p.z;
    // (turning back on the pavement puts them on its other side: they walk over there)
    if (onFoot(p) && p.atX !== undefined) {
      const d = Math.hypot(baseX + ox - p.atX, baseZ + oz - p.atZ!);
      if (d > 0.25 + speed * dt * 2 && d < 3) {
        ox = p.atX - baseX;
        oz = p.atZ! - baseZ;
        if (p.stay) {
          p.offX = ox;
          p.offZ = oz;
          p.x = p.atX;
          p.z = p.atZ!;
        }
      }
    }
    if (p.stay) return;
    // (on the model, the board's own physics meets the scenery)
    const piloted = this.pilots.rides.has(p);
    if (piloted) ox = oz = 0;
    if (this.scenery && !p.hw && !p.ramp && !piloted) {
      // something ahead that they see: aside, round it
      const reach = R + 0.5 + speed * 0.6;
      _at.x = baseX + ox + fx * reach;
      _at.z = baseZ + oz + fz * reach;
      const ax = _at.x, az = _at.z;
      let steering = false;
      if (speed > 0.2 && this.scenery.resolveCircle(_at, R + 0.12, p.y + 0.25, _contacts) && hash01(p.id, Math.round(ax / 4) * 7 + Math.round(az / 4) * 131) >= UNSEEN) {
        const side = -(_at.x - ax) * fz + (_at.z - az) * fx >= -0.02 ? 1 : -1;
        ox -= fz * side * dt * (0.8 + speed * 0.4);
        oz += fx * side * dt * (0.8 + speed * 0.4);
        steering = true;
      }
      _at.x = baseX + ox;
      _at.z = baseZ + oz;
      if (this.scenery.resolveCircle(_at, R, p.y + 0.25, _contacts)) {
        const c = _contacts[0];
        const closing = -(fx * c.nx + fz * c.nz) * speed;
        if (closing > BUMP_STAGGER && p.bumpWait === undefined && !steering) {
          p.bumpWait = 6;
          this.bumpStats.byThings++;
          this.pilots.hit(p, 'things');
          this.knock(p, c.nx, c.nz, closing, NPC_BUMP_FALL);
        }
        ox = _at.x - baseX;
        oz = _at.z - baseZ;
      } else if (!steering) {
        const k = Math.exp(-dt * 1.6);
        ox *= k;
        oz *= k;
      }
      const off = Math.hypot(ox, oz);
      if (off > MAX_OFF) {
        ox *= MAX_OFF / off;
        oz *= MAX_OFF / off;
      } else if (off < 0.005) ox = oz = 0;
    }
    // (pushed over to the other side of a thing: they walk there, no jump)
    if (onFoot(p) && p.atX !== undefined) {
      const mx = baseX + ox - p.atX, mz = baseZ + oz - p.atZ!, d = Math.hypot(mx, mz), most = speed * dt * 2 + 0.12;
      if (d > most && d < 5) {
        ox = p.atX + (mx * most) / d - baseX;
        oz = p.atZ! + (mz * most) / d - baseZ;
      }
    }
    p.offX = ox;
    p.offZ = oz;
    p.x = p.atX = baseX + ox;
    p.z = p.atZ = baseZ + oz;
    if (p.stumble > 0 || p.bumpWait !== undefined) return;
    // The cars and trucks they touch
    for (const c of this.vehiclesNow()) {
      const dx = p.x - c.x, dz = p.z - c.z;
      if (Math.abs(dx) > 3.2 || Math.abs(dz) > 3.2 || this.others.includes(c)) continue;
      const cs = Math.sin(c.heading), cc = Math.cos(c.heading);
      const along = dx * cs + dz * cc, across = -dx * cc + dz * cs;
      const inA = CAR_HL + R * 0.5 - Math.abs(along), inX = CAR_HW + R * 0.5 - Math.abs(across);
      if (inA <= 0 || inX <= 0) continue;
      const s = inA < inX ? Math.sign(along) || 1 : Math.sign(across) || 1;
      const nx = inA < inX ? cs * s : -cc * s, nz = inA < inX ? cc * s : cs * s;
      const closing = -((fx * speed - cs * c.speed) * nx + (fz * speed - cc * c.speed) * nz);
      if (closing < BUMP_STAGGER) continue;
      p.bumpWait = 6;
      this.bumpStats.byCars++;
      this.pilots.hit(p, 'vehicles');
      this.knock(p, nx, nz, closing, NPC_BUMP_FALL);
      break;
    }
  }

  /** NPCs running into each other: hard enough, both fall, away from each other. */
  private collideNpcs() {
    this.eachPair(2, (a, b) => {
      if (a.stumble > 0 || b.stumble > 0 || Math.abs(a.y - b.y) > 1) return;
      const dx = b.x - a.x, dz = b.z - a.z;
      const d = Math.hypot(dx, dz);
      // (boards and bikes are narrow: they pass each other close by in the lane)
      if (d >= Math.min(radiusOf(a), NPC_RIDE_R) + Math.min(radiusOf(b), NPC_RIDE_R) || d < 1e-4) return;
      // Two walkers who saw each other brush past; just up from a bump, they go their ways
      if (a.bumped === b.id || b.bumped === a.id) return;
      if (onFoot(a) && onFoot(b) && !distracted(a, b)) return;
      const nx = dx / d, nz = dz / d;
      const [avx, avz] = velocityOf(a), [bvx, bvz] = velocityOf(b);
      const closing = (avx - bvx) * nx + (avz - bvz) * nz;
      if (closing < BUMP_STAGGER) return;
      a.bumped = b.id;
      b.bumped = a.id;
      for (const [q, k] of [[a, -1], [b, 1]] as const) if (this.knock(q, k * nx, k * nz, closing, NPC_BUMP_FALL)) {
        this.bumpStats.byNpc++;
        this.pilots.hit(q, 'people');
      }
    });
  }

  /**
   * The other players of my world (online): NPCs they run into fall (seen
   * here; in a shared world, the host's game does the same).
   */
  collideOthers(list: { x: number; y: number; z: number; heading: number; speed: number; riding: boolean }[]) {
    for (const o of list) {
      const ovx = Math.sin(o.heading) * o.speed, ovz = Math.cos(o.heading) * o.speed;
      for (const p of this.peds) {
        if (p.stumble > 0 || (p.localStumble ?? 0) > 0) continue;
        if (Math.abs(p.x - o.x) > 2 || Math.abs(p.z - o.z) > 2 || Math.abs(p.y - o.y) > 1.6) continue;
        const dx = p.x - o.x, dz = p.z - o.z;
        const d = Math.hypot(dx, dz);
        const r = (o.riding ? 0.55 : 0.35) + radiusOf(p);
        if (d >= r || d < 1e-4) continue;
        const nx = dx / d, nz = dz / d;
        const [pvx, pvz] = velocityOf(p);
        const closing = (ovx - pvx) * nx + (ovz - pvz) * nz;
        if (this.knock(p, nx, nz, Math.max(0, closing))) this.bumpStats.byOthers++;
      }
    }
  }

  /** Test hook: the nearest hoverboarder riding by itself falls. Returns where. */
  debugFall(x: number, z: number): { x: number; z: number; heading: number } | null {
    let best: Ped | null = null, bestD = Infinity;
    for (const p of this.peds) {
      if (p.kind !== 'hoverboarder' || p.pilot !== 'manual' || p.stumble > 0 || p.v < 0.5) continue;
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    if (!best) return null;
    this.fall(best);
    return { x: best.x, z: best.z, heading: best.heading };
  }

  /** A hoverboarder on the kerb half of the hover lane whose board needs a wash (depends on who they are). */
  private wantsWash(p: Ped): boolean {
    return p.kind === 'hoverboarder' && !p.washed && p.laneOff > 0 && !p.onRoad && hash01(p.id, 911) < DIRTY_BOARDS;
  }
  /** Nobody on their way to the wash near a player: the next one to appear goes there. */
  private washDue = false;
  private washCheck = 0;
  private checkWashes(dt: number, centers: { x: number; z: number }[]) {
    if ((this.washCheck -= dt) > 0) return;
    this.washCheck = 6 + Math.random() * 8;
    this.washDue = CITY_WASH_DRIVES.some((st) => centers.some((c) => Math.hypot(c.x - st.x, c.z - st.z) < 170) && !this.peds.some((p) => p.ride?.site === st));
  }
  /** The wash near them (two riders at a time, at most). */
  private washGoal(p: Ped): RideGoal | null {
    const g = pickWashGoal(p.x, p.z);
    return g && this.peds.filter((o) => o !== p && o.ride?.site === g.site).length < 2 ? g : null;
  }

  /** Way out of the junction ahead, chosen once per junction (straight on more often). */
  private planJunction(p: Ped) {
    const j = nextJunction(p, p.s);
    const key = `${j.ix},${j.iz}`;
    if (p.planKey === key || (j.at - p.s) * p.dir > 45) return;
    p.planKey = key;
    const opts = turnOptions(p, j.ix, j.iz);
    const out = { x: p.axis === 'x' ? p.dir : 0, z: p.axis === 'z' ? p.dir : 0 };
    // On its way to the highway: straight on to the gate
    if (p.rampPlan !== undefined && (opts.includes('straight') || rampFromJunction(j.ix, j.iz, out.x, out.z) === p.rampPlan)) {
      p.plan = 'straight';
      p.planPath = null;
      return;
    }
    // Where they are going: the turn that brings them nearer, their own way (NpcBrain)
    const P = (p.persona ??= personaOf(p.id));
    if (!p.ride || rideGoalReached(p.ride, j.ix, j.iz)) {
      p.ride = pickRideGoal(j.ix, j.iz, Math.random);
      p.junctions = 0;
    }
    p.junctions = (p.junctions ?? 0) + 1;
    // Hoverboarders low on battery go and charge (riding the kerb half of a hover lane: the posts are on the right)
    if (p.kind === 'hoverboarder' && p.ride.kind !== 'charge' && (p.battery ?? 1) < P.chargeAt && p.laneOff > 0 && !p.onRoad) {
      const g = pickChargeGoal(p.x, p.z);
      if (g) {
        p.ride = g;
        p.junctions = 0;
      }
    }
    // ... and those with a dirty board to the nearest wash
    else if (p.ride.kind === 'ride' && this.wantsWash(p)) {
      p.ride = this.washGoal(p) ?? p.ride;
      p.junctions = p.ride.kind === 'wash' ? 0 : p.junctions;
    }
    // (a post they cannot get to after a good ride round: another day)
    if (p.ride.kind !== 'ride' && p.junctions > 16) {
      p.ride = pickRideGoal(j.ix, j.iz, Math.random);
      p.junctions = 0;
    }
    p.plan = opts.length ? chooseTurn(p, j.ix, j.iz, opts, p.ride, P, hash01(p.id, junctionSalt(j.ix, j.iz))) : 'straight';
    p.planPath = p.plan === 'straight' ? null : turnPath(p, j.ix, j.iz, p.plan);
    // A board of 75 km/h or more riding on the boulevard: straight on out of the gate to the highway
    p.rampPlan = undefined;
    if (p.kind === 'hoverboarder' && p.onRoad && topKmh(p) >= HIGHWAY_BOARD_KMH) {
      const k = rampFromJunction(j.ix, j.iz, out.x, out.z);
      if (k >= 0 && Math.random() < RIDER_RAMP_UP) {
        p.rampPlan = k;
        p.plan = 'straight';
        p.planPath = null;
      }
    }
  }

  /** Moves a rider along its lane or through the curve of a turn. */
  private moveRider(p: Ped, dt: number, time: number, player: Player) {
    if (p.turn) {
      const sp = Math.max(0.5, Math.hypot(turnPoint(p.turn, p.tu).tx, turnPoint(p.turn, p.tu).tz));
      p.tu += (p.v * dt) / sp;
      if (p.tu < 1) {
        const q = turnPoint(p.turn, p.tu);
        p.x = q.x;
        p.z = q.z;
        p.heading = Math.atan2(q.tx, q.tz);
        p.y = 0;
        return;
      }
      // Out of the curve: on the crossing street
      const n = p.turn.next;
      p.axis = n.axis;
      p.dir = n.dir;
      p.road = n.road;
      p.s = n.s + n.dir * (p.tu - 1) * sp;
      p.turn = null;
      p.planPath = null;
      p.plan = 'straight';
      this.riderStats.turns++;
      p.leftT = 0;
    } else {
      p.s += p.dir * p.v * dt;
      // Going to charge: the post is just ahead on this street (on the right)
      const g = p.ride;
      if (g?.kind === 'charge' && g.lane && g.postS !== undefined && p.stumble <= 0 && p.axis === g.lane.axis && p.dir === g.lane.dir && Math.abs(p.road - g.lane.road) < 1 && p.laneOff > 0 && !p.onRoad) {
        const ahead = (g.postS - p.s) * p.dir;
        if (ahead > 6 && ahead < 16) {
          this.pullOver(p, g.postS);
          return;
        }
      }
      // Going to wash the board: the turn into the bay
      const toWash = g?.kind === 'wash' && p.stumble <= 0 ? this.washAhead(p, player) : null;
      if (toWash !== null && toWash <= 0.05) {
        this.turnInToWash(p);
        return;
      }
      if (p.planPath && (p.s - p.planPath.startS) * p.dir >= 0) {
        // Into the curve of the turn
        p.turn = p.planPath;
        p.tu = 0;
        const q = turnPoint(p.turn, 0);
        p.x = q.x;
        p.z = q.z;
        return;
      }
      const lim = CITY_HALF - 14;
      if (p.rampPlan !== undefined && p.s * p.dir > lim) {
        // At the city edge: up the ramp
        this.riderRampUp(p, p.rampPlan);
        return;
      }
      if (Math.abs(p.s) > lim) {
        // End of the city with no way on (other half of a two-way lane): turn back
        // on the same side of the road
        p.dir = (p.dir * -1) as 1 | -1;
        p.s = Math.sign(p.s) * lim;
        if (p.laneOff < 0) p.laneOff = HOVER_WITH;
        else if (p.laneOff > LANE_OUTER_CENTER + 1) p.laneOff = HOVER_AGAINST;
        p.planKey = '';
        p.planPath = null;
      }
    }
    // Riding by themselves, hoverboarders weave a little in their lane
    const wob = (p.kind === 'hoverboarder' && p.pilot === 'manual' ? Math.sin(time * 1.3 + p.seed) * 0.22 : 0) + (p.yieldOff ?? 0) + (p.shift ?? 0);
    const pos = lanePos(p, p.s, wob);
    p.x = pos.x;
    p.z = pos.z;
    p.heading = p.axis === 'x' ? (p.dir > 0 ? Math.PI / 2 : -Math.PI / 2) : p.dir > 0 ? 0 : Math.PI;
    p.y = 0;
  }

  /**
   * Speed a rider wants now: its cruising speed, limited by red lights and
   * STOP signs, the vehicle / rider / player ahead in its lane and people
   * crossing in front.
   */
  private riderTarget(p: Ped, dt: number, time: number, player: Player): number {
    let target = this.hurried(p, dt);
    p.holdD = Infinity;
    const hold = (d: number) => {
      p.holdD = Math.min(p.holdD!, d);
      return Math.max(0, d * 0.5 - 0.2);
    };
    const turnFactor = p.kind === 'hoverboarder' && p.pilot === 'manual' ? 1.15 : 1;
    let jammed = false;
    if (p.turn) target = Math.min(target, TURN_SPEED[p.turn.kind] * turnFactor);
    else target = Math.min(target, this.junctionTarget(p, dt, time, player, hold, turnFactor));
    const toWash = p.turn ? null : this.washAhead(p, player);
    if (toWash !== null) target = Math.min(target, Math.sqrt(9 + 3 * Math.max(0, toWash)));
    const fx = Math.sin(p.heading), fz = Math.cos(p.heading);
    const lead = (x: number, z: number, v: number, lat: number, range: number) => {
      const dx = x - p.x, dz = z - p.z;
      const ahead = dx * fx + dz * fz;
      if (ahead <= 0 || ahead > range || Math.abs(-dx * fz + dz * fx) > lat) return;
      const safe = 3 + p.v * 0.8;
      if (ahead < safe) target = Math.min(target, Math.max(0, v * 0.9 - (safe - ahead) * 1.2));
    };
    for (const o of this.peds) {
      if (o === p) continue;
      if (o.kind === 'walker' || o.kind === 'jogger') {
        if (o.crossing) lead(o.x, o.z, 0, 1.6, 9); // someone crossing in front
      } else {
        // (riders the other way in the other half pass 1.25 m apart)
        const was = target;
        if (o.stumble <= 0 && o.v < 0.2 && Math.cos(o.heading - p.heading) < 0.7) {
          // Stopped across my way: when it lasts (each one waiting for the
          // other in a junction), past it at a walking pace, one after the other
          if ((p.jamT ?? 0) > 3 + (p.id % 4)) {
            target = Math.min(target, 1.3);
            continue;
          }
          lead(o.x, o.z, o.v, 0.9, 14);
          if (target < was && target < 0.3) jammed = true;
        } else lead(o.x, o.z, o.stumble > 0 ? 0 : o.v, 0.9, 14);
      }
    }
    // (kept a moment once going, long enough to be past)
    p.jamT = jammed ? (p.jamT ?? 0) + dt : (p.jamT ?? 0) > 3 + (p.id % 4) && (p.jamT ?? 0) < 12 ? p.jamT! + dt : 0;
    // (across the way, its middle may be well aside while its nose is right there: not into it; when that lasts, on all the same)
    const patient = CAR_PATIENCE + (p.id % 4);
    let car = false;
    for (const c of this.vehiclesNow()) {
      lead(c.x, c.z, c.speed * Math.max(0, Math.cos(c.heading - p.heading)), p.onRoad ? 1.8 : 1.2, 30);
      if ((p.carT ?? 0) < patient && noseOn(p, c)) car = true;
    }
    if (car) target = 0;
    p.carT = car ? (p.carT ?? 0) + (p.v < 0.3 ? dt : 0) : (p.carT ?? 0) >= patient && p.carT! < patient + 8 ? p.carT! + dt : 0;
    lead(player.x, player.z, 0, 0.95, 12);
    return target;
  }

  /**
   * Rules at the junction ahead: red / yellow lights, full stop at a STOP sign
   * then go when the junction is free, slowing down for a turn, and before a
   * left turn waiting for the traffic coming the other way; pedestrians
   * crossing the street a rider turns into go first.
   */
  private junctionTarget(p: Ped, dt: number, time: number, player: Player, hold: (d: number) => number, turnFactor: number): number {
    let target = Infinity;
    const nextI = p.dir > 0 ? Math.ceil((p.s + 0.5) / BLOCK_SIZE) * BLOCK_SIZE : Math.floor((p.s - 0.5) / BLOCK_SIZE) * BLOCK_SIZE;
    const dStop = (nextI - p.dir * (ROAD_HALF + 4.6) - p.s) * p.dir;
    const ix = p.axis === 'x' ? nextI : p.road, iz = p.axis === 'x' ? p.road : nextI;
    const key = `${ix},${iz}`;
    const axisName = p.axis === 'x' ? 'ew' : 'ns';
    if (p.planPath) {
      const dT = (p.planPath.startS - p.s) * p.dir;
      const vt = TURN_SPEED[p.planPath.kind] * turnFactor;
      target = Math.min(target, Math.sqrt(vt * vt + 2 * 2.2 * Math.max(0, dT)));
      if (dT < 14) {
        let wait = false;
        if (p.planPath.kind === 'left') {
          const movers: MovingThing[] = [...this.vehiclesNow()];
          // (one stopped facing me, itself waiting to turn left or held up: after a while I go first, slowly)
          const patient = (p.leftT ?? 0) < 4 + (p.id % 4) * 1.5;
          for (const o of this.peds) if (o !== p && (o.kind === 'cyclist' || o.kind === 'hoverboarder') && (patient || o.v > 0.3 || o.stumble > 0)) movers.push({ x: o.x, z: o.z, heading: o.heading, speed: o.v });
          // (nor a player standing there)
          if (player.speed !== undefined && player.heading !== undefined && (patient || Math.abs(player.speed) > 0.3)) movers.push({ x: player.x, z: player.z, heading: player.heading, speed: player.speed });
          if (!leftTurnClear(p, ix, iz, movers)) {
            wait = true;
            if (p.v < 0.5) p.leftT = (p.leftT ?? 0) + dt;
            if (p.v < 0.5 && p.yieldKey !== key) {
              p.yieldKey = key;
              this.riderStats.leftYields++;
            }
          }
        }
        const e = p.planPath.e;
        for (const o of this.peds) if (o.crossing && Math.hypot(o.x - e.x, o.z - e.z) < 7) wait = true;
        if (wait) target = Math.min(target, hold(dT));
      }
    }
    if (Math.abs(nextI) <= CITY_HALF && dStop > -0.5 && dStop < 25) {
      const sig = hasSignal(ix, iz) ? getSignal(ix, iz, axisName, time) : null;
      if (sig && sig !== 'flash') {
        if (sig === 'red' || (sig === 'yellow' && dStop > p.v * 1.2)) target = Math.min(target, hold(dStop));
      } else if ((sig === 'flash' || hasStopSign(ix, iz, axisName)) && p.stopDone !== key) {
        // (a STOP sign, or lights flashing amber: give way the same way)
        target = Math.min(target, hold(dStop));
        if (dStop < 2.5 && p.v < 0.3) {
          p.stopWait += dt;
          if (p.stopWait > 1 && this.junctionFree(ix, iz, p, player)) {
            p.stopDone = key;
            p.stopWait = 0;
          }
        }
      }
    }
    return target;
  }

  /** STOP sign: junction empty and nobody coming along the priority road within ~5 s. */
  private junctionFree(ix: number, iz: number, p: Ped, player: Player): boolean {
    const box = ROAD_HALF + 1.5;
    if (Math.abs(player.x - ix) < box && Math.abs(player.z - iz) < box) return false;
    const ourAlongX = p.axis === 'x';
    for (const c of this.vehiclesNow()) {
      const dx = c.x - ix, dz = c.z - iz;
      if (Math.abs(dx) < box && Math.abs(dz) < box) return false;
      const cdx = Math.sin(c.heading), cdz = Math.cos(c.heading);
      if (ourAlongX ? Math.abs(cdz) < 0.7 : Math.abs(cdx) < 0.7) continue;
      if ((ourAlongX ? Math.abs(dx) : Math.abs(dz)) > ROAD_HALF + 2) continue;
      const toward = ourAlongX ? -dz * Math.sign(cdz) : -dx * Math.sign(cdx);
      if (toward < -box || (c.speed < 0.5 && toward - ROAD_HALF > 4)) continue;
      if (toward - ROAD_HALF < Math.max(12, c.speed * 5)) return false;
    }
    return true;
  }

  private render(time: number) {
    if (this.people) {
      this.renderPeople(this.people, time);
      return;
    }
    const n = this.peds.length;
    for (let i = 0; i < MAX; i++) {
      if (i >= n) {
        this.body.setMatrixAt(i, this.zero);
        this.legL.setMatrixAt(i, this.zero);
        this.legR.setMatrixAt(i, this.zero);
        this.bikes.setMatrixAt(i, this.zero);
        this.boards.setMatrixAt(i, this.zero);
        this.boardLeds.setMatrixAt(i, this.zero);
        this.boardLogos.setMatrixAt(i, this.zero);
        continue;
      }
      const p = this.peds[i];
      const riding = p.kind === 'cyclist' || p.kind === 'hoverboarder';
      let lift = p.kind === 'cyclist' ? 0.35 : p.kind === 'hoverboarder' ? riderHover(p) + 0.12 + Math.sin(time * 4 + i) * 0.03 : 0;
      const bob = riding ? 0 : Math.abs(Math.cos(p.phase)) * (p.kind === 'jogger' ? 0.09 : 0.04);
      let tilt = p.stumble > 0 ? Math.min(1.3, (p.stumbleMax - p.stumble) * 3) : p.kind === 'jogger' ? 0.12 : 0;
      let fallen = 0; // 0 … 1: lying on the ground after a fall
      if (p.stumble > 0 && p.stumbleMax > 2) {
        // Fall: down in 0.4 s, lies there, gets back up in the last 0.8 s
        fallen = Math.min(1, (p.stumbleMax - p.stumble) / 0.4, p.stumble / 0.8);
        tilt = 1.45 * fallen;
        lift *= 1 - fallen;
      }
      // Riding by themselves, hoverboarders keep their balance with the arms and hips
      const roll = p.kind === 'hoverboarder' && p.pilot === 'manual' && p.stumble <= 0 ? Math.sin(time * 2.6 + p.seed) * 0.07 : 0;
      this.e.set(tilt, p.heading, roll, 'YXZ');
      this.q.setFromEuler(this.e);
      this.v.set(p.x, p.y + lift + bob, p.z);
      this.m.compose(this.v, this.q, this.one);
      this.body.setMatrixAt(i, this.m);
      this.body.setColorAt(i, p.color);
      // Legs (hip pivot at 0.92)
      const swing = riding ? (p.kind === 'cyclist' ? Math.sin(p.phase * 1.5) * 0.6 : 0.15) : Math.sin(p.phase) * (p.kind === 'jogger' ? 0.8 : 0.5);
      for (const [mesh, side, sgn] of [[this.legL, -0.11, 1], [this.legR, 0.11, -1]] as [THREE.InstancedMesh, number, number][]) {
        this.e.set(tilt + swing * sgn, p.heading, 0, 'YXZ');
        this.q.setFromEuler(this.e);
        // Hip follows the body when it tips over (stumble, fall)
        const cx = Math.cos(p.heading) * side + Math.sin(p.heading) * Math.sin(tilt) * 0.92;
        const cz = -Math.sin(p.heading) * side + Math.cos(p.heading) * Math.sin(tilt) * 0.92;
        this.v.set(p.x + cx, p.y + lift + bob + 0.92 * Math.cos(tilt), p.z + cz);
        this.m.compose(this.v, this.q, this.one);
        mesh.setMatrixAt(i, this.m);
      }
      if (p.kind === 'cyclist') {
        this.e.set(0, p.heading, 0);
        this.q.setFromEuler(this.e);
        this.v.set(p.x, p.y, p.z);
        this.m.compose(this.v, this.q, this.one);
        this.bikes.setMatrixAt(i, this.m);
      } else this.bikes.setMatrixAt(i, this.zero);
      if (p.kind === 'hoverboarder') {
        // After a fall the board stays level, hovering low where the rider fell
        this.e.set(0, p.heading, fallen * 0.25);
        this.q.setFromEuler(this.e);
        this.v.set(p.x, p.y + (fallen > 0 ? Math.max(0.05, p.hover * 0.4) : lift - 0.12), p.z);
        this.m.compose(this.v, this.q, this.one);
        this.boards.setMatrixAt(i, this.m);
        this.boards.setColorAt(i, p.deck);
        this.boardLeds.setMatrixAt(i, this.m);
        this.boardLeds.setColorAt(i, p.led);
        this.boardLogos.setMatrixAt(i, this.m);
      } else {
        this.boards.setMatrixAt(i, this.zero);
        this.boardLeds.setMatrixAt(i, this.zero);
        this.boardLogos.setMatrixAt(i, this.zero);
      }
    }
    for (const im of [this.body, this.legL, this.legR, this.bikes, this.boards, this.boardLeds, this.boardLogos]) {
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    }
  }

  /** The designer's passers-by: each one posed for what they do this frame. */
  /** People drawn besides the passers-by: the residents of Les Érables. */
  locals: LocalPerson[] = [];
  /** The drivers out of their cars at the gas stations (GasLife). */
  drivers: LocalPerson[] = [];
  private localLooks = new Map<number, Look>();
  /**
   * The hoverboarders of the mountain road (MountainRiders): drawn as the
   * city's, the same people (looks, clothes) on the same boards.
   */
  mountainRiders: { id: number; x: number; y: number; z: number; heading: number; roll: number; speed: number; hover: number; deck: THREE.Color; led: THREE.Color; seed: number; scale: number }[] = [];
  private riderLooks = new Map<number, Look>();
  /** The nearest hoverboarders' real boards: a small pool (made once, reused), which person each one carries. */
  private realPool: { bm: BoardMesh; id: number | null }[] = [];
  private realScene: THREE.Scene;
  private realTime = 0;

  /** The hoverboarders near the player who ride their board's real model this frame (ids). */
  private pickRealRiders(n: number): Set<number> {
    const near: { id: number; d: number }[] = [];
    for (let i = 0; i < n; i++) {
      const p = this.peds[i];
      if (p.kind !== 'hoverboarder' || p.gone || p.offBoard) continue;
      const d = Math.hypot(p.x - this.viewX, p.z - this.viewZ);
      if (d < REAL_BOARD_DIST) near.push({ id: p.id, d });
    }
    near.sort((a, b) => a.d - b.d);
    return new Set(near.slice(0, NEAR_REAL_BOARDS).map((q) => q.id));
  }

  /** A rider's real board (from the pool): placed where the classic deck would be, without its own light. */
  private realBoard(p: Ped, x: number, y: number, z: number, heading: number, roll: number, dt: number) {
    let slot = this.realPool.find((q) => q.id === p.id) ?? this.realPool.find((q) => q.id === null);
    if (!slot) {
      if (this.realPool.length >= NEAR_REAL_BOARDS) return;
      const bm = new BoardMesh(false);
      // (no light of its own: lights coming and going would make every material compile again)
      bm.ledLight.parent?.remove(bm.ledLight);
      this.realScene.add(bm.group);
      slot = { bm, id: null };
      this.realPool.push(slot);
    }
    slot.id = p.id;
    const bm = slot.bm;
    const model = HOVERBOARD_MODELS.find((m) => m.id === p.boardId) ?? HOVERBOARD_MODELS[0];
    const [color, metal, rough] = getBoardBodyStyle(model.id);
    bm.group.visible = true;
    bm.group.position.set(x, y, z);
    bm.group.rotation.set(0, heading, roll);
    bm.update({
      time: this.realTime, dt, boardId: model.id, bodyColor: color, bodyMetal: metal, bodyRough: rough, decal: 'standard' as DecalPattern,
      ledColor: p.led, animatedLed: false, lowBattery: false, powered: true, mounted: true, ragdoll: false,
      speed: p.v, speedRatio: Math.min(1, p.v / Math.max(1, model.maxSpeedKmh / 3.6)), overdrive: false, headlightOn: false, headlightColor: '#ffffff',
      isUltimate: Boolean(model.isUltimate), groundOffset: 0, yawRate: 0,
    });
  }

  /**
   * A person going down (FallMotion's frame): the body turns towards where it
   * falls, tips over from the feet onto the front or the back, slides a little
   * with the push, lies on the ground and gets back up.
   */
  private fallBody(R: PeopleRenderer, p: Ped, ff: FallFrame, y: number, look: Look) {
    const yaw0 = p.heading, yaw1 = p.fallYaw ?? p.heading;
    let dy = yaw1 - yaw0;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    const turn = Math.min(1, ff.tip * 1.6 + ff.crumple * 0.3) * (1 - ff.rise * ff.rise);
    const yaw = yaw0 + dy * turn;
    const back = Boolean(p.fallBack);
    // thrown along the push (the way the front faces for a front fall), back where the feet were as they get up
    const pushYaw = back ? yaw1 + Math.PI : yaw1;
    const slide = ff.slide * 0.35 * (p.fallHard ?? 0.5) * (1 - ff.rise);
    const x = p.x + Math.sin(pushYaw) * slide, z = p.z + Math.cos(pushYaw) * slide;
    poseFall(this.pose, ff, back);
    const tilt = (back ? -1 : 1) * ff.tip * (Math.PI / 2);
    R.person(rootMatrix(this.rootM, x, y + fallLift(ff.tip, ff.kneel), z, yaw, tilt), look, this.pose, farView.level(p.x, p.y + 1, p.z, 2.5) === 2);
  }

  private renderPeople(R: PeopleRenderer, time: number) {
    const b = this.pose, root = this.rootM, board = this.boardM;
    const dtReal = Math.min(0.1, Math.max(0, time - this.realTime));
    this.realTime = time;
    R.begin();
    const n = Math.min(this.peds.length, MAX);
    const real = this.pickRealRiders(n);
    // (a board of the pool whose rider is no longer among the nearest: hidden, free for another)
    for (const q of this.realPool) {
      if (q.id !== null && real.has(q.id)) continue;
      q.id = null;
      q.bm.group.visible = false;
    }
    for (let i = 0; i < n; i++) {
      const p = this.peds[i];
      const look = (p.look ??= lookOf(p));
      const lod = farView.level(p.x, p.y + 1, p.z, 2.5), far = lod === 2;
      if (!lod && !real.has(p.id)) continue;
      const dist = p.phase / PHASE_PER_M;
      // Bumped into: a stagger (short) or a fall of the whole body (FallMotion):
      // tipping over, the knees giving way, the arms out, lying there, getting back up
      const ff = fallOf(p);
      let stagger = 0;
      if (!ff && p.stumble > 0 && p.stumbleMax > 0) stagger = Math.sin((Math.PI * Math.min(p.stumbleMax - p.stumble, p.stumbleMax)) / p.stumbleMax);
      // (off the ride: 0 on it … 1 down on the ground)
      const fallen = ff ? Math.min(1, ff.tip * 2 + ff.kneel + ff.crumple * 0.5) : 0;
      const tilt = stagger * 0.3;
      // Heard a horn: they look that way (a moment)
      let look2 = 0;
      if ((p.heard ?? 0) > 0 && p.heardX !== undefined) {
        let a = Math.atan2(p.heardX - p.x, p.heardZ! - p.z) - p.heading;
        a = Math.atan2(Math.sin(a), Math.cos(a));
        look2 = Math.max(-1.1, Math.min(1.1, a)) * Math.min(1, p.heard! / 0.5, (HEARD_TIME - p.heard!) / 0.25);
      }
      if (p.kind === 'walker' || p.kind === 'jogger') {
        const jog = p.kind === 'jogger';
        if (ff) this.fallBody(R, p, ff, p.y, look);
        else {
          poseWalk(b, dist * (jog ? JOG_PHASE_PER_M : WALK_PHASE_PER_M), jog && !p.stay, p.speed > 0.05 && !p.stay && !(p.yde?.still && !p.yde.door), look2);
          look.bag = p.trip ? BAGS[p.trip.bag] : p.bagged ? BAGS[p.id % BAGS.length] : undefined;
          if (look.bag) b.arm(0, _wave.set(-0.34, 1.02, -0.26), _bent.set(-0.4, 0.1, -1));
          if (look.load) b.arm(p.id % 2, _wave.set(p.id % 2 ? 0.2 : -0.2, 1.74, 0.02), _bent.set(p.id % 2 ? 1 : -1, 0.1, 0.2));
          else if (p.hails || (p.yde?.hail && p.yde.still && !p.yde.door)) b.arm(1, _wave.set(0.34, 1.32 + 0.07 * Math.sin(time * 5 + p.id), 0.42), _bent.set(0.4, -1, 0));
          R.person(rootMatrix(root, p.x, p.y, p.z, p.heading, tilt), look, b, far);
        }
      } else if (p.kind === 'hoverboarder' && (p.stay?.kind === 'charge' || p.offBoard)) {
        // Charging: the board hovering low beside the post (its LEDs breathing green), them standing by the post
        const pb = p.parkedBoard;
        const k = 0.5 + 0.5 * Math.sin(time * 3 + p.seed);
        this.ledTmp.copy(p.led).lerp(CHARGE_GREEN, 0.45 + 0.45 * k);
        if (pb) R.board(rootMatrix(board, pb.x, pb.y + p.hover * 0.45 + 0.1, pb.z, pb.heading), p.deck, this.ledTmp);
        poseWalk(b, dist * WALK_PHASE_PER_M, false, false, look2);
        R.person(rootMatrix(root, p.x, p.y, p.z, p.heading, tilt), look, b, far);
      } else if (p.kind === 'cyclist') {
        // The bike of the .blend (in its rider's colour): wheels rolling, pedals turning with the distance
        rootMatrix(board, p.x, p.y, p.z, p.heading);
        R.bike(board, dist / BIKE_WHEEL_RADIUS, dist * CRANK_PER_M, look.bike, far);
        if (ff) this.fallBody(R, p, ff, p.y, look);
        else {
          poseCycle(b, dist * CRANK_PER_M, look2);
          R.person(rootMatrix(root, p.x, p.y, p.z, p.heading, stagger * 0.2), look, b, far);
        }
      } else {
        // A board of the game at its model's height (bobbing a little); riding by
        // themselves, they keep their balance with the arms and hips. After a
        // fall the board stays level, hovering low where the rider fell.
        const manual = p.pilot === 'manual' && fallen === 0;
        const roll = (manual ? Math.sin(time * 2.6 + p.seed) * 0.07 : 0) + (fallen === 0 ? p.lean ?? 0 : 0);
        const boardY = fallen > 0 ? Math.max(0.05, p.hover * 0.4) + 0.12 : riderHover(p) + 0.12 + Math.sin(time * 4 + i) * 0.03;
        if (real.has(p.id)) this.realBoard(p, p.x, p.y + boardY, p.z, p.heading, roll + fallen * 0.25, dtReal);
        else R.board(rootMatrix(board, p.x, p.y + boardY, p.z, p.heading, 0, roll + fallen * 0.25), p.deck, p.led);
        if (ff) this.fallBody(R, p, ff, p.y + (boardY + BOARD_TOP) * (1 - fallen), look);
        else {
          poseRide(b, manual ? Math.sin(time * 2.6 + p.seed) : Math.sin(time * 1.3 + p.seed) * 0.2, Math.min(1, p.v / 12), look2);
          R.person(rootMatrix(root, p.x, p.y + boardY + BOARD_TOP, p.z, p.heading, stagger * 0.3, roll), look, b, far);
        }
      }
    }
    // The boards the city's people left in the TENZA car parks near the player
    for (const lot of TENZA_LOTS) {
      if (Math.abs(lot.x - this.viewX) > 170 || Math.abs(lot.z - this.viewZ) > 170) continue;
      for (const q of this.lotBoardsOf(lot)) if (farView.level(q.x, 1, q.z, 1.5)) R.board(rootMatrix(board, q.x, SIDEWALK_HEIGHT + 0.14 + Math.sin(time * 2 + q.x) * 0.015, q.z, q.heading), q.deck, q.led);
    }
    // The hoverboarders of the mountain road: as the city's, riding their boards
    let room = MAX - n;
    for (const q of this.mountainRiders) {
      if (room-- <= 0) break;
      let look = this.riderLooks.get(q.id);
      if (!look) this.riderLooks.set(q.id, (look = lookOf({ id: 700_000 + q.id, kind: 'hoverboarder' } as Ped)));
      const lod = farView.level(q.x, q.y + 1, q.z, 2.5);
      if (!lod) continue;
      const boardY = q.hover * hoverLift(q.speed, MOUNTAIN_VMAX) + Math.sin(time * 4 + q.seed) * 0.03;
      R.board(rootMatrix(board, q.x, q.y + boardY, q.z, q.heading, 0, q.roll).scale(_sc.setScalar(q.scale)), q.deck, q.led);
      poseRide(b, Math.sin(time * 1.3 + q.seed) * 0.25, Math.min(1, q.speed / 10), 0);
      R.person(rootMatrix(root, q.x, q.y + boardY + BOARD_TOP * q.scale, q.z, q.heading, 0, q.roll).scale(_sc.setScalar(q.scale)), look, b, lod === 2);
    }
    // The residents of Les Érables (ErablesLife): walking, running round the playground, watering
    // and the drivers at the pumps (GasLife)
    if (this.localLooks.size > 400) this.localLooks.clear();
    for (const q of [...this.locals, ...this.drivers]) {
      if (q.hidden) continue;
      if (room-- <= 0) break;
      let look = q.role === 'officer' ? UNIFORM : this.localLooks.get(q.id);
      if (!look) this.localLooks.set(q.id, (look = lookOf({ id: q.id, kind: q.jog ? 'jogger' : 'walker' } as Ped)));
      const lod = farView.level(q.x, q.y + 1, q.z, 2.5);
      if (!lod) continue;
      poseWalk(b, q.phase, q.jog && q.moving, q.moving, 0);
      if (q.reach) b.arm(1, _hand.set(0.12, 0.93, 0.46), _elbow);
      R.person(rootMatrix(root, q.x, q.y, q.z, q.heading, 0), look, b, lod === 2);
    }
    R.end();
  }

  /** The boards left in a car park's bays (the same in every game: from the car park). */
  private lotBoardsOf(lot: TenzaLotDef) {
    let list = this.lotBoards.get(lot.id);
    if (list) return list;
    list = parkedBoards(lot).map(({ bay, pick }) => {
      // a shop board, the cheap ones far more often (as the riders')
      let r = pick * BOARD_WEIGHT_SUM, model = HOVERBOARD_MODELS[0];
      for (let i = 0; i < BOARD_WEIGHTS.length; i++) {
        r -= BOARD_WEIGHTS[i];
        if (r <= 0) {
          model = HOVERBOARD_MODELS[i];
          break;
        }
      }
      const pose = boardBayPose(lot, bay);
      return { ...pose, deck: new THREE.Color(getBoardBodyStyle(model.id)[0]), led: new THREE.Color(model.ledColor) };
    });
    this.lotBoards.set(lot.id, list);
    return list;
  }

  // ---------------------------------------------------------------------------
  // The label over the nearest passer-by: their name, what they are up to
  // ---------------------------------------------------------------------------
  /** What NPC `p` is doing now, in the player's language ('' if nothing to say). */
  private intent(p: Ped): string {
    const L = this.lang;
    if (this.shared === 'puppet') return p.offBoard ? tr('npc_goal_charging', L, { pct: '…' }) : p.kind === 'hoverboarder' && p.v < 0.3 && washBayAt(p.x, p.z) ? tr('npc_goal_washing', L) : '';
    const st = p.stay?.kind;
    if (st === 'light') return tr('npc_goal_light', L);
    if (st === 'browse') return tr('npc_goal_browse', L);
    if (st === 'wash') return tr('npc_goal_washing', L);
    if (st === 'charge') return tr('npc_goal_charging', L, { pct: Math.round((p.battery ?? 0) * 100) });
    if (p.kind === 'cyclist' || p.kind === 'hoverboarder') {
      const g = p.ride;
      if (g?.kind === 'charge') return tr('npc_goal_charge', L);
      if (g?.kind === 'wash' && !p.washed) return tr('npc_goal_wash', L);
      return g ? tr('npc_goal_ride', L, { street: streetName(false, g.ix) }) : '';
    }
    const g = p.goal;
    return g ? tr(`npc_goal_${g.kind}`, L) : '';
  }

  private updateFocus(dt: number, player: Player) {
    let best: Ped | null = null, bd = 7.5;
    for (const p of this.peds) {
      if (p.gone || p.hw || p.ramp) continue;
      const d = Math.hypot(p.x - player.x, p.z - player.z);
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    // (the residents of Les Érables get the same label as the city's people: their name, what they are doing)
    let local: LocalPerson | null = null;
    for (const q of [...this.locals, ...this.drivers]) {
      const d = Math.hypot(q.x - player.x, q.z - player.z);
      if (d < bd) {
        bd = d;
        local = q;
        best = null;
      }
    }
    const sp = this.focusSprite;
    const mat = sp.material as THREE.SpriteMaterial;
    if (local) {
      const name = local.role === 'officer' ? 'Agent Lucas' : personaOf(local.id).name;
      const text = tr(local.role === 'driver' || local.role === 'officer' ? 'npc_goal_fuel' : local.role === 'clerk' ? 'npc_goal_till' : local.role === 'metro' ? 'npc_goal_metro' : local.role === 'metroRide' ? 'npc_goal_metro_ride' : local.role === 'metroOut' ? 'npc_goal_metro_out' : local.role === 'gardener' ? 'npc_goal_water' : local.role === 'kid' ? 'npc_goal_play' : 'npc_goal_stroll', this.lang);
      const key = `L${local.id}|${text}|${this.lang}`;
      if (key !== this.focusKey) {
        mat.opacity = 0;
        this.focusKey = key;
        let look = local.role === 'officer' ? UNIFORM : this.localLooks.get(local.id);
        if (!look) this.localLooks.set(local.id, (look = lookOf({ id: local.id, kind: local.jog ? 'jogger' : 'walker' } as Ped)));
        this.drawFocus(name, text, look.shirt);
      }
      sp.position.set(local.x, local.y + 2.2, local.z);
      mat.opacity = Math.min(0.95, mat.opacity + dt * 4);
      sp.visible = true;
      return;
    }
    if (!best) {
      mat.opacity = Math.max(0, mat.opacity - dt * 4);
      sp.visible = mat.opacity > 0.01;
      if (!sp.visible) this.focusKey = '';
      return;
    }
    const name = (best.persona ??= personaOf(best.id)).name;
    const text = this.intent(best);
    const key = `${best.id}|${text}|${this.lang}`;
    if (key !== this.focusKey) {
      if (this.focusKey && !this.focusKey.startsWith(`${best.id}|`)) mat.opacity = 0;
      this.focusKey = key;
      this.drawFocus(name, text, (best.look ??= lookOf(best)).shirt);
    }
    const standing = best.kind === 'walker' || best.kind === 'jogger' || best.stay?.kind === 'charge' || best.offBoard;
    const top = standing ? 2.2 : best.kind === 'cyclist' ? 2.45 : 2.45 + best.hover;
    sp.position.set(best.x, best.y + top, best.z);
    mat.opacity = Math.min(0.95, mat.opacity + dt * 4);
    sp.visible = true;
  }

  /** The label's picture: a dot in their shirt's colour, their name, what they are doing. */
  private drawFocus(name: string, text: string, color: THREE.Color) {
    const W = 512, H = 136;
    if (!this.focusCanvas) {
      if (typeof document === 'undefined') return;
      this.focusCanvas = document.createElement('canvas');
      this.focusCanvas.width = W;
      this.focusCanvas.height = H;
      this.focusTex = new THREE.CanvasTexture(this.focusCanvas);
      this.focusTex.colorSpace = THREE.SRGBColorSpace;
      (this.focusSprite.material as THREE.SpriteMaterial).map = this.focusTex;
      (this.focusSprite.material as THREE.SpriteMaterial).needsUpdate = true;
    }
    const g = this.focusCanvas.getContext('2d');
    if (!g) return;
    g.clearRect(0, 0, W, H);
    g.font = 'bold 44px sans-serif';
    const nameW = g.measureText(name).width;
    g.font = '34px sans-serif';
    const textW = text ? g.measureText(text).width : 0;
    const w = Math.min(W - 8, Math.max(nameW + 70, textW + 40));
    const x0 = (W - w) / 2;
    g.fillStyle = 'rgba(8,12,24,0.78)';
    g.beginPath();
    if (typeof g.roundRect === 'function') g.roundRect(x0, 4, w, H - 8, 30);
    else g.rect(x0, 4, w, H - 8);
    g.fill();
    const hex = `#${color.getHexString(THREE.SRGBColorSpace)}`;
    g.strokeStyle = hex;
    g.lineWidth = 4;
    g.stroke();
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const cy = text ? 44 : H / 2;
    g.fillStyle = hex;
    g.beginPath();
    g.arc(W / 2 - nameW / 2 - 20, cy, 10, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#ffffff';
    g.font = 'bold 44px sans-serif';
    g.fillText(name, W / 2 + 6, cy, W - 60);
    if (text) {
      g.fillStyle = 'rgba(226,232,240,0.92)';
      g.font = '34px sans-serif';
      g.fillText(text, W / 2, 98, W - 40);
    }
    this.focusTex!.needsUpdate = true;
  }

  private updateStory(dt: number, time: number, player: { x: number; z: number }) {
    for (const s of this.storyParts) {
      s.badge.rotation.y += dt * 1.8;
      s.badge.position.y = 2.9 + Math.sin(time * 3 + s.npc.position.x) * 0.1;
      const d = Math.hypot(player.x - s.npc.position.x, player.z - s.npc.position.z);
      if (d < 20) s.group.rotation.y = Math.atan2(player.x - s.npc.position.x, player.z - s.npc.position.z);
      s.prompt.visible = d < 6;
      if (s.prompt.visible) s.prompt.position.y = 4.8 + Math.sin(time * 5) * 0.1;
    }
  }

  nearestStoryNpc(x: number, z: number, radius = 6): NpcInteraction | null {
    let best: NpcInteraction | null = null;
    for (const s of this.storyParts) {
      const d = Math.hypot(x - s.npc.position.x, z - s.npc.position.z);
      if (d < radius && (!best || d < best.dist)) best = { npc: s.npc, dist: d };
    }
    return best;
  }

  /**
   * A horn at (x, z): the people close by understand it. They look towards
   * it; those on foot step aside, away from it; cyclists and hoverboarders it
   * comes up behind move over and ease off to let it pass. Returns how many heard.
   */
  hearHorn(x: number, z: number): number {
    let n = 0;
    for (const p of this.peds) {
      const dx = p.x - x, dz = p.z - z;
      const range = p.kind !== 'hoverboarder' ? PEOPLE_HEAR_RANGE : p.hw || p.ramp ? HW_HEAR_RANGE : RIDER_HEAR_RANGE;
      if (dx * dx + dz * dz > range * range || p.stumble > 0) continue;
      // Right behind a hoverboarder: they hurry a little, or change lane
      if (p.kind === 'hoverboarder' && !p.walk && !p.stay) {
        const ahead = dx * Math.sin(p.heading) + dz * Math.cos(p.heading), lat = Math.abs(-dx * Math.cos(p.heading) + dz * Math.sin(p.heading));
        if (ahead > 0.5 && lat < 2.4) this.honkedAt(p);
      }
      p.heard = HEARD_TIME;
      p.heardX = x;
      p.heardZ = z;
      n++;
    }
    this.hornHeard += n;
    return n;
  }

  /**
   * Player vs NPCs: pushed apart; the NPC falls (or staggers, if it was soft),
   * the rider gets a small hit. Returns the closing speed (m/s).
   */
  collidePlayer(phys: HoverboardPhysics, mounted: boolean): number {
    let worst = 0;
    // (the drivers at the pumps stand their ground: the player goes round them)
    for (const q of this.drivers) {
      // (those getting on and off the metro slip by: never stuck at a door)
      if (q.moving && q.role?.startsWith('metro')) continue;
      const dx = phys.x - q.x, dz = phys.z - q.z, d = Math.hypot(dx, dz), r = (mounted ? 0.55 : 0.35) + 0.3;
      if (d >= r || d < 1e-4 || Math.abs(q.y - phys.y) > 1.6) continue;
      const nx = dx / d, nz = dz / d, vn = -(phys.vx * nx + phys.vz * nz);
      phys.x += nx * (r - d);
      phys.z += nz * (r - d);
      if (vn <= 0) continue;
      phys.vx += vn * nx;
      phys.vz += vn * nz;
      worst = Math.max(worst, vn);
    }
    for (const p of this.peds) {
      if (p.gone || p.offBoard) continue;
      if (Math.abs(p.x - phys.x) > 2 || Math.abs(p.z - phys.z) > 2 || Math.abs(p.y - phys.y) > 1.6) continue;
      const dx = phys.x - p.x, dz = phys.z - p.z;
      const d = Math.hypot(dx, dz);
      // (someone already on the ground: walked or ridden over, not pushed)
      if (p.stumble > 0 || (p.localStumble ?? 0) > 0) continue;
      const r = (mounted ? 0.55 : 0.35) + radiusOf(p);
      if (d >= r || d < 1e-4) continue;
      const nx = dx / d, nz = dz / d;
      phys.x += nx * (r - d);
      phys.z += nz * (r - d);
      // closing speed of the two (the NPC's own speed too: a rider running into me)
      const [pvx, pvz] = velocityOf(p);
      const vn = -((phys.vx - pvx) * nx + (phys.vz - pvz) * nz);
      if (vn > 0) {
        phys.vx += vn * 0.6 * nx;
        phys.vz += vn * 0.6 * nz;
        worst = Math.max(worst, vn);
      }
      // (on foot only my own push counts: someone walking into me as I stand there staggers;
      // walking into someone pushes them over)
      const push = mounted ? vn : Math.max(BUMP_STAGGER, -(phys.vx * nx + phys.vz * nz));
      if (this.knock(p, -nx, -nz, push, mounted ? BUMP_FALL : BUMP_FALL * 0.9)) this.bumpStats.byPlayer++;
    }
    return worst;
  }

  // ---------------------------------------------------------------------------
  // Shared world (online)
  // ---------------------------------------------------------------------------
  /** Hosting a shared world: the other players (NPCs step aside, spawn around them). */
  setOthers(list: MovingThing[]) {
    this.others = list;
  }

  /** 'local': this game runs the NPCs; 'puppet': it shows the host's (taking over carries on with them). */
  setShared(mode: 'local' | 'puppet') {
    if (mode === this.shared) return;
    this.shared = mode;
    this.feed.clear();
    if (mode === 'puppet') {
      this.pilots.clear();
      this.peds = [];
      this.puppets.clear();
      return;
    }
    this.peds = [...this.puppets.values()].filter((p) => this.adopt(p));
    this.puppets.clear();
    this.nextId = Math.max(this.nextId, ...this.peds.map((p) => p.id + 1));
  }

  /** Hosting: the NPCs nearest to the players, within `budget` bytes of JSON. */
  exportShared(budget: number, centers: { x: number; z: number }[]): number[] {
    const recs: { d: number; rec: number[] }[] = [];
    for (const p of this.peds) {
      let d = Infinity;
      for (const c of centers) d = Math.min(d, Math.hypot(p.x - c.x, p.z - c.z));
      const riding = p.kind === 'cyclist' || p.kind === 'hoverboarder';
      const flags = (p.pilot === 'manual' ? 1 : 0) | (p.crossing ? 2 : 0) | (p.onRoad ? 4 : 0) | (p.stay?.kind === 'charge' ? 8 : 0) | (p.yde?.hail && p.yde.still ? 16 : 0) | (p.trip && p.trip.bag >= 0 ? 32 : 0);
      recs.push({
        d,
        rec: [
          p.id, KINDS.indexOf(p.kind), Math.round(p.x * 10), Math.round(p.y * 100), Math.round(p.z * 10), encodeHeading(p.heading),
          Math.round((riding ? p.v : p.yde?.still ? 0 : p.speed) * 10), p.colorIdx, p.boardId, flags, Math.round(Math.max(0, p.stumble) * 10), Math.round(p.stumbleMax * 10),
        ],
      });
    }
    return fitRecords(recs, MAX_SHARED_PEDS, budget);
  }

  /** Following: a frame of the host's NPCs arrived (local time `at`, ms). */
  pushShared(flat: number[], at: number) {
    this.feed.push(at, flat);
  }

  private updatePuppets(dt: number) {
    const recs = this.feed.sample(performance.now());
    for (const [id, r] of recs) {
      const kind = KINDS[Math.round(r[1])] ?? 'walker';
      let p = this.puppets.get(id);
      if (p && p.kind !== kind) {
        this.puppets.delete(id);
        p = undefined;
      }
      if (!p) {
        const colorIdx = Math.max(0, Math.min(PALETTE.length - 1, Math.round(r[7])));
        const boardId = kind === 'hoverboarder' ? Math.round(r[8]) : 0;
        const model = HOVERBOARD_MODELS.find((b) => b.id === boardId) ?? HOVERBOARD_MODELS[0];
        const style = getBoardBodyStyle(model.id);
        p = {
          id, colorIdx, kind, bx: 0, bz: 0, u: 0, dirU: 1, crossing: null, axis: 'x', dir: 1, road: 0, s: 0,
          speed: 0, x: 0, y: 0, z: 0, heading: 0, phase: (id * 1.7) % 10, stumble: 0, color: new THREE.Color(PALETTE[colorIdx]), avoid: 0,
          ...this.noBoard(),
          boardId: model.id, seed: (id * 7.3) % 100,
          deck: new THREE.Color(style[0]), led: new THREE.Color(model.ledColor), hover: Math.max(0.06, Math.min(0.6, (model.floatingHeightCm ?? 10) / 100)), vmax: model.maxSpeedKmh / 3.6,
        };
        this.puppets.set(id, p);
      }
      const flags = Math.round(r[9]);
      p.x = r[2] / 10;
      p.y = r[3] / 100;
      p.z = r[4] / 10;
      p.heading = r[5] / 1000;
      const v = r[6] / 10;
      if (p.kind === 'cyclist' || p.kind === 'hoverboarder') {
        p.v = v;
        p.cruise = Math.max(p.cruise, v);
      } else p.speed = v;
      p.phase += dt * v * 3.2;
      p.pilot = flags & 1 ? 'manual' : 'auto';
      p.onRoad = (flags & 4) !== 0;
      // standing by a post while their board charges (it waits beside them)
      p.offBoard = p.kind === 'hoverboarder' && (flags & 8) !== 0;
      p.hails = (flags & 16) !== 0;
      p.bagged = (flags & 32) !== 0;
      if (p.offBoard) {
        if (!p.parkedBoard) p.parkedBoard = { x: p.x - Math.sin(p.heading - 1.2) * 1.2, z: p.z - Math.cos(p.heading - 1.2) * 1.2, y: p.y, heading: p.heading - Math.PI / 2 };
      } else p.parkedBoard = undefined;
      p.crossing = flags & 2 ? { fx: p.x, fz: p.z, tx: p.x, tz: p.z, t: 0, len: 1, nbx: 0, nbz: 0, nu: 0 } : null;
      // Their stumble / fall, or the one caused here (bumped into), whichever lasts
      if ((p.localStumble ?? 0) > 0) {
        p.localStumble = Math.max(0, (p.localStumble ?? 0) - dt);
        p.stumble = Math.max(0, p.stumble - dt);
      } else {
        // (a fall of the host's game: forwards; the way one went down here is over)
        if (p.stumble <= 0) p.fallYaw = p.fallBack = p.fallHard = undefined;
        p.stumble = r[10] / 10;
        p.stumbleMax = r[11] / 10;
      }
    }
    for (const id of [...this.puppets.keys()]) if (!recs.has(id)) this.puppets.delete(id);
    this.peds = [...this.puppets.values()];
  }

  /** An NPC shown from the host's game becomes one of mine (its path found from where it is). */
  private adopt(p: Ped): boolean {
    if (p.stumble > 0 || p.crossing || p.offBoard || (p.kind === 'hoverboarder' && washDriveAt(p.x, p.z))) return false;
    p.walk = p.stay = p.goal = p.route = p.ride = undefined;
    p.parkedBoard = undefined;
    p.localStumble = 0;
    p.avoid = 0;
    if (p.kind === 'walker' || p.kind === 'jogger') {
      // On the sidewalk ring of a block: which side, how far along
      const bx = blockCenterOf(p.x), bz = blockCenterOf(p.z);
      const L = RING * 2;
      const sides = [
        { d: Math.abs(p.z - (bz + RING)), u: p.x - (bx - RING), h: Math.PI / 2 },
        { d: Math.abs(p.x - (bx + RING)), u: L + (bz + RING - p.z), h: Math.PI },
        { d: Math.abs(p.z - (bz - RING)), u: 2 * L + (bx + RING - p.x), h: -Math.PI / 2 },
        { d: Math.abs(p.x - (bx - RING)), u: 3 * L + (p.z - (bz - RING)), h: 0 },
      ].sort((a, b) => a.d - b.d);
      const side = sides[0];
      if (side.d > 1.5) return false;
      p.bx = bx;
      p.bz = bz;
      p.u = ((side.u % PERIM) + PERIM) % PERIM;
      p.dirU = Math.cos(p.heading - side.h) >= 0 ? 1 : -1;
      p.y = SIDEWALK_HEIGHT;
      if (!p.speed) p.speed = p.kind === 'jogger' ? 3 : 1.3;
      return true;
    }
    const sx = Math.sin(p.heading), cz = Math.cos(p.heading);
    const alongX = Math.abs(Math.abs(sx) - 1) < 0.05, alongZ = Math.abs(Math.abs(cz) - 1) < 0.05;
    if (!alongX && !alongZ) return false; // in the middle of a turn
    const axis: 'x' | 'z' = alongX ? 'x' : 'z';
    const dir: 1 | -1 = alongX ? (sx > 0 ? 1 : -1) : cz > 0 ? 1 : -1;
    const road = Math.round((axis === 'x' ? p.z : p.x) / BLOCK_SIZE) * BLOCK_SIZE;
    if (Math.abs(road) > CITY_HALF) return false;
    p.axis = axis;
    p.dir = dir;
    p.road = road;
    p.s = axis === 'x' ? p.x : p.z;
    p.laneOff = axis === 'x' ? (p.z - road) * dir : (road - p.x) * dir;
    const top = HOVERBOARD_MODELS.find((b) => b.id === p.boardId)?.maxSpeedKmh ?? 25;
    p.cruise = p.kind === 'hoverboarder' ? Math.max(3, Math.min(top * 0.8, p.onRoad ? 48 : 36) / 3.6) : Math.max(5, p.v || 6);
    p.speed = p.cruise;
    p.turn = null;
    p.planPath = null;
    p.plan = 'straight';
    p.planKey = '';
    p.tu = 0;
    p.stopDone = '';
    p.stopWait = 0;
    p.yieldKey = '';
    p.y = 0;
    return true;
  }

  getPositions(): { x: number; z: number; kind: Kind; heading: number }[] {
    return this.peds.map((p) => ({ x: p.x, z: p.z, kind: p.kind, heading: p.heading }));
  }

  /** People on foot (the autopilot stops for them; riders standing by a post too). */
  getWalkers(): MovingThing[] {
    return this.peds.filter((p) => p.kind === 'walker' || p.kind === 'jogger' || p.stay?.kind === 'charge' || p.offBoard).map((p) => ({ x: p.x, z: p.z, heading: p.heading, speed: p.v }));
  }

  /** Whose boots, wheels and boards go over the ground near a point (tracks in the snow, puddles). */
  treads(x: number, z: number, r: number): Tread[] {
    const out: Tread[] = [];
    for (const p of this.peds) {
      if (Math.abs(p.x - x) > r || Math.abs(p.z - z) > r || p.stumble > 0) continue;
      const foot = p.kind === 'walker' || p.kind === 'jogger' || p.offBoard || p.stay?.kind === 'charge';
      out.push({ key: `p${p.id}`, kind: foot ? 'foot' : p.kind === 'cyclist' ? 'wheels' : 'board', x: p.x, z: p.z, heading: p.heading, speed: p.v || p.speed });
    }
    return out;
  }

  /** Riders (bikes, hoverboards) as moving vehicles for the traffic and the autopilot. */
  getRiders(): MovingThing[] {
    return this.peds.filter((p) => (p.kind === 'cyclist' || p.kind === 'hoverboarder') && p.stay?.kind !== 'charge' && !p.offBoard).map((p) => ({ x: p.x, z: p.z, heading: p.heading, speed: p.v }));
  }

  /** What the city's people are up to (tests, debug): goals chosen so far, gone in, out of doors, now at the lights, in stores, charging… */
  getBrainStats() {
    const now = { walking: 0, toDoor: 0, toStore: 0, inStore: 0, toCar: 0, atLight: 0, crossing: 0, toCharge: 0, charging: 0, toWash: 0, washing: 0, riding: 0 };
    const where: Record<'charging' | 'browsing' | 'car' | 'door', { id: number; x: number; z: number; heading: number }[]> = { charging: [], browsing: [], car: [], door: [] };
    for (const p of this.peds) {
      const at = { id: p.id, x: +p.x.toFixed(2), z: +p.z.toFixed(2), heading: +p.heading.toFixed(2) };
      if (p.stay?.kind === 'charge') where.charging.push(at);
      if (p.stay?.kind === 'browse') where.browsing.push(at);
      if (p.stay?.kind === 'car') where.car.push(at);
      if (p.walk?.then.kind === 'vanish' && p.goal?.kind !== 'car') where.door.push(at);
      if (p.kind === 'walker' || p.kind === 'jogger') {
        now.walking++;
        if (p.stay?.kind === 'light') now.atLight++;
        if (p.crossing) now.crossing++;
        if (p.goal?.kind === 'home' || p.goal?.kind === 'work') now.toDoor++;
        if (p.goal?.kind === 'store') now.toStore++;
        if (p.stay?.kind === 'browse' || (p.goal?.kind === 'store' && p.walk)) now.inStore++;
        if (p.goal?.kind === 'car') now.toCar++;
      } else {
        now.riding++;
        if (p.ride?.kind === 'charge' && !p.stay) now.toCharge++;
        if (p.stay?.kind === 'charge') now.charging++;
        if (p.ride?.kind === 'wash' && !p.washed) now.toWash++;
        if (p.stay?.kind === 'wash') now.washing++;
      }
    }
    return { ...this.brain, goals: { ...this.brain.goals }, now, where };
  }

  /** The people on foot (a store's door opens for those right in front of it; shown from the host's game too). */
  getDoorWalkers(): { x: number; z: number }[] {
    return this.peds.filter((p) => p.kind === 'walker' || p.kind === 'jogger').map((p) => ({ x: p.x, z: p.z }));
  }

  /**
   * Test hooks: the nearest walker (to x, z) goes to `kind` (a door, the
   * nearest TENZA Store, their car); the nearest hoverboarder riding the kerb
   * half of a hover lane goes to charge, or to wash their board. Returns who, or null.
   */
  debugGoal(kind: 'home' | 'work' | 'store' | 'car' | 'charge' | 'wash', x: number, z: number): { id: number; name: string; goal: string } | null {
    let best: Ped | null = null, bd = Infinity;
    for (const p of this.peds) {
      const ok = kind === 'charge' || kind === 'wash'
        ? p.kind === 'hoverboarder' && !p.onRoad && p.laneOff > 0 && !p.hw && !p.ramp && !p.walk && !p.stay
        : p.kind === 'walker' && !p.walk && !p.stay && !p.crossing;
      if (!ok) continue;
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    if (!best) return null;
    const P = (best.persona ??= personaOf(best.id));
    if (kind === 'wash') {
      const g = pickWashGoal(best.x, best.z, 2000);
      if (!g) return null;
      best.ride = g;
      best.junctions = 0;
      best.washed = false;
      best.planKey = '';
      best.planPath = null;
      return { id: best.id, name: P.name, goal: g.site!.id };
    }
    if (kind === 'charge') {
      const g = pickChargeGoal(best.x, best.z, 900);
      if (!g) return null;
      best.ride = g;
      best.junctions = 0;
      best.battery = Math.min(best.battery ?? 1, P.chargeAt * 0.5);
      best.planKey = '';
      best.planPath = null;
      return { id: best.id, name: P.name, goal: g.post?.id ?? 'charge' };
    }
    for (let k = 0; k < 40; k++) {
      const g = pickWalkGoal('walker', P, best.bx, best.bz, Math.random, 0);
      if (g.kind !== kind) continue;
      best.goal = g;
      best.route = undefined;
      return { id: best.id, name: P.name, goal: `${g.kind} ${g.bx},${g.bz}` };
    }
    return null;
  }

  /** Turns, falls and left turns that gave way since the start (tests). */
  getRiderStats() {
    return { ...this.riderStats, bumps: { ...this.bumpStats } };
  }

  /** Shop board ridden by each NPC hoverboarder, autopilot or not (tests). */
  getRiderBoards(): { boardId: number; onRoad: boolean; laneOff: number; cruiseKmh: number; x: number; z: number; heading: number; pilot: 'auto' | 'manual'; turning: boolean; fallen: boolean; v: number }[] {
    return this.peds.filter((p) => p.kind === 'hoverboarder').map((p) => ({
      boardId: p.boardId, onRoad: p.onRoad, laneOff: p.laneOff, cruiseKmh: p.cruise * 3.6, x: p.x, z: p.z, heading: p.heading,
      pilot: p.pilot, turning: Boolean(p.turn), fallen: p.stumbleMax > 2 && p.stumble > 0, v: p.v,
    }));
  }
}

/** Body radius for bumping into people (m). */
function radiusOf(p: Ped): number {
  return onFoot(p) || p.offBoard ? BODY_R : RIDE_R;
}

const onFoot = (p: Ped) => p.kind === 'walker' || p.kind === 'jogger';
/** One of the two is looking elsewhere (the same two always: it depends on who they are). */
const distracted = (a: Ped, b: Ped) => hash01(Math.min(a.id, b.id), 7000 + Math.max(a.id, b.id)) < DISTRACTED;

/** Where a person is going (m/s, world): their heading at their speed (none while down). */
function velocityOf(p: Ped): [number, number] {
  if (p.stumble > 0 || p.stay) return [0, 0];
  const v = p.kind === 'cyclist' || p.kind === 'hoverboarder' ? p.v : p.speed;
  return [Math.sin(p.heading) * v, Math.cos(p.heading) * v];
}

const _at = { x: 0, z: 0 };
const _contacts: Contact[] = [];
const _fallFrame: FallFrame = { tip: 0, crumple: 0, brace: 0, slide: 0, rise: 0, kneel: 0, hit: 0 };
/** A person's fall this frame, or null (staggering or upright). */
function fallOf(p: Ped): FallFrame | null {
  if (!(p.stumble > 0) || p.stumbleMax < 1) return null;
  return Object.assign(_fallFrame, fallFrame(p.stumbleMax - p.stumble, p.stumbleMax, p.fallHard ?? 0.5));
}
