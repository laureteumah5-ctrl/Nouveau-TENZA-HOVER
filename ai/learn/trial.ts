// One processor core of the judge (ai/learn/judge.ts): plays the trips it is
// told with the pilot it is told, in the game's own code.
import '../lab/headless';
import fs from 'node:fs';
import { LabEnv } from '../lab/LabEnv';
import { answers, network, type PilotFile } from '../lab/network';
import { makeScenario, type Kind } from '../lab/scenarios';
import { autopilotTrip } from '../lab/autopilotTrip';
import { town } from '../lab/npcTown';
import type { Town, Trip } from './verdict';

export type Job =
  /** Trips of the lab, with the guard, at `frames` physics steps per decision (1: 10 a second, 6: 60). */
  | { type: 'lab'; test: string; pilot: string; frames: number; trips: [Kind, number, number, number?][] }
  /** Trips through the city with the game's autopilot, the pilot at its controls. */
  | { type: 'autopilot'; test: string; pilot: string; seeds: number[] }
  /** The city's hoverboarders in the traffic. */
  | { type: 'town'; pilot: string; seed: number; minutes: number };
export interface Done { trips: Trip[]; towns: Town[] }

// (the city's models are of no interest here, nor are their loader's remarks)
console.warn = () => {};
const files = new Map<string, PilotFile>();
const pilotOf = (f: string) => files.get(f) ?? files.set(f, JSON.parse(fs.readFileSync(f, 'utf8')) as PilotFile).get(f)!;
const env = new LabEnv();

export async function play(j: Job): Promise<Done> {
  if (j.type === 'town') {
    const m = await town(j.pilot, j.seed, j.minutes);
    return { trips: [], towns: [{ seed: j.seed, ridden: m.ridden, cars: m.cars, things: m.things, npcs: m.npcs, reds: m.reds, stuck: m.stuck }] };
  }
  if (j.type === 'autopilot') {
    const model = answers(pilotOf(j.pilot));
    return { towns: [], trips: j.seeds.map((seed) => {
      const t = autopilotTrip(seed, (seed % 10) / 5, model, 0.05), ok = t.outcome === 'arrived' && !t.reds;
      // (no reward there: quick and smooth, in the same order of size)
      return { test: j.test, id: `${seed}`, kind: 'city', ok, out: t.outcome === 'arrived' && t.reds ? 'ranRed' : t.outcome, reward: -t.time / 10 - t.wobble * 5, time: t.time, guard: t.guard };
    }) };
  }
  const drive = network(pilotOf(j.pilot));
  env.guarded = true;
  env.frames = j.frames;
  return { towns: [], trips: j.trips.map(([kind, seed, hard, distance]) => {
    env.reset(makeScenario(kind, seed, hard, distance));
    while (env.outcome === 'running') {
      const a = drive(env);
      env.step(a.drive, a.steer);
    }
    const s = env.stats();
    return { test: j.test, id: `${kind} ${seed} ${distance ?? ''}`, kind: distance ? `${distance} m` : kind, ok: env.success, out: s.outcome === 'arrived' && s.reds ? 'ranRed' : s.outcome, reward: s.reward, time: s.time, guard: s.guard, over: s.over, speed: s.meanSpeed, behind: s.behind, kept: s.kept, ratio: s.ratio };
  }) };
}

if (process.send) {
  process.on('message', (j: Job) => void play(j).then((d) => process.send!(d), (e) => {
    console.error(e);
    process.exit(1);
  }));
}
