// Traffic rules that do not need a browser (npm test): STOP signs where there
// are no lights, and which stuck cars are taken out of a jam.
import assert from 'node:assert/strict';
import { hasSignal, hasStopSign, stopApproaches } from '../src/game/world/signals';
import { JAM_TIME, jamGroup, type JamCar } from '../src/game/engine/TrafficSystem';
import { CITY_HALF, ROAD_COORDS } from '../src/data/world';

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failures.push(name);
    console.log(`  ✗ ${name}\n    ${(e as Error).message.split('\n').join('\n    ')}`);
  }
}

console.log('Circulation');

test('feux à tous les carrefours intérieurs, STOP sur les rues qui débouchent sur le boulevard périphérique', () => {
  let lights = 0, signs = 0, bends = 0;
  for (const ix of ROAD_COORDS) {
    for (const iz of ROAD_COORDS) {
      const ns = hasStopSign(ix, iz, 'ns'), ew = hasStopSign(ix, iz, 'ew');
      if (hasSignal(ix, iz)) {
        lights++;
        assert.ok(!ns && !ew, `STOP at a junction with lights (${ix},${iz})`);
      } else if (Math.abs(ix) >= CITY_HALF && Math.abs(iz) >= CITY_HALF) {
        bends++;
        assert.ok(!ns && !ew, `STOP in a corner bend (${ix},${iz})`);
      } else {
        signs++;
        // Exactly one direction stops: the street, never the ring road
        assert.ok(ns !== ew, `(${ix},${iz})`);
        assert.equal(ns, Math.abs(iz) >= CITY_HALF, `the street meeting the ring road stops (${ix},${iz})`);
      }
    }
  }
  assert.equal(lights, 361);
  assert.equal(signs, 76);
  assert.equal(bends, 4);
});

test('panneaux posés : 76 rues + 4 bretelles, chacun face à un accès qui doit s’arrêter', () => {
  const aps = stopApproaches();
  assert.equal(aps.length, 80);
  assert.equal(aps.filter((a) => a.ramp).length, 4);
  for (const a of aps) {
    const alongZ = Math.abs(Math.cos(a.heading)) > 0.5;
    assert.ok(hasStopSign(a.ix, a.iz, alongZ ? 'ns' : 'ew'), `(${a.ix},${a.iz})`);
    // Street approaches come from inside the city, ramp approaches from outside
    const fx = Math.sin(a.heading), fz = Math.cos(a.heading);
    const from = { x: a.ix - fx * 30, z: a.iz - fz * 30 };
    assert.equal(Math.max(Math.abs(from.x), Math.abs(from.z)) > CITY_HALF, a.ramp, `(${a.ix},${a.iz}) ramp ${a.ramp}`);
  }
});

const car = (x: number, z: number, stuckT: number): JamCar => ({ active: true, x, z, stuckT, vanish: 0 });

test('bouchon : le groupe de voitures bloquées disparaît, la file à un feu rouge reste', () => {
  // Queue at a red light: the first car has waited 30 s at most
  const queue = [car(0, 0, 30), car(0, 7, 29), car(0, 14, 27), car(0, 21, 26)];
  assert.equal(queue.flatMap((v) => jamGroup(queue, v)).length, 0);
  // Deadlock in a junction: three cars stuck for a long time close together
  const herd = [car(0, 0, JAM_TIME + 1), car(5, 3, JAM_TIME * 0.7), car(9, -4, JAM_TIME + 3), car(80, 0, JAM_TIME + 10)];
  const out = jamGroup(herd, herd[0]);
  assert.deepEqual(out, herd.slice(0, 3), 'the three cars of the group, not the one 80 m away');
  // Neighbours that are still moving do not make a jam
  const moving = [car(0, 0, JAM_TIME + 1), car(6, 0, 2)];
  assert.equal(jamGroup(moving, moving[0]).length, 0);
});

test('voiture bloquée seule : retirée seulement après 1,6 × le délai', () => {
  const alone = [car(0, 0, JAM_TIME + 5)];
  assert.equal(jamGroup(alone, alone[0]).length, 0);
  alone[0].stuckT = JAM_TIME * 1.6 + 1;
  assert.equal(jamGroup(alone, alone[0]).length, 1);
  // Already vanishing: not picked again
  alone[0].vanish = 0.3;
  assert.equal(jamGroup(alone, alone[0]).length, 0);
});

console.log(`\n${passed} réussis, ${failures.length} échoués`);
if (failures.length) process.exit(1);
