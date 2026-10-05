// Route planning for the autopilot and the GPS (pure functions, no Three.js).
//
// The planner works on the real road network:
// - city: 21 × 21 grid of intersections (every 60 m), right-hand lanes,
//   Dijkstra over (intersection, heading) with turn costs, U-turns allowed;
// - highway: outer carriageway runs +s, inner carriageway runs -s; at each
//   ramp gap a rider can leave or join the city and U-turn through the
//   median; rest areas are reached from the outer carriageway only;
// - off-road starts (pavement, plaza, park, grass) first join the nearest
//   lane; destinations inside buildings end at the kerb, stations and NPC
//   plazas end in front of them.
// The result is a fine polyline (~2 m spacing) with a speed limit per point,
// stop lines (traffic lights and STOP signs) and a simplified version for maps and the HUD.
import {
  BLOCK_SIZE, CITY_HALF, HOVER_LANE_EDGE, HW_CORNER_CENTER, HW_RADIUS, HW_RAMP_HALF_WIDTH, LANE_DIVIDER, LANE_INNER_CENTER, LANE_OUTER_CENTER, ROAD_HALF, blockCenterOf,
  distToRoadAxis, isParkBlock, isPlazaBlock,
} from '../../data/world';
import { CHARGING_STATIONS, NPC_SPOTS } from '../../data/stations';
import { hasSignal, hasStopSign } from '../world/signals';
import { HIGHWAY_LOOP_LENGTH as HL, HIGHWAY_QUARTER_LENGTH as HQ, getHighwayPointAtS, getHighwayS } from '../../utils/navigation';

export interface P { x: number; z: number }
export type SegKind = 'lane' | 'turn' | 'offroad' | 'ramp' | 'highway' | 'uturn' | 'rest';
/** Stop line before a junction: traffic lights, or a STOP sign (`sign`) on the ring road. */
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
  /** Carriageway direction of the last highway leg (+1 outer/+s, -1 inner/-s). */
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
const HW_LANE_RIGHT = 9.6;
const HW_LANE_LEFT = 3.6;

const add = (a: P, b: P, k = 1): P => ({ x: a.x + b.x * k, z: a.z + b.z * k });
const dist = (a: P, b: P) => Math.hypot(a.x - b.x, a.z - b.z);
const right = (d: P): P => ({ x: -d.z, z: d.x });
const neg = (d: P): P => ({ x: -d.x, z: -d.z });
const alongX = (di: number) => di < 2;
const opposite = (di: number) => di ^ 1;
const wrapS = (s: number) => ((s % HL) + HL) % HL;
const fwdDist = (from: number, to: number) => wrapS(to - from); // +s distance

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
export function highwayFrame(s: number) {
  const m = getHighwayPointAtS(s, 0);
  const m2 = getHighwayPointAtS(s + 1, 0);
  const o = getHighwayPointAtS(s, 1);
  const tl = Math.hypot(m2.x - m.x, m2.z - m.z) || 1;
  return { m, t: { x: (m2.x - m.x) / tl, z: (m2.z - m.z) / tl }, n: { x: o.x - m.x, z: o.z - m.z } };
}
/** Signed distance from the median (+ outside the ring). */
export function highwayOffset(x: number, z: number): { s: number; off: number } {
  const s = getHighwayS(x, z);
  const f = highwayFrame(s);
  return { s, off: (x - f.m.x) * f.n.x + (z - f.m.z) * f.n.z };
}
const hwPt = (s: number, off: number) => getHighwayPointAtS(wrapS(s), off);

// Ramp gaps (middle of each straight side) and their city intersections
const GAP_S = [0, 1, 2, 3].map((k) => k * HQ + HW_CORNER_CENTER);
const GAPS = GAP_S.map((s) => {
  const f = highwayFrame(s);
  return { s, m: f.m, t: f.t, n: f.n, city: add(f.m, f.n, -(HW_RADIUS - CITY_HALF)) };
});
const REST = CHARGING_STATIONS.filter((st) => st.type === 'highway').map((st) => ({ id: st.id, x: st.x, z: st.z, s: getHighwayS(st.x, st.z) }));
/** Index of the ramp gap just before s in the +s direction. */
const gapBefore = (s: number) => {
  let best = 0, bd = Infinity;
  GAP_S.forEach((g, k) => {
    const d = fwdDist(g, s);
    if (d < bd) {
      bd = d;
      best = k;
    }
  });
  return best;
};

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

function rampNode(k: number): { kx: number; kz: number; outDi: number } {
  const g = GAPS[k];
  return { kx: gridIndex(g.city.x), kz: gridIndex(g.city.z), outDi: dirIndex(g.n) };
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
// Highway graph
// Nodes are positions on the network:
//   Aout k / Ain k : approaching ramp gap k on the outer (+s) / inner (-s) lane
//   Dout k / Din k : just past gap k (after going through, a U-turn or joining)
//   rest j         : at the charging terminals of rest area j
//   city k         : the city intersection at the end of ramp k
// ---------------------------------------------------------------------------
interface HwEdge { to: string; cost: number; leg: (b: Builder) => void }

/** Lateral offset of the chosen lane on the carriageway of `side` (signed like highwayOffset). */
export function highwayLaneOffset(side: 1 | -1, pref: PlanOptions['highwayLane']): number {
  return laneOff(side, pref);
}
/** Point of the highway at arc length s and signed offset. */
export function highwayLanePoint(s: number, off: number): P {
  return hwPt(s, off);
}
/** True on the highway carriageways (rounded corners included). */
export function isOnHighwayCarriageway(x: number, z: number): boolean {
  return zoneOf(x, z) === 'highway';
}
function laneOff(side: 1 | -1, pref: PlanOptions['highwayLane']) {
  // Two lanes a way: never between them (an old 'center' setting is the right lane)
  const o = pref === 'left' ? HW_LANE_LEFT : HW_LANE_RIGHT;
  return side * o;
}
/** Carriageway leg along the ring from s0 to s1 in direction `side`. */
function hwLeg(b: Builder, s0: number, s1: number, side: 1 | -1, off: number) {
  const len = side > 0 ? fwdDist(s0, s1) : fwdDist(s1, s0);
  const n = Math.max(1, Math.ceil(len / 3));
  for (let i = 0; i <= n; i++) b.add(hwPt(s0 + side * (len * i) / n, off), 'highway');
}
const APPROACH = 30; // metres before a gap where manoeuvres start
const DEPART = 20; // metres after a gap where a carriageway leg resumes

/**
 * From the city end of ramp k onto the highway: up the ramp, then onto the
 * carriageway at offset `toOff` (sideSign −1: the inner one, a right turn;
 * +1: the outer one, across), up to `departS`.
 */
function rampEntryLeg(b: Builder, k: number, toOff: number, sideSign: number, departS: number) {
  const G = GAPS[k];
  const rOut = right(G.n); // right of outward travel on the ramp
  b.lineTo(add(add(G.city, G.n, BOX + 1), rOut, LANE), 'ramp');
  rampMerge(b, k, toOff, sideSign, departS);
}

/**
 * Ramp k the point is on (the 600 m road between the city edge and the ring),
 * with its distance from the city intersection (`along`) and its lateral
 * offset to the right of outward travel (`lat`). Null elsewhere.
 */
function rampAt(x: number, z: number): { k: number; along: number; lat: number } | null {
  for (let k = 0; k < 4; k++) {
    const G = GAPS[k];
    const dx = x - G.city.x, dz = z - G.city.z;
    const along = dx * G.n.x + dz * G.n.z;
    const r = right(G.n);
    const lat = dx * r.x + dz * r.z;
    if (Math.abs(lat) <= HW_RAMP_HALF_WIDTH + 2 && along > ROAD_HALF && along < HW_RADIUS - CITY_HALF) return { k, along, lat };
  }
  return null;
}
/** Point of ramp k at `along` from its city intersection, `lat` to the right of outward travel. */
const rampPt = (k: number, along: number, lat: number): P => add(add(GAPS[k].city, GAPS[k].n, along), right(GAPS[k].n), lat);
/** Where a ramp start joins the outward lane (the merge onto the ring starts 18 m before the median). */
const rampMergeAlong = () => HW_RADIUS - CITY_HALF - 18;

/**
 * Start on a ramp: into the lane of the direction of travel (an S long enough
 * at this speed), then up to the merge or down to the city. `outward`: the
 * lane going to the ring (right of outward travel), else the one going down.
 */
function rampLead(b: Builder, pose: Pose, k: number, outward: boolean, speed: number) {
  const at = rampAt(pose.x, pose.z)!;
  const lane = outward ? LANE : -LANE;
  const dir = outward ? 1 : -1;
  const room = outward ? rampMergeAlong() - at.along : at.along - (BOX + 8);
  const dLat = lane - at.lat;
  const len = Math.max(6, Math.min(Math.max(12, 2.2 * Math.abs(dLat), laneChangeLength(speed, dLat)), room - 2));
  b.add({ x: pose.x, z: pose.z }, 'ramp');
  const n = Math.max(3, Math.ceil(Math.hypot(len, dLat) / 2.5));
  for (let i = 1; i <= n; i++) {
    const u = i / n;
    b.add(rampPt(k, at.along + dir * len * u, lane - (lane - at.lat) * (1 + Math.cos(Math.PI * u)) / 2), 'ramp');
  }
}
/** U-turn on the ramp, onto the other lane (`outward`: the lane going up afterwards). */
function rampUturn(b: Builder, pose: Pose, k: number, outward: boolean) {
  const at = rampAt(pose.x, pose.z)!;
  const h = headingVec(pose.heading);
  const e = { x: pose.x, z: pose.z };
  const x = rampPt(k, at.along, outward ? LANE : -LANE);
  b.add(e, 'uturn');
  b.cubic(e, add(e, h, 9), add(x, h, 9), x, 'uturn');
  b.markTurn('uturn');
}
/** From the outward lane of ramp k (already in it) to the carriageway at `toOff`, up to `departS`. */
function rampMerge(b: Builder, k: number, toOff: number, sideSign: number, departS: number) {
  const G = GAPS[k];
  const rOut = right(G.n);
  const e = add(add(G.m, rOut, LANE), G.n, -18);
  const ctrl = add(add(G.m, rOut, LANE), G.n, toOff);
  const x = add(add(G.m, G.t, sideSign * 16), G.n, toOff);
  b.lineTo(e, 'ramp');
  b.quad(e, ctrl, x, 'ramp');
  b.markTurn(sideSign < 0 ? 'right' : 'left');
  b.lineTo(hwPt(departS, toOff), 'highway');
}
/** Down the inward lane of ramp k to its city intersection (then emitCity from ramp k). */
const rampDown = (b: Builder, k: number) => b.lineTo(add(add(GAPS[k].city, GAPS[k].n, BOX + 8), right(neg(GAPS[k].n)), LANE), 'ramp');

interface HwContext {
  start: { s: number; side: 1 | -1; lead: (b: Builder) => void; restJ?: number; leadLen: number } | null;
  /** Start on ramp k, facing the ring (`outward`) or the city. */
  ramp?: { k: number; pose: Pose; outward: boolean; along: number; speed: number };
  goal: { type: 'rest'; j: number } | { type: 'point'; s: number; side: 1 | -1 } | { type: 'city' };
  off: (side: 1 | -1) => number;
}

// The outer rail is open over r.s ± 26: both curves cross the rail line about
// 5 m inside the opening (not right at the rail end).
function restEntry(b: Builder, r: { s: number }, o: number) {
  b.lineTo(hwPt(r.s - 33, o), 'highway');
  b.cubic(hwPt(r.s - 33, o), hwPt(r.s - 19, o), hwPt(r.s - 11, 28), hwPt(r.s - 1, 28), 'rest');
  b.lineTo(hwPt(r.s, 28), 'rest');
}
function restExit(b: Builder, r: { s: number }, o: number) {
  b.lineTo(hwPt(r.s + 2, 28), 'rest');
  b.cubic(hwPt(r.s + 2, 28), hwPt(r.s + 10, 28), hwPt(r.s + 18, o), hwPt(r.s + 32, o), 'rest');
  b.lineTo(hwPt(r.s + 34, o), 'highway');
}

function buildHwGraph(ctx: HwContext, cityEntryCost: (k: number) => number, cityExitCost: (k: number) => number) {
  const edges = new Map<string, HwEdge[]>();
  const addE = (from: string, e: HwEdge) => {
    if (!edges.has(from)) edges.set(from, []);
    edges.get(from)!.push(e);
  };
  const oOut = ctx.off(1), oIn = ctx.off(-1);

  /** Edges for riding on from position s0 of carriageway `side` (after `pre`). */
  const continueFrom = (from: string, side: 1 | -1, s0: number, pre: (b: Builder) => void, extra = 0) => {
    const o = side > 0 ? oOut : oIn;
    // Next gap approach ahead
    let kNext = 0, dNext = Infinity;
    GAP_S.forEach((g, k) => {
      const d = side > 0 ? fwdDist(s0, g - APPROACH) : fwdDist(g + APPROACH, s0);
      if (d > 1 && d < dNext) {
        dNext = d;
        kNext = k;
      }
    });
    const aS = GAP_S[kNext] - side * APPROACH;
    addE(from, { to: `A${side > 0 ? 'out' : 'in'}${kNext}`, cost: extra + dNext, leg: (b) => { pre(b); hwLeg(b, s0, aS, side, o); } });
    if (side > 0) {
      REST.forEach((r, j) => {
        const d = fwdDist(s0, r.s - 36);
        if (d > 1 && d < dNext) addE(from, { to: `rest${j}`, cost: extra + d + 36, leg: (b) => { pre(b); hwLeg(b, s0, r.s - 36, 1, o); restEntry(b, r, o); } });
      });
    }
    if (ctx.goal.type === 'point' && ctx.goal.side === side) {
      const g = ctx.goal;
      const d = side > 0 ? fwdDist(s0, g.s) : fwdDist(g.s, s0);
      if (d > 5 && d < dNext + APPROACH + DEPART) addE(from, { to: 'goal', cost: extra + d, leg: (b) => { pre(b); hwLeg(b, s0, g.s, side, o); } });
    }
  };

  for (let k = 0; k < 4; k++) {
    const G = GAPS[k];
    // Destination inside the gap zone (between the approach and departure points)
    if (ctx.goal.type === 'point') {
      const g = ctx.goal;
      if (g.side > 0) {
        const d = fwdDist(G.s - APPROACH, g.s);
        if (d > 3 && d <= APPROACH + DEPART + 6) addE(`Aout${k}`, { to: 'goal', cost: d, leg: (b) => hwLeg(b, G.s - APPROACH, g.s, 1, oOut) });
      } else {
        const d = fwdDist(g.s, G.s + APPROACH);
        if (d > 3 && d <= APPROACH + DEPART + 6) addE(`Ain${k}`, { to: 'goal', cost: d, leg: (b) => hwLeg(b, G.s + APPROACH, g.s, -1, oIn) });
      }
    }
    const rIn = right(neg(G.n)); // right of inward travel
    // Through the gap
    addE(`Aout${k}`, { to: `Dout${k}`, cost: APPROACH + DEPART, leg: (b) => hwLeg(b, G.s - APPROACH, G.s + DEPART, 1, oOut) });
    addE(`Ain${k}`, { to: `Din${k}`, cost: APPROACH + DEPART, leg: (b) => hwLeg(b, G.s + APPROACH, G.s - DEPART, -1, oIn) });
    // U-turns through the median gap
    addE(`Ain${k}`, {
      to: `Dout${k}`, cost: 80,
      leg: (b) => {
        const e = add(add(G.m, G.t, 6), G.n, oIn), x = add(add(G.m, G.t, 6), G.n, oOut);
        b.lineTo(e, 'highway');
        b.cubic(e, add(e, G.t, -12), add(x, G.t, -12), x, 'uturn');
        b.markTurn('uturn');
        b.lineTo(hwPt(G.s + DEPART, oOut), 'highway');
      },
    });
    addE(`Aout${k}`, {
      to: `Din${k}`, cost: 80,
      leg: (b) => {
        const e = add(add(G.m, G.t, -6), G.n, oOut), x = add(add(G.m, G.t, -6), G.n, oIn);
        b.lineTo(e, 'highway');
        b.cubic(e, add(e, G.t, 12), add(x, G.t, 12), x, 'uturn');
        b.markTurn('uturn');
        b.lineTo(hwPt(G.s - DEPART, oIn), 'highway');
      },
    });
    // Leaving for the city (inner = right turn, outer = left turn through the gap)
    const exitLeg = (fromOff: number, sideSign: number) => (b: Builder) => {
      const e = add(add(G.m, G.t, sideSign * 18), G.n, fromOff);
      const ctrl = add(add(G.m, rIn, 7), G.n, fromOff);
      const x = add(add(G.m, rIn, 7), G.n, -18);
      b.lineTo(e, 'highway');
      b.quad(e, ctrl, x, 'ramp');
      b.markTurn(sideSign > 0 ? 'right' : 'left');
      b.lineTo(add(add(G.city, G.n, BOX + 8), rIn, LANE), 'ramp');
    };
    const cx = cityExitCost(k);
    if (cx < Infinity) {
      addE(`Ain${k}`, { to: `city${k}`, cost: 40 + cx, leg: exitLeg(oIn, 1) });
      addE(`Aout${k}`, { to: `city${k}`, cost: 70 + cx, leg: exitLeg(oOut, -1) });
    }
    // Joining from the city
    const ce = cityEntryCost(k);
    if (ce < Infinity) {
      const entryLeg = (toOff: number, sideSign: number, departS: number) => (b: Builder) => rampEntryLeg(b, k, toOff, sideSign, departS);
      addE('cityStart', { to: `Din${k}`, cost: ce + 40, leg: entryLeg(oIn, -1, G.s - DEPART) });
      addE('cityStart', { to: `Dout${k}`, cost: ce + 70, leg: entryLeg(oOut, 1, G.s + DEPART) });
    }
    continueFrom(`Dout${k}`, 1, G.s + DEPART, () => undefined);
    continueFrom(`Din${k}`, -1, G.s - DEPART, () => undefined);
  }
  REST.forEach((r, j) => continueFrom(`rest${j}`, 1, r.s + 34, (b) => restExit(b, r, oOut), 34));
  if (ctx.start) {
    const st = ctx.start;
    if (st.restJ !== undefined) {
      const r = REST[st.restJ];
      continueFrom('start', 1, r.s + 34, (b) => { st.lead(b); restExit(b, r, oOut); });
    } else {
      continueFrom('start', st.side, st.s + st.side * st.leadLen, (b) => st.lead(b));
    }
  }
  if (ctx.ramp) {
    const r = ctx.ramp, G = GAPS[r.k];
    const up = rampMergeAlong() - r.along;
    const turn = r.outward ? 0 : 80; // a U-turn on the ramp first
    const lead = (b: Builder, outward: boolean) => {
      if (outward === r.outward) rampLead(b, r.pose, r.k, outward, r.speed);
      else rampUturn(b, r.pose, r.k, outward);
    };
    addE('start', { to: `Din${r.k}`, cost: turn + Math.abs(up) + 40, leg: (b) => { lead(b, true); rampMerge(b, r.k, oIn, -1, G.s - DEPART); } });
    addE('start', { to: `Dout${r.k}`, cost: turn + Math.abs(up) + 70, leg: (b) => { lead(b, true); rampMerge(b, r.k, oOut, 1, G.s + DEPART); } });
    const cx = cityExitCost(r.k);
    if (cx < Infinity) addE('start', { to: `city${r.k}`, cost: (r.outward ? 80 : 0) + r.along + cx, leg: (b) => { lead(b, false); rampDown(b, r.k); } });
  }
  if (ctx.goal.type === 'rest') addE(`rest${ctx.goal.j}`, { to: 'goal', cost: 0, leg: () => undefined });
  if (ctx.goal.type === 'city') for (let k = 0; k < 4; k++) addE(`city${k}`, { to: 'goal', cost: 0, leg: () => undefined });
  return edges;
}

function hwDijkstra(edges: Map<string, HwEdge[]>, from: string): { cost: number; legs: HwEdge[]; path: string[] } | null {
  const best = new Map<string, number>([[from, 0]]);
  const prev = new Map<string, { node: string; edge: HwEdge }>();
  const open = new Set([from]);
  while (open.size) {
    let cur = '', cc = Infinity;
    open.forEach((n) => {
      const c = best.get(n)!;
      if (c < cc) {
        cc = c;
        cur = n;
      }
    });
    open.delete(cur);
    if (cur === 'goal') break;
    for (const e of edges.get(cur) || []) {
      const nc = cc + e.cost;
      if (nc < (best.get(e.to) ?? Infinity)) {
        best.set(e.to, nc);
        prev.set(e.to, { node: cur, edge: e });
        open.add(e.to);
      }
    }
  }
  if (!best.has('goal')) return null;
  const legs: HwEdge[] = [];
  const path: string[] = ['goal'];
  let n = 'goal';
  while (prev.has(n)) {
    const p = prev.get(n)!;
    legs.unshift(p.edge);
    path.unshift(p.node);
    n = p.node;
  }
  return { cost: best.get('goal')!, legs, path };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------
type Zone = 'city' | 'highway' | 'rest' | 'ramp' | 'offmap';

function zoneOf(x: number, z: number): Zone {
  const m = Math.max(Math.abs(x), Math.abs(z));
  if (m <= CITY_HALF) return 'city';
  const { s, off } = highwayOffset(x, z);
  // In the rounded corners the inner carriageway comes closer than 624 m (Chebyshev)
  if (Math.abs(off) <= 13) return 'highway';
  if (m <= CITY_HALF + ROAD_HALF + 12) return 'city'; // includes the grass ring, handled as a city start
  if (off > 15) {
    return REST.some((r) => Math.abs(fwdDist(r.s - 30, s)) < 60 && off < 45) ? 'rest' : 'offmap';
  }
  if (off < -15) return rampAt(x, z) ? 'ramp' : 'city';
  return 'highway';
}

type Dest =
  | { type: 'city'; t: CityTarget }
  | { type: 'rest'; j: number }
  | { type: 'point'; s: number; side: 1 | -1 };

function resolveDest(x: number, z: number): Dest {
  const zone = zoneOf(x, z);
  if (zone === 'city' || zone === 'ramp') {
    const m = Math.max(Math.abs(x), Math.abs(z));
    if (m > CITY_HALF + ROAD_HALF) {
      // grass ring: nearest point of the edge road
      const cx = Math.abs(x) > CITY_HALF ? Math.sign(x) * CITY_HALF : x;
      const cz = Math.abs(z) > CITY_HALF ? Math.sign(z) * CITY_HALF : z;
      return { type: 'city', t: roadTarget(cx, cz) };
    }
    return { type: 'city', t: cityTarget(x, z) };
  }
  const { s, off } = highwayOffset(x, z);
  if (zone === 'rest' || off > 15) {
    let j = 0, bd = Infinity;
    REST.forEach((r, i) => {
      const d = Math.hypot(r.x - x, r.z - z);
      if (d < bd) {
        bd = d;
        j = i;
      }
    });
    return { type: 'rest', j };
  }
  return { type: 'point', s, side: off >= 0 ? 1 : -1 };
}

function highwayStart(pose: Pose, off: (side: 1 | -1) => number, speed = 0): HwContext['start'] {
  const { s, off: o } = highwayOffset(pose.x, pose.z);
  const zone = zoneOf(pose.x, pose.z);
  if (zone === 'rest') {
    let j = 0, bd = Infinity;
    REST.forEach((r, i) => {
      const d = Math.hypot(r.x - pose.x, r.z - pose.z);
      if (d < bd) {
        bd = d;
        j = i;
      }
    });
    const r = REST[j];
    return { s: r.s, side: 1, restJ: j, leadLen: 0, lead: (b) => b.line({ x: pose.x, z: pose.z }, hwPt(r.s + 2, 28), 'rest') };
  }
  const side: 1 | -1 = o >= 0 ? 1 : -1;
  const f = highwayFrame(s);
  const h = headingVec(pose.heading);
  const along = (f.t.x * h.x + f.t.z * h.z) * side; // > 0: facing the traffic direction
  const lane = off(side);
  if (along > -0.2) {
    // Into the lane as an S along the carriageway, long enough at this speed
    // (a lane change of 6 m takes ~140 m at 110 km/h), ended before the next
    // ramp gap or rest area entry so the route can still use them
    const dOff = lane - o;
    let room = Infinity;
    GAP_S.forEach((g) => { room = Math.min(room, side > 0 ? fwdDist(s, g - APPROACH) : fwdDist(g + APPROACH, s)); });
    if (side > 0) REST.forEach((r) => { room = Math.min(room, fwdDist(s, r.s - 36)); });
    const len = Math.max(12, Math.min(laneChangeLength(speed, dOff), room - 5));
    return {
      s, side, leadLen: len,
      lead: (b) => {
        b.add({ x: pose.x, z: pose.z }, 'highway');
        const n = Math.max(4, Math.ceil(len / 3));
        for (let i = 1; i <= n; i++) {
          const u = i / n;
          b.add(hwPt(s + side * len * u, lane - dOff * (1 + Math.cos(Math.PI * u)) / 2), 'highway');
        }
      },
    };
  }
  // Wrong way: turn round on the carriageway first
  const other = side * (Math.abs(o) > 6.6 ? HW_LANE_LEFT : HW_LANE_RIGHT);
  return {
    s, side, leadLen: 12,
    lead: (b) => {
      const e = { x: pose.x, z: pose.z };
      const x = hwPt(s, other);
      b.add(e, 'uturn');
      b.cubic(e, add(e, h, 7), add(x, h, 7), x, 'uturn');
      b.markTurn('uturn');
      b.lineTo(hwPt(s + side * 12, lane), 'highway');
    },
  };
}

/**
 * Plans a route from `pose` to `dest`. Returns null when no route exists
 * (e.g. the rider is outside the road network).
 */
export function planRoute(pose: Pose, dest: P, opts: PlanOptions = {}): LanePath | null {
  return withCityLane(opts.cityLane, () => planRouteIn(pose, dest, opts));
}

function planRouteIn(pose: Pose, dest: P, opts: PlanOptions): LanePath | null {
  const off = (side: 1 | -1) => laneOff(side, opts.highwayLane);
  const zStart = zoneOf(pose.x, pose.z);
  if (zStart === 'offmap') return null;
  const d = resolveDest(dest.x, dest.z);
  const b = new Builder();

  if (zStart === 'city' && d.type === 'city') {
    const plan = planCity(cityStarts(pose, opts), { type: 'target', t: d.t }, null);
    if (!plan) return null;
    emitCity(b, plan, null);
    return opts.roam ? b.build(null, true, 0) : b.build(b.last(), false, 0);
  }

  // Routes involving the highway
  const starts = zStart === 'city' ? cityStarts(pose, opts) : [];
  const cityEntry = new Map<number, CityPlan | null>();
  const cityExit = new Map<number, CityPlan | null>();
  const entryCost = (k: number) => {
    if (zStart !== 'city') return Infinity;
    if (!cityEntry.has(k)) cityEntry.set(k, planCity(starts, { type: 'ramp', k }, null));
    return cityEntry.get(k)?.cost ?? Infinity;
  };
  const exitCost = (k: number) => {
    if (d.type !== 'city') return Infinity;
    if (!cityExit.has(k)) cityExit.set(k, planCity([], { type: 'target', t: d.t }, k));
    return cityExit.get(k)?.cost ?? Infinity;
  };
  const onRamp = zStart === 'ramp' ? rampAt(pose.x, pose.z) : null;
  const ctx: HwContext = {
    start: zStart === 'city' || onRamp ? null : highwayStart(pose, off, opts.speed),
    ramp: onRamp ? { k: onRamp.k, pose, along: onRamp.along, speed: opts.speed ?? 0, outward: (() => { const h = headingVec(pose.heading); return h.x * GAPS[onRamp.k].n.x + h.z * GAPS[onRamp.k].n.z >= 0; })() } : undefined,
    goal: d.type === 'city' ? { type: 'city' } : d.type === 'rest' ? { type: 'rest', j: d.j } : { type: 'point', s: d.s, side: d.side },
    off,
  };
  const edges = buildHwGraph(ctx, entryCost, exitCost);
  const res = hwDijkstra(edges, zStart === 'city' ? 'cityStart' : 'start');
  if (!res) return null;
  let side: 1 | -1 | 0 = 0;
  res.path.forEach((nodeName, i) => {
    const leg = res.legs[i];
    if (!leg) return;
    if (i === 0 && nodeName === 'cityStart') {
      const k = Number(leg.to.replace(/\D/g, ''));
      const cp = cityEntry.get(k);
      if (cp) emitCity(b, cp, null);
    }
    leg.leg(b);
    if (/out|rest/.test(leg.to)) side = 1;
    if (/in\d/.test(leg.to)) side = -1;
    if (leg.to.startsWith('city')) {
      side = 0;
      const k = Number(leg.to.replace('city', ''));
      const cp = cityExit.get(k);
      if (cp) emitCity(b, cp, k);
    }
  });
  if (d.type === 'point') side = d.side;
  return opts.roam ? b.build(null, true, side) : b.build(b.last(), false, side);
}

/**
 * Next place for the autonomous "balade" (autopilot without a waypoint): the
 * middle of a random street, sometimes a highway carriageway, 250–1000 m
 * away and preferably ahead of the rider.
 */
export function pickRoamTarget(from: Pose, rnd: () => number = Math.random): P {
  const h = headingVec(from.heading);
  let fallback: P | null = null;
  for (let tries = 0; tries < 60; tries++) {
    let t: P;
    if (rnd() < 0.2) {
      t = hwPt(rnd() * HL, rnd() < 0.5 ? 6 : -6);
    } else {
      const c = (Math.floor(rnd() * 21) - 10) * BLOCK_SIZE; // street axis
      const a = (Math.floor(rnd() * 20) - 10) * BLOCK_SIZE + BLOCK_SIZE / 2; // mid-block
      t = rnd() < 0.5 ? { x: a, z: c } : { x: c, z: a };
    }
    const dx = t.x - from.x, dz = t.z - from.z;
    const d = Math.abs(dx) + Math.abs(dz);
    if (d < 250 || d > 1000) continue;
    fallback ??= t;
    if (dx * h.x + dz * h.z > 0 || rnd() < 0.2) return t;
  }
  return fallback ?? { x: from.x > 0 ? -150 : 150, z: 30 };
}

/**
 * "Take the next exit": the next ramp ahead on the carriageway the rider is on
 * (at least 45 m away, so there is room to move over) and a point 90 m into
 * the city on the avenue behind it. Null when the rider is not on the highway.
 * k follows the ramp order south, east, north, west.
 */
export function nextHighwayExit(pose: Pose): { k: number; target: P; dist: number } | null {
  if (zoneOf(pose.x, pose.z) !== 'highway') return null;
  const { s, off } = highwayOffset(pose.x, pose.z);
  const side = off >= 0 ? 1 : -1; // outer carriageway runs +s, inner runs -s
  let best = 0, bd = Infinity;
  GAP_S.forEach((g, k) => {
    let d = side > 0 ? fwdDist(s, g) : fwdDist(g, s);
    if (d < 45) d += HL;
    if (d < bd) {
      bd = d;
      best = k;
    }
  });
  const g = GAPS[best];
  return { k: best, target: add(g.city, g.n, -90), dist: bd };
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
 * city edge; on the highway follows the carriageway it is on.
 */
export function planFree(pose: Pose, opts: PlanOptions = {}): { path: LanePath; turnAt: P | null } | null {
  return withCityLane(opts.cityLane, () => planFreeIn(pose, opts));
}

function planFreeIn(pose: Pose, opts: PlanOptions): { path: LanePath; turnAt: P | null } | null {
  const zone = zoneOf(pose.x, pose.z);
  const off = (side: 1 | -1) => laneOff(side, opts.highwayLane);
  const b = new Builder();
  if (zone === 'offmap') return null;
  if (zone === 'highway' || zone === 'rest') {
    const st = highwayStart(pose, off, opts.speed)!;
    st.lead(b);
    if (st.restJ !== undefined) {
      const r = REST[st.restJ];
      restExit(b, r, off(1));
      hwLeg(b, r.s + 34, r.s + 400, 1, off(1));
      return { path: b.build(null, true, 1), turnAt: null };
    }
    hwLeg(b, st.s + st.side * st.leadLen, st.s + st.side * (st.leadLen + 420), st.side, off(st.side));
    return { path: b.build(null, true, st.side), turnAt: null };
  }
  if (zone === 'ramp') {
    // On a ramp: on up and onto the carriageway reached with a right turn, or
    // down into the city and 90 m along the avenue (then planned from there)
    const at = rampAt(pose.x, pose.z)!;
    const G = GAPS[at.k];
    const h = headingVec(pose.heading);
    if (h.x * G.n.x + h.z * G.n.z >= 0) {
      rampLead(b, pose, at.k, true, opts.speed ?? 0);
      rampMerge(b, at.k, off(-1), -1, G.s - DEPART);
      hwLeg(b, G.s - DEPART, G.s - DEPART - 420, -1, off(-1));
      return { path: b.build(null, true, -1), turnAt: null };
    }
    const target = add(G.city, G.n, -90);
    const plan = planCity([], { type: 'target', t: roadTarget(target.x, target.z) }, at.k);
    if (!plan) return null;
    rampLead(b, pose, at.k, false, opts.speed ?? 0);
    rampDown(b, at.k);
    emitCity(b, plan, at.k);
    return { path: b.build(null, true, 0), turnAt: null };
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
    // Street ending at the city edge where a ramp carries on straight ahead
    // (the central avenues): straight on, onto the highway
    const rampK = canGo(di) ? -1 : GAPS.findIndex((_, k) => {
      const rn = rampNode(k);
      return rn.kx === n.kx && rn.kz === n.kz && rn.outDi === di;
    });
    if (rampK >= 0 && !(queued && distAhead >= 18 - (step > 0 ? 100 : 0))) {
      const stopA = aC - sgn * STOP;
      if ((stopA - a) * sgn > 0.5) {
        b.lineTo(laneP(di, c, stopA), 'lane');
        b.stop(p.x, p.z, alongX(di) ? 'ew' : 'ns', false);
      } else if (step === 0) {
        b.leadStop(laneP(di, c, stopA), p.x, p.z, alongX(di) ? 'ew' : 'ns', false, (q) => (alongX(di) ? q.x : q.z) * sgn);
      }
      b.lineTo(laneP(di, c, aC - sgn * BOX), 'lane');
      b.lineTo(laneP(di, c, aC + sgn * BOX), 'lane');
      // Onto the carriageway reached with a right turn, then along it
      const G = GAPS[rampK];
      rampEntryLeg(b, rampK, off(-1), -1, G.s - DEPART);
      hwLeg(b, G.s - DEPART, G.s - DEPART - 420, -1, off(-1));
      return { path: b.build(null, true, -1), turnAt };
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
 * "Take the highway" (autopilot without a waypoint, in town): by the ramp
 * that is quickest to reach, onto the carriageway reached with a right turn,
 * then on along it (an open path: no stop at its end). Null outside the city.
 */
export function planHighwayEntry(pose: Pose, opts: PlanOptions = {}): { path: LanePath; k: number; target: P } | null {
  return withCityLane(opts.cityLane, () => {
    const zone = zoneOf(pose.x, pose.z);
    if (zone === 'ramp') {
      // Already on a ramp: up it (or round and up it)
      const k = rampAt(pose.x, pose.z)!.k;
      const target = hwPt(GAPS[k].s - DEPART - 300, laneOff(-1, opts.highwayLane));
      const path = planRouteIn(pose, target, { ...opts, roam: true });
      return path ? { path, k, target } : null;
    }
    if (zone !== 'city') return null;
    const starts = cityStarts(pose, opts);
    let bestK = -1, bestCost = Infinity;
    for (let k = 0; k < 4; k++) {
      const plan = planCity(starts, { type: 'ramp', k }, null);
      if (plan && plan.cost < bestCost) {
        bestCost = plan.cost;
        bestK = k;
      }
    }
    if (bestK < 0) return null;
    const target = hwPt(GAPS[bestK].s - DEPART - 300, laneOff(-1, opts.highwayLane));
    const path = planRouteIn(pose, target, { ...opts, roam: true });
    return path ? { path, k: bestK, target } : null;
  });
}

/** Where a clicked map point will actually lead (kerb, terminal, lane…). */
export function arrivalPointFor(x: number, z: number): P {
  const d = resolveDest(x, z);
  if (d.type === 'city') return d.t.arrival;
  if (d.type === 'rest') return hwPt(REST[d.j].s, 28);
  return hwPt(d.s, d.side * HW_LANE_RIGHT);
}

/** True when the point is on a park block (used by tests). */
export const isParkAt = (x: number, z: number) => isParkBlock(blockCenterOf(x), blockCenterOf(z));

// ---------------------------------------------------------------------------
// Ramps for the traffic and the NPC riders: right in, right out. Up a ramp
// from its city junction onto the right lane of the inner carriageway (a right
// turn, nobody to cross), and off that lane down a ramp to the city.
// ---------------------------------------------------------------------------
/** Where each ramp leaves the ring (highway s of its gap). */
export const RAMP_GAP_S = GAP_S.slice();

/** Ramp whose city junction is (ix, iz), for someone leaving it heading (fx, fz) outward; -1 if none. */
export function rampFromJunction(ix: number, iz: number, fx: number, fz: number): number {
  for (let k = 0; k < 4; k++) {
    const G = GAPS[k];
    if (Math.abs(G.city.x - ix) < 1 && Math.abs(G.city.z - iz) < 1 && fx * G.n.x + fz * G.n.z > 0.9) return k;
  }
  return -1;
}

/** City junction of ramp k and the way out of the city there (towards the ring). */
export function rampJunction(k: number): { x: number; z: number; nx: number; nz: number } {
  const G = GAPS[k];
  return { x: Math.round(G.city.x), z: Math.round(G.city.z), nx: Math.round(G.n.x), nz: Math.round(G.n.z) };
}

/** Ramp whose road (from its city junction to the ring) passes within `range` of (x, z); -1 if none. */
export function rampNear(x: number, z: number, range = 250): number {
  for (let k = 0; k < 4; k++) {
    const r = rampUpRoute(k).pts;
    const a = r[0], b = r[r.length - 1];
    const dx = b.x - a.x, dz = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz)));
    if (Math.hypot(x - (a.x + dx * t), z - (a.z + dz * t)) < range) return k;
  }
  return -1;
}

export interface RampUpRoute {
  /** From just past the city junction up to the carriageway. */
  pts: P[];
  /** Point where the merge onto the carriageway starts (give way before it). */
  merge: number;
  /** Where it ends on the ring: s, signed lane offset, direction of travel. */
  s: number;
  hLane: number;
  hDir: -1;
}
const upRoutes: (RampUpRoute | null)[] = [null, null, null, null];
/** Up ramp k onto the right lane of the inner carriageway. */
export function rampUpRoute(k: number): RampUpRoute {
  if (upRoutes[k]) return upRoutes[k]!;
  const G = GAPS[k];
  const b = new Builder();
  b.add(add(add(G.city, G.n, BOX + 1), right(G.n), LANE), 'ramp');
  rampEntryLeg(b, k, -HW_LANE_RIGHT, -1, G.s - DEPART);
  const e = add(add(G.m, right(G.n), LANE), G.n, -18);
  let merge = 0, bd = Infinity;
  b.pts.forEach((p, i) => {
    const d = dist(p, e);
    if (d < bd) {
      bd = d;
      merge = i;
    }
  });
  return (upRoutes[k] = { pts: b.pts, merge, s: G.s - DEPART, hLane: -HW_LANE_RIGHT, hDir: -1 });
}

export interface RampDownRoute {
  /** From the right lane of the inner carriageway, APPROACH before the gap, down to just outside the city junction. */
  pts: P[];
  /** Highway s where it leaves the carriageway (travelling -s). */
  startS: number;
  /** Point where the turn off the carriageway is over (the straight ramp begins). */
  turnEnd: number;
  /** The city lane it ends in: road, direction, offset, coordinate along the road. */
  axis: 'x' | 'z';
  dir: 1 | -1;
  road: number;
  lane: number;
  s: number;
}
const downRoutes: (RampDownRoute | null)[] = [null, null, null, null];
/** Off the inner carriageway (its right lane) down ramp k. */
export function rampDownRoute(k: number): RampDownRoute {
  if (downRoutes[k]) return downRoutes[k]!;
  const G = GAPS[k];
  const rIn = right(neg(G.n));
  const off = -HW_LANE_RIGHT;
  const b = new Builder();
  b.add(hwPt(G.s + APPROACH, off), 'highway');
  const e = add(add(G.m, G.t, 18), G.n, off);
  b.lineTo(e, 'highway');
  b.quad(e, add(add(G.m, rIn, 7), G.n, off), add(add(G.m, rIn, 7), G.n, -18), 'ramp');
  const end = add(add(G.city, G.n, BOX + 8), rIn, LANE);
  b.lineTo(end, 'ramp', 3);
  const axis: 'x' | 'z' = Math.abs(G.n.x) > 0.5 ? 'x' : 'z';
  const dir = (axis === 'x' ? -Math.sign(G.n.x) : -Math.sign(G.n.z)) as 1 | -1;
  const road = Math.round(axis === 'x' ? G.city.z : G.city.x);
  let turnEnd = 0;
  while (turnEnd < b.pts.length - 1 && dist(b.pts[turnEnd], b.pts[0]) < 60) turnEnd++;
  return (downRoutes[k] = { pts: b.pts, startS: G.s + APPROACH, turnEnd, axis, dir, road, lane: LANE, s: axis === 'x' ? end.x : end.z });
}
