// La Route du Mont Givré: 55 km of mountain road from the east end of Les
// Érables (Rue des Tilleuls / Rue des Ormes) up to the snowy summit of the
// Mont Givré, 1 950 m higher. Pure data (no three.js): its line, its height,
// the ground round it, its snow and its dirt, its wash stations, its summit.
// The builder, the physics, the traffic, the GPS, the maps and the tests read it.
//
// The way up: a valley road (3 km, gentle), then the north-west flank of the
// mountain climbed by switchbacks (long traverses across the flank joined by
// hairpins, 72 m apart up the slope), then a last straight onto the summit's
// plateau (a turning circle, the viewpoint, the chalet, a wash station).
import { SELF_WASH_STATIONS } from './cityWash';
import { noise2, type P2 } from './highway';
import { ERABLES, ER_EDGES, ER_JUNCTIONS, insideErables, type ErEdge, type ErJunction } from './erables';

export const MT_NAME = 'Route du Mont Givré';
export const MT_SUMMIT_NAME = 'Mont Givré';
/** Length of the road (m), from the junction with Rue des Ormes to the middle of the summit's plateau. */
export const MT_TARGET_LENGTH = 55_000;
/** Half width of the roadway (one lane each way), its paved shoulders, the guard rails. */
export const MT_HALF = 3.5;
export const MT_SHOULDER = 1.5;
export const MT_EDGE = MT_HALF + MT_SHOULDER;
export const MT_RAIL = MT_EDGE + 0.6;
/** Speed limit (km/h): 70 on the road, 40 through the hairpins. */
export const MT_LIMIT = 70;
export const MT_HAIRPIN_LIMIT = 40;
/** Above this height the snow lies all year round (the road too: packed snow). */
export const MT_SNOWLINE = 900;
/** Trees stop here. */
export const MT_TREELINE = 1550;

// ---------------------------------------------------------------------------------------------
// The line
// ---------------------------------------------------------------------------------------------
const W = (lx: number, lz: number): P2 => ({ x: lx + ERABLES.x, z: lz + ERABLES.z });
/** Where it starts: the junction of Rue des Tilleuls and Rue des Ormes (world). */
export const MT_START: P2 = W(480, 0);
/** The summit (the peak, above the plateau) and the foot of the flank (world). */
export const MT_PEAK: P2 = { x: 14800, z: 8200 };
const toPeak = (() => {
  const dx = MT_PEAK.x - MT_START.x, dz = MT_PEAK.z - MT_START.z, l = Math.hypot(dx, dz);
  return { x: dx / l, z: dz / l };
})();
/** The flank's frame: its foot F, up the slope u, across it n (right of u). */
export const MT_FLANK = {
  F: { x: MT_PEAK.x - toPeak.x * 4300, z: MT_PEAK.z - toPeak.z * 4300 },
  u: toPeak,
  n: { x: -toPeak.z, z: toPeak.x },
};
/** The hairpins: radius, so the traverses are 2 R apart up the slope. */
export const MT_HAIRPIN_R = 36;
const SPACING = MT_HAIRPIN_R * 2;
/** Number of traverses across the flank. */
export const MT_LEGS = 54;

const fromFlank = (v: number, t: number): P2 => ({
  x: MT_FLANK.F.x + MT_FLANK.u.x * v + MT_FLANK.n.x * t,
  z: MT_FLANK.F.z + MT_FLANK.u.z * v + MT_FLANK.n.z * t,
});
/** (v, t) of a world point in the flank's frame: up the slope, across it. */
export function flankCoords(x: number, z: number): { v: number; t: number } {
  const dx = x - MT_FLANK.F.x, dz = z - MT_FLANK.F.z;
  return { v: dx * MT_FLANK.u.x + dz * MT_FLANK.u.z, t: dx * MT_FLANK.n.x + dz * MT_FLANK.n.z };
}

const dist = (a: P2, b: P2) => Math.hypot(a.x - b.x, a.z - b.z);

/** Cubic Hermite from a (direction da) to b (direction db), a point every ~2 m. */
function hermite(a: P2, da: P2, b: P2, db: P2, k = 0.5): P2[] {
  const d = dist(a, b) * k;
  const c1 = { x: a.x + da.x * d, z: a.z + da.z * d }, c2 = { x: b.x - db.x * d, z: b.z - db.z * d };
  const n = Math.max(8, Math.ceil(dist(a, b) / 2));
  const out: P2[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    const w0 = u * u * u, w1 = 3 * u * u * t, w2 = 3 * u * t * t, w3 = t * t * t;
    out.push({ x: w0 * a.x + w1 * c1.x + w2 * c2.x + w3 * b.x, z: w0 * a.z + w1 * c1.z + w2 * c2.z + w3 * b.z });
  }
  return out;
}

/** How far a traverse reaches across the flank (each side of the middle) at v up the slope; k scales them all. */
const halfWidth = (v: number, k: number) => k * (575 - (v / (SPACING * MT_LEGS)) * 300);

/** One traverse of the flank: its index, where it starts and ends across the slope. */
export interface MtLeg {
  i: number;
  v: number;
  t0: number;
  t1: number;
  /** Where it starts and ends along the road (filled once the road is laid). */
  s0: number;
  s1: number;
}

interface Layout { k: number; pts: P2[]; legs: MtLeg[]; legStarts: number[]; legEnds: number[]; hairpins: { i0: number; i1: number }[] }

/** The whole line for a scale k of the traverses. */
function layout(k: number): Layout {
  const pts: P2[] = [];
  const push = (list: P2[]) => {
    for (const p of list) if (!pts.length || dist(pts[pts.length - 1], p) > 0.05) pts.push(p);
  };
  const legs: MtLeg[] = [];
  const legStarts: number[] = [], legEnds: number[] = [];
  const hairpins: { i0: number; i1: number }[] = [];
  const R = MT_HAIRPIN_R, u = MT_FLANK.u, n = MT_FLANK.n;
  // The first traverse starts on the left of the flank, going right
  const t00 = -halfWidth(0, k);
  // In Les Érables: 40 m straight to the hedge, then the valley road, meandering, onto the flank
  push(Array.from({ length: 41 }, (_, i) => W(480 + i * 2, 0)));
  const P0 = fromFlank(-R, t00);
  const valley = [W(560, 0), { x: MT_START.x + 700, z: MT_START.z - 60 }, { x: MT_START.x + 1250, z: MT_START.z - 520 }, { x: P0.x - u.x * 650 - n.x * 160, z: P0.z - u.z * 650 - n.z * 160 }, P0];
  const dirs: P2[] = [{ x: 1, z: 0 }];
  for (let i = 1; i < valley.length - 1; i++) {
    const dx = valley[i + 1].x - valley[i - 1].x, dz = valley[i + 1].z - valley[i - 1].z, l = Math.hypot(dx, dz);
    dirs.push({ x: dx / l, z: dz / l });
  }
  dirs.push(u);
  for (let i = 0; i + 1 < valley.length; i++) push(hermite(valley[i], dirs[i], valley[i + 1], dirs[i + 1], 0.42));
  // a quarter turn to the right onto the first traverse
  for (let j = 1; j <= 32; j++) {
    const a = (j / 32) * (Math.PI / 2);
    push([fromFlank(-R + Math.sin(a) * R, t00 + R - Math.cos(a) * R)]);
  }
  // The traverses and the hairpins between them
  let tStart = t00 + R;
  for (let i = 0; i < MT_LEGS; i++) {
    const v = i * SPACING;
    const last = i === MT_LEGS - 1;
    const side = i % 2 === 0 ? 1 : -1;
    const tEnd = last ? -side * R : side * halfWidth(v + R, k);
    legStarts.push(pts.length - 1);
    const len = Math.abs(tEnd - tStart);
    const m = Math.max(4, Math.ceil(len / 2.5));
    const leg: P2[] = [];
    for (let j = 1; j <= m; j++) {
      const p = j / m;
      // (bowed a little down the slope in the middle; straight at the ends)
      const bow = -7 * Math.sin(Math.PI * p) ** 2;
      leg.push(fromFlank(v + bow, tStart + (tEnd - tStart) * p));
    }
    push(leg);
    legEnds.push(pts.length - 1);
    legs.push({ i, v, t0: tStart, t1: tEnd, s0: 0, s1: 0 });
    if (last) {
      // a quarter turn up the slope, then straight onto the summit's plateau
      for (let j = 1; j <= 32; j++) {
        const a = (j / 32) * (Math.PI / 2);
        push([fromFlank(v + R - Math.cos(a) * R, tEnd + side * Math.sin(a) * R)]);
      }
      const top = fromFlank(v + R + PLATEAU_IN, tEnd + side * R);
      push(hermite(pts[pts.length - 1], u, top, u, 0.3).slice(1));
      break;
    }
    // the hairpin: half a circle on the outside, onto the next traverse
    const h0 = pts.length - 1;
    const m2 = Math.ceil((Math.PI * R) / 2);
    for (let j = 1; j <= m2; j++) {
      const a = (j / m2) * Math.PI;
      push([fromFlank(v + R - Math.cos(a) * R, tEnd + side * Math.sin(a) * R)]);
    }
    hairpins.push({ i0: h0, i1: pts.length - 1 });
    tStart = tEnd;
  }
  return { k, pts, legs, legStarts, legEnds, hairpins };
}
/** From the end of the last quarter turn to the middle of the plateau (m). */
const PLATEAU_IN = 130;

const lengthOf = (pts: P2[]) => {
  let L = 0;
  for (let i = 1; i < pts.length; i++) L += dist(pts[i - 1], pts[i]);
  return L;
};

// The traverses' scale that makes the road 55 km long
const LAYOUT = (() => {
  let k = 1;
  for (let it = 0; it < 6; it++) {
    const L0 = lengthOf(layout(k).pts), L1 = lengthOf(layout(k * 1.01).pts);
    k += ((MT_TARGET_LENGTH - L0) / (L1 - L0)) * k * 0.01;
  }
  return layout(k);
})();

/** The centre line (world), a point every ~2.5 m at most, from MT_START to the middle of the plateau. */
export const MT_PTS: P2[] = LAYOUT.pts;
const N = MT_PTS.length;
/** Distance along the road of each point (m). */
export const MT_CUM: Float64Array = (() => {
  const c = new Float64Array(N);
  for (let i = 1; i < N; i++) c[i] = c[i - 1] + dist(MT_PTS[i - 1], MT_PTS[i]);
  return c;
})();
export const MT_LENGTH = MT_CUM[N - 1];
export const MT_LEG_LIST: MtLeg[] = LAYOUT.legs.map((l, j) => ({ ...l, s0: MT_CUM[LAYOUT.legStarts[j]], s1: MT_CUM[LAYOUT.legEnds[j]] }));
/** The hairpins: where each starts and ends along the road. */
export const MT_HAIRPINS: { s0: number; s1: number }[] = LAYOUT.hairpins.map((h) => ({ s0: MT_CUM[h.i0], s1: MT_CUM[h.i1] }));
/** Where the valley road ends and the climb of the flank begins (s). */
export const MT_FLANK_S = MT_LEG_LIST[0].s0;
/** In a hairpin (or within 25 m of one)? */
export function inHairpin(s: number, margin = 25): boolean {
  for (const h of MT_HAIRPINS) if (s > h.s0 - margin && s < h.s1 + margin) return true;
  return false;
}

// ---------------------------------------------------------------------------------------------
// Height along the road
// ---------------------------------------------------------------------------------------------
/** Height of the summit's plateau (m). */
export const MT_TOP = 1950;
const smooth = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** Height of the road at each point: flat in Les Érables, 2 % up the valley, a steady climb of the flank, flat on the plateau. */
export const MT_ELEV: Float64Array = (() => {
  const e = new Float64Array(N);
  const flank = MT_FLANK_S, end = MT_LENGTH - 60;
  const valleyGrade = (s: number) => 0.02 * smooth(120, 420, s);
  // the flank's grade: whatever brings the road to the top
  let valleyRise = 0;
  for (let i = 1; i < N; i++) if (MT_CUM[i] <= flank) valleyRise += valleyGrade(MT_CUM[i]) * (MT_CUM[i] - MT_CUM[i - 1]);
  const g = (MT_TOP - valleyRise) / (end - flank - 150);
  const grade = (s: number) => (s < flank ? valleyGrade(s) : s > end ? 0 : 0.02 + (g - 0.02) * smooth(flank, flank + 300, s));
  for (let i = 1; i < N; i++) e[i] = e[i - 1] + grade((MT_CUM[i] + MT_CUM[i - 1]) / 2) * (MT_CUM[i] - MT_CUM[i - 1]);
  const k = MT_TOP / e[N - 1];
  for (let i = 0; i < N; i++) e[i] *= k;
  return e;
})();

/** Index of the point at or before s. */
function indexAt(s: number): number {
  let lo = 0, hi = N - 1;
  if (s <= 0) return 0;
  if (s >= MT_LENGTH) return N - 2;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (MT_CUM[m] <= s) lo = m;
    else hi = m;
  }
  return lo;
}

export interface MtFrame { x: number; z: number; y: number; dx: number; dz: number; rx: number; rz: number }
/** The road at s: its centre, height, direction and the way to its right. */
export function mtFrame(s: number, out: MtFrame = { x: 0, z: 0, y: 0, dx: 0, dz: 1, rx: -1, rz: 0 }): MtFrame {
  const i = indexAt(s);
  const a = MT_PTS[i], b = MT_PTS[i + 1];
  const l = MT_CUM[i + 1] - MT_CUM[i] || 1;
  const t = Math.max(0, Math.min(1, (s - MT_CUM[i]) / l));
  out.x = a.x + (b.x - a.x) * t;
  out.z = a.z + (b.z - a.z) * t;
  out.y = MT_ELEV[i] + (MT_ELEV[i + 1] - MT_ELEV[i]) * t;
  out.dx = (b.x - a.x) / l;
  out.dz = (b.z - a.z) / l;
  out.rx = -out.dz;
  out.rz = out.dx;
  return out;
}
/** Height of the road at s. */
export function mtElevation(s: number): number {
  const i = indexAt(s);
  const l = MT_CUM[i + 1] - MT_CUM[i] || 1;
  const t = Math.max(0, Math.min(1, (s - MT_CUM[i]) / l));
  return MT_ELEV[i] + (MT_ELEV[i + 1] - MT_ELEV[i]) * t;
}
/** Point `off` metres right of the road at s (world). */
export function mtPoint(s: number, off = 0): P2 {
  const f = mtFrame(s, _f);
  return { x: f.x + f.rx * off, z: f.z + f.rz * off };
}
const _f: MtFrame = { x: 0, z: 0, y: 0, dx: 0, dz: 1, rx: -1, rz: 0 };
/** Kilometre post: s of km `k`. */
export const mtKm = (s: number) => s / 1000;

// ---------------------------------------------------------------------------------------------
// Looking a point up: the nearest point of the road (a grid of its segments)
// ---------------------------------------------------------------------------------------------
const CELL = 40;
const grid = new Map<number, number[]>();
const key = (ix: number, iz: number) => (ix + 4096) * 8192 + (iz + 4096);
for (let i = 0; i + 1 < N; i++) {
  const a = MT_PTS[i], b = MT_PTS[i + 1];
  const ix0 = Math.floor((Math.min(a.x, b.x) - 1) / CELL), ix1 = Math.floor((Math.max(a.x, b.x) + 1) / CELL);
  const iz0 = Math.floor((Math.min(a.z, b.z) - 1) / CELL), iz1 = Math.floor((Math.max(a.z, b.z) + 1) / CELL);
  for (let ix = ix0; ix <= ix1; ix++) for (let iz = iz0; iz <= iz1; iz++) {
    const k = key(ix, iz);
    let l = grid.get(k);
    if (!l) grid.set(k, (l = []));
    l.push(i);
  }
}
/** The bounding box of the road (world), with a margin. */
export const MT_BOX = (() => {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const p of MT_PTS) {
    x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z);
  }
  return { x0, x1, z0, z1 };
})();

export interface MtHit {
  /** Along the road, and how far to its right (negative: left). */
  s: number;
  d: number;
  /** The road's centre there and its height. */
  x: number;
  z: number;
  y: number;
}
/** The nearest point of the road within `reach` metres (null beyond). */
export function mtProject(x: number, z: number, reach = 60, out: MtHit = { s: 0, d: 0, x: 0, z: 0, y: 0 }): MtHit | null {
  if (x < MT_BOX.x0 - reach || x > MT_BOX.x1 + reach || z < MT_BOX.z0 - reach || z > MT_BOX.z1 + reach) return null;
  const r = Math.ceil(reach / CELL);
  const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
  let best = reach * reach, bi = -1, bt = 0;
  for (let ix = cx - r; ix <= cx + r; ix++) for (let iz = cz - r; iz <= cz + r; iz++) {
    const list = grid.get(key(ix, iz));
    if (!list) continue;
    for (const i of list) {
      const a = MT_PTS[i], b = MT_PTS[i + 1];
      const ex = b.x - a.x, ez = b.z - a.z, l2 = ex * ex + ez * ez || 1;
      const t = Math.max(0, Math.min(1, ((x - a.x) * ex + (z - a.z) * ez) / l2));
      const px = a.x + ex * t, pz = a.z + ez * t;
      const d2 = (x - px) ** 2 + (z - pz) ** 2;
      if (d2 < best) {
        best = d2;
        bi = i;
        bt = t;
      }
    }
  }
  if (bi < 0) return null;
  const a = MT_PTS[bi], b = MT_PTS[bi + 1];
  const l = MT_CUM[bi + 1] - MT_CUM[bi] || 1;
  out.x = a.x + (b.x - a.x) * bt;
  out.z = a.z + (b.z - a.z) * bt;
  out.s = MT_CUM[bi] + l * bt;
  out.y = MT_ELEV[bi] + (MT_ELEV[bi + 1] - MT_ELEV[bi]) * bt;
  // signed: right of the way up
  const rx = -(b.z - a.z) / l, rz = (b.x - a.x) / l;
  out.d = (x - out.x) * rx + (z - out.z) * rz;
  return out;
}

// ---------------------------------------------------------------------------------------------
// The summit, the wash stations
// ---------------------------------------------------------------------------------------------
/** The plateau at the top: its middle (the end of the road), its radius, its height. */
export const MT_PLATEAU = { ...MT_PTS[N - 1], r: 46, y: MT_TOP };
/** Where the view is best (the viewpoint's railing), and the chalet (world, on the plateau). */
export const MT_VIEWPOINT = (() => {
  const u = MT_FLANK.u;
  return { x: MT_PLATEAU.x + u.x * 30, z: MT_PLATEAU.z + u.z * 30 };
})();

/** A manual wash station: a lay-by on the right of the way up (or on the plateau). */
export interface WashStation {
  id: string;
  name: string;
  /** Along the road (the plateau's: the road's end). */
  s: number;
  /** The washing bay (world) and the way a car stands in it (heading). */
  x: number;
  z: number;
  y: number;
  heading: number;
  /** Lay-by: from s0 to s1 along the road, out to `width` m right of the centre line. */
  s0: number;
  s1: number;
  width: number;
  /** On the summit's plateau (no lay-by). */
  summit?: boolean;
  /** A bay of a self-service wash, in the city or the Quartier des Cèdres (src/data/cityWash.ts; no lay-by). */
  city?: boolean;
}
/** Bay of a wash station: how far right of the centre line its middle is. */
export const WASH_BAY_OFF = 10.5;
export const WASH_LAYBY_W = 15.5;
/** Price of a wash (the player's board). */
export const WASH_PRICE = 5;
/** How long a wash takes (s). */
export const WASH_SECONDS = 4;
/** Within this distance of a bay, the player can wash the board. */
export const WASH_REACH = 5.5;

/** The middle of the traverse nearest to s (a straight bit: no lay-by in a hairpin); `view`: among those whose right side looks down over the valley. */
function legMiddle(s: number, view = false): number {
  let best = MT_LEG_LIST[0], bd = Infinity;
  for (const l of MT_LEG_LIST) {
    const m = (l.s0 + l.s1) / 2, f = mtFrame(m);
    if (view && f.rx * MT_FLANK.u.x + f.rz * MT_FLANK.u.z > 0) continue;
    const d = Math.abs(m - s);
    if (d < bd) {
      bd = d;
      best = l;
    }
  }
  return (best.s0 + best.s1) / 2;
}
const station = (id: string, name: string, s: number): WashStation => {
  const f = mtFrame(s);
  return {
    id, name, s, x: f.x + f.rx * WASH_BAY_OFF, z: f.z + f.rz * WASH_BAY_OFF, y: f.y, heading: Math.atan2(f.dx, f.dz),
    s0: s - 26, s1: s + 26, width: WASH_LAYBY_W,
  };
};
export const WASH_STATIONS: WashStation[] = [
  station('WASH-MT-0', 'Lavage du Pied du Mont', 900),
  station('WASH-MT-14', 'Lavage des Sapins · km 14', legMiddle(14_000)),
  station('WASH-MT-28', 'Lavage du Col · km 28', legMiddle(28_000)),
  station('WASH-MT-42', 'Lavage des Neiges · km 42', legMiddle(42_000)),
  (() => {
    const u = MT_FLANK.u, n = MT_FLANK.n;
    const x = MT_PLATEAU.x - n.x * 24 - u.x * 6, z = MT_PLATEAU.z - n.z * 24 - u.z * 6;
    return { id: 'WASH-MT-TOP', name: 'Lavage du Sommet', s: MT_LENGTH, x, z, y: MT_TOP, heading: Math.atan2(u.x, u.z), s0: MT_LENGTH, s1: MT_LENGTH, width: 0, summit: true };
  })(),
];
/** The wash station whose bay is within `reach` of a point (null: none). */
export function washStationAt(x: number, z: number, reach = WASH_REACH): WashStation | null {
  for (const w of WASH_STATIONS) if (Math.hypot(w.x - x, w.z - z) <= reach) return w;
  // (the self-service bays are side by side: the nearest one)
  let best: WashStation | null = null, bd = Math.min(reach, 3.2);
  for (const w of SELF_WASH_STATIONS) {
    const d = Math.hypot(w.x - x, w.z - z);
    if (d <= bd) {
      bd = d;
      best = w;
    }
  }
  return best;
}
/** The TENZA charging stations of the road: each in its own lay-by on the right of the way up, half way between two wash stations, on a straight bit, the valley behind it. */
export const MT_CHARGE_OFF = 11;
export const MT_CHARGE_LAYBYS: { s: number; s0: number; s1: number; width: number }[] = [7000, 21_000, 35_000, 49_000].map((at) => {
  const s = legMiddle(at, true);
  return { s, s0: s - 16, s1: s + 16, width: 17 };
});
/** Every lay-by of the road. */
const LAYBYS: { s0: number; s1: number; width: number }[] = [...WASH_STATIONS.filter((w) => !w.summit), ...MT_CHARGE_LAYBYS];
/** Lay-bys widen over this length before and after them (m). */
export const LAYBY_TAPER = 12;
/** How far right of the centre line the paved ground (and the rail) goes at s: the lay-bys widen it. */
export function laybyWidthAt(s: number): number {
  for (const w of LAYBYS) {
    if (s < w.s0 - LAYBY_TAPER || s > w.s1 + LAYBY_TAPER) continue;
    const k = s < w.s0 ? (s - (w.s0 - LAYBY_TAPER)) / LAYBY_TAPER : s > w.s1 ? (w.s1 + LAYBY_TAPER - s) / LAYBY_TAPER : 1;
    const e = k * k * (3 - 2 * k);
    return MT_EDGE + (w.width - MT_EDGE) * e;
  }
  return 0;
}
/** In a lay-by of the road (s along it, d right of it)? */
export function inLayby(s: number, d: number): boolean {
  return d > 0 && d <= laybyWidthAt(s);
}
/** Where the road comes onto the plateau (s): its rails stop there, the plateau's railing goes round. */
export const MT_PLATEAU_IN_S = MT_LENGTH - (MT_PLATEAU.r - 2);

// ---------------------------------------------------------------------------------------------
// Where one can ride, the ground, the snow, the dirt
// ---------------------------------------------------------------------------------------------
const _h: MtHit = { s: 0, d: 0, x: 0, z: 0, y: 0 };
/** On the road, its shoulders, a lay-by or the plateau (world point)? */
export function onMountain(x: number, z: number, margin = 0): boolean {
  if (Math.hypot(x - MT_PLATEAU.x, z - MT_PLATEAU.z) <= MT_PLATEAU.r + margin) return true;
  const h = mtProject(x, z, 30, _h);
  if (!h) return false;
  if (h.s <= 40) return false; // (in Les Érables: its streets)
  if (Math.abs(h.d) <= MT_RAIL + margin) return true;
  return inLayby(h.s, h.d - margin);
}
/** Distance (m) to the guard rails from a point on the road (0 or less: against them / beyond). */
export function mountainEdgeDistance(x: number, z: number): number {
  if (Math.hypot(x - MT_PLATEAU.x, z - MT_PLATEAU.z) <= MT_PLATEAU.r) {
    const h = mtProject(x, z, 30, _h);
    const onRoad = h && Math.abs(h.d) < MT_RAIL ? MT_RAIL - Math.abs(h.d) : 0;
    return Math.max(onRoad, MT_PLATEAU.r - Math.hypot(x - MT_PLATEAU.x, z - MT_PLATEAU.z));
  }
  const h = mtProject(x, z, 30, _h);
  if (!h) return -1;
  const lw = h.d > 0 ? laybyWidthAt(h.s) : 0;
  if (lw > MT_RAIL) return lw + 0.6 - h.d;
  return MT_RAIL - Math.abs(h.d);
}
/** Height of the ground at a point of the road (the road's height across its width, the plateau flat). */
export function mountainGroundHeight(x: number, z: number): number {
  if (Math.hypot(x - MT_PLATEAU.x, z - MT_PLATEAU.z) <= MT_PLATEAU.r) return MT_TOP;
  const h = mtProject(x, z, 40, _h);
  if (!h) return 0;
  if (Math.abs(h.d) <= MT_RAIL + 1.5 || inLayby(h.s, h.d)) return h.y;
  return mountainTerrain(x, z);
}

/** Packed snow on the road above the snow line (and how much: 0 … 1). */
export function roadSnowAt(y: number): number {
  return smooth(MT_SNOWLINE - 80, MT_SNOWLINE + 220, y);
}
/** Muddy patches on the lower part of the road (0 … 1): the board gets dirty there. */
export function mudAt(s: number): number {
  if (s < 300 || mtElevation(s) > MT_SNOWLINE) return 0;
  const k = noise2(s / 140, 3.7);
  return smooth(0.62, 0.78, k);
}
/**
 * What the road is like under the wheels at a world point of the mountain:
 * snow (packed snow on the road), mud (patches of earth on the road), gravel
 * (the shoulders and the lay-bys).
 */
export function mountainSurface(x: number, z: number): { snow: number; mud: number; gravel: boolean } {
  if (Math.hypot(x - MT_PLATEAU.x, z - MT_PLATEAU.z) <= MT_PLATEAU.r) return { snow: 1, mud: 0, gravel: false };
  const h = mtProject(x, z, 40, _h);
  // (off the road: the snow lies from the snow line up, the slopes are rough)
  if (!h) return inMountainLand(x, z) ? { snow: roadSnowAt(mountainFarHeight(x, z)), mud: 0, gravel: true } : { snow: 0, mud: 0, gravel: false };
  return { snow: roadSnowAt(h.y), mud: mudAt(h.s), gravel: Math.abs(h.d) > MT_HALF };
}

// ---------------------------------------------------------------------------------------------
// The land round the road (seen, not ridden)
// ---------------------------------------------------------------------------------------------
/** Height of a traverse at t across the flank (the road's height where it crosses t). */
function legHeightAt(i: number, t: number): number {
  const l = MT_LEG_LIST[Math.max(0, Math.min(MT_LEG_LIST.length - 1, i))];
  const p = Math.max(0, Math.min(1, (t - l.t0) / (l.t1 - l.t0 || 1)));
  return mtElevation(l.s0 + (l.s1 - l.s0) * p);
}
const LAST_V = (MT_LEGS - 1) * SPACING;
/** A rocky spur behind the summit's plateau (seen from it, off the road). */
const SPUR = { x: MT_PEAK.x - MT_FLANK.u.x * 120, z: MT_PEAK.z - MT_FLANK.u.z * 120 };
/** The flank and the mountain round it, far from the road. */
function flankField(x: number, z: number): number {
  const { v, t } = flankCoords(x, z);
  const hills = (noise2(x / 420, z / 420) - 0.45) * 60 + (noise2(x / 120 + 7, z / 120 - 3) - 0.5) * 14;
  // the valley floor: low hills, flat towards Les Érables
  const near = Math.min(Math.hypot(x - MT_START.x, z - MT_START.z), Infinity);
  const base = Math.max(-0.5, hills * smooth(400, 1400, near));
  const vc = Math.max(0, Math.min(LAST_V, v));
  const i = Math.min(MT_LEGS - 2, Math.floor(vc / SPACING));
  const k = (vc - i * SPACING) / SPACING;
  const tc = Math.max(-halfWidthNow(vc) - 60, Math.min(halfWidthNow(vc) + 60, t));
  let f = legHeightAt(i, tc) + (legHeightAt(i + 1, tc) - legHeightAt(i, tc)) * k;
  // above the last traverse: up to the plateau, then the peak behind it
  if (v > LAST_V) {
    // the summit: a dome with the plateau on top, a rocky spur well off the road behind it
    const dp = Math.hypot(x - MT_PLATEAU.x, z - MT_PLATEAU.z);
    f = Math.max(f, MT_TOP - 2 - Math.max(0, dp - 60) * 0.45);
    const spur = Math.hypot(x - SPUR.x, z - SPUR.z);
    f += 70 * (1 - smooth(0, 110, spur));
  }
  // below the first traverse and beside the flank: the slopes go down to the valley
  if (v < 0) f -= -v * 0.42;
  const out = Math.abs(t) - (halfWidthNow(vc) + 60);
  if (out > 0) f -= out * 0.6;
  f += (noise2(x / 200 + 5, z / 200) - 0.5) * 18 * smooth(0, 300, f);
  return Math.max(base, f);
}
const halfWidthNow = (v: number) => halfWidth(v, LAYOUT.k);

/**
 * Height of the land at a world point of the mountain: the road's height on
 * and beside the road (cut into the slope, or built up on an embankment),
 * then the flank between the traverses and the mountain round it.
 */
export function mountainTerrain(x: number, z: number): number {
  const h = mtProject(x, z, 50, _h);
  const field = flankField(x, z);
  if (!h) return field;
  const wide = h.s < MT_FLANK_S ? 45 : 22;
  const w = 1 - smooth(MT_EDGE + 1, MT_EDGE + wide, Math.abs(h.d));
  if (Math.hypot(x - MT_PLATEAU.x, z - MT_PLATEAU.z) < MT_PLATEAU.r + 8) return MT_TOP;
  const plateau = 1 - smooth(MT_PLATEAU.r + 8, MT_PLATEAU.r + 30, Math.hypot(x - MT_PLATEAU.x, z - MT_PLATEAU.z));
  const v = h.y * w + field * (1 - w);
  return v * (1 - plateau) + MT_TOP * plateau;
}

/** Inside the mountain's land (where its terrain is drawn), with a margin. */
export function inMountainLand(x: number, z: number, margin = 0): boolean {
  return x >= MT_BOX.x0 - 900 - margin && x <= MT_BOX.x1 + 900 + margin && z >= MT_BOX.z0 - 900 - margin && z <= MT_BOX.z1 + 900 + margin;
}

// ---------------------------------------------------------------------------------------------
// Off the road: the whole mountain can be ridden (no invisible wall at the
// road's edge). Its ground is what is drawn there: the land built along the
// road near it, the coarse mesh of the mountain farther (MountainBuilder).
// ---------------------------------------------------------------------------------------------
/** The coarse mesh of the mountain: its grid (m) and corner. */
export const MT_FAR_STEP = 40;
export const MT_FAR_X0 = MT_BOX.x0 - 900;
export const MT_FAR_Z0 = MT_BOX.z0 - 900;
/** The land along the road reaches this far from its middle (m): wider in the valley. */
export const mtStripReach = (s: number) => (s < MT_FLANK_S ? 55 : 38);
/** Height of a vertex of the coarse mesh (the builder draws it with the same numbers). */
export function mtFarVertex(x: number, z: number): number {
  const i = Math.round((x - MT_FAR_X0) / MT_FAR_STEP), j = Math.round((z - MT_FAR_Z0) / MT_FAR_STEP);
  return farVertex(x, z) - (farCuts().get(farKey(i, j)) ?? 0);
}
const farKey = (i: number, j: number) => i * 100003 + j;
/** The three vertices of the coarse mesh round a point, and the weight of each. */
function farCell(x: number, z: number): [number, number, number][] {
  const fx = (x - MT_FAR_X0) / MT_FAR_STEP, fz = (z - MT_FAR_Z0) / MT_FAR_STEP;
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
  // (cells cut from b to c: triangles a-c-b and b-c-d)
  return u + v <= 1 ? [[i, j, 1 - u - v], [i + 1, j, u], [i, j + 1, v]] : [[i + 1, j + 1, u + v - 1], [i, j + 1, 1 - u], [i + 1, j, 1 - v]];
}
let cuts: Map<number, number> | null = null;
/**
 * How much the vertices round the road are lowered: its cells are 40 m wide,
 * so where the road is cut into the slope they would lie over it. Each one
 * goes down as little as it takes to pass under the road and its lay-bys.
 */
function farCuts(): Map<number, number> {
  if (cuts) return cuts;
  cuts = new Map();
  const base = new Map<number, number>();
  const at = (i: number, j: number) => {
    const k = farKey(i, j);
    let y = base.get(k);
    if (y === undefined) base.set(k, (y = farVertex(MT_FAR_X0 + i * MT_FAR_STEP, MT_FAR_Z0 + j * MT_FAR_STEP)));
    return y - (cuts!.get(k) ?? 0);
  };
  const f: MtFrame = { x: 0, z: 0, y: 0, dx: 0, dz: 1, rx: -1, rz: 0 };
  for (let s = 44; s < MT_PLATEAU_IN_S; s += 4) {
    mtFrame(s, f);
    const w = Math.max(MT_RAIL, laybyWidthAt(s)) + MT_RAIL, n = Math.ceil(w / 2);
    for (let i = 0; i <= n; i++) {
      const d = (w * i) / n - MT_RAIL;
      const cell = farCell(f.x + f.rx * d, f.z + f.rz * d);
      const over = cell.reduce((y, [i, j, w]) => y + at(i, j) * w, 0) - (f.y - 0.6);
      if (over > 0) for (const [i, j] of cell) cuts.set(farKey(i, j), (cuts.get(farKey(i, j)) ?? 0) + over);
    }
  }
  return cuts;
}
function farVertex(x: number, z: number): number {
  let y = mountainTerrain(x, z);
  const h = mtProject(x, z, 70);
  // (a little under the land built along the road, which covers it there)
  if (h) y -= 3.5 * (1 - smooth(45, 70, Math.abs(h.d)));
  // (and out of the way of Les Érables and the countryside west of it)
  if (insideErables(x, z, 40) || x < MT_START.x + 30) y = Math.min(y, -2.5);
  return y;
}
const farCache = new Map<number, number>();
const farAt = (i: number, j: number) => {
  const k = farKey(i, j);
  let y = farCache.get(k);
  if (y === undefined) {
    if (farCache.size > 20000) farCache.clear();
    farCache.set(k, (y = mtFarVertex(MT_FAR_X0 + i * MT_FAR_STEP, MT_FAR_Z0 + j * MT_FAR_STEP)));
  }
  return y;
};
/** Height of the coarse mesh at (x, z): its two triangles per cell, as drawn. */
export function mountainFarHeight(x: number, z: number): number {
  return farCell(x, z).reduce((y, [i, j, w]) => y + farAt(i, j) * w, 0);
}
/** Ridden off the road, anywhere on the mountain (not in Les Érables nor the countryside west of the road's start). */
export function inMountainFree(x: number, z: number): boolean {
  return inMountainLand(x, z) && x >= MT_START.x + 30 && !insideErables(x, z, 40);
}
/** Distance (m) to the edge of the land that can be ridden on the mountain. */
export function mountainFreeEdgeDistance(x: number, z: number): number {
  return Math.min(x - Math.max(MT_START.x + 30, MT_BOX.x0 - 900), MT_BOX.x1 + 900 - x, z - (MT_BOX.z0 - 900), MT_BOX.z1 + 900 - z);
}
const _hl: MtHit = { s: 0, d: 0, x: 0, z: 0, y: 0 };
/** The ground anywhere on the mountain: the road, the land built along it, then the coarse mesh. */
export function mountainLandHeight(x: number, z: number): number {
  if (Math.hypot(x - MT_PLATEAU.x, z - MT_PLATEAU.z) <= MT_PLATEAU.r) return MT_TOP;
  const h = mtProject(x, z, 60, _hl);
  if (h && Math.abs(h.d) <= mtStripReach(h.s)) return mountainGroundHeight(x, z);
  return mountainFarHeight(x, z);
}

// ---------------------------------------------------------------------------------------------
// In the street graph of Les Érables: the road is one more street, from the
// junction of Rue des Ormes (E2) up to the turning circle on the plateau
// ---------------------------------------------------------------------------------------------
/** The turning circle on the plateau (local, as Les Érables' junctions). */
export const MT_JUNCTION: ErJunction = { id: 'MT', x: MT_PLATEAU.x - ERABLES.x, z: MT_PLATEAU.z - ERABLES.z, kind: 'bulb', box: 11 };
export const MT_EDGE_DEF: ErEdge = {
  id: 'E2-MT', street: 'montagne', a: 'E2', b: 'MT',
  pts: MT_PTS.map((p) => ({ x: p.x - ERABLES.x, z: p.z - ERABLES.z })),
  half: MT_HALF, lane: MT_HALF / 2, stopA: true, stopB: false,
};
/** Les Érables' streets and the mountain road. */
export const ER_ALL_EDGES: ErEdge[] = [...ER_EDGES, MT_EDGE_DEF];
export const ER_ALL_JUNCTIONS: ErJunction[] = [...ER_JUNCTIONS, MT_JUNCTION];
