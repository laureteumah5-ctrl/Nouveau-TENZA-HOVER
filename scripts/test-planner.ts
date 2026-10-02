// Checks the autopilot route planner on many random trips (npm test).
import assert from 'node:assert/strict';
import {
  CITY_LANE_OFFSET, CITY_LANES, cityLaneAt, endPose, joinPaths, nextHighwayExit, pickRoamTarget, planFree, planHighwayEntry, planRoute, highwayOffset,
  type CityLane, type LanePath, type P,
} from '../src/game/engine/RoutePlanner';
import { BLOCK_SIZE, CITY_FENCE, CITY_HALF, HW_CORNER_CENTER, HW_RADIUS, HW_RAMP_HALF_WIDTH, ROAD_HALF, blockCenterOf, distToRoadAxis, isParkBlock, isPlazaBlock } from '../src/data/world';
import { CHARGING_STATIONS } from '../src/data/stations';
import { ALL_CHARGERS, CURB_CHARGERS, chargerRadius } from '../src/data/curbChargers';
import { HIGHWAY_LOOP_LENGTH, HIGHWAY_QUARTER_LENGTH, getHighwayPointAtS } from '../src/utils/navigation';
import { hasSignal, hasStopSign } from '../src/game/world/signals';

let seed = Number(process.env.PLANNER_SEED || 12345);
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const pick = <T>(a: T[]) => a[Math.floor(rnd() * a.length)];
const GAPS = [0, 1, 2, 3].map((k) => k * HIGHWAY_QUARTER_LENGTH + HW_CORNER_CENTER);
const REST_S = CHARGING_STATIONS.filter((s) => s.type === 'highway').map((s) => highwayOffset(s.x, s.z).s);
const sDist = (a: number, b: number) => {
  const d = Math.abs(a - b) % HIGHWAY_LOOP_LENGTH;
  return Math.min(d, HIGHWAY_LOOP_LENGTH - d);
};

function inBuildingLot(p: P): boolean {
  if (Math.max(Math.abs(p.x), Math.abs(p.z)) > CITY_HALF) return false;
  if (distToRoadAxis(p.x) <= ROAD_HALF || distToRoadAxis(p.z) <= ROAD_HALF) return false;
  const bx = blockCenterOf(p.x), bz = blockCenterOf(p.z);
  if (isParkBlock(bx, bz) || isPlazaBlock(bx, bz)) return false;
  return Math.abs(p.x - bx) < 13.5 && Math.abs(p.z - bz) < 13.5;
}

/** Problems found on a path (empty = valid). */
function check(path: LanePath, label: string): string[] {
  const errs: string[] = [];
  const pts = path.pts;
  if (pts.length < 2) return [`${label}: path too short`];
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
    if (d > 4.2) errs.push(`${label}: gap ${d.toFixed(1)} m at ${i} (${pts[i].x.toFixed(0)},${pts[i].z.toFixed(0)})`);
  }
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1], b = pts[i], c = pts[i + 1];
    const h1 = Math.atan2(b.x - a.x, b.z - a.z), h2 = Math.atan2(c.x - b.x, c.z - b.z);
    let dh = Math.abs(h2 - h1);
    if (dh > Math.PI) dh = Math.PI * 2 - dh;
    if (dh > 1.75 && path.kind[i] !== 'uturn' && path.kind[i + 1] !== 'uturn' && i > 2) errs.push(`${label}: reversal ${(dh * 57).toFixed(0)}° at ${i} (${b.x.toFixed(0)},${b.z.toFixed(0)}) kind ${path.kind[i]}`);
  }
  // Stop lines: lights inside the ring road, STOP signs where a street or a
  // ramp meets it, right before the junction
  for (const st of path.stops) {
    const lit = hasSignal(st.ix, st.iz);
    if (lit && st.sign) errs.push(`${label}: STOP sign at a junction with lights (${st.ix},${st.iz})`);
    if (!lit && !(st.sign && hasStopSign(st.ix, st.iz, st.axis))) errs.push(`${label}: stop with neither lights nor sign at (${st.ix},${st.iz})`);
    const q = pts[st.index];
    const dd = Math.hypot(q.x - st.ix, q.z - st.iz);
    if (dd < 16 || dd > 20.5) errs.push(`${label}: stop line ${dd.toFixed(1)} m from its junction (${st.ix},${st.iz})`);
  }
  // Skip the first points (lead from the start pose) for area checks
  for (let i = 3; i < pts.length; i++) {
    const p = pts[i];
    if (inBuildingLot(p)) { errs.push(`${label}: inside building lot at (${p.x.toFixed(0)},${p.z.toFixed(0)})`); break; }
    const m = Math.max(Math.abs(p.x), Math.abs(p.z));
    if (m > CITY_FENCE) {
      const { s, off } = highwayOffset(p.x, p.z);
      // Between the city fence and the ring (inside its inner rail): only on the ramps
      if (off < -14.6) {
        if (Math.min(Math.abs(p.x), Math.abs(p.z)) > HW_RAMP_HALF_WIDTH) { errs.push(`${label}: off the ramp in the countryside at (${p.x.toFixed(0)},${p.z.toFixed(0)})`); break; }
        continue;
      }
      const nearGap = GAPS.some((g) => sDist(g, s) < 21);
      const nearRamp = GAPS.some((g) => sDist(g, s) < 12);
      const nearRest = REST_S.some((r) => sDist(r, s) < 27);
      if (off > 14.2 && !nearRest) { errs.push(`${label}: through the outer rail at (${p.x.toFixed(0)},${p.z.toFixed(0)})`); break; }
      if (off < -14.2 && !nearRamp) { errs.push(`${label}: through the inner rail at (${p.x.toFixed(0)},${p.z.toFixed(0)})`); break; }
      if (Math.abs(off) < 0.6 && !nearGap) { errs.push(`${label}: through the median at (${p.x.toFixed(0)},${p.z.toFixed(0)})`); break; }
      // Direction of travel on the carriageways
      if (path.kind[i] === 'highway' && Math.abs(off) > 2 && Math.abs(off) < 13 && i + 1 < pts.length) {
        const s2 = highwayOffset(pts[i + 1].x, pts[i + 1].z).s;
        let ds = s2 - s;
        if (ds > HIGHWAY_LOOP_LENGTH / 2) ds -= HIGHWAY_LOOP_LENGTH;
        if (ds < -HIGHWAY_LOOP_LENGTH / 2) ds += HIGHWAY_LOOP_LENGTH;
        if (Math.abs(ds) > 0.5 && Math.sign(ds) !== Math.sign(off) && !nearGap) { errs.push(`${label}: wrong way on the ${off > 0 ? 'outer' : 'inner'} carriageway at (${p.x.toFixed(0)},${p.z.toFixed(0)})`); break; }
      }
    }
  }
  return errs;
}

function roadStart(): { x: number; z: number; heading: number } {
  const c = pick([-9, -6, -3, -1, 0, 2, 5, 8]) * BLOCK_SIZE;
  const a = (rnd() - 0.5) * 2 * (CITY_HALF - 30);
  const lane = pick([-7, -2.6, 2.6, 7, 10.6, -10.6]);
  const hs = [0, Math.PI / 2, Math.PI, -Math.PI / 2];
  return rnd() < 0.5 ? { x: a, z: c + lane, heading: pick(hs) } : { x: c + lane, z: a, heading: pick(hs) };
}
function blockStart(): { x: number; z: number; heading: number } {
  for (;;) {
    const bx = pick([-570, -450, -330, -90, -30, 30, 90, 150, 270, 390]);
    const bz = pick([-510, -270, -150, -90, 30, 90, 210, 330]);
    const park = isParkBlock(bx, bz), plaza = isPlazaBlock(bx, bz);
    // pavement ring or inside open blocks
    const r = park || plaza ? 4 + rnd() * 12 : 15.5 + rnd() * 2;
    const ang = rnd() * Math.PI * 2;
    const x = bx + Math.cos(ang) * r, z = bz + Math.sin(ang) * r;
    if (!inBuildingLot({ x, z })) return { x, z, heading: rnd() * Math.PI * 2 };
  }
}
function highwayStart(): { x: number; z: number; heading: number } {
  const s = rnd() * HIGHWAY_LOOP_LENGTH;
  const off = pick([9.6, 3.6, -3.6, -9.6, 6, -6]);
  const p = getHighwayPointAtS(s, off);
  const q = getHighwayPointAtS(s + 1, off);
  let h = Math.atan2(q.x - p.x, q.z - p.z);
  if (off < 0) h += Math.PI; // inner carriageway runs -s
  if (rnd() < 0.15) h += Math.PI; // some wrong-way starts
  return { x: p.x, z: p.z, heading: h };
}
function destination(): P {
  const r = rnd();
  if (r < 0.12) return pick(CHARGING_STATIONS);
  if (r < 0.2) return pick(CURB_CHARGERS);
  if (r < 0.35) return { x: (rnd() - 0.5) * 1180, z: (rnd() - 0.5) * 1180 }; // anywhere (buildings too)
  if (r < 0.55) { const s = roadStart(); return { x: s.x, z: s.z }; }
  if (r < 0.7) { const s = highwayStart(); return { x: s.x, z: s.z }; }
  return { x: pick([-390, -150, 30, 210, 450]) + (rnd() - 0.5) * 20, z: pick([-450, -210, 30, 270, 510]) + (rnd() - 0.5) * 20 };
}

let trips = 0, failures = 0;
const report: string[] = [];
const kinds: [string, () => { x: number; z: number; heading: number }][] = [['road', roadStart], ['block', blockStart], ['highway', highwayStart]];
for (const [kind, gen] of kinds) {
  for (let i = 0; i < Number(process.env.PLANNER_TRIPS || 120); i++) {
    const pose = gen();
    const dest = destination();
    const label = `${kind} (${pose.x.toFixed(0)},${pose.z.toFixed(0)},${(pose.heading * 57).toFixed(0)}°) -> (${dest.x.toFixed(0)},${dest.z.toFixed(0)})`;
    trips++;
    const path = planRoute(pose, dest);
    if (!path) { failures++; report.push(`${label}: no route`); continue; }
    const errs = check(path, label);
    const end = path.pts[path.pts.length - 1];
    // Chargers: the path ends where the terminal can be used
    const st = ALL_CHARGERS.find((s) => s.x === dest.x && s.z === dest.z);
    if (st && Math.hypot(end.x - st.x, end.z - st.z) > chargerRadius(st) - 0.3) errs.push(`${label}: stops ${Math.hypot(end.x - st.x, end.z - st.z).toFixed(1)} m from the ${st.type} terminal`);
    // No absurd detours: at most the Manhattan distance ×1.6 + 300 m, or one lap for highway trips
    const manhattan = Math.abs(pose.x - dest.x) + Math.abs(pose.z - dest.z);
    const cityTrip = Math.max(Math.abs(pose.x), Math.abs(pose.z), Math.abs(dest.x), Math.abs(dest.z)) < 590;
    const maxLen = cityTrip ? manhattan * 1.6 + 300 : HIGHWAY_LOOP_LENGTH + 1500;
    if (path.length > maxLen) errs.push(`${label}: detour ${path.length.toFixed(0)} m for ${manhattan.toFixed(0)} m`);
    if (errs.length) { failures++; report.push(...errs.slice(0, 2)); }
  }
}
// Free roaming
for (let i = 0; i < 150; i++) {
  const pose = i % 3 === 0 ? blockStart() : i % 3 === 1 ? roadStart() : highwayStart();
  trips++;
  const res = planFree(pose, { queuedTurn: pick([null, 'left', 'right']) });
  const label = `free (${pose.x.toFixed(0)},${pose.z.toFixed(0)})`;
  if (!res) { failures++; report.push(`${label}: no path`); continue; }
  const errs = check(res.path, label);
  if (errs.length) { failures++; report.push(...errs.slice(0, 2)); }
}

// Autonomous roaming (autopilot Pro without a waypoint): chains of legs, each
// planned from the end of the previous one and joined without a stop.
let roamLegs = 0;
for (let i = 0; i < Number(process.env.PLANNER_ROAMS || 40); i++) {
  const pose = i % 3 === 0 ? blockStart() : i % 3 === 1 ? roadStart() : highwayStart();
  const label = `roam ${i} (${pose.x.toFixed(0)},${pose.z.toFixed(0)})`;
  trips++;
  let path: LanePath | null = null;
  let err = '';
  for (let leg = 0; leg < 6 && !err; leg++) {
    const from = path ? endPose(path) : pose;
    let next: LanePath | null = null;
    for (let k = 0; k < 6 && !next; k++) next = planRoute(from, pickRoamTarget(from, rnd), { roam: true });
    if (!next) { err = `${label}: no leg ${leg}`; break; }
    if (next.vmax[next.vmax.length - 1] < 1) err = `${label}: leg ${leg} stops at its end`;
    // keep the end of the previous leg so every joint is checked with the next leg
    path = path ? joinPaths(path, Math.max(0, path.pts.length - 60), next) : next;
    roamLegs++;
    const errs = check(path, `${label} leg ${leg}`);
    if (errs.length) err = errs.slice(0, 2).join('\n');
  }
  if (err) { failures++; report.push(err); }
}

// "Take the next exit" on the highway: leaves through the next ramp ahead, no extra lap
const RAMP_CITY = [{ x: 0, z: 600 }, { x: 600, z: 0 }, { x: 0, z: -600 }, { x: -600, z: 0 }];
for (let i = 0; i < 80; i++) {
  const s0 = rnd() * HIGHWAY_LOOP_LENGTH;
  const off = pick([9.6, 3.6, -3.6, -9.6]);
  const p = getHighwayPointAtS(s0, off), q = getHighwayPointAtS(s0 + 1, off);
  const pose = { x: p.x, z: p.z, heading: Math.atan2(q.x - p.x, q.z - p.z) + (off < 0 ? Math.PI : 0) };
  const label = `exit (${pose.x.toFixed(0)},${pose.z.toFixed(0)})`;
  trips++;
  const ex = nextHighwayExit(pose);
  const path = ex && planRoute(pose, ex.target, { roam: true });
  if (!ex || !path) { failures++; report.push(`${label}: no exit route`); continue; }
  const errs = check(path, label);
  const firstCity = path.pts.find((pt) => Math.max(Math.abs(pt.x), Math.abs(pt.z)) < 600);
  if (!firstCity || Math.hypot(firstCity.x - RAMP_CITY[ex.k].x, firstCity.z - RAMP_CITY[ex.k].z) > 30) errs.push(`${label}: does not leave by ramp ${ex.k}`);
  if (path.length > ex.dist + (HW_RADIUS - CITY_HALF) + 210) errs.push(`${label}: ${path.length.toFixed(0)} m for an exit ${ex.dist.toFixed(0)} m ahead`);
  if (errs.length) { failures++; report.push(...errs.slice(0, 2)); }
}

// Starts anywhere along the 600 m ramps, facing the ring or the city, in
// either lane: routes to anywhere, free driving and "take the highway"
{
  const AXES = [{ x: 0, z: 1 }, { x: 1, z: 0 }, { x: 0, z: -1 }, { x: -1, z: 0 }];
  for (let i = 0; i < 120; i++) {
    const a = pick(AXES);
    const along = CITY_HALF + ROAD_HALF + 20 + rnd() * (HW_RADIUS - 40 - CITY_HALF - ROAD_HALF - 20);
    const lat = pick([-7, -2.6, 2.6, 7, 10]);
    const outward = rnd() < 0.5;
    const pose = { x: a.x * along + a.z * lat, z: a.z * along - a.x * lat, heading: Math.atan2(a.x, a.z) + (outward ? 0 : Math.PI) };
    const label = `ramp (${pose.x.toFixed(0)},${pose.z.toFixed(0)}) ${outward ? 'up' : 'down'}`;
    trips++;
    const kind = i % 3;
    const path = kind === 0 ? planRoute(pose, destination()) : kind === 1 ? planFree(pose)?.path ?? null : planHighwayEntry(pose)?.path ?? null;
    if (!path) { failures++; report.push(`${label}: no route (${['route', 'free', 'entry'][kind]})`); continue; }
    const errs = check(path, label);
    if (errs.length) { failures++; report.push(...errs.slice(0, 2)); }
  }
}

// Every kerbside post can be reached (from a street start and from the highway)
for (const st of CURB_CHARGERS) {
  for (const pose of [{ x: -7, z: 150, heading: 0 }, { x: HW_RADIUS + 9.6, z: 300, heading: Math.PI }]) {
    trips++;
    const path = planRoute(pose, st);
    const end = path?.pts[path.pts.length - 1];
    const d = end ? Math.hypot(end.x - st.x, end.z - st.z) : Infinity;
    const errs = path ? check(path, `curb ${st.id}`) : [`curb ${st.id}: no route`];
    if (d > chargerRadius(st) - 0.3) errs.push(`curb ${st.id} (${st.x},${st.z}): ends ${d.toFixed(1)} m away`);
    if (errs.length) { failures++; report.push(...errs.slice(0, 2)); }
  }
}

// STOP signs: every approach from a street or a ramp onto the ring road has
// one, the ring road itself never stops
{
  const stopsOf = (pose: { x: number; z: number; heading: number }, dest: P) => (planRoute(pose, dest) as LanePath).stops;
  const cases: [string, { x: number; z: number; heading: number }, P, string[]][] = [
    ['avenue → boulevard sud', { x: -7, z: 470, heading: 0 }, { x: 150, z: 607 }, ['0,600']],
    ['rue → boulevard est', { x: 470, z: 187, heading: Math.PI / 2 }, { x: 607, z: -150 }, ['600,180']],
    ['boulevard nord sans arrêt', { x: -300, z: -607, heading: Math.PI / 2 }, { x: 250, z: -607 }, []],
    ['autoroute → bretelle sud → ville', (() => {
      const a = getHighwayPointAtS(440, 9.6), b = getHighwayPointAtS(441, 9.6);
      return { x: a.x, z: a.z, heading: Math.atan2(b.x - a.x, b.z - a.z) };
    })(), { x: 7, z: 480 }, ['0,600']],
  ];
  for (const [name, pose, dest, want] of cases) {
    trips++;
    const signs = stopsOf(pose, dest).filter((st) => st.sign).map((st) => `${st.ix},${st.iz}`);
    if (JSON.stringify(signs) !== JSON.stringify(want)) {
      failures++;
      report.push(`STOP ${name}: ${JSON.stringify(signs)} instead of ${JSON.stringify(want)}`);
    }
  }
}

// Town lanes chosen by the rider (Z / X): every lane, both hover lanes (two-way)
// included, gives valid routes that stay in that lane between the junctions
const laneTrips: Record<string, number> = {};
for (const lane of CITY_LANES) {
  if (lane === 'outer') continue;
  laneTrips[lane] = 0;
  for (let i = 0; i < Number(process.env.PLANNER_LANE_TRIPS || 80); i++) {
    const pose = i % 3 === 2 ? highwayStart() : roadStart();
    const dest = destination();
    const label = `${lane} (${pose.x.toFixed(0)},${pose.z.toFixed(0)},${(pose.heading * 57).toFixed(0)}°) -> (${dest.x.toFixed(0)},${dest.z.toFixed(0)})`;
    trips++;
    laneTrips[lane]++;
    const path = i % 4 === 3 ? planFree(pose, { cityLane: lane, queuedTurn: pick([null, 'left', 'right']) })?.path ?? null : planRoute(pose, dest, { cityLane: lane });
    if (!path) { failures++; report.push(`${label}: no route`); continue; }
    const errs = check(path, label);
    // Mid-block straight lane points: at the lane's offset from the centre line
    const want = CITY_LANE_OFFSET[lane];
    let bad = 0, n = 0;
    for (let k = 12; k < path.pts.length - 12; k++) {
      // (not the lead from the start pose, which may be a lane change, nor the arrival)
      if (path.kind[k] !== 'lane' || path.cum[k] < 60 || path.cum[k] > path.length - 30) continue;
      const p = path.pts[k], q = path.pts[k + 1];
      const along = Math.abs(q.x - p.x) > Math.abs(q.z - p.z);
      const lat = along ? p.z : p.x;
      const c = Math.round(lat / BLOCK_SIZE) * BLOCK_SIZE;
      const a = along ? p.x : p.z;
      const rel = ((a % BLOCK_SIZE) + BLOCK_SIZE) % BLOCK_SIZE;
      if (Math.max(Math.abs(p.x), Math.abs(p.z)) > CITY_HALF - 20 || rel < 22 || rel > 38) continue; // mid-block only
      if (path.kind.slice(k - 12, k + 12).some((kk) => kk !== 'lane')) continue;
      n++;
      const heading = Math.atan2(q.x - p.x, q.z - p.z);
      const offRight = along ? (lat - c) * Math.sign(Math.sin(heading)) : -(lat - c) * Math.sign(Math.cos(heading));
      if (Math.abs(offRight - want) > 0.6) bad++;
    }
    if (n > 4 && bad > n * 0.25) errs.push(`${label}: ${bad}/${n} mid-block points off the ${lane} lane`);
    const stDest = i % 4 === 3 ? undefined : ALL_CHARGERS.find((c) => c.x === dest.x && c.z === dest.z);
    const endPt = path.pts[path.pts.length - 1];
    if (stDest && Math.hypot(endPt.x - stDest.x, endPt.z - stDest.z) > chargerRadius(stDest) - 0.3) errs.push(`${label}: stops ${Math.hypot(endPt.x - stDest.x, endPt.z - stDest.z).toFixed(1)} m from the ${stDest.type} terminal`);
    if (errs.length) { failures++; report.push(...errs.slice(0, 2)); }
  }
}
// The lane a rider is in, from its position and heading (autopilot takes over there)
{
  const cases: [number, number, number, CityLane | null][] = [
    [-7, 150, 0, 'outer'], [-2.6, 150, 0, 'inner'], [-11, 150, 0, 'hover'], [10, 150, 0, 'hoverLeft'], [7, 150, 0, 'outer'],
    [150, 11, -Math.PI / 2, 'hoverLeft'], [150, -10, -Math.PI / 2, 'hover'], [150, 2.6, Math.PI / 2, 'inner'], [150, 30, 0, null], [300, 900, 0, null],
  ];
  for (const [x, z, h, want] of cases) {
    trips++;
    const got = cityLaneAt({ x, z, heading: h });
    if (got !== want) { failures++; report.push(`cityLaneAt(${x},${z},${h.toFixed(2)}) = ${got} instead of ${want}`); }
  }
}

console.log(`Planificateur : ${trips - failures}/${trips} trajets valides (dont ${roamLegs} étapes de balade automatique, voies ${JSON.stringify(laneTrips)})`);
if (report.length) console.log(report.slice(0, 40).join('\n'));
assert.equal(failures, 0, `${failures} trajets invalides`);
