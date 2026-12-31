// Route planning for the autopilot and the GPS (pure functions, no Three.js).
//
// The planner works on the real road network:
// - city: 21 × 21 grid of intersections (every 60 m), right-hand lanes,
//   Dijkstra over (intersection, heading) with turn costs, U-turns allowed;
// - outside the city (the access road and the cloverleaf, the two
//   carriageways of the A1, the rest areas, the way down to Les Érables and
//   its streets): the lane graph of OuterNet, entered and left by the city's
//   east gate; the carriageway to Les Érables runs +s, the other one -s;
// - off-road starts (pavement, plaza, park, grass) first join the nearest
//   lane; destinations inside buildings end at the kerb, stations and NPC
//   plazas end in front of them, a rest area in front of its kiosk.
// The result is a fine polyline (~2 m spacing) with a speed limit per point,
// stop lines (traffic lights and STOP signs) and a simplified version for maps and the HUD.
import {
  BLOCK_SIZE, CITY_HALF, HOVER_LANE_EDGE, LANE_DIVIDER, LANE_INNER_CENTER, LANE_OUTER_CENTER, ROAD_HALF, blockCenterOf,
  distToRoadAxis, isInsideWorld, isParkBlock, isPlazaBlock,
} from '../../data/world';
import { CHARGING_STATIONS, NPC_SPOTS } from '../../data/stations';
import { hasSignal, hasStopSign } from '../world/signals';
import {
  ACCESS_HALF, HW_HALF_WIDTH, HW_KM0, HW_LANE_DIVIDER, HW_LENGTH, HW_START, HW_RAIL, IC, IC_DIRECT, IC_LOOP_R, IC_TANGENT, REST, SLIP_ROADS,
  hwFrame, hwPoint, hwProject, restAreaAt, restPoint, type HwFrame, type HwProjection,
} from '../../data/highway';
import { DISTRICT_STATIONS, DISTRICT_STATION_R, districtStationFront } from '../../data/districtStations';
import { ERABLES, ER_EDGES, erWorld, insideErables } from '../../data/erables';
import { RES, RES_EDGES, insideResidential, resWorld } from '../../data/residential';
import { Y_NET, YDE_START, insideYaounde, ydeNearestStreet, ydeStreets, ydeStreetsNear } from '../../data/yaounde';
import { dakarRoadPoint, dakarRoute, insideDakar } from '../../data/dakar';
import {
  ACCESS_LANE, GATE_IN, GATE_OUT, HW_LEFT, HW_RIGHT, MAIN_DOWN, MAIN_UP, NET_LINKS, NET_NODES, VIA_CITY,
  highwayLinkAt, hwLaneAt, linkPoint, linksFrom, nearestOnNet, netNode, netRoute, type NetLink,
} from './OuterNet';

export interface P { x: number; z: number }
export type SegKind = 'lane' | 'turn' | 'offroad' | 'ramp' | 'highway' | 'uturn' | 'rest';
/** Stop line before a junction: traffic lights, or a STOP sign (`sign`: on the city's ring road, in Les Érables). */
export interface StopPoint { index: number; ix: number; iz: number; axis: 'ns' | 'ew'; left: boolean; sign?: boolean }
export interface TurnMark { index: number; turn: 'left' | 'right' | 'uturn' }
export interface LanePath {
  pts: P[];
  kind: SegKind[];
  /** Speed limit at each point from its kind (m/s), 0 at the destination; bends: see `curv`. */
  vmax: number[];
  /** Curvature at each point (1/m): the bend speed comes from what the board can turn (cornerSpeed). */
  curv: number[];
  cum: number[];
  length: number;
  stops: StopPoint[];
  turns: TurnMark[];
  dest: P | null;
  summary: P[];
  /** Free roaming (no destination): the path is extended as the rider goes. */
  free: boolean;
  /** Carriageway of the last highway leg (+1: to Les Érables, +s; -1: to the city, -s; 0: none). */
  highwaySide: 1 | -1 | 0;
}

export interface Pose { x: number; z: number; heading: number }
export interface PlanOptions {
  /** Static-obstacle check for off-road legs (true = clear). */
  isClear?: (a: P, b: P) => boolean;
  /** Free roaming: turn requested at the next intersection. */
  queuedTurn?: 'left' | 'right' | null;
  /** Highway lane: right (kerb side) or left (median side); 'center' (older saves) is the right one. */
  highwayLane?: 'left' | 'center' | 'right';
  /** Free roaming in town: junctions planned ahead (3 by default; more at speed, to see far enough). */
  steps?: number;
  /** Autonomous roaming leg: no stop at the end (another leg follows). */
  roam?: boolean;
  /** Lane driven in town (default: the right-hand car lane). */
  cityLane?: CityLane;
  /** Rider's speed (m/s): a lane change is drawn long enough to be taken at that speed. */
  speed?: number;
}

/** Side acceleration of a lane change (m/s²): gentle, like a careful driver. */
const LANE_CHANGE_ACC = 1.4;
/**
 * Length a lane change of `width` metres takes at speed v (m/s), for an
 * S-shaped move (cosine blend of the side offset) at LANE_CHANGE_ACC.
 */
export function laneChangeLength(v: number, width: number): number {
  return Math.PI * Math.max(0, v) * Math.sqrt(Math.abs(width) / (2 * LANE_CHANGE_ACC));
}

/**
 * Lanes a rider can drive in town, left to right: the hover lane on the left
 * of the road (the hover lanes are two-way), the two car lanes, the hover lane
 * on the right. The hover lanes are split in two: the half next to the kerb
 * goes with the traffic beside it, the other half the other way.
 */
export type CityLane = 'hoverLeft' | 'inner' | 'outer' | 'hover';
export const CITY_LANES: CityLane[] = ['hoverLeft', 'inner', 'outer', 'hover'];
const HOVER_KERB_HALF = 11.2; // kerb-side half of a hover lane (9.3 … 12 m from the centre line)
const HOVER_INNER_HALF = 9.95; // other half, used the other way (riders pass 1.25 m apart)
/** Distance of each town lane to the right of the road centre line (negative = left). */
export const CITY_LANE_OFFSET: Record<CityLane, number> = {
  hoverLeft: -HOVER_INNER_HALF, inner: LANE_INNER_CENTER, outer: LANE_OUTER_CENTER, hover: HOVER_KERB_HALF,
};

/**
 * Town lane a rider at `pose` is in (relative to the direction it faces), or
 * null when not on a city street. Used when the autopilot takes over, so it
 * carries on in that lane.
 */
export function cityLaneAt(pose: Pose): CityLane | null {
  const { x, z } = pose;
  if (Math.max(Math.abs(x), Math.abs(z)) > CITY_HALF + ROAD_HALF) return null;
  const fx = Math.sin(pose.heading), fz = Math.cos(pose.heading);
  const alongX = Math.abs(fx) >= Math.abs(fz);
  const c = Math.round((alongX ? z : x) / BLOCK_SIZE) * BLOCK_SIZE;
  const lat = (alongX ? z : x) - c;
  if (Math.abs(lat) > ROAD_HALF) return null;
  const offRight = alongX ? lat * Math.sign(fx) : -lat * Math.sign(fz);
  if (offRight >= HOVER_LANE_EDGE) return 'hover';
  if (offRight <= -HOVER_LANE_EDGE) return 'hoverLeft';
  if (offRight > 0 && offRight < LANE_DIVIDER) return 'inner';
  return 'outer';
}

// ---------------------------------------------------------------------------
// Geometry helpers
// ---------------------------------------------------------------------------
const DIRS: P[] = [{ x: 1, z: 0 }, { x: -1, z: 0 }, { x: 0, z: 1 }, { x: 0, z: -1 }];
const GRID_N = 21; // intersections per axis
const GRID_MIN = -CITY_HALF;
// City driving lane (distance right of the centre line): the right-hand car
// lane unless the rider picked another one (set for the duration of a plan).
let LANE = LANE_OUTER_CENTER;
/** Plans with the town lane of `opts` (restored afterwards). */
function withCityLane<T>(lane: CityLane | undefined, fn: () => T): T {
  const prev = LANE;
  LANE = CITY_LANE_OFFSET[lane ?? 'outer'];
  try {
    return fn();
  } finally {
    LANE = prev;
  }
}
/** Side of the road the town lane is on: 1 = right (the usual), -1 = left (two-way hover lane). */
const laneSide = () => (LANE < 0 ? -1 : 1);
const KERB_LANE = 10.4; // pull-over position
const kerbOff = () => KERB_LANE * laneSide();
const BOX = ROAD_HALF; // half size of an intersection box
const STOP = ROAD_HALF + 4.6; // stop line distance from the intersection centre

const add = (a: P, b: P, k = 1): P => ({ x: a.x + b.x * k, z: a.z + b.z * k });
const dist = (a: P, b: P) => Math.hypot(a.x - b.x, a.z - b.z);
const right = (d: P): P => ({ x: -d.z, z: d.x });
const neg = (d: P): P => ({ x: -d.x, z: -d.z });
const alongX = (di: number) => di < 2;
const opposite = (di: number) => di ^ 1;

function dirIndex(d: P): number {
  if (Math.abs(d.x) >= Math.abs(d.z)) return d.x >= 0 ? 0 : 1;
  return d.z >= 0 ? 2 : 3;
}
function headingVec(h: number): P {
  return { x: Math.sin(h), z: Math.cos(h) };
}
/** Point in the lane of direction `di` on the road whose centre line is `c`, at along-coordinate `a`. */
function laneP(di: number, c: number, a: number, off = LANE): P {
  const d = DIRS[di];
  const base = alongX(di) ? { x: a, z: c } : { x: c, z: a };
  return add(base, right(d), off);
}
function turnKind(din: number, dout: number): 'straight' | 'left' | 'right' | 'uturn' {
  if (din === dout) return 'straight';
  if (dout === opposite(din)) return 'uturn';
  const r = right(DIRS[din]);
  const d = DIRS[dout];
  return r.x * d.x + r.z * d.z > 0 ? 'right' : 'left';
}
const gridCoord = (k: number) => GRID_MIN + k * BLOCK_SIZE;
const gridIndex = (v: number) => Math.round((v - GRID_MIN) / BLOCK_SIZE);
const inGrid = (k: number) => k >= 0 && k < GRID_N;

// ---------------------------------------------------------------------------
// Path builder
// ---------------------------------------------------------------------------
/** Straight lanes and carriageways (m/s): above any board's top speed. */
const STRAIGHT_VMAX = 200;

/**
 * Fastest speed (m/s) a board can take a bend of curvature `k` (1/m) at:
 * its turn rate falls with speed (steerRate / (1 + v / 18), see
 * HoverboardPhysics), so v (1 + v / 18) ≤ margin × steerRate / k. The margin
 * keeps some steering in hand to stay on the line: 80 % on carriageways and
 * lanes, 60 % in the tight turns of junctions, U-turns and off-road bits.
 */
export function cornerSpeed(k: number, steerRate: number, kind: SegKind): number {
  if (k < 1e-4) return Infinity;
  const margin = kind === 'highway' || kind === 'lane' || kind === 'ramp' ? 0.8 : 0.6;
  const X = (margin * Math.max(0.5, steerRate)) / k;
  return (-18 + Math.sqrt(324 + 72 * X)) / 2;
}

class Builder {
  pts: P[] = [];
  kind: SegKind[] = [];
  stops: StopPoint[] = [];
  turns: TurnMark[] = [];

  add(p: P, k: SegKind) {
    const last = this.pts[this.pts.length - 1];
    if (last && dist(last, p) < 0.25) {
      // keep the most restrictive kind at duplicated points
      if (k !== 'lane' && k !== 'highway') this.kind[this.kind.length - 1] = k;
      return;
    }
    this.pts.push(p);
    this.kind.push(k);
  }
  last(): P {
    return this.pts[this.pts.length - 1];
  }
  line(a: P, b: P, k: SegKind, step = 2) {
    const n = Math.max(1, Math.ceil(dist(a, b) / step));
    for (let i = 0; i <= n; i++) this.add({ x: a.x + (b.x - a.x) * (i / n), z: a.z + (b.z - a.z) * (i / n) }, k);
  }
  lineTo(b: P, k: SegKind, step = 2) {
    const a = this.last();
    if (!a) this.add(b, k);
    else this.line(a, b, k, step);
  }
  quad(a: P, c: P, b: P, k: SegKind) {
    const len = dist(a, c) + dist(c, b);
    const n = Math.max(4, Math.ceil(len / 1.5));
    for (let i = 0; i <= n; i++) {
      const t = i / n, u = 1 - t;
      this.add({ x: u * u * a.x + 2 * u * t * c.x + t * t * b.x, z: u * u * a.z + 2 * u * t * c.z + t * t * b.z }, k);
    }
  }
  cubic(a: P, c1: P, c2: P, b: P, k: SegKind) {
    const len = dist(a, c1) + dist(c1, c2) + dist(c2, b);
    const n = Math.max(6, Math.ceil(len / 1.5));
    for (let i = 0; i <= n; i++) {
      const t = i / n, u = 1 - t;
      const w0 = u * u * u, w1 = 3 * u * u * t, w2 = 3 * u * t * t, w3 = t * t * t;
      this.add({ x: w0 * a.x + w1 * c1.x + w2 * c2.x + w3 * b.x, z: w0 * a.z + w1 * c1.z + w2 * c2.z + w3 * b.z }, k);
    }
  }
  markTurn(turn: TurnMark['turn']) {
    this.turns.push({ index: this.pts.length - 1, turn });
  }
  /** Stop line at the last point (or point `index`), if junction (ix, iz) has lights or a STOP sign for this approach. */
  stop(ix: number, iz: number, axis: 'ns' | 'ew', left: boolean, index = this.pts.length - 1) {
    if (hasSignal(ix, iz)) this.stops.push({ index, ix, iz, axis, left });
    else if (hasStopSign(ix, iz, axis)) this.stops.push({ index, ix, iz, axis, left, sign: true });
  }
  /**
   * Re-planned just before a stop line, the lead-in to the lane may already
   * run past it: that line still holds (lights, STOP) while the rider has not
   * crossed it, so it goes on the lead-in point closest to it.
   */
  leadStop(line: P, ix: number, iz: number, axis: 'ns' | 'ew', left: boolean, along: (p: P) => number) {
    const start = this.pts[0];
    const aL = along(line);
    if (!start || aL - along(start) <= 0.5) return; // already past it (or no lead-in)
    const last = this.pts.length - 1;
    if (aL >= along(this.pts[last])) {
      // The lead-in ends just short of the line (under 0.5 m): the stop is there
      if (aL - along(this.pts[last]) <= 0.6) this.stop(ix, iz, axis, left, last);
      return;
    }
    for (let i = 0; i + 1 < this.pts.length; i++) {
      const a0 = along(this.pts[i]), a1 = along(this.pts[i + 1]);
      if (!(a0 < aL && a1 >= aL)) continue;
      // The point of the lead-in level with the line (inserted unless one is already there)
      const t = (aL - a0) / (a1 - a0);
      const q = { x: this.pts[i].x + (this.pts[i + 1].x - this.pts[i].x) * t, z: this.pts[i].z + (this.pts[i + 1].z - this.pts[i].z) * t };
      const at = i + 1;
      if (dist(q, this.pts[at]) >= 0.25) {
        this.pts.splice(at, 0, q);
        this.kind.splice(at, 0, this.kind[at]);
        for (const m of [...this.stops, ...this.turns]) if (m.index >= at) m.index++;
      }
      if (dist(this.pts[at], line) < 4) this.stop(ix, iz, axis, left, at);
      return;
    }
  }

  build(dest: P | null, free: boolean, highwaySide: 1 | -1 | 0): LanePath {
    const n = this.pts.length;
    const cum = new Array<number>(n).fill(0);
    for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + dist(this.pts[i - 1], this.pts[i]);
    // Curvature at each point (the noise of the sampling smoothed out: the
    // sharpest of the 5 points around). Bends are no longer slowed down for
    // comfort: the autopilot takes them as fast as the board can turn
    // (cornerSpeed, with the board's own steering).
    const raw = new Array<number>(n).fill(0);
    for (let i = 1; i < n - 1; i++) {
      const a = this.pts[i - 1], b = this.pts[i], c = this.pts[i + 1];
      const h1 = Math.atan2(b.x - a.x, b.z - a.z), h2 = Math.atan2(c.x - b.x, c.z - b.z);
      let dh = Math.abs(h2 - h1);
      if (dh > Math.PI) dh = Math.PI * 2 - dh;
      const ds = (dist(a, b) + dist(b, c)) / 2 || 1;
      raw[i] = dh / ds;
    }
    const curv = raw.map((_, i) => {
      let m = 0;
      for (let j = Math.max(0, i - 2); j <= Math.min(n - 1, i + 2); j++) m = Math.max(m, raw[j]);
      return m;
    });
    // Speed limit of each kind of segment (straight lanes: none of their own,
    // the set speed and the board decide; ramps: their 70 km/h limit, their
    // ends slowed by the autopilot, see AutopilotSystem)
    const sm = this.kind.map((k) => ({ offroad: 3.5, rest: 6, ramp: 20, uturn: 5, turn: STRAIGHT_VMAX, lane: STRAIGHT_VMAX, highway: STRAIGHT_VMAX }[k]));
    if (dest && n) sm[n - 1] = 0;
    for (let i = n - 2; i >= 0; i--) {
      const ds = cum[i + 1] - cum[i];
      sm[i] = Math.min(sm[i], Math.sqrt(sm[i + 1] * sm[i + 1] + 2 * 2.2 * ds));
    }
    return {
      pts: this.pts, kind: this.kind, vmax: sm, curv, cum, length: n ? cum[n - 1] : 0, stops: this.stops, turns: this.turns,
      dest, summary: simplify(this.pts, 1.2), free, highwaySide,
    };
  }
}

/** Ramer–Douglas–Peucker simplification (for maps and turn-by-turn guidance). */
export function simplify(pts: P[], tol: number): P[] {
  if (pts.length < 3) return pts.slice();
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const A = pts[a], B = pts[b];
    const dx = B.x - A.x, dz = B.z - A.z;
    const len = Math.hypot(dx, dz) || 1e-6;
    let best = -1, bestD = tol;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((pts[i].x - A.x) * dz - (pts[i].z - A.z) * dx) / len;
      if (d > bestD) {
        bestD = d;
        best = i;
      }
    }
    if (best >= 0) {
      keep[best] = 1;
      stack.push([a, best], [best, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}


// ---------------------------------------------------------------------------
// Highway frame
// ---------------------------------------------------------------------------
const _hf = {} as HwFrame;
const _hp = {} as HwProjection;
/** The highway's axis at s: its point, the direction of +s, and the way across to the right of it. */
export function highwayFrame(s: number) {
  const f = hwFrame(s, _hf);
  return { m: { x: f.x, z: f.z }, t: { x: f.fx, z: f.fz }, n: { x: f.rx, z: f.rz } };
}
/** Along the highway and across it (> 0: the carriageway to Les Érables, driven +s). */
export function highwayOffset(x: number, z: number): { s: number; off: number } {
  const p = hwProject(x, z, true, _hp)!;
  return { s: p.s, off: p.off };
}
const hwPt = (s: number, off: number): P => hwPoint(s, off);

// The city's only way out: its east gate, where the Boulevard Tenza carries
// on as the access road to the interchange
const GATE = { city: { x: CITY_HALF, z: 0 }, n: { x: 1, z: 0 } };
/** True inside the building footprint area of a built block (not parks/plazas). */
export function inBuildingLot(p: P): boolean {
  if (Math.max(Math.abs(p.x), Math.abs(p.z)) > CITY_HALF) return false;
  if (distToRoadAxis(p.x) <= ROAD_HALF || distToRoadAxis(p.z) <= ROAD_HALF) return false;
  const bx = blockCenterOf(p.x), bz = blockCenterOf(p.z);
  if (isParkBlock(bx, bz) || isPlazaBlock(bx, bz)) return false;
  return Math.abs(p.x - bx) < 14.3 && Math.abs(p.z - bz) < 14.3;
}
function crossesLot(a: P, b: P): boolean {
  const n = Math.max(1, Math.ceil(dist(a, b)));
  for (let i = 1; i <= n; i++) if (inBuildingLot({ x: a.x + (b.x - a.x) * (i / n), z: a.z + (b.z - a.z) * (i / n) })) return true;
  return false;
}

// ---------------------------------------------------------------------------
// City targets and starts
// ---------------------------------------------------------------------------
interface CityTarget {
  kind: 'road' | 'kerb' | 'plaza';
  axisX: boolean; // road runs along x
  c: number; // road centre-line coordinate
  a: number; // along coordinate of the arrival
  dirs: number[]; // allowed arrival directions
  final?: P[]; // off-road final leg (plaza)
  arrival: P;
}

function roadTarget(x: number, z: number): CityTarget {
  const onX = distToRoadAxis(z) <= ROAD_HALF; // road along x at z = round(z)
  const axisX = onX;
  const c = axisX ? Math.round(z / BLOCK_SIZE) * BLOCK_SIZE : Math.round(x / BLOCK_SIZE) * BLOCK_SIZE;
  let a = Math.max(-CITY_HALF + 16, Math.min(CITY_HALF - 16, axisX ? x : z));
  // Not inside an intersection box: move just past it (towards the original point)
  const near = Math.round(a / BLOCK_SIZE) * BLOCK_SIZE;
  if (Math.abs(a - near) < 15) a = near + (a >= near ? 15 : -15);
  if (Math.abs(a) > CITY_HALF - 15) a = Math.sign(a) * (CITY_HALF - 16);
  const dirs = axisX ? [0, 1] : [2, 3];
  // Side of the road the point is on picks the lane direction when obvious
  const lat = axisX ? z - c : x - c;
  let pick = dirs;
  if (Math.abs(lat) > 1.5) {
    pick = dirs.filter((di) => {
      const r = right(DIRS[di]);
      return (axisX ? r.z : r.x) * lat * laneSide() > 0;
    });
  }
  const di = pick[0];
  return { kind: 'road', axisX, c, a, dirs: pick, arrival: laneP(di, c, a) };
}

function cityTarget(x: number, z: number): CityTarget {
  const cx = Math.max(-CITY_HALF, Math.min(CITY_HALF, x)), cz = Math.max(-CITY_HALF, Math.min(CITY_HALF, z));
  if (distToRoadAxis(cx) <= ROAD_HALF || distToRoadAxis(cz) <= ROAD_HALF) return roadTarget(cx, cz);
  const bx = blockCenterOf(cx), bz = blockCenterOf(cz);
  const special = isPlazaBlock(bx, bz) && (CHARGING_STATIONS.some((s) => s.x === bx && s.z === bz) || NPC_SPOTS.some((s) => s.x === bx && s.z === bz));
  if (special) {
    // Approach from the south street (+z), travelling west so the plaza is on the
    // right; stop in front of the charging terminals / the character.
    // (riding the left-hand hover lane: travelling east, plaza on the left)
    const c = bz + BLOCK_SIZE / 2;
    const di = laneSide() > 0 ? 1 : 0; // -x (+x)
    const final = [{ x: bx, z: bz + 16 }, { x: bx, z: bz + 5 }];
    return { kind: 'plaza', axisX: true, c, a: bx, dirs: [di], final, arrival: final[1] };
  }
  // Building / park block: stop at the kerb of the nearest street, block on the
  // side of the lane driven (the right, or the left in the left-hand hover lane)
  const lx = cx - bx, lz = cz - bz;
  const flip = laneSide() < 0;
  if (Math.abs(lx) > Math.abs(lz)) {
    const c = bx + Math.sign(lx || 1) * BLOCK_SIZE / 2;
    const a = Math.max(bz - 14, Math.min(bz + 14, cz));
    const di = (lx > 0) !== flip ? 2 : 3;
    return { kind: 'kerb', axisX: false, c, a, dirs: [di], arrival: laneP(di, c, a, kerbOff()) };
  }
  const c = bz + Math.sign(lz || 1) * BLOCK_SIZE / 2;
  const a = Math.max(bx - 14, Math.min(bx + 14, cx));
  const di = (lz > 0) !== flip ? 1 : 0;
  return { kind: 'kerb', axisX: true, c, a, dirs: [di], arrival: laneP(di, c, a, kerbOff()) };
}

interface CityStart {
  di: number;
  c: number;
  a: number; // along coordinate where the lane is reached
  cost: number;
  lead: (b: Builder) => void; // path from the pose to laneP(di, c, a)
}

function cityStarts(pose: Pose, opts: PlanOptions): CityStart[] {
  const { x, z } = pose;
  const h = headingVec(pose.heading);
  const out: CityStart[] = [];
  const clear = opts.isClear ?? (() => true);
  const onZroad = distToRoadAxis(x) <= ROAD_HALF + 0.5 && Math.abs(z) <= CITY_HALF + ROAD_HALF;
  const onXroad = distToRoadAxis(z) <= ROAD_HALF + 0.5 && Math.abs(x) <= CITY_HALF + ROAD_HALF;
  const pushRoad = (axisX: boolean) => {
    const c = axisX ? Math.round(z / BLOCK_SIZE) * BLOCK_SIZE : Math.round(x / BLOCK_SIZE) * BLOCK_SIZE;
    const along = axisX ? x : z;
    for (const di of axisX ? [0, 1] : [2, 3]) {
      const d = DIRS[di];
      const align = d.x * h.x + d.z * h.z; // 1 = already facing that way
      if (align > -0.3) {
        const here = laneP(di, c, along);
        const lateral = Math.abs((x - here.x) * right(d).x + (z - here.z) * right(d).z);
        // Moving over to the lane: a real lane change (longer when it is further
        // away), finished before the next stop line
        const sg = alongX(di) ? d.x : d.z;
        const nx = nextIntersection(di, c, along);
        const room = nx ? ((alongX(di) ? gridCoord(nx.kx) : gridCoord(nx.kz)) - along) * sg - STOP - 2 : Infinity;
        const sameRoad = align > 0.9 && lateral <= 2 * ROAD_HALF;
        // (at speed, long enough to be taken without slowing down, as room allows)
        const comfort = laneChangeLength(opts.speed ?? 0, lateral);
        const want = sameRoad && lateral > 0.3 ? Math.min(room, Math.max(lateral > 1.5 ? (lateral <= 5 ? lateral * 3.5 : lateral * 2.2) : 0, comfort)) : 0;
        const a = along + sg * Math.max(7, lateral * 1.3, want);
        const rd = right(d);
        const side0 = (x - here.x) * rd.x + (z - here.z) * rd.z; // signed offset from the lane
        out.push({
          di, c, a, cost: (1 - align) * 12 + lateral * 0.5,
          // Riding along the road: an S from where the rider is into the lane
          // (no kink the speed plan would take for a sharp bend); otherwise straight in
          lead: sameRoad ? (b) => {
            const n = Math.max(2, Math.ceil(Math.abs(a - along) / 2));
            for (let i = 0; i <= n; i++) {
              const u = i / n, q = laneP(di, c, along + (a - along) * u), w = side0 * (1 + Math.cos(Math.PI * u)) / 2;
              b.add({ x: q.x + rd.x * w, z: q.z + rd.z * w }, 'lane');
            }
          } : (b) => b.line({ x, z }, laneP(di, c, a), 'lane'),
        });
      } else {
        // U-turn onto the opposite lane
        const rev = opposite(di);
        const rd = DIRS[rev];
        const e = laneP(rev, c, along + (alongX(rev) ? rd.x : rd.z) * 2);
        const xEnd = laneP(di, c, along + (alongX(rev) ? rd.x : rd.z) * 2);
        const a = along + (alongX(rev) ? rd.x : rd.z) * 2;
        out.push({
          di, c, a, cost: 45,
          lead: (b) => {
            b.line({ x, z }, e, 'lane');
            b.cubic(e, add(e, rd, 9), add(xEnd, rd, 9), xEnd, 'uturn');
            b.markTurn('uturn');
          },
        });
      }
    }
  };
  if (onXroad) pushRoad(true);
  if (onZroad) pushRoad(false);
  if (out.length) return out;

  // Grass ring between the city and the highway: join the edge road
  if (Math.max(Math.abs(x), Math.abs(z)) > CITY_HALF + ROAD_HALF) {
    const axisX = Math.abs(z) >= Math.abs(x);
    const c = axisX ? Math.sign(z) * CITY_HALF : Math.sign(x) * CITY_HALF;
    const along = Math.max(-CITY_HALF + 18, Math.min(CITY_HALF - 18, axisX ? x : z));
    for (const di of axisX ? [0, 1] : [2, 3]) {
      const d = DIRS[di];
      const align = d.x * h.x + d.z * h.z;
      const sg = alongX(di) ? d.x : d.z;
      // Join ahead of the rider in that direction (never behind)
      const a = sg > 0 ? Math.max(along, axisX ? x : z) + 10 : Math.min(along, axisX ? x : z) - 10;
      if (Math.abs(a) > CITY_HALF - 14) continue;
      out.push({ di, c, a, cost: 20 + (1 - align) * 10, lead: (b) => b.line({ x, z }, laneP(di, c, a), 'offroad') });
    }
    return out;
  }

  // Inside a block (pavement, plaza, park): leave by a clear straight line
  const bx = blockCenterOf(x), bz = blockCenterOf(z);
  const lx = x - bx, lz = z - bz;
  const sides = [
    { axisX: false, c: bx + BLOCK_SIZE / 2, edge: 18 - lx, n: { x: 1, z: 0 } },
    { axisX: false, c: bx - BLOCK_SIZE / 2, edge: 18 + lx, n: { x: -1, z: 0 } },
    { axisX: true, c: bz + BLOCK_SIZE / 2, edge: 18 - lz, n: { x: 0, z: 1 } },
    { axisX: true, c: bz - BLOCK_SIZE / 2, edge: 18 + lz, n: { x: 0, z: -1 } },
  ];
  for (const sd of sides) {
    const along = sd.axisX ? x : z;
    for (const shift of [0, 2.5, -2.5, 5, -5, 8, -8]) {
      const exitAlong = along + shift;
      const exit = sd.axisX ? { x: exitAlong, z: sd.c - sd.n.z * (ROAD_HALF - 1) } : { x: sd.c - sd.n.x * (ROAD_HALF - 1), z: exitAlong };
      if (crossesLot({ x, z }, exit) || !clear({ x, z }, exit)) continue;
      for (const di of sd.axisX ? [0, 1] : [2, 3]) {
        const d = DIRS[di];
        const sg = alongX(di) ? d.x : d.z;
        // A shifted exit already moves along the street: keep going that way.
        if (shift !== 0 && Math.sign(shift) !== sg) continue;
        const a = exitAlong + sg * 9;
        const align = d.x * h.x + d.z * h.z;
        const facing = sd.n.x * h.x + sd.n.z * h.z;
        out.push({
          di, c: sd.c, a,
          cost: sd.edge * 1.5 + Math.abs(shift) * 2 + (1 - align) * 4 + (1 - facing) * 6,
          lead: (b) => {
            b.line({ x, z }, exit, 'offroad');
            b.line(exit, laneP(di, sd.c, a), 'lane');
          },
        });
      }
      break;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// City Dijkstra over (intersection, heading)
// ---------------------------------------------------------------------------
const TURN_COST = { straight: 0, right: 8, left: 18, uturn: 55 };
interface GridNode { kx: number; kz: number; di: number }
const nodeId = (kx: number, kz: number, di: number) => (kx * GRID_N + kz) * 4 + di;

class Heap {
  private a: [number, number][] = [];
  push(cost: number, id: number) {
    const a = this.a;
    a.push([cost, id]);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p][0] <= a[i][0]) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop(): [number, number] | undefined {
    const a = this.a;
    if (!a.length) return undefined;
    const top = a[0];
    const last = a.pop()!;
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1;
        let m = i;
        if (l < a.length && a[l][0] < a[m][0]) m = l;
        if (r < a.length && a[r][0] < a[m][0]) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top;
  }
  get size() {
    return this.a.length;
  }
}

/** The intersection a rider in lane (di, c) at along-coordinate `a` reaches next. */
function nextIntersection(di: number, c: number, a: number): GridNode | null {
  const d = DIRS[di];
  const sgn = alongX(di) ? d.x : d.z;
  const g = sgn > 0 ? Math.ceil((a + BOX + 2 - GRID_MIN) / BLOCK_SIZE) : Math.floor((a - BOX - 2 - GRID_MIN) / BLOCK_SIZE);
  const kc = gridIndex(c);
  if (!inGrid(g) || !inGrid(kc)) return null;
  return alongX(di) ? { kx: g, kz: kc, di } : { kx: kc, kz: g, di };
}
const nodePos = (n: GridNode): P => ({ x: gridCoord(n.kx), z: gridCoord(n.kz) });

type CityGoal =
  | { type: 'target'; t: CityTarget }
  | { type: 'ramp'; k: number }; // leave the city by ramp k (heading outward)

interface CityPlan {
  cost: number;
  start: CityStart;
  nodes: GridNode[]; // intersections traversed, `di` = heading when leaving it
  goal: CityGoal;
  direct: boolean;
}

/** The gate's junction and the heading out of the city there (k: always 0, the only gate). */
function rampNode(_k: number): { kx: number; kz: number; outDi: number } {
  return { kx: gridIndex(GATE.city.x), kz: gridIndex(GATE.city.z), outDi: dirIndex(GATE.n) };
}
function planCity(starts: CityStart[], goal: CityGoal, fromRamp: number | null): CityPlan | null {
  const best = new Map<number, number>();
  const prev = new Map<number, number>();
  const startOf = new Map<number, number>();
  const heap = new Heap();
  let bestPlan: CityPlan | null = null;

  const seed = (n: GridNode, cost: number, si: number) => {
    const id = nodeId(n.kx, n.kz, n.di);
    if (cost < (best.get(id) ?? Infinity)) {
      best.set(id, cost);
      startOf.set(id, si);
      prev.delete(id);
      heap.push(cost, id);
    }
  };

  // Target arrival from an intersection (kx,kz) when leaving it with heading `dout`.
  const goalCostFrom = (kx: number, kz: number, dout: number): number => {
    if (goal.type === 'ramp') {
      const r = rampNode(goal.k);
      return kx === r.kx && kz === r.kz && dout === r.outDi ? 0 : Infinity;
    }
    const t = goal.t;
    if (!t.dirs.includes(dout)) return Infinity;
    if (alongX(dout) !== t.axisX) return Infinity;
    const p = { x: gridCoord(kx), z: gridCoord(kz) };
    const c = t.axisX ? p.z : p.x;
    if (Math.abs(c - t.c) > 0.5) return Infinity;
    const a0 = t.axisX ? p.x : p.z;
    const sgn = alongX(dout) ? DIRS[dout].x : DIRS[dout].z;
    const ahead = (t.a - a0) * sgn;
    return ahead >= BOX + 1 && ahead <= BLOCK_SIZE + BOX + 1 ? ahead : Infinity;
  };

  starts.forEach((s, si) => {
    // Direct: target on the same lane ahead, before the next intersection
    if (goal.type === 'target') {
      const t = goal.t;
      if (t.dirs.includes(s.di) && t.axisX === alongX(s.di) && Math.abs(t.c - s.c) < 0.5) {
        const sgn = alongX(s.di) ? DIRS[s.di].x : DIRS[s.di].z;
        const ahead = (t.a - s.a) * sgn;
        const nx = nextIntersection(s.di, s.c, s.a);
        const nextAt = nx ? ((alongX(s.di) ? gridCoord(nx.kx) : gridCoord(nx.kz)) - s.a) * sgn : Infinity;
        if (ahead > 2 && ahead < nextAt) {
          const cost = s.cost + ahead;
          if (!bestPlan || cost < bestPlan.cost) bestPlan = { cost, start: s, nodes: [], goal, direct: true };
        }
      }
    }
    const n = nextIntersection(s.di, s.c, s.a);
    if (!n) return;
    const p = nodePos(n);
    const d = Math.abs((alongX(s.di) ? p.x : p.z) - s.a);
    seed(n, s.cost + d, si);
  });
  if (fromRamp !== null) {
    // Coming off ramp k into its city intersection, heading inward
    const r = rampNode(fromRamp);
    const n = { kx: r.kx, kz: r.kz, di: opposite(r.outDi) };
    const id = nodeId(n.kx, n.kz, n.di);
    best.set(id, 0);
    startOf.set(id, -1);
    heap.push(0, id);
  }

  let goalId = -1, goalDout = -1;
  let goalCost = bestPlan ? (bestPlan as CityPlan).cost : Infinity;
  while (heap.size) {
    const [cost, id] = heap.pop()!;
    if (cost > (best.get(id) ?? Infinity)) continue;
    if (cost >= goalCost) break;
    const di = id % 4, k = (id - di) / 4, kz = k % GRID_N, kx = (k - kz) / GRID_N;
    for (let dout = 0; dout < 4; dout++) {
      const tk = turnKind(di, dout);
      const tc = TURN_COST[tk];
      const g = goalCostFrom(kx, kz, dout);
      if (g < Infinity && cost + tc + g < goalCost) {
        goalCost = cost + tc + g;
        goalId = id;
        goalDout = dout;
      }
      const nkx = kx + (dout === 0 ? 1 : dout === 1 ? -1 : 0);
      const nkz = kz + (dout === 2 ? 1 : dout === 3 ? -1 : 0);
      if (!inGrid(nkx) || !inGrid(nkz)) continue;
      const nid = nodeId(nkx, nkz, dout);
      const nc = cost + tc + BLOCK_SIZE;
      if (nc < (best.get(nid) ?? Infinity)) {
        best.set(nid, nc);
        prev.set(nid, id);
        startOf.set(nid, startOf.get(id)!);
        heap.push(nc, nid);
      }
    }
  }
  if (goalId < 0) return bestPlan;
  // Reconstruct the intersections chain
  const chain: GridNode[] = [];
  let cur: number | undefined = goalId;
  while (cur !== undefined) {
    const di = cur % 4, k = (cur - di) / 4, kz = k % GRID_N, kx = (k - kz) / GRID_N;
    chain.push({ kx, kz, di });
    cur = prev.get(cur);
  }
  chain.reverse();
  // Convert "arrived with heading" into "leaving with heading"
  const nodes: GridNode[] = chain.map((n, i) => ({ kx: n.kx, kz: n.kz, di: i + 1 < chain.length ? chain[i + 1].di : goalDout }));
  const si = startOf.get(chain[0] ? nodeId(chain[0].kx, chain[0].kz, chain[0].di) : goalId) ?? -1;
  const start = si >= 0 ? starts[si] : (null as unknown as CityStart);
  return { cost: goalCost, start, nodes: nodes.map((n, i) => ({ ...n, arrive: chain[i].di } as GridNode & { arrive: number })), goal, direct: false };
}

/** Emits the lane geometry for a city plan (after the start lead or a ramp). */
function emitCity(b: Builder, plan: CityPlan, fromRamp: number | null) {
  let di: number, c: number, a: number;
  if (plan.start && fromRamp === null) {
    plan.start.lead(b);
    di = plan.start.di;
    c = plan.start.c;
    a = plan.start.a;
  } else {
    const r = rampNode(fromRamp!);
    di = opposite(r.outDi);
    const p = nodePos({ kx: r.kx, kz: r.kz, di });
    c = alongX(di) ? p.z : p.x;
    const sgn = alongX(di) ? DIRS[di].x : DIRS[di].z;
    a = (alongX(di) ? p.x : p.z) - sgn * (BOX + 8);
  }
  if (plan.direct) {
    emitArrival(b, plan.goal, di, c, a);
    return;
  }
  const nodes = plan.nodes as (GridNode & { arrive: number })[];
  const led = Boolean(plan.start) && fromRamp === null;
  nodes.forEach((n, k) => {
    const p = nodePos(n);
    const din = n.arrive;
    const dout = n.di;
    const sgn = alongX(din) ? DIRS[din].x : DIRS[din].z;
    const cIn = alongX(din) ? p.z : p.x;
    const aC = alongX(din) ? p.x : p.z;
    // Approach: stop line (lights or STOP sign) then the box entry
    const stopA = aC - sgn * STOP;
    const entry = laneP(din, cIn, aC - sgn * BOX);
    if ((stopA - a) * sgn > 0.5) {
      b.lineTo(laneP(din, cIn, stopA), 'lane');
      b.stop(p.x, p.z, alongX(din) ? 'ew' : 'ns', turnKind(din, dout) === 'left');
    } else if (k === 0 && led) {
      b.leadStop(laneP(din, cIn, stopA), p.x, p.z, alongX(din) ? 'ew' : 'ns', turnKind(din, dout) === 'left', (q) => (alongX(din) ? q.x : q.z) * sgn);
    }
    b.lineTo(entry, 'lane');
    const tk = turnKind(din, dout);
    const cOut = alongX(dout) ? p.z : p.x;
    const aOutC = alongX(dout) ? p.x : p.z;
    const sOut = alongX(dout) ? DIRS[dout].x : DIRS[dout].z;
    const exit = laneP(dout, cOut, aOutC + sOut * BOX);
    if (tk === 'straight') {
      b.lineTo(exit, 'lane');
    } else if (tk === 'uturn') {
      const e = laneP(din, cIn, aC - sgn * 4);
      const x = laneP(dout, cOut, aC - sgn * 4);
      b.lineTo(e, 'turn');
      b.cubic(e, add(e, DIRS[din], 10), add(x, DIRS[din], 10), x, 'uturn');
      b.markTurn('uturn');
      b.lineTo(laneP(dout, cOut, aC - sgn * (BOX + 2)), 'lane');
    } else {
      const ctrl = alongX(din) ? { x: exit.x, z: entry.z } : { x: entry.x, z: exit.z };
      b.quad(entry, ctrl, exit, 'turn');
      b.markTurn(tk);
    }
    di = dout;
    c = cOut;
    a = tk === 'uturn' ? aC - sgn * (BOX + 2) : aOutC + sOut * BOX;
  });
  emitArrival(b, plan.goal, di, c, a);
}

function emitArrival(b: Builder, goal: CityGoal, di: number, c: number, a: number) {
  if (goal.type === 'ramp') {
    // Continue out of the city box towards the ramp: handled by the highway emitter
    return;
  }
  const t = goal.t;
  const sgn = alongX(di) ? DIRS[di].x : DIRS[di].z;
  if (t.kind === 'road') {
    b.lineTo(laneP(di, c, t.a), 'lane');
    return;
  }
  if (t.kind === 'kerb') {
    const pull = sgn > 0 ? Math.max(a, t.a - 12) : Math.min(a, t.a + 12);
    b.lineTo(laneP(di, c, pull), 'lane');
    b.lineTo(laneP(di, c, t.a, kerbOff()), 'lane');
    return;
  }
  // Plaza: right turn into the square, then straight to the terminals
  const f = t.final!;
  const entry = laneP(di, c, sgn > 0 ? Math.max(a, t.a - 11) : Math.min(a, t.a + 11));
  b.lineTo(entry, 'lane');
  const corner = laneP(di, c, t.a);
  b.quad(entry, corner, f[0], 'offroad');
  b.lineTo(f[1], 'offroad');
}

// ---------------------------------------------------------------------------
// Outside the city: the access road and the cloverleaf, the highway, the rest
// areas, the way down to Les Érables and its streets. All of it is the lane
// graph of OuterNet: a route is a chain of its links, entered from where the
// rider is (a lead-in) and left at the destination.
// ---------------------------------------------------------------------------
/** Lateral offset of the chosen lane on the carriageway of `side` (signed like highwayOffset). */
export function highwayLaneOffset(side: 1 | -1, pref: PlanOptions['highwayLane']): number {
  return laneOff(side, pref);
}
/** Point of the highway at s and signed offset. */
export function highwayLanePoint(s: number, off: number): P {
  return hwPt(s, off);
}
/**
 * True on the highway's carriageways (hard shoulders included). `heading`:
 * the way the rider faces, to tell who crosses the bridge of the access road
 * from who rides under it.
 */
export function isOnHighwayCarriageway(x: number, z: number, heading?: number): boolean {
  const p = hwProject(x, z, false, _hp);
  if (!p || p.s <= HW_START || p.s >= HW_LENGTH || Math.abs(p.off) > HW_HALF_WIDTH) return false;
  if (heading !== undefined && Math.abs(p.s - HW_KM0) <= ACCESS_HALF + 1) {
    const f = hwFrame(p.s, _hf);
    if (Math.abs(Math.sin(heading) * f.fx + Math.cos(heading) * f.fz) < 0.5) return false;
  }
  return true;
}
function laneOff(side: 1 | -1, pref: PlanOptions['highwayLane']) {
  // Two lanes a way: never between them (an old 'center' setting is the right lane)
  return side * (pref === 'left' ? HW_LEFT : HW_RIGHT);
}

type Zone = 'city' | 'outer' | 'offmap';

function zoneOf(x: number, z: number): Zone {
  const m = Math.max(Math.abs(x), Math.abs(z));
  if (m <= CITY_HALF + ROAD_HALF) return 'city';
  // (the access road starts at the gate, across the strip of grass round the city)
  if (x > CITY_HALF + ROAD_HALF && Math.abs(z) <= ACCESS_HALF + 0.5) return 'outer';
  if (m <= CITY_HALF + ROAD_HALF + 12) return 'city'; // the strip of grass, handled as a city start
  return isInsideWorld(x, z) ? 'outer' : 'offmap';
}
/** Zone a rider starts in: in the gate's junction and facing out of the city, already on the access road. */
function zoneOfPose(pose: Pose): Zone {
  if (pose.x > CITY_HALF + 1 && pose.x <= CITY_HALF + ROAD_HALF && Math.abs(pose.z) <= ROAD_HALF && Math.sin(pose.heading) > 0.3) return 'outer';
  return zoneOf(pose.x, pose.z);
}

const netKind = (l: NetLink): SegKind => l.kind;
// A carriageway link is drawn along its right-hand lane, longer or shorter than the axis in the bends:
// distance along the link ↔ s of the axis
const hwAlong = (l: NetLink, s: number) => Math.max(0, Math.min(1, (s - l.hw!.s0) / (l.hw!.s1 - l.hw!.s0))) * l.len;
const hwS = (l: NetLink, along: number) => l.hw!.s0 + (l.hw!.s1 - l.hw!.s0) * (along / l.len);

/** Ways off each carriageway (s of the nodes where a slip road or a rest area's lane starts), in the order driven. */
const hwExitS: Record<string, number[]> = {};
function hwExits(side: 1 | -1): number[] {
  const k = side > 0 ? 'A' : 'B';
  if (!hwExitS[k]) {
    hwExitS[k] = NET_LINKS.filter((l) => l.hw && l.hw.side === side && linksFrom(l.to).some((e) => e.exit)).map((l) => l.hw!.s1);
  }
  return hwExitS[k];
}

interface OuterStart {
  link: NetLink;
  /** Where the lead-in reaches the link (m from its start). */
  along: number;
  cost: number;
  lead: (b: Builder) => void;
  /** On a carriageway: the offset the lead-in ends at (the lane driven). */
  hwOff?: number;
}

/** Ways onto the lanes from where the rider is: the lane it faces along, the one the other way (a U-turn). */
function outerStarts(pose: Pose, opts: PlanOptions): OuterStart[] {
  const { x, z } = pose;
  const h = headingVec(pose.heading);
  const speed = opts.speed ?? 0;
  const out: OuterStart[] = [];
  if (isOnHighwayCarriageway(x, z, pose.heading)) {
    const { s, off: o } = highwayOffset(x, z);
    const side: 1 | -1 = o >= 0 ? 1 : -1;
    const f = highwayFrame(s);
    const facing = (f.t.x * h.x + f.t.z * h.z) * side; // > 0: the way the traffic goes
    const base = laneOff(side, opts.highwayLane);
    const sMin = HW_START + 1, sMax = HW_LENGTH;
    if (facing > -0.2) {
      // Into the lane as an S along the carriageway, long enough at this speed
      // (a lane change of 4.4 m takes ~120 m at 110 km/h), ended before the
      // next way off so the route can still take it
      let room = Infinity;
      for (const e of hwExits(side)) {
        const d = (e - s) * side;
        if (d > 0) room = Math.min(room, d);
      }
      const d0 = hwLaneAt(s, base) - o;
      const len = Math.max(12, Math.min(laneChangeLength(speed, d0), room - 5));
      const s1 = Math.max(sMin, Math.min(sMax, s + side * len));
      const link = highwayLinkAt(s1, side);
      out.push({
        link, along: hwAlong(link, s1), cost: 0, hwOff: base,
        lead: (b) => {
          b.add({ x, z }, 'highway');
          const n = Math.max(4, Math.ceil(Math.abs(s1 - s) / 3));
          for (let i = 1; i <= n; i++) {
            const u = i / n, sx = s + (s1 - s) * u;
            b.add(hwPt(sx, hwLaneAt(sx, base) - d0 * (1 + Math.cos(Math.PI * u)) / 2), 'highway');
          }
        },
      });
      return out;
    }
    // Wrong way: turn round on the carriageway first
    const other = hwLaneAt(s, side * (Math.abs(o) > HW_LANE_DIVIDER ? HW_LEFT : HW_RIGHT));
    const s1 = Math.max(sMin, Math.min(sMax, s + side * 12));
    const link = highwayLinkAt(s1, side);
    out.push({
      link, along: hwAlong(link, s1), cost: 45, hwOff: base,
      lead: (b) => {
        const e = { x, z };
        const q = hwPt(s, other);
        b.add(e, 'uturn');
        b.cubic(e, add(e, h, 7), add(q, h, 7), q, 'uturn');
        b.markTurn('uturn');
        b.lineTo(hwPt(s1, hwLaneAt(s1, base)), 'highway');
      },
    });
    return out;
  }

  // At a district station: out by its front, into the lane (either way)
  const st = districtStationAt(x, z);
  if (st) {
    const front = districtStationFront(st, 4.5);
    const lanes = (l: NetLink) => l.kind !== 'turn' && l.kind !== 'uturn';
    const near = nearestOnNet(front.x, front.z, { reach: 60, filter: lanes });
    if (near) {
      const across = nearestOnNet(front.x, front.z, { reach: near.d + 16, heading: Math.atan2(near.dx, near.dz), only: 'against', filter: lanes });
      return [near, ...(across && !across.link.hw && across.link.name === near.link.name ? [across] : [])].map((l, i): OuterStart => {
        const along = Math.min(l.link.len, l.along + 9), to = linkPoint(l.link, along);
        return {
          link: l.link, along, cost: 10 + i * 10,
          lead: (b) => {
            b.line({ x, z }, front, 'offroad');
            b.quad(front, { x: l.x, z: l.z }, { x: to.x, z: to.z }, 'offroad');
          },
        };
      });
    }
  }

  // A lane going the rider's way, close by: into it as an S
  const withIt = nearestOnNet(x, z, { heading: pose.heading, only: 'with', reach: 16 });
  if (withIt) {
    const near = withIt;
    const lat = near.d;
    const ahead = Math.min(near.link.len - near.along, Math.max(8, lat * 2.2, laneChangeLength(speed, lat)));
    const nx = x - near.x, nz = z - near.z;
    out.push({
      link: near.link, along: near.along + ahead, cost: lat * 0.5,
      lead: (b) => {
        const n = Math.max(2, Math.ceil(ahead / 2));
        for (let i = 0; i <= n; i++) {
          const u = i / n, q = linkPoint(near.link, near.along + ahead * u), w = (1 + Math.cos(Math.PI * u)) / 2;
          b.add({ x: q.x + nx * w, z: q.z + nz * w }, netKind(near.link));
        }
      },
    });
  }
  // The lane the other way (the other side of a two-way road, or a one-way lane faced backwards): a U-turn onto it
  const against = nearestOnNet(x, z, { heading: pose.heading, only: 'against', reach: 16 });
  if (against) {
    const near = against;
    const r = right(h);
    if (near.d >= 2.5) {
      out.push({
        link: near.link, along: near.along, cost: 45 + near.d * 0.5,
        lead: (b) => {
          const e = { x, z }, q = { x: near.x, z: near.z };
          b.add(e, 'uturn');
          b.cubic(e, add(e, h, 8), add(q, h, 8), q, 'uturn');
          b.markTurn('uturn');
        },
      });
    } else if (withIt && withIt.d >= 2.5) {
      // Riding that lane backwards on a two-way road: over to the right side first, then round
      const w = withIt;
      const ahead = Math.min(w.link.len - w.along, Math.max(6, w.d * 1.8));
      const m = linkPoint(w.link, w.along + ahead);
      const q = nearestOnNet(m.x, m.z, { reach: 20, filter: (l) => l === near.link }) ?? near;
      out.push({
        link: near.link, along: q.along, cost: 50,
        lead: (b) => {
          const n = Math.max(2, Math.ceil(ahead / 2));
          for (let i = 0; i <= n; i++) {
            const u = i / n, c = linkPoint(w.link, w.along + ahead * u), k = (1 + Math.cos(Math.PI * u)) / 2;
            b.add({ x: c.x + (x - w.x) * k, z: c.z + (z - w.z) * k }, 'lane');
          }
          const e = { x: m.x, z: m.z }, t = { x: q.x, z: q.z }, f = { x: m.dx, z: m.dz };
          b.cubic(e, add(e, f, 7), add(t, f, 7), t, 'uturn');
          b.markTurn('uturn');
        },
      });
    } else {
      // A one-way lane faced backwards: round on the spot, a loop as wide as the lane allows
      out.push({
        link: near.link, along: near.along, cost: 45,
        lead: (b) => {
          const e = { x, z }, q = { x: near.x, z: near.z };
          b.add(e, 'uturn');
          b.cubic(e, add(add(e, h, 6), r, 2.6), add(add(q, h, 6), r, -2.6), q, 'uturn');
          b.markTurn('uturn');
        },
      });
    }
  }
  if (out.length) return out;
  // Off the roads (a car park, a lawn, a pavement): straight to the nearest lane
  const far = nearestOnNet(x, z, { reach: 200 });
  if (far) {
    out.push({
      link: far.link, along: far.along, cost: far.d * 3,
      lead: (b) => b.line({ x, z }, { x: far.x, z: far.z }, 'offroad'),
    });
  }
  return out;
}

interface OuterGoal {
  link: NetLink;
  /** Where the route leaves the link (m from its start). */
  along: number;
  /** Where the rider ends up. */
  arrival: P;
  /** Last leg off the lanes (into a rest area's bay). */
  final?: (b: Builder) => void;
  /** Carriageway the destination is on (0: not on the highway). */
  hwSide: 1 | -1 | 0;
  /** What ending there costs more than the nearest lane (the other side of the road). */
  cost: number;
}

/** The district station a point is at (null: none). */
const districtStationAt = (x: number, z: number) => DISTRICT_STATIONS.find((s) => Math.hypot(s.x - x, s.z - z) < DISTRICT_STATION_R + 1) ?? null;

/**
 * Where a place outside the city is reached: on a carriageway, in a rest area,
 * else on the nearest lane; on a two-way road the lane the other way too
 * (`cost`: what it costs to end across the road), the planner takes whichever
 * is quicker to get to.
 */
function outerGoals(x: number, z: number): OuterGoal[] {
  // (Yaoundé, off its streets: the open one nearest to the place)
  if (insideYaounde(x, z)) {
    const n = ydeNearestStreet(x, z, 1500, true);
    if (!n) return [];
    if (n.d > 280) return outerGoals(n.x, n.z);
  }
  const onHw = (s: number, off: number): OuterGoal => {
    const side: 1 | -1 = off >= 0 ? 1 : -1;
    const sc = Math.max(HW_START + 1, Math.min(HW_LENGTH - 1, s));
    const link = highwayLinkAt(sc, side);
    return { link, along: hwAlong(link, sc), arrival: hwPt(sc, hwLaneAt(sc, side * HW_RIGHT)), hwSide: side, cost: 0 };
  };
  if (isOnHighwayCarriageway(x, z)) {
    const { s, off } = highwayOffset(x, z);
    return [onHw(s, off)];
  }
  const p = hwProject(x, z, false, _hp);
  const r = p && Math.abs(p.off) > HW_RAIL && Math.abs(p.off) <= REST.fence ? restAreaAt(p.s, p.off) : null;
  if (r) {
    // In front of the kiosk: off the car park's lane into the hoverboard bays, by the charging posts
    const link = NET_LINKS.find((l) => l.kind === 'rest' && l.to === netNode(`REST:${r.id}`))!;
    const bay = restPoint(r, 0, REST.bayW0 + 1.3), turn = restPoint(r, 0, REST.roadW), from = restPoint(r, -9, REST.roadW);
    return [{
      link, along: link.len - 9, arrival: { x: bay.x, z: bay.z }, hwSide: 0, cost: 0,
      final: (b) => b.quad({ x: from.x, z: from.z }, { x: turn.x, z: turn.z }, { x: bay.x, z: bay.z }, 'offroad'),
    }];
  }
  const lanes = (l: NetLink) => l.kind !== 'turn' && l.kind !== 'uturn';
  // A station of the Cèdres, Les Érables or the Mont Givré: off the lane, under its canopy, by the terminals
  const st = districtStationAt(x, z);
  if (st) {
    const bay = districtStationFront(st);
    const near = nearestOnNet(bay.x, bay.z, { reach: 60, filter: lanes });
    if (near) {
      const across = nearestOnNet(bay.x, bay.z, { reach: near.d + 16, heading: Math.atan2(near.dx, near.dz), only: 'against', filter: lanes });
      return [near, ...(across && !across.link.hw && across.link.name === near.link.name ? [across] : [])].map((l, i): OuterGoal => {
        const along = Math.max(0, l.along - 9), from = linkPoint(l.link, along);
        return {
          link: l.link, along, arrival: bay, hwSide: 0, cost: i * (12 + l.d - near.d),
          final: (b) => b.quad({ x: from.x, z: from.z }, { x: l.x, z: l.z }, bay, 'offroad'),
        };
      });
    }
  }
  const near = nearestOnNet(x, z, { reach: 300, filter: lanes });
  if (!near) {
    // Out in the countryside: the highway, level with the place
    const q = hwProject(x, z, true, _hp)!;
    return [onHw(q.s, q.off)];
  }
  const out: OuterGoal[] = [{ link: near.link, along: near.along, arrival: { x: near.x, z: near.z }, hwSide: near.link.hw?.side ?? 0, cost: 0 }];
  if (!near.link.hw) {
    const other = nearestOnNet(x, z, { reach: near.d + 16, heading: Math.atan2(near.dx, near.dz), only: 'against', filter: lanes });
    // (the other lane of the same street: not a lane of the next street round a corner, which
    // would end the trip somewhere else than where it is announced)
    const sameRoad = !other || !near.link.name || !other.link.name || other.link.name === near.link.name;
    if (other && !other.link.hw && sameRoad) out.push({ link: other.link, along: other.along, arrival: { x: other.x, z: other.z }, hwSide: 0, cost: 12 + (other.d - near.d) });
  }
  return out;
}

interface Piece { link: NetLink; a0: number; a1: number }
interface OuterRoute { cost: number; start: OuterStart | null; goal: OuterGoal | null; pieces: Piece[] }

let cityLoop: number | null = null;
/** Cost of going through the city from its gate back to its gate (turning round in town). */
function cityLoopCost(): number {
  if (cityLoop === null) cityLoop = planCity([], { type: 'ramp', k: 0 }, 0)?.cost ?? Infinity;
  return cityLoop;
}

/**
 * Cheapest chain of lanes from a start (null: out of the city's gate) to a
 * goal (null: into the city's gate).
 */
function routeOuter(start: OuterStart | null, goal: OuterGoal | null): OuterRoute | null {
  if (start && goal && start.link === goal.link && goal.along >= start.along - 0.5) {
    return { cost: start.cost + goal.cost + goal.along - start.along, start, goal, pieces: [{ link: start.link, a0: start.along, a1: Math.max(goal.along, start.along) }] };
  }
  const gIn = netNode('GATE_IN'), gOut = netNode('GATE_OUT');
  const from = start ? start.link.to : gOut;
  const to = goal ? goal.link.from : gIn;
  const loop = cityLoopCost();
  const r = netRoute(from, to, loop < Infinity ? [{ from: gIn, to: gOut, cost: loop, link: null }] : []);
  if (!r) return null;
  const pieces: Piece[] = [];
  if (start) pieces.push({ link: start.link, a0: start.along, a1: start.link.len });
  for (const l of r.links) pieces.push({ link: l, a0: 0, a1: l.len });
  if (goal) pieces.push({ link: goal.link, a0: 0, a1: goal.along });
  return { cost: (start ? start.cost + start.link.len - start.along : 0) + r.cost + (goal ? goal.cost + goal.along : 0), start, goal, pieces };
}

/** A stretch of carriageway from s0 to s1: from offset o0 into the lane driven (`pref`), to o1 at its end. */
function emitHw(b: Builder, s0: number, s1: number, side: 1 | -1, o0: number, pref: number, o1: number) {
  const len = Math.abs(s1 - s0);
  if (len < 0.3) return;
  // (between two slip roads close together: no point moving over and back)
  if (o0 === o1 && o0 !== pref && len < 700) pref = o0;
  // Lane changes long enough for highway speeds, shorter on a short stretch
  const blend = Math.min(160, len / 2.2);
  const n = Math.max(1, Math.ceil(len / 3));
  for (let i = 0; i <= n; i++) {
    const d = (len * i) / n;
    const s = s0 + side * d;
    let o = pref;
    if (o0 !== pref && d < blend) o = o0 + (pref - o0) * (1 - Math.cos((Math.PI * d) / blend)) / 2;
    else if (o1 !== pref && len - d < blend) o = o1 + (pref - o1) * (1 - Math.cos((Math.PI * (len - d)) / blend)) / 2;
    b.add(hwPt(s, hwLaneAt(s, o)), 'highway');
  }
}

/** A lane that is not a carriageway, from a0 to a1 along it (`shift`: moves its points, at the city's gate). */
function emitLink(b: Builder, link: NetLink, a0: number, a1: number, shift: (p: P) => P = (p) => p) {
  const k = netKind(link);
  const p0 = linkPoint(link, a0);
  b.add(shift(p0), k);
  const first = b.pts.length - 1;
  for (let i = p0.i + 1; i < link.pts.length && link.cum[i] < a1 - 0.2; i++) if (link.cum[i] > a0 + 0.2) b.add(shift(link.pts[i]), k);
  b.add(shift(linkPoint(link, a1)), k);
  const whole = a0 < 1 && a1 > link.len - 1;
  if (link.turn && whole) b.markTurn(link.turn);
  else if (link.exit && a0 < 1) {
    // a slip road: a right turn for the guidance, where it leaves the road
    let i = first;
    while (i < b.pts.length - 1 && dist(b.pts[first], b.pts[i]) < Math.min(70, link.len / 3)) i++;
    b.turns.push({ index: i, turn: 'right' });
  }
  if (link.stop && a0 < 0.5 && link.pts.length > 1) {
    const q = link.pts[1], p = link.pts[0];
    b.stops.push({ index: first, ix: link.stop.x, iz: link.stop.z, axis: Math.abs(q.x - p.x) >= Math.abs(q.z - p.z) ? 'ew' : 'ns', left: link.turn === 'left', sign: true });
  }
}

/**
 * Draws a chain of lanes. `startOff`: the offset a lead-in on a carriageway
 * ended at; `fromGate` / `toGate`: the chain starts out of the city / ends
 * into it. Returns the side of the last stretch of carriageway (0: none).
 */
function emitOuter(b: Builder, pieces: Piece[], opts: PlanOptions, o: { startOff?: number; fromGate: boolean; toGate: boolean }): 1 | -1 | 0 {
  let side: 1 | -1 | 0 = 0;
  const gIn = netNode('GATE_IN'), gOut = netNode('GATE_OUT');
  // The access road's lane is the right-hand car lane: a rider in another town lane moves over just outside the gate
  const dz = LANE - ACCESS_LANE;
  const outShift = (p: P): P => ({ x: p.x, z: p.z + dz * (1 - smoothStep(GATE_OUT.x + 2, GATE_OUT.x + 48, p.x)) });
  const inShift = (p: P): P => ({ x: p.x, z: p.z - dz * (1 - smoothStep(GATE_IN.x + 2, GATE_IN.x + 48, p.x)) });
  let i = 0;
  while (i < pieces.length) {
    const pc = pieces[i];
    if (pc.link === VIA_CITY) {
      const plan = planCity([], { type: 'ramp', k: 0 }, 0);
      if (plan) emitCity(b, plan, 0);
      side = 0;
      i++;
      continue;
    }
    const hw = pc.link.hw;
    if (hw) {
      // The carriageway: its links in a row drawn as one stretch
      let j = i;
      while (j + 1 < pieces.length && pieces[j + 1].link.hw?.side === hw.side) j++;
      const sA = hwS(pc.link, pc.a0), sB = hwS(pieces[j].link, pieces[j].a1);
      const pref = laneOff(hw.side, opts.highwayLane), right = hw.side * HW_RIGHT;
      emitHw(b, sA, sB, hw.side, i === 0 && o.startOff !== undefined ? o.startOff : right, pref, j === pieces.length - 1 ? pref : right);
      side = hw.side;
      i = j + 1;
      continue;
    }
    const leaving = pc.link.from === gOut && (i === 0 ? o.fromGate : pieces[i - 1].link === VIA_CITY);
    const entering = pc.link.to === gIn && (i === pieces.length - 1 ? o.toGate : pieces[i + 1].link === VIA_CITY);
    emitLink(b, pc.link, pc.a0, pc.a1, dz !== 0 && leaving ? outShift : dz !== 0 && entering ? inShift : undefined);
    i++;
  }
  return side;
}
const smoothStep = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

type Dest =
  | { type: 'city'; t: CityTarget }
  | { type: 'outer'; g: OuterGoal[] };

function resolveDest(x: number, z: number): Dest | null {
  if (zoneOf(x, z) === 'city') {
    const m = Math.max(Math.abs(x), Math.abs(z));
    if (m > CITY_HALF + ROAD_HALF) {
      // the strip of grass: nearest point of the edge road
      const cx = Math.abs(x) > CITY_HALF ? Math.sign(x) * CITY_HALF : x;
      const cz = Math.abs(z) > CITY_HALF ? Math.sign(z) * CITY_HALF : z;
      return { type: 'city', t: roadTarget(cx, cz) };
    }
    return { type: 'city', t: cityTarget(x, z) };
  }
  const g = outerGoals(x, z);
  return g.length ? { type: 'outer', g } : null;
}

/**
 * Plans a route from `pose` to `dest`. Returns null when no route exists
 * (e.g. the rider is outside the road network).
 */
export function planRoute(pose: Pose, dest: P, opts: PlanOptions = {}): LanePath | null {
  return withCityLane(opts.cityLane, () => planRouteIn(pose, dest, opts));
}

function planRouteIn(pose: Pose, dest: P, opts: PlanOptions): LanePath | null {
  const fromDakar = insideDakar(pose.x, pose.z), toDakar = insideDakar(dest.x, dest.z);
  if (fromDakar || toDakar) {
    if (!fromDakar || !toDakar) return null;
    const points = dakarRoute(pose, dest);
    if (!points?.length) return null;
    const builder = new Builder();
    for (let i = 1; i < points.length; i++) builder.line(points[i - 1], points[i], 'lane', 4);
    return opts.roam ? builder.build(null, true, 0) : builder.build(dest, false, 0);
  }
  const zStart = zoneOfPose(pose);
  if (zStart === 'offmap' || insideYaounde(pose.x, pose.z) !== insideYaounde(dest.x, dest.z)) return null;
  const d = resolveDest(dest.x, dest.z);
  if (!d) return null;
  const b = new Builder();
  let side: 1 | -1 | 0 = 0;

  if (zStart === 'city' && d.type === 'city') {
    const plan = planCity(cityStarts(pose, opts), { type: 'target', t: d.t }, null);
    if (!plan) return null;
    emitCity(b, plan, null);
    return opts.roam ? b.build(null, true, 0) : b.build(b.last(), false, 0);
  }
  // Along the lanes outside the city: from the gate or from where the rider is, to the gate or to the place
  const entry = zStart === 'city' ? planCity(cityStarts(pose, opts), { type: 'ramp', k: 0 }, null) : null;
  const exit = d.type === 'city' ? planCity([], { type: 'target', t: d.t }, 0) : null;
  if ((zStart === 'city' && !entry) || (d.type === 'city' && !exit)) return null;
  const starts: (OuterStart | null)[] = zStart === 'city' ? [null] : outerStarts(pose, opts);
  const goals: (OuterGoal | null)[] = d.type === 'city' ? [null] : d.g;
  let best: OuterRoute | null = null;
  for (const st of starts) {
    for (const g of goals) {
      const r = routeOuter(st, g);
      if (r && (!best || r.cost < best.cost)) best = r;
    }
  }
  if (!best) return null;
  if (entry) emitCity(b, entry, null);
  best.start?.lead(b);
  side = emitOuter(b, best.pieces, opts, { startOff: best.start?.hwOff, fromGate: !best.start, toGate: !best.goal });
  if (exit) {
    emitCity(b, exit, 0);
    side = 0;
  } else {
    best.goal!.final?.(b);
    if (best.goal!.hwSide) side = best.goal!.hwSide;
  }
  return opts.roam ? b.build(null, true, side) : b.build(b.last(), false, side);
}

/**
 * Next place for the autonomous "balade" (autopilot without a waypoint): in
 * town the middle of a random street 250–1000 m away and preferably ahead;
 * in Les Érables one of its streets; on the highway further along it.
 */
export function pickRoamTarget(from: Pose, rnd: () => number = Math.random): P {
  if (insideDakar(from.x, from.z)) return dakarRoadPoint(from, rnd, 250, 1000) ?? { x: from.x, z: from.z };
  const h = headingVec(from.heading);
  const zone = zoneOfPose(from);
  if (zone !== 'city') {
    if (insideYaounde(from.x, from.z)) {
      // a street of Yaoundé, one of the main ones rather
      const st = ydeStreets();
      const near = st ? ydeStreetsNear(from.x, from.z, 1100).filter((e) => st.fl[e] & Y_NET) : [];
      for (let tries = 0; st && near.length && tries < 60; tries++) {
        const e = near[Math.floor(rnd() * near.length)];
        if (st.k[e] > 4 && tries < 40) continue;
        const i = Math.floor((st.from[e] + st.from[e + 1]) / 2), d = Math.hypot(st.px[i] - from.x, st.pz[i] - from.z);
        if (d > 250) return { x: st.px[i], z: st.pz[i] };
      }
      return { x: YDE_START.x, z: YDE_START.z };
    }
    if (insideErables(from.x, from.z, 30)) {
      // a street of the neighbourhood, not the one the rider is on
      for (let tries = 0; tries < 20; tries++) {
        const e = ER_EDGES[Math.floor(rnd() * ER_EDGES.length)];
        const p = e.pts[Math.floor(rnd() * e.pts.length)], q = e.pts[Math.min(e.pts.length - 1, Math.floor(rnd() * e.pts.length) + 1)];
        const t = erWorld((p.x + q.x) / 2, (p.z + q.z) / 2);
        if (Math.hypot(t.x - from.x, t.z - from.z) > 90) return t;
      }
      return { x: ERABLES.x, z: ERABLES.z + 60 };
    }
    if (insideResidential(from.x, from.z, 30)) {
      // a street of the district, not too far
      for (let tries = 0; tries < 30; tries++) {
        const e = RES_EDGES[Math.floor(rnd() * RES_EDGES.length)];
        const u = 0.2 + rnd() * 0.6;
        const t = resWorld(e.pts[0].x + (e.pts[1].x - e.pts[0].x) * u, e.pts[0].z + (e.pts[1].z - e.pts[0].z) * u);
        const d = Math.hypot(t.x - from.x, t.z - from.z);
        if (d > 150 && d < 2500) return t;
      }
      return { x: RES.x, z: RES.z - 700 };
    }
    if (isOnHighwayCarriageway(from.x, from.z, from.heading)) {
      // on along the carriageway (at its end: into Les Érables, or back to town)
      const { s, off } = highwayOffset(from.x, from.z);
      const side = off >= 0 ? 1 : -1;
      const s1 = s + side * (600 + rnd() * 400);
      if (side > 0 && s1 > HW_LENGTH - 50) return { x: ERABLES.x, z: ERABLES.z - 120 };
      if (side < 0 && s1 < HW_START + 50) return { x: RES.x, z: RES.z - 400 };
      if (side < 0 && s1 < HW_KM0 + 60) return { x: CITY_HALF - 150, z: 0 };
      return hwPt(s1, side * HW_RIGHT);
    }
    // a slip road, the access road, a rest area: on to the carriageway to Les Érables, or back to town
    return rnd() < 0.5 ? hwPt(HW_KM0 + 900, HW_RIGHT) : { x: CITY_HALF - 150, z: 0 };
  }
  let fallback: P | null = null;
  for (let tries = 0; tries < 60; tries++) {
    const c = (Math.floor(rnd() * 21) - 10) * BLOCK_SIZE; // street axis
    const a = (Math.floor(rnd() * 20) - 10) * BLOCK_SIZE + BLOCK_SIZE / 2; // mid-block
    const t = rnd() < 0.5 ? { x: a, z: c } : { x: c, z: a };
    const dx = t.x - from.x, dz = t.z - from.z;
    const d = Math.abs(dx) + Math.abs(dz);
    if (d < 250 || d > 1000) continue;
    fallback ??= t;
    if (dx * h.x + dz * h.z > 0 || rnd() < 0.2) return t;
  }
  return fallback ?? { x: from.x > 0 ? -150 : 150, z: 30 };
}

/**
 * "Take the next exit": the next way off the carriageway the rider is on (at
 * least 45 m away, so there is room to move over) and a place beyond it: to
 * the city, 90 m along the Boulevard Tenza (k = 0); to Les Érables, on its
 * avenue (k = 1). Null when the rider is not on the highway, or past the last
 * way off (in the tunnel).
 */
export function nextHighwayExit(pose: Pose): { k: number; target: P; dist: number } | null {
  if (!isOnHighwayCarriageway(pose.x, pose.z, pose.heading)) return null;
  const { s, off } = highwayOffset(pose.x, pose.z);
  const town = { x: GATE.city.x - 90, z: 0 };
  if (off >= 0) {
    // to Les Érables; north of the interchange the first way off goes to town
    const cityExit = HW_KM0 - IC_TANGENT - IC_DIRECT;
    if (s < cityExit - 45 - 80) return { k: 0, target: town, dist: cityExit - s };
    return { k: 1, target: { x: ERABLES.x, z: ERABLES.z - 130 }, dist: HW_LENGTH - s };
  }
  const cityExit = HW_KM0 - IC_TANGENT - IC_LOOP_R;
  // (north of the interchange, on the A1 Nord: the residential district at its end)
  if (s < HW_KM0 + 45) return { k: 4, target: { x: RES.x, z: RES.z - 300 }, dist: s - HW_START };
  return { k: 0, target: town, dist: s - cityExit };
}
/** Pose at the end of a path (last point, direction of the last segment). */
export function endPose(path: LanePath): Pose {
  const n = path.pts.length;
  const a = path.pts[Math.max(0, n - 2)], b = path.pts[n - 1];
  return { x: b.x, z: b.z, heading: Math.atan2(b.x - a.x, b.z - a.z) };
}

/**
 * Appends `next` (planned from endPose(prev)) to `prev`, dropping the points
 * of `prev` before index `from` (already driven). Speed limits are re-run
 * across the joint so the rider slows down in time for the next leg.
 */
export function joinPaths(prev: LanePath, from: number, next: LanePath): LanePath {
  const start = Math.max(0, Math.min(from, prev.pts.length - 1));
  const pts = prev.pts.slice(start), kind = prev.kind.slice(start), vmax = prev.vmax.slice(start), curv = prev.curv.slice(start);
  const stops = prev.stops.filter((st) => st.index >= start).map((st) => ({ ...st, index: st.index - start }));
  const turns = prev.turns.filter((t) => t.index >= start).map((t) => ({ ...t, index: t.index - start }));
  const skip = pts.length && next.pts.length && dist(pts[pts.length - 1], next.pts[0]) < 0.25 ? 1 : 0;
  const shift = pts.length - skip;
  for (let i = skip; i < next.pts.length; i++) {
    pts.push(next.pts[i]);
    kind.push(next.kind[i]);
    vmax.push(next.vmax[i]);
    curv.push(next.curv[i]);
  }
  for (const st of next.stops) stops.push({ ...st, index: Math.max(0, st.index + shift) });
  for (const t of next.turns) turns.push({ ...t, index: Math.max(0, t.index + shift) });
  const n = pts.length;
  const cum = new Array<number>(n).fill(0);
  for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + dist(pts[i - 1], pts[i]);
  for (let i = n - 2; i >= 0; i--) vmax[i] = Math.min(vmax[i], Math.sqrt(vmax[i + 1] * vmax[i + 1] + 2 * 2.2 * (cum[i + 1] - cum[i])));
  return {
    pts, kind, vmax, curv, cum, length: n ? cum[n - 1] : 0, stops, turns, dest: null, summary: simplify(pts, 1.2), free: true, highwaySide: next.highwaySide,
  };
}

/**
 * Free roaming: follows the current lane; in the city goes straight, takes the
 * queued turn at the next intersection (at least 18 m ahead) and turns at the
 * city edge (at the east gate: on out, onto the highway); outside the city
 * follows the road it is on (the carriageway, the streets of Les Érables),
 * taking the next way off or the next turn when one is queued.
 */
export function planFree(pose: Pose, opts: PlanOptions = {}): { path: LanePath; turnAt: P | null } | null {
  return withCityLane(opts.cityLane, () => planFreeIn(pose, opts));
}

/**
 * Riding along outside the city, from a start on the lanes (null: out of the
 * city's gate): some 420 m of road ahead (in Les Érables: `steps` junctions).
 */
function freeOuter(b: Builder, start: OuterStart | null, opts: PlanOptions): { side: 1 | -1 | 0; turnAt: P | null } {
  const gIn = netNode('GATE_IN');
  let cur = start ? start.link : linksFrom(netNode('GATE_OUT'))[0];
  const pieces: Piece[] = [{ link: cur, a0: start ? start.along : 0, a1: cur.len }];
  let total = cur.len - pieces[0].a0;
  let queued = opts.queuedTurn ?? null;
  let turnAt: P | null = null;
  let turns = 0;
  let intoCity = false;
  const maxTurns = opts.steps ?? 3;
  for (let guard = 0; guard < 60; guard++) {
    if (cur.to === gIn) {
      intoCity = true;
      break;
    }
    if (total >= 420 || (turns >= maxTurns && cur.kind === 'lane')) break;
    const outs = linksFrom(cur.to);
    if (!outs.length) break;
    const straight = outs.find((l) => !l.turn && !l.exit);
    let next: NetLink | undefined;
    if (queued && total >= 18) {
      // The turn asked for: at a junction that turn, on a road its next way off (right) or staying on it (left)
      next = outs.find((l) => l.turn === queued) ?? (queued === 'right' ? outs.find((l) => l.exit) : outs.some((l) => l.exit) ? straight : undefined);
      if (next) {
        turnAt = NET_NODES[cur.to];
        queued = null;
      }
    }
    next ??= outs.find((l) => l.main) ?? straight ?? outs.find((l) => l.turn === 'right') ?? outs.find((l) => l.turn === 'left') ?? outs[0];
    // (the blocks of Yaoundé are short: going straight on counts for nothing there)
    if ((next.kind === 'turn' || next.kind === 'uturn') && (next.turn || next.zone !== 'yde')) turns++;
    pieces.push({ link: next, a0: 0, a1: next.len });
    total += next.len;
    cur = next;
  }
  let side = emitOuter(b, pieces, opts, { startOff: start?.hwOff, fromGate: !start, toGate: intoCity });
  if (intoCity) {
    // Into the city and 90 m along the boulevard (then planned from there)
    const plan = planCity([], { type: 'target', t: roadTarget(GATE.city.x - 90, 0) }, 0);
    if (plan) emitCity(b, plan, 0);
    side = 0;
  }
  return { side, turnAt };
}

function planFreeIn(pose: Pose, opts: PlanOptions): { path: LanePath; turnAt: P | null } | null {
  if (insideDakar(pose.x, pose.z)) {
    const target = dakarRoadPoint(pose, Math.random, 250, 900);
    if (!target) return null;
    const points = dakarRoute(pose, target);
    if (!points?.length) return null;
    const builder = new Builder();
    for (let i = 1; i < points.length; i++) builder.line(points[i - 1], points[i], 'lane', 4);
    return { path: builder.build(null, true, 0), turnAt: null };
  }
  const zone = zoneOfPose(pose);
  const b = new Builder();
  if (zone === 'offmap') return null;
  if (zone === 'outer') {
    // (the lane faced along; failing that the nearest one)
    const st = outerStarts(pose, opts).sort((p, q) => p.cost - q.cost)[0];
    if (!st) return null;
    st.lead(b);
    const r = freeOuter(b, st, opts);
    return { path: b.build(null, true, r.side), turnAt: r.turnAt };
  }
  // City
  const starts = cityStarts(pose, opts).filter((st) => nextIntersection(st.di, st.c, st.a) !== null);
  if (!starts.length) return null;
  starts.sort((p, q) => p.cost - q.cost);
  const s = starts[0];
  s.lead(b);
  let di = s.di, c = s.c, a = s.a;
  let turnAt: P | null = null;
  let queued = opts.queuedTurn ?? null;
  for (let step = 0; step < (opts.steps ?? 3); step++) {
    const n = nextIntersection(di, c, a);
    if (!n) break;
    const p = nodePos(n);
    const sgn = alongX(di) ? DIRS[di].x : DIRS[di].z;
    const aC = alongX(di) ? p.x : p.z;
    const distAhead = (aC - a) * sgn;
    // Decide the manoeuvre
    const canGo = (dout: number) => {
      const nkx = n.kx + (dout === 0 ? 1 : dout === 1 ? -1 : 0);
      const nkz = n.kz + (dout === 2 ? 1 : dout === 3 ? -1 : 0);
      return inGrid(nkx) && inGrid(nkz);
    };
    const r = dirIndex(right(DIRS[di])), l = opposite(r);
    let dout = di;
    const want = queued ? (queued === 'right' ? r : l) : -1;
    // The boulevard at the east gate: straight on, out of the city and onto the highway
    const g = rampNode(0);
    const atGate = !canGo(di) && g.kx === n.kx && g.kz === n.kz && g.outDi === di;
    if (atGate && !(queued && distAhead >= 18 - (step > 0 ? 100 : 0))) {
      const stopA = aC - sgn * STOP;
      if ((stopA - a) * sgn > 0.5) {
        b.lineTo(laneP(di, c, stopA), 'lane');
        b.stop(p.x, p.z, alongX(di) ? 'ew' : 'ns', false);
      } else if (step === 0) {
        b.leadStop(laneP(di, c, stopA), p.x, p.z, alongX(di) ? 'ew' : 'ns', false, (q) => (alongX(di) ? q.x : q.z) * sgn);
      }
      b.lineTo(laneP(di, c, aC - sgn * BOX), 'lane');
      b.lineTo(laneP(di, c, aC + sgn * BOX), 'lane');
      const r = freeOuter(b, null, { ...opts, queuedTurn: null });
      return { path: b.build(null, true, r.side), turnAt };
    }
    if (queued && distAhead >= 18 - (step > 0 ? 100 : 0) && (canGo(want) || !canGo(di))) {
      // The turn asked for (never the other way unless the street ends here:
      // where it cannot be taken, straight on and it waits for the next junction)
      dout = canGo(want) ? want : canGo(opposite(want)) ? opposite(want) : opposite(di);
      turnAt = p;
      queued = null;
    } else if (!canGo(di)) {
      dout = canGo(r) ? r : canGo(l) ? l : opposite(di);
    }
    const cIn = c;
    const stopA = aC - sgn * STOP;
    if ((stopA - a) * sgn > 0.5) {
      b.lineTo(laneP(di, cIn, stopA), 'lane');
      b.stop(p.x, p.z, alongX(di) ? 'ew' : 'ns', turnKind(di, dout) === 'left');
    } else if (step === 0) {
      b.leadStop(laneP(di, cIn, stopA), p.x, p.z, alongX(di) ? 'ew' : 'ns', turnKind(di, dout) === 'left', (q) => (alongX(di) ? q.x : q.z) * sgn);
    }
    const entry = laneP(di, cIn, aC - sgn * BOX);
    b.lineTo(entry, 'lane');
    const cOut = alongX(dout) ? p.z : p.x;
    const aOutC = alongX(dout) ? p.x : p.z;
    const sOut = alongX(dout) ? DIRS[dout].x : DIRS[dout].z;
    const exit = laneP(dout, cOut, aOutC + sOut * BOX);
    const tk = turnKind(di, dout);
    if (tk === 'straight') b.lineTo(exit, 'lane');
    else if (tk === 'uturn') {
      const e = laneP(di, cIn, aC - sgn * 4);
      const x = laneP(dout, cOut, aC - sgn * 4);
      b.lineTo(e, 'turn');
      b.cubic(e, add(e, DIRS[di], 10), add(x, DIRS[di], 10), x, 'uturn');
      b.markTurn('uturn');
    } else {
      const ctrl = alongX(di) ? { x: exit.x, z: entry.z } : { x: entry.x, z: exit.z };
      b.quad(entry, ctrl, exit, 'turn');
      b.markTurn(tk);
    }
    a = tk === 'uturn' ? aC - sgn * 4 : aOutC + sOut * BOX;
    di = dout;
    c = cOut;
  }
  // A little more lane after the last intersection
  const sgn = alongX(di) ? DIRS[di].x : DIRS[di].z;
  b.lineTo(laneP(di, c, a + sgn * 20), 'lane');
  return { path: b.build(null, true, 0), turnAt };
}

/**
 * "Take the highway" (autopilot without a waypoint): from town by the gate
 * and the interchange onto the carriageway to Les Érables (k = 0); from Les
 * Érables onto the one to the city (k = 1); then on along it (an open path:
 * no stop at its end). Null when already on the highway.
 */
export function planHighwayEntry(pose: Pose, opts: PlanOptions = {}): { path: LanePath; k: number; target: P } | null {
  return withCityLane(opts.cityLane, () => {
    const zone = zoneOfPose(pose);
    if (zone === 'offmap' || insideYaounde(pose.x, pose.z) || isOnHighwayCarriageway(pose.x, pose.z, pose.heading)) return null;
    const fromErables = zone === 'outer' && (insideErables(pose.x, pose.z, 40) || hwProject(pose.x, pose.z, true, _hp)!.s > HW_LENGTH - 30);
    const fromRes = zone === 'outer' && !fromErables && (insideResidential(pose.x, pose.z, 40) || hwProject(pose.x, pose.z, true, _hp)!.s < HW_START + 30);
    const k = fromErables ? 1 : fromRes ? 4 : 0;
    const target = fromErables ? hwPt(HW_LENGTH - 700, laneOff(-1, opts.highwayLane)) : fromRes ? hwPt(HW_START + 700, laneOff(1, opts.highwayLane)) : hwPt(HW_KM0 + 900, laneOff(1, opts.highwayLane));
    const path = planRouteIn(pose, target, { ...opts, roam: true });
    return path ? { path, k, target } : null;
  });
}

/** Where a clicked map point will actually lead (kerb, terminal, lane…). */
export function arrivalPointFor(x: number, z: number): P {
  const d = resolveDest(x, z);
  if (!d) return { x, z };
  return d.type === 'city' ? d.t.arrival : d.g[0].arrival;
}

/** True when the point is on a park block (used by tests). */
export const isParkAt = (x: number, z: number) => isParkBlock(blockCenterOf(x), blockCenterOf(z));

// ---------------------------------------------------------------------------
// The way between the city and the highway for the traffic and the NPC riders
// (k: always 0, the east gate): out of the gate along the access road and down
// the slip road onto the carriageway to Les Érables; and off the carriageway
// to the city round the loop, over the bridge and in by the gate.
// ---------------------------------------------------------------------------
/** Where the interchange is on the highway (s). */
export const RAMP_GAP_S = [HW_KM0];

/** 0 when (ix, iz) is the gate's junction and (fx, fz) the way out of the city there; -1 otherwise. */
export function rampFromJunction(ix: number, iz: number, fx: number, fz: number): number {
  return Math.abs(GATE.city.x - ix) < 1 && Math.abs(GATE.city.z - iz) < 1 && fx * GATE.n.x + fz * GATE.n.z > 0.9 ? 0 : -1;
}

/** The gate's junction and the way out of the city there. */
export function rampJunction(_k = 0): { x: number; z: number; nx: number; nz: number } {
  return { x: GATE.city.x, z: GATE.city.z, nx: GATE.n.x, nz: GATE.n.z };
}

/** 0 when (x, z) is within `range` of the access road or the interchange; -1 otherwise. */
export function rampNear(x: number, z: number, range = 250): number {
  const dx = Math.max(GATE.city.x - x, 0, x - (IC.x + IC_TANGENT + IC_DIRECT));
  const dz = Math.max(-(IC_TANGENT + IC_DIRECT) - z, 0, z - (IC_TANGENT + IC_DIRECT + 110));
  return Math.hypot(dx, dz) < range ? 0 : -1;
}

export interface RampUpRoute {
  /** From just past the city junction up to the carriageway. */
  pts: P[];
  /** Point where the merge onto the carriageway starts (give way before it). */
  merge: number;
  /** Where it ends on the highway: s, signed lane offset, direction of travel. */
  s: number;
  hLane: number;
  hDir: 1 | -1;
}
const chain = (names: string[]): P[] => {
  const out: P[] = [];
  for (let i = 0; i + 1 < names.length; i++) {
    const a = netNode(names[i]), bN = netNode(names[i + 1]);
    const l = linksFrom(a).find((q) => q.to === bN)!;
    for (const p of l.pts) if (!out.length || dist(out[out.length - 1], p) > 0.25) out.push(p);
  }
  return out;
};
const slipEnds = (id: string) => {
  const sr = SLIP_ROADS.find((q) => q.id === id)!;
  const l = NET_LINKS.find((q) => q.name === id)!;
  return { sr, l, first: sr.pts[0], last: sr.pts[sr.pts.length - 1] };
};
let upRoute: RampUpRoute | null = null;
/** Out of the gate and onto the right-hand lane of the carriageway to Les Érables. */
export function rampUpRoute(_k = 0): RampUpRoute {
  if (upRoute) return upRoute;
  const { l, last } = slipEnds(MAIN_UP);
  const pts: P[] = [];
  for (const p of chain(['GATE_OUT', `XE:${Math.round(NET_NODES[l.from].x * 10) / 10}`])) pts.push(p);
  for (const p of l.pts) if (dist(pts[pts.length - 1], p) > 0.25) pts.push(p);
  let merge = 0, bd = Infinity;
  pts.forEach((p, i) => {
    const d = Math.hypot(p.x - last.x, p.z - last.z);
    if (d < bd) {
      bd = d;
      merge = i;
    }
  });
  const end = hwProject(NET_NODES[l.to].x, NET_NODES[l.to].z, true)!;
  return (upRoute = { pts, merge, s: end.s, hLane: HW_RIGHT, hDir: 1 });
}

export interface RampDownRoute {
  /** From the right lane of the carriageway to the city, 30 m before the loop, to just outside the city junction. */
  pts: P[];
  /** Highway s where it leaves the carriageway (travelling -s). */
  startS: number;
  /** Point where the turn off the carriageway is over (the slip road begins). */
  turnEnd: number;
  /** The city lane it ends in: road, direction, offset, coordinate along the road. */
  axis: 'x' | 'z';
  dir: 1 | -1;
  road: number;
  lane: number;
  s: number;
}
let downRoute: RampDownRoute | null = null;
/** Off the carriageway to the city (its right lane), round the loop and in by the gate. */
export function rampDownRoute(_k = 0): RampDownRoute {
  if (downRoute) return downRoute;
  const { l } = slipEnds(MAIN_DOWN);
  const startS = HW_KM0 + 30;
  const pts: P[] = [];
  for (let s = startS; s > HW_KM0 + 0.5; s -= 3) pts.push(hwPt(s, -HW_RIGHT));
  for (const p of l.pts) if (!pts.length || dist(pts[pts.length - 1], p) > 0.25) pts.push(p);
  // (then west along the access road, lane by lane, to the gate)
  let n = l.to;
  const gIn = netNode('GATE_IN');
  for (let guard = 0; n !== gIn && guard < 12; guard++) {
    const next = linksFrom(n).find((q) => !q.exit && !q.turn)!;
    for (const p of next.pts) if (dist(pts[pts.length - 1], p) > 0.25) pts.push(p);
    n = next.to;
  }
  let turnEnd = 0;
  while (turnEnd < pts.length - 1 && dist(pts[turnEnd], pts[0]) < 60) turnEnd++;
  return (downRoute = { pts, startS, turnEnd, axis: 'x', dir: -1, road: GATE.city.z, lane: ACCESS_LANE, s: GATE_IN.x });
}
