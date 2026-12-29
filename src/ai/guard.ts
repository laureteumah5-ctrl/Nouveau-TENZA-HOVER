// The guard of the pilot (TENZA PILOT AI): plain rules between the model and the
// board. The model drives; the guard only takes speed off, when what is ahead
// can no longer be met with a firm braking: someone or a vehicle in the way, an
// obstacle, a stop line, a bend. It never speeds up and never steers. The lab
// trains and marks the pilots with it, the game runs the very same one.
import { sureBrakes } from '../game/engine/HoverboardPhysics';
import type { PilotAnswer } from './PilotMind';
import type { PilotSense } from './observation';

export type GuardReason = 'mover' | 'obstacle' | 'stop' | 'bend' | 'edge' | 'speed';
export interface Guarded extends PilotAnswer { /** what it braked for (null: the model's own answer) */ why: GuardReason | null }

/** Shares of the board's braking it counts on, by what it brakes for. */
const FIRM = { mover: 0.5, obstacle: 0.6, stop: 0.55, bend: 0.55, speed: 0.4 };
/** Over the limit (m/s): 5 km/h are tolerated, it brakes a little before. */
export const TOLERANCE = 5 / 3.6;
const OVER = 3 / 3.6;
/** Past someone on foot: metres free beside them from which any speed will do; under that, m/s at 0.2 m, and more for each metre. */
const BESIDE = { free: 1.3, least: 5, more: 9 };
/** Someone walking near: metres kept free from them on the curve the board is on (more for each m/s), looked at this long ahead (s). */
const ONTO = { clear: 0.2, more: 0.03, ahead: 1.2 };
/** The same for people standing and riders side by side: above this speed (m/s; slower, SLIP is enough), riders from this far behind to this far ahead (m; `cut`: when we are the one closing in). */
const SWERVE = { from: 2.5, behind: -0.3, abreast: 3.5, cut: -1.5 };
/** Past a rider: metres free beside them from which any speed will do; under that, m/s more than theirs, and more for each metre (seconds before the brakes bite). */
const PASS = { free: 2.2, least: 2, more: 3, late: 0.15 };
/** Going past a vehicle: beside it (this far past its ends, m) and moving over towards it, however slowly: this far kept from it (m). */
const PASSING = { ends: 2, clear: 0.08 };
/** Half the width of a lane where someone waits in a queue (m). */
const QUEUE = 1.9;
/** Half the width of the way kept clear (m): the rider's body and a margin. */
const CLEAR = { mover: 0.55 + 0.3, obstacle: 0.62 };
/** Past someone standing in the lane: at a slow walk, this far from them (m), once the board points beside them. (It used to be held there for ever.) */
const SLIP = { speed: 1, body: 0.55, clear: 0.14 };
/** A vehicle beside us or this far behind (m) that cuts across our way at this speed or more (m/s). */
const ABREAST = { back: 10, across: 4 };
/** Someone on foot who does not move. */
export const standing = (m: PilotSense['movers'][number]) => Math.abs(m.speed) < 0.1 && m.hl < 0.6;

export function guard(o: PilotSense, a: PilotAnswer): Guarded {
  const { body: b, params: p, track: t } = o, sure = sureBrakes(p);
  const fx = Math.sin(b.heading), fz = Math.cos(b.heading);
  const v = b.vx * fx + b.vz * fz;
  if (v < 0.3) {
    // Standing still: no setting off into someone right in front, nor over the line
    if (a.drive > 0 && o.stopAt !== null && o.stopAt - o.s < 0.5) return { drive: 0, steer: a.steer, why: 'stop' };
    // (creeping already: held, or it glides on into them)
    const near = a.drive > 0 ? moverCap(o, v) : Infinity;
    if (near < 0.3) return { drive: v > 0.03 ? -0.4 : 0, steer: a.steer, why: 'mover' };
    // (setting off past them: a strong board is at 5 km/h before the next answer)
    const most = (near - v) / Math.max(1, p.accel * 0.1);
    return a.drive > most ? { drive: most, steer: a.steer, why: 'mover' } : { ...a, why: null };
  }
  let cap = Infinity, why: GuardReason | null = null;
  const limit = (c: number, w: GuardReason) => {
    if (c < cap) {
      cap = c;
      why = w;
    }
  };
  const stopping = (d: number, w: keyof typeof FIRM) => Math.sqrt(2 * sure * FIRM[w] * Math.max(0, d));

  limit(moverCap(o, v), 'mover');
  if (o.stopAt !== null) limit(stopping(o.stopAt - o.s - 0.4, 'stop'), 'stop');
  if (o.final) limit(Math.max(0.8, stopping(t.length - o.s - 0.4, 'stop')), 'stop');
  // Bends: a little over what the road allows is the model's business
  // (it answers 10 times a second, and brakes less well downhill)
  const early = 3 + v * 0.2, reach = (v * v) / (2 * sure * FIRM.speed) + early + 4;
  for (let d = 0; d < reach; d += 2) {
    limit(Math.sqrt((t.speedAt(o.s + d, p.steerRate) * 1.1 + 0.3) ** 2 + 2 * sure * FIRM.bend * d), 'bend');
    // (a lower limit ahead: down to it by the sign)
    limit(Math.sqrt((t.limitAt(o.s + d) + OVER) ** 2 + 2 * sure * FIRM.speed * Math.max(0, d - early)), 'speed');
  }
  // Fixed obstacles on the curve the board is on now
  limit(Math.max(0.7, stopping(clearAhead(o, v) - 0.35, 'obstacle')), 'obstacle');
  // On its way off the road: slowly, until it is back
  if (Math.abs(o.lat) > t.halfWidth) limit(2.2, 'edge');

  if (v <= cap) {
    // (a strong board gains 7 km/h before the next answer: no more throttle than up to the limit)
    // (nor just before a sign that lowers it)
    const most = Math.max(0, (Math.min(t.limitAt(o.s), t.limitAt(o.s + 1.5 + v * 0.2)) + OVER - v) / Math.max(1, p.accel * 0.1));
    // (nor past someone close by)
    const past = why === 'mover' && cap < SWERVE.from ? (cap - v) / Math.max(1, p.accel * 0.1) : Infinity;
    if (past < most && a.drive > past) return { drive: past, steer: a.steer, why: 'mover' };
    return a.drive > most ? { drive: most, steer: a.steer, why: 'speed' } : { ...a, why: null };
  }
  const brake = Math.min(1, 0.25 + ((v - cap) * 4) / p.brakeDecel);
  return a.drive <= -brake ? { ...a, why: null } : { drive: -brake, steer: a.steer, why };
}

/**
 * The least of it, for the player's autopilot when it rides alone (going round
 * somebody, changing lanes): it brakes for whoever the curve it is on goes
 * onto, both going on as they do, and leaves all the rest to it.
 */
export function lookout(o: PilotSense, a: PilotAnswer): Guarded {
  const { body: b, params: p } = o, v = b.vx * Math.sin(b.heading) + b.vz * Math.cos(b.heading);
  if (v < 0.3) return { ...a, why: null };
  let cap = Infinity;
  for (const m of o.movers) {
    if (Math.hypot(m.x - b.x, m.z - b.z) > m.hl + 2 + (v + m.speed) * ONTO.ahead) continue;
    cap = Math.min(cap, Math.sqrt(2 * sureBrakes(p) * FIRM.mover * Math.max(0, onto(b, m, v, 0.1) - 0.3)));
  }
  if (v <= cap) return { ...a, why: null };
  const brake = Math.min(1, 0.25 + ((v - cap) * 4) / p.brakeDecel);
  return a.drive <= -brake ? { ...a, why: null } : { drive: -brake, steer: a.steer, why: 'mover' };
}

/** Free metres along the arc the board is turning on (up to its braking distance). */
function clearAhead(o: PilotSense, v: number): number {
  const b = o.body, far = (v * v) / (2 * sureBrakes(o.params) * FIRM.obstacle) + 1.5;
  // (yawRate: + to the left, as the heading)
  const bend = Math.max(-0.4, Math.min(0.4, b.yawRate / Math.max(1.5, v)));
  let h = Math.atan2(b.vx, b.vz), x = b.x, z = b.z;
  for (let d = 0; d < far; ) {
    const step = Math.min(far - d, Math.abs(bend) < 0.01 ? far : 2.5);
    h += (bend * step) / 2;
    const hit = o.ray(Math.sin(h), Math.cos(h), step, CLEAR.obstacle, x, z);
    if (hit < step) return d + hit;
    x += Math.sin(h) * step;
    z += Math.cos(h) * step;
    h += (bend * step) / 2;
    d += step;
  }
  return Infinity;
}

/** The speed at which nobody ahead gets hit: they go on as they do, the board follows its lane. */
function moverCap(o: PilotSense, v: number): number {
  const { body: b, params: p, track: t } = o;
  const decel = sureBrakes(p) * FIRM.mover;
  let cap = Infinity;
  for (const m of o.movers) {
    const dx = m.x - b.x, dz = m.z - b.z;
    // (in a tight bend, nearer across it than along the road)
    const straight = Math.hypot(dx, dz);
    if (straight > 70) continue;
    // Beside someone standing there, and turning towards them: a corner of them is still on the way when they are already behind
    if (straight < 3 && standing(m)) {
      const near = Math.min(reaches(b, m, 0.03), onto(b, m, v, 0.05));
      // (it still rolls until the next answer)
      if (near < 1.5) cap = Math.min(cap, Math.sqrt(2 * decel * Math.max(0, near - 0.1 - v * 0.1)));
    }
    // Someone walking close by, and the curve the board is on goes onto them (the way out of a tight bend): behind them, never past them
    // (standing still, and they come from behind: held there, they walked into our back)
    const ahead = dx * Math.sin(b.heading) + dz * Math.cos(b.heading), behind = v < 0.5 && ahead < -0.3;
    if (straight < 3 + v * ONTO.ahead && m.hl < 0.6 && m.speed < 2.5 && !standing(m) && !behind) cap = Math.min(cap, Math.sqrt(2 * decel * Math.max(0, onto(b, m, v) - 0.3)));
    const pos = t.project(m.x, m.z, o.s + 15, 25, 60);
    const ds = pos.s - o.s;
    // Drifting sideways onto someone standing there, or onto a rider beside us (the one a little behind gives way): the lane says "beside", the curve says "onto"
    if (m.hl < 0.6 && straight < 3 + v * ONTO.ahead) {
      // (coming back from the edge onto someone a little behind: they cannot give way in time; they may brake for us, and still be there when we come)
      const w = t.at(o.s), side = Math.sign(pos.lat - o.lat), ours = (-b.vx * w.hz + b.vz * w.hx) * side, theirs = m.speed * (Math.sin(m.heading) * w.hz - Math.cos(m.heading) * w.hx) * side;
      const closing = ours > 0.5 && ours > theirs;
      const rider = m.speed >= 1 && ds > (closing ? SWERVE.cut : SWERVE.behind) && ds < SWERVE.abreast;
      if (rider || (standing(m) && v > SWERVE.from)) {
        const near = rider ? Math.min(onto(b, m, v), onto(b, { ...m, speed: m.speed * 0.6 }, v)) : onto(b, m, v);
        cap = Math.min(cap, Math.max(rider ? 0.5 : SWERVE.from, Math.sqrt(2 * decel * Math.max(0, near - 0.3))));
      }
    }
    // Moving back over onto a vehicle still beside us: behind it, not into its side
    if (m.hl >= 0.6 && Math.abs(ds) < m.hl + PASSING.ends) {
      const w = t.at(o.s), side = Math.sign(pos.lat - o.lat);
      if ((-b.vx * w.hz + b.vz * w.hx) * side > 0) cap = Math.min(cap, Math.sqrt(2 * decel * Math.max(0, onto(b, m, v, PASSING.clear) - 0.3)));
    }
    if (ds < -ABREAST.back) continue;
    const h = t.at(pos.s);
    const mvx = m.speed * Math.sin(m.heading), mvz = m.speed * Math.cos(m.heading);
    const way = mvx * h.hx + mvz * h.hz, along = Math.max(0, way), across = -mvx * h.hz + mvz * h.hx;
    // (beside or behind us: only what cuts across fast, slanting forward, and comes out in front)
    if (ds < 0 && (way < 1 || Math.abs(across) < ABREAST.across || m.hl < 1)) continue;
    // Its outline seen along the road and across it
    const cos = Math.abs(Math.sin(m.heading) * h.hx + Math.cos(m.heading) * h.hz), sin = Math.sqrt(Math.max(0, 1 - cos * cos));
    // (waiting at the light or the STOP sign ahead, as we have to: behind them, never past them in the lane)
    const queue = o.stopAt !== null && standing(m) && m.hl < 1 && pos.s < o.stopAt + 1 && Math.sin(m.heading) * h.hx + Math.cos(m.heading) * h.hz > 0.7;
    const long = m.hl * cos + m.hw * sin, wide = queue ? QUEUE : m.hw * cos + m.hl * sin + CLEAR.mover;
    // From now until the board has gone past it
    const gap = Math.min(ds, straight) - long - 0.55, late = Math.min(3.5, (ds + long + 0.6) / Math.max(1.2, v - along * 0.8));
    const now = pos.lat - o.lat, then = now + across * late;
    // Coming across from the side, slanting even: never both at the crossing point at once
    if (now * across < 0 && Math.abs(now) > wide && Math.abs(across) > 1) cap = Math.min(cap, crossingCap(v, decel, ds, way, Math.abs(now), Math.abs(across), long, wide));
    // (the line may start under the board: whoever is behind it then seems to be on it)
    if (ds < 0 || (pos.s < 0.05 && ahead < -0.3)) continue;
    // Close by someone on foot, even beside our way: slower the nearer they are (a metre and a half free: any speed)
    if (m.hl < 0.6 && m.speed < 2.5 && gap > 0 && !queue) {
      const beside = Math.abs(now) - m.hw - 0.35;
      if (beside < BESIDE.free) cap = Math.min(cap, Math.sqrt((BESIDE.least + BESIDE.more * Math.max(0, beside - 0.2)) ** 2 + 2 * decel * gap));
    }
    // Past a rider going our way, in the same lane: not much faster than they are, the nearer the slower
    if (m.hl < 0.6 && m.speed >= 2.5 && along > 0 && gap > 0) {
      const beside = Math.abs(now) - m.hw - 0.35;
      if (beside < PASS.free) cap = Math.min(cap, Math.sqrt((along + PASS.least + PASS.more * Math.max(0, beside)) ** 2 + 2 * decel * Math.max(0, gap - (v - along) * PASS.late)));
    }
    if (Math.min(now, then) > wide || Math.max(now, then) < -wide) continue;
    // (coming the other way in our lane: what it rides meanwhile is no longer free)
    const against = Math.max(0, -way);
    const free = gap < 0.9 ? along * 0.7 : along > 0 ? Math.sqrt(along * along + 2 * decel * (gap - 0.9)) : Math.sqrt(against * against + 2 * decel * (gap - 0.9)) - against;
    cap = Math.min(cap, !queue && standing(m) && free < SLIP.speed && reaches(b, m, SLIP.clear) === Infinity ? SLIP.speed : free);
  }
  return cap;
}

/** Metres along the curve the board is on before it comes onto someone walking, both going on as they do; or Infinity. */
function onto(b: PilotSense['body'], m: PilotSense['movers'][number], v: number, clear = ONTO.clear + v * ONTO.more): number {
  const s = Math.sin(m.heading), c = Math.cos(m.heading), dt = 0.1;
  let x = b.x - m.x, z = b.z - m.z, h = Math.atan2(b.vx, b.vz);
  for (let t = 0; t <= ONTO.ahead; t += dt) {
    // (their outline, wider by the rider's body)
    if (Math.abs(x * c - z * s) < m.hw + SLIP.body + clear && Math.abs(x * s + z * c) < m.hl + SLIP.body + clear) return t * v;
    h += b.yawRate * dt;
    x += (Math.sin(h) * v - s * m.speed) * dt;
    z += (Math.cos(h) * v - c * m.speed) * dt;
  }
  return Infinity;
}

/** Metres straight on before the rider's body comes within `clear` of them, or Infinity. (Nearer than that already: before it touches them.) */
export function reaches(b: PilotSense['body'], m: PilotSense['movers'][number], clear: number): number {
  const dx = m.x - b.x, dz = m.z - b.z, d = straightTo(b.heading, dx, dz, m, clear);
  return d === 0 && clear > 0 ? straightTo(b.heading, dx, dz, m, 0) : d;
}
function straightTo(heading: number, dx: number, dz: number, m: PilotSense['movers'][number], clear: number): number {
  const s = Math.sin(m.heading), c = Math.cos(m.heading), fx = Math.sin(heading), fz = Math.cos(heading);
  let from = 0, to = Infinity;
  // (their outline, wider by the body: across them, then along)
  for (const [at, go, half] of [[dx * c - dz * s, fx * c - fz * s, m.hw], [dx * s + dz * c, fx * s + fz * c, m.hl]]) {
    const r = half + SLIP.body + clear;
    if (Math.abs(go) < 1e-6) {
      if (Math.abs(at) >= r) return Infinity;
      continue;
    }
    const p = (at - r) / go, q = (at + r) / go;
    from = Math.max(from, Math.min(p, q));
    to = Math.min(to, Math.max(p, q));
  }
  return from < to ? from : Infinity;
}

/** Room taken aside by them and the rider's body, seen along `heading` (seen cornerwise, they take more). */
export function wideFrom(heading: number, m: PilotSense['movers'][number]): number {
  const fx = Math.sin(heading), fz = Math.cos(heading);
  const c = Math.abs(Math.sin(m.heading) * fx + Math.cos(m.heading) * fz), s = Math.sqrt(Math.max(0, 1 - c * c));
  return (m.hw + SLIP.body) * c + (m.hl + SLIP.body) * s;
}

/** Someone who will cut across our way: the speed that still stops before the place, when both would be there together. */
function crossingCap(v: number, decel: number, ds: number, way: number, side: number, across: number, long: number, wide: number): number {
  const from = (side - wide) / across, to = (side + wide) / across;
  if (from > 4) return Infinity;
  // Where it is on our way meanwhile
  const near = ds + Math.min(way * from, way * to) - long - 0.55, far = ds + Math.max(way * from, way * to) + long + 0.55;
  if (near < 0 || far < 0) return Infinity;
  const w = Math.max(1, v), margin = 0.4;
  if (near / w > to + margin || far / w < from - margin) return Infinity;
  return Math.sqrt(2 * decel * Math.max(0, near - 0.6));
}
