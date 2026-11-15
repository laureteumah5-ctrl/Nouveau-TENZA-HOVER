// Autopilot decisions on synthetic situations (npm test): autonomous roaming,
// "take the next exit", lane changes that wait for the car coming from behind,
// and speed holding.
import assert from 'node:assert/strict';
import { AutopilotSystem, senseAround, senseBlindSpots, type AutopilotContext, type NearbyVehicle } from '../src/game/engine/AutopilotSystem';
import { highwayFrame, highwayOffset, isOnHighwayCarriageway } from '../src/game/engine/RoutePlanner';
import { getHighwayPointAtS } from '../src/utils/navigation';
import { HW_KM0, SLIP_ROADS, hwProject } from '../src/data/highway';
// A long straight of the A1 to test on (the one before the rest area of km 5)
const HQ = 5550, HC = 0;
import { getSignal } from '../src/game/world/signals';
import { steerSpeedFactor } from '../src/game/engine/HoverboardPhysics';
import { distToRoadAxis } from '../src/data/world';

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

let seed = 4242;
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);

function ctxAt(x: number, z: number, heading: number, patch: Partial<AutopilotContext> = {}, cars: NearbyVehicle[] = []): AutopilotContext {
  return {
    x, z, heading, speed: 20, boardMaxSpeed: 40, boardAccel: 6, module: 'pro', cruiseKmh: 45, highwayKmh: 110, safetyDistance: 20,
    highwayLane: 'right', destination: null, queuedTurn: null, time: 0,
    vehicles: () => cars, pedestrians: () => [], staticHit: () => Infinity, isClear: () => true, ...patch,
  };
}

/** Turns the board like HoverboardPhysics: steer rate 2.3 rad/s, less at speed, yaw inertia. */
function steerStep(st: { heading: number; speed: number; yaw?: number }, steer: number, dt: number, steerRate = 2.3) {
  const target = -steer * steerRate * steerSpeedFactor(st.speed);
  st.yaw = (st.yaw ?? 0) + (target - (st.yaw ?? 0)) * Math.min(1, 9 * dt);
  st.heading += st.yaw * dt;
}

/** Very small kinematic follower: moves the rider along the autopilot's steering and target speed. */
function drive(ap: AutopilotSystem, start: { x: number; z: number; heading: number; speed?: number }, patch: Partial<AutopilotContext>, seconds: number, onStep?: (c: AutopilotContext, out: ReturnType<AutopilotSystem['update']>) => void) {
  const st = { speed: 10, ...start };
  const dt = 1 / 20;
  let last: ReturnType<AutopilotSystem['update']> | null = null;
  for (let t = 0; t < seconds; t += dt) {
    const c = ctxAt(st.x, st.z, st.heading, { ...patch, speed: st.speed, time: (patch.time ?? 0) + t });
    const out = ap.update(dt, c);
    onStep?.(c, out);
    last = out;
    if (out.disengage) break;
    const target = out.targetKmh / 3.6;
    st.speed += Math.max(-4 * dt, Math.min(3 * dt, target - st.speed));
    steerStep(st, out.control.steer, dt, patch.boardSteerRate);
    st.x += Math.sin(st.heading) * st.speed * dt;
    st.z += Math.cos(st.heading) * st.speed * dt;
  }
  return { st, last: last! };
}

console.log('Autopilote');

test('sans destination (Pro), balade demandée : balade automatique continue, sans arrêt ni abandon', () => {
  const ap = new AutopilotSystem(rnd);
  let roaming = 0, steps = 0, travelled = 0, px = -7, pz = 150, turns = 0, lastH = 0;
  const { last } = drive(ap, { x: -7, z: 150, heading: 0 }, { cruiseKmh: 40, roam: true }, 240, (c, out) => {
    steps++;
    if (out.roaming) roaming++;
    travelled += Math.hypot(c.x - px, c.z - pz);
    px = c.x;
    pz = c.z;
    const h = Math.round((c.heading / (Math.PI / 2)) % 4);
    if (steps > 1 && h !== lastH) turns++;
    lastH = h;
  });
  assert.equal(last.disengage, null, `disengaged: ${last.disengage}`);
  assert.ok(roaming / steps > 0.95, 'roaming most of the time');
  assert.ok(travelled > 900, `travelled ${travelled.toFixed(0)} m in 4 min (red lights included)`);
  assert.ok(turns >= 2, 'chooses its own turns');
});

test('sans destination (Pro), sans balade demandée : tout droit, ne change pas de direction de lui-même', () => {
  const ap = new AutopilotSystem(rnd);
  let turned = 0, roaming = 0, maxZ = 150;
  drive(ap, { x: -7, z: 150, heading: 0 }, { cruiseKmh: 40 }, 30, (c, out) => {
    if (out.roaming) roaming++;
    if (Math.abs(Math.sin(c.heading)) > 0.35) turned++;
    maxZ = Math.max(maxZ, c.z);
  });
  assert.equal(roaming, 0, 'no auto cruise');
  assert.equal(turned, 0, 'kept its heading');
  assert.ok(maxZ > 300, `went on straight (z ${maxZ.toFixed(0)})`);
});

test('autopilote bloqué par un obstacle : signalé (blocked), puis manœuvre de dégagement', () => {
  const ap = new AutopilotSystem(rnd);
  // A wall across the lane 10 m ahead, that the board cannot go through
  const wallZ = 170;
  const staticHit = (a: { x: number; z: number }, b: { x: number; z: number }) => {
    if ((a.z - wallZ) * (b.z - wallZ) > 0 || Math.abs(b.z - a.z) < 1e-6) return Infinity;
    return Math.abs((wallZ - a.z) / (b.z - a.z)) * Math.hypot(b.x - a.x, b.z - a.z);
  };
  const st = { x: -7, z: 160, heading: 0, speed: 8 };
  const dt = 1 / 20;
  let blockedAt = -1, recovering = false;
  for (let t = 0; t < 10; t += dt) {
    const out = ap.update(dt, ctxAt(st.x, st.z, st.heading, { cruiseKmh: 30, speed: st.speed, time: t, staticHit }));
    if (out.blocked && blockedAt < 0) blockedAt = t;
    if (out.status === 'ap_status_recover') recovering = true;
    const target = out.targetKmh / 3.6;
    st.speed += Math.max(-4 * dt, Math.min(3 * dt, (out.control.throttle < 0 ? -2 : target) - st.speed));
    st.z = Math.min(wallZ - 0.8, st.z + Math.cos(st.heading) * st.speed * dt);
    if (st.z >= wallZ - 0.8 && st.speed > 0) st.speed = 0;
  }
  assert.ok(blockedAt > 0 && blockedAt < 6, `blocked reported after ${blockedAt.toFixed(1)} s`);
  assert.ok(recovering, 'backs off to get free');
});

test('capteurs tout autour : devant, côtés, derrière (personnes, joueurs, véhicules, obstacles)', () => {
  // Board at (0, 0) heading +z: right = -x
  const base = { x: 0, z: 0, heading: 0, staticHit: () => Infinity };
  const none = senseAround({ ...base, vehicles: () => [], pedestrians: () => [] }, 5);
  assert.deepEqual([none.front, none.right, none.rear, none.left], [null, null, null, null]);
  const s = senseAround({
    ...base,
    pedestrians: () => [{ x: 1.2, z: 0.2 }], // on foot, just on the left
    vehicles: () => [
      { x: 0, z: -4, heading: 0, speed: 3, rider: true }, // another player's board right behind
      { x: -2.2, z: 0.5, heading: 0, speed: 8 }, // a car beside on the right
      { x: 0.3, z: 9, heading: Math.PI, speed: 0 }, // stopped car ahead
    ],
  }, 5);
  assert.ok(s.left !== null && s.left < 1 && s.people.left, `left ${s.left}`);
  assert.ok(s.rear !== null && s.rear < 3 && !s.people.rear, `rear ${s.rear}`);
  assert.ok(s.right !== null && s.right < 1, `right ${s.right}`);
  assert.ok(s.front !== null && s.front < 6, `front ${s.front}`);
  // A wall 3 m behind (fixed obstacle)
  const wall = senseAround({ ...base, vehicles: () => [], pedestrians: () => [], staticHit: (a, b) => (b.z < a.z ? 3.9 : Infinity) }, 0);
  assert.ok(wall.rear !== null && Math.abs(wall.rear - 3) < 0.05, `wall ${wall.rear}`);
});

test('détection à 200 m : véhicules, personnes et obstacles fixes vus de loin (pas au-delà)', () => {
  // Sensors: straight ahead up to 200 m
  const base = { x: 0, z: 0, heading: 0, staticHit: () => Infinity };
  const far = senseAround({ ...base, vehicles: () => [{ x: 0.2, z: 150, heading: 0, speed: 0 }], pedestrians: () => [] }, 5);
  assert.ok(far.front !== null && Math.abs(far.front - 146.8) < 0.5, `car at 150 m: front ${far.front}`);
  const walker = senseAround({ ...base, vehicles: () => [], pedestrians: () => [{ x: -0.4, z: 190 }] }, 5);
  assert.ok(walker.front !== null && walker.front > 185 && walker.people.front, `person at 190 m: front ${walker.front}`);
  const beyond = senseAround({ ...base, vehicles: () => [{ x: 0, z: 240, heading: 0, speed: 0 }], pedestrians: () => [{ x: 0, z: 230 }] }, 5);
  assert.equal(beyond.front, null, 'nothing seen beyond 200 m');
  const wall = senseAround({ ...base, vehicles: () => [], pedestrians: () => [], staticHit: (a, b) => (b.z > a.z + 100 ? 180.9 : Infinity) }, 5);
  assert.ok(wall.front !== null && Math.abs(wall.front - 180) < 0.05, `wall at 180 m: front ${wall.front}`);
  // Highway at 20 m/s, 150 km/h asked: a car stopped 190 m ahead in the lane is
  // already taken into account (speed held down to stop in time); 240 m ahead, not yet
  const s0 = HQ + HC - 400; // east side, straight
  const p = getHighwayPointAtS(s0, 8.7), q = getHighwayPointAtS(s0 + 1, 8.7);
  const heading = Math.atan2(q.x - p.x, q.z - p.z);
  const stoppedAt = (d: number) => {
    const c = getHighwayPointAtS(s0 + d, 8.7);
    return [{ x: c.x, z: c.z, heading, speed: 0 }];
  };
  const run = (cars: NearbyVehicle[], staticHit?: AutopilotContext['staticHit']) => {
    const ap = new AutopilotSystem(rnd);
    return ap.update(0.05, ctxAt(p.x, p.z, heading, { highwayKmh: 150, boardMaxSpeed: 60, speed: 20, ...(staticHit ? { staticHit } : {}) }, cars));
  };
  const free = run([]);
  assert.ok(free.targetKmh > 140, `free road: ${free.targetKmh.toFixed(0)} km/h`);
  const seen = run(stoppedAt(190));
  assert.ok(seen.targetKmh < 110 && seen.status === 'ap_status_acc', `car stopped 190 m ahead: ${seen.targetKmh.toFixed(0)} km/h (${seen.status})`);
  const notYet = run(stoppedAt(240));
  assert.ok(notYet.targetKmh > 140, `car 240 m ahead: ${notYet.targetKmh.toFixed(0)} km/h`);
  // A fixed obstacle across the lane 170 m ahead
  const block = getHighwayPointAtS(s0 + 170, 8.7);
  const obstacle = run([], (a, b) => {
    // distance along the segment a → b to the obstacle, if the segment passes by it
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const t = ((block.x - a.x) * (b.x - a.x) + (block.z - a.z) * (b.z - a.z)) / (len * len);
    if (t < 0 || t > 1) return Infinity;
    const cx = a.x + (b.x - a.x) * t, cz = a.z + (b.z - a.z) * t;
    return Math.hypot(cx - block.x, cz - block.z) < 2 ? t * len : Infinity;
  });
  assert.ok(obstacle.targetKmh < 125, `obstacle 170 m ahead: ${obstacle.targetKmh.toFixed(0)} km/h`);
});

test('personne juste à côté de la planche : l’autopilote ralentit au pas', () => {
  const ap = new AutopilotSystem(rnd);
  let slowed = false;
  drive(ap, { x: -7, z: 150, heading: 0 }, { cruiseKmh: 40 }, 6, (c, out) => {
    if (out.status === 'ap_status_side_person') slowed = true;
  });
  assert.equal(slowed, false, 'nobody: no slowing');
  const ap2 = new AutopilotSystem(rnd);
  // Someone walking along on the left of the lane, level with the board
  let minTarget = 99, t = 0;
  const st = { x: -7, z: 150, heading: 0, speed: 8 };
  for (; t < 3; t += 0.05) {
    const out = ap2.update(0.05, ctxAt(st.x, st.z, st.heading, { cruiseKmh: 40, speed: st.speed, time: t, pedestrians: () => [{ x: st.x + 1.1, z: st.z + 0.3 }] }));
    if (t > 0.5) minTarget = Math.min(minTarget, out.targetKmh);
    st.speed += Math.max(-0.2, Math.min(0.15, out.targetKmh / 3.6 - st.speed));
    st.z += st.speed * 0.05;
  }
  assert.ok(minTarget <= 12.7, `target ${minTarget.toFixed(1)} km/h beside someone on foot`);
});

test('sans destination (Basic) : conduite libre (pas de balade automatique)', () => {
  const ap = new AutopilotSystem(rnd);
  const out = ap.update(0.05, ctxAt(-7, 150, 0, { module: 'basic' }));
  assert.equal(out.roaming, false);
});

test('touche X sur l’autoroute : sortie par la prochaine bretelle', () => {
  // Carriageway to the city, heading -s towards the interchange: requested from
  // several distances before the loop that leaves it
  for (const before of [120, 200, 260, 400]) {
    const ap = new AutopilotSystem(rnd);
    const s0 = HW_KM0 + 52 + before;
    const p = getHighwayPointAtS(s0, -8.7), q = getHighwayPointAtS(s0 - 1, -8.7);
    let k: number | null = null, doneAt: { x: number; z: number } | null = null;
    drive(ap, { x: p.x, z: p.z, heading: Math.atan2(q.x - p.x, q.z - p.z) }, { exitRequested: true, highwayKmh: 90, boardMaxSpeed: 23 }, 150, (c, out) => {
      if (out.exitK !== null) k = out.exitK;
      if (out.exitDone && !doneAt) doneAt = { x: c.x, z: c.z };
    });
    assert.equal(k, 0, `the exit to the city (${before} m)`);
    assert.ok(doneAt, `exit completed (${before} m)`);
    const d = doneAt as unknown as { x: number; z: number };
    assert.ok(Math.abs(d.z) < 20 && d.x > 540, `in by the east gate (${before} m): (${d.x.toFixed(0)},${d.z.toFixed(0)})`);
  }
});

test('changement de voie : attend que la voiture qui arrive derrière soit passée', () => {
  const ap = new AutopilotSystem(rnd);
  const s = 2000, side = 1;
  const f = highwayFrame(s);
  const dir = { x: f.t.x * side, z: f.t.z * side };
  const me = getHighwayPointAtS(s, 8.7); // right lane of the outer carriageway
  const heading = Math.atan2(dir.x, dir.z);
  const carBehind = (d: number): NearbyVehicle => {
    const c = getHighwayPointAtS(s - d, 4.3); // left lane, d metres behind
    return { x: c.x, z: c.z, heading, speed: 33 };
  };
  const c0 = ctxAt(me.x, me.z, heading, { speed: 22 }, []);
  ap.update(0.05, c0); // plan in the right lane
  // Rider asks for the left lane while a fast car is 45 m behind in it
  const out = ap.update(0.05, { ...c0, highwayLane: 'left', vehicles: () => [carBehind(45)] });
  assert.ok(['ap_status_lane_wait', 'ap_status_blind_spot'].includes(out.status), out.status);
  // (it is the blind spot: shown on the left, 2 = waiting to move over there)
  assert.equal(out.blindSpots[0], 2);
  const offBefore = highwayOffset(me.x, me.z).off;
  // Still waiting while it approaches…
  const out2 = ap.update(0.05, { ...c0, highwayLane: 'left', vehicles: () => [carBehind(20)] });
  assert.ok(['ap_status_lane_wait', 'ap_status_blind_spot'].includes(out2.status), out2.status);
  // …then it has gone past: the lane change goes ahead
  const out3 = ap.update(0.05, { ...c0, highwayLane: 'left', vehicles: () => [carBehind(-40)] });
  assert.ok(!['ap_status_lane_wait', 'ap_status_blind_spot'].includes(out3.status), out3.status);
  assert.ok(Math.abs(offBefore - 8.7) < 0.5);
  // No car at all: immediate
  const ap2 = new AutopilotSystem(rnd);
  ap2.update(0.05, c0);
  assert.ok(!['ap_status_lane_wait', 'ap_status_blind_spot'].includes(ap2.update(0.05, { ...c0, highwayLane: 'left' }).status));
});

test('jamais de changement de voie tout seul : suit la voiture lente (autoroute) et attend derrière la voiture arrêtée (ville)', () => {
  const s = 2000;
  const f = highwayFrame(s);
  const heading = Math.atan2(f.t.x, f.t.z);
  const me = getHighwayPointAtS(s, 8.7);
  // Highway, right lane, a slow car ahead and the left lane free: it follows
  const ap = new AutopilotSystem(rnd);
  let maxOff = 0, minGap = 1e9;
  let pos = { s, speed: 25 };
  for (let t = 0; t < 20; t += 0.05) {
    const p = getHighwayPointAtS(pos.s, 8.7 + 0);
    const lead = getHighwayPointAtS(s + 40 + 12 * t, 8.7);
    const out = ap.update(0.05, ctxAt(p.x, p.z, heading, { speed: pos.speed, time: t, highwayKmh: 130, vehicles: () => [{ x: lead.x, z: lead.z, heading, speed: 12 }] }));
    assert.notEqual(out.status, 'ap_status_overtake');
    maxOff = Math.max(maxOff, Math.abs(ap['latShift' as keyof AutopilotSystem] as unknown as number));
    pos.speed += Math.max(-0.2, Math.min(0.15, out.targetKmh / 3.6 - pos.speed));
    pos.s += pos.speed * 0.05;
    minGap = Math.min(minGap, s + 40 + 12 * t - pos.s);
  }
  assert.equal(maxOff, 0, 'stayed in its lane');
  assert.ok(minGap > 5, `kept its distance (${minGap.toFixed(1)} m)`);
  // Town: a car stopped for good in front: it waits behind (no pass on the inner lane)
  const ap2 = new AutopilotSystem(rnd);
  const st = { x: -7, z: 150, heading: 0, speed: 6 };
  let passed = false;
  for (let t = 0; t < 40; t += 0.05) {
    const out = ap2.update(0.05, ctxAt(st.x, st.z, st.heading, { speed: st.speed, time: 3, cruiseKmh: 30, vehicles: () => [{ x: -7, z: 172, heading: 0, speed: 0 }] }));
    if (out.status === 'ap_status_overtake' || Math.abs(ap2['latShift' as keyof AutopilotSystem] as unknown as number) > 0.1) passed = true;
    st.speed += Math.max(-0.2, Math.min(0.15, (out.control.throttle < 0 ? 0 : out.targetKmh / 3.6) - st.speed));
    st.z = Math.min(172 - 4, st.z + st.speed * 0.05);
  }
  assert.equal(passed, false, 'never went round it by itself');
});

test('au-dessus des limitations : autoroute à 200 km/h (reste dans sa voie, virages pris), ville à 90 km/h sans griller de feu rouge', () => {
  // Highway: set speed 200 km/h on a fast board, one lap segment with a corner
  const ap = new AutopilotSystem(rnd);
  const s0 = 1255; // start of the east straight (then its corner)
  const f = highwayFrame(s0);
  const start = getHighwayPointAtS(s0, 8.7);
  let top = 0, worstOff = 0;
  drive(ap, { x: start.x, z: start.z, heading: Math.atan2(f.t.x, f.t.z) }, { highwayKmh: 200, boardMaxSpeed: 60 }, 55, (c, out) => {
    top = Math.max(top, c.speed * 3.6);
    const { off } = highwayOffset(c.x, c.z);
    worstOff = Math.max(worstOff, Math.abs(Math.abs(off) - 8.7));
    assert.equal(out.disengage, null);
  });
  assert.ok(top > 160, `went faster than 130 (${top.toFixed(0)} km/h)`);
  assert.ok(worstOff < 3, `stayed in its lane (${worstOff.toFixed(1)} m off)`);
  // Town: set speed 90 km/h on a long avenue with lights (lights green ahead
  // at first, then the green wave): never through a red one
  const ap2 = new AutopilotSystem(rnd);
  let ranRed = 0, maxKmh = 0, wasIn = false;
  drive(ap2, { x: -7, z: -510, heading: 0 }, { cruiseKmh: 90, boardMaxSpeed: 60, time: 20 }, 60, (c) => {
    maxKmh = Math.max(maxKmh, c.speed * 3.6);
    const inBox = Math.abs(c.x) < 12 && distToRoadAxis(c.z) < 12 && Math.abs(c.z) < 588;
    // (the first 2 s: the start itself, rolling at 36 km/h, may be too close to a light)
    if (inBox && !wasIn && c.time > 2) {
      const iz = Math.round(c.z / 60) * 60;
      if (getSignal(0, iz, 'ns', c.time) === 'red') ranRed++;
    }
    wasIn = inBox;
  });
  assert.ok(maxKmh > 60, `faster than the town limit (${maxKmh.toFixed(0)} km/h)`);
  assert.equal(ranRed, 0, 'never through a red light');
});

test('entrée sur l’autoroute : cède le passage à la voiture qui arrive sur la voie rejointe', () => {
  // Rider on the slip road from the city down onto the highway, destination on
  // the carriageway to Les Érables; a car comes along that carriageway at 108 km/h.
  const slip = SLIP_ROADS.find((r) => r.id === 'IC-DIRECT-SW')!;
  const joinS = hwProject(slip.pts[slip.pts.length - 1].x, slip.pts[slip.pts.length - 1].z, true)!.s;
  const from = slip.pts[slip.pts.length - 22], next = slip.pts[slip.pts.length - 21];
  const dest = getHighwayPointAtS(joinS + 420, 8.7);
  let worst = Infinity, merged = false;
  for (let lead = 20; lead <= 200; lead += 10) {
    const ap = new AutopilotSystem(rnd);
    let carS = joinS - 60 - lead;
    const carAt = () => {
      const p = getHighwayPointAtS(carS, 8.7), q = getHighwayPointAtS(carS + 1, 8.7);
      return { x: p.x, z: p.z, heading: Math.atan2(q.x - p.x, q.z - p.z), speed: 30 };
    };
    drive(ap, { x: from.x, z: from.z, heading: Math.atan2(next.x - from.x, next.z - from.z) }, { destination: dest, highwayKmh: 60, vehicles: () => [carAt()] }, 25, (c) => {
      carS += 30 / 20;
      const car = carAt();
      worst = Math.min(worst, Math.hypot(car.x - c.x, car.z - c.z));
      const h = hwProject(c.x, c.z, true)!;
      if (h.s > joinS + 100 && Math.abs(h.off - 8.7) < 1.5) merged = true;
    });
  }
  // (side by side at the top of the slip road, the car in the lane it runs along: a lane's width apart)
  assert.ok(worst > 2.4, `closest approach to the car ${worst.toFixed(1)} m`);
  assert.ok(merged, 'joined the highway once the car had gone past');
});

test('consignes de vitesse suivies exactement (ville et autoroute)', () => {
  // Highway: rider on a straight of the outer carriageway, set speed 87 km/h
  const s = 2000, f = highwayFrame(s), heading = Math.atan2(f.t.x, f.t.z);
  const me = getHighwayPointAtS(s, 8.7);
  const ap = new AutopilotSystem(rnd);
  let out = ap.update(0.05, ctxAt(me.x, me.z, heading, { speed: 24, highwayKmh: 87 }));
  out = ap.update(0.05, ctxAt(me.x, me.z, heading, { speed: 24, highwayKmh: 87 }));
  assert.ok(Math.abs(out.targetKmh - 87) < 0.01, `highway target ${out.targetKmh}`);
  // Town (straight street, well before the next junction): set speed 23 km/h
  const ap2 = new AutopilotSystem(rnd);
  let o2 = ap2.update(0.05, ctxAt(-7, 100, 0, { speed: 6, cruiseKmh: 23, module: 'basic' }));
  o2 = ap2.update(0.05, ctxAt(-7, 100, 0, { speed: 6, cruiseKmh: 23, module: 'basic', time: 0 }));
  assert.ok(o2.targetKmh <= 23.01, `town target ${o2.targetKmh}`);
});

test('panneau STOP : arrêt complet au moins 1 s à la ligne, puis repart', () => {
  // Avenue x = 0 southbound (+z, lane x = -7) to the ring road z = 600, then left (east)
  const ap = new AutopilotSystem(rnd);
  let stoppedFor = 0, longest = 0, stopAt: { x: number; z: number } | null = null, sawStatus = false, arrived = false;
  drive(ap, { x: -7, z: 500, heading: 0 }, { destination: { x: 150, z: 607 }, cruiseKmh: 40, boardMaxSpeed: 14 }, 60, (c, out) => {
    if (out.status === 'ap_status_stop_sign' || out.status === 'ap_status_stop_wait') sawStatus = true;
    if (c.speed < 0.2 && c.z > 560 && c.z < 600) {
      stoppedFor += 0.05;
      if (stoppedFor > longest) {
        longest = stoppedFor;
        stopAt = { x: c.x, z: c.z };
      }
    } else stoppedFor = 0;
    if (out.arrived) arrived = true;
  });
  assert.ok(sawStatus, 'STOP status shown');
  assert.ok(longest >= 1.2, `stopped ${longest.toFixed(2)} s`);
  const at = stopAt as unknown as { x: number; z: number };
  assert.ok(at.z > 578 && at.z < 584.5, `stops at the line (z = ${at.z.toFixed(1)})`);
  assert.ok(arrived, 'then goes on to the destination');
});

test('panneau STOP : chemin recalculé juste avant la ligne, l’arrêt complet est gardé', () => {
  // Free roaming (no waypoint) down avenue x = 60 to the ring road: the path is
  // re-planned a few metres before the line; that STOP must still hold
  const ap = new AutopilotSystem(rnd);
  let stoppedFor = 0, longest = 0;
  drive(ap, { x: 53, z: 500, heading: 0 }, { cruiseKmh: 40, boardMaxSpeed: 14 }, 40, (c) => {
    if (c.speed < 0.2 && c.z > 560 && c.z < 600) {
      stoppedFor += 0.05;
      longest = Math.max(longest, stoppedFor);
    } else stoppedFor = 0;
  });
  assert.ok(longest >= 1.2, `stopped ${longest.toFixed(2)} s at the STOP`);
});

test('tout droit au bout du boulevard, à la porte est (sans repère) : STOP, puis la bretelle et l’autoroute', () => {
  const ap = new AutopilotSystem(rnd);
  let stoppedFor = 0, longest = 0, onHw = 0;
  const { last } = drive(ap, { x: 500, z: 7, heading: Math.PI / 2 }, { cruiseKmh: 40 }, 130, (c) => {
    if (c.speed < 0.2 && c.x > 560 && c.x < 600) {
      stoppedFor += 0.05;
      longest = Math.max(longest, stoppedFor);
    } else stoppedFor = 0;
    if (isOnHighwayCarriageway(c.x, c.z, c.heading)) onHw += 0.05;
  });
  assert.equal(last.disengage, null);
  assert.ok(longest >= 1.2, `full stop at the ring road (${longest.toFixed(2)} s)`);
  assert.ok(onHw > 15, `then on the highway (${onHw.toFixed(1)} s)`);
});

test('activé sur la route d’accès : rejoint l’autoroute ou rentre en ville (sens de la planche)', () => {
  for (const [start, up] of [[{ x: 660, z: 7, heading: Math.PI / 2 }, true], [{ x: 900, z: -7, heading: -Math.PI / 2 }, false]] as const) {
    const ap = new AutopilotSystem(rnd);
    let onHw = 0, inTown = 0, top = 0;
    const { last } = drive(ap, start, { cruiseKmh: 40, boardMaxSpeed: 30 }, 90, (c) => {
      if (isOnHighwayCarriageway(c.x, c.z, c.heading)) onHw += 0.05;
      if (Math.max(Math.abs(c.x), Math.abs(c.z)) < 580) inTown += 0.05;
      if (c.x > 690 && c.x < 860 && Math.abs(c.z) < 13) top = Math.max(top, c.speed * 3.6);
    });
    const label = `(${start.x},${start.z}) ${up ? 'out' : 'in'}`;
    assert.equal(last.disengage, null, label);
    if (up) assert.ok(onHw > 10, `${label}: on the highway (${onHw.toFixed(1)} s)`);
    else assert.ok(inTown > 5, `${label}: back in town (${inTown.toFixed(1)} s)`);
    assert.ok(top > 60 && top < 72, `${label}: 70 km/h along the access road (${top.toFixed(0)})`);
  }
});

test('touche U en ville : par la porte est et la bretelle, insertion, puis continue sur l’autoroute', () => {
  for (const start of [{ x: -7, z: 100, heading: 0 }, { x: 150, z: -187, heading: -Math.PI / 2 }, { x: -367, z: 200, heading: Math.PI }]) {
    const ap = new AutopilotSystem(rnd);
    let req = true, planned: { k: number; dist: number } | null = null, doneAt = -1, t = 0, offAfter = 0, alongAfter = 0, px = 0, pz = 0, top = 0;
    const res = drive(ap, start, { cruiseKmh: 50, get entryRequested() { return req; } } as Partial<AutopilotContext>, 240, (c, out) => {
      t += 0.05;
      if (out.entryPlanned) planned = out.entryPlanned;
      if (out.entryDone && req) {
        req = false;
        doneAt = t;
        assert.ok(isOnHighwayCarriageway(c.x, c.z), `done on the carriageway (${c.x.toFixed(0)}, ${c.z.toFixed(0)})`);
        px = c.x;
        pz = c.z;
      }
      if (doneAt >= 0 && t > doneAt + 1) {
        if (!isOnHighwayCarriageway(c.x, c.z)) offAfter++;
        alongAfter += Math.hypot(c.x - px, c.z - pz);
        top = Math.max(top, c.speed * 3.6);
      }
      if (doneAt >= 0) {
        px = c.x;
        pz = c.z;
      }
    });
    const where = `from (${start.x}, ${start.z})`;
    assert.equal(res.last.disengage, null, where);
    assert.ok(planned, `${where}: ramp chosen`);
    const pl = planned as unknown as { k: number; dist: number };
    assert.ok(pl.dist > 100 && pl.dist < 1500, `${where}: ${pl.dist.toFixed(0)} m to the access road`);
    assert.ok(doneAt > 0, `${where}: reached the highway`);
    assert.equal(offAfter, 0, `${where}: stays on the highway`);
    assert.ok(alongAfter > 400, `${where}: carries on along it (${alongAfter.toFixed(0)} m)`);
    assert.ok(top > 90, `${where}: at highway speed (${top.toFixed(0)} km/h)`);
  }
  // Already on the highway: nothing to do, the request is cleared at once
  const ap = new AutopilotSystem(rnd);
  const s = 2000, f = highwayFrame(s), me = getHighwayPointAtS(s, -8.7);
  const out = ap.update(0.05, ctxAt(me.x, me.z, Math.atan2(-f.t.x, -f.t.z), { entryRequested: true }));
  assert.ok(out.entryDone && out.entryK === null, 'nothing to do on the highway');
});

test('panneau STOP : laisse passer la voiture qui arrive sur la voie prioritaire', () => {
  for (const carStart of [60, 110, 150, 200]) {
    const ap = new AutopilotSystem(rnd);
    // Car on the ring road coming from the east (westbound lane z = 593) at 12 m/s
    let carX = carStart;
    const car = () => ({ x: carX, z: 593, heading: -Math.PI / 2, speed: 12 });
    let closest = Infinity, arrived = false, enteredWithCarNear = false;
    drive(ap, { x: -7, z: 500, heading: 0 }, { destination: { x: 150, z: 607 }, cruiseKmh: 40, boardMaxSpeed: 14, vehicles: () => [car()] }, 70, (c, out) => {
      carX -= 12 / 20;
      closest = Math.min(closest, Math.hypot(carX - c.x, 593 - c.z));
      // Rider entering the junction box while the car is less than 25 m from it
      if (c.z > 588 && c.z < 596 && Math.abs(c.x) < 12 && carX > -14 && carX < 25) enteredWithCarNear = true;
      if (out.arrived) arrived = true;
    });
    assert.ok(!enteredWithCarNear, `pulled out in front of the car (car from x = ${carStart})`);
    assert.ok(closest > 5, `closest approach ${closest.toFixed(1)} m (car from x = ${carStart})`);
    assert.ok(arrived, `arrived (car from x = ${carStart})`);
  }
});

test('panneau STOP : pas d’arrêt sur le boulevard périphérique prioritaire', () => {
  // Ring road z = 600 eastbound (lane z = 607) from x = -300 to x = 250: T-junctions every 60 m, no stop
  const ap = new AutopilotSystem(rnd);
  let minSpeed = Infinity, arrived = false;
  drive(ap, { x: -300, z: 607, heading: Math.PI / 2 }, { destination: { x: 250, z: 607 }, cruiseKmh: 40, boardMaxSpeed: 14 }, 80, (c, out) => {
    if (c.x > -250 && c.x < 200) minSpeed = Math.min(minSpeed, c.speed);
    if (out.arrived) arrived = true;
  });
  assert.ok(minSpeed > 8, `slowest ${minSpeed.toFixed(1)} m/s on the priority road`);
  assert.ok(arrived);
});

test('virages de l’autoroute pris à pleine vitesse (270 et 370 km/h), dans sa voie, même avec une voiture à côté', () => {
  for (const kmh of [270, 370]) {
    const ap = new AutopilotSystem(rnd);
    const s0 = 1500; // 400 m before the corner after the south side (s 1900 → 2450)
    const f = highwayFrame(s0), p = getHighwayPointAtS(s0, 8.7);
    const vCar = kmh / 3.6;
    let cs = s0 - 12;
    const beside = (): NearbyVehicle[] => {
      const a = getHighwayPointAtS(cs, 4.3), b = getHighwayPointAtS(cs + 1, 4.3);
      return [{ x: a.x, z: a.z, heading: Math.atan2(b.x - a.x, b.z - a.z), speed: vCar }];
    };
    let minKmh = Infinity, worst = 0, inCorner = 0;
    // (the Hyperion: 380 km/h, steering of a handling 10 board)
    drive(ap, { x: p.x, z: p.z, heading: Math.atan2(f.t.x, f.t.z), speed: vCar }, { highwayKmh: kmh, boardMaxSpeed: 380 / 3.6, boardSteerRate: 2.7, vehicles: beside }, 14, (c, out) => {
      cs += vCar / 20;
      const h = highwayOffset(c.x, c.z);
      if (h.s > 1900 && h.s < 2450) inCorner++;
      minKmh = Math.min(minKmh, c.speed * 3.6);
      worst = Math.max(worst, Math.abs(h.off - 8.7));
      assert.equal(out.disengage, null);
    });
    assert.ok(inCorner > 60, `${kmh}: through the corner (${inCorner})`);
    assert.ok(minKmh > kmh * 0.98, `${kmh}: no slowing down (${minKmh.toFixed(0)} km/h at the slowest)`);
    assert.ok(worst < 3.5, `${kmh}: in its lane (${worst.toFixed(1)} m off at worst)`);
  }
});

test('changement de voie pour dépasser : la voiture qu’on quitte ne fait plus ralentir, même arrêtée (ville, autoroute)', () => {
  // Town, mid-block (green ahead): stopped behind a stopped car 20 m ahead, Z → pulls out and goes
  {
    const ap = new AutopilotSystem(rnd);
    const car: NearbyVehicle = { x: -7, z: -500, heading: 0, speed: 0 };
    let t = 0, minAfter = Infinity;
    const { st } = drive(ap, { x: -7, z: -520, heading: 0, speed: 0 }, { time: 16, cruiseKmh: 50, vehicles: () => [car], get cityLane() { return t < 1 ? 'outer' : 'inner'; } } as Partial<AutopilotContext>, 8, (c) => {
      t += 0.05;
      if (t > 2) minAfter = Math.min(minAfter, c.speed * 3.6);
    });
    assert.ok(Math.abs(st.x + 2.6) < 0.6 && st.z > -470, `pulled out round it (${st.x.toFixed(1)}, ${st.z.toFixed(0)})`);
    assert.ok(minAfter > 12 && st.speed * 3.6 > 47, `went on (${minAfter.toFixed(0)} km/h at the slowest, ${(st.speed * 3.6).toFixed(0)} at the end)`);
  }
  // Highway, 130 km/h behind a car at 90 km/h: left lane asked → no slowing down behind it
  {
    const ap = new AutopilotSystem(rnd);
    const s0 = HQ + 100, f = highwayFrame(s0), p = getHighwayPointAtS(s0, 8.7);
    let cs = s0 + 60, t = 0, vAsk = 0, minAfter = Infinity;
    const slow = (): NearbyVehicle[] => {
      const a = getHighwayPointAtS(cs, 8.7), b = getHighwayPointAtS(cs + 1, 8.7);
      return [{ x: a.x, z: a.z, heading: Math.atan2(b.x - a.x, b.z - a.z), speed: 25 }];
    };
    let lastOff = 0;
    drive(ap, { x: p.x, z: p.z, heading: Math.atan2(f.t.x, f.t.z), speed: 36 }, { highwayKmh: 130, vehicles: slow, get highwayLane() { return t < 0.5 ? 'right' : 'left'; } } as Partial<AutopilotContext>, 12, (c) => {
      t += 0.05;
      cs += 25 / 20;
      if (t < 0.55) vAsk = c.speed * 3.6;
      else minAfter = Math.min(minAfter, c.speed * 3.6);
      lastOff = highwayOffset(c.x, c.z).off;
    });
    assert.ok(lastOff < 4.5, `in the left lane (offset ${lastOff.toFixed(1)})`);
    assert.ok(minAfter > vAsk - 3, `no slowing down: ${vAsk.toFixed(0)} km/h when asked, ${minAfter.toFixed(0)} at the slowest after`);
  }
});

test('Z / X en ville : passe dans la voie choisie, voies hoverboard comprises (double sens)', () => {
  // Free driving down avenue x = 0 southbound (+z): right of travel is -x
  const ap = new AutopilotSystem(rnd);
  const patch: Partial<AutopilotContext> = { module: 'advanced', cruiseKmh: 30, boardMaxSpeed: 12, cityLane: 'outer' };
  // (a lane change is made where there is room before the next junction, so
  // after a red light and that junction at worst: phases long enough for it)
  const phases: [number, AutopilotContext['cityLane'], number][] = [[25, 'outer', -7], [70, 'inner', -2.6], [115, 'hover', -11.2], [160, 'hoverLeft', 9.95]];
  const seen: Record<string, number[]> = {};
  drive(ap, { x: -7, z: -560, heading: 0 }, patch, 160, (c) => {
    const k = phases.findIndex((p) => c.time < p[0]);
    const ph = phases[k];
    patch.cityLane = ph[1];
    // once the lane change is done (12 s into the phase, and after the first
    // junction it waited for), mid-block only
    const rel = ((c.z % 60) + 60) % 60;
    if (c.time > (k ? phases[k - 1][0] : 0) + 12 && Math.abs(c.x - ph[2]) < 3 && rel > 20 && rel < 40 && c.speed > 1) (seen[ph[1]!] ||= []).push(c.x);
  });
  for (const [, lane, want] of phases) {
    const xs = seen[lane!] || [];
    assert.ok(xs.length > 5, `${lane}: no mid-block samples`);
    const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
    assert.ok(Math.abs(mean - want) < 0.8, `${lane}: x = ${mean.toFixed(2)} instead of ${want}`);
  }
});

test('changement de voie : garde son allure (ville et autoroute), pas de freinage ni d’arrêt', () => {
  // Town, start of a block at 50 km/h (the light ahead green): Z / X to the inner lane
  const ap = new AutopilotSystem(rnd);
  const st = { x: -7, z: 135, heading: 0, speed: 13.9 };
  let minTown = Infinity;
  const dt = 0.05;
  for (let t = 0; t < 4; t += dt) {
    const out = ap.update(dt, ctxAt(st.x, st.z, st.heading, { speed: st.speed, time: 16 + t, cruiseKmh: 50, cityLane: t < 0.3 ? 'outer' : 'inner' }));
    st.speed += Math.max(-4 * dt, Math.min(3 * dt, out.targetKmh / 3.6 - st.speed));
    steerStep(st, out.control.steer, dt);
    st.x += Math.sin(st.heading) * st.speed * dt;
    st.z += Math.cos(st.heading) * st.speed * dt;
    minTown = Math.min(minTown, st.speed * 3.6);
  }
  assert.ok(Math.abs(st.x - -2.6) < 0.8, `in the inner lane (x = ${st.x.toFixed(2)})`);
  assert.ok(minTown > 30, `town: ${minTown.toFixed(0)} km/h at the slowest`);
  // Highway straight at 110 km/h: A / D back and forth
  const s0 = 2500, f = highwayFrame(s0), me = getHighwayPointAtS(s0, 8.7); // (a straight 500 m long)
  const ap2 = new AutopilotSystem(rnd);
  // (once at 110 km/h: to the left lane, 6 s later back to the right one)
  let minHw = Infinity, cruiseAt = -1, t2 = 0, leftMin = Infinity, lastOff = 0;
  const lane = () => (cruiseAt < 0 || t2 - cruiseAt > 6 ? 'right' : 'left');
  drive(ap2, { x: me.x, z: me.z, heading: Math.atan2(f.t.x, f.t.z) }, { highwayKmh: 110, get highwayLane() { return lane(); } } as Partial<AutopilotContext>, 24, (c) => {
    t2 += 0.05;
    if (cruiseAt < 0 && c.speed * 3.6 > 108) cruiseAt = t2;
    if (cruiseAt < 0) return;
    minHw = Math.min(minHw, c.speed * 3.6);
    lastOff = highwayOffset(c.x, c.z).off;
    if (t2 - cruiseAt < 7) leftMin = Math.min(leftMin, lastOff);
  });
  assert.ok(cruiseAt > 0, 'reached 110 km/h');
  assert.ok(leftMin < 4.5, `moved to the left lane (offset ${leftMin.toFixed(1)})`);
  assert.ok(lastOff > 8.5, `and back to the right one (offset ${lastOff.toFixed(1)})`);
  assert.ok(minHw > 100, `highway: ${minHw.toFixed(0)} km/h at the slowest`);
});

test('angles morts : voiture à côté ou juste derrière dans la voie voisine, ou qui arrive vite (pas celles d’en face)', () => {
  // Board at (0, 0) heading +z (south): left = +x
  const at = (vehicles: NearbyVehicle[], speed = 10) => senseBlindSpots({ x: 0, z: 0, heading: 0, vehicles: () => vehicles }, speed);
  const none = at([]);
  assert.deepEqual(none, { left: { near: false, closing: false }, right: { near: false, closing: false } });
  // Beside on the left, 4 m behind on the right
  const b = at([{ x: 4.3, z: 0.5, heading: 0, speed: 10 }, { x: -3.8, z: -4, heading: 0, speed: 11 }]);
  assert.ok(b.left.near && b.right.near);
  // In our own lane behind: not a blind spot; going the other way: neither
  const c = at([{ x: 0.2, z: -5, heading: 0, speed: 12 }, { x: 4.3, z: -3, heading: Math.PI, speed: 12 }]);
  assert.ok(!c.left.near && !c.right.near && !c.left.closing);
  // 40 m behind in the left lane at +15 m/s: closing (there in < 3.5 s); slow one: not
  assert.ok(at([{ x: 4.3, z: -40, heading: 0, speed: 25 }]).left.closing);
  assert.ok(!at([{ x: 4.3, z: -40, heading: 0, speed: 11 }]).left.closing);
});

test('angle mort pendant un changement de voie : retour dans l’ancienne voie, puis reprise une fois libre', () => {
  // Town, outer lane (x = -7) heading +z, at the start of a block (room to
  // move over before the next junction); the rider asks for the inner lane (x = -2.6, on the left)
  const ap = new AutopilotSystem(rnd);
  const st = { x: -7, z: 135, heading: 0, speed: 9 };
  let car: NearbyVehicle | null = null;
  const xs: { t: number; x: number; status: string; bs: number }[] = [];
  const dt = 0.05;
  for (let t = 0; t < 14; t += dt) {
    // 0.6 s after the move starts, a fast rider comes up in the inner lane from behind
    if (t > 0.6 && !car) car = { x: -2.6, z: st.z - 14, heading: 0, speed: 16, rider: true };
    if (car) car = { ...car, z: car.z + car.speed * dt };
    // (time: the light ahead is green all along)
    const c = ctxAt(st.x, st.z, st.heading, { speed: st.speed, time: 16 + t, cruiseKmh: 32, module: 'pro', cityLane: t < 0.3 ? 'outer' : 'inner', vehicles: () => (car ? [car] : []) });
    const out = ap.update(dt, c);
    xs.push({ t, x: st.x, status: out.status, bs: out.blindSpots[0] });
    st.speed += Math.max(-4 * dt, Math.min(3 * dt, out.targetKmh / 3.6 - st.speed));
    steerStep(st, out.control.steer, dt);
    st.x += Math.sin(st.heading) * st.speed * dt;
    st.z += Math.cos(st.heading) * st.speed * dt;
  }
  const held = xs.filter((p) => p.status === 'ap_status_blind_spot');
  assert.ok(held.length > 5, 'held back for the blind spot');
  const passing = xs.filter((p) => p.bs === 2);
  assert.ok(passing.every((p) => p.x < -4.2), `stayed out of the inner lane: min x ${Math.max(...passing.map((p) => p.x)).toFixed(2)}`);
  // Then on into the inner lane once it has gone past
  const end = xs[xs.length - 1];
  assert.ok(Math.abs(end.x - -2.6) < 0.8, `ends in the inner lane (x = ${end.x.toFixed(2)})`);
});

test('Z / X en ville : attend la voiture derrière, puis le trafic d’en face pour la voie hoverboard de gauche', () => {
  // (start of a block: room to move over before the next junction)
  const base = ctxAt(-7, 135, 0, { speed: 8, module: 'advanced', cityLane: 'outer', time: 16 });
  const ap = new AutopilotSystem(rnd);
  ap.update(0.05, base);
  // Car 18 m behind in the inner lane (x = -2.6), catching up
  const behind = { x: -2.6, z: 117, heading: 0, speed: 13 };
  const w = ap.update(0.05, { ...base, cityLane: 'inner', vehicles: () => [behind] });
  assert.ok(['ap_status_lane_wait', 'ap_status_blind_spot'].includes(w.status), w.status);
  const go = ap.update(0.05, { ...base, cityLane: 'inner', vehicles: () => [] });
  assert.ok(!['ap_status_lane_wait', 'ap_status_blind_spot'].includes(go.status), go.status);
  // Crossing to the left-hand hover lane: a car comes the other way 40 m ahead
  const ap2 = new AutopilotSystem(rnd);
  ap2.update(0.05, base);
  const oncoming = { x: 7, z: 175, heading: Math.PI, speed: 12 };
  const o = ap2.update(0.05, { ...base, cityLane: 'hoverLeft', vehicles: () => [oncoming] });
  assert.equal(o.status, 'ap_status_lane_oncoming');
  const o2 = ap2.update(0.05, { ...base, cityLane: 'hoverLeft', vehicles: () => [] });
  assert.notEqual(o2.status, 'ap_status_lane_oncoming');
});

test('modules : Basic, Advanced et Pro vraiment différents (vitesse, voies, radar, portée)', () => {
  const s0 = 2500, f = highwayFrame(s0), me = getHighwayPointAtS(s0, 8.7), hh = Math.atan2(f.t.x, f.t.z);
  const hwTarget = (module: AutopilotContext['module']) => {
    const ap = new AutopilotSystem(rnd);
    const c = ctxAt(me.x, me.z, hh, { module, speed: 40, boardMaxSpeed: 70, highwayKmh: 240 });
    ap.update(0.05, c);
    return ap.update(0.05, c).targetKmh;
  };
  // Over the limits: Basic never, Advanced up to +30 %, Pro up to what the board does
  assert.ok(Math.abs(hwTarget('basic') - 110) < 1, `basic ${hwTarget('basic')}`);
  assert.ok(Math.abs(hwTarget('advanced') - 143) < 1, `advanced ${hwTarget('advanced')}`);
  assert.ok(hwTarget('pro') > 230, `pro ${hwTarget('pro')}`);
  // Lane changes: Basic stays in its lane, Advanced moves over
  const laneX = (module: AutopilotContext['module']) => {
    const ap = new AutopilotSystem(rnd);
    const r = drive(ap, { x: -7, z: 135, heading: 0 }, { module, cruiseKmh: 30, time: 16, cityLane: 'outer' }, 0.1);
    return drive(ap, r.st, { module, cruiseKmh: 30, time: 17, cityLane: 'inner' }, 4).st.x;
  };
  assert.ok(Math.abs(laneX('basic') - -7) < 0.5, `basic stays in its lane (x = ${laneX('basic').toFixed(2)})`);
  assert.ok(Math.abs(laneX('advanced') - -2.6) < 0.8, `advanced moves over (x = ${laneX('advanced').toFixed(2)})`);
  // Radar: Basic shows the front only
  const behind: NearbyVehicle = { x: -7, z: 96, heading: 0, speed: 5 };
  const radar = (module: AutopilotContext['module']) => new AutopilotSystem(rnd).update(0.05, ctxAt(-7, 100, 0, { module, speed: 5, vehicles: () => [behind] })).sensors.rear;
  assert.equal(radar('basic'), null);
  assert.ok(radar('advanced') !== null && radar('pro') !== null, 'all-round radar');
  // How far ahead the front radar sees: 60 m (Basic), 120 m (Advanced), 200 m (Pro)
  const seesAt = (module: AutopilotContext['module'], d: number) => {
    const car: NearbyVehicle = { x: -7, z: 135 + d, heading: 0, speed: 0 };
    return new AutopilotSystem(rnd).update(0.05, ctxAt(-7, 135, 0, { module, speed: 3, time: 16, vehicles: () => [car] })).sensors.front !== null;
  };
  assert.ok(seesAt('basic', 50) && !seesAt('basic', 90), 'basic: ~60 m');
  assert.ok(seesAt('advanced', 110) && !seesAt('advanced', 150), 'advanced: ~120 m');
  assert.ok(seesAt('pro', 190), 'pro: 200 m');
});

test('véhicule derrière : en ligne droite rien, avant un virage (Advanced, Pro) il le laisse passer', () => {
  // Avenue x = 0 southbound (+z, right of travel = -x), next junction z = 180
  // (green); a rider comes up in the hover lane on the right, 10 m behind
  const rider: NearbyVehicle = { x: -11.2, z: 120, heading: 0, speed: 9, rider: true };
  const at = (module: AutopilotContext['module'], queuedTurn: 'right' | null, cars: NearbyVehicle[]) => {
    const ap = new AutopilotSystem(rnd);
    const c = ctxAt(-7, 130, 0, { module, speed: 6, cruiseKmh: 25, time: 16, queuedTurn, vehicles: () => cars });
    ap.update(0.05, c);
    return ap.update(0.05, c);
  };
  // Straight on: it does not worry about what is behind
  const straight = at('pro', null, [rider]);
  assert.notEqual(straight.status, 'ap_status_turn_wait');
  assert.ok(straight.targetKmh > 24, `straight: keeps its speed (${straight.targetKmh.toFixed(0)} km/h)`);
  // Turning right next: waits for it (Advanced, Pro), not Basic
  for (const m of ['advanced', 'pro'] as const) {
    const o = at(m, 'right', [rider]);
    assert.equal(o.status, 'ap_status_turn_wait', m);
    assert.ok(o.targetKmh < 22, `${m}: slows to let it by (${o.targetKmh.toFixed(0)} km/h)`);
  }
  assert.notEqual(at('basic', 'right', [rider]).status, 'ap_status_turn_wait');
  // Nothing behind any more: on into the turn
  assert.notEqual(at('pro', 'right', []).status, 'ap_status_turn_wait');
});

test('obstacle sur le côté : Advanced ralentit, Pro s’en écarte, Basic ne le voit pas', () => {
  // A pole 0.4 m from the board's left side (heading +z: left = +x)
  const pole = (a: { x: number; z: number }, b: { x: number; z: number }) => {
    const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz) || 1;
    return dx / len > 0.9 ? 0.75 : Infinity;
  };
  const run = (module: AutopilotContext['module']) => {
    const ap = new AutopilotSystem(rnd);
    let out = ap.update(0.05, ctxAt(-7, 140, 0, { module, speed: 8, cruiseKmh: 30, time: 16, staticHit: pole }));
    for (let k = 0; k < 20; k++) out = ap.update(0.05, ctxAt(-7, 140, 0, { module, speed: 8, cruiseKmh: 30, time: 16, staticHit: pole }));
    return { out, nudge: (ap as unknown as { sideNudge: number }).sideNudge };
  };
  const adv = run('advanced');
  assert.equal(adv.out.status, 'ap_status_side_obstacle');
  assert.ok(adv.out.targetKmh <= 14.5, `advanced slows (${adv.out.targetKmh.toFixed(0)} km/h)`);
  assert.equal(adv.nudge, 0, 'advanced does not move away');
  const pro = run('pro');
  assert.ok(pro.nudge < -0.4, `pro moves away to the right (${pro.nudge.toFixed(2)} m)`);
  const basic = run('basic');
  assert.notEqual(basic.out.status, 'ap_status_side_obstacle');
  assert.equal(basic.nudge, 0);
});

test('feux en onde verte (ville, 50 km/h) : arrive au feu quand il passe au vert, sans s’arrêter ni freiner à chaque carrefour', () => {
  // The lights of an avenue are a green wave at 42 km/h: at 50 km/h each one
  // was still red on arrival (brake, then pull away again, at every junction)
  const ap = new AutopilotSystem(rnd);
  let ranRed = 0, wasIn = false, stops = 0, wasStopped = false, lo = Infinity, hi = 0, hardBrake = 0, prevV = -1;
  drive(ap, { x: -7, z: -510, heading: 0 }, { cruiseKmh: 50 }, 70, (c) => {
    const inBox = Math.abs(c.x) < 12 && distToRoadAxis(c.z) < 12 && Math.abs(c.z) < 588;
    if (inBox && !wasIn && c.time > 2 && getSignal(0, Math.round(c.z / 60) * 60, 'ns', c.time) === 'red') ranRed++;
    wasIn = inBox;
    // (the first light is red on arrival: stopped there, then off at 50 km/h
    // with green lights ahead until it catches up with the wave)
    if (c.time > 20) {
      const stopped = c.speed < 0.3;
      if (stopped && !wasStopped) stops++;
      wasStopped = stopped;
      if (prevV >= 0 && (prevV - c.speed) / 0.05 > 2.2) hardBrake++;
    }
    if (c.time > 30) {
      lo = Math.min(lo, c.speed * 3.6);
      hi = Math.max(hi, c.speed * 3.6);
    }
    prevV = c.speed;
  });
  assert.equal(ranRed, 0, 'never through a red light');
  assert.equal(stops, 0, 'no stop once on the green wave');
  assert.equal(hardBrake, 0, 'no braking at the junctions');
  assert.ok(hi - lo < 3 && lo > 38, `then a steady speed, the wave's (${lo.toFixed(0)}–${hi.toFixed(0)} km/h)`);
});

test('voiture qui tourne au carrefour : trajectoire prédite le long du virage (pas de freinage pour celle qui part, cède à celle qui coupe la voie)', () => {
  // Light green for us (northbound on x = -7); junction at z = 60
  const t0 = 10;
  const run = (curve: { ax: number; az: number; bx: number; bz: number; cx: number; cz: number }, startAt: number) => {
    const ap = new AutopilotSystem(rnd);
    const st = { x: -7, z: 0, heading: 0, speed: 13.9 };
    const len = Math.hypot(curve.bx - curve.ax, curve.bz - curve.az) + Math.hypot(curve.cx - curve.bx, curve.cz - curve.bz);
    let u = 0, minV = Infinity, closest = Infinity;
    const dt = 0.05;
    for (let t = 0; t < 7; t += dt) {
      // The car starts its turn once we are at startAt (11 m/s, as the traffic moves it)
      let car: NearbyVehicle | null = null;
      if (st.z >= startAt && u < 1.6) {
        const w = Math.min(1, u), q = 1 - w;
        const x = q * q * curve.ax + 2 * q * w * curve.bx + w * w * curve.cx, z = q * q * curve.az + 2 * q * w * curve.bz + w * w * curve.cz;
        const tx = 2 * q * (curve.bx - curve.ax) + 2 * w * (curve.cx - curve.bx), tz = 2 * q * (curve.bz - curve.az) + 2 * w * (curve.cz - curve.bz);
        const ex = curve.cx - curve.bx, ez = curve.cz - curve.bz, el = Math.hypot(ex, ez);
        car = u <= 1
          ? { x, z, heading: Math.atan2(tx, tz), speed: 11, turn: { ...curve, t: u, len } }
          : { x: curve.cx + (ex / el) * (u - 1) * len, z: curve.cz + (ez / el) * (u - 1) * len, heading: Math.atan2(ex, ez), speed: 11 };
        u += (11 * dt) / len;
        closest = Math.min(closest, Math.hypot(car.x - st.x, car.z - st.z));
      }
      const out = ap.update(dt, ctxAt(st.x, st.z, st.heading, { speed: st.speed, time: t0 + t, cruiseKmh: 50 }, car ? [car] : []));
      st.speed += Math.max(-4 * dt, Math.min(3 * dt, out.targetKmh / 3.6 - st.speed));
      steerStep(st, out.control.steer, dt);
      st.x += Math.sin(st.heading) * st.speed * dt;
      st.z += Math.cos(st.heading) * st.speed * dt;
      minV = Math.min(minV, st.speed * 3.6);
    }
    return { minV, closest };
  };
  assert.equal(getSignal(0, 60, 'ns', t0), 'green');
  assert.equal(getSignal(0, 60, 'ns', t0 + 7), 'green');
  // Coming from the right (westbound), turning right into the far lanes: its
  // nose points across our lane as it starts the turn, but it never gets there
  const off = run({ ax: 17, az: 53, bx: 7, bz: 53, cx: 7, cz: 47 }, 25);
  assert.ok(off.minV > 48, `no braking for the car turning off (${off.minV.toFixed(0)} km/h)`);
  // Oncoming, turning left across our lanes: still heading straight on at
  // first (a straight line misses it), the curve crosses our lane: yields
  const across = run({ ax: 2.6, az: 76.2, bx: 2.6, bz: 57.4, cx: -13, cz: 57.4 }, 20);
  assert.ok(across.minV < 30, `slows for the car turning across (${across.minV.toFixed(0)} km/h)`);
  assert.ok(across.closest > 3, `no collision (${across.closest.toFixed(1)} m)`);
});

test('voiture arrêtée devant (ville) : ralentit progressivement jusqu’à l’arrêt derrière elle, sans à-coup', () => {
  // Light green for us at z = 0 (time 0..20 s); a car stopped in our lane at z = 40
  const ap = new AutopilotSystem(rnd);
  const car: NearbyVehicle = { x: -7, z: 40, heading: 0, speed: 0 };
  let maxDecel = 0, prevT = -1, gap = Infinity;
  const { st } = drive(ap, { x: -7, z: -40, heading: 0, speed: 13.9 }, { cruiseKmh: 50, time: 1, vehicles: () => [car] }, 12, (c, out) => {
    const tv = out.targetKmh / 3.6;
    if (prevT >= 0 && c.speed > 1) maxDecel = Math.max(maxDecel, (prevT - tv) / 0.05);
    prevT = tv;
    gap = Math.min(gap, car.z - c.z);
  });
  assert.ok(st.speed < 0.3, `stopped (${(st.speed * 3.6).toFixed(1)} km/h)`);
  assert.ok(gap > 5, `behind it (${gap.toFixed(1)} m)`);
  assert.ok(maxDecel < 3.2, `the speed asked never drops faster than 3.2 m/s² (${maxDecel.toFixed(1)})`);
});

test('changement de voie demandé, voie occupée (autoroute) : reste dans sa voie à pleine vitesse, même quand le trajet est prolongé, puis se rabat une fois libre', () => {
  // Left lane at 120 km/h, a convoy at 90 km/h in the right lane beside and
  // just ahead; D (right lane) asked after 1 s. The path is extended every few
  // seconds meanwhile: that used to take the board into the convoy (hard
  // braking, then stopped between the lanes).
  const s0 = 2500, f = highwayFrame(s0), me = getHighwayPointAtS(s0, 4.3);
  const convoy = [5, 35, 65].map((d) => s0 + d);
  const cars = (): NearbyVehicle[] => convoy.map((s) => {
    const a = getHighwayPointAtS(s, 8.7), b = getHighwayPointAtS(s + 1, 8.7);
    return { x: a.x, z: a.z, heading: Math.atan2(b.x - a.x, b.z - a.z), speed: 25 };
  });
  const ap = new AutopilotSystem(rnd);
  let minKmh = Infinity, intoConvoy = 0, t = 0, lastOff = 4.3;
  drive(ap, { x: me.x, z: me.z, heading: Math.atan2(f.t.x, f.t.z), speed: 33.3 }, { highwayKmh: 120, get highwayLane() { return t < 1 ? 'left' : 'right'; }, vehicles: cars } as Partial<AutopilotContext>, 15, (c) => {
    t += 0.05;
    for (let k = 0; k < convoy.length; k++) convoy[k] += 25 * 0.05;
    minKmh = Math.min(minKmh, c.speed * 3.6);
    const h = highwayOffset(c.x, c.z);
    lastOff = Math.abs(h.off);
    // Over the lane line (offset > 6.6) next to a car of the convoy: into it
    if (lastOff > 5.5 && convoy.some((s) => Math.abs(s - h.s) < 6)) intoConvoy++;
  });
  assert.equal(intoConvoy, 0, 'never moves over next to a car of the convoy');
  assert.ok(minKmh > 112, `keeps its speed while waiting (${minKmh.toFixed(0)} km/h at the slowest)`);
  assert.ok(lastOff > 8.5, `then in the right lane (offset ${lastOff.toFixed(1)})`);
});

console.log(`\n${passed} réussis, ${failures.length} échoués`);
if (failures.length) process.exit(1);

void HW_KM0;
