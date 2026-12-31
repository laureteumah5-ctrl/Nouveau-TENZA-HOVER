// The lanes outside the city as a graph (pure, no three.js): the access road
// and the cloverleaf, the two carriageways of the A1, the rest areas, the way
// down to Les Érables and its streets. The GPS and the autopilot plan on it
// (RoutePlanner), the neighbourhood's cars drive it.
//
// A link is one lane between two nodes, as a fine polyline; nodes are the
// ends of lanes (a point, not a junction: a junction is made of turn links
// between the ends of the lanes that meet there). Links that follow one
// another are tangent, so a route is just its links put end to end.
// Highway links run along the right-hand lane; RoutePlanner draws them in
// the lane the rider prefers.
import {
  ACCESS_ROAD, ERABLES_GATE, EXIT_ROAD, GATE_X, HW_KM0, UT, UTURNS, HW_LANE_OFFSETS, HW_LENGTH, HW_START, NORTH_ROAD, RES_GATE, IC, REST, REST_AREAS, REST_ROADS, ROUNDABOUT, SLIP_ROADS,
  hwPoint, hwProject, hwTaper, type RestArea,
} from '../../data/highway';
import { RES, RES_EDGES, RES_JUNCTIONS, RES_ROUNDABOUT, RES_ROUNDABOUT_NAME, resStreetName } from '../../data/residential';
import { ERABLES, ER_EDGES, ER_JUNCTIONS, ER_ROUNDABOUT, erStreetName, type ErEdge, type ErJunction } from '../../data/erables';
import { LANE_OUTER_CENTER } from '../../data/world';
import { ER_ALL_EDGES, ER_ALL_JUNCTIONS } from '../../data/mountain';
import { YAOUNDE, insideYaounde } from '../../data/yaounde';
import { DAKAR, insideDakar } from '../../data/dakar';
import { Y_NET, Y_ONEWAY, Y_PAVED, type OpenCity } from '../../data/openCity';

export interface P { x: number; z: number }
export type NetKind = 'highway' | 'ramp' | 'rest' | 'lane' | 'turn' | 'uturn';
/** ut: the U-turn interchange at km 10 (off carriageway A, round its loop, onto B); res: the residential district; yde: the towns of open data, Yaoundé and Dakar (their lanes are made as they are needed). */
export type NetZone = 'ic' | 'highway' | 'rest' | 'exit' | 'erables' | 'mountain' | 'ut' | 'res' | 'yde';

export interface NetLink {
  id: number;
  from: number;
  to: number;
  pts: P[];
  cum: number[];
  len: number;
  kind: NetKind;
  zone: NetZone;
  /** Length plus what the manoeuvre costs (turns, the car park of a rest area). */
  cost: number;
  /** A stretch of carriageway: from s0 to s1 on side 1 (to Les Érables, +s) or -1 (to the city). */
  hw?: { s0: number; s1: number; side: 1 | -1 };
  /** A turn at a junction (shown by the GPS). */
  turn?: 'left' | 'right' | 'uturn';
  /** Leaves the road one is on (a slip road, a rest area): taken only when asked for. */
  exit?: boolean;
  /** The slip road most riders want (city → Les Érables, Les Érables → city): taken when just riding along. */
  main?: boolean;
  /** STOP sign at its start: the junction (world). */
  stop?: P;
  /** Road it is on (a street of Les Érables, a slip road's id, a rest area). */
  name?: string;
  /** Rest area it belongs to. */
  rest?: RestArea;
  /** Yaoundé, Dakar: the street (data/openCity.ts) it runs along, and its town. */
  street?: number;
  city?: OpenCity;
}

/** Lane of the access road and the exit road, right of their centre lines. */
export const ACCESS_LANE = LANE_OUTER_CENTER;
export const EXIT_LANE = 3;
/** Right-hand lane of a carriageway (m from the axis). */
export const HW_RIGHT = HW_LANE_OFFSETS[1];
export const HW_LEFT = HW_LANE_OFFSETS[0];

const dist = (a: P, b: P) => Math.hypot(a.x - b.x, a.z - b.z);
const smooth = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Offset of the lane `base` (signed) at s once the taper at either end is taken into account. */
export function hwLaneAt(s: number, base: number): number {
  const k = hwTaper(s);
  return base + (Math.sign(base) * EXIT_LANE - base) * k;
}

// ---------------------------------------------------------------------------------------------
// Geometry helpers
// ---------------------------------------------------------------------------------------------
function cubic(a: P, c1: P, c2: P, b: P, step = 1.5): P[] {
  const n = Math.max(6, Math.ceil((dist(a, c1) + dist(c1, c2) + dist(c2, b)) / step));
  const out: P[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    const w0 = u * u * u, w1 = 3 * u * u * t, w2 = 3 * u * t * t, w3 = t * t * t;
    out.push({ x: w0 * a.x + w1 * c1.x + w2 * c2.x + w3 * b.x, z: w0 * a.z + w1 * c1.z + w2 * c2.z + w3 * b.z });
  }
  return out;
}
/** A smooth curve from a (heading da) to b (heading db). */
function hermite(a: P, da: P, b: P, db: P, k = 0.38): P[] {
  const d = dist(a, b) * k;
  return cubic(a, { x: a.x + da.x * d, z: a.z + da.z * d }, { x: b.x - db.x * d, z: b.z - db.z * d }, b);
}
function line(a: P, b: P, step = 2): P[] {
  const n = Math.max(1, Math.ceil(dist(a, b) / step));
  const out: P[] = [];
  for (let i = 0; i <= n; i++) out.push({ x: a.x + (b.x - a.x) * (i / n), z: a.z + (b.z - a.z) * (i / n) });
  return out;
}
/** Along the highway from s0 to s1 (either way), the offset eased from off0 to off1. */
function hwRun(s0: number, s1: number, off0: number, off1: number, step = 3): P[] {
  const n = Math.max(1, Math.ceil(Math.abs(s1 - s0) / step));
  const out: P[] = [];
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    out.push(hwPoint(s0 + (s1 - s0) * u, off0 + (off1 - off0) * (1 - Math.cos(Math.PI * u)) / 2));
  }
  return out;
}
/** A polyline moved `off` metres to the right of its direction (off(i): per point). */
function offsetLine(pts: P[], off: number | ((i: number) => number)): P[] {
  return pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    const l = dist(a, b) || 1;
    const o = typeof off === 'number' ? off : off(i);
    return { x: p.x - ((b.z - a.z) / l) * o, z: p.z + ((b.x - a.x) / l) * o };
  });
}
/** Cuts `d0` metres off the start and `d1` off the end of a polyline. */
function trim(pts: P[], d0: number, d1: number): P[] {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + dist(pts[i - 1], pts[i]));
  const L = cum[cum.length - 1];
  const at = (d: number): P => {
    let i = 1;
    while (i < pts.length - 1 && cum[i] < d) i++;
    const t = (d - cum[i - 1]) / (cum[i] - cum[i - 1] || 1);
    return { x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * t, z: pts[i - 1].z + (pts[i].z - pts[i - 1].z) * t };
  };
  const out = [at(d0)];
  for (let i = 0; i < pts.length; i++) if (cum[i] > d0 + 0.3 && cum[i] < L - d1 - 0.3) out.push(pts[i]);
  out.push(at(L - d1));
  return out;
}
/** A polyline with a point every `step` metres at most. */
function dense(pts: P[], step = 2.5): P[] {
  const out: P[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const seg = line(pts[i - 1], pts[i], step);
    for (let j = 1; j < seg.length; j++) out.push(seg[j]);
  }
  return out;
}
function join(...parts: P[][]): P[] {
  const out: P[] = [];
  for (const part of parts) for (const p of part) if (!out.length || dist(out[out.length - 1], p) > 0.2) out.push(p);
  return out;
}

// ---------------------------------------------------------------------------------------------
// The graph
// ---------------------------------------------------------------------------------------------
export const NET_NODES: P[] = [];
export const NET_LINKS: NetLink[] = [];
const nodeNames = new Map<string, number>();
const outOf: number[][] = [];

function node(name: string, p: P): number {
  const had = nodeNames.get(name);
  if (had !== undefined) return had;
  const id = NET_NODES.length;
  NET_NODES.push({ x: p.x, z: p.z });
  nodeNames.set(name, id);
  outOf.push([]);
  return id;
}
/** Node by its name ('A:500', 'GATE_OUT', 'REST:AIRE-5A' …), -1 when there is none. */
export const netNode = (name: string): number => nodeNames.get(name) ?? -1;
/** Links leaving a node. */
export const linksFrom = (n: number): NetLink[] => {
  const y = yNodes.get(n);
  if (y) yJunction(y.c, y.j);
  return outOf[n].map((i) => NET_LINKS[i]);
};

function link(from: number, to: number, raw: P[], kind: NetKind, zone: NetZone, extra: Partial<NetLink> = {}): NetLink {
  // (the ends are the nodes themselves, exactly: links join without a gap)
  const pts = raw.slice();
  pts[0] = NET_NODES[from];
  pts[pts.length - 1] = NET_NODES[to];
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + dist(pts[i - 1], pts[i]));
  const len = cum[cum.length - 1];
  const l: NetLink = { id: NET_LINKS.length, from, to, pts, cum, len, kind, zone, cost: len, ...extra };
  l.cost = len + (extra.cost ?? 0);
  NET_LINKS.push(l);
  outOf[from].push(l.id);
  return l;
}

// --- The carriageways' nodes (collected first, linked once every slip road is known) ---------
const hwStops: Record<string, Set<number>> = { A: new Set(), B: new Set() };
const sideName = (side: 1 | -1) => (side > 0 ? 'A' : 'B');
function hwNode(side: 1 | -1, s: number): number {
  const r = Math.round(s * 10) / 10;
  hwStops[sideName(side)].add(r);
  return node(`${sideName(side)}:${r}`, hwPoint(r, hwLaneAt(r, side * HW_RIGHT)));
}

// --- The access road --------------------------------------------------------------------------
const accStops: Record<string, Set<number>> = { E: new Set(), W: new Set() };
function accNode(dir: 1 | -1, x: number): number {
  const r = Math.round(x * 10) / 10;
  accStops[dir > 0 ? 'E' : 'W'].add(r);
  return node(`X${dir > 0 ? 'E' : 'W'}:${r}`, { x: r, z: IC.z + dir * ACCESS_LANE });
}
/** Where the city hands over: leaving it (eastbound lane) and entering it (westbound lane, 8 m outside the junction box). */
export const GATE_OUT: P = { x: GATE_X, z: IC.z + ACCESS_LANE };
export const GATE_IN: P = { x: GATE_X + 8, z: IC.z - ACCESS_LANE };
const ROUNDABOUT_BOX = 40;
/** The slip roads of the main routes: from the city onto the carriageway to Les Érables, and off the other one to the city. */
export const MAIN_UP = 'IC-DIRECT-SW';
export const MAIN_DOWN = 'IC-LOOP-NE';

function build() {
  const gateOut = node('GATE_OUT', GATE_OUT), gateIn = node('GATE_IN', GATE_IN);
  accStops.E.add(GATE_OUT.x);
  accStops.W.add(GATE_IN.x);
  nodeNames.set(`XE:${GATE_OUT.x}`, gateOut);
  nodeNames.set(`XW:${GATE_IN.x}`, gateIn);

  // --- Slip roads of the cloverleaf: from a lane of one road to a lane of the other ------------
  for (const sr of SLIP_ROADS) {
    const mid = sr.pts.map((p) => ({ x: p.x, z: p.z }));
    const p0 = mid[0], p1 = mid[mid.length - 1];
    let lead: P[], tail: P[], from: number, to: number;
    if (sr.from === 'h') {
      const pr = hwProject(p0.x, p0.z, true)!;
      const side: 1 | -1 = pr.off > 0 ? 1 : -1;
      const len = sr.kind === 'loop' ? Math.abs(pr.s - HW_KM0) : 80;
      const sN = pr.s - side * len;
      from = hwNode(side, sN);
      lead = hwRun(sN, pr.s, side * HW_RIGHT, pr.off);
    } else {
      const dir: 1 | -1 = p0.z > IC.z ? 1 : -1;
      const xN = p0.x - dir * 30;
      from = accNode(dir, xN);
      lead = line({ x: xN, z: IC.z + dir * ACCESS_LANE }, p0).map((p, i, a) => {
        const u = i / (a.length - 1);
        return { x: p.x, z: IC.z + dir * ACCESS_LANE + (p0.z - IC.z - dir * ACCESS_LANE) * (1 - Math.cos(Math.PI * u)) / 2 };
      });
    }
    if (sr.to === 'h') {
      const pr = hwProject(p1.x, p1.z, true)!;
      const side: 1 | -1 = pr.off > 0 ? 1 : -1;
      const len = sr.kind === 'loop' ? Math.abs(pr.s - HW_KM0) : 110;
      const sN = pr.s + side * len;
      to = hwNode(side, sN);
      tail = hwRun(pr.s, sN, pr.off, side * HW_RIGHT);
    } else {
      const dir: 1 | -1 = p1.z > IC.z ? 1 : -1;
      const xN = p1.x + dir * 30;
      to = accNode(dir, xN);
      tail = line(p1, { x: xN, z: IC.z + dir * ACCESS_LANE }).map((p, i, a) => {
        const u = i / (a.length - 1);
        return { x: p.x, z: p1.z + (IC.z + dir * ACCESS_LANE - p1.z) * (1 - Math.cos(Math.PI * u)) / 2 };
      });
    }
    link(from, to, join(lead, mid, tail), 'ramp', 'ic', { name: sr.id, exit: true, main: sr.id === MAIN_UP || sr.id === MAIN_DOWN });
  }

  // --- The roundabout at the east end of the access road: round it and back ------------------
  {
    const xN = ROUNDABOUT.x - ROUNDABOUT_BOX;
    const a = accNode(1, xN), b = accNode(-1, xN);
    link(a, b, roundaboutPath(ROUNDABOUT, ROUNDABOUT.r, { x: -1, z: 0 }, ACCESS_LANE, { x: -1, z: 0 }, ACCESS_LANE, ROUNDABOUT_BOX), 'ramp', 'ic', { name: 'ROUNDABOUT', turn: 'uturn', cost: 30 });
  }

  // --- The access road's two lanes ---------------------------------------------------------------
  for (const [key, dir] of [['E', 1], ['W', -1]] as const) {
    const xs = [...accStops[key]].sort((p, q) => (p - q) * dir);
    for (let i = 0; i + 1 < xs.length; i++) {
      const a = netNode(`X${key}:${xs[i]}`), b = netNode(`X${key}:${xs[i + 1]}`);
      link(a, b, line(NET_NODES[a], NET_NODES[b]), 'ramp', 'ic', { name: ACCESS_ROAD.id });
    }
  }

  // --- Rest areas: off the right-hand lane, through the car park, back on ----------------------
  REST_AREAS.forEach((r, k) => {
    const side = r.side;
    const road = REST_ROADS[k].pts.map((p) => ({ x: p.x, z: p.z }));
    const iAt = (t: number) => Math.round((t + REST.reach) / 4);
    const sIn = r.s - side * REST.reach, sOut = r.s + side * REST.reach;
    const nIn = hwNode(side, sIn - side * 60), nOut = hwNode(side, sOut + side * 80);
    const m0 = node(`REST:${r.id}:in`, road[iAt(-110)]), m1 = node(`REST:${r.id}`, road[iAt(0)]), m2 = node(`REST:${r.id}:out`, road[iAt(110)]);
    const tag = { name: r.name, rest: r };
    link(nIn, m0, join(hwRun(sIn - side * 60, sIn, side * HW_RIGHT, side * REST.laneW), dense(road.slice(0, iAt(-110) + 1))), 'ramp', 'rest', { ...tag, exit: true });
    link(m0, m1, dense(road.slice(iAt(-110), iAt(0) + 1)), 'rest', 'rest', { ...tag, cost: 40 });
    link(m1, m2, dense(road.slice(iAt(0), iAt(110) + 1)), 'rest', 'rest', tag);
    link(m2, nOut, join(dense(road.slice(iAt(110))), hwRun(sOut, sOut + side * 80, side * REST.laneW, side * HW_RIGHT)), 'ramp', 'rest', tag);
  });

  // --- The U-turn interchanges at km 10 (one each way): off one carriageway on its left lane, the loop on the right one, back to the left one onto the other ---
  for (const u of UTURNS) {
    const path = dense(u.path.pts.map((p) => ({ x: p.x, z: p.z })), 2.5);
    const cum = [0];
    for (let i = 1; i < path.length; i++) cum.push(cum[i - 1] + dist(path[i - 1], path[i]));
    const L = cum[cum.length - 1];
    const mid = offsetLine(path, (i) => -UT.lane + 2 * UT.lane * smooth(20, 220, cum[i]) - 2 * UT.lane * smooth(L - 300, L - 120, cum[i]));
    const sA = hwProject(path[0].x, path[0].z, true)!.s, sB = hwProject(path[path.length - 1].x, path[path.length - 1].z, true)!.s;
    const w = (UT.w0 - UT.lane) * u.dir, d = u.dir, R = HW_RIGHT * d;
    const a = hwNode(d, sA - 90 * d), b = hwNode(-d as 1 | -1, sB - 80 * d);
    link(a, b, join(hwRun(sA - 90 * d, sA, R, w), mid, hwRun(sB, sB - 80 * d, -w, -R)), 'ramp', 'ut', { name: u.id, exit: true });
  }

  // --- The end: the carriageways become the road down to Les Érables ----------------------------
  const centre = EXIT_ROAD.pts.map((p) => ({ x: p.x, z: p.z }));
  const exitLen = EXIT_ROAD.cum[EXIT_ROAD.cum.length - 1];
  const G = ER_JUNCTIONS.find((j) => j.kind === 'gate')!;
  const avenueLane = ER_EDGES.find((e) => e.a === G.id)!.lane;
  // (the lane moves from the exit road's to the avenue's over the last 40 m)
  const laneAt = (i: number) => EXIT_LANE + (avenueLane - EXIT_LANE) * smooth(exitLen - 40, exitLen, EXIT_ROAD.cum[i]);
  const endA = hwNode(1, HW_LENGTH), endB = hwNode(-1, HW_LENGTH);
  const gIn = node(`ER:G:in`, { x: ERABLES_GATE.x - avenueLane, z: ERABLES_GATE.z });
  const gOut = node(`ER:G:out`, { x: ERABLES_GATE.x + avenueLane, z: ERABLES_GATE.z });
  link(endA, gIn, dense(offsetLine(centre, laneAt)), 'ramp', 'exit', { name: EXIT_ROAD.id });
  link(gOut, endB, dense(offsetLine(centre, (i) => -laneAt(i)).reverse()), 'ramp', 'exit', { name: EXIT_ROAD.id });

  // --- The north end: the carriageways become the road on to the residential district -----------
  const nCentre = NORTH_ROAD.pts.map((p) => ({ x: p.x, z: p.z }));
  const nLen = NORTH_ROAD.cum[NORTH_ROAD.cum.length - 1];
  const boulevardLane = RES_EDGES.find((e) => e.a === 'QG')!.lane;
  const nLaneAt = (i: number) => EXIT_LANE + (boulevardLane - EXIT_LANE) * smooth(nLen - 40, nLen, NORTH_ROAD.cum[i]);
  const nB = hwNode(-1, HW_START), nA = hwNode(1, HW_START);
  // (heading north through the gate: the way in is east of the middle)
  const qIn = node('RES:G:in', { x: RES_GATE.x + boulevardLane, z: RES_GATE.z });
  const qOut = node('RES:G:out', { x: RES_GATE.x - boulevardLane, z: RES_GATE.z });
  link(nB, qIn, dense(offsetLine(nCentre, nLaneAt)), 'ramp', 'exit', { name: NORTH_ROAD.id });
  link(qOut, nA, dense(offsetLine(nCentre, (i) => -nLaneAt(i)).reverse()), 'ramp', 'exit', { name: NORTH_ROAD.id });

  // --- The carriageways ---------------------------------------------------------------------------
  for (const side of [1, -1] as const) {
    const key = sideName(side);
    const ss = [...hwStops[key]].sort((p, q) => (p - q) * side);
    for (let i = 0; i + 1 < ss.length; i++) {
      const a = netNode(`${key}:${ss[i]}`), b = netNode(`${key}:${ss[i + 1]}`);
      const n = Math.max(1, Math.ceil(Math.abs(ss[i + 1] - ss[i]) / 3));
      const pts: P[] = [];
      for (let j = 0; j <= n; j++) {
        const s = ss[i] + ((ss[i + 1] - ss[i]) * j) / n;
        pts.push(hwPoint(s, hwLaneAt(s, side * HW_RIGHT)));
      }
      link(a, b, pts, 'highway', 'highway', { hw: { s0: ss[i], s1: ss[i + 1], side } });
    }
  }

  // --- Les Érables (and the mountain road, one more of its streets), the residential district ----
  streets({
    prefix: 'ER', origin: ERABLES, edges: ER_ALL_EDGES, junctions: ER_ALL_JUNCTIONS, gIn, gOut,
    zoneOf: (e) => (e.street === 'montagne' ? 'mountain' : 'erables'), turnZone: 'erables', nameOf: erStreetName, roundabout: 'Rond-point des Érables', ringR: ER_ROUNDABOUT.r,
  });
  streets({ prefix: 'RES', origin: RES, edges: RES_EDGES, junctions: RES_JUNCTIONS, gIn: qIn, gOut: qOut, zoneOf: () => 'res', turnZone: 'res', nameOf: resStreetName, roundabout: RES_ROUNDABOUT_NAME, ringR: RES_ROUNDABOUT.r });
}

/** The streets of a neighbourhood: a lane each way along every stretch, turns at every junction (local frames moved to `origin`). */
function streets(o: {
  prefix: string; origin: P; edges: ErEdge[]; junctions: ErJunction[]; gIn: number; gOut: number;
  zoneOf: (e: ErEdge) => NetZone; turnZone: NetZone; nameOf: (street: string) => string; roundabout: string; ringR: number;
}) {
  const W = (p: P): P => ({ x: p.x + o.origin.x, z: p.z + o.origin.z });
  const jn = new Map<string, ErJunction>(o.junctions.map((j) => [j.id, j]));
  /** Lane ends of an edge: [start a→b, end a→b, start b→a, end b→a] node ids. */
  const ends = new Map<string, { ab: [number, number]; ba: [number, number] }>();
  const { zoneOf, nameOf } = o;
  for (const e of o.edges) {
    const A = jn.get(e.a)!, B = jn.get(e.b)!;
    const c = trim(dense(e.pts.map(W), 2.5), A.box, B.box);
    const fwd = offsetLine(c, e.lane), back = offsetLine(c, -e.lane).reverse();
    const name = nameOf(e.street);
    const ab: [number, number] = [A.kind === 'gate' ? o.gIn : node(`${o.prefix}:${e.id}:ab0`, fwd[0]), node(`${o.prefix}:${e.id}:ab1`, fwd[fwd.length - 1])];
    const ba: [number, number] = [node(`${o.prefix}:${e.id}:ba0`, back[0]), A.kind === 'gate' ? o.gOut : node(`${o.prefix}:${e.id}:ba1`, back[back.length - 1])];
    link(ab[0], ab[1], fwd, 'lane', zoneOf(e), { name });
    link(ba[0], ba[1], back, 'lane', zoneOf(e), { name });
    ends.set(e.id, { ab, ba });
  }
  for (const j of o.junctions) {
    if (j.kind === 'gate') continue;
    const c = W(j);
    // Arms: each edge at this junction, the way out along it, its lanes' ends here
    const arms = o.edges.filter((e) => e.a === j.id || e.b === j.id).map((e) => {
      const atA = e.a === j.id;
      const q = W(atA ? e.pts[1] : e.pts[e.pts.length - 2]);
      const l = dist(c, q) || 1;
      const en = ends.get(e.id)!;
      return {
        e, d: { x: (q.x - c.x) / l, z: (q.z - c.z) / l },
        arrive: atA ? en.ba[1] : en.ab[1], leave: atA ? en.ab[0] : en.ba[0], stop: atA ? e.stopA : e.stopB,
      };
    });
    for (const a of arms) {
      for (const b of arms) {
        const p0 = NET_NODES[a.arrive], p1 = NET_NODES[b.leave];
        const hin = { x: -a.d.x, z: -a.d.z };
        const cross = -hin.z * b.d.x + hin.x * b.d.z; // > 0: b is to the right of the way in
        const straight = hin.x * b.d.x + hin.z * b.d.z > 0.9;
        const stop = a.stop ? c : undefined;
        if (j.kind === 'bulb') {
          link(a.arrive, b.leave, bulbPath(c, hin, a.e.lane, j.box), 'uturn', zoneOf(a.e), { turn: 'uturn', cost: 25, name: nameOf(a.e.street) });
          continue;
        }
        if (j.kind === 'roundabout') {
          const turn = a === b ? 'uturn' : straight ? undefined : cross > 0 ? 'right' : 'left';
          link(a.arrive, b.leave, roundaboutPath(c, o.ringR, a.d, a.e.lane, b.d, b.e.lane, j.box), 'turn', o.turnZone, {
            turn, cost: a === b ? 40 : 4, name: o.roundabout,
          });
          continue;
        }
        if (a === b) continue;
        if (straight) {
          link(a.arrive, b.leave, line(p0, p1), 'turn', o.turnZone, { stop, name: nameOf(b.e.street) });
          continue;
        }
        // the corner: where the two lanes' lines meet
        const den = hin.x * b.d.z - hin.z * b.d.x;
        const t = Math.abs(den) > 1e-3 ? ((p1.x - p0.x) * b.d.z - (p1.z - p0.z) * b.d.x) / den : dist(p0, p1) / 2;
        const k = { x: p0.x + hin.x * t, z: p0.z + hin.z * t };
        const n = Math.max(6, Math.ceil((dist(p0, k) + dist(k, p1)) / 1.2));
        const pts: P[] = [];
        for (let i = 0; i <= n; i++) {
          const u = i / n, v = 1 - u;
          pts.push({ x: v * v * p0.x + 2 * v * u * k.x + u * u * p1.x, z: v * v * p0.z + 2 * v * u * k.z + u * u * p1.z });
        }
        link(a.arrive, b.leave, pts, 'turn', o.turnZone, { turn: cross > 0 ? 'right' : 'left', cost: cross > 0 ? 3 : 7, stop, name: nameOf(b.e.street) });
      }
    }
  }
}

/**
 * Through a roundabout of centre c: in by the arm leaving along `din` (lane
 * `lin` right of the way in), round the ring of radius r with the island on
 * the left, out by the arm along `dout`. The lanes end `box` from the centre.
 */
function roundaboutPath(c: P, r: number, din: P, lin: number, dout: P, lout: number, box: number): P[] {
  const hin = { x: -din.x, z: -din.z };
  const p0 = { x: c.x + din.x * box - hin.z * lin, z: c.z + din.z * box + hin.x * lin };
  const p1 = { x: c.x + dout.x * box - dout.z * lout, z: c.z + dout.z * box + dout.x * lout };
  // angle a: the point (cos a, -sin a) of the ring; it is driven with a growing
  const DELTA = 0.62;
  const a0 = Math.atan2(-din.z, din.x) + DELTA;
  let a1 = Math.atan2(-dout.z, dout.x) - DELTA;
  while (a1 < a0 + 0.2) a1 += Math.PI * 2;
  const at = (a: number): P => ({ x: c.x + Math.cos(a) * r, z: c.z - Math.sin(a) * r });
  const dir = (a: number): P => ({ x: -Math.sin(a), z: -Math.cos(a) });
  const arc: P[] = [];
  const n = Math.max(2, Math.ceil(((a1 - a0) * r) / 1.5));
  for (let i = 0; i <= n; i++) arc.push(at(a0 + ((a1 - a0) * i) / n));
  return join(hermite(p0, hin, arc[0], dir(a0), 0.42), arc, hermite(arc[arc.length - 1], dir(a1), p1, dout, 0.42));
}

/** Round the turning circle at the end of a cul-de-sac: in on the right, round to the left, back out. */
function bulbPath(c: P, hin: P, lane: number, box: number): P[] {
  const R = 5.6;
  const left = { x: hin.z, z: -hin.x };
  const P0 = { x: c.x - hin.x * box - left.x * lane, z: c.z - hin.z * box - left.z * lane };
  const P1 = { x: c.x - hin.x * box + left.x * lane, z: c.z - hin.z * box + left.z * lane };
  const arc: P[] = [];
  for (let i = 0; i <= 14; i++) {
    const t = -Math.PI / 2 + (i / 14) * Math.PI;
    arc.push({ x: c.x + hin.x * R * Math.cos(t) + left.x * R * Math.sin(t), z: c.z + hin.z * R * Math.cos(t) + left.z * R * Math.sin(t) });
  }
  const back = { x: -hin.x, z: -hin.z };
  return join(hermite(P0, hin, arc[0], hin, 0.45), arc, hermite(arc[arc.length - 1], back, P1, back, 0.45));
}

build();

// ---------------------------------------------------------------------------------------------
// Looking a place up
// ---------------------------------------------------------------------------------------------
const CELL = 40;
const grid = new Map<number, number[]>();
const key = (ix: number, iz: number) => (ix + 2048) * 4096 + (iz + 2048);
/** [link, segment] pairs, flattened. */
const SEGS: number[] = [];
function indexLink(l: NetLink) {
  for (let i = 0; i + 1 < l.pts.length; i++) {
    const a = l.pts[i], b = l.pts[i + 1];
    const id = SEGS.length / 2;
    SEGS.push(l.id, i);
    const ix0 = Math.floor(Math.min(a.x, b.x) / CELL), ix1 = Math.floor(Math.max(a.x, b.x) / CELL);
    const iz0 = Math.floor(Math.min(a.z, b.z) / CELL), iz1 = Math.floor(Math.max(a.z, b.z) / CELL);
    for (let ix = ix0; ix <= ix1; ix++) for (let iz = iz0; iz <= iz1; iz++) {
      const k = key(ix, iz);
      let list = grid.get(k);
      if (!list) grid.set(k, (list = []));
      list.push(id);
    }
  }
}
for (const l of NET_LINKS) indexLink(l);

// ---------------------------------------------------------------------------------------------
// Yaoundé (37,000 streets) and Dakar (59,000): the way is found on the streets themselves (yRoute);
// lanes and turns (the links everybody drives on) are made only where someone looks for them or drives.
// ---------------------------------------------------------------------------------------------
/** Ends of lanes: the town, the street, the way along it (0: a → b), its start or its end, the junction there. */
const yNodes = new Map<number, { c: OpenCity; e: number; dir: 0 | 1; end: 0 | 1; j: number }>();
const TOWNS: { c: OpenCity; tag: string; inside: (x: number, z: number, m?: number) => boolean; lanes: Map<number, NetLink>; done: Set<number> }[] = [
  { c: YAOUNDE, tag: 'Y', inside: insideYaounde, lanes: new Map(), done: new Set() },
  { c: DAKAR, tag: 'D', inside: insideDakar, lanes: new Map(), done: new Set() },
];
const townOf = (c: OpenCity) => TOWNS.find((t) => t.c === c)!;
/** How far from the middle of a junction the lanes of street e end. */
function yBox(c: OpenCity, j: number, e: number): number {
  const st = c.streets()!, n = st.armFrom[j + 1] - st.armFrom[j];
  if (n === 1) return Math.min(4.5, st.len[e] * 0.4);
  let w = 0;
  for (let i = st.armFrom[j]; i < st.armFrom[j + 1]; i++) if (st.arm[i] !== e) w = Math.max(w, st.half[st.arm[i]]);
  return Math.min(n === 2 ? 1.5 : w + 2, st.len[e] * 0.42);
}
/** The lane along street e (null: that way is not open). */
function yLane(c: OpenCity, e: number, dir: 0 | 1): NetLink | null {
  const st = c.streets()!, T = townOf(c);
  if (!(st.fl[e] & Y_NET) || (dir && st.fl[e] & Y_ONEWAY)) return null;
  const had = T.lanes.get(e * 2 + dir);
  if (had) return had;
  const pts: P[] = [];
  for (let i = st.from[e]; i < st.from[e + 1]; i++) pts.push({ x: st.px[i], z: st.pz[i] });
  if (dir) pts.reverse();
  const A = dir ? st.b[e] : st.a[e], B = dir ? st.a[e] : st.b[e];
  // (a one-way street: down its middle; the wide ones keep right)
  const off = st.fl[e] & Y_ONEWAY ? (st.half[e] > 3.6 ? 0.9 : 0) : Math.min(2.4, st.half[e] * 0.5);
  const line = offsetLine(trim(dense(pts, 3), yBox(c, A, e), yBox(c, B, e)), off);
  const n0 = node(`${T.tag}:${e}:${dir}:0`, line[0]), n1 = node(`${T.tag}:${e}:${dir}:1`, line[line.length - 1]);
  yNodes.set(n0, { c, e, dir, end: 0, j: A });
  yNodes.set(n1, { c, e, dir, end: 1, j: B });
  const l = link(n0, n1, line, 'lane', 'yde', { name: c.streetName(e) || undefined, street: e, city: c });
  T.lanes.set(e * 2 + dir, l);
  indexLink(l);
  return l;
}
/** The lanes and the turns of a junction, once. */
function yJunction(c: OpenCity, j: number) {
  const T = townOf(c);
  if (T.done.has(j)) return;
  T.done.add(j);
  const st = c.streets()!;
  const mid = { x: st.jx[j], z: st.jz[j] };
  const arms: { e: number; k: number; arrive: NetLink | null; leave: NetLink | null }[] = [];
  for (let i = st.armFrom[j]; i < st.armFrom[j + 1]; i++) {
    const e = st.arm[i];
    if (!(st.fl[e] & Y_NET)) continue;
    const atA = st.a[e] === j;
    arms.push({ e, k: st.k[e], arrive: yLane(c, e, atA ? 1 : 0), leave: yLane(c, e, atA ? 0 : 1) });
  }
  const top = Math.min(...arms.map((a) => a.k));
  for (const a of arms) {
    if (!a.arrive) continue;
    const e0 = linkPoint(a.arrive, a.arrive.len), hin = { x: e0.dx, z: e0.dz }, p0 = NET_NODES[a.arrive.to];
    let ways = 0;
    // (out of a lane of the quarters onto a main street: STOP)
    const stop = arms.length > 2 && a.k >= 5 && top <= 4 ? mid : undefined;
    for (const b of arms) {
      if (b === a || !b.leave) continue;
      const s = linkPoint(b.leave, 0), hout = { x: s.dx, z: s.dz }, p1 = NET_NODES[b.leave.from];
      const cross = -hin.z * hout.x + hin.x * hout.z, dot = hin.x * hout.x + hin.z * hout.z;
      const straight = dot > 0.8;
      const l = link(a.arrive.to, b.leave.from, straight ? hermite(p0, hin, p1, hout, 0.33) : hermite(p0, hin, p1, hout, dot < -0.4 ? 0.7 : 0.45), 'turn', 'yde', {
        ...(straight ? {} : { turn: cross > 0 ? 'right' as const : 'left' as const, cost: cross > 0 ? 3 : 7 }), stop, name: c.streetName(b.e) || undefined, street: b.e, city: c,
      });
      indexLink(l);
      ways++;
    }
    if (!ways && a.leave) {
      // the end of the street: round on the spot
      const s = linkPoint(a.leave, 0), p1 = NET_NODES[a.leave.from];
      const w = dist(p0, p1) / 2 + 1.6;
      indexLink(link(a.arrive.to, a.leave.from, cubic(p0, { x: p0.x + hin.x * w * 1.9 - hin.z * 1.2, z: p0.z + hin.z * w * 1.9 + hin.x * 1.2 }, { x: p1.x - s.dx * w * 1.9 + s.dz * -1.2, z: p1.z - s.dz * w * 1.9 + s.dx * 1.2 }, p1, 1), 'uturn', 'yde', { turn: 'uturn', cost: 25, name: c.streetName(a.e) || undefined, street: a.e, city: c }));
    }
  }
}
/** Makes the lanes round a point of a town: as far as the nearest open street, and a little more. */
function yAround(x: number, z: number, reach: number) {
  const T = TOWNS.find((t) => t.inside(x, z, reach));
  if (!T || !T.c.streets()) return;
  const c = T.c, st = c.streets()!;
  const near = c.nearestStreet(x, z, reach + 6, true);
  if (!near) return;
  const r = Math.min(reach, Math.max(40, near.d + 20));
  for (const e of c.streetsNear(x, z, r)) {
    if (!(st.fl[e] & Y_NET)) continue;
    let close = false;
    for (let i = st.from[e]; !close && i + 1 < st.from[e + 1]; i++) {
      const ax = st.px[i], az = st.pz[i], sx = st.px[i + 1] - ax, sz = st.pz[i + 1] - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * sx + (z - az) * sz) / (sx * sx + sz * sz || 1e-6)));
      close = Math.hypot(x - ax - sx * t, z - az - sz * t) < r + 6;
    }
    if (!close) continue;
    yJunction(c, st.a[e]);
    yJunction(c, st.b[e]);
  }
}
/** The lane of a street, either way (made if need be); null when it is not open to cars. */
export function yaoundeLane(e: number, dir: 0 | 1, c: OpenCity = YAOUNDE): NetLink | null {
  if (!c.streets()) return null;
  return yLane(c, e, dir);
}

/** Metres count more on the small streets: a driver takes the main ones. */
const Y_WEIGHT = [0.85, 0.9, 1, 1.05, 1.12, 1.5, 1.9, 9];
function yRoute(from: number, to: number): NetRoute | null {
  const F = yNodes.get(from)!, T = yNodes.get(to)!, c = F.c;
  if (T.c !== c) return null;
  const st = c.streets()!;
  // (streets with their way along: e * 2 + dir)
  const goal = T.e * 2 + T.dir;
  const G = { x: NET_NODES[to].x, z: NET_NODES[to].z };
  const best = new Float32Array(st.count * 2).fill(Infinity), prev = new Int32Array(st.count * 2).fill(-1), done = new Uint8Array(st.count * 2);
  const heap: number[] = [], pri: number[] = [];
  const push = (v: number, p: number) => {
    let i = heap.length;
    heap.push(v);
    pri.push(p);
    while (i) {
      const u = (i - 1) >> 1;
      if (pri[u] <= p) break;
      heap[i] = heap[u];
      pri[i] = pri[u];
      i = u;
    }
    heap[i] = v;
    pri[i] = p;
  };
  const pop = () => {
    const v = heap[0], lv = heap.pop()!, lp = pri.pop()!;
    if (heap.length) {
      let i = 0;
      for (;;) {
        let c = i * 2 + 1;
        if (c >= heap.length) break;
        if (c + 1 < heap.length && pri[c + 1] < pri[c]) c++;
        if (pri[c] >= lp) break;
        heap[i] = heap[c];
        pri[i] = pri[c];
        i = c;
      }
      heap[i] = lv;
      pri[i] = lp;
    }
    return v;
  };
  const weigh = (e: number) => st.len[e] * (Y_WEIGHT[st.k[e]] + (st.fl[e] & Y_PAVED ? 0 : 0.35));
  const START = -2;
  const relax = (d: number, cost: number, by: number) => {
    if (cost >= best[d]) return;
    best[d] = cost;
    prev[d] = by;
    // (the end of the street driven: as the crow flies from there)
    const e = d >> 1, j = d & 1 ? st.a[e] : st.b[e];
    push(d, cost + 0.84 * Math.hypot(st.jx[j] - G.x, st.jz[j] - G.z));
  };
  const leave = (d: number, base: number, by: number) => {
    const e = d >> 1, j = d & 1 ? st.a[e] : st.b[e];
    let any = false;
    for (let i = st.armFrom[j]; i < st.armFrom[j + 1]; i++) {
      const f = st.arm[i];
      if (f === e || !(st.fl[f] & Y_NET)) continue;
      const dir = st.a[f] === j ? 0 : 1;
      if (dir && st.fl[f] & Y_ONEWAY) continue;
      any = true;
      relax(f * 2 + dir, base + weigh(f) + 6, by);
    }
    if (!any && !(st.fl[e] & Y_ONEWAY)) relax(d ^ 1, base + weigh(e) + 40, by);
  };
  const first = F.e * 2 + F.dir;
  if (F.end === 0) relax(first, weigh(F.e), START);
  else leave(first, 0, START);
  while (heap.length) {
    const d = pop();
    if (done[d]) continue;
    done[d] = 1;
    if (d === goal) break;
    leave(d, best[d], d);
  }
  if (best[goal] === Infinity) return null;
  const chain: number[] = [];
  for (let d = goal; d !== START; d = prev[d]) chain.push(d);
  chain.reverse();
  // the links: each turn, then the lane (the last one is the goal's: only the turn into it)
  const links: NetLink[] = [];
  let at = from;
  for (const d of chain) {
    const l = yLane(c, d >> 1, (d & 1) as 0 | 1)!;
    if (l.from !== at) {
      const t = linksFrom(at).find((q) => q.to === l.from);
      if (!t) return null;
      links.push(t);
    }
    if (d === goal) break;
    links.push(l);
    at = l.to;
  }
  return { cost: links.reduce((c, l) => c + l.cost, 0), links };
}

export interface NetPos {
  link: NetLink;
  /** Segment, how far along it (0 … 1), distance along the link, distance from the point looked up. */
  i: number;
  t: number;
  along: number;
  d: number;
  /** The point of the lane, and the lane's direction there. */
  x: number;
  z: number;
  dx: number;
  dz: number;
}

export interface NetQuery {
  /** Way the rider faces: lanes going the other way count as further (by `against` metres). */
  heading?: number;
  against?: number;
  /** With a heading: only the lanes going that way ('with'), or only those going the other way ('against'). */
  only?: 'with' | 'against';
  /** Lanes further than this are not looked at (default 60 m). */
  reach?: number;
  /** Keeps only some links. */
  filter?: (l: NetLink) => boolean;
}

/** The lane nearest to a point (null when none within reach). */
export function nearestOnNet(x: number, z: number, q: NetQuery = {}): NetPos | null {
  const reach = q.reach ?? 60;
  yAround(x, z, reach);
  const fx = q.heading !== undefined ? Math.sin(q.heading) : 0, fz = q.heading !== undefined ? Math.cos(q.heading) : 0;
  const against = q.against ?? 30;
  let best: NetPos | null = null, bestScore = Infinity;
  const r = Math.ceil(reach / CELL);
  const ix = Math.floor(x / CELL), iz = Math.floor(z / CELL);
  const seen = new Set<number>();
  for (let a = ix - r; a <= ix + r; a++) for (let b = iz - r; b <= iz + r; b++) {
    const list = grid.get(key(a, b));
    if (!list) continue;
    for (const id of list) {
      if (seen.has(id)) continue;
      seen.add(id);
      const l = NET_LINKS[SEGS[id * 2]], i = SEGS[id * 2 + 1];
      if (q.filter && !q.filter(l)) continue;
      const p = l.pts[i], n = l.pts[i + 1];
      const sx = n.x - p.x, sz = n.z - p.z;
      const len2 = sx * sx + sz * sz || 1e-9;
      const t = Math.max(0, Math.min(1, ((x - p.x) * sx + (z - p.z) * sz) / len2));
      const px = p.x + sx * t, pz = p.z + sz * t;
      const d = Math.hypot(x - px, z - pz);
      if (d > reach) continue;
      const len = Math.sqrt(len2);
      let score = d;
      const facing = (sx * fx + sz * fz) / len;
      if (q.only && (q.only === 'with' ? facing <= -0.2 : facing > -0.2)) continue;
      if (q.heading !== undefined && !q.only && facing < -0.2) score += against;
      if (score < bestScore) {
        bestScore = score;
        best = { link: l, i, t, along: l.cum[i] + len * t, d, x: px, z: pz, dx: sx / len, dz: sz / len };
      }
    }
  }
  return best;
}

/** The link of carriageway `side` that holds s. */
export function highwayLinkAt(s: number, side: 1 | -1): NetLink {
  let best: NetLink | null = null;
  for (const l of NET_LINKS) {
    if (!l.hw || l.hw.side !== side) continue;
    const lo = Math.min(l.hw.s0, l.hw.s1), hi = Math.max(l.hw.s0, l.hw.s1);
    if (s >= lo && s <= hi) return l;
    if (!best || Math.min(Math.abs(s - lo), Math.abs(s - hi)) < Math.min(Math.abs(s - best.hw!.s0), Math.abs(s - best.hw!.s1))) best = l;
  }
  return best!;
}

/** Point of a link `along` metres from its start (clamped), and its direction there. */
export function linkPoint(l: NetLink, along: number): { x: number; z: number; dx: number; dz: number; i: number } {
  const a = Math.max(0, Math.min(l.len, along));
  let lo = 0, hi = l.cum.length - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (l.cum[m] <= a) lo = m;
    else hi = m;
  }
  const p = l.pts[lo], n = l.pts[hi];
  const len = l.cum[hi] - l.cum[lo] || 1;
  const t = (a - l.cum[lo]) / len;
  return { x: p.x + (n.x - p.x) * t, z: p.z + (n.z - p.z) * t, dx: (n.x - p.x) / len, dz: (n.z - p.z) / len, i: lo };
}

// ---------------------------------------------------------------------------------------------
// Shortest way through the graph
// ---------------------------------------------------------------------------------------------
export interface NetRoute {
  cost: number;
  /** Links driven in full after the first one, in order. */
  links: NetLink[];
}

/**
 * Cheapest chain of links from node `from` to node `to` (the links between
 * them, both ends driven in full). `extra`: more edges between nodes (the
 * city, between its two gates). null when there is no way.
 */
export function netRoute(from: number, to: number, extra: { from: number; to: number; cost: number; link: NetLink | null }[] = []): NetRoute | null {
  // (Yaoundé has its own way of looking, and no road to the rest)
  if (yNodes.has(from) || yNodes.has(to)) return yNodes.has(from) && yNodes.has(to) ? yRoute(from, to) : null;
  const n = NET_NODES.length;
  const best = new Float64Array(n).fill(Infinity);
  const prev: (NetLink | null | undefined)[] = new Array(n);
  const prevNode = new Int32Array(n).fill(-1);
  const done = new Uint8Array(n);
  best[from] = 0;
  // (a few hundred nodes: a plain scan for the nearest open node is enough)
  for (;;) {
    let u = -1, bu = Infinity;
    for (let i = 0; i < n; i++) if (!done[i] && best[i] < bu) {
      bu = best[i];
      u = i;
    }
    if (u < 0 || u === to) break;
    done[u] = 1;
    for (const id of outOf[u]) {
      const l = NET_LINKS[id];
      const c = bu + l.cost;
      if (c < best[l.to]) {
        best[l.to] = c;
        prev[l.to] = l;
        prevNode[l.to] = u;
      }
    }
    for (const e of extra) {
      if (e.from !== u) continue;
      const c = bu + e.cost;
      if (c < best[e.to]) {
        best[e.to] = c;
        prev[e.to] = e.link;
        prevNode[e.to] = u;
      }
    }
  }
  if (best[to] === Infinity) return null;
  const links: NetLink[] = [];
  for (let u = to; u !== from; u = prevNode[u]) {
    const l = prev[u];
    if (l) links.push(l);
    else links.push(VIA_CITY);
  }
  links.reverse();
  return { cost: best[to], links };
}

/** Stands for "through the city, from its gate back to its gate" in a route (an extra edge without a link). */
export const VIA_CITY: NetLink = { id: -1, from: -1, to: -1, pts: [], cum: [], len: 0, kind: 'lane', zone: 'ic', cost: 0 };
