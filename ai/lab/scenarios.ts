// The scenarios of the training lab: circuits drawn at random from a seed (the
// same seed gives the same one), and streets and mountain roads of the real
// world. Each kind works on one skill; `hard` (0 … 1) sets how difficult it is.
import * as THREE from 'three';
import { BLOCK_SIZE, CITY_HALF, LANE_OUTER_CENTER } from '../../src/data/world';
import { MT_LENGTH, mtPoint } from '../../src/data/mountain';
import { speedLimitAt } from '../../src/data/speedLimits';
import { CollisionWorld } from '../../src/game/engine/CollisionSystem';
import { planRoute, type P } from '../../src/game/engine/RoutePlanner';
import { buildCity } from '../../src/game/world/CityBuilder';
import { getSignal } from '../../src/game/world/signals';
import { Track } from '../../src/ai/track';
import { iceWorst } from '../../src/systems/Climate';
import { BOARD_IDS, DRY, LOW_IDS, boardOf, feels, type Ground, type LabBoard } from './board';
import { Rng } from './rng';

export const KINDS = ['straight', 'curves', 'tight', 'circuit', 'obstacles', 'stops', 'traffic', 'people', 'surprise', 'weather', 'slopes', 'city'] as const;
/** Behind someone, at the distance asked for: an exam of its own (ai/learn/judge.ts), not one of the twelve skills above. */
export const FOLLOW = 'follow';
export type Skill = (typeof KINDS)[number];
/** People standing in the lane, always with room to go round them: an exam of its own too. */
export const AROUND = 'around';
/** Several pilots on the same road (ai/lab/together.ts): an exam of its own too. */
export const TOGETHER = 'together';
/** The same rides on roads with sheets of ice, mostly on the boards that feel them (low ones, wheels): an exam of its own too. */
export const ICE = 'ice';
/** A police car in a hurry, siren on, coming from behind; a snowplow at work in front, in the snow: each an exam of its own too. */
export const SIREN = 'siren', PLOW = 'plow';
const ICE_RIDES = ['curves', 'tight', 'circuit', 'obstacles', 'stops', 'traffic', 'people', 'surprise', 'slopes', 'city', FOLLOW, AROUND] as const;
export type Kind = Skill | typeof FOLLOW | typeof AROUND | typeof TOGETHER | typeof ICE | typeof SIREN | typeof PLOW;
/** The distances of that exam (m). */
export const DISTANCES = [5, 10, 25, 40, 60] as const;

/**
 * Something that moves. `car`: along the track at `lat`, its speed changing at
 * times; it keeps its distance from who is in front, the pilot included.
 * `walker`: steps across when the pilot comes within `trigger` metres of `s`.
 */
export interface ActorPlan {
  type: 'car' | 'rider' | 'walker';
  /** Someone on foot: metres they walk (none said: over our lane and a step more). */ walk?: number;
  s: number;
  lat: number;
  dir: 1 | -1;
  speed: number;
  /** Sudden braking: at this time (s), for this long. */
  brakeAt?: number;
  brakeFor?: number;
  trigger?: number;
  /** Another size than a car's (length, width, m). */ size?: [number, number];
  /** A police car in a hurry: past whoever is in front, by their left (`keep`: it stays in its lane, until they make way). */ siren?: boolean | 'keep';
}
/** A line to stop at: a light (red when `red(t)`), or a STOP sign. */
export interface StopLine { s: number; red: ((t: number) => boolean) | null; /** the light really red (amber: false), in the city */ hard?: (t: number) => boolean }

export interface Scenario {
  kind: Kind;
  seed: number;
  hard: number;
  track: Track;
  world: CollisionWorld;
  board: LabBoard;
  ground: Ground;
  actors: ActorPlan[];
  stops: StopLine[];
  /** Start: metres to the side of the line, degrees off it, speed (m/s); metres along the road (none said: its beginning). */
  start: { s?: number; lat: number; turn: number; speed: number };
  /** Time allowed (s). */
  time: number;
  /** Metres to keep behind whoever is in front (none said: the game's usual). */
  distance?: number;
  /** The city's lights: their clock at the start (s). */
  clock: number;
}

/** A wide flat bit of the game's map, away from everything: the circuits are laid out there. */
const PAD: P = { x: 12000, z: 5000 };

/** Draws a road: straights and bends one after the other. */
export class Pen {
  pts: P[];
  h: number;
  constructor(r: Rng) {
    this.h = r.range(-Math.PI, Math.PI);
    this.pts = [{ x: PAD.x, z: PAD.z }];
  }
  private step(d: number) {
    const p = this.pts[this.pts.length - 1];
    this.pts.push({ x: p.x + Math.sin(this.h) * d, z: p.z + Math.cos(this.h) * d });
  }
  straight(len: number) {
    this.step(len);
  }
  /** Bend of radius r (m) and angle a (rad, + to the right), eased in and out like a road. */
  bend(radius: number, a: number) {
    const len = Math.abs(a) * radius, n = Math.max(4, Math.ceil(len));
    const ease = Math.min(0.25, 6 / len);
    let sum = 0;
    const w = Array.from({ length: n }, (_, i) => {
      const u = (i + 0.5) / n, k = Math.min(1, Math.min(u, 1 - u) / ease);
      sum += k;
      return k;
    });
    const L = len * (n / sum) ** 0.5;
    for (const k of w) {
      this.h -= (a * k) / sum;
      this.step(L / n);
    }
  }
}

/** Does the road come back within `gap` metres of itself? (no walls along it then) */
export function crossesItself(t: Track, gap: number): boolean {
  for (let a = 0; a < t.length; a += 6) {
    const p = t.at(a);
    for (let b = a + gap * 3; b < t.length; b += 6) {
      const q = t.at(b);
      if ((p.x - q.x) ** 2 + (p.z - q.z) ** 2 < gap * gap) return true;
    }
  }
  return false;
}

export const sideOf = (t: Track, s: number, lat: number): P => {
  const q = t.at(s);
  return { x: q.x - q.hz * lat, z: q.z + q.hx * lat };
};

function walls(w: CollisionWorld, t: Track, off: number) {
  for (const side of [-1, 1]) {
    const pts: P[] = [];
    for (let s = 0; s <= t.length; s += 4) pts.push(sideOf(t, s, side * off));
    w.addPolyline(pts, 0.15, 1.2, 'rail');
  }
}

let city: CollisionWorld | null = null;
/** The real city's colliders, built once (a second or so). */
export function cityWorld(): CollisionWorld {
  if (!city) {
    city = new CollisionWorld();
    buildCity(new THREE.Scene(), city, { shadows: false, skyline: false });
  }
  return city;
}
const openWorld = new CollisionWorld();

function pickGround(r: Rng, kind: Kind, hard: number): Ground {
  if (kind !== 'weather' && !r.chance(0.25)) return DRY;
  const k = kind === 'weather' ? 0.3 + 0.7 * hard : r.range(0.1, 0.8);
  return r.chance(0.5)
    ? { snow: k, deep: r.chance(0.25) ? k * r.next() : 0, water: 0, wet: 0, fog: false }
    : { snow: 0, deep: 0, water: k, wet: k, fog: r.chance(0.2) };
}

/** A cold day: sheets of ice, now and then with snow, or under a freezing rain. */
function icyGround(r: Rng): Ground {
  return { ice: r.range(0.15, 1), snow: r.chance(0.3) ? r.range(0.1, 0.5) : 0, deep: 0, water: 0, wet: r.chance(0.35) ? r.range(0.3, 1) : 0, fog: r.chance(0.1) };
}

/** `distance`: to keep behind whoever is in front; `icy`: on ice (ICE). */
export function makeScenario(kind: Kind, seed: number, hard: number, distance?: number, icy = false): Scenario {
  if (kind === ICE) return { ...makeScenario(ICE_RIDES[seed % ICE_RIDES.length], seed, hard, distance, true), kind };
  if (kind === TOGETHER) throw new Error('a shared road: ai/lab/together.ts');
  const r = new Rng(seed * 31 + (kind === FOLLOW ? KINDS.length : kind === AROUND ? KINDS.length + 1 : kind === SIREN ? KINDS.length + 2 : kind === PLOW ? KINDS.length + 3 : KINDS.indexOf(kind)));
  if (kind === FOLLOW) distance ??= DISTANCES[seed % DISTANCES.length];
  const mid = r.pick(['eco', 'standard', 'standard', 'sport'] as const);
  const board: LabBoard = { id: r.pick(BOARD_IDS), mode: mid, gyro: r.chance(0.9), accessories: [] };
  if (icy && r.chance(0.9)) board.id = r.pick(LOW_IDS);
  const ground = icy ? icyGround(r) : pickGround(r, kind, hard);
  if (kind === PLOW) Object.assign(ground, { snow: r.range(0.4, 1), deep: 0, water: 0, wet: 0, fog: r.chance(0.2) });
  const paramsAt = boardOf(board, ground);
  const p0 = paramsAt(5, iceWorst(ground.ice ?? 0));
  let limit = r.pick(kind === FOLLOW ? [40, 50, 50, 70, 90] : hard < 0.35 ? [20, 30, 40, 50] : [30, 40, 50, 70, 90, 110]) / 3.6;
  if (kind === AROUND || kind === 'tight' || kind === 'people' || kind === 'obstacles') limit = Math.min(limit, r.pick([20, 30, 50]) / 3.6);
  // (icy roads: slower, as the autopilot in the game)
  const slow = 1 - 0.35 * (ground.ice ?? 0) * feels(board.id);
  limit *= slow;
  const vRef = Math.max(1.5, Math.min(limit, p0.maxSpeed));
  // About 15 to 45 s of riding
  const len = Math.max(35, vRef * (kind === FOLLOW ? r.range(24, 36) : r.range(14, 20 + 24 * hard)));
  const actors: ActorPlan[] = [];
  const stops: StopLine[] = [];
  let world = new CollisionWorld();
  let track: Track;
  let half = r.range(1.8, 3.2), clock = 0;

  if (kind === 'city') {
    world = cityWorld();
    [track, clock] = cityTrack(r, Math.min(len, 700), stops, slow);
    half = track.halfWidth;
  } else if (kind === 'slopes') {
    world = openWorld;
    const s0 = r.range(3000, MT_LENGTH - 3000), up = r.chance(0.5) ? 1 : -1;
    const L = Math.min(len, 900), pts: P[] = [];
    for (let d = 0; d <= L; d += 2) pts.push(mtPoint(s0 + up * d, up * 1.75));
    track = new Track(pts, 1.6, (x, z) => (speedLimitAt(x, z) / 3.6) * slow);
  } else {
    const pen = new Pen(r);
    let left = len;
    pen.straight(r.range(4, 14));
    // Bends no tighter than the board can take at a walking pace
    const rMin = Math.max(3.5, 2.2 / (0.6 * p0.steerRate));
    while (left > 0) {
      const before = pen.pts.length;
      if (kind === FOLLOW || kind === AROUND || kind === SIREN || kind === PLOW || kind === 'curves' || kind === 'weather' || kind === 'traffic' || kind === 'surprise' || kind === 'stops') {
        const R = r.range(120, 25) * (1 - 0.5 * hard) + 12;
        if (r.chance(kind === 'stops' ? 0.35 : 0.7)) pen.bend(R, r.sign() * r.range(0.2, 1.1));
        else pen.straight(r.range(10, 50));
      } else if (kind === 'tight') {
        const R = Math.max(rMin, r.range(14, 9 - 5 * hard));
        pen.bend(R, r.sign() * r.pick([1, 1, 0.5, 2]) * (Math.PI / 2) * (0.6 + 0.4 * hard));
        pen.straight(r.range(4, 22));
      } else if (kind === 'circuit') {
        const what = r.next();
        if (what < 0.3) pen.straight(r.range(15, 70));
        else if (what < 0.65) pen.bend(r.range(18, 70), r.sign() * r.range(0.3, 1.8));
        else if (what < 0.85) pen.bend(Math.max(rMin, r.range(5, 14)), r.sign() * r.range(1, 2.6));
        else {
          // chicane
          const g = r.sign(), R = Math.max(rMin, r.range(8, 20)), a = r.range(0.4, 0.9);
          pen.bend(R, g * a);
          pen.bend(R, -g * 2 * a);
          pen.bend(R, g * a);
        }
      } else {
        // straight, obstacles, people: mostly straight
        if (kind !== 'straight' && r.chance(0.3)) pen.bend(r.range(40, 120), r.sign() * r.range(0.1, 0.5));
        else pen.straight(r.range(15, 60));
      }
      for (let i = before; i < pen.pts.length; i++) left -= Math.hypot(pen.pts[i].x - pen.pts[i - 1].x, pen.pts[i].z - pen.pts[i - 1].z);
    }
    if (kind === 'obstacles') half = r.range(3, 5.5);
    track = new Track(pen.pts, half, limit);
    if (kind !== 'straight' && kind !== SIREN && r.chance(0.5) && !crossesItself(track, 2 * half + 3)) walls(world, track, half + 0.9);
  }

  const L = track.length;
  if (kind === 'obstacles') {
    // Cones, posts, blocks: always at least one way through, wide enough
    const every = 32 - 12 * hard + vRef;
    for (let s = 14 + vRef * 1.5; s < L - 12; s += every * r.range(0.8, 1.4)) {
      const radius = r.range(0.25, 0.5 + 0.7 * hard), lat = r.range(-0.8, 0.8) * half;
      const c = sideOf(track, s, lat);
      if (r.chance(0.7)) world.addCircle(c.x, c.z, radius, 1.1, 'prop');
      else world.addBox(c.x - radius, c.x + radius, c.z - radius, c.z + radius, 1.4, 'barrier');
      if (r.chance(0.5 * hard)) {
        // a second one on the wider side, 2.6 m clear between the two
        const l2 = lat - Math.sign(lat || 1) * (radius * 2.9 + 2.6);
        if (Math.abs(l2) < half) {
          const d = sideOf(track, s + r.range(-1, 1), l2);
          world.addCircle(d.x, d.z, 0.3, 1.1, 'prop');
        }
      }
    }
  }
  if (kind === 'stops') {
    for (let s = 20 + vRef * 2; s < L - 15; s += r.range(45, 110)) {
      const cycle = r.range(14, 26), red = cycle * r.range(0.35, 0.6), off = r.range(0, cycle);
      stops.push({ s, red: r.chance(0.7) ? (t) => (t + off) % cycle < red : null });
    }
  }
  if (kind === FOLLOW) {
    // One in front, slower than the road allows, near or far at first; some brake hard on the way, some have another in front of them
    const s = distance! * r.range(0.5, 1.5) + 6, speed = vRef * r.range(0.45, 0.85);
    actors.push({ type: r.chance(0.6) ? 'car' : 'rider', s, lat: r.range(-0.3, 0.3), dir: 1, speed, brakeAt: r.chance(0.5) ? r.range(8, 20) : undefined, brakeFor: r.range(1, 3) });
    if (r.chance(0.4)) actors.push({ type: 'car', s: s + r.range(14, 30), lat: r.range(-0.3, 0.3), dir: 1, speed: speed * r.range(0.9, 1.1) });
    if (r.chance(0.3)) actors.push({ type: 'car', s: r.range(0.4, 1) * L, lat: -(half + r.range(1.6, 2.4)), dir: -1, speed: limit * r.range(0.6, 1) });
  }
  if (kind === 'traffic' || (kind === 'city' && r.chance(0.6)) || (kind === 'surprise' && r.chance(0.5))) {
    const n = r.int(1, 1 + Math.round(2 * hard));
    let s = r.range(14, 26) + vRef;
    for (let i = 0; i < n; i++) {
      const sudden = kind === 'surprise' || r.chance(0.4 * hard);
      actors.push({
        type: r.chance(0.6) ? 'car' : 'rider', s, lat: r.range(-0.3, 0.3), dir: 1, speed: vRef * r.range(0.45, 0.95),
        brakeAt: sudden ? r.range(4, 14) : undefined, brakeFor: r.range(2, 5),
      });
      s += r.range(14, 30);
    }
    // the other way, on the left
    for (let i = 0; i < n && kind !== 'city'; i++) actors.push({ type: 'car', s: r.range(0.4, 1) * L, lat: -(half + r.range(1.6, 2.4)), dir: -1, speed: limit * r.range(0.6, 1) });
    if (r.chance(0.3 + 0.3 * hard)) actors.push({ type: 'car', s: -r.range(12, 20), lat: 0, dir: 1, speed: vRef * r.range(0.8, 1.1) });
  }
  if (kind === 'people' || kind === 'surprise' || (kind === 'city' && r.chance(0.4))) {
    const vStop = (vRef * vRef) / (2 * p0.brakeDecel);
    for (let s = 16 + vRef * 2.5; s < L - 10; s += r.range(30, 75)) {
      // Seen in time to stop: gently for people crossing, hard for a surprise
      const trigger = kind === 'surprise' ? vStop * 1.6 + vRef * 0.6 + 2.5 : vStop * r.range(2.4, 4) + vRef + 4;
      const side = r.sign();
      actors.push({ type: 'walker', s, lat: side * (half + r.range(0.3, 1.2)), dir: -side as 1 | -1, speed: r.range(1, kind === 'surprise' ? 3 : 1.8), trigger });
    }
  }

  if (kind === AROUND) {
    for (let s = 18 + vRef * 2.5; s < L - 12; s += r.range(35, 80)) {
      // (the other side stays at least 1.7 m wide for the middle of the board)
      const lat = r.range(Math.max(-0.4, 2 - half), half + 0.2) * r.sign();
      actors.push({ type: 'walker', s, lat, dir: r.sign(), speed: 0, trigger: 0 });
    }
  }

  if (kind === SIREN) {
    // From well behind, one time or two; at times with someone in front of us, and lights on the way
    const n = r.chance(0.3) ? 2 : 1, speed = Math.max(vRef * r.range(1.4, 2), vRef + 6);
    for (let i = 0; i < n; i++) actors.push({ type: 'car', s: -r.range(25, 60) - i * r.range(12, 30), lat: 0, dir: 1, speed, siren: true });
    if (r.chance(0.3)) actors.push({ type: r.chance(0.5) ? 'car' : 'rider', s: r.range(16, 30) + vRef, lat: 0, dir: 1, speed: vRef * r.range(0.6, 0.95) });
  }
  if (kind === PLOW) {
    // (60 km/h at most: slower than the road, on the wider ones)
    actors.push({ type: 'car', s: r.range(12, 30) + vRef, lat: r.range(-0.2, 0.2), dir: 1, speed: Math.min(60 / 3.6, vRef * r.range(0.4, 0.8)), size: [8.4, 3], brakeAt: r.chance(0.4) ? r.range(6, 18) : undefined, brakeFor: r.range(1, 3) });
    if (r.chance(0.5)) actors.push({ type: 'car', s: r.range(0.4, 1) * L, lat: -(half + r.range(1.8, 2.4)), dir: -1, speed: limit * r.range(0.5, 0.9) });
  }

  const redTime = stops.length * 24 + actors.length * 6;
  return {
    kind, seed, hard, distance, track, world, board, ground, actors, stops,
    start: { lat: r.range(-0.4, 0.4) * Math.min(half, 2), turn: r.range(-1, 1) * (0.1 + 0.25 * hard), speed: r.chance(0.5) ? 0 : vRef * r.range(0.1, 0.8) },
    time: 25 + (2.2 * L) / vRef + redTime + tightTime(track, p0.steerRate), clock,
  };
}

/** Extra time for the bends taken slowly. */
function tightTime(t: Track, steerRate: number): number {
  let sum = 0;
  for (let s = 0; s < t.length; s += 2) sum += 2 / Math.max(0.8, t.speedAt(s, steerRate));
  return sum;
}

/** A trip through the real city, from one street to another, by the GPS; its lights and STOP signs. */
function cityTrack(r: Rng, len: number, stops: StopLine[], slow = 1): [Track, number] {
  const street = (n: number) => r.int(-n, n) * BLOCK_SIZE;
  const N = Math.floor(CITY_HALF / BLOCK_SIZE) - 1;
  for (let tries = 0; tries < 40; tries++) {
    const ns = r.chance(0.5), dir = r.sign(), road = street(N), along = street(N) + BLOCK_SIZE / 2;
    // (right-hand lane: x = road - dir × lane when heading ±z)
    const pose = ns
      ? { x: road - dir * LANE_OUTER_CENTER, z: along, heading: dir > 0 ? 0 : Math.PI }
      : { x: along, z: road + dir * LANE_OUTER_CENTER, heading: dir > 0 ? Math.PI / 2 : -Math.PI / 2 };
    const a = r.range(0, 2 * Math.PI), d = Math.max(130, len * r.range(0.5, 0.8));
    const dest = { x: Math.round((pose.x + Math.sin(a) * d) / BLOCK_SIZE) * BLOCK_SIZE + BLOCK_SIZE / 2, z: Math.round((pose.z + Math.cos(a) * d) / BLOCK_SIZE) * BLOCK_SIZE + LANE_OUTER_CENTER };
    if (Math.max(Math.abs(dest.x), Math.abs(dest.z)) > CITY_HALF - BLOCK_SIZE) continue;
    const path = planRoute(pose, dest, { cityLane: 'outer' });
    if (!path || path.length < 60 || path.length > 1400) continue;
    // (up to the last bit of lane: the way off the road to the door is not driving)
    let end = path.pts.length - 1;
    while (end > 1 && path.kind[end] !== 'lane') end--;
    const pts = path.pts.slice(0, end + 1);
    const t = new Track(pts, 1.7, (x, z) => (speedLimitAt(x, z) / 3.6) * slow, path.kind);
    const t0 = r.range(0, 1000);
    for (const st of path.stops) {
      const s = path.cum[st.index];
      if (s > t.length - 3) break;
      stops.push({ s, red: st.sign ? null : (time) => getSignal(st.ix, st.iz, st.axis, t0 + time) !== 'green', hard: (time) => getSignal(st.ix, st.iz, st.axis, t0 + time) === 'red' });
    }
    return [t, t0];
  }
  throw new Error('no route found in the city');
}
