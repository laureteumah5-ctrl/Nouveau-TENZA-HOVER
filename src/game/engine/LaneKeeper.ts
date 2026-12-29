// Automatic lane keeping (key J, available on every hoverboard).
//
// The rider keeps control of the speed (throttle lever, cruise control); the
// board steers itself to stay in the chosen lane:
// - town: the four lanes of the street for this direction (hover lane on the
//   left, left car lane, right car lane, hover lane on the right, same lanes
//   as the autopilot),
// - highway: left or right lane of the carriageway the board is on.
// Z / X move one lane to the left / right; the change waits until the lane
// beside is free (nobody alongside, no faster car catching up). Steering by
// hand (feet) always wins; once released, the board keeps the lane it is then
// in; on the 600 m ramps it keeps its lane too (no junction there). Off
// the streets and carriageways (grass, squares) it waits.
// On the highway an exit is one more lane: X from the right lane takes the
// next one (a rest area, the U-turn at km 10, the interchange towards the city); the board stays
// in the right lane until the slip road leaves, follows it at its speed and
// picks the lanes up again where it ends (the highway again after a rest
// area, the access road). Z before it cancels. At the end of the highway it
// takes the way down to Les Érables by itself (the only way on).
//
// Like an adaptive cruise control it also slows down behind whoever is ahead
// in its lane (vehicle, rider, pedestrian crossing), stops if needed and
// picks up the rider's speed again once the lane is clear. In town it turns
// at a junction on request (A / D: next junction to the left / right), and by
// itself where the street ends, slowing down for the curve.
import { BLOCK_SIZE, CITY_HALF, ROAD_HALF, HW_LANE_OFFSETS } from '../../data/world';
import { HIGHWAY_LENGTH } from '../../utils/navigation';
import { EXIT_ROAD, HW_START, NORTH_ROAD, REST_ROADS, ROUNDABOUT, SLIP_ROADS, UTURNS, type RoadDef } from '../../data/highway';
import { nextJunction, turnOptions, turnPath, turnPoint, type LaneState, type TurnPath } from './RiderNav';
import {
  CITY_LANES, CITY_LANE_OFFSET, highwayFrame, highwayLanePoint, highwayOffset, isOnHighwayCarriageway,
  type CityLane, type P, type Pose,
} from './RoutePlanner';
import type { NearbyVehicle } from './AutopilotSystem';
import { steerSpeedFactor } from './HoverboardPhysics';

/** hwExit: the right lane, taking the next exit. */
export type HighwayKeepLane = 'hwLeft' | 'hwRight' | 'hwExit';
export type KeepLane = CityLane | HighwayKeepLane;
/** lk_city / lk_highway: holding the lane; lk_wait: lane change waiting for a gap;
 *  lk_follow: slowing down / stopped behind someone; lk_turn: turning at a junction;
 *  lk_manual: rider steering; lk_none: not on a street or carriageway. */
export type LaneKeepStatus = 'lk_city' | 'lk_highway' | 'lk_wait' | 'lk_follow' | 'lk_turn' | 'lk_exit' | 'lk_manual' | 'lk_none';
export type KeepTurn = 'left' | 'right';

export interface LaneKeepOutput {
  /** Steering to apply, or null to leave the rider's input alone. */
  steer: number | null;
  status: LaneKeepStatus;
  lane: KeepLane | null;
  /** Speed not to exceed now (m/s): someone ahead in the lane, a curve coming; Infinity when free. */
  maxSpeed: number;
  /** Turn asked for (or being taken) at the next junction. */
  turn: KeepTurn | null;
}

/** Answer to A / D. */
export type TurnRequest = 'queued' | 'cancelled' | 'not_here' | 'from_lane';

const HW_LANES: HighwayKeepLane[] = ['hwLeft', 'hwRight'];
const HW_OFF: Record<HighwayKeepLane, number> = { hwLeft: HW_LANE_OFFSETS[0], hwRight: HW_LANE_OFFSETS[1], hwExit: HW_LANE_OFFSETS[1] };

// --- Exits ----------------------------------------------------------------------------------------
/** A way off the highway: where it leaves (s, side of the carriageway, offset), its road, and how far ahead the board starts moving over. */
export interface HwExit { road: RoadDef; s0: number; side: 1 | -1; off0: number; blend: number; laneOff: number; end: boolean }
/** How far ahead an exit can be asked for (m). */
export const EXIT_LOOKAHEAD = 2500;
const EXIT_LAT_ACCEL = 2.6;
function buildExits(): HwExit[] {
  const out: HwExit[] = [];
  // (the U-turn at km 10: the whole way round, back onto the carriageway to the city)
  for (const r of [...SLIP_ROADS.filter((q) => q.from === 'h'), ...REST_ROADS, ...UTURNS.map((u) => u.path)]) {
    const a = r.pts[0], b = r.pts[Math.min(3, r.pts.length - 1)];
    const h = highwayOffset(a.x, a.z);
    if (Math.abs(h.off) > 16) continue;
    const side: 1 | -1 = h.off >= 0 ? 1 : -1;
    const f = highwayFrame(h.s);
    // (leaving in the way this carriageway is driven)
    const d = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    if (((b.x - a.x) * f.t.x + (b.z - a.z) * f.t.z) / d * side < 0.5) continue;
    out.push({ road: r, s0: h.s, side, off0: Math.abs(h.off), blend: 160, laneOff: 0, end: false });
  }
  // the end: the curved road down to Les Érables (two ways: its right half)
  out.push({ road: EXIT_ROAD, s0: HIGHWAY_LENGTH, side: 1, off0: 3, blend: 300, laneOff: 3, end: true });
  // and at the north end, the road on to the residential district
  out.push({ road: NORTH_ROAD, s0: HW_START, side: -1, off0: 3, blend: 300, laneOff: 3, end: true });
  return out.sort((p, q) => p.s0 - q.s0);
}
let exitsCache: HwExit[] | null = null;
export const highwayExits = (): HwExit[] => (exitsCache ??= buildExits());
/** The next exit ahead on the carriageway `side` from s (within the look-ahead), or null. */
export function nextExit(s: number, side: 1 | -1, minAhead = 0): HwExit | null {
  let best: HwExit | null = null, bestD = Infinity;
  for (const e of highwayExits()) {
    if (e.side !== side) continue;
    const d = (e.s0 - s) * side;
    if (d >= minAhead && d <= EXIT_LOOKAHEAD && d < bestD) {
      best = e;
      bestD = d;
    }
  }
  return best;
}
interface ExitRun { pts: P[]; cum: number[]; vmax: number[]; idx: number; exit: HwExit }
/** The path off the highway: from where the board is, over to where the slip road leaves, then along it. */
function exitRun(e: HwExit, s: number, offNow: number): ExitRun {
  const pts: P[] = [];
  const start = s, span = Math.max(8, (e.s0 - s) * e.side);
  for (let a = 0; a < span; a += 4) {
    const k = a / span, w = k * k * (3 - 2 * k);
    pts.push(highwayLanePoint(start + e.side * a, (offNow + (e.off0 - offNow) * w) * e.side));
  }
  const rp = e.road.pts;
  for (let i = 0; i < rp.length; i++) {
    let x = rp[i].x, z = rp[i].z;
    if (e.laneOff) {
      const a = rp[Math.max(0, i - 1)], b = rp[Math.min(rp.length - 1, i + 1)];
      const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      // right of the way it is driven: (-dz, dx)
      x += (-(b.z - a.z) / l) * e.laneOff;
      z += ((b.x - a.x) / l) * e.laneOff;
    }
    if (pts.length && Math.hypot(x - pts[pts.length - 1].x, z - pts[pts.length - 1].z) < 1.5) continue;
    pts.push({ x, z });
  }
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
  // Speed through each point: the road's limit, the curve (lateral acceleration), braking in time for what comes
  const limit = e.road.limit / 3.6;
  const vmax = pts.map((_, i) => {
    if (i === 0 || i === pts.length - 1) return limit;
    const a = pts[i - 1], b = pts[i], c = pts[i + 1];
    const h1 = Math.atan2(b.x - a.x, b.z - a.z), h2 = Math.atan2(c.x - b.x, c.z - b.z);
    const ds = Math.max(0.5, (cum[i + 1] - cum[i - 1]) / 2);
    const k = Math.abs(wrap(h2 - h1)) / ds;
    return Math.min(limit, k > 1e-4 ? Math.sqrt(EXIT_LAT_ACCEL / k) : limit);
  });
  for (let i = pts.length - 2; i >= 0; i--) vmax[i] = Math.min(vmax[i], Math.sqrt(vmax[i + 1] ** 2 + 2 * ACC_DECEL * (cum[i + 1] - cum[i])));
  return { pts, cum, vmax, idx: 0, exit: e };
}
const MAX_ALIGN = 0.7; // rad: further from the road axis the board is turning, not following a lane
const SHIFT_RATE = 1.7; // m/s: sideways speed of a lane change
const RELEASE_DELAY = 0.35; // s after the rider lets go before the lane is taken over again
// Following (adaptive cruise): comfortable braking, gap when stopped, time gap
const ACC_DECEL = 3;
const ACC_STANDSTILL = 3;
const ACC_TIME_GAP = 1.1;
const TURN_LAT_ACCEL = 2.5; // m/s² through the curve of a turn
/** Speed through the curve of a turn (legs of the curve `d` metres). */
const turnSpeed = (t: TurnPath) => {
  const d = Math.hypot(t.p.x - t.s.x, t.p.z - t.s.z);
  return Math.sqrt(TURN_LAT_ACCEL * Math.max(3, 0.7 * d));
};

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Where the board is, seen from the road it follows. */
interface RoadFrame {
  kind: 'city' | 'highway';
  /** Distance right of the road reference (town: centre line, highway: median). */
  offRight: number;
  /** Travel direction along the road. */
  dir: P;
  /** Point `ahead` metres further along the road, `offRight` to the right of the reference. */
  point(ahead: number, offRight: number): P;
  /** Where a point is: metres ahead along the road, metres right of the reference. */
  locate(x: number, z: number): { along: number; offRight: number };
  /** Town: the street as a lane of RiderNav (junctions, turns) and the board's coordinate along it. */
  street?: { axis: 'x' | 'z'; dir: 1 | -1; road: number; s: number };
}

function cityFrame(pose: Pose): RoadFrame | null {
  const { x, z } = pose;
  const m = Math.max(Math.abs(x), Math.abs(z));
  // The access road: the Boulevard Tenza carried on out of the east gate to the interchange, same lanes
  const ramp = x > CITY_HALF + ROAD_HALF && x < ROUNDABOUT.x - 44 && Math.abs(z) <= ROAD_HALF;
  if (m > CITY_HALF + ROAD_HALF && !ramp) return null;
  const fx = Math.sin(pose.heading), fz = Math.cos(pose.heading);
  const alongX = Math.abs(fx) >= Math.abs(fz);
  const lat = alongX ? z : x;
  const c = Math.round(lat / BLOCK_SIZE) * BLOCK_SIZE;
  if (Math.abs(lat - c) > ROAD_HALF) return null;
  if (Math.abs(c) > CITY_HALF) return null;
  if (Math.acos(Math.min(1, alongX ? Math.abs(fx) : Math.abs(fz))) > MAX_ALIGN) return null;
  if (alongX) {
    const sg = fx >= 0 ? 1 : -1;
    return {
      kind: 'city', offRight: (z - c) * sg, dir: { x: sg, z: 0 },
      point: (ahead, off) => ({ x: x + sg * ahead, z: c + off * sg }),
      locate: (px, pz) => ({ along: (px - x) * sg, offRight: (pz - c) * sg }),
      street: ramp ? undefined : { axis: 'x', dir: sg, road: c, s: x },
    };
  }
  const sg = fz >= 0 ? 1 : -1;
  return {
    kind: 'city', offRight: -(x - c) * sg, dir: { x: 0, z: sg },
    point: (ahead, off) => ({ x: c - off * sg, z: z + sg * ahead }),
    locate: (px, pz) => ({ along: (pz - z) * sg, offRight: -(px - c) * sg }),
    street: ramp ? undefined : { axis: 'z', dir: sg, road: c, s: z },
  };
}

function highwayRoadFrame(pose: Pose): RoadFrame | null {
  if (!isOnHighwayCarriageway(pose.x, pose.z, pose.heading)) return null;
  const { s, off } = highwayOffset(pose.x, pose.z);
  // (not where the lanes draw together at either end)
  if (s > HIGHWAY_LENGTH - 215 || s < HW_START + 215) return null;
  const f = highwayFrame(s);
  const fx = Math.sin(pose.heading), fz = Math.cos(pose.heading);
  const along = fx * f.t.x + fz * f.t.z;
  if (Math.abs(along) < Math.cos(MAX_ALIGN)) return null;
  const side: 1 | -1 = along >= 0 ? 1 : -1;
  // Right-hand traffic: the median is on the left, so the distance from it is
  // the distance to the right. Only on the carriageway of this direction.
  const offRight = off * side;
  if (offRight < 0.5 || offRight > 14) return null;
  return {
    kind: 'highway', offRight, dir: { x: f.t.x * side, z: f.t.z * side },
    point: (ahead, o) => highwayLanePoint(s + side * ahead, o * side),
    locate: (px, pz) => {
      // Distance along the highway (its bends too)
      const h = highwayOffset(px, pz);
      return { along: (h.s - s) * side, offRight: h.off * side };
    },
  };
}

export function laneOffset(lane: KeepLane): number {
  return lane === 'hwLeft' || lane === 'hwRight' ? HW_OFF[lane] : CITY_LANE_OFFSET[lane];
}

function lanesOf(kind: RoadFrame['kind']): KeepLane[] {
  return kind === 'city' ? CITY_LANES : HW_LANES;
}

function nearestLane(kind: RoadFrame['kind'], offRight: number): KeepLane {
  let best = lanesOf(kind)[0], bestD = Infinity;
  for (const l of lanesOf(kind)) {
    const d = Math.abs(laneOffset(l) - offRight);
    if (d < bestD) {
      bestD = d;
      best = l;
    }
  }
  return best;
}

export interface Obstacle { x: number; z: number; heading: number; speed: number; rider?: boolean }

/**
 * Speed the board may ride at with `obs` ahead: able to stop behind the one
 * ahead in the lane and keep a time gap behind a moving one (adaptive cruise).
 * `locate` places a point along the lane / right of the reference; the lane
 * is `offRight` wide ±(half widths).
 */
export interface FollowGap {
  /** Seconds behind a moving one. */
  timeGap: number;
  /** Metres left when stopped behind. */
  standstill: number;
}
export const DEFAULT_FOLLOW: FollowGap = { timeGap: ACC_TIME_GAP, standstill: ACC_STANDSTILL };

/** Following gap from the safety distance the rider sets (↑ / ↓, 5 … 60 m; 20 m = default). */
export function followGapFor(safetyDistance: number): FollowGap {
  const d = Math.max(5, Math.min(60, safetyDistance));
  return { timeGap: Math.max(0.5, Math.min(2.5, 0.4 + d * 0.035)), standstill: Math.max(2.25, Math.min(5, 2 + d * 0.05)) };
}

export function followSpeed(
  locate: (x: number, z: number) => { along: number; offRight: number },
  laneOff: number, dir: P, v: number, obs: Obstacle[], walkers: P[], gap: FollowGap = DEFAULT_FOLLOW,
): number {
  let allowed = Infinity;
  const g = gap;
  const range = Math.max(30, Math.min(90, v * 4));
  const consider = (along: number, lat: number, halfW: number, halfL: number, vLead: number) => {
    if (along <= 0 || along > range || Math.abs(lat) > 0.55 + halfW + 0.25) return;
    const gapM = along - halfL - 0.6;
    const vl = Math.max(0, vLead);
    const stop = Math.sqrt(vl * vl + 2 * ACC_DECEL * Math.max(0, gapM - g.standstill));
    const keep = vl + 0.6 * (gapM - g.standstill - g.timeGap * vl);
    allowed = Math.min(allowed, Math.max(0, Math.min(stop, Math.max(keep, gapM > g.standstill + 1 ? 0.8 : 0))));
  };
  for (const o of obs) {
    const q = locate(o.x, o.z);
    const vAlong = o.speed * (Math.sin(o.heading) * dir.x + Math.cos(o.heading) * dir.z);
    consider(q.along, q.offRight - laneOff, o.rider ? 0.5 : 1.05, o.rider ? 0.6 : 2.3, vAlong);
  }
  for (const w of walkers) {
    const q = locate(w.x, w.z);
    consider(q.along, q.offRight - laneOff, 0.45, 0.3, 0);
  }
  return allowed;
}

export class LaneKeeper {
  private kind: RoadFrame['kind'] | null = null;
  private lane: KeepLane | null = null;
  /** Lateral target now (glides to the lane centre during a change). */
  private offNow = 0;
  private pending: KeepLane | null = null;
  private manualT = 0;
  /** Turn asked for with A / D, the junction it is planned at and its curve. */
  private queued: KeepTurn | null = null;
  private plan: { key: string; path: TurnPath; auto: boolean } | null = null;
  /** Turn being taken: polyline (curve then 30 m of the new street) and progress. */
  private turning: { pts: P[]; cum: number[]; curveLen: number; idx: number; path: TurnPath } | null = null;
  private gap: FollowGap = DEFAULT_FOLLOW;
  /** Exit asked for (X from the right lane), and the one being taken. */
  private exitPlan: HwExit | null = null;
  private exiting: ExitRun | null = null;
  /** Where the board last was on the highway (to find the next exit on X). */
  private lastHw: { s: number; side: 1 | -1 } | null = null;

  reset() {
    this.exitPlan = null;
    this.exiting = null;
    this.lastHw = null;
    this.kind = null;
    this.lane = null;
    this.pending = null;
    this.manualT = 0;
    this.queued = null;
    this.plan = null;
    this.turning = null;
  }

  /** Lane held (or about to be) — for the HUD. */
  get currentLane(): KeepLane | null {
    if (this.exiting || this.exitPlan) return 'hwExit';
    return this.pending ?? this.lane;
  }

  /** The exit asked for / being taken (its road's id), for the HUD and the tests. */
  get currentExit(): string | null {
    return (this.exiting?.exit ?? this.exitPlan)?.road.id ?? null;
  }

  /** Turn asked for / being taken. */
  get currentTurn(): KeepTurn | null {
    return this.turning ? this.turning.path.kind : this.queued ?? this.plan?.path.kind ?? null;
  }

  /**
   * Z (-1) / X (+1): one lane to the left / right. Returns the lane asked for,
   * 'edge' when there is no lane further that way, null when no lane is held.
   */
  shift(dir: -1 | 1): KeepLane | 'edge' | null {
    if (this.exiting) return 'hwExit';
    if (!this.kind || !this.lane || this.turning) return null;
    // An exit asked for: Z cancels it (back to the right lane)
    if (this.exitPlan) {
      if (dir < 0) {
        this.exitPlan = null;
        return 'hwRight';
      }
      return 'hwExit';
    }
    const lanes = lanesOf(this.kind);
    const from = lanes.indexOf(this.pending ?? this.lane);
    const i = from + dir;
    // Right of the right lane on the highway: the next exit
    if (this.kind === 'highway' && i >= lanes.length && this.lastHw) {
      const e = nextExit(this.lastHw.s, this.lastHw.side, 30);
      if (!e) return 'edge';
      this.exitPlan = e;
      this.pending = null;
      this.lane = 'hwRight';
      return 'hwExit';
    }
    if (i < 0 || i >= lanes.length) return 'edge';
    const next = lanes[i];
    // Asking for the lane being left cancels a change still waiting
    this.pending = next === this.lane ? null : next;
    this.plan = null; // the curve is planned again from the new lane
    return next;
  }

  /** A / D: turn left / right at the next junction (the same key again cancels). */
  queueTurn(kind: KeepTurn): TurnRequest {
    // (asked before the lane is found, e.g. right after J: kept for the next junction)
    if (this.kind === 'highway') return 'not_here';
    if (this.lane && laneOffset(this.lane) <= 0) return 'from_lane';
    if (this.queued === kind && !this.turning) {
      this.queued = null;
      if (this.plan && !this.plan.auto) this.plan = null;
      return 'cancelled';
    }
    this.queued = kind;
    if (this.plan && !this.plan.auto && this.plan.path.kind !== kind) this.plan = null;
    if (this.plan?.auto) this.plan = null;
    return 'queued';
  }

  /** `steerRate`: the board's yaw rate at full steer and low speed (rad/s). */
  update(
    pose: Pose, speed: number, manual: boolean, dt: number, vehicles: () => NearbyVehicle[], steerRate = 2.3,
    walkers: () => P[] = () => [], gap: FollowGap = DEFAULT_FOLLOW,
  ): LaneKeepOutput {
    const v = Math.max(0, speed);
    this.gap = gap;
    if (manual) {
      // The rider steers: follow them, take over again once released.
      this.manualT = RELEASE_DELAY;
      this.lane = null;
      this.pending = null;
      this.plan = null;
      this.turning = null;
      this.queued = null;
      this.exitPlan = null;
      this.exiting = null;
      return { steer: null, status: 'lk_manual', lane: null, maxSpeed: Infinity, turn: null };
    }
    if (this.turning) return this.followTurn(pose, v, steerRate, vehicles, walkers);
    if (this.exiting) {
      const out = this.followExit(pose, v, steerRate, vehicles, walkers);
      if (out) return out;
    }
    const road = cityFrame(pose) ?? highwayRoadFrame(pose);
    if (road?.kind === 'highway') {
      const h = highwayOffset(pose.x, pose.z);
      const side: 1 | -1 = road.dir.x * highwayFrame(h.s).t.x + road.dir.z * highwayFrame(h.s).t.z >= 0 ? 1 : -1;
      this.lastHw = { s: h.s, side };
      // Nearing either end: the way down to Les Érables, or on to the residential district, by itself
      if (!this.exitPlan && ((side > 0 && h.s > HIGHWAY_LENGTH - 700) || (side < 0 && h.s < HW_START + 700))) this.exitPlan = nextExit(h.s, side);
      const e = this.exitPlan;
      if (e) {
        const dS = (e.s0 - h.s) * e.side;
        if (e.side !== side || dS < -5) this.exitPlan = null;
        else if (dS <= e.blend) {
          // Over to the slip road and along it
          this.exiting = exitRun(e, h.s, road.offRight);
          this.exitPlan = null;
          this.pending = null;
          this.lane = 'hwRight';
          const out = this.followExit(pose, v, steerRate, vehicles, walkers);
          if (out) return out;
        }
      }
    } else if (!road) this.lastHw = null;
    if (!road) {
      this.kind = null;
      this.lane = null;
      this.pending = null;
      this.plan = null;
      return { steer: null, status: 'lk_none', lane: null, maxSpeed: Infinity, turn: this.queued };
    }
    if (this.manualT > 0) {
      this.manualT -= dt;
      return { steer: null, status: 'lk_manual', lane: null, maxSpeed: Infinity, turn: null };
    }
    if (road.kind !== this.kind || !this.lane) {
      // Taking over (switched on, after a manual turn, onto another road): the
      // lane the board is in, reached smoothly from where it is.
      this.kind = road.kind;
      this.lane = nearestLane(road.kind, road.offRight);
      this.pending = null;
      this.plan = null;
      this.offNow = road.offRight;
    }
    let status: LaneKeepStatus = road.kind === 'city' ? 'lk_city' : 'lk_highway';
    if (this.pending) {
      const target = road.point(0, laneOffset(this.pending));
      if (laneClear(vehicles(), target, road.dir, speed)) {
        this.lane = this.pending;
        this.pending = null;
      } else status = 'lk_wait';
    }
    const goal = laneOffset(this.lane);
    const step = SHIFT_RATE * dt;
    this.offNow += Math.max(-step, Math.min(step, goal - this.offNow));

    // Adaptive cruise: whoever is ahead in the lane
    let maxSpeed = followSpeed(road.locate, this.offNow, road.dir, v, vehicles(), walkers(), this.gap);
    if (maxSpeed < v + 0.5 && maxSpeed < 30) status = 'lk_follow';

    // Town junctions: planned turn (A / D), or the only way on where the street ends
    if (road.street && !this.pending) {
      const ls: LaneState = { axis: road.street.axis, dir: road.street.dir, road: road.street.road, laneOff: goal };
      const j = nextJunction(ls, road.street.s);
      const key = `${j.ix},${j.iz}`;
      const toCentre = (j.at - road.street.s) * road.street.dir;
      if (!this.plan || this.plan.key !== key) {
        this.plan = null;
        if (toCentre < 60) {
          const opts = turnOptions(ls, j.ix, j.iz);
          let kind: KeepTurn | null = null, auto = false;
          if (this.queued && opts.includes(this.queued)) kind = this.queued;
          else if (!opts.includes('straight') && opts.length && !this.queued) {
            kind = opts.includes('right') ? 'right' : opts.includes('left') ? 'left' : null;
            auto = true;
          }
          if (kind) {
            const path = turnPath(ls, j.ix, j.iz, kind);
            // Too late for this one (already past the start of the curve): next junction
            if ((path.startS - road.street.s) * road.street.dir > 0.5) this.plan = { key, path, auto };
          }
        }
      }
      if (this.plan) {
        const path = this.plan.path;
        const dS = (path.startS - road.street.s) * road.street.dir;
        const vt = turnSpeed(path);
        maxSpeed = Math.min(maxSpeed, Math.sqrt(vt * vt + 2 * ACC_DECEL * Math.max(0, dS)));
        if (dS <= 0) {
          this.startTurn(path);
          return this.followTurn(pose, v, steerRate, vehicles, walkers);
        }
      }
    }

    // An exit asked for: slow down in time for the slip road
    if (this.exitPlan && this.lastHw) {
      const e = this.exitPlan;
      const dS = Math.max(0, (e.s0 - this.lastHw.s) * e.side - e.blend * 0.5);
      const vIn = Math.min(e.road.limit / 3.6, 22);
      maxSpeed = Math.min(maxSpeed, Math.sqrt(vIn * vIn + 2 * ACC_DECEL * dS));
    }
    const shown: KeepLane | null = this.exitPlan ? 'hwExit' : this.pending ?? this.lane;
    // Reversing: the rider steers
    if (speed < -0.2) return { steer: null, status, lane: shown, maxSpeed: Infinity, turn: this.currentTurn };
    // Pure pursuit on the lane: curvature to the point ahead, turned into the
    // share of this board's steering that gives that yaw rate (holds the lane
    // in the highway curves at full speed too).
    const ld = Math.max(4, Math.min(24, 3 + v * 0.5));
    const t = road.point(ld, this.offNow);
    return { steer: pursuit(pose, t, v, ld, steerRate), status, lane: shown, maxSpeed, turn: this.currentTurn };
  }

  /** Along the exit's path; null once it is done (or lost): the lanes are found again where it ends. */
  private followExit(pose: Pose, v: number, steerRate: number, vehicles: () => NearbyVehicle[], walkers: () => P[]): LaneKeepOutput | null {
    const r = this.exiting!;
    let best = r.idx, bestD = Infinity;
    for (let i = r.idx; i < Math.min(r.pts.length, r.idx + 12); i++) {
      const d = Math.hypot(r.pts[i].x - pose.x, r.pts[i].z - pose.z);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    r.idx = best;
    const total = r.cum[r.cum.length - 1];
    if (r.cum[best] > total - 6 || bestD > 12) {
      this.exiting = null;
      this.kind = null;
      this.lane = null;
      return null;
    }
    const ld = Math.max(4, Math.min(16, 3 + v * 0.45));
    const want = r.cum[best] + ld;
    let k = best;
    while (k < r.pts.length - 1 && r.cum[k + 1] < want) k++;
    const a = r.pts[k], b = r.pts[Math.min(k + 1, r.pts.length - 1)];
    const seg = Math.max(1e-6, r.cum[Math.min(k + 1, r.cum.length - 1)] - r.cum[k]);
    const u = Math.max(0, Math.min(1, (want - r.cum[k]) / seg));
    const target = { x: a.x + (b.x - a.x) * u, z: a.z + (b.z - a.z) * u };
    const fx = Math.sin(pose.heading), fz = Math.cos(pose.heading);
    const locate = (x: number, z: number) => ({ along: (x - pose.x) * fx + (z - pose.z) * fz, offRight: -((x - pose.x) * fz - (z - pose.z) * fx) });
    let maxSpeed = followSpeed(locate, 0, { x: fx, z: fz }, v, vehicles(), walkers(), this.gap);
    // the curves ahead (each point's speed, reached by braking in time)
    for (let i = best; i < r.pts.length && r.cum[i] - r.cum[best] < 150; i++) {
      maxSpeed = Math.min(maxSpeed, Math.sqrt(r.vmax[i] ** 2 + 2 * ACC_DECEL * (r.cum[i] - r.cum[best])));
    }
    return { steer: pursuit(pose, target, v, ld, steerRate), status: 'lk_exit', lane: 'hwExit', maxSpeed, turn: null };
  }

  private startTurn(path: TurnPath) {
    const pts: P[] = [];
    for (let i = 0; i <= 16; i++) {
      const q = turnPoint(path, i / 16);
      pts.push({ x: q.x, z: q.z });
    }
    const g = path.next.axis === 'x' ? { x: path.next.dir, z: 0 } : { x: 0, z: path.next.dir };
    for (let k = 3; k <= 30; k += 3) pts.push({ x: path.e.x + g.x * k, z: path.e.z + g.z * k });
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
    this.turning = { pts, cum, curveLen: cum[16], idx: 0, path };
    this.plan = null;
    this.queued = null;
  }

  /** Through the junction along the curve of the turn, then on in the same lane of the new street. */
  private followTurn(pose: Pose, v: number, steerRate: number, vehicles: () => NearbyVehicle[], walkers: () => P[]): LaneKeepOutput {
    const tr = this.turning!;
    // Nearest point of the polyline, searching forward
    let best = tr.idx, bestD = Infinity;
    for (let i = tr.idx; i < Math.min(tr.pts.length, tr.idx + 8); i++) {
      const d = Math.hypot(tr.pts[i].x - pose.x, tr.pts[i].z - pose.z);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    tr.idx = best;
    const done = tr.cum[best] > tr.curveLen + 4 || bestD > 9;
    if (done) {
      // On the new street: back to plain lane keeping in the same lane
      this.turning = null;
      this.offNow = laneOffset(this.lane ?? 'outer');
      return { steer: 0, status: 'lk_city', lane: this.lane, maxSpeed: Infinity, turn: null };
    }
    const ld = Math.max(3.5, Math.min(12, 2.5 + v * 0.4));
    const want = tr.cum[best] + ld;
    let k = best;
    while (k < tr.pts.length - 1 && tr.cum[k + 1] < want) k++;
    const a = tr.pts[k], b = tr.pts[Math.min(k + 1, tr.pts.length - 1)];
    const seg = Math.max(1e-6, tr.cum[Math.min(k + 1, tr.cum.length - 1)] - tr.cum[k]);
    const u = Math.max(0, Math.min(1, (want - tr.cum[k]) / seg));
    const target = { x: a.x + (b.x - a.x) * u, z: a.z + (b.z - a.z) * u };
    // Following through the turn: along the direction the board faces
    const fx = Math.sin(pose.heading), fz = Math.cos(pose.heading);
    const locate = (x: number, z: number) => ({ along: (x - pose.x) * fx + (z - pose.z) * fz, offRight: -((x - pose.x) * fz - (z - pose.z) * fx) });
    const inCurve = tr.cum[best] < tr.curveLen;
    let maxSpeed = followSpeed(locate, 0, { x: fx, z: fz }, v, vehicles(), walkers(), this.gap);
    if (inCurve) maxSpeed = Math.min(maxSpeed, turnSpeed(tr.path));
    return { steer: pursuit(pose, target, v, ld, steerRate), status: 'lk_turn', lane: this.lane, maxSpeed, turn: tr.path.kind };
  }
}

/** Pure pursuit: curvature to `t`, as the share of the board's steering giving that yaw rate. */
export function pursuit(pose: Pose, t: P, v: number, ld: number, steerRate: number): number {
  const alpha = wrap(Math.atan2(t.x - pose.x, t.z - pose.z) - pose.heading);
  const yawWanted = (2 * Math.max(v, 1.5) * Math.sin(alpha)) / ld;
  const yawMax = Math.max(0.2, steerRate * steerSpeedFactor(v));
  return Math.max(-1, Math.min(1, -yawWanted / yawMax));
}

/**
 * Is the lane through `c` free to move into (travel direction `dir`)? Nobody
 * from 8 m behind to 12 m ahead, and no faster car further back in that lane
 * about to catch up (it goes past first).
 */
export function laneClear(vehicles: NearbyVehicle[], c: P, dir: P, v: number): boolean {
  const l = { x: dir.z, z: -dir.x };
  for (const car of vehicles) {
    const dx = car.x - c.x, dz = car.z - c.z;
    if (Math.abs(dx * l.x + dz * l.z) > (car.rider ? 1.2 : 2.2)) continue;
    const along = dx * dir.x + dz * dir.z;
    if (along > -8 && along < 12) return false;
    if (along <= -8 && along > -120) {
      const vAlong = car.speed * (Math.sin(car.heading) * dir.x + Math.cos(car.heading) * dir.z);
      const closing = vAlong - v;
      if (vAlong > 0.5 && (-along < 20 || (closing > 0.3 && -along / closing < 4))) return false;
    }
  }
  return true;
}
