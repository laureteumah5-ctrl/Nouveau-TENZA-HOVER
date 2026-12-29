// Many pilots at once for the training in Python (ai/train/tenza_lab.py). One
// worker per processor core; it reads its orders on stdin and answers on stdout:
//   [type: u32][length: u32][body]
//   1  settings (JSON): { n, seed, kinds: {kind: weight}, hard: [min, max], teacher, frames, guard }
//      → the first observations
//   2  actions (float32, n × 2) → one step for everyone
//   3  play a list of trips (JSON: [[kind, seed, hard, metres to keep behind someone (or none)], …]), then nothing: used to
//      mark a model on the same trips every time
// Answer: [n × OBS observations][n rewards][n ends (0 / 1)][n × 2 reference driver's
// answers, if asked][u32 length + JSON: the trips that just ended]
// A pilot whose trip ends starts another at once; its observation is then the new trip's.
import './headless';
import fs from 'node:fs';
import { ACT_SIZE, OBS_FULL, layoutOf } from '../../src/ai/observation';
import { DISTANCE } from '../../src/ai/follow';
import { LabEnv } from './LabEnv';
import { REWARD } from './reward';
import { referenceDrive } from './reference';
import { guard, standing } from '../../src/ai/guard';
import { unstick } from './unstick';
import { AROUND, FOLLOW, ICE, KINDS, TOGETHER, makeScenario, type Kind } from './scenarios';
import { EXAM_SEATS, Road } from './together';
import { Rng } from './rng';

const wait = new Int32Array(new SharedArrayBuffer(4));
function readAll(n: number): Buffer | null {
  const b = Buffer.allocUnsafe(n);
  let at = 0;
  while (at < n) {
    try {
      const k = fs.readSync(0, b, at, n - at, null);
      if (k === 0) return null;
      at += k;
    } catch (e) {
      const c = (e as NodeJS.ErrnoException).code;
      if (c === 'EOF') return null;
      if (c !== 'EAGAIN') throw e;
      Atomics.wait(wait, 0, 0, 0.2);
    }
  }
  return b;
}
function writeAll(b: Uint8Array) {
  let at = 0;
  while (at < b.length) {
    try {
      at += fs.writeSync(1, b, at, b.length - at);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EAGAIN') throw e;
      Atomics.wait(wait, 0, 0, 0.2);
    }
  }
}

let envs: LabEnv[] = [];
let kinds: Kind[] = [];
let weights: number[] = [];
let hard: [number, number] = [0, 1];
let teacher: boolean | string = false;
let rng = new Rng(1);
/** Fixed list to play, or null: trips drawn at random, for ever. */
let list: [Kind, number, number, number?][] | null = null;
let idle: boolean[] = [];
/** The shared roads, and which pilot is on which. */
let roads: Road[] = [];
let on: (Road | null)[] = [];
function share(i: number, seed: () => number, level: () => number, d?: number, exam = false) {
  // (the emptiest road first; at the exam, the road of that number)
  const open = exam ? roads.filter((x) => x.seed === seed() && x.joined < EXAM_SEATS) : roads.filter((x) => x.open).sort((a, b) => a.riders.size - b.riders.size);
  let road = open.find((x) => x.join(envs[i], d));
  while (!road) {
    const x = new Road(seed(), level());
    if (x.join(envs[i], d)) roads.push((road = x));
  }
  on[i] = road;
}
let obs = new Float32Array(0), rew = new Float32Array(0), end = new Float32Array(0), ref = new Float32Array(0);

function next(i: number) {
  if (list) {
    const q = list.shift();
    idle[i] = !q;
    if (q?.[0] === TOGETHER) share(i, () => q[1], () => q[2], q[3], true);
    else if (q) envs[i].reset(makeScenario(...q));
    return;
  }
  let x = rng.next() * weights.reduce((a, b) => a + b, 0), k = 0;
  while (k < kinds.length - 1 && (x -= weights[k]) > 0) k++;
  // (seeds under a million are kept for the marks: never trained on)
  const seed = () => 1_000_000 + Math.floor(rng.next() * 2 ** 31), level = () => rng.range(hard[0], hard[1]);
  // (every distance the game offers: 5, 10 … 60 m)
  const far = () => Math.min(DISTANCE.max, DISTANCE.min + 5 * Math.floor(rng.next() * 12));
  if (kinds[k] === TOGETHER) share(i, seed, level, far());
  else envs[i].reset(makeScenario(kinds[k], seed(), level(), far()));
}
function toGoRound(e: LabEnv): boolean {
  const o = e.sense(), far = 14 + 3 * Math.hypot(o.body.vx, o.body.vz);
  return o.movers.some((m) => {
    if (!standing(m) || Math.hypot(m.x - o.body.x, m.z - o.body.z) > far) return false;
    const at = o.track.project(m.x, m.z, o.s + 15, 25, 60);
    // (whoever waits at the light ahead, as we have to, is no obstacle)
    if (o.stopAt !== null && at.s < o.stopAt + 1) return false;
    return at.s > o.s - 1.2 && Math.abs(at.lat) < o.track.halfWidth + 0.25;
  });
}
/** Halted short of a line, or of the end, with nobody in the way: it creeps on (it would wait there for ever). NaN elsewhere. */
function creepsOn(e: LabEnv): { drive: number; steer: number } {
  const o = e.sense(), v = Math.hypot(o.body.vx, o.body.vz), left = o.stopAt !== null ? o.stopAt - o.s : o.track.length - o.s < 9 ? 5 : 0;
  return { drive: left > 2.3 && left < 9 && v < 1.2 && guard(o, { drive: 0.35, steer: 0 }).why === null ? 0.35 : NaN, steer: NaN };
}
/** What a careful rider does with the pedal: brakes just before the guard would, stays put when it may not go, creeps up to the line it halted short of. (Steering: NaN, its own.) */
function careful(e: LabEnv): { drive: number; steer: number } {
  const o = e.sense(), b = o.body, v = Math.hypot(b.vx, b.vz), left = o.stopAt === null ? 0 : o.stopAt - o.s;
  if (v < 0.3) {
    const why = guard(o, { drive: 0.5, steer: 0 }).why;
    if (why !== null && why !== 'speed') return { drive: -0.3, steer: NaN };
  } else {
    // (as if it rode a little faster)
    const k = 1.03 + 0.3 / v, g = guard({ ...o, body: { x: b.x, z: b.z, heading: b.heading, vx: b.vx * k, vz: b.vz * k, yawRate: b.yawRate * k, balance: b.balance, balanceVel: b.balanceVel, lateralG: b.lateralG, pitch: b.pitch, airborne: b.airborne } }, { drive: 1, steer: 0 });
    if (g.why !== null && g.why !== 'speed') return { drive: Math.max(-1, g.drive - 0.05), steer: NaN };
  }
  return { drive: left > 2.3 && left < 9 && v < 1.2 ? 0.35 : NaN, steer: NaN };
}
/** Standing still for nothing, or beside someone at a walk: how to get going again (unstick.ts); coming up to someone in the lane: as the reference driver. NaN elsewhere. The same moment always gets the same answer: train.py leaves out those where the pilot sets off by itself. */
function goesAgain(e: LabEnv): { drive: number; steer: number } {
  const o = e.sense(), v = e.phys.speed;
  const u = v < 0.3 || (v < 1.1 && o.movers.some((m) => standing(m) && Math.hypot(m.x - o.body.x, m.z - o.body.z) < 2.6)) ? unstick(o) : null;
  return u ?? (toGoRound(e) ? referenceDrive(o) : { drive: NaN, steer: NaN });
}
/** Is this trip on ice that the board feels? 1, or NaN: two teachers share the trips (train.py keep --icy). */
function onIce(e: LabEnv): { drive: number; steer: number } {
  const x = e.sense().params.brakeAhead !== undefined ? 1 : NaN;
  return { drive: x, steer: x };
}
function look(i: number) {
  if (idle[i]) {
    obs.fill(0, i * OBS_FULL, (i + 1) * OBS_FULL);
    return;
  }
  envs[i].observe(obs, i * OBS_FULL);
  if (teacher) {
    // ('round': its answers only where someone stands in the lane ahead, or where it halted for nothing, NaN elsewhere)
    // ('unstick': where it stands still for nothing or has someone to go round, NaN elsewhere)
    // ('careful': where the guard is about to brake or it halts short of a line, NaN elsewhere)
    const d = teacher === 'icy' ? onIce(envs[i]) : teacher === 'unstick' ? goesAgain(envs[i]) : teacher === 'careful' ? careful(envs[i]) : teacher === 'round' && !toGoRound(envs[i]) ? creepsOn(envs[i]) : referenceDrive(envs[i].sense());
    ref[i * 2] = d.drive;
    ref[i * 2 + 1] = d.steer;
  }
}
function lookAll() {
  for (const x of roads) x.meet();
  for (let i = 0; i < envs.length; i++) look(i);
}
const bytes = (a: Float32Array) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
function answer(ended: unknown[]) {
  const j = Buffer.from(JSON.stringify(ended));
  const h = Buffer.alloc(4);
  h.writeUInt32LE(j.length);
  writeAll(Buffer.concat([bytes(obs), bytes(rew), bytes(end), ...(teacher ? [bytes(ref)] : []), h, j]));
}
function setup(n: number, frames: number, guarded: boolean) {
  envs = Array.from({ length: n }, () => new LabEnv());
  for (const e of envs) Object.assign(e, { frames, guarded });
  idle = envs.map(() => false);
  on = envs.map(() => null);
  roads = [];
  obs = new Float32Array(n * OBS_FULL);
  rew = new Float32Array(n);
  end = new Float32Array(n);
  ref = new Float32Array(n * ACT_SIZE);
}

// First of all: what this lab is
{
  const j = Buffer.from(JSON.stringify({ obsVersion: layoutOf(OBS_FULL), obsSize: OBS_FULL, actSize: ACT_SIZE, kinds: KINDS, follow: FOLLOW, around: AROUND, ice: ICE, together: TOGETHER, seats: EXAM_SEATS, reward: REWARD }));
  const h = Buffer.alloc(4);
  h.writeUInt32LE(j.length);
  writeAll(Buffer.concat([h, j]));
}
for (;;) {
  const head = readAll(8);
  if (!head) break;
  const type = head.readUInt32LE(0), body = readAll(head.readUInt32LE(4));
  if (!body) break;
  if (type === 1 || type === 3) {
    const o = JSON.parse(body.toString()) as { n: number; seed?: number; kinds?: Record<string, number>; hard?: [number, number]; teacher?: boolean | string; frames?: number; guard?: boolean; trips?: [Kind, number, number, number?][] };
    teacher = o.teacher ?? false;
    hard = o.hard ?? [0, 1];
    kinds = Object.keys(o.kinds ?? {}) as Kind[];
    weights = Object.values(o.kinds ?? {});
    rng = new Rng(o.seed ?? 1);
    list = type === 3 ? [...o.trips!] : null;
    setup(o.n, o.frames ?? 1, Boolean(o.guard));
    for (let i = 0; i < envs.length; i++) {
      next(i);
    }
    lookAll();
    answer([]);
  } else {
    const act = new Float32Array(body.buffer.slice(body.byteOffset, body.byteOffset + body.length));
    const ended: unknown[] = [];
    for (let i = 0; i < envs.length; i++) {
      rew[i] = end[i] = 0;
      if (idle[i]) continue;
      const e = envs[i];
      rew[i] = e.step(act[i * 2], act[i * 2 + 1]);
      if (e.outcome !== 'running') {
        end[i] = 1;
        ended.push({ kind: e.sc.kind, seed: e.sc.seed, hard: e.sc.hard, ok: e.success, ...e.stats() });
      }
    }
    // (once everybody has moved: two pilots of a road see the same moment)
    for (const x of roads) x.tick();
    for (let i = 0; i < envs.length; i++) if (end[i]) {
      on[i]?.leave(envs[i]);
      on[i] = null;
    }
    roads = roads.filter((x) => x.riders.size > 0);
    for (let i = 0; i < envs.length; i++) if (end[i]) next(i);
    lookAll();
    answer(ended);
  }
}
