// Traffic rules that do not need a browser (npm test): STOP signs where there
// are no lights, and which stuck cars are taken out of a jam.
import assert from 'node:assert/strict';
import { hasSignal, hasStopSign, stopApproaches } from '../src/game/world/signals';
import { CAR_HEAR_RANGE, JAM_TIME, blinkSide, cityEntry, erablesHomes, hornIsFor, jamGroup, nextHop, type JamCar } from '../src/game/engine/TrafficSystem';
import { NET_LINKS, linksFrom, netNode, netRoute } from '../src/game/engine/OuterNet';
import { HIGHWAY_LENGTH } from '../src/utils/navigation';
import { LANE_INNER_CENTER, LANE_OUTER_CENTER } from '../src/data/world';
import { CITY_HALF, HW_LANE_OFFSETS, ROAD_COORDS, ROAD_HALF, getGroundHeight } from '../src/data/world';
import { DECK_HEIGHT, HW_HALF_WIDTH, HW_KM0, IC, hwProject, onOuterRoad } from '../src/data/highway';
import { carCruise, cyclistCruise, laneForCruise, riderCruise, temperOf } from '../src/game/engine/NpcSpeeds';
import { RAMP_GAP_S, rampDownRoute, rampFromJunction, rampJunction, rampNear, rampUpRoute } from '../src/game/engine/RoutePlanner';
import { advanceRun, runLeft, runPose, startRun } from '../src/game/engine/PathRun';
import { getHighwayPointAtS } from '../src/utils/navigation';
import { minSpeedAt, speedLimitAt } from '../src/data/speedLimits';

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

test('panneaux posés : 76 rues + la route d’accès à la porte est, chacun face à un accès qui doit s’arrêter', () => {
  const aps = stopApproaches();
  assert.equal(aps.length, 77);
  assert.equal(aps.filter((a) => a.ramp).length, 1);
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

console.log('Entre la ville et l’autoroute (voitures et PNJ rapides)');

const near = (a: { x: number; z: number }, b: { x: number; z: number }, tol = 0.05) => Math.hypot(a.x - b.x, a.z - b.z) < tol;
/** Largest change of heading from one point of the path to the next (radians). */
const worstKink = (pts: { x: number; z: number }[]) => {
  let worst = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const h1 = Math.atan2(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z), h2 = Math.atan2(pts[i + 1].x - pts[i].x, pts[i + 1].z - pts[i].z);
    worst = Math.max(worst, Math.abs(Math.atan2(Math.sin(h2 - h1), Math.cos(h2 - h1))));
  }
  return worst;
};
/** On a paved surface outside the city (or still at the gate). */
const paved = (p: { x: number; z: number }) => p.x <= CITY_HALF + ROAD_HALF + 14 || onOuterRoad(p.x, p.z);

test('sortie de ville : de la porte est à la voie de droite de la chaussée vers Les Érables, sans à-coups', () => {
  const r = rampUpRoute(0), J = rampJunction(0);
  assert.deepEqual(J, { x: CITY_HALF, z: 0, nx: 1, nz: 0 });
  const start = r.pts[0], end = r.pts[r.pts.length - 1];
  // just past the junction, in the right-hand car lane of the access road
  assert.ok(near(start, { x: J.x + ROAD_HALF, z: LANE_OUTER_CENTER }, 0.6), `start ${JSON.stringify(start)}`);
  assert.equal(r.hDir, 1);
  assert.equal(r.hLane, HW_LANE_OFFSETS[1]);
  assert.ok(near(end, getHighwayPointAtS(r.s, r.hLane), 0.2), 'ends in the right lane of the carriageway');
  assert.ok(r.s > HW_KM0 + 300, 'south of the interchange');
  assert.ok(r.merge > 0 && r.merge < r.pts.length - 1, 'merge point before the end');
  assert.ok(r.pts.every(paved), 'stays on the roads');
  assert.ok(worstKink(r.pts) < 0.2, `kink ${worstKink(r.pts).toFixed(2)} rad`);
  // (it never climbs: the slip road leaves before the bridge)
  let y = 0;
  for (const p of r.pts) assert.ok((y = getGroundHeight(p.x, p.z, y)) < 0.6, `height ${y} at ${p.x}, ${p.z}`);
});

test('entrée en ville : de la chaussée vers la ville, par la boucle et le pont, à la voie du boulevard', () => {
  const r = rampDownRoute(0);
  const start = r.pts[0], end = r.pts[r.pts.length - 1];
  assert.ok(near(start, getHighwayPointAtS(r.startS, -HW_LANE_OFFSETS[1]), 0.2), 'leaves from the right lane');
  assert.ok(r.startS > HW_KM0 && r.startS < HW_KM0 + 100, 'leaves the carriageway just before the bridge (travelling −s)');
  assert.equal(r.axis, 'x');
  assert.equal(r.dir, -1);
  assert.ok(near(end, { x: r.s, z: r.road + r.dir * r.lane }), `ends ${JSON.stringify(end)} in its lane`);
  assert.ok(r.s > CITY_HALF && r.s < CITY_HALF + 30, 'just outside the city junction');
  assert.ok(r.pts.every(paved), 'stays on the roads');
  assert.ok(worstKink(r.pts) < 0.2, `kink ${worstKink(r.pts).toFixed(2)} rad`);
  // (up the loop onto the bridge, over the highway, and back down to the gate)
  let y = 0, top = 0, over = false;
  for (const p of r.pts) {
    y = getGroundHeight(p.x, p.z, y);
    top = Math.max(top, y);
    const h = hwProject(p.x, p.z, false);
    if (h && Math.abs(h.off) < HW_HALF_WIDTH && Math.abs(p.z - IC.z) < 9 && y > DECK_HEIGHT - 0.5) over = true;
  }
  assert.ok(Math.abs(top - DECK_HEIGHT) < 0.05, `highest point ${top}`);
  assert.ok(over, 'crosses the highway on the bridge');
  assert.ok(Math.abs(y) < 0.05, 'back on the ground at the gate');
});

test('sortie et entrée ne se croisent pas : chacune de son côté de la route d’accès', () => {
  const west = (p: { x: number; z: number }) => p.x < IC.x - 300;
  assert.ok(rampUpRoute(0).pts.filter(west).every((p) => p.z > 0), 'out on the south side');
  assert.ok(rampDownRoute(0).pts.filter(west).every((p) => p.z < 0), 'in on the north side');
});

test('la porte est : tout droit vers l’extérieur seulement ; nulle part ailleurs', () => {
  assert.equal(rampFromJunction(CITY_HALF, 0, 1, 0), 0);
  assert.equal(rampFromJunction(CITY_HALF, 0, -1, 0), -1, 'heading back into the city');
  assert.equal(rampFromJunction(CITY_HALF, 0, 0, 1), -1, 'along the boulevard');
  for (const [x, z, fx, fz] of [[0, CITY_HALF, 0, 1], [0, -CITY_HALF, 0, -1], [-CITY_HALF, 0, -1, 0], [CITY_HALF, 60, 1, 0]]) assert.equal(rampFromJunction(x, z, fx, fz), -1, 'no way out there');
  assert.equal(rampNear(CITY_HALF + 300, 0), 0, 'on the access road');
  assert.equal(rampNear(IC.x, 200), 0, 'in the interchange');
  assert.equal(rampNear(300, 300), -1, 'in the middle of a district');
  assert.deepEqual(RAMP_GAP_S, [HW_KM0]);
});

console.log('Allures des PNJ');

test('trajets : des Érables vers la ville (jusqu’à la chaussée vers la ville), de la ville vers les maisons des Érables', () => {
  const way = cityEntry();
  assert.ok(way && way.link.hw?.side === -1, 'the carriageway to the city');
  const lanes = NET_LINKS.filter((l) => l.zone === 'erables' && l.kind === 'lane');
  let ok = 0;
  for (const l of lanes) if (l.to === way!.node || netRoute(l.to, way!.node)) ok++;
  assert.ok(ok / lanes.length > 0.9, `from the streets of Les Érables to the city: ${ok}/${lanes.length}`);
  // following the next hops gets there
  let at = lanes[0].to, steps = 0;
  while (at !== way!.node && steps++ < 400) at = nextHop(at, way!.node)!.to;
  assert.equal(at, way!.node, 'hop by hop');
  const homes = erablesHomes();
  assert.ok(homes.length > 10, `houses' streets ${homes.length}`);
  const end = linksFrom(netNode(`A:${HIGHWAY_LENGTH}`))[0];
  assert.ok(end, 'the road down from the end of the highway');
  const reach = homes.filter((h) => h === end.to || netRoute(end.to, h)).length;
  assert.ok(reach / homes.length > 0.9, `from the end of the highway home: ${reach}/${homes.length}`);
});
test('autoroute : voie de droite 6 à 110 km/h, voie de gauche 110 à 220 km/h (panneaux du HUD et de l’autopilote)', () => {
  for (const sKm of [HW_KM0 + 2000, HW_KM0 + 6000]) {
    for (const dir of [1, -1]) {
      const right = getHighwayPointAtS(sKm, HW_LANE_OFFSETS[1] * dir), left = getHighwayPointAtS(sKm, HW_LANE_OFFSETS[0] * dir);
      assert.equal(speedLimitAt(right.x, right.z), 110, `right lane at ${sKm}`);
      assert.equal(minSpeedAt(right.x, right.z), 6);
      assert.equal(speedLimitAt(left.x, left.z), 220, `left lane at ${sKm}`);
      assert.equal(minSpeedAt(left.x, left.z), 110);
    }
  }
  assert.equal(minSpeedAt(0, 0), 0, 'no minimum in town');
});
test('chacun son allure : 20 à 50 km/h en ville, 60 à 200 sur l’autoroute (voie de droite jusqu’à 108, de gauche dès 112), 10 à 30 aux Érables', () => {
  assert.deepEqual([0.1, 0.5, 0.9].map(temperOf), ['calm', 'steady', 'hurried']);
  const spread = (f: (a: number, b: number) => number) => {
    const v: number[] = [];
    for (let i = 0; i < 400; i++) v.push(f((i * 0.6180339) % 1, (i * 0.7548776) % 1));
    return { min: Math.min(...v), max: Math.max(...v) };
  };
  const city = spread((a, b) => carCruise('sedan', 'city', a, b));
  assert.ok(city.min * 3.6 >= 19.99 && city.min * 3.6 < 23 && city.max * 3.6 > 47 && city.max * 3.6 <= 50.01, `city cars ${JSON.stringify(city)}`);
  const hw = spread((a, b) => carCruise('sedan', 'highway', a, b));
  assert.ok(hw.min * 3.6 >= 59.99 && hw.min * 3.6 < 66 && hw.max * 3.6 > 190 && hw.max * 3.6 <= 200.01, `highway cars ${JSON.stringify(hw)}`);
  for (let i = 0; i < 400; i++) {
    const kmh = carCruise((['taxi', 'police', 'sedan', 'suv', 'van'] as const)[i % 5], 'highway', (i * 0.618) % 1, (i * 0.7548) % 1) * 3.6;
    assert.ok(kmh <= 108.01 || kmh >= 111.99, `never between the two lanes' speeds (${kmh})`);
  }
  const er = spread((a, b) => carCruise('suv', 'erables', a, b));
  assert.ok(er.max * 3.6 <= 30.01 && er.max * 3.6 > 28 && er.min * 3.6 >= 9.99 && er.min * 3.6 < 12, `cars of Les Érables ${JSON.stringify(er)}`);
  assert.ok(carCruise('van', 'city', 0.5, 0.5) < carCruise('sedan', 'city', 0.5, 0.5) && carCruise('taxi', 'city', 0.5, 0.5) > carCruise('sedan', 'city', 0.5, 0.5));
  assert.ok(carCruise('police', 'city', 0, 0) >= 8.3, 'the police never dawdles');
  assert.ok(carCruise('sedan', 'highway', 0, 0, true) * 3.6 >= 111.99, 'the left lane of the highway: 110 km/h and more');
  // the highway: the right lane up to 110 km/h, the left one from 110; in town the slow ones keep left
  assert.equal(laneForCruise(70 / 3.6, 'highway'), 'right');
  assert.equal(laneForCruise(108 / 3.6, 'highway'), 'right');
  assert.equal(laneForCruise(140 / 3.6, 'highway'), 'left');
  assert.equal(laneForCruise(210 / 3.6, 'highway'), 'left');
  assert.equal(laneForCruise(25 / 3.6, 'city'), 'left');
  assert.equal(laneForCruise(45 / 3.6, 'city'), 'right');
  const bikes = spread(cyclistCruise);
  assert.ok(bikes.min * 3.6 < 15 && bikes.max * 3.6 > 25 && bikes.max * 3.6 <= 27.1, `cyclists ${JSON.stringify(bikes)}`);
  const boards = spread((a, b) => riderCruise(60, 50, a, b));
  assert.ok(boards.max * 3.6 <= 50.01 && boards.max - boards.min > 5, `hoverboarders ${JSON.stringify(boards)}`);
  assert.ok(riderCruise(20, 50, 0.9, 1) * 3.6 <= 18.01, 'a slow board stays slow');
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
