// The judge: a candidate against the pilot the game has, on the same trips.
//
//   npx tsx ai/learn/judge.ts <candidate.json> [--against ai/brain/pilot-vN.json] [--draw 20261223]
//     [--size 1] [--all] [--out report.json]
//
// The easy tests come first; it stops at the first one that says no (--all: goes on to the end).
//   exams     the 1800 trips every pilot of the brain has taken, 10 and 60 physics steps a second
//   fresh     500 trips of each kind, drawn from `--draw`: never the same from one judgement to
//             the next, so that no pilot can be chosen for being lucky on known trips
//   distances behind someone, asked to keep 5, 10, 25, 40 then 60 m: 100 trips each, drawn too
//   standing  200 trips with people who stand in the lane, to go round
//   together  60 shared roads, four copies of the pilot on each (ai/lab/together.ts): 240 trips
//   autopilot 200 trips through the city with the game's autopilot
//   ice       2400 trips on roads with sheets of ice (every kind of ride, mostly on the boards that
//             slide), drawn too; then 100 through the icy city with the autopilot
//   chosen speed  56 trips with the player's own speed, 10 to 130 km/h: held, never 5 km/h above
//   overtaking  120 trips behind somebody slow, on two lanes: gone past, without touching anyone
//   town      the city's hoverboarders in the traffic, 8 draws of 3 minutes
// Answers 0 (accepted), 3 (refused); anything else: the judgement did not take place.
import { fork, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AROUND, DISTANCES, FOLLOW, ICE, KINDS, TOGETHER, type Kind } from '../lab/scenarios';
import type { Done, Job } from './trial';
import { FRESH, GAPS, ON_ICE, verdict, type Played, type Trip, type Verdict, CRUISE, PASSING, SLOW_AHEAD } from './verdict';

const ROOT = path.resolve(import.meta.dirname, '../..');
export interface Marks { trips: number; success: number; reward: number; time: number; guard: number; over: number; speed: number; failures: Record<string, number>; /** At the speed chosen: share of the time, the most above it (km/h). */ held?: number; above?: number; /** Trips more than 5 km/h over the limit at some moment; slow vehicles gone past, per trip (there are two). */ fast?: number; passed?: number; /** Behind someone: share of that time at the distance asked for, and mean of distance / distance asked for. */ kept?: number; ratio?: number; /** Swaying on straight road (m/s sideways); time against the autopilot alone (town). */ sway?: number; against?: number }
export interface Report extends Verdict {
  made: string; draw: number; size: number; seconds: number;
  candidate: { sha256: string }; against: { version: number | null; sha256: string };
  /** What was ridden, and the marks of both at each test (all, then per kind). */
  tests: Record<string, { candidate: Record<string, Marks>; current: Record<string, Marks> }>;
  towns: { candidate: Played['towns']; current: Played['towns'] };
}

type Lab = [Kind, number, number, number?];
/** The two exams of ai/train/train.py, the same numbers. */
export const exams = (part = 1): Record<string, Lab[]> => ({
  'exam normal': KINDS.flatMap((k) => Array.from({ length: Math.round(100 * part) }, (_, i): Lab => [k, i, (i % 10) / 9])),
  'exam hard': KINDS.flatMap((k) => Array.from({ length: Math.round(50 * part) }, (_, i): Lab => [k, 5000 + i, 1.5 + (0.5 * (i % 6)) / 5])),
});
/** New trips for this draw (the trainings never use seeds under a million, nor the exams those over 50 000). */
export const fresh = (draw: number, n: number): Lab[] => {
  const from = 50_000 + (((draw * 7919) % 940) + 940) % 940 * 1000;
  return KINDS.flatMap((k) => Array.from({ length: n }, (_, i): Lab => [k, from + i, (i % 21) / 10]));
};

/** The same trips' numbers whatever the distance asked for. */
export const gaps = (draw: number, n: number): Lab[] => {
  const from = 50_000 + (((draw * 7919) % 940) + 940) % 940 * 1000;
  return DISTANCES.flatMap((d) => Array.from({ length: n }, (_, i): Lab => [FOLLOW, from + i, (i % 21) / 10, d]));
};

export function marks(l: Trip[]): Record<string, Marks> {
  const out: Record<string, Marks> = {};
  for (const k of ['all', ...new Set(l.map((t) => t.kind))]) {
    const m = l.filter((t) => k === 'all' || t.kind === k), mean = (f: (t: Trip) => number, d: number) => +(m.reduce((s, t) => s + f(t), 0) / m.length).toFixed(d);
    const failures: Record<string, number> = {};
    for (const t of m) if (!t.ok) failures[t.out] = (failures[t.out] ?? 0) + 1;
    out[k] = { trips: m.length, success: mean((t) => +t.ok, 4), reward: mean((t) => t.reward, 2), time: mean((t) => t.time, 1), guard: mean((t) => t.guard, 4), over: mean((t) => t.over ?? 0, 4), speed: mean((t) => t.speed ?? 0, 2), failures };
    const behind = m.reduce((s, t) => s + (t.behind ?? 0), 0), part = (f: (t: Trip) => number) => +(m.reduce((s, t) => s + f(t), 0) / behind).toFixed(3);
    if (m.some((t) => t.fast !== undefined)) out[k].fast = m.filter((t) => (t.fast ?? 0) > 0).length;
    if (m.some((t) => t.clear !== undefined)) Object.assign(out[k], { held: +(m.reduce((s, t) => s + (t.held ?? 0), 0) / Math.max(0.01, m.reduce((s, t) => s + (t.clear ?? 0), 0))).toFixed(3), above: +Math.max(...m.map((t) => t.above ?? 0)).toFixed(1) });
    if (m.some((t) => t.passed !== undefined)) out[k].passed = mean((t) => t.passed ?? 0, 3);
    if (m.some((t) => t.sway !== undefined)) out[k].sway = mean((t) => t.sway ?? 0, 4);
    const usual = m.filter((t) => t.usual !== undefined && t.ok);
    if (usual.length) out[k].against = +(usual.reduce((s, t) => s + t.time, 0) / usual.reduce((s, t) => s + t.usual!, 0)).toFixed(4);
    if (behind > 0) Object.assign(out[k], { kept: part((t) => t.kept ?? 0), ratio: part((t) => t.ratio ?? 0) });
  }
  return out;
}

const pace = (m: Marks) => (m.speed ? ` ${(m.speed * 3.6).toFixed(1)} km/h, ${(100 * m.over).toFixed(1)} % over the limit, reward ${m.reward.toFixed(1)}` : '');
const apart = (m: Record<string, Marks>) => Object.entries(m).filter(([k]) => k !== 'all').map(([k, x]) => `${k} ${(100 * (x.kept ?? 0)).toFixed(0)} % (×${(x.ratio ?? 0).toFixed(2)})`).join(', ');
const cut = <T>(l: T[], n: number) => Array.from({ length: Math.ceil(l.length / n) }, (_, i) => l.slice(i * n, (i + 1) * n));

/** The tests in their order: what each one plays with one pilot. */
export function tests(draw: number, size: number): [string, (pilot: string) => Job[]][] {
  const lab = (test: string, trips: Lab[], frames: number) => (pilot: string): Job[] => cut(trips, 40).map((t) => ({ type: 'lab', test, pilot, frames, trips: t }));
  const ex = Object.entries(exams(size)), first = 1000 + (draw % 50_000) * 10;
  return [
    ...ex.map(([n, t]): [string, (p: string) => Job[]] => [n, lab(n, t, 1)]),
    ...ex.map(([n, t]): [string, (p: string) => Job[]] => [`${n}, 60 a second`, lab(`${n}, 60 a second`, t, 6)]),
    [GAPS, lab(GAPS, gaps(draw, Math.round(100 * size)), 1)],
    ['standing people', lab('standing people', Array.from({ length: Math.round(200 * size) }, (_, i): Lab => [AROUND, 50_000 + ((((draw * 7919) % 940) + 940) % 940) * 1000 + i, (i % 21) / 10]), 1)],
    ['together', (pilot) => cut(Array.from({ length: Math.max(1, Math.round(60 * size)) }, (_, i): Lab => [TOGETHER, 50_000 + ((((draw * 7919) % 940) + 940) % 940) * 1000 + i, (i % 21) / 10]), 5).map((trips) => ({ type: 'lab', test: 'together', pilot, frames: 1, trips }))],
    ['autopilot', (pilot) => cut(Array.from({ length: Math.round(200 * size) }, (_, i) => first + i), 10).map((seeds) => ({ type: 'autopilot', test: 'autopilot', pilot, seeds }))],
    [CRUISE, (pilot) => cut(Array.from({ length: Math.round(56 * size) }, (_, i) => first + i), 7).map((seeds) => ({ type: 'cruise', test: CRUISE, pilot, seeds }))],
    [PASSING, (pilot) => cut(Array.from({ length: Math.round(120 * size) }, (_, i) => first + i), 5).map((seeds) => ({ type: 'overtaking', test: PASSING, pilot, seeds }))],
    [ON_ICE, lab(ON_ICE, Array.from({ length: Math.round(2400 * size) }, (_, i): Lab => [ICE, 50_000 + ((((draw * 7919) % 940) + 940) % 940) * 1000 + i, (i % 21) / 10]), 1)],
    ['autopilot on ice', (pilot) => cut(Array.from({ length: Math.round(100 * size) }, (_, i) => first + i), 10).map((seeds) => ({ type: 'autopilot', test: 'autopilot on ice', pilot, seeds, icy: true }))],
    [FRESH, lab(FRESH, fresh(draw, Math.round(500 * size)), 1)],
    ['town', (pilot) => Array.from({ length: Math.max(1, Math.round(8 * size)) }, (_, i) => ({ type: 'town', pilot, seed: 100 + (draw % 100_000) * 10 + i, minutes: 3 }))],
  ];
}

/** Processes that play, one per core. */
export class Players {
  private free: ChildProcess[] = [];
  private all: ChildProcess[];
  private wait: (() => void)[] = [];
  constructor(n = os.cpus().length) {
    this.all = Array.from({ length: n }, () => fork(path.join(import.meta.dirname, 'trial.ts'), { execArgv: process.execArgv.length ? process.execArgv : ['--import', 'tsx'] }));
    this.free = [...this.all];
  }
  private async one(j: Job): Promise<Done> {
    while (!this.free.length) await new Promise<void>((r) => this.wait.push(r));
    const p = this.free.pop()!;
    try {
      return await new Promise<Done>((ok, ko) => {
        const gone = (c: number | null) => ko(new Error(`a player stopped (${c})`));
        p.once('exit', gone);
        p.once('message', (d) => {
          p.off('exit', gone);
          ok(d as Done);
        });
        p.send(j);
      });
    } finally {
      this.free.push(p);
      this.wait.shift()?.();
    }
  }
  async play(jobs: Job[]): Promise<Played> {
    const l = await Promise.all(jobs.map((j) => this.one(j)));
    return { trips: l.flatMap((d) => d.trips), towns: l.flatMap((d) => d.towns) };
  }
  close() {
    for (const p of this.all) p.kill();
  }
}

const sha = (f: string) => createHash('sha256').update((JSON.parse(fs.readFileSync(f, 'utf8')) as { data: string }).data).digest('hex');

export async function judge(o: { candidate: string; against: string; version?: number | null; draw: number; size?: number; all?: boolean; say?: (s: string) => void }): Promise<Report> {
  const size = o.size ?? 1, say = o.say ?? (() => {}), t0 = Date.now(), players = new Players();
  const a: Played = { trips: [], towns: [] }, b: Played = { trips: [], towns: [] };
  const out: Report['tests'] = {};
  let v: Verdict | null = null;
  try {
    for (const [name, jobs] of tests(o.draw, size)) {
      // (both together: the same moment, the same load)
      const [x, y] = await Promise.all([players.play(jobs(o.candidate)), players.play(jobs(o.against))]);
      for (const [to, from] of [[a, x], [b, y]] as const) {
        to.trips.push(...from.trips);
        to.towns.push(...from.towns);
      }
      if (x.trips.length) out[name] = { candidate: marks(x.trips), current: marks(y.trips) };
      v = verdict(a, b);
      const m = out[name];
      say(m ? `${name}: ${(100 * m.candidate.all.success).toFixed(1)} % ${JSON.stringify(m.candidate.all.failures)}${pace(m.candidate.all)}, the current pilot ${(100 * m.current.all.success).toFixed(1)} % ${JSON.stringify(m.current.all.failures)}${pace(m.current.all)} (${((Date.now() - t0) / 1000).toFixed(0)} s)`
        : `${name}: ${JSON.stringify(x.towns.map((t) => t.cars))} vehicles, the current pilot ${JSON.stringify(y.towns.map((t) => t.cars))} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);

      if (m?.candidate.all.fast !== undefined) say(`  more than 5 km/h over the limit: ${m.candidate.all.fast} trips, the current pilot ${m.current.all.fast}`);
      if (m?.candidate.all.sway !== undefined) say(`  swaying: ${m.candidate.all.sway} m/s sideways, the current pilot ${m.current.all.sway}${m.candidate.all.against ? `; time against the autopilot alone ×${m.candidate.all.against}, the current pilot ×${m.current.all.against}` : ''}`);
      if (name === CRUISE) say(`  at the speed chosen ${(100 * (m.candidate.all.held ?? 0)).toFixed(1)} % of the time, ${m.candidate.all.above} km/h above it at most; the current pilot ${(100 * (m.current.all.held ?? 0)).toFixed(1)} %, ${m.current.all.above} km/h`);
      if (name === PASSING) say(`  slow vehicles gone past, per trip: ${m.candidate.all.passed} of ${SLOW_AHEAD}, the current pilot ${m.current.all.passed}`);
      if (name === GAPS) say(`  distance kept: ${apart(m.candidate)}\n  the current pilot: ${apart(m.current)}`);
      // (as long as no new trip was ridden, "not better" says nothing yet)
      if (!v.accepted && !o.all && v.why !== 'no new trip was ridden') break;
    }
  } finally {
    players.close();
  }
  return { ...v!, made: new Date().toISOString().slice(0, 10), draw: o.draw, size, seconds: Math.round((Date.now() - t0) / 1000), candidate: { sha256: sha(o.candidate) }, against: { version: o.version ?? null, sha256: sha(o.against) }, tests: out, towns: { candidate: a.towns, current: b.towns } };
}

if (process.argv[1]?.endsWith('judge.ts')) {
  const args = process.argv.slice(2), opt = (n: string) => { const i = args.indexOf(`--${n}`); return i < 0 ? undefined : args.splice(i, 2)[1]; };
  const flag = (n: string) => { const i = args.indexOf(`--${n}`); return i >= 0 && args.splice(i, 1).length > 0; };
  const book = JSON.parse(fs.readFileSync(path.join(ROOT, 'ai/brain/versions.json'), 'utf8')) as { current: number };
  const other = opt('against'), out = opt('out'), draw = Number(opt('draw') ?? new Date().toISOString().slice(0, 10).replaceAll('-', '')), size = Number(opt('size') ?? 1), all = flag('all');
  if (args.length !== 1 || !Number.isFinite(draw) || !(size > 0)) {
    console.error('npx tsx ai/learn/judge.ts <candidate.json> [--against pilot.json] [--draw n] [--size 1] [--all] [--out report.json]');
    process.exit(2);
  }
  const r = await judge({ candidate: args[0], against: other ?? path.join(ROOT, `ai/brain/pilot-v${book.current}.json`), version: other ? null : book.current, draw, size, all, say: console.log });
  if (out) fs.writeFileSync(out, `${JSON.stringify(r, null, 1)}\n`);
  console.log(`\n${r.accepted ? 'ACCEPTED' : 'REFUSED'}: ${r.reasons.join(' ; ')}`);
  process.exitCode = r.accepted ? 0 : 3;
}
