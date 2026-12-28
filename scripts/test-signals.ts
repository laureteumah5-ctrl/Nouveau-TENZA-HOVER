// Traffic lights (npm test): the junction controllers (phases, adaptive
// timing, flashing mode), the NPC cars at the lights (the real decision
// functions of TrafficSystem driven on a straight approach), the pedestrian
// lights, the rider's red-light warning, the lights' placement.
import assert from 'node:assert/strict';
import {
  SIGNAL_ALL_RED, SIGNAL_AMBER, SIGNAL_GREEN, SIGNAL_MAX_EXTEND, SIGNAL_MIN_GREEN, controlJunctions, controllerAt, getSignal, isFlashing,
  junctionController, nightFlashes, pedSignal, redLightAhead, resetJunctions, setJunctionFlashing, signalTimeLeft, stepController,
  tickJunctions, timeToGreen, type JunctionDemand, type SignalColor,
} from '../src/game/world/signals';
import { approachLight, carSpeedStep, followSpeedCity, stopSpeed } from '../src/game/engine/TrafficSystem';
import { followSpeed, lookAhead } from '../src/game/engine/drivingRules';
import { PED_CLEARANCE } from '../src/game/engine/PedestrianSystem';
import { lampOf, signalApproaches } from '../src/game/world/TrafficLights';
import { ROAD_HALF } from '../src/data/world';

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) {
  resetJunctions();
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failures.push(name);
    console.log(`  ✗ ${name}\n    ${(e as Error).message.split('\n').join('\n    ')}`);
  }
}

// --- A straight approach: cars along +s, the stop line at LINE ------------------------------------
const LINE = 100;
interface Car { s: number; v: number; cruise: number; len: number; amber?: { key: string; go: boolean }; passed: boolean; maxDecel: number; maxAccel: number; minDist: number }
const car = (s: number, v = 11.7, len = 4.6): Car => ({ s, v, cruise: v, len, passed: false, maxDecel: 0, maxAccel: 0, minDist: Infinity });
/** One step of the cars (front first), the light `sig` for all of them: as TrafficSystem.updateCity does. */
function step(cars: Car[], sig: 'green' | 'yellow' | 'red', dt: number, exitBlocked = false) {
  cars.sort((a, b) => b.s - a.s);
  cars.forEach((c, i) => {
    let target = c.cruise;
    const lead = cars[i - 1];
    if (lead) target = followSpeedCity(target, c.len, c.v, lead.s - c.s, lead.v);
    const dist = LINE - c.s;
    if (!c.passed && dist > -0.5 && dist < 30) {
      const r = approachLight(sig, dist, c.v, 'J', c.amber, exitBlocked && sig === 'green' && dist < 12);
      c.amber = r.amber;
      if (r.stop) target = Math.min(target, stopSpeed(dist));
      if (dist <= 0.4 && target > 0.5) c.passed = true;
    }
    if (!c.passed) c.minDist = Math.min(c.minDist, dist);
    const v0 = c.v;
    c.v = carSpeedStep(c.v, target, dt);
    c.maxDecel = Math.max(c.maxDecel, (v0 - c.v) / dt);
    c.maxAccel = Math.max(c.maxAccel, (c.v - v0) / dt);
    c.s += c.v * dt;
  });
}
const DT = 1 / 30;

console.log('Feux de circulation');

test('1. voiture devant un feu rouge : ralentit progressivement, s’arrête avant la ligne, reste immobile tout le rouge', () => {
  const c = car(30);
  let stillFrom = -1;
  for (let t = 0; t < 40; t += DT) {
    step([c], 'red', DT);
    if (c.v < 0.05 && stillFrom < 0) stillFrom = t;
    if (stillFrom >= 0) assert.ok(c.v < 0.06, `moved again at ${t.toFixed(1)} s (v ${c.v.toFixed(2)})`);
  }
  assert.ok(stillFrom > 0, 'stopped');
  assert.ok(c.minDist >= -0.05 && LINE - c.s < 1.5, `stopped ${(LINE - c.s).toFixed(2)} m before the line`);
  assert.ok(c.maxDecel < 4.5, `no sudden stop: ${c.maxDecel.toFixed(2)} m/s²`);
});

test('2. voiture devant un feu vert : passe sans ralentir', () => {
  const c = car(30);
  let minV = Infinity;
  for (let t = 0; t < 12; t += DT) {
    step([c], 'green', DT);
    minV = Math.min(minV, c.v);
  }
  assert.ok(c.passed && c.s > LINE + 20, 'through');
  assert.ok(minV > 0.95 * 11.7, `kept its speed (${(minV * 3.6).toFixed(0)} km/h)`);
});

test('3. passage à l’orange : s’arrête si c’est faisable normalement, sinon termine son passage', () => {
  // far enough to stop (45 m at 42 km/h: 21 m are needed): it stops, before the line
  const a = car(LINE - 45);
  for (let t = 0; t < 15; t += DT) step([a], t < SIGNAL_AMBER ? 'yellow' : 'red', DT);
  assert.ok(a.v < 0.05 && !a.passed && a.minDist >= -0.05, `far: stopped ${(LINE - a.s).toFixed(2)} m before the line`);
  assert.equal(a.amber?.go, false);
  // too close to stop normally (8 m at 43 km/h): it goes on through, even when the red comes
  const b = car(LINE - 8, 12);
  for (let t = 0; t < 5; t += DT) step([b], t < SIGNAL_AMBER ? 'yellow' : 'red', DT);
  assert.ok(b.passed && b.s > LINE + 10, 'close: went through');
  assert.equal(b.amber?.go, true);
  assert.ok(b.maxDecel < 0.5, 'and did not brake hard first');
});

test('4. plusieurs voitures au même carrefour : file derrière la ligne sans se toucher, puis repartent dans l’ordre', () => {
  const cars = [car(LINE - 25), car(LINE - 40), car(LINE - 55), car(LINE - 70), car(LINE - 85)];
  const order = cars.slice();
  let minGap = Infinity;
  for (let t = 0; t < 60; t += DT) {
    step(cars, t < 25 ? 'red' : 'green', DT);
    const sorted = cars.slice().sort((a, b) => b.s - a.s);
    for (let i = 1; i < sorted.length; i++) minGap = Math.min(minGap, sorted[i - 1].s - sorted[i].s - (sorted[i - 1].len + sorted[i].len) / 2);
    if (t > 22 && t < 25) for (const c of cars) assert.ok(c.v < 0.1 && c.s < LINE + 0.1, `stopped in the queue at ${t.toFixed(1)} s`);
  }
  assert.ok(minGap > 1, `never into each other (closest ${minGap.toFixed(2)} m)`);
  assert.ok(cars.every((c) => c.passed), 'all went on at the green');
  const out = cars.slice().sort((a, b) => b.s - a.s);
  assert.deepEqual(out, order, 'in the same order');
});

test('8. redémarrage après le rouge : accélération progressive, la file se remet en route', () => {
  const cars = [car(LINE - 25), car(LINE - 40), car(LINE - 55)];
  for (let t = 0; t < 20; t += DT) step(cars, 'red', DT);
  for (const c of cars) c.maxAccel = 0;
  const lead = cars.slice().sort((a, b) => b.s - a.s)[0];
  let t8 = -1;
  for (let t = 0; t < 30; t += DT) {
    step(cars, 'green', DT);
    if (lead.v > 8 && t8 < 0) t8 = t;
  }
  for (const c of cars) assert.ok(c.maxAccel <= 2.65, `pulls away smoothly (${c.maxAccel.toFixed(2)} m/s²)`);
  assert.ok(t8 > 2.5 && t8 < 8, `the first one at 30 km/h after ${t8.toFixed(1)} s`);
  assert.ok(cars.every((c) => c.passed), 'everyone through');
});

test('pas de blocage du carrefour : au vert, attend à la ligne s’il n’y a pas de place de l’autre côté', () => {
  const c = car(LINE - 30);
  for (let t = 0; t < 15; t += DT) step([c], 'green', DT, true);
  assert.ok(!c.passed && c.v < 0.05 && LINE - c.s < 1.5, 'waits at the line');
  for (let t = 0; t < 10; t += DT) step([c], 'green', DT, false);
  assert.ok(c.passed, 'goes once there is room');
});

// --- Controllers -------------------------------------------------------------------------------------
const NO: JunctionDemand = { ns: 0, ew: 0 };
function run(c: ReturnType<typeof controllerAt>, seconds: number, demand: (t: number) => JunctionDemand, each?: (t: number) => void) {
  for (let t = 0; t < seconds; t += 0.25) {
    stepController(c, 0.25, demand(t));
    each?.(t);
  }
}
const colorOf = (c: ReturnType<typeof controllerAt>, axis: 'ns' | 'ew'): SignalColor => {
  const g = axis === 'ns' ? 0 : 3;
  return c.phase === g ? 'green' : c.phase === g + 1 ? 'yellow' : 'red';
};

test('cycle : vert 20 s → orange 3 s → rouge, jamais deux verts qui se croisent, orange entre vert et rouge', () => {
  const c = controllerAt(0, 0, 0);
  let prev = { ns: colorOf(c, 'ns'), ew: colorOf(c, 'ew') };
  let amberT = 0;
  const greenLens: number[] = [];
  let greenT = 0;
  run(c, 400, (t) => ({ ns: 1 + (Math.floor(t) % 3), ew: 1 + (Math.floor(t * 0.7) % 2) }), () => {
    const now = { ns: colorOf(c, 'ns'), ew: colorOf(c, 'ew') };
    assert.ok(!(now.ns === 'green' && now.ew === 'green'), 'two greens across');
    assert.ok(!(now.ns !== 'red' && now.ew !== 'red'), 'one of them is always red');
    for (const ax of ['ns', 'ew'] as const) {
      if (prev[ax] === 'green') assert.notEqual(now[ax], 'red', 'green straight to red');
      if (prev[ax] === 'green' && now[ax] === 'green') greenT += 0.25;
      if (prev[ax] === 'green' && now[ax] === 'yellow') { greenLens.push(greenT); greenT = 0; amberT = 0; }
      if (now[ax] === 'yellow') amberT += 0.25;
      if (prev[ax] === 'yellow' && now[ax] === 'red') assert.ok(Math.abs(amberT - SIGNAL_AMBER) < 0.3, `amber ${amberT} s`);
    }
    prev = now;
  });
  // (both roads busy: the fixed 20 s greens)
  assert.ok(greenLens.slice(1).every((g) => Math.abs(g - SIGNAL_GREEN) < 0.6), `greens ${greenLens.slice(1).join(', ')}`);
});

test('durée adaptée au trafic : vert prolongé (max +12 s) tant que des voitures arrivent seules, écourté (min 8 s) quand l’autre route attend seule', () => {
  const a = controllerAt(0, 0, 0); // north-south green at its start
  let t = 0;
  while (a.phase === 0) { stepController(a, 0.25, { ns: 3, ew: 0 }); t += 0.25; }
  assert.ok(Math.abs(t - (SIGNAL_GREEN + SIGNAL_MAX_EXTEND)) < 0.3, `held ${t} s`);
  const b = controllerAt(0, 0, 0);
  t = 0;
  while (b.phase === 0) { stepController(b, 0.25, { ns: 0, ew: 2 }); t += 0.25; }
  assert.ok(Math.abs(t - SIGNAL_MIN_GREEN) < 0.3, `cut to ${t} s`);
});

test('5. deux carrefours proches : chacun son contrôleur, indépendants', () => {
  controlJunctions(30, 0, 0, 12, 200);
  const A = junctionController(0, 0)!, B = junctionController(60, 0)!;
  assert.ok(A && B && A !== B, 'each its own');
  let differ = false;
  for (let t = 0; t < 120; t += 0.25) {
    tickJunctions(0.25, (ix) => (ix === 0 ? { ns: 2, ew: 0 } : { ns: 0, ew: 2 }));
    for (const j of [A, B]) assert.ok(!(getSignal(j.ix, j.iz, 'ns', t) === 'green' && getSignal(j.ix, j.iz, 'ew', t) === 'green'));
    if (getSignal(0, 0, 'ns', t) !== getSignal(60, 0, 'ns', t)) differ = true;
  }
  assert.ok(differ, 'they do not move together');
  // a controller starts in step with the fixed plan (nothing jumps when it is made)
  resetJunctions();
  for (const time of [3, 17, 21.5, 24, 30, 46, 49.5]) {
    const before = [getSignal(120, -60, 'ns', time), getSignal(120, -60, 'ew', time)];
    controlJunctions(120, -60, time, 12, 100);
    assert.deepEqual([getSignal(120, -60, 'ns', time), getSignal(120, -60, 'ew', time)], before, `at ${time} s`);
    resetJunctions();
  }
});

test('6. piéton : bonhomme vert seulement si le rouge des voitures dure assez pour traverser ; pas de vert pour les voitures tant qu’il traverse', () => {
  const c = controllerAt(0, 0, 0);
  controlJunctions(0, 0, 0, 12, 10);
  const j = junctionController(0, 0)!;
  Object.assign(j, c);
  // north-south green: walkers across the north-south road wait, across the east-west road they may go
  assert.equal(pedSignal(0, 0, 'ns', 0, PED_CLEARANCE), 'dont');
  assert.equal(pedSignal(0, 0, 'ew', 0, PED_CLEARANCE), 'walk');
  // every green figure leaves them the time to cross before the cars get the green
  for (let t = 0; t < 200; t += 0.25) {
    stepController(j, 0.25, { ns: 1, ew: 1 });
    for (const ax of ['ns', 'ew'] as const) {
      if (pedSignal(0, 0, ax, t, PED_CLEARANCE) === 'walk') {
        assert.equal(getSignal(0, 0, ax, t), 'red');
        assert.ok(timeToGreen(0, 0, ax, t) >= PED_CLEARANCE, `walk with ${timeToGreen(0, 0, ax, t)} s of red left`);
      }
    }
  }
  // someone still on the crossing: no early end of the green that would let cars across it
  const k = controllerAt(0, 0, 0);
  k.t = SIGNAL_MIN_GREEN + 1;
  stepController(k, 0.25, { ns: 0, ew: 3, walkEW: 1 });
  assert.equal(k.phase, 0, 'held while they cross');
  stepController(k, 0.25, { ns: 0, ew: 3, walkEW: 0 });
  assert.equal(k.phase, 1, 'then amber');
});

test('7. joueur en hoverboard qui approche d’un feu rouge : « ATTENTION : FEU ROUGE », sans rien bloquer', () => {
  // riding south (+z) along the avenue x = 0, lane 4 m right of the centre, towards the junction (0, 60)
  controlJunctions(0, 40, 0, 12, 100);
  const j = junctionController(0, 60)!;
  Object.assign(j, { phase: 3, t: 0 }); // east-west green: red for the rider
  const stopLine = 60 - (ROAD_HALF + 4.6);
  const pose = { x: -4, z: stopLine - 20, heading: 0, speed: 9 };
  const frozen = JSON.stringify(pose);
  const r = redLightAhead(pose.x, pose.z, pose.heading, pose.speed, 0);
  assert.ok(r && r.ix === 0 && r.iz === 60 && Math.abs(r.dist - 20) < 0.01, 'warned');
  assert.equal(JSON.stringify(pose), frozen, 'nothing about the rider changed');
  assert.equal(redLightAhead(pose.x, pose.z, pose.heading, 0.5, 0), null, 'not when standing still');
  assert.equal(redLightAhead(pose.x, stopLine + 3, 0, 9, 0), null, 'not once past the line');
  assert.equal(redLightAhead(pose.x, pose.z, Math.PI / 2, 9, 0), null, 'not riding across');
  Object.assign(j, { phase: 0, t: 0 });
  assert.equal(redLightAhead(pose.x, pose.z, 0, 9, 0), null, 'not on a green');
});

test('mode clignotant (carrefour désactivé, rues extérieures la nuit) : orange clignotant, piétons sans feu', () => {
  setJunctionFlashing(120, 120, true);
  assert.ok(isFlashing(120, 120));
  assert.equal(getSignal(120, 120, 'ns', 5), 'flash');
  assert.equal(getSignal(120, 120, 'ew', 5), 'flash');
  assert.equal(pedSignal(120, 120, 'ns', 5, PED_CLEARANCE), 'off');
  assert.equal(timeToGreen(120, 120, 'ns', 5), 0);
  assert.equal(signalTimeLeft(120, 120, 'ns', 5), Infinity);
  assert.equal(lampOf('flash', 10.2), 'amber');
  assert.equal(lampOf('flash', 10.8), null);
  setJunctionFlashing(120, 120, false);
  assert.notEqual(getSignal(120, 120, 'ns', 5), 'flash');
  assert.ok(nightFlashes(480, 60, 2) && !nightFlashes(60, 60, 2) && !nightFlashes(480, 60, 13));
  controlJunctions(480, 60, 0, 2.5, 80);
  assert.equal(getSignal(480, 60, 'ns', 0), 'flash');
  controlJunctions(480, 60, 0, 9, 80);
  assert.notEqual(getSignal(480, 60, 'ns', 0), 'flash');
});

test('feux posés : 4 par carrefour, chacun à droite avant le carrefour, face à la circulation, la lumière suit l’état', () => {
  const aps = signalApproaches();
  assert.equal(aps.length, 361 * 4);
  for (const a of aps) {
    const fx = Math.sin(a.heading), fz = Math.cos(a.heading);
    const dx = a.x - a.ix, dz = a.z - a.iz;
    assert.ok(dx * fx + dz * fz < -10, 'before the junction');
    assert.ok(dx * -fz + dz * fx > 10, 'on the right of the traffic');
    // facing the traffic: the model's front (+z) turned by rot points back at it
    assert.ok(Math.sin(a.rot) * fx + Math.cos(a.rot) * fz < -0.99);
    assert.equal(a.axis, Math.abs(fx) > 0.5 ? 'ew' : 'ns');
  }
  assert.equal(lampOf('red', 0), 'red');
  assert.equal(lampOf('yellow', 0), 'amber');
  assert.equal(lampOf('green', 0), 'green');
  assert.equal(SIGNAL_ALL_RED > 0, true);
  void NO;
});

test('les voitures suivent comme l’autopilote : freinent de loin, ne touchent jamais, se calent sur celle de devant', () => {
  for (const [v0, lead] of [[14, 0], [14, 6], [35, 0], [35, 22]]) {
    let v = v0, gap = lookAhead(v0), hardest = 0;
    for (let t = 0; t < 90; t += 1 / 30) {
      const n = carSpeedStep(v, Math.min(v0, followSpeed(gap, lead, 3 + v * 0.55)), 1 / 30);
      hardest = Math.max(hardest, (v - n) * 30);
      v = n;
      gap += (lead - v) / 30;
      assert.ok(gap > 1.5, `${v0} behind ${lead}: ${gap.toFixed(1)} m`);
    }
    assert.ok(Math.abs(v - lead) < 0.6 && gap < 40, `${v0} behind ${lead}: ${v.toFixed(1)} m/s at ${gap.toFixed(1)} m`);
    assert.ok(hardest < 6, `brakes at ${hardest.toFixed(1)}`);
  }
});

console.log(`\n${passed} réussis, ${failures.length} échoués`);
if (failures.length) process.exit(1);
