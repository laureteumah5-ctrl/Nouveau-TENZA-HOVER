// Shared world (online): one player of each world, the host, runs the traffic
// and the NPCs around every player of the world and sends them a few times a
// second as flat lists of numbers (one record per car / NPC, its id first:
// see TrafficSystem / PedestrianSystem `exportShared`). The others show those
// cars and NPCs a little in the past, between the two frames around that
// moment, so they move smoothly; a frame arriving late is bridged by carrying
// the cars on at their speed for a moment.
import { CHASE_FIELDS } from './protocol';

/** How far in the past the others' copy of the world is shown (ms). */
export const WORLD_DELAY = 320;
/** Time between two frames sent by the host (ms). */
export const WORLD_PERIOD = 250;
/** Carrying things on past the last frame: at most this long (ms). */
export const WORLD_EXTRAPOLATE = 450;

const TAU_MRAD = Math.PI * 2000;

export interface RecordLayout {
  fields: number;
  /** Indices interpolated linearly (positions, speeds). */
  lerp: number[];
  /** Index of the heading (mrad), interpolated the short way round. */
  heading: number;
  /** x, z (dm), speed (dm/s): used to carry a record on past the last frame. */
  x: number;
  z: number;
  speed: number;
}

/** The police cars after a player (PlayerPresence.pc). */
export const CHASE_LAYOUT: RecordLayout = { fields: CHASE_FIELDS, lerp: [1, 2, 4], heading: 3, x: 1, z: 2, speed: 4 };

/** Frames of the host, smoothed (records by id, encoded numbers). */
export class RecordBuffer {
  private frames: { at: number; recs: Map<number, number[]> }[] = [];

  /** `keep`: frames kept (more of them when they come faster than WORLD_PERIOD). */
  constructor(private layout: RecordLayout, private keep = 5) {}

  get empty() {
    return this.frames.length === 0;
  }

  clear() {
    this.frames = [];
  }

  push(at: number, flat: number[]) {
    const f = this.layout.fields;
    const recs = new Map<number, number[]>();
    for (let i = 0; i + f <= flat.length; i += f) recs.set(flat[i], flat.slice(i, i + f));
    const last = this.frames[this.frames.length - 1];
    if (last && at <= last.at) at = last.at + 1;
    this.frames.push({ at, recs });
    if (this.frames.length > this.keep) this.frames.shift();
  }

  /** Records at local time `now` (shown WORLD_DELAY in the past). */
  sample(now: number): Map<number, number[]> {
    const out = new Map<number, number[]>();
    const fr = this.frames;
    if (!fr.length) return out;
    const t = now - WORLD_DELAY;
    let b = fr.findIndex((f) => f.at > t);
    if (b === 0) return new Map(fr[0].recs);
    if (b === -1) {
      // Past the last frame: carried on at their speed for a moment
      const last = fr[fr.length - 1];
      const dt = Math.min(WORLD_EXTRAPOLATE, t - last.at) / 1000;
      const { x, z, speed, heading } = this.layout;
      for (const [id, r] of last.recs) {
        const q = r.slice();
        const h = r[heading] / 1000;
        q[x] = r[x] + Math.sin(h) * r[speed] * dt;
        q[z] = r[z] + Math.cos(h) * r[speed] * dt;
        out.set(id, q);
      }
      return out;
    }
    const A = fr[b - 1], B = fr[b];
    const u = (t - A.at) / Math.max(1, B.at - A.at);
    for (const [id, rb] of B.recs) {
      const ra = A.recs.get(id);
      if (!ra) {
        out.set(id, rb.slice());
        continue;
      }
      const q = rb.slice();
      for (const i of this.layout.lerp) q[i] = ra[i] + (rb[i] - ra[i]) * u;
      let dh = rb[this.layout.heading] - ra[this.layout.heading];
      if (dh > TAU_MRAD / 2) dh -= TAU_MRAD;
      if (dh < -TAU_MRAD / 2) dh += TAU_MRAD;
      q[this.layout.heading] = ra[this.layout.heading] + dh * u;
      out.set(id, q);
    }
    return out;
  }
}

/** Heading (rad) → mrad in -π … π. */
export function encodeHeading(h: number): number {
  let a = h % (Math.PI * 2);
  if (a > Math.PI) a -= Math.PI * 2;
  if (a < -Math.PI) a += Math.PI * 2;
  return Math.round(a * 1000);
}

/**
 * Keeps whole records of `fields` numbers, nearest to the players first,
 * until the JSON of the list would pass `budget` bytes (and `max` records).
 */
export function fitRecords(records: { d: number; rec: number[] }[], max: number, budget: number): number[] {
  records.sort((a, b) => a.d - b.d);
  const out: number[] = [];
  let bytes = 2;
  for (const r of records.slice(0, max)) {
    const size = r.rec.reduce((n, v) => n + String(v).length + 1, 0);
    if (bytes + size > budget) break;
    bytes += size;
    for (const v of r.rec) out.push(v);
  }
  return out;
}
