// Autopilot: drives the board through the same physics as the player
// (steer / throttle / brake). It follows a lane-level path from RoutePlanner:
// - GPS route to the waypoint (city streets, ramps, both highway carriageways,
//   rest areas, stations), re-planned when the rider leaves it,
// - without a waypoint: "balade automatique" with the Pro module (the
//   autopilot keeps choosing its own route: streets, turns, highway, exits),
//   only when the rider asks for it; otherwise free roaming (straight on,
//   turns only when asked with A / D, and where the street ends at the city
//   edge, highway loop); A / D always force the next turn in the city,
// - "take the next exit" on the highway,
// - no lane change by itself: behind a slower or stopped vehicle it follows
//   and waits; the rider picks the lane (A / D on the highway, Z / X in town)
//   and it moves over once the car coming from behind in that lane has gone
//   past; in town the rider picks the lane
//   (Z / X): either car lane, or a hover lane, which is two-way (the one on the
//   left is reached across the oncoming lanes once they are clear),
// - speed from curvature, adaptive cruise on vehicles and pedestrians found on
//   the path itself (also in bends), static obstacles, red lights, STOP signs
//   (full stop, then go when the ring road is clear), yielding
//   before left turns, and a recovery
//   manoeuvre (reverse + re-plan) instead of staying stuck forever,
// - sensors all around the board (front, sides, rear): people on foot, the
//   other players, vehicles and riders, fixed obstacles; it slows down past
//   someone on foot right beside it, never backs into what is behind it, and
//   tells the rider (radar of the panel) and when it is blocked.
import { insideYaounde } from '../../data/yaounde';
import { insideDakar } from '../../data/dakar';
import { getSignal, timeToGreen } from '../world/signals';
import { CITY_FENCE, CITY_HALF, ROAD_HALF, distToRoadAxis, isInCityArea } from '../../data/world';
import { HW_LANE_DIVIDER } from '../../data/highway';
import { insideErables } from '../../data/erables';
import { insideResidential } from '../../data/residential';
import { minSpeedAt, speedLimitAt } from '../../data/speedLimits';
import { holdThrottle, steerSpeedFactor, type ControlInput } from './HoverboardPhysics';
import type { LaneView } from '../../ai/CoPilot';
import { gapSpeed, wantedGap } from '../../ai/follow';
import { followSpeed, lookAhead } from './drivingRules';
import {
  CITY_LANE_OFFSET, cornerSpeed, endPose, highwayFrame, laneChangeLength, highwayLaneOffset, highwayLanePoint, highwayOffset, isOnHighwayCarriageway, joinPaths,
  nextHighwayExit, pickRoamTarget, planFree, planHighwayEntry, planRoute, type CityLane, type LanePath, type P, type StopPoint,
} from './RoutePlanner';

export type AutopilotModule = 'basic' | 'advanced' | 'pro';

/** What each autopilot module can do (Basic < Advanced < Pro). */
export interface ModuleFeatures {
  /** How far ahead it sees what is on its way (m); never less than it takes to stop. */
  range: number;
  /** Radar all round the board (rear and sides); Basic: the front only. */
  allAround: boolean;
  /** Lane changes on request (Z / X in town, A / D on the highway), blind spots checked first. */
  laneChange: boolean;
  /** Blind spot filling up during the move: back to the old lane until it is clear. */
  blindAbort: boolean;
  /** Before a turn: lets the vehicle coming up behind on that side go past. */
  turnWatch: boolean;
  /** Obstacle right beside the board: slows down (and, `sideAvoid`, moves away from it in its lane). */
  sideSlow: boolean;
  sideAvoid: boolean;
  /** Top speed over the posted limit: ×1 (Basic), ×1.3 (Advanced), the board's own (Pro). */
  overLimit: number;
  /** "Balade automatique". */
  roam: boolean;
}
export const AP_MODULES: Record<AutopilotModule, ModuleFeatures> = {
  basic: { range: 60, allAround: false, laneChange: false, blindAbort: false, turnWatch: false, sideSlow: false, sideAvoid: false, overLimit: 1, roam: false },
  advanced: { range: 120, allAround: true, laneChange: true, blindAbort: false, turnWatch: true, sideSlow: true, sideAvoid: false, overLimit: 1.3, roam: false },
  pro: { range: 200, allAround: true, laneChange: true, blindAbort: true, turnWatch: true, sideSlow: true, sideAvoid: true, overLimit: Infinity, roam: true },
};

/** `rider`: a bike / hoverboard NPC (narrow: passes 1.25 m away in the other half of a hover lane). */
/**
 * A car turning at a junction: the curve it drives (quadratic Bézier
 * a → b → c, as the traffic moves it), how far along it is (0…1) and the
 * length that parameter is measured against (m).
 */
export interface VehicleTurn { ax: number; az: number; bx: number; bz: number; cx: number; cz: number; t: number; len: number }
export interface NearbyVehicle { /** a car of the traffic: which, how high, seen late (another player's game runs it) */ id?: number; y?: number; late?: boolean; x: number; z: number; heading: number; speed: number; rider?: boolean; turn?: VehicleTurn; /** length and width (m) */ l?: number; w?: number }

/**
 * Where a vehicle will be in `t` seconds at its speed, and its heading then:
 * along the curve when it is turning at a junction (then straight on along
 * the new street), else straight on. (A straight line drawn from a turning
 * car crosses the lanes beside it: the autopilot used to brake hard for cars
 * turning off in front of it, and missed the ones turning across its lane.)
 */
export function predictVehicle(car: NearbyVehicle, t: number): { x: number; z: number; heading: number } {
  const tr = car.turn;
  if (tr && tr.len > 0.1) {
    const u = tr.t + (car.speed * t) / tr.len;
    if (u <= 1) {
      const w = 1 - u;
      const tx = 2 * w * (tr.bx - tr.ax) + 2 * u * (tr.cx - tr.bx), tz = 2 * w * (tr.bz - tr.az) + 2 * u * (tr.cz - tr.bz);
      return {
        x: w * w * tr.ax + 2 * w * u * tr.bx + u * u * tr.cx,
        z: w * w * tr.az + 2 * w * u * tr.bz + u * u * tr.cz,
        heading: Math.hypot(tx, tz) > 1e-6 ? Math.atan2(tx, tz) : car.heading,
      };
    }
    const ex = tr.cx - tr.bx, ez = tr.cz - tr.bz, el = Math.hypot(ex, ez);
    if (el > 1e-6) {
      const over = (u - 1) * tr.len;
      return { x: tr.cx + (ex / el) * over, z: tr.cz + (ez / el) * over, heading: Math.atan2(ex, ez) };
    }
  }
  return { x: car.x + Math.sin(car.heading) * car.speed * t, z: car.z + Math.cos(car.heading) * car.speed * t, heading: car.heading };
}
/** Position on the highway: arc length, offset from the median, direction of travel along s. */
interface HwPos { s: number; off: number; sgn: 1 | -1 }

export interface AutopilotContext {
  x: number;
  z: number;
  /** Height of the board (on the bridge of the interchange, or under it). */
  y?: number;
  heading: number;
  speed: number; // m/s
  boardMaxSpeed: number; // m/s
  /** Board thrust (m/s²), for the speed-holding feed-forward. */
  boardAccel?: number;
  /** Board brakes (m/s² at full brake), to brake just as much as needed. */
  boardBrake?: number;
  /** Board's turn rate at low speed (rad/s): how fast it can take a bend (cornerSpeed). */
  boardSteerRate?: number;
  module: AutopilotModule;
  /** Set speed in town (cruise control value). */
  cruiseKmh: number;
  /** Set speed on the highway. */
  highwayKmh?: number;
  safetyDistance: number;
  highwayLane: 'left' | 'center' | 'right';
  /** Lane driven in town (default: the right-hand car lane). */
  cityLane?: CityLane;
  destination: P | null;
  queuedTurn: 'left' | 'right' | null;
  /** "Balade automatique" asked for by the rider (Pro module, no waypoint). */
  roam?: boolean;
  /** "Take the next exit" requested on the highway (no waypoint). */
  exitRequested?: boolean;
  /** "Take the highway" requested in town (no waypoint): by the quickest ramp. */
  entryRequested?: boolean;
  time: number;
  vehicles: () => NearbyVehicle[];
  pedestrians: () => P[];
  /** Distance along a→b to the first static obstacle (Infinity when clear). */
  staticHit: (a: P, b: P) => number;
  /** Straight line a→b free of static obstacles (for off-road legs). */
  isClear: (a: P, b: P) => boolean;
}

export interface AutopilotOutput {
  control: ControlInput;
  targetKmh: number;
  status: string; // i18n key
  routeIndex: number;
  arrived: boolean;
  turnConsumed: boolean;
  disengage: string | null;
  mode: 'city' | 'highway' | 'route';
  /** Set when a new route was planned (simplified polyline for maps / HUD). */
  plan: P[] | null;
  /** The requested exit was taken (or there was none to take): clear the request. */
  exitDone: boolean;
  /** Ramp being taken (0 south, 1 east, 2 north, 3 west), null otherwise. */
  exitK: number | null;
  /** The requested highway entry is done (on the carriageway) or impossible: clear the request. */
  entryDone: boolean;
  /** Ramp taken to join the highway (0 south, 1 east, 2 north, 3 west), null otherwise. */
  entryK: number | null;
  /** Set when the highway entry was just planned: the ramp and the distance to it (m). */
  entryPlanned: { k: number; dist: number } | null;
  /** Autonomous roaming (Pro without a waypoint). */
  roaming: boolean;
  /** Held up with nowhere to go (obstacle, stopped car, backing off to get free): the rider is told. */
  blocked: boolean;
  /** What is around the board (front, sides, rear). */
  sensors: AutopilotSensors;
  /** Blind spots, left and right: 0 clear, 1 a vehicle there, 2 there and we wanted to move over (waiting / back in our lane). */
  blindSpots: [number, number];
}

/** One side's blind spot: a vehicle beside / just behind in the next lane, or closing in fast from further back. */
export interface BlindSpotSide {
  near: boolean;
  closing: boolean;
}
export interface BlindSpots {
  left: BlindSpotSide;
  right: BlindSpotSide;
}

/** The blind spot zone (m, from the board's centre): from just ahead of it to this far behind. */
export const BLIND_AHEAD = 2.5;
export const BLIND_BEHIND = 9;
/** Further behind, a vehicle closing in reaches the blind spot in less than this (s). */
export const BLIND_CLOSING_S = 3.5;

/**
 * Blind spots, like a car's blind-spot monitor: in the lane next to ours
 * (1.3 to 6.2 m to the side), a vehicle — car, NPC rider, other player —
 * beside the board or just behind it, where a rider looking ahead does not
 * see it; or further back (up to 80 m) one catching up fast, about to be
 * there. Vehicles going the other way do not count (not overtaking us).
 */
export function senseBlindSpots(ctx: Pick<AutopilotContext, 'x' | 'z' | 'heading' | 'vehicles'>, speed: number): BlindSpots {
  const hx = Math.sin(ctx.heading), hz = Math.cos(ctx.heading);
  const lx = hz, lz = -hx; // left of the board
  const out: BlindSpots = { left: { near: false, closing: false }, right: { near: false, closing: false } };
  // On the carriageways: positions along the highway and lanes as they curve (in
  // a bend, a car 50 m behind in the next lane is far off the straight line)
  const me = isOnHighwayCarriageway(ctx.x, ctx.z, ctx.heading) ? highwayOffset(ctx.x, ctx.z) : null;
  const sgnOf = (s: number, h: number) => {
    const t = highwayFrame(s).t;
    return Math.sin(h) * t.x + Math.cos(h) * t.z >= 0 ? 1 : -1;
  };
  const mySgn = me ? sgnOf(me.s, ctx.heading) : 1;
  for (const car of ctx.vehicles()) {
    const rx = car.x - ctx.x, rz = car.z - ctx.z;
    if (Math.abs(rx) > 90 || Math.abs(rz) > 90) continue;
    let lat: number, along: number, same: number;
    if (me && isOnHighwayCarriageway(car.x, car.z, car.heading)) {
      const h = highwayOffset(car.x, car.z);
      lat = -(h.off - me.off) * mySgn; // + = on the left of travel
      along = (h.s - me.s) * mySgn;
      same = sgnOf(h.s, car.heading) === mySgn ? 1 : -1;
    } else {
      lat = rx * lx + rz * lz;
      along = rx * hx + rz * hz;
      same = Math.cos(car.heading - ctx.heading);
    }
    const a = Math.abs(lat);
    if (a < 1.3 || a > 6.2) continue;
    if (same < 0.3 && car.speed > 0.5) continue; // going the other way
    const side = lat > 0 ? out.left : out.right;
    if (along >= -BLIND_BEHIND && along <= BLIND_AHEAD) {
      side.near = true;
      continue;
    }
    if (along < -BLIND_BEHIND && along > -80) {
      const closing = car.speed * Math.max(0, same) - speed;
      if (closing > 1 && (-along - BLIND_BEHIND) / closing < BLIND_CLOSING_S) side.closing = true;
    }
  }
  return out;
}

/** Distance (m) from the board's edge to the nearest thing in each zone, null when clear. */
export interface AutopilotSensors {
  front: number | null;
  right: number | null;
  rear: number | null;
  left: number | null;
  /** Someone on foot in that zone (pedestrian or player). */
  people: { front: boolean; right: boolean; rear: boolean; left: boolean };
}

type Zone = 'front' | 'right' | 'rear' | 'left';
/** The autopilot sees what is on its way (vehicles, players, people, fixed obstacles) this far (m). */
export const AP_SENSOR_RANGE = 200;
/** Board size used by the sensors (m): half length, half width. */
const BOARD_HALF_L = 0.9;
/** From the middle of the board to its nose, for the distance kept behind somebody (as ai/follow leadOf). */
const NOSE = 0.55;
const BOARD_HALF_W = 0.35;
/** How far each zone looks (m) beyond the board: sides, rear (the front grows with speed). */
const SIDE_RANGE = 2.6;
const REAR_RANGE = 5;

/** What is around the board, zone by zone (cheap: run every frame). */
export function senseAround(ctx: Pick<AutopilotContext, 'x' | 'z' | 'heading' | 'vehicles' | 'pedestrians' | 'staticHit'>, speed: number, range = AP_SENSOR_RANGE): AutopilotSensors {
  const hx = Math.sin(ctx.heading), hz = Math.cos(ctx.heading);
  const rgx = -hz, rgz = hx; // right of the board
  // In front: as far as the autopilot's sensors reach (a lane-wide beam)
  const frontRange = range;
  const box = range + 5;
  const out: AutopilotSensors = { front: null, right: null, rear: null, left: null, people: { front: false, right: false, rear: false, left: false } };
  const put = (zone: Zone, d: number, person: boolean) => {
    const v = Math.max(0, d);
    if (out[zone] === null || v < out[zone]!) out[zone] = v;
    if (person) out.people[zone] = true;
  };
  const place = (x: number, z: number, halfW: number, halfL: number, person: boolean) => {
    const rx = x - ctx.x, rz = z - ctx.z;
    const along = rx * hx + rz * hz;
    const lat = rx * rgx + rz * rgz;
    const across = Math.abs(lat) - BOARD_HALF_W - halfW; // gap sideways
    const ahead = along - BOARD_HALF_L - halfL; // gap in front
    const behind = -along - BOARD_HALF_L - halfL; // gap behind
    if (across < 0.9 && ahead > -halfL && ahead < frontRange) put('front', ahead, person);
    else if (across < 0.9 && behind > -halfL && behind < REAR_RANGE) put('rear', behind, person);
    else if (Math.abs(along) < BOARD_HALF_L + halfL + 0.6 && across < SIDE_RANGE) put(lat > 0 ? 'right' : 'left', across, person);
  };
  for (const car of ctx.vehicles()) {
    if (Math.abs(car.x - ctx.x) > box || Math.abs(car.z - ctx.z) > box) continue;
    // Cars ~2 m wide, 4.6 m long; riders (bikes, boards, players) narrow
    place(car.x, car.z, car.rider ? 0.35 : 1, car.rider ? 0.9 : 2.3, false);
  }
  for (const p of ctx.pedestrians()) {
    if (Math.abs(p.x - ctx.x) > box || Math.abs(p.z - ctx.z) > box) continue;
    place(p.x, p.z, 0.3, 0.3, true);
  }
  // Fixed obstacles (walls, poles, rails, parked things): one ray per zone
  const from = { x: ctx.x, z: ctx.z };
  const ray = (dx: number, dz: number, len: number) => ctx.staticHit(from, { x: ctx.x + dx * len, z: ctx.z + dz * len });
  const f = ray(hx, hz, frontRange + BOARD_HALF_L);
  if (f < Infinity) put('front', f - BOARD_HALF_L, false);
  const b = ray(-hx, -hz, REAR_RANGE + BOARD_HALF_L);
  if (b < Infinity) put('rear', b - BOARD_HALF_L, false);
  const r = ray(rgx, rgz, SIDE_RANGE + BOARD_HALF_W);
  if (r < Infinity) put('right', r - BOARD_HALF_W, false);
  const l = ray(-rgx, -rgz, SIDE_RANGE + BOARD_HALF_W);
  if (l < Infinity) put('left', l - BOARD_HALF_W, false);
  return out;
}

export interface NavGuide {
  nextTurn: 'left' | 'right' | 'straight' | 'arrive';
  distToTurn: number;
  remaining: number;
}

const wrap = (a: number) => {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
};

const DECEL = 2.2; // comfortable braking used for planning (m/s²)
/** Easing off before a light about to turn green (m/s²), see the traffic lights. */
const LIGHT_EASE = 1.5;
/** Getting to a light that far (s) after it has turned green. */
const GREEN_MARGIN = 0.8;

export class AutopilotSystem {
  constructor(private rnd: () => number = Math.random) {}

  private path: LanePath | null = null;
  private planKey = '';
  private planLane: AutopilotContext['highwayLane'] | '' = '';
  private roaming = false;
  private exitTarget: P | null = null;
  private exitK: number | null = null;
  private exitLatch = false; // exit done, waiting for the request to be cleared
  // Highway entry asked for in town: target past the ramp, ramp, done (waiting for the request to be cleared)
  private entryTarget: P | null = null;
  private entryK: number | null = null;
  private entryLatch = false;
  private entryPath: LanePath | null = null; // planned with the request, used by the next replan
  private idx = 0; // segment index of the projection
  private summaryIdx = 0;
  private turnAt: P | null = null;
  private turnNear = false;
  private offPathTime = 0;
  // Stuck handling
  private noProgress = 0;
  private staticBlocked = 0;
  private vehicleStuck = 0;
  private recoverT = 0;
  private recoveries: number[] = [];
  private forceReplan = false;
  // Lateral offset from the planned lane (overtaking), + = left of travel
  private latShift = 0;
  private latTarget = 0;
  /** Holding the current highway lane while the path moves over (lane not clear yet). */
  private hwHold = false;
  private latHold = 0;
  // Moving away from an obstacle right beside the board (Pro), + = left of travel
  private sideNudge = 0;
  private nudgeWant = 0;
  // Lanes kept by a module without lane changes (Basic): those it started in
  private lockedCity: CityLane | null = null;
  private lockedHw: AutopilotContext['highwayLane'] | null = null;
  /**
   * A lane change under way (Z / X, A / D): the side it goes to and the old
   * lane (a line, or its highway offset), to go back to while the blind spot
   * on that side fills up.
   */
  private laneMove: { side: 'left' | 'right'; o: P; d: P; hwOff: number | null; age: number; hold: boolean } | null = null;
  private pendingMove: AutopilotSystem['laneMove'] = null;
  // Smooth driving: the speed aimed at now (rises gently), the acceleration
  // asked of the board (changes gradually), braking or not (hysteresis), steering (filtered)
  private vCmd = -1;
  private vCmdSlope = 0;
  private aCmd = 0;
  private braking = false;
  private steerF = 0;
  /** Its line this frame, for the model that may hold the controls (ai/CoPilot); null: nothing to follow. */
  lane: LaneView | null = null;
  // STOP signs: junction being stopped at, time stopped at the line, junction already done
  private signKey = '';
  private signWait = 0;
  private signPassed = '';
  // Light being stopped at firmly (it turned amber close by), until it is green again
  private firmStop = '';
  // Town lane of the current path, and a re-plan asked for to move to another one
  private planCityLane: CityLane = 'outer';
  private laneReplan = false;

  reset() {
    this.path = null;
    this.planKey = '';
    this.planLane = '';
    this.roaming = false;
    this.exitTarget = null;
    this.exitK = null;
    this.exitLatch = false;
    this.entryTarget = null;
    this.entryK = null;
    this.entryLatch = false;
    this.entryPath = null;
    this.idx = 0;
    this.summaryIdx = 0;
    this.turnAt = null;
    this.turnNear = false;
    this.offPathTime = 0;
    this.noProgress = 0;
    this.staticBlocked = 0;
    this.vehicleStuck = 0;
    this.recoverT = 0;
    this.recoveries = [];
    this.forceReplan = false;
    this.latShift = this.latTarget = this.latHold = 0;
    this.hwHold = false;
    this.sideNudge = this.nudgeWant = 0;
    this.lockedCity = null;
    this.lockedHw = null;
    this.signKey = this.signPassed = this.firmStop = '';
    this.signWait = 0;
    this.planCityLane = 'outer';
    this.laneReplan = false;
    this.vCmd = -1;
    this.vCmdSlope = 0;
    this.aCmd = 0;
    this.braking = false;
    this.steerF = 0;
  }

  /** Rider's position along the path: segment index, fraction, lateral error. */
  private project(x: number, z: number) {
    const p = this.path!;
    const n = p.pts.length;
    let best = this.idx, bestD = Infinity, bestT = 0;
    const from = Math.max(0, this.idx - 4), to = Math.min(n - 2, this.idx + 80);
    for (let i = from; i <= to; i++) {
      const a = p.pts[i], b = p.pts[i + 1];
      const dx = b.x - a.x, dz = b.z - a.z;
      const len2 = dx * dx + dz * dz || 1e-6;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / len2));
      const d = Math.hypot(a.x + dx * t - x, a.z + dz * t - z);
      if (d < bestD - 1e-6) {
        bestD = d;
        best = i;
        bestT = t;
      }
    }
    this.idx = best;
    const segLen = p.cum[best + 1] - p.cum[best];
    return { i: best, cum: p.cum[best] + segLen * bestT, lat: bestD };
  }

  private pointAt(cum: number): { p: P; dir: P; i: number } {
    const path = this.path!;
    const c = Math.max(0, Math.min(path.length, cum));
    let i = this.idx;
    while (i < path.pts.length - 2 && path.cum[i + 1] < c) i++;
    while (i > 0 && path.cum[i] > c) i--;
    const a = path.pts[i], b = path.pts[Math.min(i + 1, path.pts.length - 1)];
    const seg = path.cum[Math.min(i + 1, path.pts.length - 1)] - path.cum[i] || 1e-6;
    const t = Math.max(0, Math.min(1, (c - path.cum[i]) / seg));
    const dx = b.x - a.x, dz = b.z - a.z;
    const len = Math.hypot(dx, dz) || 1;
    return { p: { x: a.x + dx * t, z: a.z + dz * t }, dir: { x: dx / len, z: dz / len }, i };
  }

  /** Planning mode: GPS route, exit, autonomous roaming or free roaming. */
  private modeOf(ctx: AutopilotContext): 'dest' | 'exit' | 'entry' | 'roam' | 'free' {
    if (ctx.destination) return 'dest';
    if (this.exitTarget) return 'exit';
    if (this.entryTarget) return 'entry';
    // The autopilot never changes direction by itself unless the rider asked for the "balade automatique"
    return AP_MODULES[ctx.module]?.roam && ctx.roam && !ctx.queuedTurn ? 'roam' : 'free';
  }

  private keyOf(ctx: AutopilotContext): string {
    const mode = this.modeOf(ctx);
    if (mode === 'dest') return `dest:${ctx.destination!.x.toFixed(1)},${ctx.destination!.z.toFixed(1)}`;
    if (mode === 'exit') return `exit:${this.exitTarget!.x},${this.exitTarget!.z}`;
    if (mode === 'entry') return `entry:${this.entryTarget!.x},${this.entryTarget!.z}`;
    return mode === 'roam' ? 'roam' : `free:${ctx.queuedTurn ?? '-'}`;
  }

  /** Next leg of the autonomous roaming, planned from `from`. */
  private roamLeg(ctx: AutopilotContext, from: { x: number; z: number; heading: number }): LanePath | null {
    const opts = { isClear: ctx.isClear, highwayLane: ctx.highwayLane, cityLane: this.planCityLane, roam: true, speed: ctx.speed };
    for (let k = 0; k < 6; k++) {
      const leg = planRoute(from, pickRoamTarget(from, this.rnd), opts);
      if (leg && leg.pts.length > 1) return leg;
    }
    return null;
  }

  private replan(ctx: AutopilotContext): boolean {
    const pose = { x: ctx.x, z: ctx.z, heading: ctx.heading };
    // At speed, free roaming in town plans more junctions ahead (lights seen in time)
    const stopDist = (ctx.speed * ctx.speed) / (2 * 2.8) + 25;
    // Town lane: the one being driven; the rider's new one only when the move
    // to it starts (a plain re-plan never swerves across, e.g. at a stop line)
    const cityLane = this.laneReplan || !this.path ? ctx.cityLane ?? 'outer' : this.planCityLane;
    const opts = { isClear: ctx.isClear, queuedTurn: ctx.queuedTurn, highwayLane: ctx.highwayLane, cityLane, speed: ctx.speed, steps: Math.min(10, Math.max(5, 3 + Math.ceil(Math.max(0, stopDist - 70) / 60))) };
    const mode = this.modeOf(ctx);
    // Changing lane while roaming: same way on, in the new lane
    const roamEnd = mode === 'roam' && this.laneReplan && this.path?.free ? this.path.pts[this.path.pts.length - 1] : null;
    this.laneReplan = false;
    this.planCityLane = cityLane;
    this.roaming = false;
    this.turnAt = null;
    if (roamEnd) {
      this.path = planRoute(pose, roamEnd, { ...opts, roam: true }) ?? this.roamLeg(ctx, pose);
      this.roaming = this.path !== null;
    } else if (mode === 'dest') {
      this.path = planRoute(pose, ctx.destination!, opts);
    } else if (mode === 'exit') {
      this.path = planRoute(pose, this.exitTarget!, { ...opts, roam: true });
    } else if (mode === 'entry') {
      this.path = this.entryPath ?? planRoute(pose, this.entryTarget!, { ...opts, roam: true });
      this.entryPath = null;
    } else {
      this.path = mode === 'roam' ? this.roamLeg(ctx, pose) : null;
      if (this.path) this.roaming = true;
      else {
        const res = planFree(pose, opts);
        this.path = res ? res.path : null;
        this.turnAt = res ? res.turnAt : null;
        this.turnNear = false;
      }
    }
    this.idx = 0;
    this.summaryIdx = 0;
    this.offPathTime = 0;
    this.latShift = this.latTarget = 0;
    return this.path !== null && this.path.pts.length > 1;
  }

  update(dt: number, ctxIn: AutopilotContext): AutopilotOutput {
    const feat = AP_MODULES[ctxIn.module] ?? AP_MODULES.basic;
    this.lane = null;
    // Without lane changes (Basic) the lanes stay those it started in
    if (!feat.laneChange) {
      this.lockedCity ??= ctxIn.cityLane ?? 'outer';
      this.lockedHw ??= ctxIn.highwayLane;
    } else this.lockedCity = this.lockedHw = null;
    const ctx: AutopilotContext = feat.laneChange ? ctxIn : { ...ctxIn, cityLane: this.lockedCity!, highwayLane: this.lockedHw! };
    const out: AutopilotOutput = {
      control: { throttle: 0, brake: 0, steer: 0, jump: false, feetActive: true },
      targetKmh: 0, status: 'ap_status_city', routeIndex: this.summaryIdx, arrived: false, turnConsumed: false, disengage: null,
      mode: ctx.destination ? 'route' : 'city', plan: null, exitDone: false, exitK: null, entryDone: false, entryK: null, entryPlanned: null, roaming: false, blocked: false,
      sensors: { front: null, right: null, rear: null, left: null, people: { front: false, right: false, rear: false, left: false } },
      blindSpots: [0, 0],
    };
    const v = Math.max(0, ctx.speed);
    const sensors = senseAround(ctx, v, feat.range);
    // (Basic: the radar shows the front only)
    out.sensors = feat.allAround ? sensors : { ...sensors, right: null, rear: null, left: null, people: { ...sensors.people, right: false, rear: false, left: false } };
    // Blind spots, measured along the lane (the board is at an angle while it moves over)
    const blindCache = new Map<number, BlindSpots>();
    const blindAlong = (dir: P) => {
      const h = Math.round(Math.atan2(dir.x, dir.z) * 100) / 100;
      let b = blindCache.get(h);
      if (!b) {
        b = senseBlindSpots({ ...ctx, heading: h }, v);
        blindCache.set(h, b);
      }
      return b;
    };
    let laneDir: P = { x: Math.sin(ctx.heading), z: Math.cos(ctx.heading) };
    const blindTaken = (side: 'left' | 'right', dir: P = laneDir) => blindAlong(dir)[side].near || blindAlong(dir)[side].closing;
    let blindWait: 'left' | 'right' | null = null;
    // Side a lateral move towards `p` goes to (seen from the board)
    const sideOf = (p: P): 'left' | 'right' => ((p.x - ctx.x) * Math.cos(ctx.heading) - (p.z - ctx.z) * Math.sin(ctx.heading) > 0 ? 'left' : 'right');

    // --- Exit requests ------------------------------------------------------------------
    if (!ctx.exitRequested) {
      this.exitLatch = false;
      this.exitTarget = null;
      this.exitK = null;
    } else if (!this.exitTarget && !this.exitLatch) {
      const ex = ctx.destination ? null : nextHighwayExit({ x: ctx.x, z: ctx.z, heading: ctx.heading });
      if (ex) {
        this.exitTarget = ex.target;
        this.exitK = ex.k;
      } else {
        this.exitLatch = true; // not on the highway (or GPS route): nothing to do
        out.exitDone = true;
      }
    }
    if (this.exitTarget && (this.exitK === 1 ? insideErables(ctx.x, ctx.z, -30) : this.exitK === 4 ? insideResidential(ctx.x, ctx.z, -30) : Math.max(Math.abs(ctx.x), Math.abs(ctx.z)) < 570)) {
      // Off the highway and on the boulevard (or in Les Érables): carry on
      // without replanning (the exit path already runs 90 m into the city;
      // roaming then extends it).
      this.exitTarget = null;
      this.exitK = null;
      this.exitLatch = true;
      out.exitDone = true;
      this.planKey = this.keyOf(ctx);
      this.roaming = this.modeOf(ctx) === 'roam';
    }

    // --- Highway entry requests (in town) ------------------------------------------------
    if (!ctx.entryRequested) {
      this.entryLatch = false;
      this.entryTarget = null;
      this.entryK = null;
      this.entryPath = null;
    } else if (!this.entryTarget && !this.entryLatch) {
      const en = ctx.destination ? null : planHighwayEntry({ x: ctx.x, z: ctx.z, heading: ctx.heading }, { isClear: ctx.isClear, highwayLane: ctx.highwayLane, cityLane: this.path ? this.planCityLane : ctx.cityLane, speed: ctx.speed });
      if (en) {
        this.entryTarget = en.target;
        this.entryK = en.k;
        this.entryPath = en.path;
        const r = en.path.kind.indexOf('ramp');
        out.entryPlanned = { k: en.k, dist: r >= 0 ? en.path.cum[r] : en.path.length };
      } else {
        this.entryLatch = true; // already on the highway (or GPS route): nothing to do
        out.entryDone = true;
      }
    }
    if (this.entryTarget && this.path && isOnHighwayCarriageway(ctx.x, ctx.z, ctx.heading)) {
      const pr = this.project(ctx.x, ctx.z);
      if (this.path.kind[Math.min(pr.i + 1, this.path.kind.length - 1)] === 'highway') {
        // On the carriageway: carry on along it without replanning (the path
        // runs 300 m on; free roaming then extends it)
        this.entryTarget = null;
        this.entryK = null;
        this.entryLatch = true;
        out.entryDone = true;
        this.planKey = this.keyOf(ctx);
        this.roaming = this.modeOf(ctx) === 'roam';
      }
    }

    // --- Planning ------------------------------------------------------------------
    const key = this.keyOf(ctx);
    let needPlan = !this.path || key !== this.planKey || this.forceReplan;
    // Highway lane chosen by the rider: move over only when the lane is clear behind
    let laneWait = false;
    // Lane every path is planned in meanwhile: the one the board is in while it
    // waits (a path extended or re-planned for another reason used to take it
    // into the new lane at once, next to the car it was waiting for: it braked
    // hard and stopped between the lanes)
    let planCtx = ctx;
    // (two lanes a way: an old 'center' setting is the right lane)
    const laneOf = (l: AutopilotContext['highwayLane']) => (l === 'left' ? 'left' : 'right');
    if (!this.path && isOnHighwayCarriageway(ctx.x, ctx.z, ctx.heading)) {
      // Switched on on the carriageway: first in the lane it is in; over to the
      // rider's one (below) once that is clear, never straight into a car
      const inLane = Math.abs(highwayOffset(ctx.x, ctx.z).off) < HW_LANE_DIVIDER ? 'left' : 'right';
      if (laneOf(ctx.highwayLane) !== inLane) planCtx = { ...ctx, highwayLane: inLane };
    } else if (this.path && this.planLane && laneOf(ctx.highwayLane) !== laneOf(this.planLane)) {
      if (isOnHighwayCarriageway(ctx.x, ctx.z, ctx.heading)) {
        const { s, off } = highwayOffset(ctx.x, ctx.z);
        const side: 1 | -1 = off >= 0 ? 1 : -1;
        const tgt = highwayLaneOffset(side, ctx.highwayLane);
        const f = highwayFrame(s);
        const dir = { x: f.t.x * side, z: f.t.z * side };
        const lp = highwayLanePoint(s, tgt);
        const moveSide = sideOf(lp);
        if (Math.abs(tgt - off) > 1.5 && (!this.laneClear(ctx, lp, dir, -10, 25, v) || blindTaken(moveSide, dir))) {
          laneWait = true;
          planCtx = { ...ctx, highwayLane: this.planLane };
          if (blindTaken(moveSide, dir)) blindWait = moveSide;
        } else {
          needPlan = true;
          // Moving over: the old lane is kept in mind (blind spot watched until it is done)
          if (Math.abs(tgt - off) > 1.5) this.pendingMove = { side: moveSide, o: { x: ctx.x, z: ctx.z }, d: { ...dir }, hwOff: off, age: 0, hold: false };
        }
        // (in town: not at a red light, a path planned from its line would no longer have it)
      } else if (!this.lane || this.lane.stopAt === null) needPlan = true;
    }
    if (!needPlan && this.path!.free) {
      const pr = this.project(ctx.x, ctx.z);
      const rem = this.path!.length - pr.cum;
      const onHw = this.path!.highwaySide !== 0 || isOnHighwayCarriageway(ctx.x, ctx.z, ctx.heading);
      // The path must always reach beyond what it takes to stop (lights, curves)
      const ahead = Math.max(onHw ? 180 : 70, (v * v) / (2 * 2.8) + 25);
      // ...and as far as the sensors see (200 m), to spot what is on it in time
      const sight = Math.max(ahead, AP_SENSOR_RANGE + 20);
      if (this.roaming) {
        if (rem < Math.max(onHw ? 260 : 120, ahead + 40, sight)) {
          // Chain the next leg from the end of this one (no stop, no replanning mid-turn)
          const leg = this.roamLeg(planCtx, endPose(this.path!));
          if (leg) {
            const start = Math.max(0, pr.i - 5);
            this.path = joinPaths(this.path!, start, leg);
            this.idx = Math.max(0, this.idx - start);
            this.summaryIdx = 0;
          } else if (rem < 40) needPlan = true;
        }
      } else if (!this.exitTarget && !this.entryTarget && (rem < ahead || (rem < sight && pr.cum > 40))) needPlan = true;
      // (an exit path runs 90 m into the city: it is never re-planned on the way
      // to the ramp, which would miss it; the exit completes before its end;
      // likewise an entry path, done once on the carriageway)
    }
    if (needPlan) {
      this.planKey = key;
      this.planLane = planCtx.highwayLane;
      this.forceReplan = false;
      if (!this.replan(planCtx)) {
        out.disengage = 'ap_msg_no_path';
        return out;
      }
      this.laneMove = this.pendingMove;
      this.pendingMove = null;
      if (ctx.destination) out.plan = this.path!.summary;
    }
    out.exitK = this.exitK;
    out.entryK = this.entryK;
    out.roaming = this.roaming;
    const path = this.path!;

    // --- Where are we on the path? -----------------------------------------------------
    const pr = this.project(ctx.x, ctx.z);
    const remaining = path.length - pr.cum;
    if (pr.lat > 7) this.offPathTime += dt;
    else this.offPathTime = 0;
    if (this.offPathTime > 1.2) {
      this.forceReplan = true; // pushed off the route (collision, manual input…)
    }
    // Summary index for maps (nearest vertex not behind us)
    const sum = path.summary;
    for (let k = this.summaryIdx; k < Math.min(sum.length - 1, this.summaryIdx + 6); k++) {
      const a = sum[k], b = sum[k + 1];
      const da = Math.hypot(a.x - ctx.x, a.z - ctx.z), db = Math.hypot(b.x - ctx.x, b.z - ctx.z);
      if (db < da || da < 3) this.summaryIdx = k + 1;
      else break;
    }
    out.routeIndex = this.summaryIdx;

    // Queued turn consumed (free roaming)
    if (this.turnAt) {
      const d = Math.hypot(this.turnAt.x - ctx.x, this.turnAt.z - ctx.z);
      if (d < 12) this.turnNear = true;
      if (this.turnNear && d > 16) {
        out.turnConsumed = true;
        this.turnAt = null;
        this.turnNear = false;
      }
    }

    const here = this.pointAt(pr.cum);
    laneDir = here.dir;
    const kindHere = path.kind[Math.min(pr.i + 1, path.kind.length - 1)];
    const onHighway = kindHere === 'highway';
    out.mode = ctx.destination ? 'route' : onHighway || path.highwaySide !== 0 ? 'highway' : 'city';

    // --- Recovery manoeuvre (reverse, then re-plan) -----------------------------------------
    if (this.recoverT > 0) {
      this.recoverT -= dt;
      const tgt = this.pointAt(pr.cum + 6).p;
      const err = wrap(Math.atan2(tgt.x - ctx.x, tgt.z - ctx.z) - ctx.heading);
      if (sensors.rear !== null && sensors.rear < 1.2) {
        // Something right behind: never back into it, wait where we are
        out.control.brake = 1;
        out.status = 'ap_status_rear_blocked';
        out.targetKmh = 0;
        out.blocked = true;
        return out;
      }
      out.control.throttle = -0.7;
      out.control.steer = Math.max(-1, Math.min(1, -err * 1.5)); // (turns the heading towards the target, backing up)
      out.status = 'ap_status_recover';
      out.targetKmh = 0;
      out.blocked = true;
      if (this.recoverT <= 0) this.forceReplan = true;
      return out;
    }

    // --- Blind spot during a lane change --------------------------------------------------------
    // Something comes into the blind spot on the side we are moving to: back
    // to the old lane (held there), and on over once it is clear.
    if (this.laneMove) {
      const lm = this.laneMove;
      lm.age += dt;
      const lD = { x: lm.d.z, z: -lm.d.x };
      const offOld = (q: P) => {
        if (lm.hwOff !== null && isOnHighwayCarriageway(q.x, q.z)) {
          const h = highwayOffset(q.x, q.z);
          const o = highwayLanePoint(h.s, lm.hwOff);
          return (q.x - o.x) * lD.x + (q.z - o.z) * lD.z;
        }
        return (q.x - lm.o.x) * lD.x + (q.z - lm.o.z) * lD.z;
      };
      const far = offOld(this.pointAt(pr.cum + 40).p); // where the new lane is, from the old one
      const mine = offOld({ x: ctx.x, z: ctx.z });
      const done = Math.abs(far) < 0.8 || (Math.abs(mine) >= Math.abs(far) - 0.5 && lm.age > 0.5) || lm.age > 25;
      if (done) {
        if (lm.hold) this.latTarget = 0;
        this.laneMove = null;
      } else if (feat.blindAbort && blindTaken(lm.side, lm.d)) {
        const ldH = Math.max(3.5, Math.min(30, 3 + v * 0.45));
        const laH = this.pointAt(pr.cum + ldH);
        // (the shift is measured to the left of the path, the old lane's offset to the left of it too)
        this.latTarget = -offOld(laH.p);
        lm.hold = true;
        blindWait = lm.side;
      } else if (lm.hold) {
        lm.hold = false;
        this.latTarget = 0;
      }
    }

    // --- Lateral shift (overtaking) ---------------------------------------------------------
    this.latHold = Math.max(0, this.latHold - dt);
    // (back into the lane quickly when the blind spot fills up)
    const shiftRate = (this.laneMove?.hold ? 3.5 : 1.6) * dt;
    this.latShift += Math.max(-shiftRate, Math.min(shiftRate, this.latTarget - this.latShift));
    const left = (d: P): P => ({ x: d.z, z: -d.x });

    // --- Steering (pure pursuit) -------------------------------------------------------------
    const ld = Math.max(3.5, Math.min(30, 3 + v * 0.45));
    const la = this.pointAt(pr.cum + ld);
    // Obstacle right beside the board (Pro): away from it within the lane,
    // until it is passed (not while changing lane)
    {
      const sl = sensors.left, sr = sensors.right;
      if (!feat.sideAvoid || this.laneMove) this.nudgeWant = 0;
      else if (sl !== null && sl < 0.9 && (sr === null || sr > 1.2)) this.nudgeWant = -0.7;
      else if (sr !== null && sr < 0.9 && (sl === null || sl > 1.2)) this.nudgeWant = 0.7;
      else if ((this.nudgeWant < 0 && (sl === null || sl > 1.8)) || (this.nudgeWant > 0 && (sr === null || sr > 1.8))) this.nudgeWant = 0;
      const nr = 1.2 * dt;
      this.sideNudge += Math.max(-nr, Math.min(nr, this.nudgeWant - this.sideNudge));
    }
    const shiftNow = this.latShift + this.sideNudge;
    const target = { x: la.p.x + left(la.dir).x * shiftNow, z: la.p.z + left(la.dir).z * shiftNow };
    const desired = Math.atan2(target.x - ctx.x, target.z - ctx.z);
    const err = wrap(desired - ctx.heading);
    // (a light filter: no twitching of the board from one frame to the next)
    // Pure pursuit: the turn rate that brings the board onto the aim point
    // (2 v sin(err) / ld, which also holds a bend at its exact curvature),
    // turned into steering by what the board turns per unit of steering at
    // this speed. Equally steady at 20 and 380 km/h, so bends need no slowing
    // down; at walking pace it still turns on the spot towards the path.
    const perSteer = Math.max(0.05, (ctx.boardSteerRate ?? 2.3) * steerSpeedFactor(v));
    const yawCmd = Math.sin(err) * Math.max((2 * v) / ld, 1.6);
    const steerRaw = Math.max(-1, Math.min(1, -yawCmd / perSteer));
    this.steerF += (steerRaw - this.steerF) * Math.min(1, dt * 12);
    out.control.steer = this.steerF;

    // --- Speed planning -------------------------------------------------------------------------
    // Set speeds are followed exactly, up to what the board can do: above the
    // posted limits when the rider sets it so ("Vitesse des panneaux" / N
    // brings them back). The sensors look as far as it takes to stop.
    const cityKmh = Math.max(3, ctx.cruiseKmh);
    const hwKmh = Math.max(20, ctx.highwayKmh ?? 110);
    // What the signs say here: 50 in town, 70 on the access road, the slip
    // roads and the way down to Les Érables (50 round the loops), on the
    // highway 110 in the right lane and 220 in the left one, 30 in the rest areas and in Les Érables
    const posted = speedLimitAt(ctx.x, ctx.z, ctx.y);
    // The access road: 45 km/h at the gate's junction, up to its limit over 100 m
    const rampKmh = Math.min(Math.max(posted, 45), 45 + 25 * Math.max(0, Math.min(1, (ctx.x - (CITY_FENCE + 20)) / 100)));
    let capKmh = onHighway ? hwKmh : kindHere === 'ramp' ? Math.min(rampKmh, hwKmh) : kindHere === 'rest' ? Math.min(25, hwKmh) : cityKmh;
    if (kindHere === 'offroad') capKmh = 12;
    // Over the posted limit: not with Basic, up to +30 % with Advanced
    capKmh = Math.min(capKmh, posted * feat.overLimit);
    // The highway's left lane is for 110 km/h and more (220 at most): there, never slower (if the board can)
    if (onHighway) capKmh = Math.max(capKmh, Math.min(minSpeedAt(ctx.x, ctx.z), ctx.boardMaxSpeed * 3.6 * 0.98));
    let target_ = Math.min(capKmh / 3.6, ctx.boardMaxSpeed * 0.98);
    let status = ctx.destination ? (onHighway ? 'ap_status_route_highway' : 'ap_status_route_city') : onHighway ? 'ap_status_highway' : 'ap_status_city';
    if (this.roaming && !onHighway) status = 'ap_status_roam';
    if (this.exitTarget) status = 'ap_status_exit';
    if (this.entryTarget) status = 'ap_status_entry';
    if (kindHere === 'offroad') status = 'ap_status_join';
    if (ctx.queuedTurn && !ctx.destination && !onHighway) status = ctx.queuedTurn === 'left' ? 'ap_status_turn_left' : 'ap_status_turn_right';

    // Bends (as fast as this board can turn: no slowing down for comfort) and
    // the stop at the destination
    const horizon = Math.min(700, (v * v) / (2 * DECEL) + 25);
    const steerRate = ctx.boardSteerRate ?? 2.3;
    for (let j = pr.i + 1; j < path.pts.length && path.cum[j] - pr.cum < horizon; j++) {
      const d = Math.max(0, path.cum[j] - pr.cum - 1);
      const lim = Math.min(path.vmax[j], cornerSpeed(path.curv[j], steerRate, path.kind[j]));
      const allowed = Math.sqrt(lim * lim + 2 * DECEL * d);
      if (allowed < target_) target_ = allowed;
    }
    if (path.kind[pr.i + 1] === 'uturn' || path.kind[Math.min(pr.i + 4, path.kind.length - 1)] === 'uturn') status = 'ap_status_uturn';

    // Obstacles found on the path ahead (vehicles, pedestrians), also in bends
    // Everything on the path up to 200 m (further at very high speed: what it takes to stop)
    const range = Math.min(400, Math.max(feat.range, lookAhead(v), ctx.safetyDistance + 20));
    // Highway coordinates (arc length s, offset from the median, direction
    // of travel along s): on the carriageways, where the others will be is
    // predicted along the highway, bends included, not on a straight line (that
    // put the car in the next lane across our path in every bend, and the
    // autopilot braked for it).
    const nearHw = onHighway || path.highwaySide !== 0 || (!isInCityArea(ctx.x, ctx.z) && !insideYaounde(ctx.x, ctx.z) && !insideDakar(ctx.x, ctx.z));
    const hwOf = (q: P, dir: P): HwPos | null => {
      if (!nearHw || !isOnHighwayCarriageway(q.x, q.z, Math.atan2(dir.x, dir.z))) return null;
      const h = highwayOffset(q.x, q.z);
      const f = highwayFrame(h.s);
      return { s: h.s, off: h.off, sgn: dir.x * f.t.x + dir.z * f.t.z >= 0 ? 1 : -1 };
    };
    const wrapS = (d: number) => d; // (the highway is a line: distances along it as they are)
    const lookPts: { p: P; d: number; dir: P; box: boolean; hw: HwPos | null }[] = [];
    const inBox = (q: P) => Math.max(Math.abs(q.x), Math.abs(q.z)) < CITY_HALF + ROAD_HALF && distToRoadAxis(q.x) < ROAD_HALF && distToRoadAxis(q.z) < ROAD_HALF;
    for (let j = pr.i + 1; j < path.pts.length; j++) {
      const d = path.cum[j] - pr.cum;
      if (d > range) break;
      if (d < 0.5) continue;
      const a = path.pts[j - 1], b = path.pts[j];
      const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      const dir = { x: (b.x - a.x) / len, z: (b.z - a.z) / len };
      const sh = this.latShift + this.sideNudge;
      const q = { x: b.x + left(dir).x * sh, z: b.z + left(dir).z * sh };
      lookPts.push({ p: q, d, dir, box: inBox(q), hw: hwOf(q, dir) });
    }
    const gapNeed = 4 + v * 0.55 + Math.min(ctx.safetyDistance, onHighway ? 60 : 20) * 0.15;
    // Behind somebody going our way: the distance the player asked for, bumper to bumper (coming up to them it eased
    // off from 500 m behind, and never rode at the high speeds asked for)
    const keepGap = (lead: number) => wantedGap(ctx.safetyDistance, lead), brakes = (ctx.boardBrake ?? 8) * 0.9;
    let trail = false;
    // A vehicle ahead going our way holds us up only if we would catch up with
    // it while still in its lane: the one we are moving out of the lane of (a
    // lane change to overtake it) is passed at speed, not followed (that made
    // the autopilot slow down, even stop, at every lane change). Through a
    // bend it stays a lead (where it goes is not known).
    const catchesUp = (car: NearbyVehicle, from: number, chw: HwPos | null): boolean => {
      const latM = car.rider ? 1.3 : 2.3;
      const vUs = Math.max(v, 1);
      for (let k = from; k < lookPts.length; k++) {
        const lp = lookPts[k];
        const t = lp.d / vUs;
        let along: number, lat: number;
        if (chw && lp.hw) {
          // Along the ring (bends included)
          if (lp.hw.sgn !== chw.sgn) return true;
          along = wrapS((lp.hw.s - (chw.s + chw.sgn * car.speed * t)) * chw.sgn);
          lat = lp.hw.off - chw.off;
        } else {
          const q = predictVehicle(car, t);
          const qdx = Math.sin(q.heading), qdz = Math.cos(q.heading);
          if (lp.dir.x * qdx + lp.dir.z * qdz < 0.9) return true;
          const ax = lp.p.x - q.x, az = lp.p.z - q.z;
          along = ax * qdx + az * qdz; // > 0: we would be ahead of it there
          lat = -ax * qdz + az * qdx;
        }
        if (along > 3) return false;
        if (along > -(gapNeed + 3) && Math.abs(lat) < latM) return true;
      }
      return true;
    };
    let vehicleLimited = false;
    // Driving along a lane with the traffic (not joining it from a ramp, a junction or off-road)
    const cruising = kindHere === 'highway' || kindHere === 'lane';
    let leadAhead: { d: number; v: number } | null = null;
    let leadAligned = true; // the nearest blocking vehicle drives along our path (a queue)
    const hx = Math.sin(ctx.heading), hz = Math.cos(ctx.heading);
    for (const car of ctx.vehicles()) {
      const fast = car.speed > 18; // highway traffic
      const reach = range + 30 + (fast ? car.speed * 6 : 0);
      if (Math.abs(car.x - ctx.x) > reach || Math.abs(car.z - ctx.z) > reach) continue;
      const rx = car.x - ctx.x, rz = car.z - ctx.z;
      const notAhead = rx * hx + rz * hz < 2; // beside or behind us
      // A car behind us in our own lane follows us: it is not ours to yield to.
      if (notAhead && Math.abs(-rx * hz + rz * hx) < 2 && Math.cos(car.heading - ctx.heading) > 0.95) continue;
      // Nor one coming up behind in a lane beside ours, the same way, while we
      // drive along a lane (moving over into its lane included): braking for it
      // only makes things worse. Whether to move over is the lane change's
      // business (lane clear before it starts, blind spot during it with Pro).
      // Joining from a ramp or a junction (into or across its lane) still yields.
      if (notAhead && cruising && Math.cos(car.heading - ctx.heading) > 0.87 && Math.abs(-rx * hz + rz * hx) < 9) continue;
      const cdx = Math.sin(car.heading), cdz = Math.cos(car.heading);
      const chw = hwOf(car, { x: cdx, z: cdz });
      let hitD = Infinity, hitV = 0, hitAlong = 1, behind = false;
      const back = (car.l ?? (car.rider ? 0.9 : 4.5)) / 2 + NOSE; // from its middle to its bumper, and our nose
      if (fast) {
        // Exact time for the car to reach each point of our path (a fast car
        // travels 15-30 m between the city probes below, too coarse). Joining or
        // crossing its lane needs a real gap: we go only if we get there well
        // before it (3 s), or once it has gone past.
        for (let k = 0; k < lookPts.length; k++) {
          const lp = lookPts[k];
          let a: number, lat: number, along: number;
          if (chw && lp.hw) {
            // Both on the carriageways: along the ring, lanes as they curve
            a = wrapS((lp.hw.s - chw.s) * chw.sgn);
            lat = lp.hw.off - chw.off;
            along = lp.hw.sgn === chw.sgn ? 1 : -1;
          } else {
            const ax = lp.p.x - car.x, az = lp.p.z - car.z;
            a = ax * cdx + az * cdz;
            lat = -ax * cdz + az * cdx;
            along = Math.cos(car.heading - Math.atan2(lp.dir.x, lp.dir.z));
          }
          if (a < -6) continue;
          if (Math.abs(lat) > 2.6) continue;
          const tc = Math.max(0, a) / car.speed;
          // A lead is already at (or past) that point; one still coming up to
          // it (joining the carriageway in front of it) needs a real gap
          if (along > 0.7 && !notAhead && a < 4) {
            // Ahead of us and going our way: a lead vehicle to follow (unless we are moving out of its lane)
            if (lp.d < hitD && catchesUp(car, k, chw)) { hitD = Math.max(0, lp.d - a - back); hitV = car.speed * along; hitAlong = along; behind = true; }
            break;
          }
          if (tc > 7) continue;
          const earliest = (-v + Math.sqrt(v * v + 5 * lp.d)) / 2.5; // if we accelerated (2.5 m/s²)
          const atSpeed = v > 0.5 ? lp.d / v : Infinity;
          const gone = earliest > tc + 1.2 + 6 / car.speed; // it will have passed
          const clearFirst = atSpeed < tc - 3; // we will be well past first
          if (!gone && !clearFirst) {
            if (lp.d < hitD) { hitD = lp.d; hitV = 0; hitAlong = along; behind = false; }
            break;
          }
        }
      } else {
        // Where the car is now and where it will be in 1 s and 2 s: a car about
        // to cross or merge into the path is treated as already there (yield).
        const probes = car.speed > 1 ? [0, 0.5, 1, 2] : [0];
        let passing = false; // a lead we are moving out of the lane of: not ours to follow
        for (const tp of probes) {
          if (passing) break;
          // (on the carriageways, along the ring: the bends are followed; at a
          // junction, along the curve of the turn)
          const qp = chw && tp > 0 ? { ...highwayLanePoint(chw.s + chw.sgn * car.speed * tp, chw.off), heading: car.heading } : predictVehicle(car, tp);
          const qx = qp.x, qz = qp.z;
          for (let k = 0; k < lookPts.length; k++) {
            const lp = lookPts[k];
            // Wider margin inside intersections, where cars turn across the path
            if (Math.hypot(qx - lp.p.x, qz - lp.p.z) < (car.rider ? (lp.box ? 1.4 : 0.95) : lp.box ? 3.4 : 2.3)) {
              // Predicted conflicts only matter if we would get there at about the same time
              if (tp > 0 && lp.d / Math.max(v, 1.5) > tp + 1.2) break;
              const along = Math.cos(qp.heading - Math.atan2(lp.dir.x, lp.dir.z));
              if (along > 0.7 && !notAhead && !lp.box && !catchesUp(car, k, chw)) {
                passing = true;
                break;
              }
              // A car already ahead going our way is a lead to follow; one coming
              // from beside / behind into our path gets the right of way.
              const vObj = tp === 0 ? Math.max(0, car.speed * along) : along > 0.7 && !notAhead ? car.speed * along : 0;
              // (a lead: how far its back is now, as it moves, not in steps of the
              // path points 2 m apart, which made the speed asked jump)
              const lead = along > 0.7 && (tp === 0 || !notAhead);
              const dHit = lead ? Math.max(0, lp.d + (qx - lp.p.x) * lp.dir.x + (qz - lp.p.z) * lp.dir.z - car.speed * along * tp - back) : lp.d;
              if (dHit < hitD) {
                hitD = dHit;
                hitV = vObj;
                hitAlong = along;
                behind = lead;
              }
              break;
            }
          }
        }
      }
      if (hitD < Infinity) {
        const allowed = behind ? gapSpeed(hitD, hitV, keepGap(hitV), brakes) : followSpeed(hitD, hitV, gapNeed);
        if (!leadAhead || hitD < leadAhead.d) {
          leadAhead = { d: hitD, v: hitV };
          leadAligned = hitAlong > 0.85;
        }
        if (allowed < target_) {
          target_ = allowed;
          vehicleLimited = true;
          trail = behind;
          status = 'ap_status_acc';
        }
      }
    }
    const pedRange = Math.min(400, Math.max(feat.range, (v * v) / 6 + 8));
    for (const ped of ctx.pedestrians()) {
      const px = ped.x - ctx.x, pz = ped.z - ctx.z;
      if (Math.abs(px) > pedRange + 6 || Math.abs(pz) > pedRange + 6) continue;
      // (beside the board, its nose already past them: going on leaves them behind; waiting there, they walked into it)
      const beside = px * Math.sin(ctx.heading) + pz * Math.cos(ctx.heading) < 0.3 && Math.abs(px * Math.cos(ctx.heading) - pz * Math.sin(ctx.heading)) > 0.95;
      for (const lp of lookPts) {
        if (lp.d > pedRange) break;
        if (beside && lp.d < 4) continue;
        const dp = Math.hypot(ped.x - lp.p.x, ped.z - lp.p.z);
        if (dp < 1.6) {
          // On the path: stop before them
          const allowed = Math.sqrt(2 * 3 * Math.max(0, lp.d - 3.5));
          if (allowed < target_) {
            target_ = allowed;
            status = 'ap_status_pedestrian';
          }
          break;
        }
        if (dp < 3.2) {
          // On the roadway next to the path (about to cross): slow right down
          const allowed = Math.max(3.2, Math.sqrt(2 * 3 * Math.max(0, lp.d - 3)));
          if (allowed < target_) {
            target_ = allowed;
            status = 'ap_status_pedestrian';
          }
          break;
        }
      }
    }
    // Someone on foot right beside the board (sensors): walking pace until past them
    if ((sensors.people.left && sensors.left !== null && sensors.left < 0.8) || (sensors.people.right && sensors.right !== null && sensors.right < 0.8)) {
      if (target_ > 3.5) {
        target_ = 3.5;
        status = 'ap_status_side_person';
      }
    }
    // Obstacle right beside the board (vehicle, pole, wall…), Advanced and Pro: slows right down
    if (feat.sideSlow) {
      const tight = (d: number | null, person: boolean) => d !== null && !person && d < 0.45;
      if ((tight(sensors.left, sensors.people.left) || tight(sensors.right, sensors.people.right)) && target_ > 4) {
        target_ = 4;
        status = 'ap_status_side_obstacle';
      }
    }
    // Vehicles behind: on a straight road they are their own business (they
    // follow or overtake); before a turn (Advanced, Pro) the one coming up
    // behind on that side goes past first, as it would cut across the turn
    if (feat.turnWatch) {
      let jT = -1;
      for (let j = pr.i + 1; j < path.pts.length && path.cum[j] - pr.cum < 45; j++) {
        if (path.kind[j] === 'turn' || path.kind[j] === 'uturn') {
          jT = j;
          break;
        }
      }
      const dTurn = jT >= 0 ? path.cum[jT] - pr.cum : Infinity;
      if (dTurn > 1.5 && dTurn < 45) {
        const mark = path.turns.find((t) => t.index >= jT);
        const onRight = mark?.turn === 'right';
        const hx = Math.sin(ctx.heading), hz = Math.cos(ctx.heading);
        let wait = false;
        for (const car of ctx.vehicles()) {
          const rx = car.x - ctx.x, rz = car.z - ctx.z;
          const along = rx * hx + rz * hz, lat = rx * -hz + rz * hx; // lat > 0: on the right
          if (along > 3 || along < -50 || (onRight ? lat < 0.8 || lat > 12 : lat > -0.8 || lat < -12)) continue;
          if (Math.sin(car.heading) * hx + Math.cos(car.heading) * hz < 0.7) continue; // not going our way
          const closing = car.speed - v;
          if (along > -8 || (closing > 0.5 && -along / closing < 4)) {
            wait = true;
            break;
          }
        }
        if (wait) {
          // Eases off so it goes by sooner, and never starts the turn before it has
          const allowed = Math.min(dTurn > 3 ? Math.sqrt(2 * 2.8 * (dTurn - 3)) : 0, Math.max(3, v - 1));
          if (allowed < target_) {
            target_ = allowed;
            status = 'ap_status_turn_wait';
          }
        }
      }
    }
    // Static obstacles along the path, as far as the module sees (200 m with Pro)
    let staticLimited = false;
    {
      let acc = 0;
      let from: P = { x: ctx.x, z: ctx.z };
      const staticRange = Math.max(feat.range, (v * v) / 5 + 30);
      for (let j = pr.i + 1; j < path.pts.length && acc < staticRange; j++) {
        const to = path.pts[j];
        const segLen = Math.hypot(to.x - from.x, to.z - from.z);
        if (segLen < 0.2) continue;
        const hit = ctx.staticHit(from, to);
        if (hit < Infinity) {
          const dS = acc + hit;
          const allowed = Math.sqrt(2 * 3 * Math.max(0, dS - 1.2));
          if (allowed < target_) {
            target_ = allowed;
            staticLimited = dS < 25; // held up by it (a far one only slows the approach)
            status = 'ap_status_acc';
          }
          break;
        }
        acc += segLen;
        from = to;
      }
    }
    // Traffic lights, STOP signs and yielding before left turns
    let redWait = false;
    if (this.signPassed) {
      const [sx, sz] = this.signPassed.split(',').map(Number);
      if (Math.hypot(ctx.x - sx, ctx.z - sz) > 40) this.signPassed = '';
    }
    let firmStop = '', heldAt: number | null = null;
    for (const st of path.stops) {
      const dStop = path.cum[st.index] - pr.cum;
      // (stopped just past the line: that light / STOP still holds us; never in the junction)
      const passed = v < 0.6 ? -2.5 : -1;
      if (dStop < passed) continue;
      if (dStop > Math.max(80, (v * v) / (2 * LIGHT_EASE) + 40)) break;
      if (st.sign) {
        // STOP sign: full stop at the line (1 s), then go when the road it gives way to is clear
        const key = `${st.ix},${st.iz}`;
        if (this.signPassed === key) continue;
        if (this.signKey !== key) {
          this.signKey = key;
          this.signWait = 0;
        }
        if (dStop < 2.5 && v < 0.2) this.signWait += dt; // really stopped
        if (this.signWait >= 1.2 && this.junctionClear(ctx, st)) {
          this.signPassed = key;
          this.signWait = 0;
          continue;
        }
        const allowed = dStop > 0.6 ? Math.sqrt(2 * 2.8 * (dStop - 0.6)) : 0;
        heldAt = path.cum[st.index];
        if (dStop > passed + 0.5 && allowed < target_) {
          target_ = allowed;
          redWait = true;
          status = this.signWait >= 1.2 ? 'ap_status_stop_wait' : 'ap_status_stop_sign';
        }
        break;
      }
      const sig = getSignal(st.ix, st.iz, st.axis, ctx.time);
      // (flashing amber: through slowly, giving way: held back only while something is in the junction)
      let hold = sig === 'red' || (sig === 'yellow' && dStop > v * 1.8) || (sig === 'flash' && dStop > 3 && v > 5);
      if (!hold && st.left && dStop < 14) {
        // Oncoming traffic about to cross the left turn
        const vehs = ctx.vehicles();
        for (const car of vehs) {
          const dx = st.ix - car.x, dz = st.iz - car.z;
          const d = Math.hypot(dx, dz);
          if (d > 45 || d < 4) continue;
          const toward = (dx * Math.sin(car.heading) + dz * Math.cos(car.heading)) / d;
          const ourDir = here.dir;
          const opposite = Math.sin(car.heading) * ourDir.x + Math.cos(car.heading) * ourDir.z < -0.7;
          if (toward > 0.8 && opposite && car.speed > 1) {
            hold = true;
            status = 'ap_status_yield';
            break;
          }
        }
      }
      if (hold) heldAt = path.cum[st.index];
      if (hold && dStop > passed + 0.5) {
        const dLine = Math.max(0, dStop - 0.6);
        const firm = Math.sqrt(2 * 2.8 * dLine); // the usual stop at the line
        let allowed = firm;
        const key = `${st.ix},${st.iz}`;
        // (turned amber close by: a firm stop, finished as such once red)
        if (sig === 'yellow' && firm < target_) firmStop = key;
        else if (sig === 'red') {
          // The lights' timing is known (a green wave at 42 km/h: at 50 km/h
          // each light was still red on arrival, so the board braked hard and
          // pulled away again at every junction). Easing off gently
          // (LIGHT_EASE): when the light turns green before the board gets
          // there that way, it glides up to the line and goes through as it
          // turns green, keeping its momentum (the fastest speed from which it
          // gets there no earlier than that); otherwise a gentle stop.
          const T = timeToGreen(st.ix, st.iz, st.axis, ctx.time) + GREEN_MARGIN;
          allowed = dLine >= 0.5 * LIGHT_EASE * T * T ? dLine / T + 0.5 * LIGHT_EASE * T : Math.sqrt(2 * LIGHT_EASE * dLine);
          if (this.firmStop === key) {
            firmStop = key;
            allowed = Math.max(allowed, firm);
          }
          // ... and never speeding up only to slow down again: at most the
          // steady speed that gets there just then (rides the green wave), or
          // the speed it is at (towards a light that stays red for long)
          const steady = dLine / T;
          allowed = Math.min(allowed, Math.max(steady >= 1.5 ? steady : 0, v));
        }
        if (allowed < target_) {
          target_ = allowed;
          redWait = true;
          if (status !== 'ap_status_yield') status = 'ap_status_red_light';
        }
      }
      // Green: on through it, the next light ahead counts already (gliding up
      // to it from here rather than speeding up first)
      if (hold) break;
    }
    this.firmStop = firmStop;
    this.lane = {
      path, at: pr.cum, stopAt: heldAt, city: Math.min(cityKmh, posted * feat.overLimit) / 3.6, highway: hwKmh / 3.6,
      plain: !this.laneMove && this.latTarget === 0 && Math.abs(this.latShift) < 0.05 && Math.abs(this.sideNudge) < 0.05 && pr.lat < 3 && kindHere !== 'offroad' && kindHere !== 'uturn',
    };

    // --- No lane change by itself ----------------------------------------------------------------
    // Behind a slower or stopped vehicle it follows and waits (told when it is
    // blocked): the lane is the rider's choice (A / D on the highway, Z / X in
    // town). A shift out of the lane is only ever taken back.
    if (this.latTarget !== 0 && !this.laneMove?.hold && this.laneFree(ctx, 0, here, -12, 30, v)) this.latTarget = 0;
    const turnSoon = path.kind.slice(pr.i, Math.min(path.kind.length, pr.i + 25)).some((k) => k !== 'lane');
    // Queue at a light further ahead (not green) or at a STOP sign: wait in line, never pass the queue
    const queueAhead = path.stops.some((st) => {
      const d = path.cum[st.index] - pr.cum;
      return d > -2 && d < 150 && (st.sign || getSignal(st.ix, st.iz, st.axis, ctx.time) !== 'green');
    });
    // Stopped by a vehicle that does not move either (it may be waiting for us):
    // a car across our path (turning in the box…) counts even with a red light ahead.
    const across = leadAhead !== null && !leadAligned && leadAhead.d < 12;
    if (vehicleLimited && v < 0.35 && !redWait && (!queueAhead || across)) this.vehicleStuck += dt * (across ? 2.5 : 1);
    else this.vehicleStuck = Math.max(0, this.vehicleStuck - dt * 2);

    // Town lane picked by the rider (Z / X): re-plan in that lane once on a
    // straight stretch, when the target lane is clear (car coming from behind,
    // or the oncoming traffic when crossing to the left-hand hover lane).
    const wantLane = ctx.cityLane ?? 'outer';
    if (wantLane !== this.planCityLane && !this.forceReplan) {
      const inBoxNow = distToRoadAxis(ctx.x) < ROAD_HALF + 2 && distToRoadAxis(ctx.z) < ROAD_HALF + 2;
      if (onHighway) {
        // On the highway: only the town parts of the route change
        this.forceReplan = true;
        this.laneReplan = true;
      } else if (kindHere !== 'lane' || turnSoon || inBoxNow || (ctx.destination !== null && remaining < 60)) {
        status = 'ap_status_lane_pending';
      } else {
        const from = CITY_LANE_OFFSET[this.planCityLane], to = CITY_LANE_OFFSET[wantLane];
        const r = { x: -here.dir.z, z: here.dir.x };
        const target = { x: here.p.x + r.x * (to - from), z: here.p.z + r.z * (to - from) };
        const crossing = Math.sign(from) !== Math.sign(to);
        const moveSide: 'left' | 'right' = to - from > 0 ? 'right' : 'left';
        // Room before the next junction: the move is made before its stop line,
        // smoothly at this speed; too short (just before a junction) → right
        // after the junction instead of swerving across (and braking for it)
        let dBox = Infinity;
        for (let j = pr.i + 1; j < path.pts.length && path.cum[j] - pr.cum < 90; j++) {
          const q = path.pts[j];
          if (Math.max(Math.abs(q.x), Math.abs(q.z)) < CITY_HALF + ROAD_HALF && distToRoadAxis(q.x) < ROAD_HALF && distToRoadAxis(q.z) < ROAD_HALF) {
            dBox = path.cum[j] - pr.cum;
            break;
          }
        }
        if (dBox - 4.6 < Math.max(7, Math.abs(to - from) * 1.3, Math.min(laneChangeLength(v, to - from), 26))) {
          if (!redWait) status = 'ap_status_lane_pending';
        } else if (crossing && !this.oncomingClear(ctx, here, v)) {
          laneWait = true;
          status = 'ap_status_lane_oncoming';
        } else if (!this.laneClear(ctx, target, here.dir, -10, 25, v) || blindTaken(moveSide)) {
          laneWait = true;
          if (blindTaken(moveSide)) blindWait = moveSide;
        } else {
          this.forceReplan = true;
          this.laneReplan = true;
          // The old lane, kept in mind until the move is done (blind spot watched)
          this.pendingMove = { side: moveSide, o: { x: ctx.x, z: ctx.z }, d: { ...here.dir }, hwOff: null, age: 0, hold: false };
        }
      }
    }

    // Lane change built into the path on the highway (moving over for a ramp,
    // a U-turn gap…) and a car coming up in that lane: the board keeps its lane
    // and its speed (no slowing down) until the lane is clear, then moves over.
    let holding = false;
    if (onHighway && (this.latTarget === 0 || this.hwHold)) {
      const now = highwayOffset(ctx.x, ctx.z);
      const soon = this.pointAt(pr.cum + 35).p;
      if (isOnHighwayCarriageway(soon.x, soon.z)) {
        const later = highwayOffset(soon.x, soon.z);
        const settled = Math.abs(Math.abs(now.off) - 3.6) < 1 || Math.abs(Math.abs(now.off) - 9.6) < 1 || Math.abs(Math.abs(now.off) - 6.6) < 1;
        const rampSide = sideOf(highwayLanePoint(now.s, later.off));
        if (settled && Math.sign(later.off) === Math.sign(now.off) && Math.abs(later.off - now.off) > 2.5
          && (!this.laneClear(ctx, highwayLanePoint(now.s, later.off), here.dir, -8, 20, v) || blindTaken(rampSide))) {
          if (blindTaken(rampSide)) blindWait = rampSide;
          // Kept in the lane it is in: shifted (to the left of the path) by as
          // much as the path has moved over, where the board aims
          const ldH = Math.max(3.5, Math.min(30, 3 + v * 0.45));
          const aim = this.pointAt(pr.cum + ldH).p;
          const aimOff = isOnHighwayCarriageway(aim.x, aim.z) ? highwayOffset(aim.x, aim.z).off : now.off;
          this.latTarget = Math.abs(aimOff) - Math.abs(now.off);
          this.hwHold = true;
          holding = true;
          laneWait = true;
        }
      }
    }
    if (this.hwHold && !holding) {
      // Clear (or nothing to move over for any more): on over
      this.hwHold = false;
      this.latTarget = 0;
    }
    if (laneWait && status !== 'ap_status_lane_oncoming') status = 'ap_status_lane_wait';
    if (blindWait) status = 'ap_status_blind_spot';
    // Blind spots for the HUD (like the lights in a car's mirrors)
    out.blindSpots = feat.laneChange ? [
      blindWait === 'left' ? 2 : blindTaken('left') ? 1 : 0,
      blindWait === 'right' ? 2 : blindTaken('right') ? 1 : 0,
    ] : [0, 0]; // (Basic: no blind-spot monitoring)

    // --- Arrival -----------------------------------------------------------------------------------
    if (ctx.destination && (remaining < 2 || (remaining < 5 && v < 0.6))) {
      out.arrived = true;
      out.control.brake = 1;
      out.targetKmh = 0;
      out.status = 'ap_status_arriving';
      return out;
    }
    if (ctx.destination && remaining < 40) status = 'ap_status_arriving';

    const ped = this.smoothPedals(dt, v, target_, onHighway, ctx, trail);
    out.targetKmh = target_ * 3.6; // the speed planned (the board gets there gently, see smoothPedals)
    out.control.throttle = ped.throttle;
    out.control.brake = ped.brake;
    out.status = status;

    // --- Stuck detection --------------------------------------------------------------------------
    if (target_ > 1.2 && v < 0.35) this.noProgress += dt;
    else this.noProgress = Math.max(0, this.noProgress - dt * 2);
    if (staticLimited && v < 0.4) this.staticBlocked += dt;
    else this.staticBlocked = Math.max(0, this.staticBlocked - dt * 2);
    // Blocked (not waiting at a light or in a queue): wants to go but cannot for a while
    out.blocked = this.noProgress > 2 || this.staticBlocked > 1.5 || this.vehicleStuck > 10;
    if (out.blocked && status !== 'ap_status_pedestrian') out.status = 'ap_status_blocked';
    if (this.noProgress > 3.5 || this.staticBlocked > 2.5 || this.vehicleStuck > 30) {
      // Back off a little and re-plan (also frees a car that was waiting for us)
      this.noProgress = 0;
      this.staticBlocked = 0;
      this.vehicleStuck = 0;
      this.recoveries = this.recoveries.filter((t) => ctx.time - t < 90);
      this.recoveries.push(ctx.time);
      if (this.recoveries.length > 3) {
        out.disengage = 'ap_msg_stuck';
        return out;
      }
      this.recoverT = 1.3;
    }
    return out;
  }

  /**
   * At a STOP sign: nobody in the junction and nobody coming along the
   * priority road (the city's ring road, a main street of Les Érables: across
   * our approach) who would get there within about 5 s, the time we need to
   * pull away and clear it.
   */
  private junctionClear(ctx: AutopilotContext, st: StopPoint): boolean {
    const ourAlongX = st.axis === 'ew';
    const box = ROAD_HALF + 1.5;
    for (const car of ctx.vehicles()) {
      const dx = car.x - st.ix, dz = car.z - st.iz;
      if (Math.abs(dx) < box && Math.abs(dz) < box) return false;
      const cdx = Math.sin(car.heading), cdz = Math.cos(car.heading);
      if (ourAlongX ? Math.abs(cdz) < 0.7 : Math.abs(cdx) < 0.7) continue; // not on the crossing road
      if ((ourAlongX ? Math.abs(dx) : Math.abs(dz)) > ROAD_HALF + 2) continue;
      const toward = ourAlongX ? -dz * Math.sign(cdz) : -dx * Math.sign(cdx);
      if (toward < -box) continue; // gone past
      if (car.speed < 0.5 && toward - ROAD_HALF > 4) continue; // standing still further back: not coming
      if (toward - ROAD_HALF < Math.max(14, car.speed * 5.5)) return false;
    }
    return true;
  }

  /**
   * Smooth driving: turns the planned speed into throttle and brake like a
   * gentle driver. The speed aimed at rises at a comfortable rate (it drops
   * at once: that is safety); the acceleration asked changes gradually (no
   * jolts), faster when more braking is needed, at once in an emergency;
   * the board glides rather than pumping throttle and brake (hysteresis).
   */
  private smoothPedals(dt: number, v: number, target: number, onHighway: boolean, ctx: AutopilotContext, trail: boolean) {
    // (`trail`: behind somebody, who sets off again quicker than that)
    const comfort = trail ? 3.2 : onHighway ? 2.0 : 2.4; // m/s², speeding up
    if (this.vCmd < 0) this.vCmd = v;
    const prev = this.vCmd;
    if (target > this.vCmd) this.vCmd = Math.min(target, Math.max(this.vCmd, v - 0.5) + comfort * dt);
    else this.vCmd = target;
    // How fast the speed aimed at is falling (a stop line, the car ahead):
    // followed as it comes rather than caught up late
    const slope = Math.max(-8, Math.min(0, (this.vCmd - prev) / Math.max(dt, 1e-3)));
    this.vCmdSlope += (slope - this.vCmdSlope) * Math.min(1, dt * 6);
    const err = this.vCmd - v;
    const aWant = Math.max(-9, Math.min(comfort, this.vCmdSlope + err * (err < 0 ? 1.8 : 1.3)));
    if (aWant < -4 || (aWant < this.aCmd - 2 && aWant < -1)) this.aCmd = Math.min(this.aCmd, aWant); // needs braking now
    else {
      // (slower than wanted already: off the brakes at once, else it would lose far too much)
      const up = (this.aCmd < 0 && err > 0.3 ? 40 : 5) * dt, down = 14 * dt;
      this.aCmd += Math.max(-down, Math.min(up, aWant - this.aCmd));
    }
    // Pedals: the board's thrust (feed-forward), gliding, brakes
    const accel = Math.max(0.5, ctx.boardAccel ?? 6);
    const vmax = Math.max(0.1, ctx.boardMaxSpeed);
    const drag = 0.05 + 0.0009 * v * v;
    const coast = 0.35 + 0.012 * v + 0.0009 * v * v; // slowing down with nothing pressed
    if (this.braking ? this.aCmd > -coast + 0.15 : this.aCmd < -coast - 0.35) this.braking = !this.braking;
    const stopping = this.vCmd < 0.05 && v < 0.8;
    if (stopping) this.braking = true;
    let throttle = 0, brake = 0;
    if (this.braking) {
      // The last metre gently (≈1.2 m/s²), then held still
      const need = stopping ? (v < 0.05 ? 99 : 1.2) : -this.aCmd;
      brake = Math.min(1, Math.max(0.03, (need - drag) / Math.max(2, ctx.boardBrake ?? 8)));
    } else if (this.aCmd >= -drag) {
      const curve = Math.max(0.03, 1 - Math.pow(Math.min(v / vmax, 1.2), 2.4));
      throttle = Math.min(1, (this.aCmd + drag) / (accel * curve + drag));
      if (throttle > 0 && throttle < 0.012) throttle = 0.012;
      if (this.vCmd > 0.3 && v < 3) throttle = Math.max(throttle, holdThrottle(Math.max(1, this.vCmd), accel, vmax)); // pulling away
    } else {
      throttle = 0.012; // glide (the least drag) while slowing a little
      if (this.aCmd < -drag - 0.25) throttle = 0; // coast
    }
    return { throttle, brake };
  }

  /**
   * Crossing the oncoming lanes (to or from the left-hand hover lane): no car
   * coming the other way on our left within the time the move takes.
   */
  private oncomingClear(ctx: AutopilotContext, here: { p: P; dir: P }, v: number): boolean {
    const l = { x: here.dir.z, z: -here.dir.x };
    for (const car of ctx.vehicles()) {
      const dx = car.x - here.p.x, dz = car.z - here.p.z;
      const side = dx * l.x + dz * l.z; // left of our lane
      if (side < -1 || side > 20) continue;
      const along = dx * here.dir.x + dz * here.dir.z;
      const opposite = Math.sin(car.heading) * here.dir.x + Math.cos(car.heading) * here.dir.z < -0.5;
      if (along > -12 && along < 12) return false; // beside us
      if (opposite && along > 0 && along < 15 + (v + car.speed) * 4) return false;
    }
    return true;
  }

  /** Is the lane at lateral offset `shift` (left of travel) free (see laneClear)? */
  private laneFree(ctx: AutopilotContext, shift: number, here: { p: P; dir: P }, back: number, ahead: number, v: number): boolean {
    const l = { x: here.dir.z, z: -here.dir.x };
    return this.laneClear(ctx, { x: here.p.x + l.x * shift, z: here.p.z + l.z * shift }, here.dir, back, ahead, v);
  }

  /**
   * Can we move into the lane through `c` (travel direction `dir`)? Nobody from
   * `back` to `ahead` metres, and no car further behind in that lane catching
   * up with us: that one goes past first.
   */
  private laneClear(ctx: AutopilotContext, c: P, dir: P, back: number, ahead: number, v: number): boolean {
    const l = { x: dir.z, z: -dir.x };
    // On the carriageways: measured along the highway (in a bend a car 100 m
    // behind in that lane is far off the straight line)
    const onHw = isOnHighwayCarriageway(c.x, c.z, Math.atan2(dir.x, dir.z));
    const ch = onHw ? highwayOffset(c.x, c.z) : null;
    const sgn = ch ? (dir.x * highwayFrame(ch.s).t.x + dir.z * highwayFrame(ch.s).t.z >= 0 ? 1 : -1) : 1;
    for (const car of ctx.vehicles()) {
      let lat: number, along: number, carDir = dir;
      if (ch && isOnHighwayCarriageway(car.x, car.z, car.heading)) {
        const h = highwayOffset(car.x, car.z);
        lat = h.off - ch.off;
        along = (h.s - ch.s) * sgn;
        const t = highwayFrame(h.s).t;
        carDir = { x: t.x * sgn, z: t.z * sgn };
      } else {
        const dx = car.x - c.x, dz = car.z - c.z;
        lat = dx * l.x + dz * l.z;
        along = dx * dir.x + dz * dir.z;
      }
      if (Math.abs(lat) > 2.4) continue;
      if (along > back && along < ahead) return false;
      if (along <= back && along > -120) {
        const vAlong = car.speed * (Math.sin(car.heading) * carDir.x + Math.cos(car.heading) * carDir.z);
        if (vAlong > 0.5) {
          const gap = -along;
          const closing = vAlong - v;
          if (gap < 25 || (closing > 0.3 && gap / closing < 5)) return false;
        }
      }
    }
    return true;
  }
}

/**
 * Turn-by-turn guidance for the HUD (works with or without autopilot): the next
 * point where the route turns by more than ~57° within 30 m.
 */
export function computeNavGuide(route: P[] | undefined | null, x: number, z: number, heading: number): NavGuide | null {
  if (!route || route.length < 2) return null;
  let best = 0, bestD = Infinity, bestT = 0;
  for (let i = 0; i < route.length - 1; i++) {
    const a = route[i], b = route[i + 1];
    const dx = b.x - a.x, dz = b.z - a.z;
    const len2 = dx * dx + dz * dz || 1e-6;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / len2));
    const d = Math.hypot(a.x + dx * t - x, a.z + dz * t - z);
    if (d < bestD) {
      bestD = d;
      best = i;
      bestT = t;
    }
  }
  // Resample ahead every 3 m
  const samples: P[] = [];
  let seg = best, t = bestT, total = 0;
  const step = 3;
  let cur: P = { x: route[seg].x + (route[seg + 1].x - route[seg].x) * t, z: route[seg].z + (route[seg + 1].z - route[seg].z) * t };
  samples.push(cur);
  let remaining = 0;
  for (let i = seg; i < route.length - 1; i++) remaining += Math.hypot(route[i + 1].x - route[i].x, route[i + 1].z - route[i].z);
  remaining -= Math.hypot(route[seg + 1].x - route[seg].x, route[seg + 1].z - route[seg].z) * t;
  remaining += bestD;
  while (seg < route.length - 1 && total < 500) {
    const b = route[seg + 1];
    const d = Math.hypot(b.x - cur.x, b.z - cur.z);
    if (d >= step) {
      cur = { x: cur.x + ((b.x - cur.x) / d) * step, z: cur.z + ((b.z - cur.z) / d) * step };
      samples.push(cur);
      total += step;
    } else {
      seg++;
      t = 0;
      if (seg >= route.length - 1) {
        samples.push(b);
        break;
      }
      cur = b;
    }
  }
  const hs: number[] = [];
  for (let i = 0; i < samples.length - 1; i++) hs.push(Math.atan2(samples[i + 1].x - samples[i].x, samples[i + 1].z - samples[i].z));
  for (let i = 0; i + 10 < hs.length; i++) {
    const d = wrap(hs[i + 10] - hs[i]);
    if (Math.abs(d) > 1.0) {
      // Turn centre: where the heading changes fastest inside the window
      let k = i, bestDh = 0;
      for (let j = i; j < i + 10; j++) {
        const dh = Math.abs(wrap(hs[j + 1] - hs[j]));
        if (dh > bestDh) {
          bestDh = dh;
          k = j;
        }
      }
      return { nextTurn: d < 0 ? 'right' : 'left', distToTurn: bestD + k * step, remaining };
    }
  }
  void heading;
  return { nextTurn: remaining < 30 ? 'arrive' : 'straight', distToTurn: remaining, remaining };
}
