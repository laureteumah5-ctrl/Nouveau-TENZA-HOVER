// Rides for the TENZA app's Trips screen, as pure functions: a ride starts when
// the rider gets on the board and ends when they get off (or the game ends).
// The recorder is fed the engine's ticks (deltas: distance, battery, money,
// play time) and samples the trace by distance, so nothing is created per frame.
// Tested by scripts/test-phone.ts.
import type { Trip } from '../types';

export const TRIPS_MAX = 30;
export const TRIP_POINTS_MAX = 60;
/** Shorter than this is not a ride (a hop on and off). */
const MIN_KM = 0.05;
const MIN_SEC = 5;
/** Trace: a point every this many metres, doubled each time the raw trace gets long. */
const STEP_M = 25;
const RAW_MAX = 120;

export interface TripRecorder {
  at: number;
  boardId: number;
  sec: number;
  km: number;
  maxKmh: number;
  energyKm: number;
  earned: number;
  path: [number, number][];
  step: number;
  lastX: number;
  lastZ: number;
}

/** What a tick of the engine brings (see SimTick: deltas since the last one). */
export interface TripTick {
  x: number;
  z: number;
  speedKmh: number;
  distanceKm: number;
  batteryUsedKm: number;
  moneyEarned: number;
  playSeconds: number;
}

export function startTrip(boardId: number, x: number, z: number, now: number): TripRecorder {
  return { at: now, boardId, sec: 0, km: 0, maxKmh: 0, energyKm: 0, earned: 0, path: [[Math.round(x), Math.round(z)]], step: STEP_M, lastX: x, lastZ: z };
}

/** One tick of the ride (the recorder is changed in place). */
export function tripTick(r: TripRecorder, t: TripTick): void {
  r.sec += Math.max(0, t.playSeconds);
  r.km += Math.max(0, t.distanceKm);
  r.maxKmh = Math.max(r.maxKmh, t.speedKmh);
  r.energyKm += t.batteryUsedKm;
  if (t.moneyEarned > 0) r.earned += t.moneyEarned;
  if (Math.hypot(t.x - r.lastX, t.z - r.lastZ) >= r.step) {
    r.path.push([Math.round(t.x), Math.round(t.z)]);
    r.lastX = t.x;
    r.lastZ = t.z;
    if (r.path.length > RAW_MAX) {
      // long ride: keep every other point, sample half as often
      r.path = r.path.filter((_, i) => i % 2 === 0 || i === r.path.length - 1);
      r.step *= 2;
    }
  }
}

/** At most `max` points, evenly spread, the first and the last kept. */
export function simplifyPath(pts: readonly [number, number][], max = TRIP_POINTS_MAX): [number, number][] {
  if (pts.length <= max) return pts.map((p) => [p[0], p[1]]);
  const out: [number, number][] = [];
  for (let i = 0; i < max; i++) {
    const p = pts[Math.round((i * (pts.length - 1)) / (max - 1))];
    out.push([p[0], p[1]]);
  }
  return out;
}

/** The ride, once the rider gets off (null when it was too short to count). */
export function finishTrip(r: TripRecorder, x: number, z: number): Trip | null {
  if (r.km < MIN_KM || r.sec < MIN_SEC) return null;
  const path = [...r.path];
  const last = path[path.length - 1];
  if (!last || Math.hypot(last[0] - x, last[1] - z) > 2) path.push([Math.round(x), Math.round(z)]);
  const round = (v: number, k: number) => Math.round(v * k) / k;
  return {
    at: r.at,
    durationSec: Math.round(r.sec),
    boardId: r.boardId,
    distanceKm: round(r.km, 1000),
    avgKmh: round(r.km / (r.sec / 3600), 10),
    maxKmh: round(r.maxKmh, 10),
    energyKm: round(Math.max(0, r.energyKm), 100),
    earned: round(r.earned, 100),
    path: simplifyPath(path),
  };
}

/** The log with the new ride first (30 at most). */
export function addTrip(log: readonly Trip[] | undefined, trip: Trip): Trip[] {
  return [trip, ...(log || [])].slice(0, TRIPS_MAX);
}

/** The trip log from a save. */
export function sanitizeTripLog(v: unknown): Trip[] {
  if (!Array.isArray(v)) return [];
  const fin = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
  const out: Trip[] = [];
  for (const e of v) {
    if (typeof e !== 'object' || e === null) continue;
    const r = e as Record<string, unknown>;
    if (!fin(r.at) || !fin(r.durationSec) || !fin(r.boardId) || !fin(r.distanceKm) || !fin(r.avgKmh) || !fin(r.maxKmh)) continue;
    const path = Array.isArray(r.path)
      ? (r.path.filter((p) => Array.isArray(p) && p.length === 2 && fin(p[0]) && fin(p[1])) as [number, number][]).slice(0, TRIP_POINTS_MAX)
      : [];
    out.push({
      at: r.at,
      durationSec: Math.max(0, r.durationSec),
      boardId: Math.round(r.boardId),
      distanceKm: Math.max(0, r.distanceKm),
      avgKmh: Math.max(0, r.avgKmh),
      maxKmh: Math.max(0, r.maxKmh),
      energyKm: fin(r.energyKm) ? Math.max(0, r.energyKm) : 0,
      earned: fin(r.earned) ? Math.max(0, r.earned) : 0,
      path,
    });
    if (out.length >= TRIPS_MAX) break;
  }
  return out;
}

const DAY_MS = 86400000;
/** Midnight (local time) of the day of `ms`. */
export const dayStart = (ms: number) => {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

/** Distance, riding time and number of rides since `fromMs`. */
export function tripTotals(log: readonly Trip[] | undefined, fromMs: number): { km: number; sec: number; count: number } {
  let km = 0, sec = 0, count = 0;
  for (const t of log || []) {
    if (t.at < fromMs) continue;
    km += t.distanceKm;
    sec += t.durationSec;
    count++;
  }
  return { km, sec, count };
}

/** Km ridden on each of the last `days` days (oldest first, today last). */
export function dailyKm(log: readonly Trip[] | undefined, nowMs: number, days = 7): number[] {
  const today = dayStart(nowMs);
  const out = new Array<number>(days).fill(0);
  for (const t of log || []) {
    const i = days - 1 - Math.round((today - dayStart(t.at)) / DAY_MS);
    if (i >= 0 && i < days) out[i] += t.distanceKm;
  }
  return out;
}

/** The ride being made (App records it; the TENZA app reads it at its own pace). */
export const liveTrip: { current: TripRecorder | null } = { current: null };
