// Which road someone is on, and which side of it: two riders face to face on
// an avenue, or one on each carriageway of the highway, are not on the same
// one (engine/PoliceSystem: the police only finds the rider from their side).
// Pure data (no three.js).
import { CITY_HALF, ROAD_HALF, isInCityArea, nearestRoadCoord } from './world';
import { HW_HALF_WIDTH, MEDIAN_END_S, MEDIAN_START_S, hwHeight, hwPavedHalf, hwProject, roadsAt, type HwProjection, type RoadHit } from './highway';
import { BULB_R, ER_LOOP, ER_ROUNDABOUT, ER_WALK, STREETS, erLocal, insideErables } from './erables';
import { RES_ROUNDABOUT, RES_STREETS, RES_WALK, insideResidential, resLocal } from './residential';
import { MT_EDGE, mtProject } from './mountain';

export interface RoadSide {
  /** The road (the same name all along it). */
  road: string;
  /** Across it from its middle (m; the sign: the side). 0 on a one-way road: a single side. */
  lat: number;
  /** Along it (m): the highway, and the mountain road (which comes back past itself at each hairpin). */
  s?: number;
  /** Nobody crosses from one side to the other (the highway's central reservation). */
  split?: boolean;
}

/** A street runs along x or z between two ends; nearly all of a pavement counts with its side of the street. */
interface Straight { road: string; alongX: boolean; at: number; from: number; to: number; half: number }
const straight = (road: string, a: { x: number; z: number }, b: { x: number; z: number }, half: number): Straight => {
  const alongX = a.z === b.z;
  return { road, alongX, at: alongX ? a.z : a.x, from: Math.min(alongX ? a.x : a.z, alongX ? b.x : b.z) - half, to: Math.max(alongX ? a.x : a.z, alongX ? b.x : b.z) + half, half };
};
const ER = STREETS.map((s) => straight(`ER-${s.id}`, s.a, s.b, s.half + ER_WALK));
const RES = RES_STREETS.map((s) => straight(`RES-${s.id}`, s.a, s.b, s.half + RES_WALK));

/** Of the streets there, the one that goes the way of `heading` (a crossing belongs to both). */
function along(list: Straight[], x: number, z: number, heading: number): RoadSide | null {
  let best: RoadSide | null = null, turn = -1;
  for (const s of list) {
    const u = s.alongX ? x : z, lat = (s.alongX ? z : x) - s.at;
    if (u < s.from || u > s.to || Math.abs(lat) > s.half) continue;
    const k = Math.abs(s.alongX ? Math.sin(heading) : Math.cos(heading));
    if (k > turn) [best, turn] = [{ road: s.road, lat }, k];
  }
  return best;
}

const _p = {} as HwProjection, _hits: RoadHit[] = [];

/** The road at (x, z) for someone going that way (`y`: over a bridge or under it), and their side of it; null off the roads. */
export function roadSideAt(x: number, z: number, heading: number, y?: number): RoadSide | null {
  if (isInCityArea(x, z)) {
    // (the grid; past its ring road only the access road's start)
    const cx = nearestRoadCoord(x), cz = nearestRoadCoord(z), w = ROAD_HALF + 3.5, end = CITY_HALF + ROAD_HALF;
    const list: Straight[] = [];
    if (Math.abs(x - cx) <= w) list.push({ road: `X${cx}`, alongX: false, at: cx, from: -end, to: end, half: w });
    if (Math.abs(z - cz) <= w) list.push({ road: `Z${cz}`, alongX: true, at: cz, from: -end, to: end, half: w });
    const r = along(list, x, z, heading);
    if (r) return r;
  } else if (insideErables(x, z)) {
    const l = erLocal(x, z), d = Math.hypot(l.x, l.z);
    if (d <= ER_ROUNDABOUT.r + ER_ROUNDABOUT.half) return { road: 'ER-RB', lat: 0 };
    for (const s of STREETS) if (s.bulb && Math.hypot(l.x - s.b.x, l.z - s.b.z) <= BULB_R) return { road: `ER-${s.id}`, lat: 0 };
    const r = along(ER, l.x, l.z, heading);
    if (r) return r;
    const lat = Math.hypot(l.x - ER_LOOP.cx, l.z - ER_LOOP.cz) - ER_LOOP.r;
    if (l.x >= ER_LOOP.cx && Math.abs(lat) <= ER_LOOP.half + ER_WALK) return { road: 'ER-mesanges', lat };
  } else if (insideResidential(x, z)) {
    const l = resLocal(x, z);
    if (Math.hypot(l.x - RES_ROUNDABOUT.x, l.z - RES_ROUNDABOUT.z) <= RES_ROUNDABOUT.r + RES_ROUNDABOUT.half) return { road: 'RES-RB', lat: 0 };
    return along(RES, l.x, l.z, heading);
  }
  const m = mtProject(x, z, 12);
  if (m && Math.abs(m.d) <= MT_EDGE + 1) return { road: 'MT', lat: m.d, s: m.s };
  // the highway and its roads: the one at this height; joining it, the highway
  const near = (h: number) => y === undefined || Math.abs(y - h) < 3.2;
  const p = hwProject(x, z, false, _p);
  if (p && Math.abs(p.off) <= Math.min(HW_HALF_WIDTH, hwPavedHalf(p.s)) + 0.5 && near(hwHeight(p.s))) {
    return { road: 'A1', lat: p.off, s: p.s, split: p.s > MEDIAN_START_S && p.s < MEDIAN_END_S };
  }
  let best: RoadHit | null = null;
  for (const h of roadsAt(x, z, _hits, 1)) if (near(h.y) && (!best || h.d / h.road.half < best.d / best.road.half)) best = h;
  return best && { road: best.road.id, lat: best.road.oneWay ? 0 : best.lat };
}

/** This near the middle line (m): on both sides at once. */
const ASTRIDE = 0.8;
/** On the same road, but on the other side of it. */
export const acrossRoad = (a: RoadSide, b: RoadSide): boolean =>
  a.road === b.road && a.lat * b.lat < 0 && Math.min(Math.abs(a.lat), Math.abs(b.lat)) > ASTRIDE;
/** On the same side of the same road (`d` m apart: past a hairpin, it is another stretch of it). */
export const sameSide = (a: RoadSide, b: RoadSide, d: number): boolean =>
  a.road === b.road && !acrossRoad(a, b) && (a.s === undefined || b.s === undefined || Math.abs(a.s - b.s) < d * 1.6 + 20);
