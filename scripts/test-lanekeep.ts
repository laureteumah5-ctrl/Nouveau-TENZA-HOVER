// Automatic lane keeping (J) on synthetic rides (npm test): holding the town
// lanes and the highway lanes (corners included), Z / X lane changes that wait
// for the lane beside to be free, the rider taking over by hand, no steering
// off the streets.
import assert from 'node:assert/strict';
import { LaneKeeper, laneOffset, type KeepLane } from '../src/game/engine/LaneKeeper';
import type { NearbyVehicle } from '../src/game/engine/AutopilotSystem';
import { highwayFrame, highwayOffset, highwayLanePoint } from '../src/game/engine/RoutePlanner';
import { ERABLES_GATE, HW_KM0, HW_LENGTH, REST_AREAS, restLaneW, restPoint } from '../src/data/highway';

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

interface Rider { x: number; z: number; heading: number; speed: number; yaw: number }

/** Board follower with the physics' steering law (yaw inertia, less steering at speed). */
function ride(lk: LaneKeeper, r: Rider, seconds: number, opts: { manualSteer?: (t: number) => number; cars?: () => NearbyVehicle[]; onStep?: (t: number, out: ReturnType<LaneKeeper['update']>) => void } = {}) {
  const dt = 1 / 60;
  for (let t = 0; t < seconds; t += dt) {
    const manual = opts.manualSteer?.(t) ?? 0;
    const out = lk.update({ x: r.x, z: r.z, heading: r.heading }, r.speed, manual !== 0, dt, opts.cars ?? (() => []));
    opts.onStep?.(t, out);
    const steer = out.steer ?? manual;
    const speedFactor = r.speed < 1 ? 0.75 : 1 / (1 + r.speed / 18);
    const targetYaw = -steer * 2.3 * speedFactor;
    r.yaw += (targetYaw - r.yaw) * Math.min(1, 9 * dt);
    r.heading += r.yaw * dt;
    r.x += Math.sin(r.heading) * r.speed * dt;
    r.z += Math.cos(r.heading) * r.speed * dt;
  }
  return r;
}

const wrapA = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Distance right of the centre line of the north-south street x = 0, riding south (+z). */
const offSouth = (r: Rider) => -r.x;

console.log('Maintien de voie');

test('ville : garde la voie la plus proche au départ, droit et centré', () => {
  const lk = new LaneKeeper();
  const r = ride(lk, { x: -5.4, z: -500, heading: 0.05, speed: 8, yaw: 0 }, 12);
  assert.equal(lk.currentLane, 'outer');
  assert.ok(Math.abs(offSouth(r) - laneOffset('outer')) < 0.25, `off ${offSouth(r).toFixed(2)}`);
  assert.ok(Math.abs(r.heading) < 0.03, `heading ${r.heading.toFixed(3)}`);
});

test('ville à 45 km/h : aucune oscillation', () => {
  const lk = new LaneKeeper();
  let maxErr = 0;
  const r: Rider = { x: -7.6, z: -560, heading: 0, speed: 12.5, yaw: 0 };
  ride(lk, r, 30, { onStep: (t) => { if (t > 4) maxErr = Math.max(maxErr, Math.abs(offSouth(r) - 7)); } });
  assert.ok(maxErr < 0.2, `écart max ${maxErr.toFixed(2)} m`);
});

test('route d’accès (de la porte est à l’échangeur, pont compris) : garde sa voie de bout en bout', () => {
  const lk = new LaneKeeper();
  let maxErr = 0, kept = 0, steps = 0;
  const r: Rider = { x: 640, z: 7.4, heading: Math.PI / 2 + 0.03, speed: 19, yaw: 0 };
  ride(lk, r, 26, {
    onStep: (t, out) => {
      steps++;
      if (out.steer !== null) kept++;
      if (t > 4) maxErr = Math.max(maxErr, Math.abs(r.z - 7));
    },
  });
  assert.ok(r.x > 1080, `rode along the access road (x ${r.x.toFixed(0)})`);
  assert.ok(kept / steps > 0.95, `lane kept ${(100 * kept / steps).toFixed(0)} % of the time`);
  assert.ok(maxErr < 0.25, `écart max ${maxErr.toFixed(2)} m`);
});

test('ville : Z / X changent de voie jusqu’aux voies des hoverboards, puis bord', () => {
  const lk = new LaneKeeper();
  const r: Rider = { x: -7, z: -560, heading: 0, speed: 8, yaw: 0 };
  ride(lk, r, 1);
  const seq: [-1 | 1, KeepLane][] = [[-1, 'inner'], [-1, 'hoverLeft'], [1, 'inner'], [1, 'outer'], [1, 'hover']];
  for (const [dir, lane] of seq) {
    assert.equal(lk.shift(dir), lane);
    ride(lk, r, 9);
    assert.equal(lk.currentLane, lane);
    assert.ok(Math.abs(offSouth(r) - laneOffset(lane)) < 0.3, `${lane}: off ${offSouth(r).toFixed(2)}`);
  }
  assert.equal(lk.shift(1), 'edge');
  assert.equal(lk.currentLane, 'hover');
});

test('angle mort : le changement attend que la voie d’à côté soit libre', () => {
  const lk = new LaneKeeper();
  const r: Rider = { x: -7, z: -500, heading: 0, speed: 10, yaw: 0 };
  ride(lk, r, 1);
  // A car alongside in the left lane, same speed
  const car = (): NearbyVehicle => ({ x: -2.6, z: r.z - 2, heading: 0, speed: 10 });
  let there = true;
  const cars = () => (there ? [car()] : []);
  assert.equal(lk.shift(-1), 'inner');
  let waited = 0;
  ride(lk, r, 3, { cars, onStep: (_t, o) => { if (o.status === 'lk_wait') waited++; } });
  assert.ok(waited > 100, 'waits while the car is alongside');
  assert.ok(Math.abs(offSouth(r) - 7) < 0.3, `still in its lane (${offSouth(r).toFixed(2)})`);
  // A fast car catching up from 40 m behind also goes past first
  there = false;
  const fast = { x: -2.6, z: r.z - 40, heading: 0, speed: 25 };
  const o = lk.update({ x: r.x, z: r.z, heading: r.heading }, r.speed, false, 1 / 60, () => [fast]);
  assert.equal(o.status, 'lk_wait');
  ride(lk, r, 8, { cars });
  assert.equal(lk.currentLane, 'inner');
  assert.ok(Math.abs(offSouth(r) - 2.6) < 0.3, `moved over once free (${offSouth(r).toFixed(2)})`);
});

test('reprise en main : les pieds l’emportent, puis la voie où l’on est est gardée', () => {
  const lk = new LaneKeeper();
  const r: Rider = { x: -7, z: -500, heading: 0, speed: 8, yaw: 0 };
  let manualSeen = false;
  // The rider steers left for 1 s (towards the left lane), then lets go
  ride(lk, r, 1.2, { manualSteer: (t) => (t < 0.6 ? -0.5 : t < 1.2 ? 0.5 : 0), onStep: (_t, o) => { if (o.status === 'lk_manual') { manualSeen = true; assert.equal(o.steer, null); } } });
  assert.ok(manualSeen);
  ride(lk, r, 10);
  assert.equal(lk.currentLane, 'inner');
  assert.ok(Math.abs(offSouth(r) - 2.6) < 0.3, `off ${offSouth(r).toFixed(2)}`);
});

test('virage à la main dans un carrefour : reprend la voie sur la nouvelle rue', () => {
  const lk = new LaneKeeper();
  const r: Rider = { x: -7, z: -80, heading: 0, speed: 7, yaw: 0 };
  ride(lk, r, 80 / 7);
  // Left turn by hand at the junction (0, 0): heading south → east (+x = heading +π/2)
  ride(lk, r, 4, { manualSteer: () => (Math.abs(r.heading - Math.PI / 2) > 0.15 ? -1 : 0) });
  ride(lk, r, 8);
  // On the east-west street z = 0 riding +x: right of travel is +z
  assert.ok(Math.abs(r.heading - Math.PI / 2) < 0.05, `heading ${r.heading.toFixed(2)}`);
  const off = r.z;
  assert.ok([2.6, 7, 11.2].some((o) => Math.abs(off - o) < 0.3), `in a lane (z ${off.toFixed(2)})`);
});

test('autoroute : garde la voie de droite dans les courbes, Z passe à gauche', () => {
  const s0 = 1500;
  const f = highwayFrame(s0);
  const p = highwayLanePoint(s0, 8.2);
  const lk = new LaneKeeper();
  const r: Rider = { x: p.x, z: p.z, heading: Math.atan2(f.t.x, f.t.z), speed: 28, yaw: 0 };
  let maxErr = 0;
  let lastS = s0, travelled = 0;
  ride(lk, r, 40, {
    onStep: (t, o) => {
      assert.equal(o.status, 'lk_highway', `status ${o.status} at t=${t.toFixed(1)}`);
      const h = highwayOffset(r.x, r.z);
      travelled += Math.abs(h.s - lastS) < 50 ? h.s - lastS : 0;
      lastS = h.s;
      if (t > 4) maxErr = Math.max(maxErr, Math.abs(h.off - 8.7));
    },
  });
  assert.equal(lk.currentLane, 'hwRight');
  assert.ok(travelled > 1000, `travelled ${travelled.toFixed(0)} m (corner included)`);
  assert.ok(maxErr < 0.6, `écart max ${maxErr.toFixed(2)} m`);
  assert.equal(lk.shift(-1), 'hwLeft');
  ride(lk, r, 8);
  assert.ok(Math.abs(highwayOffset(r.x, r.z).off - 4.3) < 0.5, `off ${highwayOffset(r.x, r.z).off.toFixed(2)}`);
  assert.equal(lk.shift(-1), 'edge');
  // 130 km/h on a board that steers little: still inside its lane in the corners
  const lk2 = new LaneKeeper();
  const q = highwayLanePoint(s0, 8.7);
  const r2: Rider = { x: q.x, z: q.z, heading: Math.atan2(f.t.x, f.t.z), speed: 36, yaw: 0 };
  let worst = 0;
  const dt = 1 / 60;
  for (let t = 0; t < 60; t += dt) {
    const o = lk2.update({ x: r2.x, z: r2.z, heading: r2.heading }, r2.speed, false, dt, () => [], 1.6);
    const yawMax = 1.6 / (1 + r2.speed / 18);
    r2.yaw += (-(o.steer ?? 0) * yawMax - r2.yaw) * Math.min(1, 9 * dt);
    r2.heading += r2.yaw * dt;
    r2.x += Math.sin(r2.heading) * r2.speed * dt;
    r2.z += Math.cos(r2.heading) * r2.speed * dt;
    worst = Math.max(worst, Math.abs(highwayOffset(r2.x, r2.z).off - 8.7));
  }
  assert.ok(worst < 1.2, `écart max à 130 km/h ${worst.toFixed(2)} m`);
});

/** Ride where the rider asks for `desired` m/s and the board keeps to the lane keeper's speed limit. */
function rideAcc(lk: LaneKeeper, r: Rider, seconds: number, desired: number, cars: () => NearbyVehicle[], walkers: () => { x: number; z: number }[] = () => [],
  onStep?: (t: number, out: ReturnType<LaneKeeper['update']>) => void) {
  const dt = 1 / 60;
  for (let t = 0; t < seconds; t += dt) {
    const out = lk.update({ x: r.x, z: r.z, heading: r.heading }, r.speed, false, dt, cars, 2.3, walkers);
    onStep?.(t, out);
    const target = Math.min(desired, out.maxSpeed);
    r.speed += Math.max(-5 * dt, Math.min(2.5 * dt, target - r.speed));
    const steer = out.steer ?? 0;
    const speedFactor = r.speed < 1 ? 0.75 : 1 / (1 + r.speed / 18);
    r.yaw += (-steer * 2.3 * speedFactor - r.yaw) * Math.min(1, 9 * dt);
    r.heading += r.yaw * dt;
    r.x += Math.sin(r.heading) * r.speed * dt;
    r.z += Math.cos(r.heading) * r.speed * dt;
  }
  return r;
}

test('distance de sécurité : s’arrête derrière une voiture arrêtée, repart quand elle s’en va', () => {
  const lk = new LaneKeeper();
  const r: Rider = { x: -7, z: -560, heading: 0, speed: 10, yaw: 0 };
  let car: NearbyVehicle | null = { x: -7, z: -500, heading: 0, speed: 0 };
  let follow = 0;
  rideAcc(lk, r, 15, 12, () => (car ? [car] : []), undefined, (_t, o) => { if (o.status === 'lk_follow') follow++; });
  const gap = car!.z - r.z;
  assert.ok(r.speed < 0.2, `stopped (${r.speed.toFixed(2)} m/s)`);
  assert.ok(gap > 5 && gap < 9, `gap ${gap.toFixed(1)} m`);
  assert.ok(follow > 0, 'status: following');
  car = null;
  rideAcc(lk, r, 8, 12, () => []);
  assert.ok(r.speed > 11.5, `back to the set speed (${r.speed.toFixed(1)} m/s)`);
});

test('distance de sécurité : suit une voiture plus lente à distance constante', () => {
  const lk = new LaneKeeper();
  const r: Rider = { x: -7, z: -560, heading: 0, speed: 12, yaw: 0 };
  const car = { x: -7, z: -520, heading: 0, speed: 6 };
  const cars = () => [car];
  for (let i = 0; i < 25 * 60; i++) {
    rideAcc(lk, r, 1 / 60, 12, cars);
    car.z += car.speed / 60;
  }
  const gap = car.z - r.z;
  assert.ok(Math.abs(r.speed - 6) < 0.4, `speed ${r.speed.toFixed(2)} m/s`);
  assert.ok(gap > 8 && gap < 16, `gap ${gap.toFixed(1)} m`);
  // Another rider in the lane beside does not slow it down
  const lk2 = new LaneKeeper();
  const r2: Rider = { x: -7, z: -560, heading: 0, speed: 10, yaw: 0 };
  rideAcc(lk2, r2, 6, 10, () => [{ x: -2.6, z: r2.z + 12, heading: 0, speed: 3 }]);
  assert.ok(r2.speed > 9.5, `lane beside: no braking (${r2.speed.toFixed(1)})`);
});

test('distance de sécurité : piéton qui traverse devant → arrêt puis départ', () => {
  const lk = new LaneKeeper();
  const r: Rider = { x: -7, z: -560, heading: 0, speed: 8, yaw: 0 };
  let walker: { x: number; z: number } | null = { x: -7.3, z: -525 };
  rideAcc(lk, r, 10, 8, () => [], () => (walker ? [walker] : []));
  assert.ok(r.speed < 0.2 && walker!.z - r.z > 3, `stopped ${(walker!.z - r.z).toFixed(1)} m before`);
  walker = null;
  rideAcc(lk, r, 6, 8, () => []);
  assert.ok(r.speed > 7.5, 'rides on');
});

test('virage à droite demandé (D) : ralentit, tourne et garde la voie de droite', () => {
  const lk = new LaneKeeper();
  const r: Rider = { x: -7, z: -110, heading: 0, speed: 10, yaw: 0 };
  rideAcc(lk, r, 0.5, 10, () => []);
  assert.equal(lk.queueTurn('right'), 'queued');
  let maxInTurn = 0, turned = false;
  rideAcc(lk, r, 20, 10, () => [], undefined, (_t, o) => {
    if (o.status === 'lk_turn') turned = true;
    // mid-curve: heading between south and west
    if (r.heading < -0.2 && r.heading > -1.37) maxInTurn = Math.max(maxInTurn, r.speed);
  });
  assert.ok(turned, 'took the turn');
  assert.ok(maxInTurn > 0 && maxInTurn < 3.3, `slow through the curve (${(maxInTurn * 3.6).toFixed(1)} km/h)`);
  // Riding west on the street z = -60: right of travel is -z
  assert.ok(Math.abs(wrapA(r.heading + Math.PI / 2)) < 0.06, `heading west (${r.heading.toFixed(2)})`);
  assert.ok(Math.abs(r.z - (-60 - 7)) < 0.4, `right lane of the new street (z ${r.z.toFixed(2)})`);
  assert.equal(lk.currentTurn, null);
  assert.equal(lk.currentLane, 'outer');
});

test('virage à gauche depuis la voie des hoverboards, puis bout de rue : tourne tout seul', () => {
  const lk = new LaneKeeper();
  const r: Rider = { x: -11.2, z: -110, heading: 0, speed: 6, yaw: 0 };
  rideAcc(lk, r, 0.5, 6, () => []);
  assert.equal(lk.currentLane, 'hover');
  assert.equal(lk.queueTurn('left'), 'queued');
  rideAcc(lk, r, 25, 6, () => []);
  assert.ok(Math.abs(wrapA(r.heading - Math.PI / 2)) < 0.06, `heading east (${r.heading.toFixed(2)})`);
  assert.ok(Math.abs(r.z - (-60 + 11.2)) < 0.4, `right hover lane of the new street (z ${r.z.toFixed(2)})`);
  // South street x = 0 ends at the boulevard z = 600: no way straight on, it turns right (west)
  const lk2 = new LaneKeeper();
  const r2: Rider = { x: -7, z: 520, heading: 0, speed: 8, yaw: 0 };
  rideAcc(lk2, r2, 25, 8, () => []);
  assert.ok(Math.abs(wrapA(r2.heading + Math.PI / 2)) < 0.06, `turned along the boulevard (${r2.heading.toFixed(2)})`);
  assert.ok(Math.abs(r2.z - (600 - 7)) < 0.4, `in its lane (z ${r2.z.toFixed(2)})`);
});

test('demandes de virage refusées : voie à double sens, autoroute ; même touche = annuler', () => {
  const lk = new LaneKeeper();
  const r: Rider = { x: 9.95, z: -110, heading: 0, speed: 6, yaw: 0 };
  rideAcc(lk, r, 0.5, 6, () => []);
  assert.equal(lk.currentLane, 'hoverLeft');
  assert.equal(lk.queueTurn('right'), 'from_lane');
  const lk2 = new LaneKeeper();
  const r2: Rider = { x: -7, z: -300, heading: 0, speed: 6, yaw: 0 };
  rideAcc(lk2, r2, 0.5, 6, () => []);
  assert.equal(lk2.queueTurn('left'), 'queued');
  assert.equal(lk2.queueTurn('left'), 'cancelled');
  assert.equal(lk2.currentTurn, null);
  const f = highwayFrame(300);
  const p = highwayLanePoint(1500, 8.7);
  const lk3 = new LaneKeeper();
  lk3.update({ x: p.x, z: p.z, heading: Math.atan2(f.t.x, f.t.z) }, 20, false, 1 / 60, () => []);
  assert.equal(lk3.queueTurn('right'), 'not_here');
});

/** On carriageway `side` at s, in the right lane, heading the way it is driven. */
function onHighway(s: number, side: 1 | -1, speed: number): Rider {
  const f = highwayFrame(s), p = highwayLanePoint(s, 8.7 * side);
  return { x: p.x, z: p.z, heading: Math.atan2(f.t.x * side, f.t.z * side), speed, yaw: 0 };
}

test('sortie = une voie de plus : X depuis la voie de droite prend l’aire, la traverse, revient sur l’autoroute', () => {
  const aire = REST_AREAS.find((a) => a.km === 5 && a.side === 1)!;
  const lk = new LaneKeeper();
  const r = onHighway(aire.s - 1100, 1, 28);
  lk.update({ x: r.x, z: r.z, heading: r.heading }, r.speed, false, 1 / 60, () => []);
  assert.equal(lk.shift(1), 'hwExit');
  assert.equal(lk.currentExit, aire.id);
  const mid = restPoint(aire, 0, restLaneW(0));
  let near = Infinity, exitSeen = false, maxExitKmh = 0, backOn = false;
  rideAcc(lk, r, 200, 28, () => [], () => [], (_t, o) => {
    if (o.status === 'lk_exit') {
      exitSeen = true;
      maxExitKmh = Math.max(maxExitKmh, r.speed * 3.6);
    }
    near = Math.min(near, Math.hypot(r.x - mid.x, r.z - mid.z));
    if (exitSeen && o.status === 'lk_highway') backOn = true;
  });
  assert.ok(exitSeen, 'took the exit');
  assert.ok(near < 3, `through the rest area: ${near.toFixed(2)} m from its lane`);
  assert.ok(backOn, 'back on the highway after it');
  assert.ok(Math.abs(Math.abs(highwayOffset(r.x, r.z).off) - 8.7) < 0.8, `right lane again: off ${highwayOffset(r.x, r.z).off.toFixed(2)}`);
});

test('sortie annulée avec Z ; pas de sortie devant = bord', () => {
  const aire = REST_AREAS.find((a) => a.km === 10 && a.side === 1)!;
  const lk = new LaneKeeper();
  const r = onHighway(aire.s - 1000, 1, 28);
  lk.update({ x: r.x, z: r.z, heading: r.heading }, r.speed, false, 1 / 60, () => []);
  assert.equal(lk.shift(1), 'hwExit');
  assert.equal(lk.shift(-1), 'hwRight');
  let exitSeen = false;
  rideAcc(lk, r, 70, 28, () => [], () => [], (_t, o) => { if (o.status === 'lk_exit') exitSeen = true; });
  assert.ok(!exitSeen, 'stays on the highway');
  // far from any exit (more than 2.5 km): X at the right lane is the edge
  const lk2 = new LaneKeeper();
  const q = onHighway(7500, 1, 28);
  lk2.update({ x: q.x, z: q.z, heading: q.heading }, q.speed, false, 1 / 60, () => []);
  assert.equal(lk2.shift(1), 'edge');
});

test('échangeur : X vers la ville prend la bretelle puis garde la voie sur la route d’accès', () => {
  const lk = new LaneKeeper();
  const r = onHighway(HW_KM0 + 1400, -1, 25);
  lk.update({ x: r.x, z: r.z, heading: r.heading }, r.speed, false, 1 / 60, () => []);
  assert.equal(lk.shift(1), 'hwExit');
  assert.ok(lk.currentExit?.startsWith('IC-'), `exit ${lk.currentExit}`);
  let exitSeen = false, city = false;
  rideAcc(lk, r, 140, 25, () => [], () => [], (_t, o) => {
    if (o.status === 'lk_exit') exitSeen = true;
    if (exitSeen && o.status === 'lk_city') city = true;
  });
  assert.ok(exitSeen && city, `exit ${exitSeen}, then the access road's lanes ${city}`);
});

test('fin de l’autoroute : descend tout seul vers Les Érables', () => {
  const lk = new LaneKeeper();
  const r = onHighway(HW_LENGTH - 1000, 1, 28);
  let exitSeen = false, closest = Infinity;
  rideAcc(lk, r, 150, 28, () => [], () => [], (_t, o) => {
    if (o.status === 'lk_exit') exitSeen = true;
    closest = Math.min(closest, Math.hypot(r.x - ERABLES_GATE.x, r.z - ERABLES_GATE.z));
  });
  assert.ok(exitSeen, 'took the way down');
  assert.ok(closest < 15, `reached the arch of Les Érables: ${closest.toFixed(1)} m`);
});

test('hors des rues (pelouse, trottoir) : aucune correction', () => {
  const lk = new LaneKeeper();
  const o = lk.update({ x: 30, z: 30, heading: 0 }, 5, false, 1 / 60, () => []);
  assert.equal(o.status, 'lk_none');
  assert.equal(o.steer, null);
  assert.equal(lk.shift(1), null);
});

console.log(`\n${passed} réussis, ${failures.length} échoués`);
if (failures.length) process.exit(1);
