// The A1 highway: 15 km from the city to Les Érables (it replaces the old
// ring road round the city). Pure data and geometry (no three.js): the 3D
// builder, the physics (ground heights), the traffic, the driving aids, the
// maps and the tests all read it.
//
// - Axis: a line sampled every 5 m, s = 0 at the tunnel portal north of the
//   interchange (the edge of the world), the interchange (km 0) at s = 500,
//   gentle bends (radius 1000 m or more) and light hills (grades under 3 %),
//   ending heading east at s = 16100 (km 15.6) where a curved slip road turns
//   down to Les Érables.
// - Cross-section (m from the axis): central reservation ±1.6 with a barrier,
//   two lanes each way (centres 4.3 and 8.7), edge line at 10.9, hard
//   shoulder to 14, guard rail at 14.5, wildlife fence at 24 (the limit of
//   where one can go). Offsets > 0: right of the +s direction, carriageway A
//   (to Les Érables); offsets < 0: carriageway B (to the city).
// - Interchange (a cloverleaf) at (1000, 0): the access road from the city's
//   east gate crosses over the highway on a bridge and ends at a roundabout;
//   four loops and four direct slip roads link every way.
// - Rest areas at km 5, 10 and 15, on both sides: a slip road in, a car park,
//   a kiosk with charging posts, a slip road out.
// - Overpasses: country roads crossing over the highway.
// The ground is flat across the fenced corridor (the road's own height); the
// only place with two levels is the deck of the interchange bridge.

export interface P2 { x: number; z: number }
export interface P3 { x: number; y: number; z: number }

const smooth = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
export const smoothstep = smooth;

// ---------------------------------------------------------------------------------------------
// Cross-section
// ---------------------------------------------------------------------------------------------
export const HW_MEDIAN_HALF = 1.6;
/** Lane centres from the axis: left (fast) lane, right lane. */
export const HW_LANE_OFFSETS = [4.3, 8.7];
export const HW_LANE_WIDTH = 4.4;
/** Left edge line, line between the two lanes, right edge line, paved edge (end of the hard shoulder). */
export const HW_EDGE_IN = 2.1;
export const HW_LANE_DIVIDER = 6.5;
export const HW_EDGE_OUT = 10.9;
export const HW_HALF_WIDTH = 14;
export const HW_RAIL = 14.5;
/** Wildlife fence: nobody goes beyond it. */
export const HW_FENCE = 24;
/**
 * Speed limits (km/h), by lane: the right lane from 6 to 110 km/h, the left
 * (fast) lane from 110 to 220 km/h.
 */
export const HW_LIMIT = 110;
export const HW_FAST_LIMIT = 220;
export const HW_RIGHT_MIN = 6;
export const HW_FAST_MIN = 110;
/** The lane at an offset from the median (m): the left (fast) one inside the line between the two. */
export const hwLaneAtOffset = (off: number): 'left' | 'right' => (Math.abs(off) < HW_LANE_DIVIDER ? 'left' : 'right');

// ---------------------------------------------------------------------------------------------
// Axis
// ---------------------------------------------------------------------------------------------
export const HW_STEP = 5;
/** s of the interchange centre: km 0. */
export const HW_KM0 = 500;
const START: P2 = { x: 1000, z: -500 };
/** Pieces of the axis: [length (m), curvature (1/m, > 0 turns left)]; the last bend is set so the end heads due east. */
const PIECES: [number, number][] = [
  [1300, 0], [800, 1 / 1600], [550, 0], [900, -1 / 1500], [650, 0], [700, 1 / 1400],
  [1200, 0], // km 5 rest area in its middle
  [1000, 1 / 1250], [600, 0], [1000, -1 / 1250], [600, 0], [600, 1 / 1500],
  [1200, 0], // km 10
  [1000, -1 / 1400], [600, 0], [1200, 1 / 1000], [500, 0], [600, 0],
  [1100, 0], // km 15, then the end
];
/**
 * The A1 Nord, north of the tunnel: 20.6 km from the residential district
 * (s = HW_START) down to the tunnel (s = 0). Its pieces in the +s direction
 * (from the district southwards); the last one, straight, runs through the tunnel.
 */
export const HW_NORTH = 20_600;
export const HW_START = -HW_NORTH;
const NORTH_PIECES: [number, number][] = [
  [900, 0], [1000, 1 / 1800], [1800, 0], [1100, -1 / 1500], [2200, 0], [900, 1 / 1400], [2500, 0],
  [1200, -1 / 1600], [1800, 0], [1000, 1 / 2000], [2000, 0], [800, -1 / 1700], [3400, 0],
];
const FIX = PIECES.length - 2;
{
  let turn = 0;
  PIECES.forEach(([l, k], i) => {
    if (i !== FIX) turn += l * k;
  });
  PIECES[FIX][1] = (Math.PI / 2 - turn) / PIECES[FIX][0];
}
/** End of the axis (m): it runs from HW_START (the district, north) to HW_LENGTH (Les Érables). */
export const HW_LENGTH = PIECES.reduce((a, p) => a + p[0], 0);
const N = Math.round((HW_LENGTH - HW_START) / HW_STEP);
/** Sample index of s = 0. */
const Q0 = Math.round(HW_NORTH / HW_STEP);
const AX = new Float64Array(N + 1), AZ = new Float64Array(N + 1), AH = new Float64Array(N + 1), AY = new Float64Array(N + 1);
{
  const kappa = new Float64Array(N + 1);
  let i = 0;
  for (const [l, k] of [...NORTH_PIECES, ...PIECES]) for (let j = 0; j < l / HW_STEP; j++) kappa[i++] = k;
  // curvature eased in and out (three passes of a ±100 m average): no sudden turn of the wheel
  for (let pass = 0; pass < 3; pass++) {
    const c = kappa.slice();
    for (let q = 0; q <= N; q++) {
      let sum = 0, m = 0;
      for (let j = -20; j <= 20; j++) {
        const r = q + j;
        if (r < 0 || r > N) continue;
        sum += c[r];
        m++;
      }
      kappa[q] = sum / m;
    }
  }
  // (integrated from s = 0 both ways: the A1 south of the tunnel is where it always was)
  AX[Q0] = START.x;
  AZ[Q0] = START.z;
  let h = 0;
  for (let q = Q0; q < N; q++) {
    AH[q] = h;
    const hm = h + (kappa[q] * HW_STEP) / 2;
    AX[q + 1] = AX[q] + Math.sin(hm) * HW_STEP;
    AZ[q + 1] = AZ[q] + Math.cos(hm) * HW_STEP;
    h += kappa[q] * HW_STEP;
  }
  AH[N] = Math.PI / 2;
  h = 0;
  for (let q = Q0; q > 0; q--) {
    h -= kappa[q - 1] * HW_STEP;
    const hm = h + (kappa[q - 1] * HW_STEP) / 2;
    AX[q - 1] = AX[q] - Math.sin(hm) * HW_STEP;
    AZ[q - 1] = AZ[q] - Math.cos(hm) * HW_STEP;
    AH[q - 1] = h;
  }
}

/** Height of the road at s (m): flat at the interchange, in the tunnel and at both ends, light hills in between. */
function profile(s: number): number {
  if (s < 0) {
    // (the A1 Nord: flat through the tunnel and into the district)
    const n = -s;
    const env = smooth(900, 2100, n) * (1 - smooth(HW_NORTH - 1600, HW_NORTH - 700, n));
    const w = 7.8 + 3.6 * Math.sin((2 * Math.PI * n) / 2600 + 1.3) + 2.4 * Math.sin((2 * Math.PI * n) / 1490 + 0.2) + 2.2 * Math.sin((2 * Math.PI * n) / 4300 + 2.6);
    return w * env;
  }
  const env = smooth(1100, 2300, s) * (1 - smooth(14300, 15150, s));
  const w = 8.6 + 4.0 * Math.sin((2 * Math.PI * s) / 2300 + 0.6) + 2.5 * Math.sin((2 * Math.PI * s) / 1370 + 2.1) + 2.1 * Math.sin((2 * Math.PI * s) / 3900 + 4.0);
  return w * env;
}
for (let q = 0; q <= N; q++) AY[q] = profile(HW_START + q * HW_STEP);

export interface HwFrame {
  x: number;
  y: number;
  z: number;
  /** Heading of the +s direction (forward = (sin h, cos h)), and the unit vector to its right. */
  h: number;
  fx: number;
  fz: number;
  rx: number;
  rz: number;
  /** Slope along +s (rise over run). */
  grade: number;
}

/** The axis at s (clamped to the highway's ends). */
export function hwFrame(s: number, out: HwFrame = {} as HwFrame): HwFrame {
  const c = Math.max(HW_START, Math.min(HW_LENGTH, s));
  const u = (c - HW_START) / HW_STEP;
  const q = Math.min(N - 1, Math.floor(u));
  const t = u - q;
  out.x = AX[q] + (AX[q + 1] - AX[q]) * t;
  out.z = AZ[q] + (AZ[q + 1] - AZ[q]) * t;
  out.y = AY[q] + (AY[q + 1] - AY[q]) * t;
  // (beyond the ends: straight on)
  if (s !== c) {
    const e = s < HW_START ? AH[0] : AH[N];
    out.x += Math.sin(e) * (s - c);
    out.z += Math.cos(e) * (s - c);
  }
  let dh = AH[q + 1] - AH[q];
  dh = Math.atan2(Math.sin(dh), Math.cos(dh));
  out.h = AH[q] + dh * t;
  out.fx = Math.sin(out.h);
  out.fz = Math.cos(out.h);
  out.rx = -out.fz;
  out.rz = out.fx;
  out.grade = (AY[q + 1] - AY[q]) / HW_STEP;
  return out;
}
const _f = {} as HwFrame;

/** Height of the road at s. */
export function hwHeight(s: number): number {
  const c = Math.max(HW_START, Math.min(HW_LENGTH, s));
  const u = (c - HW_START) / HW_STEP;
  const q = Math.min(N - 1, Math.floor(u));
  const t = u - q;
  return AY[q] + (AY[q + 1] - AY[q]) * t;
}

/** Point at s, `off` metres right of the +s direction. */
export function hwPoint(s: number, off = 0): P2 {
  const f = hwFrame(s, _f);
  return { x: f.x + f.rx * off, z: f.z + f.rz * off };
}
export function hwPoint3(s: number, off = 0, lift = 0): P3 {
  const f = hwFrame(s, _f);
  return { x: f.x + f.rx * off, y: f.y + lift, z: f.z + f.rz * off };
}

// --- Nearest point of the axis ----------------------------------------------------------------
const CELL = 64;
const cells = new Map<number, number[]>();
const cellKey = (ix: number, iz: number) => (ix + 4096) * 8192 + (iz + 4096);
// (one sample in COARSE in the cells: the nearest of those is then refined among its neighbours)
const COARSE = 4;
for (let q = 0; q <= N; q += COARSE) {
  const k = cellKey(Math.floor(AX[q] / CELL), Math.floor(AZ[q] / CELL));
  let list = cells.get(k);
  if (!list) cells.set(k, (list = []));
  list.push(q);
}

export interface HwProjection {
  /** Along the axis (HW_START … HW_LENGTH), across it (> 0: right of +s), straight-line distance to the axis. */
  s: number;
  off: number;
  d: number;
}

/**
 * The point of the axis nearest to (x, z). Within three cells of 64 m only (any
 * point less than 192 m from the axis is found; null beyond some 192 to 270 m)
 * unless `anywhere`: then the whole axis is searched.
 */
export function hwProject(x: number, z: number, anywhere = false, out: HwProjection = {} as HwProjection): HwProjection | null {
  let best = -1, bd = Infinity;
  const ix = Math.floor(x / CELL), iz = Math.floor(z / CELL);
  for (let a = ix - 3; a <= ix + 3; a++) {
    for (let b = iz - 3; b <= iz + 3; b++) {
      const list = cells.get(cellKey(a, b));
      if (!list) continue;
      for (let i = 0; i < list.length; i++) {
        const q = list[i];
        const d = (AX[q] - x) * (AX[q] - x) + (AZ[q] - z) * (AZ[q] - z);
        if (d < bd) {
          bd = d;
          best = q;
        }
      }
    }
  }
  if (best < 0) {
    if (!anywhere) return null;
    for (let q = 0; q <= N; q += 8) {
      const d = (AX[q] - x) * (AX[q] - x) + (AZ[q] - z) * (AZ[q] - z);
      if (d < bd) {
        bd = d;
        best = q;
      }
    }
  }
  // (refined around the coarse hit)
  for (let q = Math.max(0, best - 8), q1 = Math.min(N, best + 8); q <= q1; q++) {
    const d = (AX[q] - x) * (AX[q] - x) + (AZ[q] - z) * (AZ[q] - z);
    if (d < bd) {
      bd = d;
      best = q;
    }
  }
  // on the two segments round the nearest sample
  let s = HW_START + best * HW_STEP, off = 0, dist = Infinity;
  for (const q of [best - 1, best]) {
    if (q < 0 || q >= N) continue;
    const sx = AX[q + 1] - AX[q], sz = AZ[q + 1] - AZ[q];
    const t = Math.max(0, Math.min(1, ((x - AX[q]) * sx + (z - AZ[q]) * sz) / (HW_STEP * HW_STEP)));
    const px = AX[q] + sx * t, pz = AZ[q] + sz * t;
    const d = Math.hypot(x - px, z - pz);
    if (d < dist) {
      dist = d;
      s = HW_START + (q + t) * HW_STEP;
      // right of the direction of travel: (-fz, fx)
      off = ((x - px) * -sz + (z - pz) * sx) / HW_STEP;
    }
  }
  out.s = s;
  out.off = off;
  out.d = dist;
  return out;
}

/** Half width of the road to Les Érables (the carriageways end at this width). */
export const EXIT_HALF_WIDTH = 6;
/** The carriageways draw together over the last 200 m (two lanes into one), down to the width of the road to Les Érables. */
export const HW_TAPER_FROM = HW_LENGTH - 200;
export const HW_TAPER_TO = HW_LENGTH - 20;
/** The same at the north end of the A1 Nord, into the road on to the residential district. */
export const HW_NORTH_TAPER_FROM = HW_START + 200;
export const HW_NORTH_TAPER_TO = HW_START + 20;
/** 0 on the open road, 1 where the carriageways have drawn together (either end). */
export const hwTaper = (s: number) => Math.max(smooth(HW_TAPER_FROM, HW_TAPER_TO, s), 1 - smooth(HW_NORTH_TAPER_TO, HW_NORTH_TAPER_FROM, s));
const taper = hwTaper;
/** Half width of the paved platform at s (the hard shoulders' outer edges). */
export const hwPavedHalf = (s: number) => HW_HALF_WIDTH + (EXIT_HALF_WIDTH - HW_HALF_WIDTH) * taper(s);
/** Offset of a line of the cross-section at s: `base` on the open road, `end` where the highway ends. */
export const hwLineAt = (s: number, base: number, end: number) => base + (end - base) * taper(s);
/** Kilometre shown on the posts at s (km 0 = the interchange). */
export const hwKm = (s: number) => (s - HW_KM0) / 1000;

// ---------------------------------------------------------------------------------------------
// Roads beside the axis: the access road, the slip roads of the interchange, the rest areas'
// lanes, the way down to Les Érables
// ---------------------------------------------------------------------------------------------
export type RoadKind = 'access' | 'direct' | 'loop' | 'roundabout' | 'rest' | 'exit' | 'uturn';
/** Id of the road from the north end of the A1 Nord to the residential district (an 'exit' road). */
export const NORTH_ROAD_ID = 'NORD';
export interface RoadDef {
  id: string;
  kind: RoadKind;
  /** Centre line (a point every few metres), its half width (m). */
  pts: P3[];
  half: number;
  oneWay: boolean;
  /** Speed limit (km/h). */
  limit: number;
  /** Points [from, to] that are a bridge deck (the road below goes on under it). */
  deck?: [number, number];
  /** Closed loop (the roundabout). */
  closed?: boolean;
  /** Distance along it at each point. */
  cum: number[];
}

function road(id: string, kind: RoadKind, pts: P3[], half: number, oneWay: boolean, limit: number, extra: Partial<RoadDef> = {}): RoadDef {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
  return { id, kind, pts, half, oneWay, limit, cum, ...extra };
}

// --- The interchange --------------------------------------------------------------------------
/** Centre of the cloverleaf (the axis at km 0), and the city's east gate where the access road starts. */
export const IC = { x: START.x, z: START.z + HW_KM0 };
export const GATE_X = 612;
/** The access road: as wide as the city's avenues (24 m), up to the roundabout east of the highway. */
export const ACCESS_HALF = 12;
export const ROUNDABOUT = { x: IC.x + 340, z: IC.z, r: 16, half: 4.5 };
/** Height of the bridge deck over the highway, and the part of the access road that is a deck (|u| from the centre). */
export const DECK_HEIGHT = 6.4;
export const DECK_HALF = 22;
/** Slip roads leave and join both roads this far from their centre lines (m), loops' radius, reach of the direct ones. */
export const IC_TANGENT = 11.4;
export const IC_LOOP_R = 40;
export const IC_DIRECT = 250;
export const IC_SLIP_HALF = 3.2;

/** Height of the access road `u` metres east of the interchange centre. */
export function accessHeight(u: number): number {
  return DECK_HEIGHT * (1 - smooth(50, 250, Math.abs(u)));
}

/** Quarter turns of the interchange: (u east, v south) of the SE quadrant → quadrant k (0 SE, 1 SW, 2 NW, 3 NE). */
function quad(u: number, v: number, k: number): P2 {
  for (let i = 0; i < k; i++) [u, v] = [-v, u];
  return { x: IC.x + u, z: IC.z + v };
}

export interface SlipRoad extends RoadDef {
  /** Quadrant (0 SE, 1 SW, 2 NW, 3 NE). */
  quadrant: number;
  /** Where it leaves from and where it goes: the access road ('x': the east-west one) or the highway ('h'). */
  from: 'x' | 'h';
  to: 'x' | 'h';
}

function buildSlipRoads(): SlipRoad[] {
  const out: SlipRoad[] = [];
  const T = IC_TANGENT, R = IC_LOOP_R, D = IC_DIRECT;
  const names = ['SE', 'SW', 'NW', 'NE'];
  for (let k = 0; k < 4; k++) {
    // quadrant 0 and 2: slip roads go from the access road to the highway (loop) / highway to access (direct); 1 and 3 the other way
    const loopFrom: 'x' | 'h' = k % 2 === 0 ? 'x' : 'h';
    const heightAt = (p: P2, on: 'x' | 'h') => (on === 'x' ? accessHeight(p.x - IC.x) : 0);
    // Loop: three quarters of a circle, turning right all the way
    {
      const n = 48;
      const raw: P2[] = [];
      for (let i = 0; i <= n; i++) {
        const a = (i / n) * 1.5 * Math.PI;
        raw.push(quad(T + R + R * Math.sin(a), T + R - R * Math.cos(a), k));
      }
      const h0 = heightAt(raw[0], loopFrom), h1 = heightAt(raw[n], loopFrom === 'x' ? 'h' : 'x');
      const pts = raw.map((p, i) => ({ x: p.x, z: p.z, y: h0 + (h1 - h0) * smooth(0.1, 0.9, i / n) }));
      out.push({ ...road(`IC-LOOP-${names[k]}`, 'loop', pts, IC_SLIP_HALF, true, 50), quadrant: k, from: loopFrom, to: loopFrom === 'x' ? 'h' : 'x' });
    }
    // Direct slip road: a wide quarter turn round the outside of the loop
    {
      const n = 60;
      const p0 = { u: T, v: T + D }, p1 = { u: T, v: T + 140 }, p2 = { u: T + 140, v: T }, p3 = { u: T + D, v: T };
      const pts: P3[] = [];
      for (let i = 0; i <= n; i++) {
        const t = i / n, m = 1 - t;
        const u = m * m * m * p0.u + 3 * m * m * t * p1.u + 3 * m * t * t * p2.u + t * t * t * p3.u;
        const v = m * m * m * p0.v + 3 * m * m * t * p1.v + 3 * m * t * t * p2.v + t * t * t * p3.v;
        const p = quad(u, v, k);
        pts.push({ x: p.x, y: 0, z: p.z });
      }
      const from: 'x' | 'h' = loopFrom === 'x' ? 'h' : 'x';
      out.push({ ...road(`IC-DIRECT-${names[k]}`, 'direct', pts, IC_SLIP_HALF, true, 70), quadrant: k, from, to: from === 'x' ? 'h' : 'x' });
    }
  }
  return out;
}
export const SLIP_ROADS: SlipRoad[] = buildSlipRoads();

function buildAccess(): RoadDef {
  const pts: P3[] = [];
  const x1 = ROUNDABOUT.x - ROUNDABOUT.r;
  for (let x = GATE_X; x < x1; x += 4) pts.push({ x, y: accessHeight(x - IC.x), z: IC.z });
  pts.push({ x: x1, y: 0, z: IC.z });
  const a = pts.findIndex((p) => p.x - IC.x >= -DECK_HALF), b = pts.findIndex((p) => p.x - IC.x > DECK_HALF) - 1;
  return road('ACCESS', 'access', pts, ACCESS_HALF, false, 70, { deck: [a, b] });
}
export const ACCESS_ROAD: RoadDef = buildAccess();

function buildRoundabout(): RoadDef {
  const pts: P3[] = [];
  const n = 36;
  // (driven anticlockwise seen from above with south down: the island on the left)
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    pts.push({ x: ROUNDABOUT.x + Math.cos(a) * ROUNDABOUT.r, y: 0, z: ROUNDABOUT.z - Math.sin(a) * ROUNDABOUT.r });
  }
  return road('ROUNDABOUT', 'roundabout', pts, ROUNDABOUT.half, true, 30, { closed: true });
}
export const ROUNDABOUT_ROAD: RoadDef = buildRoundabout();

// --- Rest areas -------------------------------------------------------------------------------
export interface RestArea {
  id: string;
  name: string;
  km: number;
  /** Its middle along the axis, its side (1: carriageway A, right of +s; -1: carriageway B). */
  s: number;
  side: 1 | -1;
  /** On the A1 Nord (its km counted north from the interchange). */
  north?: boolean;
}
// (the middle one at km 11.3: km 10 has the two U-turn interchanges, one each way)
const REST_NAMES = ['Aire des Chênes', 'Aire de la Plaine', 'Aire des Érables'];
export const REST_AREAS: RestArea[] = [
  ...[[5, 5_000], [11, 11_300], [15, 15_000]].flatMap(([km, at], i) => ([1, -1] as const).map((side): RestArea => ({
    id: `AIRE-${km}${side > 0 ? 'A' : 'B'}`, name: REST_NAMES[i], km, s: HW_KM0 + at, side,
  }))),
  // the A1 Nord's, at its km 12 (past the U-turn of km 10), on the way to the Quartier des Cèdres
  ...([1, -1] as const).map((side): RestArea => ({ id: `AIRE-N12${side > 0 ? 'A' : 'B'}`, name: 'Aire des Cèdres', km: 12, s: HW_KM0 - 12_000, side, north: true })),
];
/** Where a rest area is, as its signs say it: "km 5", "A1 Nord km 12". */
export const restKm = (r: RestArea) => `${r.north ? 'A1 Nord ' : ''}km ${r.km}`;
/** Where a rest area's travellers go on to (its side of the highway). */
export function restHeadingTo(r: RestArea): string {
  if (r.north) return r.side > 0 ? 'vers la ville' : 'vers le quartier des Cèdres';
  return r.side > 0 ? 'vers Les Érables' : 'vers la ville';
}
/**
 * Layout of a rest area (the same for all), in its own frame: t along the
 * direction of travel (0 at its middle), w from the highway's axis outwards.
 */
export const REST = {
  /** The slip road leaves the hard shoulder at -reach, runs along the car park, comes back at +reach. */
  reach: 300,
  taper: 200,
  flat: 80,
  laneW: 12.45,
  roadW: 44,
  half: 3.2,
  /** Car bays (2.75 × 5.5 m) on the outer side of the slip road, in two groups; hoverboard bays in between. */
  bayW0: 47.4,
  bayDepth: 5.5,
  bayWidth: 2.75,
  bayFrom: 9.5,
  bayCount: 16,
  /** Pavement behind the bays, then the kiosk and the picnic lawn. */
  walk0: 52.9,
  walk1: 57.4,
  kiosk: { t: 0, w: 63.5, halfT: 6, halfW: 4 },
  /** The fence goes round it this far out. */
  fence: 92,
  /** Hoverboard bays in front of the kiosk and the charging posts beside them (t). */
  boardBays: [-3.2, -1.6, 0, 1.6, 3.2],
  boardDepth: 2.4,
  posts: [-6.6, 6.6],
  /** The charging station (its middle, between the hoverboard bays and the pavement). */
  stationW: 51.3,
};

/** Offset of the slip road of a rest area at t (m from its middle). */
export function restLaneW(t: number): number {
  const a = Math.abs(t);
  return REST.laneW + (REST.roadW - REST.laneW) * (1 - smooth(REST.flat, REST.taper, a));
}

/** A point of rest area `r`: t along its direction of travel, w outwards from the axis. */
export function restPoint(r: RestArea, t: number, w: number): P3 {
  return hwPoint3(r.s + r.side * t, r.side * w);
}
/** World heading of the direction of travel through rest area `r` at t. */
export function restHeading(r: RestArea, t: number): number {
  const h = hwFrame(r.s + r.side * t, _f).h;
  return r.side > 0 ? h : h + Math.PI;
}

function buildRestRoads(): RoadDef[] {
  return REST_AREAS.map((r) => {
    const pts: P3[] = [];
    for (let t = -REST.reach; t <= REST.reach; t += 4) pts.push(restPoint(r, t, restLaneW(t)));
    return road(r.id, 'rest', pts, REST.half, true, 30);
  });
}
export const REST_ROADS: RoadDef[] = buildRestRoads();

/** Car bays of a rest area: t of their middle and which way out of them (the bays are across the direction of travel). */
export function restBays(): number[] {
  const out: number[] = [];
  for (const g of [-1, 1]) for (let i = 0; i < REST.bayCount; i++) out.push(g * (REST.bayFrom + (i + 0.5) * REST.bayWidth));
  return out;
}

/** Is bay `i` (of restBays()) of rest area `k` taken by a car parked there for good? About four in ten. */
export function restBayTaken(k: number, i: number): boolean {
  return noise2(k * 7.3 + i * 1.7, 3.1 + k) <= 0.42;
}
/** The bays of rest area `k` left free for the cars of the highway that stop there (t along the car park). */
export function restFreeBays(k: number): number[] {
  return restBays().filter((_, i) => !restBayTaken(k, i));
}
/** A car in bay t of rest area `r`: the middle of the bay and the way it faces (nose to the pavement). */
export function restBayPose(r: RestArea, t: number): { x: number; y: number; z: number; heading: number } {
  const p = restPoint(r, t, REST.bayW0 + REST.bayDepth / 2 - 0.2);
  const a = restPoint(r, t, REST.bayW0), b = restPoint(r, t, REST.bayW0 + REST.bayDepth);
  return { x: p.x, y: p.y, z: p.z, heading: Math.atan2(b.x - a.x, b.z - a.z) };
}
/** A car parked in a rest area: the middle of its bay, nose to the pavement. */
export interface RestCar { x: number; y: number; z: number; heading: number; color: number; area: string }
const REST_CAR_COLORS = [0x9b2f2f, 0x2f4f7f, 0xd9d9d9, 0x3a3f47, 0x8a8f96, 0x2f6b4a, 0xc9a13a, 0xf2efe8];
let restCars: RestCar[] | null = null;
/** The cars parked in the rest areas: about four bays in ten, the same in every game. */
export function restParkedCars(): RestCar[] {
  if (restCars) return restCars;
  restCars = [];
  REST_AREAS.forEach((r, k) => {
    restBays().forEach((t, i) => {
      if (!restBayTaken(k, i)) return;
      const p = restPoint(r, t, REST.bayW0 + REST.bayDepth / 2 - 0.2);
      // (nose away from the highway: across the lane, towards the kiosk)
      const a = restPoint(r, t, REST.bayW0), b = restPoint(r, t, REST.bayW0 + REST.bayDepth);
      restCars!.push({ x: p.x, y: p.y, z: p.z, heading: Math.atan2(b.x - a.x, b.z - a.z), color: REST_CAR_COLORS[Math.floor(noise2(i * 3.9, k * 5.3 + 1) * REST_CAR_COLORS.length) % REST_CAR_COLORS.length], area: r.id });
    });
  });
  return restCars;
}

// --- The U-turn interchanges at km 10: « Retour ville », and the other way ---------------------
// Off carriageway A (to Les Érables) on the right, a deceleration lane, a
// three-quarter loop to the right climbing gently, a bridge back over its
// own slip road and both carriageways, a long curve down on the far side and
// an acceleration lane onto carriageway B (to the city). Laid out in the
// highway's frame (s along, w right of +s); its heights follow the land's
// (the highway's height at that s) plus the climb. The same turned round
// serves the other carriageway: each highway has one each way at km 10,
// their bridges UT.pair apart (each loop clear of the other's way down).
export const UT = {
  /** The A1's bridge line across the highway (km 10); the layout is drawn there (the others are moved from it). */
  s: HW_KM0 + 10_000,
  /** From the bridge of the U-turn off carriageway A to that of the one off B (along A's way, +s on the A1). */
  pair: 180,
  /** Radius of the loop (centre line). */
  R: 55,
  /** Half width of the slip road (two lanes' worth: easy to take by hand). */
  half: 4.5,
  /** Where it leaves carriageway A, beside it (the deceleration lane), under the bridge. */
  w0: 13,
  laneW: 15.4,
  rampW: 24,
  /** Height of the deck above the ground. */
  lift: 7.2,
  /** The deck: from over the slip road to past carriageway B (offsets). */
  deck0: 33,
  deck1: -27,
  /** The bridge's piers: between the slip road and carriageway A, on the central reservation, beyond B. */
  piers: [17.2, 0, -20.5],
  /** The curve down to carriageway B: its radius, how much more than a quarter turn, the curve back. */
  R2: 90,
  over: (35 * Math.PI) / 180,
  R3: 200,
  /** Lane the cars and the autopilot drive in (right of the centre line). */
  lane: 2.2,
  limit: 60,
};
/**
 * A U-turn interchange: its bridge's line (s), which way it serves (dir 1:
 * off carriageway A, heading +s, back on B; -1: the same turned round, off B,
 * heading -s, back on A), where it takes back to, its roads.
 */
export interface UTurn {
  id: string;
  /** Its bridge's line across the highway. */
  s: number;
  dir: 1 | -1;
  /** Back to the city, to Les Érables (A1), to the Quartier des Cèdres (A1 Nord). */
  to: 'city' | 'erables' | 'cedres';
  /** Its km (as on the posts: negative on the A1 Nord). */
  km: number;
  out: RoadDef;
  back: RoadDef;
  path: RoadDef;
}

/** The highway's (s, w) of a world point near it: hwPoint's exact inverse (hwProject's guess, refined by Newton's method). */
function hwInverse(x: number, z: number): [number, number] {
  const g = hwProject(x, z, true)!;
  let s = g.s, w = g.off;
  for (let i = 0; i < 8; i++) {
    const p = hwPoint(s, w), q = hwPoint(s + 0.5, w), f = hwFrame(s);
    // (columns of the Jacobian: along s, numerically; along w, the frame's right)
    const ax = (q.x - p.x) / 0.5, az = (q.z - p.z) / 0.5, ex = x - p.x, ez = z - p.z, det = ax * f.rz - az * f.rx;
    const ds = (ex * f.rz - ez * f.rx) / det, dw = (ax * ez - az * ex) / det;
    s += ds;
    w += dw;
    if (Math.abs(ds) + Math.abs(dw) < 1e-7) break;
  }
  return [s, w];
}

function buildUTurn(id: string, S: number, dir: 1 | -1, to: UTurn['to']): UTurn {
  const R = UT.R;
  // (laid out as on carriageway A, then turned round about the bridge's middle for dir -1)
  const utPoint = (s: number, w: number, lift: number): P3 => hwPoint3(S + dir * (s - S), dir * w, lift);
  // (s, w) points, then their heights
  const sw: [number, number][] = [];
  const add = (s: number, w: number) => {
    const l = sw[sw.length - 1];
    if (!l || Math.hypot(s - l[0], w - l[1]) > 0.4) sw.push([s, w]);
  };
  // the deceleration lane: out to beside the carriageway, along it, out to the slip road's line
  for (let s = S - 420; s <= S - 330; s += 3) add(s, UT.w0 + (UT.laneW - UT.w0) * smooth(S - 420, S - 330, s));
  for (let s = S - 330; s <= S - 170; s += 4) add(s, UT.laneW);
  for (let s = S - 170; s <= S - 60; s += 3) add(s, UT.laneW + (UT.rampW - UT.laneW) * smooth(S - 170, S - 60, s));
  // The loop: a true circle (round also where the highway bends: there the frame's lengths are not the world's),
  // its middle moved along so that it ends on the bridge's line
  const cw = UT.rampW + R;
  let cx = S + R;
  const circle = (a: number): [number, number] => {
    const g = S + dir * (cx - S), f = hwFrame(g), c = hwPoint(g, dir * cw);
    const k = R * Math.sin(a), l = -R * Math.cos(a);
    const [hs, hw] = hwInverse(c.x + dir * (f.fx * k + f.rx * l), c.z + dir * (f.fz * k + f.rz * l));
    return [S + dir * (hs - S), dir * hw];
  };
  for (let i = 0; i < 4; i++) cx += S - circle(1.5 * Math.PI)[0];
  // under the bridge, on to the loop
  for (let s = S - 60; s < cx - 1.5; s += 3) add(s, UT.rampW);
  add(cx, UT.rampW);
  const loopFrom = sw.length - 1;
  for (let i = 1, n = 96; i <= n; i++) add(...circle((i / n) * 1.5 * Math.PI));
  const loopTo = sw.length - 1;
  // the end of the loop, heading back over the highway: to where the bridge's road takes over
  for (let w = cw - 3; w >= 36; w -= 3) add(S, w);
  add(S, 36);
  const cum = [0];
  for (let i = 1; i < sw.length; i++) cum.push(cum[i - 1] + Math.hypot(sw[i][0] - sw[i - 1][0], sw[i][1] - sw[i - 1][1]));
  // the climb: from past the bridge (its slip road under it) to the end of the loop
  const climb0 = cum[sw.findIndex(([s, w]) => s >= S + 12 && w === UT.rampW)], climb1 = cum[loopTo];
  void loopFrom;
  const outPts = sw.map(([s, w], i) => utPoint(s, w, UT.lift * smooth(climb0, climb1, cum[i])));

  // The bridge and the way down
  const bw: [number, number][] = [];
  for (let w = 36; w > -30; w -= 3) bw.push([S, w]);
  bw.push([S, -30]);
  const deck: [number, number] = [bw.findIndex(([, w]) => w <= UT.deck0), bw.findIndex(([, w]) => w < UT.deck1) - 1];
  const bridgeEnd = bw.length - 1;
  {
    // a turtle: left round more than a quarter turn, straight, right back along the carriageway
    let s = S, w = -30, psi = -Math.PI / 2;
    const step = (len: number, k: number) => {
      const n = Math.ceil(len / 3), d = len / n;
      for (let i = 0; i < n; i++) {
        psi += (k * d) / 2;
        s += Math.cos(psi) * d;
        w += Math.sin(psi) * d;
        psi += (k * d) / 2;
        bw.push([s, w]);
      }
    };
    const run = (L: number) => {
      const s0 = s, w0 = w, p0 = psi, n0 = bw.length;
      step(UT.R2 * (Math.PI / 2 + UT.over), -1 / UT.R2);
      step(L, 0);
      step(UT.R3 * UT.over, 1 / UT.R3);
      const end = w;
      s = s0;
      w = w0;
      psi = p0;
      bw.length = n0;
      return end;
    };
    // (the straight's length so the curve ends on the acceleration lane's line)
    let lo = 0, hi = 600;
    for (let i = 0; i < 50; i++) {
      const m = (lo + hi) / 2;
      if (run(m) < -UT.laneW) lo = m;
      else hi = m;
    }
    step(UT.R2 * (Math.PI / 2 + UT.over), -1 / UT.R2);
    step(lo, 0);
    step(UT.R3 * UT.over, 1 / UT.R3);
    // (the few centimetres left: snapped onto the line)
    bw[bw.length - 1][1] = -UT.laneW;
  }
  const downEnd = bw.length - 1;
  const sm = bw[downEnd][0];
  // the acceleration lane, then in onto the carriageway
  for (let s = sm - 4; s >= sm - 150; s -= 4) bw.push([s, -UT.laneW]);
  for (let s = sm - 153; s >= sm - 230; s -= 3) bw.push([s, -UT.laneW + (UT.laneW - UT.w0) * smooth(sm - 150, sm - 230, s)]);
  const bcum = [0];
  for (let i = 1; i < bw.length; i++) bcum.push(bcum[i - 1] + Math.hypot(bw[i][0] - bw[i - 1][0], bw[i][1] - bw[i - 1][1]));
  const d0 = bcum[bridgeEnd], d1 = d0 + (bcum[downEnd] - d0) * 0.85;
  const backPts = bw.map(([s, w], i) => utPoint(s, w, UT.lift * (1 - smooth(d0, d1, bcum[i]))));
  const out = road(`${id}-SORTIE`, 'uturn', outPts, UT.half, true, UT.limit);
  const back = road(`${id}-RETOUR`, 'uturn', backPts, UT.half, true, UT.limit, { deck });
  return { id, s: S, dir, to, km: Math.round(hwKm(S)), out, back, path: road(id, 'uturn', [...out.pts, ...back.pts.slice(1)], UT.half, true, UT.limit) };
}
/**
 * The U-turns of km 10, one each way on each highway: « Retour ville » on the
 * A1 (off A) and on the A1 Nord (off B, northbound), then the other way round:
 * back to Les Érables (off the A1's B) and to the Quartier des Cèdres (off the
 * A1 Nord's A, southbound).
 */
export const UTURNS: UTurn[] = [
  buildUTurn('UT', UT.s, 1, 'city'),
  buildUTurn('UTN', HW_KM0 - 10_000, -1, 'city'),
  buildUTurn('UTE', UT.s + UT.pair, -1, 'erables'),
  buildUTurn('UTC', HW_KM0 - 10_000 - UT.pair, 1, 'cedres'),
];
/** The A1's: the slip road off carriageway A, round the loop to the bridge. */
export const UT_OUT: RoadDef = UTURNS[0].out;
/** Over the bridge and down onto carriageway B. */
export const UT_BACK: RoadDef = UTURNS[0].back;
/** The whole way round as one road (the lane keeper follows it). */
export const UT_PATH: RoadDef = UTURNS[0].path;
/** A point in a U-turn's own frame (as laid out on carriageway A: s along, w right): the highway's (s, w). */
export const utSW = (u: UTurn, s: number, w: number): [number, number] => [u.s + u.dir * (s - UT.s), u.dir * w];
/** How far out the fence goes round the interchanges (each side), and over which s. */
export function utFence(s: number, side: 1 | -1): number {
  let w = 0;
  for (const u of UTURNS) {
    // (in the U-turn's own frame)
    const ls = UT.s + u.dir * (s - u.s), sd = (u.dir * side) as 1 | -1;
    if (Math.abs(ls - UT.s) > 800) continue;
    const plateau = (a: number, b: number, t: number) => smooth(a - t, a, ls) * (1 - smooth(b, b + t, ls));
    w = Math.max(w, sd > 0
      ? Math.max(36 * plateau(UT.s - 250, UT.s + 140, 40), 152 * plateau(UT.s - 40, UT.s + 2 * UT.R + 6, 50))
      : Math.max(30 * plateau(UT.s - 640, UT.s - 300, 40), 138 * plateau(UT.s - 420, UT.s + 10, 50)));
  }
  return w;
}

// --- The end: down to Les Érables -------------------------------------------------------------
export const HW_END = hwPoint(HW_LENGTH, 0);
/** The curved slip road at the end: its radius, and the road on to the arch of Les Érables (it heads south). */
export const EXIT_RADIUS = 110;
export const EXIT_HALF = EXIT_HALF_WIDTH;
/** The arch at the entrance of Les Érables (the exit road ends there), snapped to the metre. */
export const ERABLES_GATE: P2 = { x: Math.round(HW_END.x + EXIT_RADIUS), z: Math.round(HW_END.z + EXIT_RADIUS + 240) };

function buildExit(): RoadDef {
  const pts: P3[] = [];
  // a quarter turn to the right (from east to south), eased into the straight road to the arch
  const cx = HW_END.x, cz = HW_END.z + EXIT_RADIUS;
  const n = 44;
  const gx = ERABLES_GATE.x;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * (Math.PI / 2);
    // (the arc's end lands on the gate's x: the few centimetres of rounding are spread along it)
    const k = (gx - (cx + EXIT_RADIUS)) * smooth(0, 1, i / n);
    pts.push({ x: cx + EXIT_RADIUS * Math.sin(a) + k, y: 0, z: cz - EXIT_RADIUS * Math.cos(a) });
  }
  for (let z = cz + 4; z < ERABLES_GATE.z; z += 4) pts.push({ x: gx, y: 0, z });
  pts.push({ x: gx, y: 0, z: ERABLES_GATE.z });
  return road('EXIT', 'exit', pts, EXIT_HALF, false, 70);
}
export const EXIT_ROAD: RoadDef = buildExit();

// --- The north end: on to the residential district -------------------------------------------------
export const HW_NORTH_END = hwPoint(HW_START, 0);
/** The gentle curve at the north end (from the highway's heading round to due north), then straight on to the district's gate. */
export const NORTH_RADIUS = 420;
const NORTH_STRAIGHT = 180;
/** The gate of the residential district (the road from the A1 Nord ends there, heading north), snapped to the metre. */
export const RES_GATE: P2 = (() => {
  const h0 = hwFrame(HW_START).h + Math.PI;
  // (the curve turns the heading h0 round to π: due north)
  let x = HW_NORTH_END.x, z = HW_NORTH_END.z, h = h0;
  const turn = Math.PI - h0, n = 60, ds = (Math.abs(turn) * NORTH_RADIUS) / n;
  for (let i = 0; i < n; i++) {
    const hm = h + turn / n / 2;
    x += Math.sin(hm) * ds;
    z += Math.cos(hm) * ds;
    h += turn / n;
  }
  return { x: Math.round(x), z: Math.round(z - NORTH_STRAIGHT) };
})();

function buildNorth(): RoadDef {
  const pts: P3[] = [];
  const h0 = hwFrame(HW_START).h + Math.PI, turn = Math.PI - h0, n = 60, ds = (Math.abs(turn) * NORTH_RADIUS) / n;
  let x = HW_NORTH_END.x, z = HW_NORTH_END.z, h = h0;
  const arc: P2[] = [{ x, z }];
  for (let i = 0; i < n; i++) {
    const hm = h + turn / n / 2;
    x += Math.sin(hm) * ds;
    z += Math.cos(hm) * ds;
    h += turn / n;
    arc.push({ x, z });
  }
  // (the arc's end lands on the gate's x: the rounding spread along it)
  const k = RES_GATE.x - x;
  arc.forEach((p, i) => pts.push({ x: p.x + k * smooth(0, 1, i / n), y: 0, z: p.z }));
  for (let zz = z - 4; zz > RES_GATE.z; zz -= 4) pts.push({ x: RES_GATE.x, y: 0, z: zz });
  pts.push({ x: RES_GATE.x, y: 0, z: RES_GATE.z });
  return road(NORTH_ROAD_ID, 'exit', pts, EXIT_HALF, false, 70);
}
/** From the north end of the A1 Nord to the gate of the residential district (2 lanes, 70 km/h). */
export const NORTH_ROAD: RoadDef = buildNorth();

export const ROADS: RoadDef[] = [ACCESS_ROAD, ROUNDABOUT_ROAD, ...SLIP_ROADS, ...REST_ROADS, EXIT_ROAD, NORTH_ROAD, ...UTURNS.flatMap((u) => [u.out, u.back])];

// --- Overpasses -------------------------------------------------------------------------------
/** Country roads crossing over the highway (not driven): where, how high over the road, their name. */
export const OVERPASSES: { s: number; clearance: number; name: string }[] = [
  { s: 2900, clearance: 6.2, name: 'Route des Vignes' },
  { s: 7350, clearance: 6.2, name: 'Chemin du Moulin' },
  { s: 12450, clearance: 6.2, name: 'Route de la Forêt' },
];
/**
 * The tunnel north of the interchange (from its south portal down to its north
 * one: the A1 Nord goes on beyond it). The central reservation starts at
 * MEDIAN_START_S: north of it the carriageways draw together into the road
 * on to the residential district.
 */
export const TUNNEL_PORTAL_S = 110;
export const TUNNEL_NORTH_S = -300;
export const MEDIAN_START_S = HW_START + 150;
/** The central reservation ends here: beyond, the two carriageways draw together into the road down to Les Érables. */
export const MEDIAN_END_S = HW_LENGTH - 150;

// ---------------------------------------------------------------------------------------------
// Ground
// ---------------------------------------------------------------------------------------------
const RCELL = 32;
const roadCells = new Map<number, number[]>();
/** [road index, segment index] pairs, flattened. */
const SEG: number[] = [];
ROADS.forEach((r, ri) => {
  const n = r.pts.length - 1;
  for (let i = 0; i < n; i++) {
    const a = r.pts[i], b = r.pts[i + 1];
    const id = SEG.length / 2;
    SEG.push(ri, i);
    const m = r.half + 1;
    const ix0 = Math.floor((Math.min(a.x, b.x) - m) / RCELL), ix1 = Math.floor((Math.max(a.x, b.x) + m) / RCELL);
    const iz0 = Math.floor((Math.min(a.z, b.z) - m) / RCELL), iz1 = Math.floor((Math.max(a.z, b.z) + m) / RCELL);
    for (let ix = ix0; ix <= ix1; ix++) for (let iz = iz0; iz <= iz1; iz++) {
      const k = cellKey(ix, iz);
      let list = roadCells.get(k);
      if (!list) roadCells.set(k, (list = []));
      list.push(id);
    }
  }
});

export interface RoadHit {
  road: RoadDef;
  /** Segment, how far along it (0 … 1), distance from the centre line (> 0: right of the points' order), height there. */
  i: number;
  t: number;
  lat: number;
  y: number;
  deck: boolean;
  /** Distance to the nearest point of the centre line. */
  d: number;
}

/** The roads (other than the highway itself) whose surface is under (x, z). */
export function roadsAt(x: number, z: number, out: RoadHit[] = [], margin = 0): RoadHit[] {
  out.length = 0;
  const list = roadCells.get(cellKey(Math.floor(x / RCELL), Math.floor(z / RCELL)));
  if (!list) return out;
  for (let k = 0; k < list.length; k++) {
    const ri = SEG[list[k] * 2], i = SEG[list[k] * 2 + 1];
    const r = ROADS[ri];
    const a = r.pts[i], b = r.pts[i + 1];
    const sx = b.x - a.x, sz = b.z - a.z;
    const len2 = sx * sx + sz * sz || 1e-9;
    const t = Math.max(0, Math.min(1, ((x - a.x) * sx + (z - a.z) * sz) / len2));
    const px = a.x + sx * t, pz = a.z + sz * t;
    const d = Math.hypot(x - px, z - pz);
    if (d > r.half + margin) continue;
    // (one hit per road: the nearest of its segments)
    const prev = out.find((h) => h.road === r);
    if (prev && prev.d <= d) continue;
    const lat = ((x - px) * -sz + (z - pz) * sx) / Math.sqrt(len2);
    const hit: RoadHit = { road: r, i, t, lat: lat || (d > 0 ? d : 0), y: a.y + (b.y - a.y) * t, deck: Boolean(r.deck && i >= r.deck[0] && i < r.deck[1]), d };
    if (prev) Object.assign(prev, hit);
    else out.push(hit);
  }
  return out;
}

const _hits: RoadHit[] = [];
const _proj = {} as HwProjection;

/**
 * Height of the ground at (x, z) outside the city: the road surface there
 * (the bridge deck when `y`, the rider's height, is up on it), else the
 * road's own height across the corridor. null: nowhere near the highway.
 */
export function outerGroundHeight(x: number, z: number, y?: number): number | null {
  const hits = roadsAt(x, z, _hits);
  let base: number | null = null;
  const p = hwProject(x, z, false, _proj);
  if (p) base = hwHeight(p.s);
  else if (!hits.length) return null;
  let best = base ?? 0;
  let deck: number | null = null, under = false;
  for (const h of hits) {
    if (h.deck) deck = h.y;
    else {
      if (h.y > best) best = h.y;
      under = true;
    }
  }
  // On the highway under the bridge: the deck only for someone already up there
  if (deck !== null && (y === undefined ? false : y >= deck - 1.6)) return deck;
  // (the deck's ends, past the abutments: nothing under them, unless a road passes there)
  if (deck !== null && !under && !(p && Math.abs(p.off) <= HW_FENCE)) return deck;
  return best;
}

/** On a paved surface outside the city (the highway, a slip road, the access road, a rest area's car park)? */
export function onOuterRoad(x: number, z: number): boolean {
  const p = hwProject(x, z, false, _proj);
  if (p) {
    const a = Math.abs(p.off);
    // (beyond its ends the highway is no longer there: the point must be square to the axis)
    if (a <= hwPavedHalf(p.s) && (a >= HW_MEDIAN_HALF || p.s > MEDIAN_END_S) && p.d - a < 0.5) return true;
    const r = restAreaAt(p.s, p.off);
    if (r) {
      const w = Math.abs(p.off);
      if (w >= REST.bayW0 - 0.2 && w <= REST.walk1 && Math.abs(p.s - r.s) <= REST.bayFrom + REST.bayCount * REST.bayWidth + 2) return true;
    }
  }
  return roadsAt(x, z, _hits).length > 0;
}

/** The rest area at (s, off), if that point is on its side and within its length. */
export function restAreaAt(s: number, off: number): RestArea | null {
  for (const r of REST_AREAS) if (Math.abs(s - r.s) <= REST.reach + 30 && Math.sign(off) === r.side) return r;
  return null;
}

/** How far out the fence is at s on a side (wider round the rest areas). */
export function hwFenceAt(s: number, side: 1 | -1): number {
  let w = Math.max(HW_FENCE, utFence(s, side));
  for (const r of REST_AREAS) {
    if (r.side !== side) continue;
    const a = Math.abs(s - r.s);
    if (a < REST.reach + 60) w = Math.max(w, HW_FENCE + (REST.fence - HW_FENCE) * (1 - smooth(REST.taper + 30, REST.reach + 40, a)));
  }
  return w;
}

/** Fenced ground round the interchange (from its centre): the slip roads, the roundabout. */
export const IC_ZONE = { west: 330, east: 395, north: 330, south: 330 };

/** Inside the fences of the highway (its corridor, the interchange, the access road, the way to Les Érables)? */
export function insideHighwayArea(x: number, z: number): boolean {
  const u = x - IC.x, v = z - IC.z;
  if (u >= -IC_ZONE.west && u <= IC_ZONE.east && v >= -IC_ZONE.north && v <= IC_ZONE.south) return true;
  if (x >= GATE_X - 14 && u < -IC_ZONE.west && Math.abs(v) <= ACCESS_HALF + 2) return true;
  const p = hwProject(x, z, false, _proj);
  if (p && Math.abs(p.off) <= hwFenceAt(p.s, p.off >= 0 ? 1 : -1) && (p.s < HW_LENGTH || p.d < 1) && (p.s > HW_START || p.d < 1)) return true;
  for (const h of roadsAt(x, z, _hits, 8)) if (h.road.kind === 'exit') return true;
  return false;
}

/** Distance (m) from a point inside the highway's fences to the nearest of them (the edge of where one can go). */
export function highwayEdgeDistance(x: number, z: number): number {
  const u = x - IC.x, v = z - IC.z;
  if (u >= -IC_ZONE.west && u <= IC_ZONE.east && v >= -IC_ZONE.north && v <= IC_ZONE.south) {
    return Math.min(u + IC_ZONE.west, IC_ZONE.east - u, v + IC_ZONE.north, IC_ZONE.south - v) + (Math.abs(u) < HW_FENCE || Math.abs(v) < ACCESS_HALF ? 40 : 0);
  }
  const p = hwProject(x, z, false, _proj);
  if (p && p.s < HW_LENGTH && p.s > HW_START) return hwFenceAt(p.s, p.off >= 0 ? 1 : -1) - Math.abs(p.off);
  for (const h of roadsAt(x, z, _hits, 8)) return h.road.half + 8 - Math.abs(h.lat);
  return 0;
}

/**
 * The slowest one may go (km/h) on the highway's carriageways: 110 in the
 * left lane, 6 in the right one; 0 elsewhere.
 */
export function outerMinSpeed(x: number, z: number): number {
  const p = hwProject(x, z, false, _proj);
  if (!p || Math.abs(p.off) > HW_EDGE_OUT || p.s > HW_LENGTH - 250 || p.s < HW_START + 250) return 0;
  return hwLaneAtOffset(p.off) === 'left' ? HW_FAST_MIN : HW_RIGHT_MIN;
}

/**
 * Speed limit (km/h) at a point outside the city, null when not on these
 * roads. `y`: the rider's height (on the bridge over the highway, or under it).
 */
export function outerSpeedLimit(x: number, z: number, y?: number): number | null {
  const hits = roadsAt(x, z, _hits, 1);
  const deck = hits.find((h) => h.deck);
  if (deck && y !== undefined && y >= deck.y - 1.6) return deck.road.limit;
  const p = hwProject(x, z, false, _proj);
  if (p && Math.abs(p.off) <= HW_HALF_WIDTH + 0.5 && p.s <= HW_LENGTH) {
    // (the carriageways draw together and slow down before the end)
    if (p.s > HW_LENGTH - 250) return 70;
    // (the right lane 110, the left lane 220)
    return hwLaneAtOffset(p.off) === 'left' ? HW_FAST_LIMIT : HW_LIMIT;
  }
  if (hits.length) return Math.min(...hits.map((h) => h.road.limit));
  if (p && restAreaAt(p.s, p.off) && Math.abs(p.off) > HW_RAIL) return 30;
  return null;
}

// ---------------------------------------------------------------------------------------------
// Countryside (seen, not ridden: beyond the fence)
// ---------------------------------------------------------------------------------------------
/** Value noise in [0, 1], smooth, the same everywhere for a given point. */
export function noise2(x: number, z: number): number {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const h = (a: number, b: number) => {
    const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453123;
    return s - Math.floor(s);
  };
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = h(ix, iz), b = h(ix + 1, iz), c = h(ix, iz + 1), d = h(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

/**
 * Height of the land at s, `off` metres across: the road's height within the
 * fence, rolling more and more away from it (hills beside the road), flat
 * round the interchange and the end.
 */
export function terrainHeight(s: number, off: number): number {
  const f = hwFrame(s, _f);
  const x = f.x + f.rx * off, z = f.z + f.rz * off;
  const side: 1 | -1 = off >= 0 ? 1 : -1;
  const edge = hwFenceAt(s, side) + 4;
  const far = smooth(edge, edge + 170, Math.abs(off));
  const calm = s < 0 ? smooth(700, 1700, -s) * (1 - smooth(HW_NORTH - 1500, HW_NORTH - 600, -s)) : smooth(900, 1900, s) * (1 - smooth(14500, 15300, s));
  const bumps = (noise2(x / 260, z / 260) - 0.42) * 26 + (noise2(x / 90 + 40, z / 90 - 17) - 0.5) * 7;
  return Math.max(-0.5, f.y + bumps * far * calm);
}

/** What grows at a point of the countryside: a forest, a meadow or a field (and which crop). */
export function landUse(x: number, z: number): 'forest' | 'meadow' | 'wheat' | 'rape' | 'ploughed' {
  const f = noise2(x / 340 + 11, z / 340 - 3);
  if (f > 0.56) return 'forest';
  if (f > 0.44) return 'meadow';
  // fields in big patches of 180 m, each with its crop
  const k = noise2(Math.floor(x / 180) * 7.3 + 0.5, Math.floor(z / 180) * 5.1 + 0.5);
  return k < 0.4 ? 'wheat' : k < 0.62 ? 'rape' : k < 0.8 ? 'ploughed' : 'meadow';
}

/** Along the guard rail (s, the carriageway of `side`): nothing there but the rail — no slip road, no rest area's lane, no U-turn. */
export function hwKerbFree(s: number, side: 1 | -1): boolean {
  if (Math.abs(s - HW_KM0) < 400 || REST_AREAS.some((r) => r.side === side && Math.abs(s - r.s) < REST.reach + 90)) return false;
  return !UTURNS.some((u) => {
    // (in the U-turn's own frame)
    const ls = UT.s + u.dir * (s - u.s);
    return side * u.dir > 0 ? ls > UT.s - 500 && ls < UT.s + 150 : ls > UT.s - 660 && ls < UT.s + 30;
  });
}
