// Several pilots on the same road (ai/lab/together.ts): they meet for real, at
// the same moment; a knock is the fault of the one that rides into the other.
import '../ai/lab/headless';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { LabEnv } from '../ai/lab/LabEnv';
import { network, type PilotFile } from '../ai/lab/network';
import { makeScenario } from '../ai/lab/scenarios';
import { EXAM_SEATS, Road, SEATS, roadTrip } from '../ai/lab/together';

let passed = 0;
const failures: string[] = [];
function test(name: string, f: () => void) {
  try {
    f();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failures.push(name);
    console.error(`  ✗ ${name}\n    ${(e as Error).message}`);
  }
}
const brain = path.resolve(import.meta.dirname, '../ai/brain');
const book = JSON.parse(fs.readFileSync(path.join(brain, 'versions.json'), 'utf8')) as { current: number };
const pilot = network(JSON.parse(fs.readFileSync(path.join(brain, `pilot-v${book.current}.json`), 'utf8')) as PilotFile);
const crew = (n: number) => Array.from({ length: n }, () => Object.assign(new LabEnv(), { guarded: true }));

console.log('Plusieurs IA sur la même route');

test('chacune voit toutes les autres, là où elles sont vraiment', () => {
  const road = new Road(3, 1), all = crew(SEATS).filter((e) => road.join(e));
  assert.ok(all.length >= 3, `${all.length} on the road`);
  for (let k = 0; k < 60; k++) {
    road.meet();
    for (const e of road.riders) {
      const mates = e.actors.filter((a) => a.mate);
      assert.equal(mates.length, road.riders.size - 1);
      for (const a of mates) assert.ok(a.mate !== e && a.x === a.mate!.phys.x && a.z === a.mate!.phys.z);
    }
    const now = [...road.riders].map((e) => ({ e, a: pilot(e) }));
    for (const { e, a } of now) e.step(a.drive, a.steer);
    for (const { e } of now) if (e.outcome !== 'running') road.leave(e);
    road.tick();
  }
});

test('entre deux décisions, elles avancent à leur vitesse (moins de 15 cm d’écart)', () => {
  const road = new Road(5, 0.6), all = crew(4).filter((e) => road.join(e));
  let worst = 0;
  for (let k = 0; k < 80; k++) {
    road.meet();
    const now = [...road.riders].map((e) => ({ e, a: pilot(e) }));
    for (const { e, a } of now) e.step(a.drive, a.steer);
    for (const e of road.riders) for (const a of e.actors) if (a.mate && a.mate.outcome === 'running' && e.outcome === 'running') worst = Math.max(worst, Math.hypot(a.x - a.mate.phys.x, a.z - a.mate.phys.z));
    for (const { e } of now) if (e.outcome !== 'running') road.leave(e);
    road.tick();
  }
  assert.ok(all.length > 1 && worst > 0 && worst < 0.15, `${worst.toFixed(3)} m`);
});

test('un choc : la faute de celle qui rentre dans l’autre, jamais de celle qui est devant', () => {
  const [behind, front] = crew(2);
  for (const e of [behind, front]) {
    e.guarded = false;
    e.reset(makeScenario('straight', 1, 0));
  }
  const q = front.sc.track.at(30), p = front.sc.track.at(20), h = Math.atan2(q.hx, q.hz);
  front.phys.teleport(q.x, q.z, h);
  behind.phys.teleport(p.x, p.z, h);
  [front.s, behind.s] = [30, 20];
  for (let k = 0; k < 200 && behind.outcome === 'running'; k++) {
    for (const e of [behind, front]) e.meet([behind, front]);
    behind.step(1, 0);
    front.step(0, 0);
    assert.equal(front.hit, null);
  }
  assert.equal(behind.outcome, 'hitVehicle');
});

test('chacune à sa vitesse et sur sa planche, avec de la place au départ, dans les deux sens', () => {
  const speeds = new Set<string>(), ways = new Set<string>();
  for (let seed = 0; seed < 25; seed++) {
    const road = new Road(seed, (seed % 21) / 10), all = crew(SEATS).filter((e) => road.join(e));
    for (const e of all) {
      speeds.add(e.sc.track.limitAt(5).toFixed(2));
      const a = e.sc.track.at(0);
      ways.add(`${seed} ${a.x.toFixed(0)} ${a.z.toFixed(0)}`);
      for (const o of all) if (o !== e) assert.ok(Math.hypot(e.phys.x - o.phys.x, e.phys.z - o.phys.z) > 8.9);
    }
  }
  assert.ok(speeds.size > 50, `${speeds.size} speeds`);
  assert.ok(ways.size > 35, `${ways.size} lanes ridden on 25 roads`);
});

test('mêmes nombres, même route, même résultat', () => {
  const ride = () => roadTrip(12, 1, pilot, crew(EXAM_SEATS)).map((t) => [t.outcome, t.time, t.reward]);
  assert.deepEqual(ride(), ride());
});

test('le pilote du jeu s’en sort à plusieurs, sans toucher personne', () => {
  let n = 0, ok = 0;
  for (let seed = 0; seed < 20; seed++) for (const t of roadTrip(seed, (seed % 21) / 10, pilot, crew(EXAM_SEATS))) {
    n++;
    ok += +t.ok;
    assert.ok(t.outcome !== 'hitVehicle' && t.outcome !== 'hitPerson', `road ${seed}`);
  }
  assert.ok(n >= 70 && ok / n > 0.85, `${ok} of ${n}`);
});

console.log(`\n${passed} ok, ${failures.length} échec(s)`);
if (failures.length) process.exit(1);
