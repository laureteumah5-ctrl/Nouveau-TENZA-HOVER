// Traffic rules that do not need a browser (npm test): STOP signs where there
// are no lights, and which stuck cars are taken out of a jam.
import assert from 'node:assert/strict';
import { hasSignal, hasStopSign, stopApproaches } from '../src/game/world/signals';
import { CAR_HEAR_RANGE, JAM_TIME, blinkSide, hornIsFor, jamGroup, type JamCar } from '../src/game/engine/TrafficSystem';
import { LANE_INNER_CENTER, LANE_OUTER_CENTER } from '../src/data/world';
import { CITY_HALF, HW_INNER, HW_LANE_OFFSETS, HW_RAMP_CITY_END, HW_RAMP_HALF_WIDTH, ROAD_COORDS, ROAD_HALF } from '../src/data/world';
import { RAMP_GAP_S, rampDownRoute, rampFromJunction, rampJunction, rampNear, rampUpRoute } from '../src/game/engine/RoutePlanner';
import { advanceRun, runLeft, runPose, startRun } from '../src/game/engine/PathRun';
import { HIGHWAY_LOOP_LENGTH, getHighwayPointAtS } from '../src/utils/navigation';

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

test('klaxon : compris par la voiture de devant, dans le même sens, à une dizaine de mètres', () => {
  // Rider facing +z (heading 0) at the origin
  assert.ok(hornIsFor({ x: 0.5, z: 9, heading: 0 }, 0, 0, 0), 'the car just in front');
  assert.ok(hornIsFor({ x: 3, z: 6, heading: 0.3 }, 0, 0, 0), 'in front, the next lane, going the same way');
  assert.ok(!hornIsFor({ x: 0, z: CAR_HEAR_RANGE + 1, heading: 0 }, 0, 0, 0), 'too far');
  assert.ok(!hornIsFor({ x: 0, z: -6, heading: 0 }, 0, 0, 0), 'behind the rider');
  assert.ok(!hornIsFor({ x: 2, z: 8, heading: Math.PI }, 0, 0, 0), 'coming the other way');
  assert.ok(!hornIsFor({ x: 8, z: 3, heading: Math.PI / 2 }, 0, 0, 0), 'crossing');
  // Rider facing +x
  assert.ok(hornIsFor({ x: 8, z: 0, heading: Math.PI / 2 }, 0, 0, Math.PI / 2));
});

test('clignotants : côté du changement de voie, du virage, et du virage prévu au carrefour', () => {
  const base = { turning: false, highway: false, hLane: 0, hLaneTarget: 0, lane: LANE_OUTER_CENTER, laneTarget: LANE_OUTER_CENTER };
  assert.equal(blinkSide(base), 0, 'going straight on in its lane');
  assert.equal(blinkSide({ ...base, laneTarget: LANE_INNER_CENTER }), -1, 'outer → inner lane: to the left');
  assert.equal(blinkSide({ ...base, lane: LANE_INNER_CENTER, laneTarget: LANE_OUTER_CENTER }), 1, 'inner → outer lane: to the right');
  assert.equal(blinkSide({ ...base, turnPlan: { choice: 'right' } }), 1, 'turning right at the next junction');
  assert.equal(blinkSide({ ...base, turnPlan: { choice: 'straight' } }), 0);
  assert.equal(blinkSide({ ...base, turning: true, turnSide: 'left' }), -1, 'in a left turn');
  // Highway: offsets grow to the right on both carriageways
  assert.equal(blinkSide({ ...base, highway: true, hLane: 3.6, hLaneTarget: 9.6 }), 1);
  assert.equal(blinkSide({ ...base, highway: true, hLane: -9.6, hLaneTarget: -3.6 }), -1);
});

console.log('Bretelles d’autoroute (voitures et PNJ rapides)');

const near = (a: { x: number; z: number }, b: { x: number; z: number }, tol = 0.05) => Math.hypot(a.x - b.x, a.z - b.z) < tol;
/** Along the ramp's road (the straight between the city and the ring), or on the ring itself. */
const onRampOrRing = (p: { x: number; z: number }) => {
  const a = Math.min(Math.abs(p.x), Math.abs(p.z)), b = Math.max(Math.abs(p.x), Math.abs(p.z));
  return (a <= HW_RAMP_HALF_WIDTH && b >= HW_RAMP_CITY_END && b <= HW_INNER) || b > HW_INNER - 2;
};
/** Largest change of heading from one point of the path to the next (radians). */
const worstKink = (pts: { x: number; z: number }[]) => {
  let worst = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const h1 = Math.atan2(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z), h2 = Math.atan2(pts[i + 1].x - pts[i].x, pts[i + 1].z - pts[i].z);
    worst = Math.max(worst, Math.abs(Math.atan2(Math.sin(h2 - h1), Math.cos(h2 - h1))));
  }
  return worst;
};

test('montée : de la sortie du carrefour à la voie de droite de la chaussée intérieure, sans à-coups', () => {
  for (let k = 0; k < 4; k++) {
    const r = rampUpRoute(k), J = rampJunction(k);
    const start = r.pts[0], end = r.pts[r.pts.length - 1];
    // just past the junction, in the lane on the right of the way out
    const right = { x: -J.nz, z: J.nx };
    const out = ROAD_HALF + 1;
    assert.ok(near(start, { x: J.x + J.nx * out + right.x * LANE_OUTER_CENTER, z: J.z + J.nz * out + right.z * LANE_OUTER_CENTER }, 0.6), `ramp ${k} start ${JSON.stringify(start)}`);
    assert.equal(r.hLane, -HW_LANE_OFFSETS[1]);
    assert.ok(near(end, getHighwayPointAtS(r.s, r.hLane)), `ramp ${k}: ends in the right lane of the inner carriageway`);
    assert.ok(r.merge > 0 && r.merge < r.pts.length - 1, 'merge point before the end');
    assert.ok(r.pts.every(onRampOrRing), `ramp ${k}: stays on the ramp or the ring`);
    assert.ok(worstKink(r.pts) < 0.35, `ramp ${k}: kink ${worstKink(r.pts).toFixed(2)} rad`);
  }
});

test('descente : de la voie de droite de la chaussée intérieure à la voie de la rue qui entre en ville', () => {
  for (let k = 0; k < 4; k++) {
    const r = rampDownRoute(k);
    const start = r.pts[0], end = r.pts[r.pts.length - 1];
    assert.ok(near(start, getHighwayPointAtS(r.startS, -HW_LANE_OFFSETS[1])), `ramp ${k}: leaves from the right lane`);
    const before = (((r.startS - RAMP_GAP_S[k]) % HIGHWAY_LOOP_LENGTH) + HIGHWAY_LOOP_LENGTH) % HIGHWAY_LOOP_LENGTH;
    assert.ok(before > 0 && before < 100, 'leaves the ring just before the gap (travelling −s)');
    // the city lane it ends in: towards the junction, on the right of the road
    const lane = r.axis === 'x' ? { x: r.s, z: r.road + r.dir * r.lane } : { x: r.road - r.dir * r.lane, z: r.s };
    assert.ok(near(end, lane), `ramp ${k}: ends ${JSON.stringify(end)} in its city lane ${JSON.stringify(lane)}`);
    assert.ok(Math.abs(r.s) > CITY_HALF && Math.abs(r.s) < CITY_HALF + 30, 'just outside the city junction');
    assert.ok(r.pts.every(onRampOrRing), `ramp ${k}: stays on the ramp or the ring`);
    assert.ok(worstKink(r.pts) < 0.35, `ramp ${k}: kink ${worstKink(r.pts).toFixed(2)} rad`);
  }
});

test('montée et descente ne se croisent pas (chacune sur sa moitié de la bretelle)', () => {
  for (let k = 0; k < 4; k++) {
    const J = rampJunction(k);
    const side = (p: { x: number; z: number }) => Math.sign((p.x - J.x) * -J.nz + (p.z - J.z) * J.nx);
    const ramp = (p: { x: number; z: number }) => Math.abs((p.x - J.x) * J.nx + (p.z - J.z) * J.nz) < 640;
    assert.ok(rampUpRoute(k).pts.filter(ramp).every((p) => side(p) > 0), `ramp ${k}: going up on the right`);
    assert.ok(rampDownRoute(k).pts.filter(ramp).every((p) => side(p) < 0), `ramp ${k}: going down on the other side`);
  }
});

test('carrefours des bretelles : tout droit vers l’extérieur seulement', () => {
  assert.equal(rampFromJunction(0, CITY_HALF, 0, 1), 0);
  assert.equal(rampFromJunction(0, CITY_HALF, 0, -1), -1, 'heading back into the city');
  assert.equal(rampFromJunction(0, CITY_HALF, 1, 0), -1, 'along the boulevard');
  assert.equal(rampFromJunction(60, CITY_HALF, 0, 1), -1, 'no ramp there');
  for (let k = 0; k < 4; k++) {
    const J = rampJunction(k);
    assert.equal(rampFromJunction(J.x, J.z, J.nx, J.nz), k);
    assert.equal(rampNear(J.x + J.nx * 300, J.z + J.nz * 300), k, 'halfway up');
  }
  assert.equal(rampNear(300, 300), -1, 'in the middle of a district');
});

test('suivre un tracé : position, cap et fin', () => {
  const r = startRun([{ x: 0, z: 0 }, { x: 0, z: 10 }, { x: 10, z: 10 }]);
  assert.equal(runLeft(r), 20);
  assert.equal(advanceRun(r, 5), false);
  assert.deepEqual(runPose(r), { x: 0, z: 5, heading: 0 });
  assert.equal(advanceRun(r, 10), false);
  const p = runPose(r);
  assert.ok(near(p, { x: 5, z: 10 }) && Math.abs(p.heading - Math.PI / 2) < 1e-9);
  assert.equal(advanceRun(r, 6), true, 'past the end');
  assert.ok(near(runPose(r), { x: 10, z: 10 }));
});

console.log(`\n${passed} réussis, ${failures.length} échoués`);
if (failures.length) process.exit(1);
