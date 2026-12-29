// How to get going again: what a rider standing still for nothing should do.
// Turns on the spot towards a free way, nearest to the road's, then creeps on it.
// Only a lesson for the model (train.py keep --unstick): the game never runs it.
import { guard, reaches, standing } from '../../src/ai/guard';
import type { PilotSense } from '../../src/ai/observation';

/** Free metres a way needs, and those looked at. */
const NEED = 1.6, FAR = 4;
/** Both kept from someone standing there, and the half width kept from obstacles (m): a little more than the guard asks. */
const CLEAR = [0.15, 0.2], WIDE = 0.68;
/** The slow walk it goes at (m/s). */
const WALK = 0.9;

/** null: it has a reason to wait (a red light, somebody going past), or it rides already. */
export function unstick(o: PilotSense): { drive: number; steer: number } | null {
  const { body: b, track: t } = o, v = Math.hypot(b.vx, b.vz);
  if (v > 1.1) return null;
  const left = o.stopAt === null ? Infinity : o.stopAt - o.s;
  if (left < 2.3 || t.length - o.s < 1.5) return null;
  const near = o.movers.map((m) => ({ m, d: Math.hypot(m.x - b.x, m.z - b.z) })).filter((q) => q.d < 9);
  // (someone who moves, or a queue at the light: wait for them)
  if (near.some((q) => !standing(q.m) && (q.m.speed > 0.1 || left < 25))) return null;
  if (left < 25 && near.some((q) => q.d < 5)) return null;
  const way = t.at(o.s + 1), road = Math.atan2(way.hx, way.hz);
  let best = -Infinity, turn = 0, free = 0;
  for (let k = -16; k <= 16; k++) {
    const h = road + (k * Math.PI) / 18, dx = Math.sin(h), dz = Math.cos(h);
    let d = o.ray(dx, dz, FAR, WIDE);
    // (close by: right past them, or the guard holds the board)
    for (const { m, d: at } of near) {
      const r = Math.min(...CLEAR.map((c) => reaches({ ...b, heading: h }, m, c)));
      d = Math.min(d, at < 3 && r < Infinity ? 0 : r);
    }
    // (not off the road)
    for (let s = 0.5; s <= d; s += 0.5) if (Math.abs(t.project(b.x + dx * s, b.z + dz * s, o.s + s, 6, 8).lat) > Math.max(t.halfWidth, Math.abs(o.lat)) + 0.05) d = s - 0.5;
    if (d < NEED) continue;
    const off = Math.atan2(Math.sin(h - b.heading), Math.cos(h - b.heading));
    const score = Math.min(d, FAR) * (0.6 + Math.cos(h - road)) - Math.abs(off) * 0.5;
    if (score > best) [best, turn, free] = [score, off, d];
  }
  if (best === -Infinity) return null;
  // (steer: + to the right; heading: + to the left)
  const steer = Math.max(-1, Math.min(1, -turn * 1.6));
  if (Math.abs(turn) > 0.1) return { drive: -0.3, steer: Math.sign(steer) * Math.max(0.25, Math.abs(steer)) };
  const go = Math.min(WALK, Math.sqrt(free)), drive = v < go - 0.1 ? 0.35 : v > go + 0.1 ? -0.1 : 0.1;
  const why = guard(o, { drive: 0.35, steer }).why;
  return why === 'stop' ? null : { drive, steer };
}
