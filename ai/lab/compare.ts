// The usual autopilot and TENZA PILOT on the same trips: npx tsx ai/lab/compare.ts [pilot.json] [first] [trips] [latency s]
import './headless';
import fs from 'node:fs';
import { autopilotTrip, sumUp } from './autopilotTrip';
import { answers, type PilotFile } from './network';

const [file = 'ai/brain/pilot-v2.json', first = '0', trips = '60', latency = '0.05'] = process.argv.slice(2);
const model = answers(JSON.parse(fs.readFileSync(file, 'utf8')) as PilotFile);
const run = (m: typeof model | null) => Array.from({ length: Number(trips) }, (_, i) => autopilotTrip(Number(first) + i, (i % 10) / 5, m, Number(latency)));
const a = run(null), b = run(model);
console.log(JSON.stringify({ usual: sumUp(a), pilot: sumUp(b) }, null, 1));
b.forEach((t, i) => (t.outcome !== 'arrived' || t.reds) && console.log(`pilot ${Number(first) + i}: ${t.outcome} ${t.reds} red, ${t.time.toFixed(0)} s, driving ${(100 * t.pilot).toFixed(0)} %`));
a.forEach((t, i) => (t.outcome !== 'arrived' || t.reds) && console.log(`usual ${Number(first) + i}: ${t.outcome} ${t.reds} red, ${t.time.toFixed(0)} s`));
