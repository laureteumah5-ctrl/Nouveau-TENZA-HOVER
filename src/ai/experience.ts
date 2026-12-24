// Experiences for TENZA PILOT's next trainings: a few seconds of riding, as the
// observations the pilot itself sees (observation.ts) and what was answered to
// them. An observation is made from the board: no name, no account, no place in
// the world, no time. Shared by the game (which records them, only when the
// player agreed), the server (which checks them again) and the lab.
import { ACT_SIZE, OBS_AT, OBS_SIZE, OBS_VERSION } from './observation';

export const EXP_VERSION = 1;
export const EXP_FRAME = OBS_SIZE + ACT_SIZE;
/** Frames a second, as the pilot decides. */
export const EXP_RATE = 10;
/** Longest and shortest experience (frames). */
export const EXP_MAX = 80;
export const EXP_MIN = 25;

/** Who was riding: the player, TENZA PILOT for the player, an NPC with TENZA PILOT. */
export const EXP_WHO = ['player', 'pilot', 'npc'] as const;
export type ExpWho = (typeof EXP_WHO)[number];
/**
 * What happened. Only `good` and `avoided` rides of players may be shown as
 * examples; the others are mistakes and hard moments: to practise on, never to imitate.
 */
export const EXP_KINDS = ['good', 'avoided', 'hit', 'fall', 'guard', 'takeover', 'stuck'] as const;
export type ExpKind = (typeof EXP_KINDS)[number];

/** Numbers are kept as 16-bit integers: a step of 1/12000, up to ±2.7. */
const SCALE = 12000;

export interface Experience { who: ExpWho; kind: ExpKind; /** n × EXP_FRAME */ frames: Float32Array }
/** As sent and stored: `data` is the packed frames, gzipped, in base64. */
export interface PackedExperience { v: number; obs: number; who: ExpWho; kind: ExpKind; n: number; data: string }

export function toInts(frames: Float32Array): Int16Array {
  const out = new Int16Array(frames.length);
  for (let i = 0; i < frames.length; i++) out[i] = Math.max(-32767, Math.min(32767, Math.round((Number.isFinite(frames[i]) ? frames[i] : 0) * SCALE)));
  return out;
}
export function fromInts(ints: Int16Array): Float32Array {
  const out = new Float32Array(ints.length);
  for (let i = 0; i < ints.length; i++) out[i] = ints[i] / SCALE;
  return out;
}

const LAT = OBS_AT.lat, ALIGNED = OBS_AT.heading, OVER = OBS_AT.goal + 1, STOP = OBS_AT.goal + 2, DRIVE = OBS_SIZE, STEER = OBS_SIZE + 1;

export interface ExpFacts {
  /** m/s; metres off the line at worst; m/s over the limit at worst. */
  meanSpeed: number; maxLat: number; over: number;
  aligned: boolean; ranStop: boolean; reversed: boolean;
  /** Hardest slowing down (m/s²) that something ahead in the way asked for; hardest braking and steering answered. */
  need: number; brake: number; steer: number;
  /** Mean change of the steering per second. */ wobble: number;
  /** Something to learn from: a stop, a bend, someone ahead. */ stop: boolean; bend: boolean; traffic: boolean;
}

/** What the frames themselves say, whoever sent them. */
export function factsOf(f: Float32Array): ExpFacts {
  const n = Math.floor(f.length / EXP_FRAME);
  const r: ExpFacts = { meanSpeed: 0, maxLat: 0, over: -Infinity, aligned: true, ranStop: false, reversed: false, need: 0, brake: 0, steer: 0, wobble: 0, stop: false, bend: false, traffic: false };
  for (let i = 0; i < n; i++) {
    const o = i * EXP_FRAME, v = f[o] * 30;
    r.meanSpeed += v / n;
    r.maxLat = Math.max(r.maxLat, Math.abs(f[o + LAT]) * 4);
    r.over = Math.max(r.over, f[o + OVER] * 10);
    if (f[o + ALIGNED] < 0.6) r.aligned = false;
    if (v < -0.5) r.reversed = true;
    // (1 at the line, more past it: 1 + metres / 100)
    if (f[o + STOP] > 1.012 && v > 1.5) r.ranStop = true;
    if (f[o + STOP] > 0.8) r.stop = true;
    r.brake = Math.max(r.brake, -f[o + DRIVE]);
    r.steer = Math.max(r.steer, Math.abs(f[o + STEER]));
    if (i) r.wobble += (Math.abs(f[o + STEER] - f[o - EXP_FRAME + STEER]) * EXP_RATE) / Math.max(1, n - 1);
    // Where the line goes 14 m ahead: aside from straight on
    if (Math.abs(f[o + OBS_AT.preview + 9]) > 0.12 && Math.abs(f[o + LAT]) < 0.4) r.bend = true;
    // Someone or something right ahead: how hard one has to slow down not to touch it
    const needs = (closing: number, gap: number) => {
      if (closing > 1.5) r.need = Math.max(r.need, (closing * closing) / (2 * Math.max(0.4, gap)));
    };
    for (let m = 0; m < 5; m++) {
      const q = o + OBS_AT.movers + m * 7;
      if (f[q] <= 0) continue;
      const side = f[q + 1] * 10, front = f[q + 2] * 30, closing = -f[q + 4] * 15, wide = f[q + 6] * 1.5 + 0.45;
      if (front < 0.5 || Math.abs(side) > wide) continue;
      if (front < 25) r.traffic = true;
      needs(closing, front - f[q + 5] * 3 - 0.6);
    }
    const ray = f[o + OBS_AT.rays];
    if (ray > 0) needs(v, (1 - ray) * 60);
  }
  return r;
}

/** Why a ride is no example: a red light, too fast, out of its lane, zigzags, too close to something, hardly moving, nothing to learn from it. */
export const EXP_REFUSALS = ['red', 'fast', 'lane', 'wobble', 'close', 'slow', 'plain'] as const;
export type ExpRefusal = (typeof EXP_REFUSALS)[number];
export function verdictOn(f: Float32Array): 'good' | 'avoided' | ExpRefusal {
  if (f.length < EXP_MIN * EXP_FRAME) return 'slow';
  const r = factsOf(f);
  if (r.ranStop) return 'red';
  if (r.over > 2.8) return 'fast';
  if (!r.aligned || r.reversed || r.maxLat > 1.3) return 'lane';
  if (r.wobble > 4) return 'wobble';
  if (r.meanSpeed < 1.2) return 'slow';
  // (nothing was hit, but it was close: handled well, or only lucky)
  if (r.need > 11) return 'close';
  if (r.need > 4.5) return r.brake > 0.35 || r.steer > 0.4 ? 'avoided' : 'close';
  return r.stop || r.bend || r.traffic ? 'good' : 'plain';
}
/** Tells a good ride from a bad one: null when it teaches nothing (or is no example). */
export function judge(f: Float32Array): 'good' | 'avoided' | null {
  const v = verdictOn(f);
  return v === 'good' || v === 'avoided' ? v : null;
}

/** Is this what the game would send? (The network is open to anyone: everything is checked.) */
export function checkHead(o: unknown): o is PackedExperience {
  const p = (o ?? {}) as PackedExperience;
  return p.v === EXP_VERSION && p.obs === OBS_VERSION && (EXP_WHO as readonly unknown[]).includes(p.who) && (EXP_KINDS as readonly unknown[]).includes(p.kind)
    && Number.isInteger(p.n) && p.n >= EXP_MIN && p.n <= EXP_MAX && typeof p.data === 'string' && p.data.length > 40 && p.data.length < 40000 && /^[A-Za-z0-9+/]+=*$/.test(p.data);
}
/** The same for the unpacked numbers; what is called a good ride has to be one. */
export function checkFrames(p: Pick<PackedExperience, 'who' | 'kind' | 'n'>, ints: Int16Array): boolean {
  if (ints.length !== p.n * EXP_FRAME) return false;
  for (let i = 0; i < ints.length; i++) if (Math.abs(ints[i]) > 2.01 * SCALE) return false;
  const f = fromInts(ints);
  for (let i = 0; i < p.n; i++) for (const k of [DRIVE, STEER]) if (Math.abs(f[i * EXP_FRAME + k]) > 1.001) return false;
  if (p.kind === 'good' || p.kind === 'avoided') return p.who === 'player' && judge(f) !== null;
  return true;
}
