// Guard rails, the central barrier and the fences outside the city, as lines
// (pure data, no three.js). The world builder draws them and the collision
// world gets them, so what one sees is what stops the board.
//
// Rails run along the outer edge of each carriageway and along both edges of
// the access road, the slip roads and the way down to Les Érables; they are
// left out wherever one road runs into another (a slip road leaving or
// joining, a rest area's lane), and the ends left open by that are tied
// together. Fences close the corridor further out (and the interchange as a
// whole): the land beyond is seen, not ridden.
import {
  ACCESS_HALF, ACCESS_ROAD, EXIT_ROAD, GATE_X, HW_FENCE, HW_LENGTH, HW_START, IC, IC_ZONE, MEDIAN_END_S, MEDIAN_START_S, NORTH_ROAD, NORTH_ROAD_ID, ROADS, ROUNDABOUT,
  TUNNEL_NORTH_S, TUNNEL_PORTAL_S, UTURNS, hwFenceAt, hwHeight, hwPavedHalf, hwPoint, hwProject, roadsAt, type P3, type RoadDef, type RoadHit,
} from './highway';

export type RailKind = 'rail' | 'median' | 'fence' | 'wall';
export interface RailRun {
  kind: RailKind;
  pts: P3[];
  /** Where it is drawn and built with: a stretch of the highway (index of its 250 m chunk), the interchange, the way down to Les Érables, the road on to the residential district, the U-turn interchanges at km 10. */
  zone: number | 'ic' | 'exit' | 'north' | 'ut';
  /** Cannot be jumped over (an unseen wall carries on above it): beyond it is outside the world. */
  tall?: boolean;
  /** On the bridge over the highway: whoever rides under the bridge passes below it. */
  deck?: boolean;
  /** In zone 'ut': the U-turn it belongs to (drawn with it). */
  ut?: string;
}
/** The U-turn a road belongs to. */
const utOf = (road: RoadDef) => UTURNS.find((u) => u.out === road || u.back === road)?.id;

/** Length of a stretch of highway built and shown as one piece (m). */
export const CHUNK = 250;
/** Chunks are numbered k (from s = k·CHUNK): CHUNK_FIRST (north end, A1 Nord) … CHUNKS - 1 (Les Érables). */
export const CHUNKS = Math.ceil(HW_LENGTH / CHUNK);
export const CHUNK_FIRST = Math.floor(HW_START / CHUNK);
/** Heights (m above the road) of a guard rail, the central barrier, a fence. */
export const RAIL_HEIGHT = 1.0;
export const MEDIAN_HEIGHT = 1.1;
export const FENCE_HEIGHT = 2.2;
/** Rails stand this far outside the paved edge. */
const RAIL_GAP = 0.5;
const STEP = 4;

const _hits: RoadHit[] = [];
/** On the surface of a road other than `self` (bridges over it left out: `y`, the height of the point)? */
function onOtherRoad(x: number, z: number, self: RoadDef | null, highway: boolean, y?: number): boolean {
  if (highway) {
    const p = hwProject(x, z, false);
    if (p && p.s > HW_START + 0.01 && p.s <= HW_LENGTH && Math.abs(p.off) <= hwPavedHalf(p.s) + 0.15) return true;
  }
  for (const h of roadsAt(x, z, _hits, -0.35)) if (h.road !== self && !(h.deck && (self === null || (y !== undefined && y < h.y - 2)))) return true;
  return false;
}

function build(): RailRun[] {
  const out: RailRun[] = [];
  const push = (kind: RailKind, pts: P3[], zone: RailRun['zone'], extra: Partial<RailRun> = {}) => {
    if (pts.length > 1) out.push({ kind, pts, zone, ...extra });
  };
  /** Cuts a line of candidate points into the runs that are kept. */
  const runs = (pts: P3[], keep: (p: P3) => boolean): P3[][] => {
    const res: P3[][] = [];
    let cur: P3[] = [];
    for (const p of pts) {
      if (keep(p)) cur.push(p);
      else {
        if (cur.length > 1) res.push(cur);
        cur = [];
      }
    }
    if (cur.length > 1) res.push(cur);
    return res;
  };

  // --- The carriageways' outer edges, chunk by chunk -------------------------------------------
  const edges: P3[][] = [];
  for (const side of [1, -1] as const) {
    for (let k = CHUNK_FIRST; k < CHUNKS; k++) {
      const c0 = Math.max(HW_START, k * CHUNK), c1 = Math.min(HW_LENGTH, (k + 1) * CHUNK);
      // (cut at the tunnel's portals: inside, the rails cannot be jumped over)
      const cuts = [c0, ...[TUNNEL_NORTH_S, TUNNEL_PORTAL_S].filter((c) => c > c0 && c < c1), c1];
      for (let j = 0; j + 1 < cuts.length; j++) {
        const s0 = cuts[j], s1 = cuts[j + 1];
        const tall = s0 >= TUNNEL_NORTH_S && s1 <= TUNNEL_PORTAL_S;
        const line: P3[] = [];
        const n = Math.max(1, Math.ceil((s1 - s0) / STEP));
        for (let i = 0; i <= n; i++) {
          const s = s0 + ((s1 - s0) * i) / n;
          const p = hwPoint(s, side * (hwPavedHalf(s) + RAIL_GAP));
          line.push({ x: p.x, y: hwHeight(s), z: p.z });
        }
        for (const r of runs(line, (p) => !onOtherRoad(p.x, p.z, null, false))) {
          edges.push(r);
          push('rail', r, k, tall ? { tall } : {});
        }
      }
    }
  }

  // --- Both edges of the other roads ----------------------------------------------------------------
  for (const road of ROADS) {
    if (road.kind === 'rest') continue;
    const zone: RailRun['zone'] = road.id === NORTH_ROAD_ID ? 'north' : road.kind === 'exit' ? 'exit' : road.kind === 'uturn' ? 'ut' : 'ic';
    const n = road.pts.length;
    for (const sg of [1, -1]) {
      // (the inside of the roundabout: its island, a round collider of its own)
      if (road.kind === 'roundabout' && sg < 0) continue;
      const line: (P3 & { i: number })[] = [];
      for (let i = 0; i < n; i++) {
        const a = road.pts[Math.max(0, i - 1)], b = road.pts[Math.min(n - 1, i + 1)], p = road.pts[i];
        const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
        const o = sg * (road.half + RAIL_GAP * 0.6);
        line.push({ x: p.x - ((b.z - a.z) / l) * o, y: p.y, z: p.z + ((b.x - a.x) / l) * o, i });
      }
      const deckAt = (i: number) => Boolean(road.deck && i >= road.deck[0] && i <= road.deck[1]);
      // (the access road crosses the highway on its bridge, never on the level: the highway is not in its way)
      // (and a bridge is over whatever it crosses)
      const kept = runs(line, (p) => (road.kind === 'uturn' && deckAt((p as P3 & { i: number }).i)) || !onOtherRoad(p.x, p.z, road, road.kind !== 'access', p.y));
      for (const r of kept) {
        edges.push(r);
        const pts = r as (P3 & { i: number })[];
        // the stretch on the bridge apart from the rest (it has an underside)
        let from = 0;
        for (let j = 1; j <= pts.length; j++) {
          if (j < pts.length && deckAt(pts[j].i) === deckAt(pts[from].i)) continue;
          const part = pts.slice(Math.max(0, from - 1), j);
          const deck = deckAt(pts[from].i);
          const tall = road.kind === 'exit' || (road.kind === 'access' && pts[from].x - IC.x < -IC_ZONE.west + 2);
          push('rail', part, zone, { deck, tall, ...(zone === 'ut' ? { ut: utOf(road) } : {}) });
          from = j;
        }
      }
    }
  }

  // --- Ends left open where two roads meet: tied to the nearest other end ---------------------------
  const ends = edges.flatMap((r, ri) => [{ p: r[0], ri }, { p: r[r.length - 1], ri }]);
  const tied = new Set<number>();
  ends.forEach((e, ei) => {
    if (tied.has(ei)) return;
    let best = -1, bd = 7;
    ends.forEach((o, oi) => {
      if (o.ri === e.ri || tied.has(oi)) return;
      const d = Math.hypot(o.p.x - e.p.x, o.p.z - e.p.z);
      if (d > 0.05 && d < bd && Math.abs(o.p.y - e.p.y) < 1.5) {
        bd = d;
        best = oi;
      }
    });
    if (best < 0) return;
    tied.add(ei);
    tied.add(best);
    const p = hwProject(e.p.x, e.p.z, true)!;
    const far = Math.abs(e.p.x - EXIT_ROAD.pts[0].x) + Math.abs(e.p.z - EXIT_ROAD.pts[0].z) < 60;
    const north = Math.abs(e.p.x - NORTH_ROAD.pts[0].x) + Math.abs(e.p.z - NORTH_ROAD.pts[0].z) < 60;
    const utRoad = UTURNS.some((u) => Math.abs(p.s - u.s) < 700) ? roadsAt(e.p.x, e.p.z, _hits, 8).find((h) => h.road.kind === 'uturn')?.road : undefined;
    const ut = utRoad !== undefined;
    push('rail', [e.p, ends[best].p], north ? 'north' : far ? 'exit' : ut ? 'ut' : p.d < 40 && Math.abs(p.s - 500) > 420 ? Math.max(CHUNK_FIRST, Math.min(CHUNKS - 1, Math.floor(p.s / CHUNK))) : 'ic', { tall: far || north, ...(ut && !far && !north ? { ut: utOf(utRoad) } : {}) });
  });

  // --- The central barrier (gone where the carriageways draw together, at both ends) ---
  for (let k = CHUNK_FIRST; k < CHUNKS; k++) {
    const s0 = Math.max(MEDIAN_START_S, k * CHUNK), s1 = Math.min(MEDIAN_END_S, (k + 1) * CHUNK);
    if (s1 <= s0) continue;
    const line: P3[] = [];
    const n = Math.ceil((s1 - s0) / 5);
    for (let i = 0; i <= n; i++) {
      const s = s0 + ((s1 - s0) * i) / n;
      const p = hwPoint(s, 0);
      line.push({ x: p.x, y: hwHeight(s), z: p.z });
    }
    push('median', line, k);
  }

  // --- Fences: along the corridor (wider round the rest areas), round the interchange -------------------
  const icS0 = 500 - IC_ZONE.north, icS1 = 500 + IC_ZONE.south;
  for (const side of [1, -1] as const) {
    for (let k = CHUNK_FIRST; k < CHUNKS; k++) {
      const s0 = Math.max(HW_START, k * CHUNK), s1 = Math.min(HW_LENGTH, (k + 1) * CHUNK);
      if (s1 <= s0) continue;
      const line: P3[] = [];
      const n = Math.ceil((s1 - s0) / 10);
      for (let i = 0; i <= n; i++) {
        const s = s0 + ((s1 - s0) * i) / n;
        // (none round the interchange, which has its own; none in the tunnel, the hill over it)
        if ((s > icS0 && s < icS1) || (s > TUNNEL_NORTH_S && s < TUNNEL_PORTAL_S)) {
          if (line.length > 1) push('fence', line.splice(0), k, { tall: true });
          line.length = 0;
          continue;
        }
        const p = hwPoint(s, side * hwFenceAt(s, side));
        line.push({ x: p.x, y: hwHeight(s), z: p.z });
      }
      push('fence', line, k, { tall: true });
    }
    // closed onto both portals of the tunnel, and at both ends onto the rails of the roads on (to Les Érables, to the district)
    for (const ps of [TUNNEL_NORTH_S, TUNNEL_PORTAL_S]) {
      const a = hwPoint(ps, side * HW_FENCE), b = hwPoint(ps, side * (hwPavedHalf(0) + RAIL_GAP));
      push('fence', [{ x: a.x, y: hwHeight(ps), z: a.z }, { x: b.x, y: hwHeight(ps), z: b.z }], Math.floor(ps / CHUNK), { tall: true });
    }
    const c = hwPoint(HW_LENGTH, side * HW_FENCE), d = hwPoint(HW_LENGTH, side * (hwPavedHalf(HW_LENGTH) + RAIL_GAP * 0.6));
    push('fence', [{ x: c.x, y: 0, z: c.z }, { x: d.x, y: 0, z: d.z }], 'exit', { tall: true });
    const e = hwPoint(HW_START, side * HW_FENCE), f = hwPoint(HW_START, side * (hwPavedHalf(HW_START) + RAIL_GAP * 0.6));
    push('fence', [{ x: e.x, y: hwHeight(HW_START), z: e.z }, { x: f.x, y: hwHeight(HW_START), z: f.z }], 'north', { tall: true });
  }
  // The interchange: a box, open where the highway's corridor and the access road pass through
  {
    const x0 = IC.x - IC_ZONE.west, x1 = IC.x + IC_ZONE.east, z0 = IC.z - IC_ZONE.north, z1 = IC.z + IC_ZONE.south;
    const g = HW_FENCE, a = ACCESS_HALF + RAIL_GAP * 0.6;
    const P = (x: number, z: number): P3 => ({ x, y: 0, z });
    for (const z of [z0, z1]) {
      push('fence', [P(x0, z), P(IC.x - g, z)], 'ic', { tall: true });
      push('fence', [P(IC.x + g, z), P(x1, z)], 'ic', { tall: true });
    }
    push('fence', [P(x0, z0), P(x0, IC.z - a)], 'ic', { tall: true });
    push('fence', [P(x0, IC.z + a), P(x0, z1)], 'ic', { tall: true });
    push('fence', [P(x1, z0), P(x1, z1)], 'ic', { tall: true });
  }
  return out;
}

export const RAIL_RUNS: RailRun[] = build();

/** Round colliders that go with the rails: the island of the roundabout. */
export const ROUNDABOUT_ISLAND = { x: ROUNDABOUT.x, z: ROUNDABOUT.z, r: ROUNDABOUT.r - ROUNDABOUT.half - 0.3 };
/** Where the access road passes the city's fence (the fence is open there). */
export const GATE_OPENING = { x: GATE_X, half: ACCESS_HALF + RAIL_GAP * 0.6 };
void ACCESS_ROAD;
