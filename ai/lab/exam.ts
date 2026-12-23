// The two exams of ai/train/train.py taken in plain TypeScript, trip by trip,
// with the moment of every hit: npx tsx ai/lab/exam.ts [pilot.json] [frames] [shard/shards] [kind | all] [fresh trips per kind: other trips than the exams', from seed 30000]
import './headless';
import fs from 'node:fs';
import { LabEnv } from './LabEnv';
import { network, type PilotFile } from './network';
import { KINDS, makeScenario, type Kind } from './scenarios';

const [file = 'ai/brain/pilot-v2.json', frames = '1', shard = '0/1', only = 'all', fresh = '0'] = process.argv.slice(2);
const drive = network(JSON.parse(fs.readFileSync(file, 'utf8')) as PilotFile);
const [k, of] = shard.split('/').map(Number);
type Trip = [string, Kind, number, number];
const all: Trip[] = [];
for (const kind of KINDS) {
  if (Number(fresh)) {
    for (let i = 0; i < Number(fresh); i++) all.push(['fresh', kind, 30000 + i, (i % 21) / 10]);
    continue;
  }
  for (let i = 0; i < 100; i++) all.push(['normal', kind, i, (i % 10) / 9]);
  for (let i = 0; i < 50; i++) all.push(['hard', kind, 5000 + i, 1.5 + (0.5 * (i % 6)) / 5]);
}
const mine = all.filter((t, i) => i % of === k && (only === 'all' || t[1] === only));
const env = new LabEnv();
env.guarded = true;
env.frames = Number(frames);
let ok = 0;
for (const [ex, kind, seed, hard] of mine) {
  env.reset(makeScenario(kind, seed, hard));
  let last: unknown = null;
  while (env.outcome === 'running') {
    const a = drive(env), b = env.phys;
    last = { a, v: b.speed, s: env.s, lat: env.lat };
    env.step(a.drive, a.steer);
  }
  if (env.success) {
    ok++;
    continue;
  }
  const b = env.phys, near = env.actors.map((a) => {
    const dx = a.x - b.x, dz = a.z - b.z, fx = Math.sin(b.heading), fz = Math.cos(b.heading);
    return { type: a.plan.type, dir: a.plan.dir, ahead: +(dx * fx + dz * fz).toFixed(1), right: +(-dx * fz + dz * fx).toFixed(1), v: +a.v.toFixed(1), lat: +a.lat.toFixed(1) };
  }).filter((a) => Math.hypot(a.ahead, a.right) < 12);
  console.log(JSON.stringify({ ex, kind, seed, hard: +hard.toFixed(2), out: env.outcome, reds: env.reds, t: +env.t.toFixed(1), v: +b.speed.toFixed(1), lat: +env.lat.toFixed(2), half: +env.sc.track.halfWidth.toFixed(1), last, near }));
}
console.log(JSON.stringify({ trips: mine.length, ok }));
