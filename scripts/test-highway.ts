// The A1 highway (data/highway.ts, data/outerRails.ts): its line and its
// hills, the cloverleaf, the rest areas, the ground and its two levels at the
// bridge, the rails and fences that close it, the signs, the pieces it is
// built in (npm test).
import { strict as assert } from 'node:assert';
import {
  ACCESS_ROAD, DECK_HEIGHT, ERABLES_GATE, EXIT_ROAD, HW_FENCE, HW_HALF_WIDTH, HW_KM0, HW_LENGTH, HW_LIMIT, IC, OVERPASSES, REST, REST_AREAS, ROADS,
  SLIP_ROADS, TUNNEL_WALL_S, hwFrame, hwHeight, hwPoint, hwProject, insideHighwayArea, landUse, onOuterRoad, outerGroundHeight, restBays, restPoint,
} from '../src/data/highway';
import { CHUNK, CHUNKS, RAIL_RUNS } from '../src/data/outerRails';
import { CITY_FENCE, CITY_HALF, WORLD_BOUNDS, distanceToWorldEdge, getGroundHeight, isInsideWorld, zoneAt } from '../src/data/world';
import { ERABLES, insideErables } from '../src/data/erables';
import { CHARGING_STATIONS } from '../src/data/stations';
import { CollisionWorld } from '../src/game/engine/CollisionSystem';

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

test('aires de repos aux km 5, 10 et 15, des deux côtés : voie d’accès, places marquées, kiosque, bornes', () => {
  assert.deepEqual([...new Set(REST_AREAS.map((r) => r.km))], [5, 10, 15]);
  assert.equal(REST_AREAS.length, 6);
  assert.ok(restBays().length >= 30, `${restBays().length} car bays`);
  for (const r of REST_AREAS) {
    assert.equal(r.s, HW_KM0 + r.km * 1000);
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
    const a = hwPoint(s, 8.7), b = hwPoint(s, 140);
    assert.ok(isInsideWorld(a.x, a.z) && !isInsideWorld(b.x, b.z), `at s ${s}`);
    assert.ok(a.x > WORLD_BOUNDS.minX && a.x < WORLD_BOUNDS.maxX && a.z > WORLD_BOUNDS.minZ && a.z < WORLD_BOUNDS.maxZ);
    assert.ok(distanceToWorldEdge(a.x, a.z) > 5 && distanceToWorldEdge(a.x, a.z) < 90);
  }
  assert.ok(distanceToWorldEdge(0, 0) > 600 && distanceToWorldEdge(CITY_FENCE - 3, 300) < 4);
  // the old ring road is gone: nothing drivable 1300 m west, north or south of the centre
  for (const [x, z] of [[-1300, 0], [0, -1300], [0, 1300], [-1300, 900]]) assert.ok(!onOuterRoad(x, z) && !isInsideWorld(x, z));
});

test('glissières, terre-plein et clôtures : la plate-forme est fermée partout ; on ne sort de la route nulle part', () => {
  const kinds = new Set(RAIL_RUNS.map((r) => r.kind));
  for (const k of ['rail', 'median', 'fence', 'wall']) assert.ok(kinds.has(k as never), k);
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
  for (let s = TUNNEL_WALL_S + 20; s < HW_LENGTH - 5; s += 20) {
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
  // the central barrier: no crossing over (but in the tunnel, to turn round)
  for (let s = 100; s < HW_LENGTH - 200; s += 37) {
    const p = hwPoint(s, 0.2), q = { x: p.x, z: p.z };
    world.resolveCircle(q, 0.45, hwHeight(s) + 0.1, contacts as never);
    assert.ok(Math.hypot(q.x - p.x, q.z - p.z) > 0.2, `median open at s ${s}`);
  }
  const u = hwPoint(34, 0), v = { x: u.x, z: u.z };
  world.resolveCircle(v, 0.45, 0.1, contacts as never);
  assert.ok(Math.hypot(v.x - u.x, v.z - u.z) < 0.01, 'the gap to turn round in the tunnel');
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
