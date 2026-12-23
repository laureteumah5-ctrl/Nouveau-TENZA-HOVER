// The line a player was riding, found afterwards from where they went: the
// pilot sees the world from a line, and nobody tells the player's. In the
// city's streets only (lanes on a grid): straight on, and round the corners
// they took. What was seen is then written as the pilot would have seen it.
import { BLOCK_SIZE, CITY_HALF, HOVER_LANE_CENTER, LANE_INNER_CENTER, LANE_OUTER_CENTER, ROAD_HALF } from '../data/world';
import { speedLimitAt } from '../data/speedLimits';
import { lanePos, type LaneState } from '../game/engine/RiderNav';
import { getSignal, hasSignal } from '../game/world/signals';
import type { BoardParams } from '../game/engine/HoverboardPhysics';
import { EXP_FRAME, EXP_MIN } from './experience';
import { OBS_SIZE, buildObservation, type Mover, type PilotBody } from './observation';
import { Track } from './track';
/**
 * The end of an example only serves to know where they were going (frames): a
 * rider slowing down for a corner nobody has seen yet would teach nonsense.
 */
export const AFTER = 20;

/** One moment of a player's ride, kept in memory only: the places in it never leave the device. */
export interface RiddenMoment {
  body: PilotBody; params: BoardParams;
  /** Distances of the pilot's rays (observation.ts castFan). */ rays: number[];
  movers: Mover[];
  /** Where they have to stop now (red light, STOP sign). */ stop: { x: number; z: number } | null;
  drive: number; steer: number;
}

const LANES = [LANE_INNER_CENTER, LANE_OUTER_CENTER, HOVER_LANE_CENTER, -HOVER_LANE_CENTER];
const HALF = 1.7;
/** The stop line before the middle of a junction (m). */
const STOP_LINE = ROAD_HALF + 4.6;
type V = { x: number; z: number };

/** The lane ridden at (x, z), away from the junctions; null: none for sure. */
export function laneAt(x: number, z: number, heading: number): LaneState | null {
  const sx = Math.sin(heading), sz = Math.cos(heading);
  const axis = Math.abs(sx) > 0.9 ? 'x' : Math.abs(sz) > 0.9 ? 'z' : null;
  if (!axis || Math.abs(x) > CITY_HALF || Math.abs(z) > CITY_HALF) return null;
  const dir = ((axis === 'x' ? sx : sz) > 0 ? 1 : -1) as 1 | -1, along = axis === 'x' ? x : z, across = axis === 'x' ? z : x;
  if (Math.abs(along - Math.round(along / BLOCK_SIZE) * BLOCK_SIZE) < ROAD_HALF + 1.5) return null;
  const road = Math.round(across / BLOCK_SIZE) * BLOCK_SIZE, off = axis === 'x' ? (z - road) * dir : (road - x) * dir;
  const laneOff = LANES.reduce((a, b) => (Math.abs(b - off) < Math.abs(a - off) ? b : a));
  return Math.abs(laneOff - off) < HALF ? { axis, dir, road, laneOff } : null;
}
/**
 * Where a player riding at (x, z) has to stop now for a light (null: nowhere).
 * undefined: a crossing whose rule cannot be told afterwards (a STOP sign,
 * flashing lights): not a ride to look at.
 */
export function stopFor(x: number, z: number, heading: number, speed: number, time: number): V | null | undefined {
  const sx = Math.sin(heading), sz = Math.cos(heading), alongX = Math.abs(sx) > Math.abs(sz);
  const s = alongX ? x : z, dir = Math.sign(alongX ? sx : sz) || 1, road = Math.round((alongX ? z : x) / BLOCK_SIZE) * BLOCK_SIZE;
  // The first junction whose line is not more than 4 m behind (past it: gone through)
  const next = dir > 0 ? Math.ceil((s - 4 + STOP_LINE) / BLOCK_SIZE) * BLOCK_SIZE : Math.floor((s + 4 - STOP_LINE) / BLOCK_SIZE) * BLOCK_SIZE;
  const line = next - dir * STOP_LINE, dist = (line - s) * dir;
  if (dist > 60) return null;
  const ix = alongX ? next : road, iz = alongX ? road : next;
  if (!hasSignal(ix, iz)) return dist < 45 ? undefined : null;
  const c = getSignal(ix, iz, alongX ? 'ew' : 'ns', time);
  if (c === 'flash') return dist < 45 ? undefined : null;
  if (c === 'green' || (c === 'yellow' && (speed * speed) / 6.4 > dist + 0.6)) return null;
  return alongX ? { x: line, z } : { x, z: line };
}
const same = (a: LaneState, b: LaneState) => a.axis === b.axis && a.dir === b.dir && a.road === b.road && a.laneOff === b.laneOff;
const fwd = (l: LaneState): V => (l.axis === 'x' ? { x: l.dir, z: 0 } : { x: 0, z: l.dir });
const alongOf = (l: LaneState, p: V) => (l.axis === 'x' ? p.x : p.z);

/** The bend from lane `a` into `b`, starting `d` m before the corner of their lines. */
function bend(a: LaneState, b: LaneState, d: number): V[] {
  const f = fwd(a), g = fwd(b), pa = lanePos(a, 0), pb = lanePos(b, 0);
  const c = a.axis === 'x' ? { x: pb.x, z: pa.z } : { x: pa.x, z: pb.z };
  const out: V[] = [];
  for (let i = 0; i <= 12; i++) {
    const u = i / 12, k0 = (1 - u) * (1 - u) * d, k1 = u * u * d;
    out.push({ x: c.x - f.x * k0 + g.x * k1, z: c.z - f.z * k0 + g.z * k1 });
  }
  return out;
}

/** The line through these lanes one after the other, from a little before `from` to well ahead of the last. */
function lineThrough(lanes: LaneState[], from: V, bends: V[][]): Track {
  const first = lanes[0], last = lanes[lanes.length - 1], pts: V[] = [lanePos(first, alongOf(first, from) - first.dir * 15)];
  for (const b of bends) pts.push(...b);
  const e = pts[pts.length - 1];
  pts.push(lanePos(last, alongOf(last, e) + last.dir * 260));
  return new Track(pts, HALF, (x, z) => speedLimitAt(x, z) / 3.6);
}

/**
 * The ride as observations and answers (n × EXP_FRAME), or null: no line for
 * sure (outside the streets, a change of lane, a U-turn, too short).
 * `toEnd`: the last moments count (someone was hit): the line goes on under them,
 * even when they leave it; otherwise the ride stops where its lane is sure, less AFTER.
 */
export function asSeenByPilot(ride: readonly RiddenMoment[], toEnd = false): Float32Array | null {
  const at = ride.map((m) => laneAt(m.body.x, m.body.z, m.body.heading));
  const i0 = at.findIndex(Boolean);
  if (i0 < 0) return null;
  let i1 = at.length - 1;
  while (!at[i1]) i1--;
  const lanes: LaneState[] = [];
  for (let i = i0; i <= i1; i++) if (at[i] && (!lanes.length || !same(lanes[lanes.length - 1], at[i]!))) lanes.push(at[i]!);
  for (let i = 1; i < lanes.length; i++) if (lanes[i].axis === lanes[i - 1].axis) return null;
  if (lanes.length > 4) return null;
  // Each corner: as wide as they took it
  const bends = lanes.slice(1).map((b, i) => {
    const a = lanes[i], c = bend(a, b, 0)[0], near = ride.filter((m) => Math.hypot(m.body.x - c.x, m.body.z - c.z) < 26);
    let best = bend(a, b, 3), least = Infinity;
    for (const d of [3, 4.5, 6.5, 9, 12, 16, 20]) {
      const l = bend(a, b, d), t = new Track([{ x: l[0].x - fwd(a).x * 30, z: l[0].z - fwd(a).z * 30 }, ...l, { x: l[12].x + fwd(b).x * 30, z: l[12].z + fwd(b).z * 30 }], HALF, 10);
      const off = near.reduce((s, m) => s + Math.abs(t.project(m.body.x, m.body.z, t.length / 2, 200, 200).lat), 0);
      if (off < least) [best, least] = [l, off];
    }
    return best;
  });
  const track = lineThrough(lanes, ride[i0].body, bends);
  const out: Float32Array[] = [];
  let s = 15, last = i0 ? { drive: ride[i0 - 1].drive, steer: ride[i0 - 1].steer } : { drive: 0, steer: 0 };
  for (let i = i0; i < (toEnd ? ride.length : Math.min(i1 + 1, ride.length - AFTER)); i++) {
    const m = ride[i], pos = track.project(m.body.x, m.body.z, s, 12, 15);
    // (an accident often ends off the road: seen as far as an observation can tell)
    if (Math.abs(pos.lat) > (toEnd ? 8 : HALF * 2)) return null;
    s = pos.s;
    let ray = 0;
    const row = new Float32Array(EXP_FRAME), stop = m.stop ? track.project(m.stop.x, m.stop.z, s, 4, 90) : null;
    buildObservation({
      body: m.body, params: m.params, track, s, lat: pos.lat, stopAt: stop && Math.abs(stop.lat) < 6 ? stop.s : null, final: false,
      last, movers: m.movers, ray: () => m.rays[ray++],
    }, row);
    row[OBS_SIZE] = m.drive;
    row[OBS_SIZE + 1] = m.steer;
    last = { drive: m.drive, steer: m.steer };
    out.push(row);
  }
  if (out.length < EXP_MIN) return null;
  const f = new Float32Array(out.length * EXP_FRAME);
  out.forEach((r, i) => f.set(r, i * EXP_FRAME));
  return f;
}
