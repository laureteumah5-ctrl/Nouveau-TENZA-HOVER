// A driver written by hand, with the same senses as the model. It shows that the
// scenarios can be done, gives the first examples to imitate, and a mark to beat.
import { holdThrottle, steerSpeedFactor, sureBrakes } from '../../src/game/engine/HoverboardPhysics';
import { reaches, standing, wideFrom } from '../../src/ai/guard';
import type { PilotSense } from '../../src/ai/observation';

/** Metres kept between the middle of the board and someone standing in the lane. */
const ASIDE = 1.55;
/** Speed next to them (m/s). */
const PASS = 4.5;
const OFFSETS = [0, 0.25, -0.25, 0.5, -0.5, 0.75, -0.75, 0.95, -0.95];

export function referenceDrive(o: PilotSense): { drive: number; steer: number } {
  const { body: b, params: p, track: t } = o;
  const fx = Math.sin(b.heading), fz = Math.cos(b.heading);
  const v = Math.max(0, b.vx * fx + b.vz * fz);
  const comfort = sureBrakes(p) * 0.4;

  // --- Which side of the line: the free one nearest to it
  const look = Math.max(3.5, 2 + v * 0.75);
  const wide = Math.max(0, t.halfWidth - 0.6);
  let best = -Infinity, off = 0, room = Infinity;
  const far = Math.min(t.length - o.s + 0.5, Math.max(10, (v * v) / (2 * comfort) + v * 0.6 + 4));
  // (people standing in the lane are gone round, like the obstacles)
  const people = o.movers.filter((m) => standing(m) && Math.hypot(m.x - b.x, m.z - b.z) < far + 4).map((m) => t.project(m.x, m.z, o.s + 15, 25, 70))
    .filter((q) => q.s > o.s - 0.9 && Math.abs(q.lat) < t.halfWidth + 0.9).map((q) => ({ ds: q.s - o.s, lat: q.lat }));
  const ways = [...OFFSETS.map((k) => k * wide), ...people.flatMap((q) => [q.lat - ASIDE, q.lat + ASIDE]).filter((l) => Math.abs(l) < t.halfWidth - 0.3)];
  for (const lat of ways) {
    // Along the way at that offset: joins it over the first metres, then follows the line
    let late = 0, free = far, px = b.x, pz = b.z;
    const join = Math.max(4, v * 0.9) * (0.4 + Math.abs(lat - o.lat) * 0.6);
    for (let d = 0; d < far; ) {
      const step = Math.min(4, far - d);
      d += step;
      const q = t.at(o.s + d), l = o.lat + (lat - o.lat) * Math.min(1, d / join);
      const nx = q.x - q.hz * l, nz = q.z + q.hx * l;
      const dx = nx - px, dz = nz - pz, len = Math.hypot(dx, dz);
      if (len > 0.05) {
        const hit = rayFrom(o, px, pz, dx / len, dz / len, len);
        if (hit < len) {
          free = d - step + hit;
          break;
        }
      }
      px = nx;
      pz = nz;
    }
    for (const q of people) {
      const l = o.lat + (lat - o.lat) * Math.min(1, Math.max(0, q.ds) / join);
      // (that side is free, but not reached in time at this speed: slowly then)
      if (Math.abs(lat - q.lat) < ASIDE - 0.1) free = Math.min(free, Math.max(0, q.ds - 0.9));
      // (too near to change sides)
      else if ((lat - q.lat) * (o.lat - q.lat) < 0 && Math.abs(o.lat - q.lat) > 0.75 && q.ds < look) free = 0;
      else if (Math.abs(l - q.lat) < ASIDE - 0.1) late = 2;
    }
    const score = Math.min(free, far) * 1.0 - Math.abs(lat) * 0.25 - Math.abs(lat - o.lat) * (late ? 0.6 : 0.1) - late;
    if (score > best) {
      best = score;
      off = lat;
      room = free;
    }
  }

  // --- Steering: towards a point of that way
  const q = t.at(o.s + look);
  const tx = q.x - q.hz * off - b.x, tz = q.z + q.hx * off - b.z;
  const right = -tx * fz + tz * fx, front = tx * fx + tz * fz;
  const d2 = Math.max(1, right * right + front * front);
  const wantYaw = (2 * right * Math.max(v, 1.5)) / d2; // pure pursuit (rad/s, + right)
  let steer = Math.max(-1, Math.min(1, (wantYaw / (p.steerRate * steerSpeedFactor(v)) + 0.12 * (wantYaw + b.yawRate))));

  // Nearly stopped in front of someone standing: it turns on the spot until the way straight on is clear of them
  if (v < 1.3) for (const m of o.movers) {
    if (!standing(m)) continue;
    const dx = m.x - b.x, dz = m.z - b.z, ahead = dx * fx + dz * fz, aside = -dx * fz + dz * fx;
    // (a corner of them can still be on the way when they are already behind)
    if (Math.hypot(dx, dz) > 2.8 || ahead > 2.4 || reaches(b, m, 0.2) === Infinity) continue;
    const turned = wideFrom(b.heading, m) + 0.22;
    const at = t.project(m.x, m.z, o.s + 5, 10, 20), side = Math.abs(off - at.lat) > 0.3 ? Math.sign(off - at.lat) : -Math.sign(aside) || 1;
    steer = side * Math.max(0.25, Math.min(1, (turned + side * aside) * 0.9));
    break;
  }

  // --- Speed: what the road allows further on, the stops, the end, who is in the way
  let vMax = p.maxSpeed;
  const reach = Math.max(8, (v * v) / (2 * comfort) + v);
  for (let d = 0; d < reach; d += 2) vMax = Math.min(vMax, Math.sqrt((t.speedAt(o.s + d, p.steerRate) * 0.97) ** 2 + 2 * comfort * d));
  const halt = (d: number) => {
    vMax = Math.min(vMax, d <= 0.15 ? 0 : Math.min(Math.sqrt(2 * comfort * d), Math.max(0.35, d * 1.6)));
  };
  if (o.stopAt !== null) halt(o.stopAt - o.s - 0.8);
  if (o.final) halt(t.length - o.s - 1);
  if (room < far) halt(room - 0.9);
  for (const m of o.movers) {
    // Where they will be when the board gets there
    const dx = m.x - b.x, dz = m.z - b.z;
    if (Math.hypot(dx, dz) > 80) continue;
    const pos = t.project(m.x, m.z, o.s + 15, 25, 70);
    const ds = pos.s - o.s;
    if (ds < 0) continue;
    if (standing(m) && Math.abs(pos.lat - off) >= ASIDE - 0.1) {
      if (Math.abs(pos.lat - off) < 2.6) vMax = Math.min(vMax, Math.sqrt(PASS * PASS + 2 * comfort * Math.max(0, ds - 1.5)));
      // (slowly until it is beside them)
      if (Math.abs(pos.lat - o.lat) < ASIDE - 0.15) vMax = Math.min(vMax, Math.max(0.7, Math.sqrt(2 * comfort * Math.max(0, ds - 2.2))));
      continue;
    }
    const h = t.at(pos.s);
    const mvx = m.speed * Math.sin(m.heading), mvz = m.speed * Math.cos(m.heading);
    const along = mvx * h.hx + mvz * h.hz, across = -mvx * h.hz + mvz * h.hx;
    const myLat = o.lat + (off - o.lat) * Math.min(1, ds / 8);
    const w = Math.max(m.hw, Math.abs(across) > 0.3 ? m.hl : 0) + 0.55 + 0.35;
    // (someone crossing: until they are out of the way)
    const now = pos.lat - myLat, soon = now + across * Math.min(3, ds / Math.max(1.5, v) + 0.8);
    const inWay = Math.abs(now) < w || Math.abs(soon) < w || now * soon < 0;
    if (!inWay) continue;
    const gap = ds - m.hl - 0.6 - 1.5 - Math.max(0, along) * 0.5;
    const va = Math.max(0, along);
    vMax = Math.min(vMax, gap <= 0.1 ? Math.min(va * 0.7, vMax) : Math.sqrt(va * va + 2 * comfort * gap), gap <= 0.1 ? vMax : va + gap * 1.2);
  }
  const err = vMax - v;
  let drive: number;
  if (vMax < 0.05) drive = -0.6;
  else if (err >= -0.15) drive = Math.min(1, holdThrottle(vMax, p.accel, p.maxSpeed) + Math.max(0, err) * 0.8);
  else drive = Math.max(-1, (err * 1.6) / p.brakeDecel * 2.5);
  return { drive, steer };
}

/** `o.ray` starts from the board; here from any point (the lab's own senses allow it). */
function rayFrom(o: PilotSense, x: number, z: number, dx: number, dz: number, len: number): number {
  const b = o.body, bx = b.x, bz = b.z;
  b.x = x;
  b.z = z;
  const d = o.ray(dx, dz, len, 0.72);
  b.x = bx;
  b.z = bz;
  return d;
}
