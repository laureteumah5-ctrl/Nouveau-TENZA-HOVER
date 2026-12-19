// The A1 highway (data/highway.ts, data/outerRails.ts): its line and its
// hills, the cloverleaf, the rest areas, the ground and its two levels at the
// bridge, the rails and fences that close it, the signs, the pieces it is
// built in (npm test).
import { strict as assert } from 'node:assert';
import {
  ACCESS_ROAD, DECK_HEIGHT, ERABLES_GATE, EXIT_ROAD, HW_FENCE, HW_HALF_WIDTH, HW_KM0, HW_LENGTH, HW_LIMIT, IC, OVERPASSES, REST, REST_AREAS, ROADS,
  SLIP_ROADS, HW_START, MEDIAN_START_S, NORTH_ROAD, RES_GATE, TUNNEL_NORTH_S, TUNNEL_PORTAL_S, UT, UTURNS, UT_BACK, UT_OUT, UT_PATH, hwFenceAt, hwKm, hwFrame, hwHeight, hwPoint, hwProject, insideHighwayArea, landUse, onOuterRoad, outerGroundHeight, restBays, restPoint, roadsAt, utFence,
} from '../src/data/highway';
import { CHUNK, CHUNKS, RAIL_RUNS } from '../src/data/outerRails';
import { CITY_FENCE, CITY_HALF, WORLD_BOUNDS, distanceToWorldEdge, getGroundHeight, isInsideWorld, zoneAt } from '../src/data/world';
import { ERABLES, insideErables } from '../src/data/erables';
import { CHARGING_STATIONS } from '../src/data/stations';
import { CollisionWorld } from '../src/game/engine/CollisionSystem';
import { SIGNS } from '../src/game/world/HighwayBuilder';

let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
};

console.log('Autoroute A1');

test('15 km de la ville aux Érables : courbes douces (rayon ≥ 1000 m), collines légères (pente < 3 %)', () => {
  assert.ok(HW_LENGTH - HW_KM0 >= 15000, `length ${HW_LENGTH - HW_KM0}`);
  assert.equal(HW_LIMIT, 110);
  let maxGrade = 0, maxCurv = 0, top = 0, turns = 0;
  const f = hwFrame(0), g = hwFrame(0);
  for (let s = 5; s <= HW_LENGTH; s += 5) {
    hwFrame(s - 5, f);
    hwFrame(s, g);
    assert.ok(Math.abs(Math.hypot(g.x - f.x, g.z - f.z) - 5) < 0.02, `step at ${s}`);
    maxGrade = Math.max(maxGrade, Math.abs(g.grade));
    const dh = Math.abs(Math.atan2(Math.sin(g.h - f.h), Math.cos(g.h - f.h)));
    maxCurv = Math.max(maxCurv, dh / 5);
    if (dh / 5 > 1 / 3000) turns++;
    top = Math.max(top, g.y);
    assert.ok(g.y >= -0.001, `height ${g.y} at ${s}`);
  }
  assert.ok(maxGrade < 0.03, `steepest slope ${(maxGrade * 100).toFixed(2)} %`);
  assert.ok(maxCurv <= 1 / 990, `tightest bend: radius ${(1 / maxCurv).toFixed(0)} m`);
  assert.ok(turns > 800, 'it does bend');
  assert.ok(top > 8 && top < 25, `highest point ${top.toFixed(1)} m`);
  // flat at the interchange and at the end; ends heading east above the neighbourhood
  assert.equal(hwHeight(HW_KM0), 0);
  assert.equal(hwHeight(HW_LENGTH - 400), 0);
  assert.ok(Math.abs(hwFrame(HW_LENGTH).h - Math.PI / 2) < 1e-6);
  assert.ok(ERABLES_GATE.z > hwPoint(HW_LENGTH, 0).z + 200 && insideErables(ERABLES.x, ERABLES.z));
});

test('projection sur l’axe : exacte sur les voies, des deux côtés', () => {
  for (let s = 100; s < HW_LENGTH; s += 373) for (const off of [-12, -8.7, -4.3, 4.3, 8.7, 13]) {
    const p = hwPoint(s, off), q = hwProject(p.x, p.z)!;
    assert.ok(Math.abs(q.s - s) < 0.3 && Math.abs(q.off - off) < 0.1, `(${s}, ${off}) → (${q.s.toFixed(2)}, ${q.off.toFixed(2)})`);
  }
  assert.equal(hwProject(0, 0), null, 'the city centre is nowhere near');
});

test('échangeur en trèfle : 4 boucles et 4 bretelles directes, chacune d’une route à l’autre, à la bonne hauteur', () => {
  assert.equal(SLIP_ROADS.filter((r) => r.kind === 'loop').length, 4);
  assert.equal(SLIP_ROADS.filter((r) => r.kind === 'direct').length, 4);
  const moves = new Set<string>();
  for (const r of SLIP_ROADS) {
    assert.notEqual(r.from, r.to, r.id);
    assert.equal(r.limit, r.kind === 'loop' ? 50 : 70);
    const a = r.pts[0], b = r.pts[r.pts.length - 1];
    for (const [p, on] of [[a, r.from], [b, r.to]] as const) {
      if (on === 'h') {
        const q = hwProject(p.x, p.z, true)!;
        assert.ok(Math.abs(Math.abs(q.off) - 11.4) < 0.05 && Math.abs(p.y) < 1e-6, `${r.id}: on the highway's hard shoulder`);
      } else assert.ok(Math.abs(Math.abs(p.z - IC.z) - 11.4) < 0.05, `${r.id}: beside the access road`);
    }
    // a right turn all the way (loops: three quarters of a circle), never steeper than 7 %
    let turn = 0;
    for (let i = 1; i + 1 < r.pts.length; i++) {
      const h1 = Math.atan2(r.pts[i].x - r.pts[i - 1].x, r.pts[i].z - r.pts[i - 1].z), h2 = Math.atan2(r.pts[i + 1].x - r.pts[i].x, r.pts[i + 1].z - r.pts[i].z);
      const d = Math.atan2(Math.sin(h2 - h1), Math.cos(h2 - h1));
      // (z points south: turning right makes the heading (atan2(x, z)) decrease)
      assert.ok(d < 0.02, `${r.id}: turns left at ${i}`);
      turn += d;
      const run = Math.hypot(r.pts[i].x - r.pts[i - 1].x, r.pts[i].z - r.pts[i - 1].z);
      assert.ok(Math.abs(r.pts[i].y - r.pts[i - 1].y) / run < 0.075, `${r.id}: slope`);
    }
    assert.ok(Math.abs(Math.abs(turn) - (r.kind === 'loop' ? 1.5 * Math.PI : Math.PI / 2)) < 0.12, `${r.id}: turns ${(turn * 180 / Math.PI).toFixed(0)}°`);
    moves.add(`${r.quadrant}${r.kind}`);
  }
  assert.equal(moves.size, 8);
  // the access road: from the city's gate, over the highway on its bridge, to the roundabout
  assert.ok(Math.abs(ACCESS_ROAD.pts[0].x - (CITY_HALF + 12)) < 0.01 && ACCESS_ROAD.pts[0].y === 0);
  const deck = ACCESS_ROAD.pts.slice(ACCESS_ROAD.deck![0], ACCESS_ROAD.deck![1] + 1);
  assert.ok(deck.every((p) => Math.abs(p.y - DECK_HEIGHT) < 1e-6) && deck[0].x < IC.x - HW_HALF_WIDTH && deck[deck.length - 1].x > IC.x + HW_HALF_WIDTH, 'the deck spans both carriageways');
});

test('le sol : deux niveaux au pont (dessus / dessous), plat en travers de la plate-forme, jamais de marche le long des routes', () => {
  assert.equal(outerGroundHeight(IC.x - 8.7, IC.z, 0.4), 0, 'under the bridge');
  assert.equal(outerGroundHeight(IC.x - 8.7, IC.z, 6.8), DECK_HEIGHT, 'on it');
  assert.equal(getGroundHeight(IC.x - 8.7, IC.z), 0, 'no hint: the highway');
  for (let s = 600; s < HW_LENGTH; s += 487) {
    const y = hwHeight(s);
    for (const off of [-20, -14, -8, 0, 8, 14, 20]) {
      const p = hwPoint(s, off);
      assert.ok(Math.abs(getGroundHeight(p.x, p.z, y) - y) < 0.06, `flat across at s ${s}, ${off}: ${getGroundHeight(p.x, p.z, y)} vs ${y}`);
    }
  }
  for (const r of ROADS) {
    let y = r.pts[0].y;
    for (let i = 0; i < r.pts.length; i++) {
      const p = r.pts[i];
      const g = getGroundHeight(p.x, p.z, y + 0.4);
      assert.ok(Math.abs(g - p.y) < 0.25, `${r.id} #${i}: ground ${g.toFixed(2)} vs road ${p.y.toFixed(2)}`);
      y = g;
    }
  }
});

test('A1 Nord : 20 km de la ville au quartier résidentiel par un vrai tunnel, courbes douces et pentes légères', () => {
  assert.ok(HW_START <= -20000 && HW_START >= -21000, `${HW_START}`);
  assert.ok(TUNNEL_NORTH_S < -200 && TUNNEL_PORTAL_S > 0);
  let prev = hwFrame(HW_START), maxGrade = 0, minR = Infinity;
  for (let s = HW_START + 10; s <= 0; s += 10) {
    const f = hwFrame(s);
    // heading change per metre -> radius
    let dh = f.h - prev.h;
    while (dh > Math.PI) dh -= 2 * Math.PI;
    while (dh < -Math.PI) dh += 2 * Math.PI;
    if (Math.abs(dh) > 1e-9) minR = Math.min(minR, 10 / Math.abs(dh));
    maxGrade = Math.max(maxGrade, Math.abs(hwHeight(s) - hwHeight(s - 10)) / 10);
    prev = f;
  }
  assert.ok(minR >= 1000, `radius ${minR.toFixed(0)}`);
  assert.ok(maxGrade < 0.03, `grade ${(maxGrade * 100).toFixed(2)} %`);
  // flat in the tunnel, the city side unchanged
  for (let s = TUNNEL_NORTH_S; s <= TUNNEL_PORTAL_S; s += 10) assert.ok(Math.abs(hwHeight(s)) < 0.05, `tunnel height at ${s}`);
  // km posts count north from the tunnel
  assert.ok(hwKm(HW_START + 500) <= -20);
  // every point of the A1 Nord platform is inside the world and the highway area
  for (let s = HW_START + 20; s < 0; s += 250) {
    for (const off of [-HW_HALF_WIDTH, 0, HW_HALF_WIDTH]) {
      const p = hwPoint(s, off);
      assert.ok(isInsideWorld(p.x, p.z), `outside the world at ${s}`);
      assert.ok(insideHighwayArea(p.x, p.z), `outside the highway at ${s}, ${off}`);
      const q = hwProject(p.x, p.z, true)!;
      assert.ok(Math.abs(q.s - s) < 0.05 && Math.abs(q.off - off) < 0.05, `projection at ${s}, ${off}`);
    }
  }
});

test('aires de repos aux km 5, 11 et 15 de l’A1 et au km 12 de l’A1 Nord, des deux côtés : voie d’accès, places marquées, kiosque, bornes', () => {
  assert.deepEqual([...new Set(REST_AREAS.filter((r) => !r.north).map((r) => r.km))], [5, 11, 15]);
  assert.deepEqual(REST_AREAS.filter((r) => r.north).map((r) => [r.km, r.side]), [[12, 1], [12, -1]]);
  assert.equal(REST_AREAS.length, 8);
  assert.equal(new Set(CHARGING_STATIONS.map((c) => c.id)).size, CHARGING_STATIONS.length, 'station ids unique');
  assert.ok(restBays().length >= 30, `${restBays().length} car bays`);
  // (announced on their side, clear of the interchanges)
  for (const g of SIGNS.filter((g) => g.title.includes('AIRE DES CÈDRES'))) assert.equal(utFence(g.s, g.side), 0, g.title);
  for (const r of REST_AREAS) {
    // (at its km; the A1's km 11 is 300 m on, past the two U-turns of km 10)
    assert.equal(r.s, HW_KM0 + (r.north ? -1 : 1) * r.km * 1000 + (r.km === 11 ? 300 : 0));
    const st = restPoint(r, 0, REST.stationW);
    assert.ok(CHARGING_STATIONS.some((c) => c.type === 'highway' && Math.hypot(c.x - st.x, c.z - st.z) < 0.2 && c.maxKw === 500), `${r.id}: its charging station`);
    for (const t of [-250, -100, 0, 100, 250]) {
      const lane = REST.roadW, p = restPoint(r, t, Math.abs(t) < 80 ? lane : 12.45 + 0);
      if (Math.abs(t) < 80 || Math.abs(t) > 200) assert.ok(onOuterRoad(p.x, p.z), `${r.id}: its lane at ${t}`);
    }
    const kiosk = restPoint(r, REST.kiosk.t, REST.kiosk.w);
    assert.ok(insideHighwayArea(kiosk.x, kiosk.z) && !onOuterRoad(kiosk.x, kiosk.z), `${r.id}: kiosk on the lawn, inside the fence`);
    const q = hwProject(kiosk.x, kiosk.z)!;
    assert.equal(Math.sign(q.off), r.side);
  }
});

test('le monde : ville, autoroute et Les Érables se tiennent ; rien au-delà des clôtures', () => {
  assert.equal(zoneAt(0, 0), 'city');
  assert.equal(zoneAt(800, 7), 'highway');
  assert.equal(zoneAt(ERABLES.x, ERABLES.z), 'erables');
  for (const [x, z] of [[700, 7], [IC.x, 200], [ERABLES_GATE.x, ERABLES_GATE.z - 60], [ERABLES.x, ERABLES.z]]) assert.ok(isInsideWorld(x, z), `(${x}, ${z})`);
  for (const [x, z] of [[1300, -600], [-900, 0], [0, 900], [3000, -400], [1500, 5000]]) assert.ok(!isInsideWorld(x, z), `(${x}, ${z})`);
  for (let s = 1000; s < HW_LENGTH; s += 911) {
    // (wider round the U-turns of km 10)
    const wide = utFence(s, 1) > 0;
    const a = hwPoint(s, 8.7), b = hwPoint(s, wide ? 160 : 140);
    assert.ok(isInsideWorld(a.x, a.z) && !isInsideWorld(b.x, b.z), `at s ${s}`);
    assert.ok(a.x > WORLD_BOUNDS.minX && a.x < WORLD_BOUNDS.maxX && a.z > WORLD_BOUNDS.minZ && a.z < WORLD_BOUNDS.maxZ);
    assert.ok(distanceToWorldEdge(a.x, a.z) > 5 && distanceToWorldEdge(a.x, a.z) < (wide ? 150 : 90), `edge at s ${s}`);
  }
  assert.ok(distanceToWorldEdge(0, 0) > 600 && distanceToWorldEdge(CITY_FENCE - 3, 300) < 4);
  // the old ring road is gone: nothing drivable 1300 m west, north or south of the centre
  for (const [x, z] of [[-1300, 0], [0, -1300], [0, 1300], [-1300, 900]]) assert.ok(!onOuterRoad(x, z) && !isInsideWorld(x, z));
});

test('glissières, terre-plein et clôtures : la plate-forme est fermée partout ; on ne sort de la route nulle part', () => {
  const kinds = new Set(RAIL_RUNS.map((r) => r.kind));
  for (const k of ['rail', 'median', 'fence']) assert.ok(kinds.has(k as never), k);
  assert.equal(CHUNKS, Math.ceil(HW_LENGTH / CHUNK));
  // the collision world as the game builds it
  const world = new CollisionWorld();
  for (const run of RAIL_RUNS) {
    const h = run.tall ? 60 : 1;
    for (let i = 0; i + 1 < run.pts.length; i++) world.addSegment(run.pts[i].x, run.pts[i].z, run.pts[i + 1].x, run.pts[i + 1].z, 0.3, Math.max(run.pts[i].y, run.pts[i + 1].y) + h, 'rail', run.deck ? Math.min(run.pts[i].y, run.pts[i + 1].y) - 0.7 : undefined);
  }
  // Walking sideways off each carriageway every 20 m: stopped by a rail (or on a slip road / rest lane), and by the fence at the latest
  const contacts: never[] = [];
  let escapes = 0;
  for (let s = HW_START + 5; s < HW_LENGTH - 5; s += 20) {
    for (const side of [1, -1]) {
      const y = hwHeight(s);
      let stopped = false, off = 9;
      for (; off < 130 && !stopped; off += 0.25) {
        const p = hwPoint(s, side * off), q = { x: p.x, z: p.z };
        world.resolveCircle(q, 0.45, y + 0.1, contacts as never);
        if (Math.hypot(q.x - p.x, q.z - p.z) > 0.01) stopped = true;
      }
      if (!stopped) escapes++;
      else {
        const p = hwPoint(s, side * (off - 0.5));
        assert.ok(isInsideWorld(p.x, p.z), `s ${s} side ${side}: stopped at ${off.toFixed(1)} m, outside the world`);
      }
    }
  }
  assert.equal(escapes, 0, 'ways off the highway');
  // the central barrier: no crossing over (but where the carriageways draw together at the ends)
  for (let s = MEDIAN_START_S + 20; s < HW_LENGTH - 200; s += 37) {
    const p = hwPoint(s, 0.2), q = { x: p.x, z: p.z };
    world.resolveCircle(q, 0.45, hwHeight(s) + 0.1, contacts as never);
    assert.ok(Math.hypot(q.x - p.x, q.z - p.z) > 0.2, `median open at s ${s}`);
  }
  // the road on to the residential district: free along its lanes, held by its rails on both sides
  for (let i = 2; i < NORTH_ROAD.pts.length - 2; i += 3) {
    const a = NORTH_ROAD.pts[i - 1], b = NORTH_ROAD.pts[i + 1], p = NORTH_ROAD.pts[i];
    const l = Math.hypot(b.x - a.x, b.z - a.z), rx = -(b.z - a.z) / l, rz = (b.x - a.x) / l;
    for (const lane of [-3, 3]) {
      const q = { x: p.x + rx * lane, z: p.z + rz * lane };
      world.resolveCircle(q, 0.45, 0.1, contacts as never);
      assert.ok(Math.hypot(q.x - p.x - rx * lane, q.z - p.z - rz * lane) < 1e-6, `north road blocked at #${i}`);
    }
    for (const sd of [-1, 1]) {
      let stopped = false;
      for (let off = 4; off < 20 && !stopped; off += 0.25) {
        const q = { x: p.x + rx * sd * off, z: p.z + rz * sd * off }, q0 = { ...q };
        world.resolveCircle(q, 0.45, 0.1, contacts as never);
        if (Math.hypot(q.x - q0.x, q.z - q0.z) > 0.01) stopped = true;
      }
      assert.ok(stopped, `no rail beside the north road at #${i} (${sd})`);
    }
  }
  assert.ok(Math.hypot(NORTH_ROAD.pts.at(-1)!.x - RES_GATE.x, NORTH_ROAD.pts.at(-1)!.z - RES_GATE.z) < 1e-6);
  // under the bridge the parapets of the deck are overhead: the lanes are free; on the deck they hold
  for (const off of [-8.7, -4.3, 4.3, 8.7]) {
    for (let z = -16; z <= 16; z += 0.5) {
      const q = { x: IC.x + off, z: IC.z + z };
      world.resolveCircle(q, 0.45, 0.4, contacts as never);
      assert.ok(Math.abs(q.z - (IC.z + z)) < 1e-6 && Math.abs(q.x - (IC.x + off)) < 1e-6, `blocked under the bridge at ${off}, ${z}`);
    }
  }
  const e = { x: IC.x, z: IC.z + 11.9 };
  world.resolveCircle(e, 0.45, DECK_HEIGHT + 0.1, contacts as never);
  assert.ok(e.z < IC.z + 11.6, 'parapet of the bridge');
});

test('échangeurs du km 10 « Retour ville » (A1 et A1 Nord) : de la chaussée, boucle, pont au-dessus de l’autoroute, sur l’autre chaussée', () => {
  assert.equal(hwKm(UT.s), 10);
  assert.equal(UTURNS.length, 4);
  assert.equal(hwKm(UTURNS[1].s), -10);
  // one each way on each highway, all at km 10: to the city from A (A1) and from B (A1 Nord), then the other way round
  assert.deepEqual(UTURNS.map((u) => [u.id, u.km, u.dir, u.to]), [['UT', 10, 1, 'city'], ['UTN', -10, -1, 'city'], ['UTE', 10, -1, 'erables'], ['UTC', -10, 1, 'cedres']]);
  assert.ok(UTURNS.every((u) => Math.abs(hwKm(u.s) - u.km) < 0.25));
  // (the roads of one stay well clear of every other road but their own two)
  for (const u of UTURNS) {
    for (const r of ROADS) {
      if (r === u.out || r === u.back) continue;
      let gap = Infinity;
      for (const o of [u.out, u.back]) for (let i = 0; i < o.pts.length; i += 2) for (const q of r.pts) gap = Math.min(gap, Math.hypot(o.pts[i].x - q.x, o.pts[i].z - q.z) - o.half - r.half);
      assert.ok(gap > 30, `${u.id} to ${r.id}: ${gap.toFixed(1)} m`);
    }
  }
  // the signs announce each on its own side, never on a slip road
  for (const u of UTURNS) {
    const to = { city: 'RETOUR VILLE', erables: 'RETOUR LES ÉRABLES', cedres: 'RETOUR CÈDRES' }[u.to];
    const mine = SIGNS.filter((g) => g.title.includes(to) && g.side === u.dir && Math.abs(g.s - u.s) < 2500);
    assert.equal(mine.length, 3, `${u.id}: ${mine.length} signs`);
    assert.ok(mine.every((g) => (u.s - g.s) * u.dir > 420), `${u.id}: before its exit`);
  }
  for (const g of SIGNS) {
    const p = hwPoint(g.s, g.side * 14);
    assert.ok(!roadsAt(p.x, p.z, [], 2).some((h) => h.road.kind === 'uturn'), `${g.title} at s ${g.s.toFixed(0)}: on a U-turn's road`);
  }
  for (const u of UTURNS) {
  const d = u.dir;
  const pr = (p: { x: number; z: number }) => hwProject(p.x, p.z, true)!;
  // off carriageway A on its right, going its way; onto B on its right, going its way
  const a = pr(u.out.pts[0]), a1 = pr(u.out.pts[3]), b = pr(u.back.pts.at(-1)!), b1 = pr(u.back.pts.at(-4)!);
  assert.ok(a.off * d > 10.9 && a.off * d < 16 && (a1.s - a.s) * d > 0, `leaves at ${a.off.toFixed(1)}`);
  assert.ok(b.off * d < -10.9 && b.off * d > -16 && (b1.s - b.s) * d > 0, `joins at ${b.off.toFixed(1)}`);
  assert.deepEqual(u.out.pts.at(-1), u.back.pts[0]);
  // the rest area of km 10 moved to km 11: nothing in the way
  for (const r of REST_AREAS) assert.ok(Math.abs(r.s - u.s) > REST.reach + 500, r.id);
  // a comfortable loop and gentle slopes, no step
  let minR = Infinity, maxGrade = 0;
  const P = u.path.pts;
  for (let i = 1; i + 1 < P.length; i++) {
    const p = P[i - 1], q = P[i], r = P[i + 1];
    const ab = Math.hypot(q.x - p.x, q.z - p.z), bc = Math.hypot(r.x - q.x, r.z - q.z), ca = Math.hypot(p.x - r.x, p.z - r.z);
    const cr = Math.abs((q.x - p.x) * (r.z - p.z) - (q.z - p.z) * (r.x - p.x)) / 2;
    if (cr > 1e-6) minR = Math.min(minR, (ab * bc * ca) / (4 * cr));
    if (ab > 0.5) maxGrade = Math.max(maxGrade, Math.abs(q.y - p.y) / ab);
  }
  // (round also where the highway bends: the A1 Nord's sit in a gentle bend)
  assert.ok(minR >= UT.R - 0.5, `${u.id}: radius ${minR.toFixed(1)}`);
  assert.ok(maxGrade < 0.04, `grade ${(maxGrade * 100).toFixed(1)} %`);
  // the bridge: over the slip road and both carriageways, at km 10
  const [d0, d1] = u.back.deck!;
  const ground = hwHeight(u.s), deck = u.back.pts[d0].y;
  assert.ok(Math.abs(deck - ground - UT.lift) < 0.01);
  for (const w of [UT.rampW, 8.7, 4.3, -4.3, -8.7]) {
    const p = hwPoint(u.s, w * d);
    assert.ok(Math.abs(getGroundHeight(p.x, p.z, ground + 0.4) - ground) < 0.06, `under the bridge at ${w}: ${getGroundHeight(p.x, p.z, ground + 0.4)}`);
    assert.ok(Math.abs(getGroundHeight(p.x, p.z, deck + 0.2) - deck) < 0.06, `on the bridge at ${w}`);
  }
  assert.ok(pr(u.back.pts[d0]).off * d >= UT.deck0 - 0.1 && pr(u.back.pts[d1]).off * d <= UT.deck1 + 0.1);
  // the piers stand off the lanes: between A's rail and the slip road, on the central reservation, beyond B's rail
  for (const w of UT.piers) assert.ok((w > 14.5 + 1.2 && w < UT.rampW - UT.half - 1.2) || Math.abs(w) < 0.01 || (w < -14.5 - 1.2 && w > UT.deck1 + 1), `pier at ${w}`);
  // inside the fence all the way, in the world
  for (const p of P) {
    const h = pr(p);
    assert.ok(Math.abs(h.off) + UT.half < hwFenceAt(h.s, h.off >= 0 ? 1 : -1) - 2, `fence at s ${h.s.toFixed(0)}`);
    assert.ok(isInsideWorld(p.x, p.z) && zoneAt(p.x, p.z) === 'highway' && onOuterRoad(p.x, p.z));
  }
  }
});

test('échangeurs du km 10 : glissières des deux côtés tout du long, rien ne bloque la chaussée, dessus ni dessous', () => {
  const world = new CollisionWorld();
  for (const run of RAIL_RUNS) {
    const h = run.tall ? 60 : 1;
    for (let i = 0; i + 1 < run.pts.length; i++) world.addSegment(run.pts[i].x, run.pts[i].z, run.pts[i + 1].x, run.pts[i + 1].z, 0.3, Math.max(run.pts[i].y, run.pts[i + 1].y) + h, 'rail', run.deck ? Math.min(run.pts[i].y, run.pts[i + 1].y) - 0.7 : undefined);
  }
  assert.ok(RAIL_RUNS.some((r) => r.zone === 'ut' && r.deck), 'parapets on the bridge');
  // (each drawn with its own U-turn: every one of the four has its parapets)
  assert.ok(RAIL_RUNS.filter((r) => r.zone === 'ut').every((r) => UTURNS.some((u) => u.id === r.ut)), 'rails of a U-turn');
  for (const u of UTURNS) assert.ok(RAIL_RUNS.some((r) => r.ut === u.id && r.deck), `${u.id}: parapets`);
  const contacts: never[] = [];
  for (const u of UTURNS) {
  const P = u.path.pts;
  let leftOk = 0, rightOk = 0, n = 0;
  for (let i = 2; i + 2 < P.length; i += 3) {
    const p = P[i], q = P[i + 1];
    const l = Math.hypot(q.x - p.x, q.z - p.z) || 1, rx = -(q.z - p.z) / l, rz = (q.x - p.x) / l;
    // riding the slip road: free across its whole width
    for (const o of [-2.6, 0, 2.6]) {
      const c = { x: p.x + rx * o, z: p.z + rz * o };
      world.resolveCircle(c, 0.45, p.y + 0.1, contacts as never);
      assert.ok(Math.hypot(c.x - p.x - rx * o, c.z - p.z - rz * o) < 0.01, `blocked on the slip road at #${i} (${o})`);
    }
    // sideways: a rail before the edge on the outer side, and on the inner side once off the carriageway
    const h = hwProject(p.x, p.z, true)!;
    n++;
    for (const sd of [1, -1]) {
      let stopped = false;
      for (let o = 0; o < UT.half + 2.5 && !stopped; o += 0.2) {
        const c = { x: p.x + rx * sd * o, z: p.z + rz * sd * o };
        world.resolveCircle(c, 0.45, p.y + 0.1, contacts as never);
        if (Math.hypot(c.x - p.x - rx * sd * o, c.z - p.z - rz * sd * o) > 0.01) stopped = true;
      }
      if (stopped) (sd > 0 ? rightOk++ : leftOk++);
      else assert.ok(sd < 0 && Math.abs(h.off) < 20 && p.y - hwHeight(h.s) < 0.1, `no rail on the ${sd > 0 ? 'right' : 'left'} at #${i}, ${h.off.toFixed(1)} m from the axis`);
    }
  }
  assert.equal(rightOk, n);
  assert.ok(leftOk > n * 0.6, `${leftOk} / ${n}`);
  // the highway under the bridge: its four lanes free at road level
  for (const w of [8.7, 4.3, -4.3, -8.7, UT.rampW - 2, UT.rampW + 2]) {
    for (let ds = -8; ds <= 8; ds += 0.5) {
      const p = hwPoint(u.s + ds, w * u.dir), c = { x: p.x, z: p.z };
      world.resolveCircle(c, 0.45, hwHeight(u.s) + 0.4, contacts as never);
      assert.ok(Math.hypot(c.x - p.x, c.z - p.z) < 1e-6, `blocked under the U-turn's bridge ${u.id} at ${w}, ${ds}`);
    }
  }
  }
});

test('ponts routiers, sortie vers Les Érables, paysage', () => {
  assert.ok(OVERPASSES.length >= 1 && OVERPASSES.every((o) => o.clearance >= 5 && o.s > HW_KM0 + 1000 && o.s < HW_LENGTH - 1000));
  // the way down: a curve to the right from east to south, to the arch
  const a = EXIT_ROAD.pts[0], b = EXIT_ROAD.pts[EXIT_ROAD.pts.length - 1];
  assert.ok(Math.hypot(a.x - hwPoint(HW_LENGTH, 0).x, a.z - hwPoint(HW_LENGTH, 0).z) < 0.01);
  assert.deepEqual([b.x, b.z], [ERABLES_GATE.x, ERABLES_GATE.z]);
  assert.ok(EXIT_ROAD.pts.every((p) => onOuterRoad(p.x, p.z) && isInsideWorld(p.x, p.z)));
  const uses = new Set<string>();
  for (let i = 0; i < 4000; i++) uses.add(landUse(1500 + (i * 37) % 7000, 2000 + (i * 91) % 9000));
  for (const k of ['forest', 'meadow', 'wheat']) assert.ok(uses.has(k), k);
  assert.ok(HW_FENCE > HW_HALF_WIDTH);
});

console.log(`\n${passed} tests passed`);
