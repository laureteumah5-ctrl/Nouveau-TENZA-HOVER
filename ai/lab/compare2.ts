// The same comparison away from the city's streets: highway, Les Érables, the Cèdres.
import './headless';
import fs from 'node:fs';
import { anywhereTrip, sumUp } from './autopilotTrip';
import { answers, type PilotFile } from './network';
import { highwayLanePoint, highwayLaneOffset, highwayFrame, type Pose } from '../../src/game/engine/RoutePlanner';
import { PLACES } from '../../src/data/places';
import { insideErables } from '../../src/data/erables';
import { insideResidential } from '../../src/data/residential';

const file = process.argv[2] ?? 'ai/brain/pilot-v2.json';
const model = answers(JSON.parse(fs.readFileSync(file, 'utf8')) as PilotFile);
const hw = (s: number, side: 1 | -1): Pose => {
  const p = highwayLanePoint(s, highwayLaneOffset(side, 'right')), f = highwayFrame(s);
  return { x: p.x, z: p.z, heading: Math.atan2(f.t.x * side, f.t.z * side) };
};
const place = (zone: string, i: number) => {
  const l = PLACES.filter((p) => (zone === 'erables' ? insideErables : insideResidential)(p.x, p.z));
  return l[(i * 7) % l.length];
};
const plans: Record<string, (i: number) => [Pose, { x: number; z: number }, number, number]> = {
  highway: (i) => [hw(3000 + 700 * i, 1), place('erables', i), [3, 5, 8][i % 3], 60],
  erables: (i) => { const a = place('erables', i), b = place('erables', i + 3); return [{ x: a.x, z: a.z, heading: i }, b, [0, 3, 5][i % 3], 90]; },
  cedres: (i) => { const a = place('residential', i), b = place('residential', i + 4); return [{ x: a.x, z: a.z, heading: i }, b, [0, 3, 5][i % 3], 90]; },
};
for (const [name, plan] of Object.entries(plans)) {
  const run = (m: typeof model | null) => Array.from({ length: 8 }, (_, i) => anywhereTrip(i + 1, ...plan(i), m, 0.05));
  const a = run(null), b = run(model);
  const f = (l: ReturnType<typeof run>) => { const s = sumUp(l); return `${s.ok}/${s.trips} ${JSON.stringify(s.bad)} lat ${s.meanLat.toFixed(2)} (max ${s.maxLat.toFixed(2)}) wobble ${s.wobble.toFixed(3)} brake ${s.brake.toFixed(1)} AI ${(100 * s.pilot).toFixed(0)} % guard ${(100 * s.guard).toFixed(1)} % ${s.time.toFixed(0)} s`; };
  console.log(name, '\n  usual', f(a), '\n  pilot', f(b));
}
