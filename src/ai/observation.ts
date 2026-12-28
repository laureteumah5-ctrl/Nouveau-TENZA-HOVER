// What a pilot sees (TENZA PILOT AI). The training lab and the game both build
// it here, so the model meets in the game exactly what it was trained on.
// Everything is seen from the board and scaled to about -1 … 1; nothing says
// who rides (player or NPC) nor where in the world.
import { steerSpeedFactor, sureBrakes, type BoardParams } from '../game/engine/HoverboardPhysics';
import { DISTANCE, leadOf, wantedGap } from './follow';
import type { Track } from './track';

/** Changes whenever the layout below does: a model only runs with the layout it learnt. */
export const OBS_VERSION = 1;

/** Distances (m) at which the line ahead is looked at; they stretch with speed (see `ahead`). */
const PREVIEW = [2, 5, 9, 14, 21, 31, 46, 70];
/** Directions of the 16 obstacle rays (rad, + to the right) and their reach (m). */
const RAYS: [number, number][] = [
  [0, 60], [-0.06, 40], [0.06, 40], [-0.16, 30], [0.16, 30], [-0.32, 24], [0.32, 24], [-0.6, 16], [0.6, 16],
  [-1, 10], [1, 10], [-1.57, 6], [1.57, 6], [-2.4, 6], [2.4, 6], [Math.PI, 8],
];
const MOVERS = 5;
const MOVER_RANGE = 70;

const N_STATE = 16, N_LINE = 5, N_GOAL = 6;
/** Where the groups start in an observation (what sorts the experiences reads them). */
export const OBS_AT = { lat: N_STATE + 1, heading: N_STATE + 2, preview: N_STATE + N_LINE, goal: N_STATE + N_LINE + PREVIEW.length * 3, rays: N_STATE + N_LINE + PREVIEW.length * 3 + N_GOAL, movers: N_STATE + N_LINE + PREVIEW.length * 3 + N_GOAL + RAYS.length } as const;
/** The rays' distances from a board, in the order an observation asks for them. */
export function castFan(heading: number, ray: PilotSense['ray']): number[] {
  const sin = Math.sin(heading), cos = Math.cos(heading);
  return RAYS.map(([a, reach]) => {
    const ca = Math.cos(a), sa = Math.sin(a);
    return ray(sin * ca - cos * sa, cos * ca + sin * sa, reach);
  });
}
export const OBS_SIZE = N_STATE + N_LINE + PREVIEW.length * 3 + N_GOAL + RAYS.length + MOVERS * 7;
/** Since version 3 a pilot also sees, after all this, the distance it is asked to keep and whoever is in front (`observeAll`). */
export const OBS_FULL = OBS_SIZE + 4;
/** How many numbers the pilots of each layout read: always the first ones (an earlier pilot still rides). */
export const LAYOUTS: Record<number, number> = { [OBS_VERSION]: OBS_SIZE, 2: OBS_FULL };
export const layoutOf = (size: number) => Number(Object.keys(LAYOUTS).find((v) => LAYOUTS[+v] === size) ?? NaN);
/** What the pilot answers: [drive, steer], each -1 … 1 (drive: + throttle, - brake; steer: + right). */
export const ACT_SIZE = 2;

/** Anything that moves: a vehicle, a rider, someone on foot. */
export interface Mover { x: number; z: number; heading: number; speed: number; /** half length and half width (m) */ hl: number; hw: number }

export interface PilotBody {
  x: number; z: number; heading: number; vx: number; vz: number; yawRate: number;
  balance: number; balanceVel: number; lateralG: number; pitch: number; airborne: boolean;
}

export interface PilotSense {
  body: PilotBody;
  params: BoardParams;
  track: Track;
  /** Where the board is on the track. */
  s: number;
  lat: number;
  /** Where it has to stop next (m along the track: red light, STOP sign), or null. */
  stopAt: number | null;
  /** The track ends at the destination (false: more road follows). */
  final: boolean;
  /** Last answer given. */
  last: { drive: number; steer: number };
  movers: readonly Mover[];
  /** Metres to keep behind whoever is in front (the player's setting; none said: the game's usual 20). */
  distance?: number;
  /** Distance to the first fixed obstacle from the board (or from x, z) along a direction (Infinity: none), for a body of radius `r`. */
  ray: (dx: number, dz: number, reach: number, r?: number, x?: number, z?: number) => number;
}

const clamp = (v: number, m = 1) => (v > m ? m : v < -m ? -m : v);

/** How far ahead (m) preview point `i` is, at speed v (m/s): 1 × when slow, up to 3 × at 120 km/h. */
export const ahead = (i: number, v: number) => PREVIEW[i] * (1 + Math.min(2, Math.max(0, v) / 16.7));

interface Near { m: Mover; d: number }
const near: Near[] = [];

export function buildObservation(o: PilotSense, out: Float32Array, at = 0): void {
  const { body: b, params: p, track: t } = o;
  const sin = Math.sin(b.heading), cos = Math.cos(b.heading);
  // forward (sin, cos); right (-cos, sin)
  const vF = b.vx * sin + b.vz * cos, vR = -b.vx * cos + b.vz * sin;
  let k = at;

  // --- The board and its state
  out[k++] = clamp(vF / 30, 2);
  out[k++] = clamp(vF / Math.max(1, p.maxSpeed), 1.5);
  out[k++] = clamp(vR / 5, 2);
  out[k++] = clamp(b.yawRate / 2, 2);
  out[k++] = clamp(b.balance / Math.max(0.1, p.balanceTolerance), 2);
  out[k++] = clamp(b.balanceVel / 3, 2);
  out[k++] = clamp(b.lateralG, 2);
  out[k++] = clamp(b.pitch * 3);
  out[k++] = b.airborne ? 1 : 0;
  out[k++] = clamp(p.maxSpeed / 50, 2);
  out[k++] = clamp(p.accel / 12, 2);
  out[k++] = clamp(sureBrakes(p) / 15, 2);
  out[k++] = clamp((p.steerRate * steerSpeedFactor(Math.abs(vF))) / 3, 2);
  out[k++] = clamp(p.grip / 9, 2);
  out[k++] = o.last.drive;
  out[k++] = o.last.steer;

  // --- The line under it
  const here = t.at(o.s);
  const hF = here.hx * sin + here.hz * cos, hR = -here.hx * cos + here.hz * sin;
  out[k++] = clamp(o.lat / t.halfWidth, 2);
  out[k++] = clamp(o.lat / 4, 2);
  out[k++] = hF;
  out[k++] = hR;
  out[k++] = clamp(t.halfWidth / 6, 2);
  // … and ahead: where it goes, and the speed it allows there
  for (let i = 0; i < PREVIEW.length; i++) {
    const d = ahead(i, vF), q = t.at(o.s + d);
    const dx = q.x - b.x, dz = q.z - b.z;
    out[k++] = clamp((-dx * cos + dz * sin) / d, 2);
    out[k++] = clamp((dx * sin + dz * cos) / d, 2);
    out[k++] = clamp(t.speedAt(o.s + d, p.steerRate) / 30, 2);
  }

  // --- Speed allowed here, the next stop, the destination
  const limit = t.speedAt(o.s, p.steerRate);
  const vStop = (d: number) => Math.sqrt(2 * sureBrakes(p) * 0.45 * Math.max(0, d));
  out[k++] = clamp(limit / 30, 2);
  out[k++] = clamp((vF - limit) / 10, 2);
  const stop = o.stopAt === null ? Infinity : o.stopAt - o.s;
  out[k++] = stop < 100 ? 1 - Math.max(-0.2, stop / 100) : 0;
  out[k++] = stop < 100 ? clamp((vF - vStop(stop)) / 10, 2) : -2;
  const end = o.final ? t.length - o.s : Infinity;
  out[k++] = end < 100 ? 1 - end / 100 : 0;
  out[k++] = end < 100 ? clamp((vF - vStop(end)) / 10, 2) : -2;

  // --- Fixed obstacles: 1 touching, 0 nothing within reach
  for (const [a, reach] of RAYS) {
    const ca = Math.cos(a), sa = Math.sin(a);
    const d = o.ray(sin * ca - cos * sa, cos * ca + sin * sa, reach);
    out[k++] = d < reach ? 1 - d / reach : 0;
  }

  // --- What moves, nearest first
  near.length = 0;
  for (const m of o.movers) {
    const d = Math.hypot(m.x - b.x, m.z - b.z);
    if (d < MOVER_RANGE) near.push({ m, d });
  }
  near.sort((u, v) => u.d - v.d);
  for (let i = 0; i < MOVERS; i++) {
    const n = near[i];
    if (!n) {
      for (let j = 0; j < 7; j++) out[k++] = 0;
      continue;
    }
    const { m, d } = n;
    const dx = m.x - b.x, dz = m.z - b.z;
    const wx = m.speed * Math.sin(m.heading) - b.vx, wz = m.speed * Math.cos(m.heading) - b.vz;
    out[k++] = 1 - d / MOVER_RANGE;
    out[k++] = clamp((-dx * cos + dz * sin) / 10, 2);
    out[k++] = clamp((dx * sin + dz * cos) / 30, 2);
    out[k++] = clamp((-wx * cos + wz * sin) / 10, 2);
    out[k++] = clamp((wx * sin + wz * cos) / 15, 2);
    out[k++] = clamp(m.hl / 3, 2);
    out[k++] = clamp(m.hw / 1.5, 2);
  }
}

/** The whole view: the observation above, then the distance asked for here, whoever is in front, how far off that is. */
export function observeAll(o: PilotSense, out: Float32Array, at = 0): void {
  buildObservation(o, out, at);
  const b = o.body, v = Math.max(0, b.vx * Math.sin(b.heading) + b.vz * Math.cos(b.heading));
  const want = wantedGap(o.distance ?? DISTANCE.usual, v), lead = leadOf(o);
  let k = at + OBS_SIZE;
  out[k++] = want / DISTANCE.max;
  out[k++] = lead ? 1 - lead.gap / 100 : 0;
  // (nobody: as if far behind)
  out[k++] = lead ? clamp((lead.gap - want) / want, 1) : 1;
  out[k++] = lead ? clamp((lead.speed - v) / 10, 2) : 0;
}
