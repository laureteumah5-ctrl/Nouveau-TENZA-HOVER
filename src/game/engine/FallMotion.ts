// Full-body fall, shared by the NPCs and the rider: the body tips over from
// the feet like a falling rod under gravity (slow at first, then faster), the
// knees give way, the arms reach out to break the fall, the body hits the
// ground with a small bounce and lies there, then gets back up (onto the
// hands and knees, then standing).

const G = 9.81;
/** Height of the body's centre of mass (m): the rod's half length. */
const COM = 0.95;
const STEP = 1 / 240;
const TABLE_SEC = 2;
/** Getting up: the last RISE_SEC of the fall. */
export const RISE_SEC = 1.3;
/** Of the rise: on the hands and knees for its first part, then standing up. */
const KNEEL_PART = 0.45;

/** The rider's falls: thrown over the front, knocked onto the back, tipping over to a side. */
export type FallMode = 'front' | 'back' | 'side';

export interface FallFrame {
  /** 0 upright … 1 lying flat (of a quarter turn). */
  tip: number;
  /** Knees giving way (0 … 1). */
  crumple: number;
  /** Arms reaching to the ground ahead of the body (0 … 1). */
  brace: number;
  /** 0 … 1 of the slide along the ground (thrown by the hit). */
  slide: number;
  /** 0 … 1: getting back up. */
  rise: number;
  /** On the hands and knees while getting up (0 … 1). */
  kneel: number;
  /** Just touched the ground (0 … 1, fades out): the impact. */
  hit: number;
}

/** tip (0 … 1) against time, per push strength: a rod on its foot, from upright with a spin. */
const tables = new Map<number, Float32Array>();
function tipTable(w0: number): Float32Array {
  const key = Math.round(w0 * 10) / 10;
  let t = tables.get(key);
  if (t) return t;
  const n = Math.ceil(TABLE_SEC / STEP) + 1;
  t = new Float32Array(n);
  let th = 0.02, w = key;
  let down = false;
  for (let i = 0; i < n; i++) {
    t[i] = th / (Math.PI / 2);
    if (!down) {
      // I = 4/3 m L² about the foot, torque m g L sin θ: θ'' = (3 g / 4 L) sin θ
      w += ((3 * G) / (4 * COM)) * Math.sin(th) * STEP;
      th += w * STEP;
      if (th >= Math.PI / 2) {
        th = Math.PI / 2;
        w = -w * 0.12; // a small bounce off the ground
        down = true;
      }
    } else {
      w += 9 * STEP; // (pulled back down)
      th = Math.min(Math.PI / 2, th + w * STEP);
      if (th >= Math.PI / 2) w = 0;
    }
  }
  tables.set(key, t);
  return t;
}

/** When the body reaches the ground (s), for a push. */
export function groundTime(w0: number): number {
  const t = tipTable(w0);
  for (let i = 0; i < t.length; i++) if (t[i] >= 1) return i * STEP;
  return TABLE_SEC;
}

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (x: number) => {
  const k = clamp01(x);
  return k * k * (3 - 2 * k);
};

/**
 * The fall at `t` s of a fall lasting `total` s (getting up included);
 * `hard` 0 … 1: how hard the hit was (a harder push tips the body faster).
 */
export function fallFrame(t: number, total: number, hard: number): FallFrame {
  const w0 = 0.6 + 2.6 * clamp01(hard);
  const table = tipTable(w0);
  const i = Math.min(table.length - 1, Math.max(0, Math.floor(t / STEP)));
  const tip = table[i];
  const tg = groundTime(w0);
  const crumple = smooth(t / 0.18) * (1 - 0.6 * smooth((t - tg) / 0.4));
  const brace = smooth((tip - 0.25) / 0.55);
  const slide = 1 - Math.exp(-t * 3.2);
  const hit = t >= tg ? Math.max(0, 1 - (t - tg) / 0.25) : 0;
  // Getting up, at the end (not before the body is down)
  const riseStart = Math.max(tg + 0.3, total - RISE_SEC);
  const rise = total > riseStart ? clamp01((t - riseStart) / (total - riseStart)) : 0;
  const f: FallFrame = { tip, crumple, brace, slide, rise: 0, kneel: 0, hit };
  return rise > 0 ? riseInto(f, rise) : f;
}

/** A body lying there (`f`), getting back up: `rise` 0 … 1, onto the hands and knees, then standing. */
export function riseInto(f: FallFrame, rise: number): FallFrame {
  const a = smooth(rise / KNEEL_PART);
  const b = smooth((rise - KNEEL_PART) / (1 - KNEEL_PART));
  f.rise = clamp01(rise);
  // (on the knees the body is upright again: the kneeling pose does the rest)
  f.tip *= 1 - a;
  f.kneel = a * (1 - b);
  f.crumple *= 1 - smooth(rise * 2);
  f.brace *= 1 - a;
  return f;
}

/**
 * Which way a body falls when pushed along (dx, dz) (world), facing `heading`:
 * forwards (on the front) when pushed from behind, else on the back; the body
 * turns a little towards the push as it goes.
 */
export function fallDirection(heading: number, dx: number, dz: number): { yaw: number; back: boolean } {
  const push = Math.atan2(dx, dz);
  let rel = push - heading;
  rel = Math.atan2(Math.sin(rel), Math.cos(rel));
  const back = Math.abs(rel) > Math.PI / 2;
  // (facing the way the body falls for a front fall, away from it for a back fall)
  const yaw = back ? push + Math.PI : push;
  return { yaw, back };
}
