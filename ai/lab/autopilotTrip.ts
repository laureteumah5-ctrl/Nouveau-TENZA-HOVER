// The game's own autopilot on the lab's trips through the real city, alone or
// with the model at the controls (src/ai/CoPilot.ts), frame by frame as in the
// game: how the two compare before any player rides with the second.
import { AutopilotSystem, type NearbyVehicle } from '../../src/game/engine/AutopilotSystem';
import { CoPilot } from '../../src/ai/CoPilot';
import { GiveWay } from '../../src/ai/giveWay';
import type { Lanes } from '../../src/ai/overtake';
import { OBS_FULL } from '../../src/ai/observation';
import { boardOf, feels } from './board';
import { LabEnv } from './LabEnv';
import { makeScenario, type ActorPlan, type Scenario } from './scenarios';
import { highwayFrame, highwayLaneOffset, highwayLanePoint, planRoute, type P, type Pose } from '../../src/game/engine/RoutePlanner';
import { HW_LANE_OFFSETS, HW_LENGTH } from '../../src/data/highway';
import { BLOCK_SIZE, CITY_HALF, LANE_INNER_CENTER, LANE_OUTER_CENTER } from '../../src/data/world';
import { speedLimitAt } from '../../src/data/speedLimits';
import { CollisionWorld } from '../../src/game/engine/CollisionSystem';
import { Track } from '../../src/ai/track';
import { DRY } from './board';
import { Rng } from './rng';
import { leadOf } from '../../src/ai/follow';
import { HOVERBOARD_MODELS } from '../../src/data/hoverboards';

/** A model: `n` observations in a row → `n` answers. */
export type Model = (obs: Float32Array) => { drive: number; steer: number };
export interface ApTrip {
  /** What the "Overtake" button answered, how many times each. */
  news: Record<string, number>;
  outcome: 'arrived' | 'crash' | 'hitVehicle' | 'hitPerson' | 'fell' | 'gaveUp' | 'tooLong';
  time: number; reds: number; maxLat: number; meanLat: number;
  /** Mean change of the steering per second; hardest braking (m/s²). */
  wobble: number; brake: number;
  /** Swaying about its line (m/s sideways, mean, on straight road, lane changes left out); times a minute it lets go of the throttle to brake, or back. */
  sway: number; flips: number;
  /** Shares of the time: the model driving, its guard braking. */
  pilot: number; guard: number;
  /** Vehicles gone past (they rode the same way, ahead of it at first); mean speed (m/s). */
  passed: number; speed: number;
  /** With a speed chosen (speedTrip): seconds it could ride at it, those near it, the most above it and the mean speed then (km/h). */
  clear?: number; held?: number; above?: number; cruise?: number;
}

const FPS = 30;
/** Trip `seed` (kind city, the lab's), ridden by the autopilot; `model`: with TENZA PILOT; `icy`: sheets of ice on the streets. */
export function autopilotTrip(seed: number, hard: number, model: Model | null, latency = 0, icy = false): ApTrip {
  const sc = makeScenario('city', seed, hard, undefined, icy);
  // (a real street: they go over all of it, as in the game, and do not stay in its other lane)
  return trip({ ...sc, actors: sc.actors.map((a) => (a.type === 'walker' && a.speed > 0 ? { ...a, walk: 18 } : a)) }, model, latency);
}

/** A trip anywhere on the map, by the GPS, for `seconds` (or until it is there), with vehicles going the same way. */
export function anywhereTrip(seed: number, from: Pose, to: P, boardId: number, seconds: number, model: Model | null, latency = 0): ApTrip {
  const r = new Rng(seed), path = planRoute(from, to, { cityLane: 'outer', highwayLane: 'right' });
  if (!path) throw new Error('no route');
  const track = new Track(path.pts, 1.7, (x, z) => speedLimitAt(x, z) / 3.6, path.kind);
  const actors: ActorPlan[] = [];
  for (let s = r.range(50, 90), i = 0; i < 3; i++, s += r.range(60, 140)) {
    const sudden = r.chance(0.5);
    actors.push({ type: r.chance(0.7) ? 'car' : 'rider', s, lat: 0, dir: 1, speed: (track.limit[0] || 14) * r.range(0.5, 0.9), brakeAt: sudden ? r.range(8, 25) : undefined, brakeFor: r.range(2, 5) });
  }
  const sc: Scenario = { kind: 'city', seed, hard: 1, track, world: new CollisionWorld(), board: { id: boardId, mode: 'standard', gyro: true, accessories: [] }, ground: DRY, actors, stops: [], start: { lat: 0, turn: 0, speed: 8 }, time: seconds, clock: seed * 7 };
  return trip(sc, model, latency, to);
}

/**
 * Someone slow ahead on a road with a second lane, now and then somebody quicker
 * in that lane: the autopilot changes lane when it can, the model rides the rest.
 * Odd seeds on the highway, even ones along a city street (its lights included).
 * `press`: a player with the usual autopilot who presses its "Overtake" button whenever somebody is in front.
 */
export function overtakingTrip(seed: number, model: Model | null, latency = 0, press = false): ApTrip {
  const r = new Rng(seed * 13 + 5), fast = seed % 2 === 1;
  let from: Pose, to: P;
  if (fast) {
    const at = (s: number) => highwayLanePoint(s, highwayLaneOffset(1, 'right')), s0 = r.range(3000, 8000), f = highwayFrame(s0);
    from = { ...at(s0), heading: Math.atan2(f.t.x, f.t.z) };
    to = at(s0 + 1500);
  } else {
    const x = r.int(-8, 8) * BLOCK_SIZE - LANE_OUTER_CENTER;
    from = { x, z: -CITY_HALF + BLOCK_SIZE * 1.5, heading: 0 };
    to = { x, z: CITY_HALF - BLOCK_SIZE * 1.5 };
  }
  const path = planRoute(from, to, { cityLane: 'outer', highwayLane: 'right' })!;
  const track = new Track(path.pts, 1.7, (x, z) => speedLimitAt(x, z) / 3.6, path.kind);
  const left = fast ? HW_LANE_OFFSETS[0] - HW_LANE_OFFSETS[1] : LANE_INNER_CENTER - LANE_OUTER_CENTER, limit = fast ? 110 / 3.6 : 50 / 3.6;
  const actors: ActorPlan[] = [];
  for (let i = 0, s = r.range(40, 80); i < 2; i++, s += r.range(120, 260)) actors.push({ type: fast || r.chance(0.6) ? 'car' : 'rider', s, lat: 0, dir: 1, speed: limit * r.range(0.3, 0.6) });
  if (r.chance(0.5)) actors.push({ type: 'car', s: r.range(-60, 20), lat: left, dir: 1, speed: limit * r.range(0.9, 1.1) });
  const sc: Scenario = { kind: 'city', seed, hard: 1, distance: [5, 10, 25, 40, 60][(seed >> 1) % 5], track, world: new CollisionWorld(), board: { id: fast ? 8 : 5, mode: 'standard', gyro: true, accessories: [] }, ground: DRY, actors, stops: [], start: { lat: 0, turn: 0, speed: limit * 0.8 }, time: fast ? 90 : 170, clock: seed * 7 };
  return trip(sc, model, latency, to, sc.distance, undefined, press);
}

/** Speeds the player may choose (km/h): in town, on the highway. */
export const SPEEDS = { city: [10, 15, 20, 25, 30, 40, 50], highway: [60, 70, 80, 90, 100, 110, 130] } as const;
/** Near enough to the speed chosen (km/h): 5, less when slow. */
export const nearSpeed = (set: number) => Math.min(5, Math.max(2, set * 0.1));

/** Nobody around, a straight road and a speed chosen by the player: held? (`held`: share of the time, once there and with nothing to slow down for.) */
export function speedTrip(seed: number, model: Model | null, latency = 0): ApTrip & { set: number } {
  const r = new Rng(seed ^ 0x5a5a), fast = seed % 2 === 1, l = fast ? SPEEDS.highway : SPEEDS.city, set = l[(seed >> 1) % l.length];
  let from: P & { heading: number }, to: P;
  if (fast) {
    const at = (s: number) => highwayLanePoint(s, highwayLaneOffset(1, 'right')), s0 = r.range(3000, 8000), f = highwayFrame(s0);
    from = { ...at(s0), heading: Math.atan2(f.t.x, f.t.z) };
    to = at(s0 + 2200);
  } else {
    const x = r.int(-8, 8) * BLOCK_SIZE - LANE_OUTER_CENTER;
    from = { x, z: -CITY_HALF + BLOCK_SIZE * 1.5, heading: 0 };
    to = { x, z: CITY_HALF - BLOCK_SIZE * 1.5 };
  }
  const path = planRoute(from, to, { cityLane: 'outer', highwayLane: 'right' })!, track = new Track(path.pts, 1.7, set / 3.6, path.kind);
  const sc: Scenario = { kind: 'city', seed, hard: 0, track, world: new CollisionWorld(), board: { id: fast ? 8 : 5, mode: 'standard', gyro: true, accessories: [] }, ground: DRY, actors: [], stops: [], start: { lat: 0, turn: 0, speed: 0 }, time: 45, clock: seed * 7 };
  return { ...trip(sc, model, latency, to, undefined, set), set };
}

/** What the player asked for against what they got (askedTrip): km/h, metres. */
export interface Asked { trip: ApTrip; board: number; speed: number; distance: number; /** the speed ridden with nobody ahead */ rode: number; /** metres behind the one in front, once settled: mean, nearest, farthest; before and after it braked hard */ gaps: { mean: number; least: number; most: number; speed: number }[]; /** the nearest it ever came */ nearest: number }
/**
 * The testing agent: a board, a speed from 20 km/h to all it can do and a
 * distance from 5 to 60 m, all drawn. Alone on the highway at first, then up
 * to somebody slower, who brakes hard later on and sets off again. It stays
 * behind them (no overtaking).
 */
export function askedTrip(seed: number, model: Model | null, latency = 0): Asked {
  const r = new Rng(seed * 31 + 7), boards = HOVERBOARD_MODELS.filter((b) => (b.maxSpeedKmh ?? 0) >= 45);
  const b = { id: boards[r.int(0, boards.length - 1)].id, mode: 'sport' as const, gyro: true, accessories: [] };
  const top = boardOf(b, DRY)(0).maxSpeed * 3.6 * 0.98, set = Math.round(r.range(20, top)), distance = r.chance(0.5) ? [5, 10, 20, 60][r.int(0, 3)] : r.int(5, 60);
  const at = (s: number) => highwayLanePoint(s, highwayLaneOffset(1, 'right')), s0 = r.range(2200, 5000), f = highwayFrame(s0), v = set / 3.6, time = 100;
  const from = { ...at(s0), heading: Math.atan2(f.t.x, f.t.z) }, to = at(Math.min(HW_LENGTH - 700, s0 + v * time + 400));
  const path = planRoute(from, to, { cityLane: 'outer', highwayLane: 'right' })!, track = new Track(path.pts, 1.7, v, path.kind);
  const slow = v * r.range(0.6, 0.9), meet = 32;
  const lead: ActorPlan = { type: r.chance(0.7) ? 'car' : 'rider', s: (v - slow) * meet + distance + 6, lat: 0, dir: 1, speed: slow, brakeAt: 63, brakeFor: r.range(1, 3) };
  const sc: Scenario = { kind: 'city', seed, hard: 1, distance, track, world: new CollisionWorld(), board: b, ground: DRY, actors: [lead], stops: [], start: { lat: 0, turn: 0, speed: v * 0.8 }, time, clock: 0 };
  const free: number[] = [], near: { gap: number; v: number }[][] = [[], []];
  let nearest = Infinity;
  const done = trip(sc, model, latency, to, distance, set, false, (t, env) => {
    const l = leadOf(env.sense()), ms = env.phys.speed;
    if (l) nearest = Math.min(nearest, l.gap);
    if (t > 10 && t < 12) free.push(ms * 3.6);
    if (t > 52 && t < 62 && l) near[0].push({ gap: l.gap, v: ms });
    if (t > 89 && t < 99 && l) near[1].push({ gap: l.gap, v: ms });
  });
  const mean = (l: number[]) => l.reduce((a, x) => a + x, 0) / Math.max(1, l.length);
  return { trip: done, board: b.id, speed: set, distance, rode: mean(free), nearest,
    gaps: near.map((l) => ({ mean: l.length ? mean(l.map((x) => x.gap)) : Infinity, least: Math.min(...l.map((x) => x.gap)), most: l.length ? Math.max(...l.map((x) => x.gap)) : Infinity, speed: mean(l.map((x) => x.v)) * 3.6 })) };
}

/**
 * A police car, siren on, comes up from behind in the player's lane (the left
 * one): `past`, when it had gone past (s; null: it never could), `aside`, how
 * far to the right we were then, `home`, how far from our lane at the end (m).
 * `yields`: false, as before this rule.
 */
export function policeTrip(seed: number, model: Model | null, yields = true): { trip: ApTrip; past: number | null; aside: number; home: number } {
  const r = new Rng(seed * 17 + 3), fast = seed % 2 === 1, own: Lanes = { cityLane: 'inner', highwayLane: 'left' };
  let from: Pose, to: P;
  if (fast) {
    const at = (s: number) => highwayLanePoint(s, highwayLaneOffset(1, 'left')), s0 = r.range(3000, 8000), f = highwayFrame(s0);
    from = { ...at(s0), heading: Math.atan2(f.t.x, f.t.z) };
    to = at(s0 + 2200);
  } else {
    const x = r.int(-8, 8) * BLOCK_SIZE - LANE_INNER_CENTER;
    from = { x, z: -CITY_HALF + BLOCK_SIZE * 1.5, heading: 0 };
    to = { x, z: CITY_HALF - BLOCK_SIZE * 1.5 };
  }
  const path = planRoute(from, to, own)!, v = (fast ? 110 : 50) / 3.6;
  const track = new Track(path.pts, 1.7, (x, z) => speedLimitAt(x, z) / 3.6, path.kind);
  const actors: ActorPlan[] = [{ type: 'car', s: -r.range(40, 90), lat: 0, dir: 1, speed: v * r.range(1.3, 1.6), siren: 'keep' }];
  const sc: Scenario = { kind: 'city', seed, hard: 1, track, world: new CollisionWorld(), board: { id: fast ? 8 : 5, mode: 'standard', gyro: true, accessories: [] }, ground: DRY, actors, stops: [], start: { lat: 0, turn: 0, speed: v * 0.8 }, time: fast ? 60 : 70, clock: seed * 7 };
  let past: number | null = null, aside = 0, home = 0;
  const done = trip(sc, model, 0, to, 20, undefined, false, (t, env) => {
    const p = env.actors[0];
    p.speed = p.v;
    if (past === null && p.s > env.s + 4) [past, aside] = [t, env.lat];
    if (t < sc.time - 1) home = Math.abs(env.lat);
  }, own, yields ? new GiveWay() : null);
  return { trip: done, past, aside, home };
}

/** (`watch`: called each frame; then it never goes past anybody) */
function trip(sc: Scenario, model: Model | null, latency: number, to?: P, distance?: number, set?: number, press = false, watch?: (t: number, env: LabEnv) => void, own: Lanes = { highwayLane: 'right', cityLane: 'outer' }, way: GiveWay | null = null): ApTrip {
  const env = new LabEnv();
  env.reset(sc);
  const { phys: b, sc: { track, world } } = env;
  // (icy roads: slower, as in the game)
  const slow = 1 - 0.35 * (sc.ground.ice ?? 0) * feels(sc.board.id);
  const paramsAt = boardOf(sc.board, sc.ground), ap = new AutopilotSystem(() => 0.5), co = new CoPilot();
  const end = track.at(track.length), dest = to ?? { x: end.x, z: end.z };
  const obs = new Float32Array(OBS_FULL);
  let answer: { drive: number; steer: number } | null = null, coming: { drive: number; steer: number } | null = null, due = 0, next = 0;
  let t = 0, lastSteer = 0, wobble = 0, maxLat = 0, sumLat = 0, n = 0, brake = 0, v0 = b.speed, near = 0;
  const dt = 1 / FPS;
  let outcome: ApTrip['outcome'] = 'tooLong', reds = 0;
  let sway = 0, plain = 0, flips = 0, pedal = 0, lat0 = 0;
  let ask = 2;
  const news: Record<string, number> = {};
  let there = false, wait = 0, clear = 0, held = 0, above = 0, reached = 0;
  const passed = sc.stops.map(() => false), halted = sc.stops.map(() => false);
  while (t < sc.time * (to ? 1 : 1.5)) {
    const p = paramsAt(b.speed, env.slip(dt));
    const cars: NearbyVehicle[] = env.actors.filter((a) => a.plan.type !== 'walker').map((a) => ({ x: a.x, z: a.z, heading: a.heading, speed: a.speed, rider: a.plan.type === 'rider', l: a.hl * 2, w: a.hw * 2 }));
    const people = env.actors.filter((a) => a.plan.type === 'walker').map((a) => ({ x: a.x, z: a.z }));
    const hit = (a: { x: number; z: number }, c: { x: number; z: number }, r: number) => {
      const len = Math.hypot(c.x - a.x, c.z - a.z);
      return len < 0.05 ? Infinity : world.raycast(a.x, a.z, (c.x - a.x) / len, (c.z - a.z) / len, len, r, b.y + 0.05);
    };
    if (press && !co.passing.state && t > ask) {
      co.passing.ask();
      ask = t + 4;
    }
    const told = co.passing.news();
    if (told) news[told] = (news[told] ?? 0) + 1;
    way?.update(dt, { x: b.x, z: b.z, heading: b.heading, speed: b.speed }, env.actors.filter((a) => a.plan.siren));
    const lanes = co.lanes(dt, own, p.maxSpeed * 0.98, model !== null && !watch), pace = slow * (way?.pace ?? 1);
    const out = ap.update(dt, {
      x: b.x, z: b.z, y: b.y, heading: b.heading, speed: Math.max(0, b.forwardSpeed), boardMaxSpeed: p.maxSpeed, boardAccel: p.accel, boardBrake: p.brakeDecel, boardSteerRate: p.steerRate,
      module: 'pro', cruiseKmh: (set ?? 50) * pace, highwayKmh: (set ?? 110) * pace, safetyDistance: distance ?? 20, ...(way ? way.lanes(lanes) : lanes), destination: dest, queuedTurn: null, time: sc.clock + t,
      vehicles: () => cars, pedestrians: () => people, staticHit: (a, c) => hit(a, c, 0.5), isClear: (a, c) => hit(a, c, 0.75) === Infinity,
    });
    if (out.arrived) {
      outcome = 'arrived';
      break;
    }
    if (out.disengage) {
      outcome = 'gaveUp';
      break;
    }
    if (model || press) co.look(ap.lane, { body: b, params: p, movers: () => env.actors, distance, ray: (dx, dz, reach, r = 0.4, x = b.x, z = b.z) => world.castRay(x, z, dx, dz, reach, r, b.y + 0.1) });
    if (model) {
      if (coming && t >= due) {
        answer = coming;
        coming = null;
      }
      if (t >= next) {
        next = t + 0.1 - 1e-6;
        if (co.observe(obs, 0)) {
          coming = { ...model(obs) };
          due = t + latency;
          if (!latency) {
            answer = coming;
            coming = null;
          }
        } else answer = coming = null;
      }
      co.steer(dt, out, answer);
    }
    watch?.(t, env);
    // The speed chosen: once there (or after 15 s), whenever the autopilot too would ride at it
    if (set !== undefined) {
      const v = b.speed * 3.6, near = nearSpeed(set);
      above = Math.max(above, v - set);
      wait = out.targetKmh >= set * 0.995 ? wait + dt : 0;
      // (slowed down for a light or a bend: once more from when it is back at it, 15 s at most)
      if (!wait) there = false;
      else {
        if (Math.abs(v - set) <= near || wait > 15) there = true;
        if (there) {
          clear += dt;
          reached += v * dt;
          if (Math.abs(v - set) <= near) held += dt;
        }
      }
    }
    wobble += Math.abs(out.control.steer - lastSteer);
    lastSteer = out.control.steer;
    const k = Math.max(1, Math.min(10, Math.max(Math.ceil((b.speed * dt) / 0.6), Math.ceil(dt / 0.02))));
    const ev = b.stepMounted(dt, out.control, p, true, () => {
      env.moveActors(dt / k);
      env.touchActors();
    });
    t += dt;
    env.t = t;
    const pos = track.project(b.x, b.z, near, 8, 4 + b.speed * dt * 3);
    near = env.s = pos.s;
    env.lat = pos.lat;
    maxLat = Math.max(maxLat, Math.abs(pos.lat));
    // (about the autopilot's line, or the lab's when it has none)
    const line = model && co.line ? co.place.lat : pos.lat;
    if (b.speed > 2 && Math.abs(track.curvature(near)) < 0.004 && Math.abs(line - lat0) < 0.3 && Math.abs(line) < 1) {
      sway += Math.abs(line - lat0);
      plain += dt;
    }
    lat0 = line;
    const push = out.control.throttle > 0.05 ? 1 : out.control.brake > 0.05 ? -1 : 0;
    if (push && pedal && push !== pedal) flips++;
    pedal = push || pedal;
    sumLat += Math.abs(pos.lat);
    n++;
    brake = Math.max(brake, (v0 - b.speed) / dt);
    v0 = b.speed;
    env.updateStops(dt);
    // Red lights run: over the line, the light red for half a second at least; STOP signs: never stopped at
    sc.stops.forEach((l, i) => {
      if (passed[i]) return;
      const d = l.s - near;
      if (d < 6 && d > -1.5 && b.speed < 0.5) halted[i] = true;
      if (d > -1.5) return;
      passed[i] = true;
      if (l.hard ? l.hard(t) && l.hard(t - 0.5 - 1.5 / Math.max(1, b.speed)) : !halted[i]) reds++;
    });
    if (env.hit) {
      outcome = env.hit as ApTrip['outcome'];
      break;
    }
    if (ev.fell) {
      outcome = 'fell';
      break;
    }
    if (ev.impactSpeed > 1.5) {
      outcome = 'crash';
      break;
    }
  }
  // (a trip for so many seconds: ridden without trouble)
  if (to && outcome === 'tooLong' && near > 200) outcome = 'arrived';
  const all = co.time.pilot + co.time.usual || 1, gone = env.actors.filter((a) => a.plan.type !== 'walker' && a.plan.dir > 0 && a.plan.s > 0 && a.s + a.hl < near - 1).length;
  return { outcome, time: t, reds, maxLat, meanLat: sumLat / Math.max(1, n), wobble: wobble / Math.max(1, t), brake, sway: sway / Math.max(1, plain), flips: (60 * flips) / Math.max(1, t), pilot: co.time.pilot / all, guard: co.time.guard / all, passed: gone, speed: near / Math.max(1, t), news, ...(set === undefined ? {} : { clear, held, above, cruise: reached / Math.max(0.01, clear) }) };
}

/** Marks of many trips. */
export function sumUp(l: ApTrip[]) {
  const mean = (f: (t: ApTrip) => number) => l.reduce((a, t) => a + f(t), 0) / l.length;
  const bad: Record<string, number> = {};
  for (const t of l) {
    if (t.outcome !== 'arrived') bad[t.outcome] = (bad[t.outcome] ?? 0) + 1;
    if (t.reds) bad.red = (bad.red ?? 0) + 1;
  }
  return { trips: l.length, ok: l.filter((t) => t.outcome === 'arrived' && !t.reds).length, bad, time: mean((t) => t.time), meanLat: mean((t) => t.meanLat), maxLat: Math.max(...l.map((t) => t.maxLat)), wobble: mean((t) => t.wobble), sway: mean((t) => t.sway), flips: mean((t) => t.flips), brake: mean((t) => t.brake), pilot: mean((t) => t.pilot), guard: mean((t) => t.guard) };
}
