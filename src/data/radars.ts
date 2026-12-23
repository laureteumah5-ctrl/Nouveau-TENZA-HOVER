// Speed radars: a grey box on a post by the road, turned towards the traffic
// it watches. Over the limit by more than SPEED_TOLERANCE as one passes one:
// it flashes, and the police is after the rider (systems/Wanted). Many along
// the highway and in the small districts, a few in the city's main streets,
// one now and then up the mountain. Pure data (no three.js): the builder, the
// police, the HUD, the maps and the tests use it.
import { CITY_HALF, ROAD_HALF, SIDEWALK_HEIGHT } from './world';
import { ACCESS_HALF, HW_LENGTH, HW_MEDIAN_HALF, HW_RAIL, HW_START, IC, ROUNDABOUT, TUNNEL_NORTH_S, TUNNEL_PORTAL_S, accessHeight, hwFrame, hwHeight, hwKerbFree } from './highway';
import { ER_EDGES, ER_KERB, erWorld, erStreetName } from './erables';
import { RES_KERB, RES_STREETS, resWorld } from './residential';
import { MT_EDGE, MT_LENGTH, mtFrame } from './mountain';
import { speedLimitAt } from './speedLimits';

/** Over the limit by more than this (km/h): speeding. */
export const SPEED_TOLERANCE = 10;

export interface Radar {
  id: string;
  /** Where its post stands (world), the height of the ground there. */
  x: number;
  z: number;
  y: number;
  /** The way the traffic it watches goes (heading, rad). */
  heading: number;
  /** How far across the road it sees, from its post (m). */
  reach: number;
  /** Small streets: it watches both ways. */
  both: boolean;
  zone: 'city' | 'highway' | 'erables' | 'residential' | 'mountain';
  road: string;
}

const out: Radar[] = [];
/** A radar `side` metres right of the lane axis at (x, z), traffic heading `h`. */
function add(zone: Radar['zone'], road: string, x: number, z: number, h: number, side: number, reach: number, y: number, both = false) {
  // (right of a heading: (−cos h, sin h))
  out.push({ id: `RADAR-${zone.slice(0, 3).toUpperCase()}-${out.filter((r) => r.zone === zone).length + 1}`, x: x - Math.cos(h) * side, z: z + Math.sin(h) * side, y, heading: h, reach, both, zone, road });
}

// The city: on the pavement of its main streets, half a block before a crossing, one way each
{
  const side = ROAD_HALF + 1.1, reach = ROAD_HALF + 1.5;
  const along = (c: number, a: number, h: number) => add('city', '', Math.abs(Math.sin(h)) > 0.5 ? a : c, Math.abs(Math.sin(h)) > 0.5 ? c : a, h, side, reach, SIDEWALK_HEIGHT);
  for (const [c, a, h] of [
    [0, -157, 0], [0, 203, Math.PI], [0, 263, Math.PI / 2], [0, -277, -Math.PI / 2], // the two avenues of the start
    [240, -97, Math.PI], [-240, 143, 0], [240, 383, -Math.PI / 2], [-240, -397, Math.PI / 2],
    [-420, -37, 0], [420, 83, Math.PI], [-420, 143, Math.PI / 2], [420, -157, -Math.PI / 2],
    // the ring road
    [CITY_HALF, 143, 0], [-CITY_HALF, -157, Math.PI], [CITY_HALF, -217, -Math.PI / 2], [-CITY_HALF, 203, Math.PI / 2],
  ] as [number, number, number][]) along(c, a, h);
}
// The access road, both ways
for (const [x, h] of [[IC.x - 210, Math.PI / 2], [ROUNDABOUT.x - 130, -Math.PI / 2]] as const) add('highway', 'Accès A1', x, IC.z, h, ACCESS_HALF + 1.6, ACCESS_HALF + 2, accessHeight(x - IC.x));
// The A1 and the A1 Nord: beyond the guard rail, every 1.6 km or so on each carriageway
{
  const f = hwFrame(0);
  for (const side of [1, -1] as const) {
    let last = -Infinity;
    for (let s = HW_START + 1300 + (side < 0 ? 800 : 0); s < HW_LENGTH - 700; s += 40) {
      // (not in the tunnel; room before and after it)
      if (s - last < 1600 || (s > TUNNEL_NORTH_S - 60 && s < TUNNEL_PORTAL_S + 60) || ![-30, 0, 30].every((d) => hwKerbFree(s + d, side))) continue;
      last = s;
      hwFrame(s, f);
      const off = HW_RAIL + 2.9; // (behind the speed signs)
      out.push({
        id: `RADAR-A1-${side > 0 ? 'E' : 'O'}${Math.round(s / 100)}`, x: f.x + f.rx * side * off, z: f.z + f.rz * side * off, y: hwHeight(s),
        heading: side > 0 ? f.h : f.h + Math.PI, reach: off - HW_MEDIAN_HALF, both: false, zone: 'highway', road: s < 0 ? 'A1 Nord' : 'A1',
      });
    }
  }
}
// Les Érables: its streets, both ways
for (const [id, k] of [['G-J1', 0.62], ['RB-J2', 0.55], ['T4-T5', 0.5], ['L1-L2', 0.5], ['B2-J2', 0.45]] as const) {
  const e = ER_EDGES.find((q) => q.id === id)!;
  const a = e.pts[0], b = e.pts[e.pts.length - 1];
  const p = erWorld(a.x + (b.x - a.x) * k, a.z + (b.z - a.z) * k);
  add('erables', erStreetName(e.street), p.x, p.z, Math.atan2(b.x - a.x, b.z - a.z), e.half + 1.6, e.half * 2 + 2, ER_KERB, true);
}
// The Quartier des Cèdres: along the boulevard and the avenues, both ways
for (const st of RES_STREETS) {
  const alongX = st.a.z === st.b.z;
  const at = st.main ? [-330, -1330, -2480, -3680, -4830] : st.avenue ? [-800, 760] : [-2370];
  at.forEach((t, i) => {
    const p = resWorld(alongX ? t : st.a.x, alongX ? st.a.z : t);
    const h = alongX ? Math.PI / 2 : 0;
    add('residential', st.name, p.x, p.z, i % 2 ? h + Math.PI : h, st.half + 2.05, st.half * 2 + 2.5, RES_KERB, true);
  });
}
// The mountain road, going down and going up
for (let i = 0, s = 2600; s < MT_LENGTH - 2000; s += 7000, i++) {
  const f = mtFrame(s), up = i % 2 === 0, h = Math.atan2(f.dx, f.dz) + (up ? 0 : Math.PI);
  add('mountain', 'Route du Mont Givré', f.x, f.z, h, MT_EDGE - 0.4, MT_EDGE * 2, f.y, true);
}

export const RADARS: readonly Radar[] = out;

// (by cells of 256 m: a rider's radars found at once)
const CELL = 256;
const cells = new Map<string, Radar[]>();
for (const r of out) {
  const k = `${Math.floor(r.x / CELL)},${Math.floor(r.z / CELL)}`;
  cells.set(k, [...(cells.get(k) ?? []), r]);
}
/** The radars within about `CELL` metres of a point. */
export function radarsNear(x: number, z: number): Radar[] {
  const ix = Math.floor(x / CELL), iz = Math.floor(z / CELL), l: Radar[] = [];
  for (let a = ix - 1; a <= ix + 1; a++) for (let b = iz - 1; b <= iz + 1; b++) l.push(...(cells.get(`${a},${b}`) ?? []));
  return l;
}

/** Where a point is for a radar: `along` its traffic's way (+: past it), `across` from its post over the road. */
export function radarFrame(r: Radar, x: number, z: number) {
  const s = Math.sin(r.heading), c = Math.cos(r.heading), dx = x - r.x, dz = z - r.z;
  // (across: to the left of the heading, where the road is)
  return { along: dx * s + dz * c, across: dx * c - dz * s };
}

/**
 * From (x0, z0) to (x, z) in one step: does it pass the radar's line, on the
 * road it watches, the way it watches?
 */
export function passesRadar(r: Radar, x0: number, z0: number, x: number, z: number, y = r.y): boolean {
  if (Math.abs(y - r.y) > 5) return false; // (under the bridge, or over it)
  const a = radarFrame(r, x0, z0), b = radarFrame(r, x, z);
  if (!((a.along < 0 && b.along >= 0) || (r.both && a.along >= 0 && b.along < 0))) return false;
  return b.across > -0.8 && b.across < r.reach;
}

/** The next radar ahead of a rider going along (vx, vz), within `range` m: its distance and the limit there; null if none. */
export function radarAhead(x: number, z: number, y: number, vx: number, vz: number, range = 250): { radar: Radar; dist: number; limit: number } | null {
  const sp = Math.hypot(vx, vz);
  if (sp < 1) return null;
  let best: { radar: Radar; dist: number; limit: number } | null = null;
  for (const r of radarsNear(x, z)) {
    if (Math.abs(y - r.y) > 12) continue;
    const s = Math.sin(r.heading), c = Math.cos(r.heading), dir = (vx * s + vz * c) / sp;
    if (r.both ? Math.abs(dir) < 0.6 : dir < 0.6) continue;
    const f = radarFrame(r, x, z), d = dir > 0 ? -f.along : f.along;
    if (d <= 0 || d > range || f.across < -2 - d * 0.12 || f.across > r.reach + d * 0.12) continue;
    if (!best || d < best.dist) best = { radar: r, dist: d, limit: speedLimitAt(x, z, y) };
  }
  return best;
}
