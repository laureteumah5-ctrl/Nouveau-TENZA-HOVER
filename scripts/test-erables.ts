// Les Érables: the plots, the houses' geometry (every house is checked: closed
// pieces, faces turned outwards, nothing degenerate, the roof over the walls,
// doors and windows on the walls), the streets, the places.
import { strict as assert } from 'node:assert';
import { HOUSES, PLACES, FACING_DIR, garageRect, houseBoxes, houseAt, inBuilding, SETBACK, erablesTrees } from '../src/data/erablesLots';
import { ERABLES, ER_BOUNDS, ER_EDGES, ER_JUNCTIONS, ER_WALK, STREETS, onStreet } from '../src/data/erables';
import { BANDSTAND, POND_BEDS, POND_BENCHES, POND_LANTERNS, POND_PATH, POND_TABLES, POND_TREES, POND_WAYS, shoreAt } from '../src/data/pondPark';
import { pondDepth } from '../src/data/waters';
import { ErablesLife } from '../src/game/engine/ErablesLife';
import { houseShape, houseToLocal, roofOf, windowsOf, type TriSet } from '../src/game/world/HouseModel';

let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
};

console.log('Les Érables');

test('the pond is a park: a path all round the water, ways in from the streets, benches, lanterns, trees; nothing in the way', () => {
  const water = (x: number, z: number) => pondDepth(x + ERABLES.x, z + ERABLES.z) > 0;
  const onWay = (x: number, z: number, m: number) => POND_WAYS.some((w) => x > w.x0 - m && x < w.x1 + m && z > w.z0 - m && z < w.z1 + m);
  const ringGap = (x: number, z: number) => Math.min(...ring.map((p) => Math.hypot(p.x - x, p.z - z)));
  const ring = Array.from({ length: 360 }, (_, i) => shoreAt((i / 180) * Math.PI, POND_PATH.off));
  for (const p of ring) {
    assert.ok(!onStreet(p.x, p.z, ER_WALK), 'the path is off the streets');
    for (let a = 0; a < 8; a++) assert.ok(!water(p.x + Math.cos(a * 0.785) * (POND_PATH.half + 0.3), p.z + Math.sin(a * 0.785) * (POND_PATH.half + 0.3)), `the path is dry at ${p.x.toFixed(1)}, ${p.z.toFixed(1)}`);
  }
  // each way in goes from the path to a pavement (the last one to the bandstand)
  const [N, So, E, W] = POND_WAYS;
  for (const [x, z] of [[240, N.z0], [240, So.z1], [E.x1, 44]]) assert.ok(onStreet(x, z, ER_WALK + 0.3) && !onStreet(x, z), `a way in reaches the pavement at ${x}, ${z}`);
  for (const [x, z] of [[240, N.z1], [240, So.z0], [E.x0, 44], [W.x1, 44]]) assert.ok(ringGap(x, z) < 0.2, 'and the path round the water');
  // the furniture: on the grass, off the water, the paths and the streets, apart from each other
  const things = [
    ...POND_BENCHES.map((p) => ({ ...p, r: 0.5, who: 'bench' })), ...POND_LANTERNS.map((p) => ({ ...p, r: 0.2, who: 'lantern' })), ...POND_TABLES.map((p) => ({ ...p, r: 1, who: 'table' })),
    ...POND_BEDS.map((p) => ({ ...p, who: 'bed' })), ...POND_TREES.map((p) => ({ ...p, r: 0.4, who: 'tree' })),
  ];
  for (const p of things) {
    assert.ok(!water(p.x, p.z) && !onStreet(p.x, p.z, ER_WALK) && !onWay(p.x, p.z, p.r), `${p.who} at ${p.x.toFixed(1)}, ${p.z.toFixed(1)}`);
    assert.ok(ringGap(p.x, p.z) > POND_PATH.half + p.r - 0.05, `${p.who} on the path round the water at ${p.x.toFixed(1)}, ${p.z.toFixed(1)} (${ringGap(p.x, p.z).toFixed(2)} m)`);
    for (const q of things) if (q !== p) assert.ok(Math.hypot(p.x - q.x, p.z - q.z) > p.r + q.r + 0.3, `${p.who} and ${q.who} together at ${p.x.toFixed(1)}, ${p.z.toFixed(1)}`);
    assert.ok(Math.hypot(p.x - BANDSTAND.x, p.z - BANDSTAND.z) > BANDSTAND.r + p.r, `${p.who} in the bandstand`);
  }
  for (const b of POND_BENCHES) assert.ok(water(b.x + Math.sin(b.h) * 9, b.z + Math.cos(b.h) * 9), 'every bench looks at the water');
  for (const t of erablesTrees()) assert.ok(!onWay(t.x, t.z, 0.4) && !water(t.x, t.z), 'no tree on a path of the park');
  // one can walk in from the street, all round and out again: strollers do, without ever leaving the path
  const life = new ErablesLife();
  const px = ERABLES.x + 240, pz = ERABLES.z + 20, seen = new Map<number, number>();
  for (let i = 0; i < 4000; i++) {
    life.update(0.1, i * 0.1, px, pz, 0);
    for (const p of life.people) {
      const x = p.x - ERABLES.x, z = p.z - ERABLES.z;
      if (p.role === 'walker' && Math.hypot(x - 240, z - 44) < 24) seen.set(p.id, Math.max(seen.get(p.id) ?? 0, ringGap(x, z)));
    }
  }
  assert.ok(seen.size >= 4 && [...seen.values()].every((d) => d < 0.4), `strollers on the path: ${JSON.stringify([...seen.values()])}`);
});

test('the neighbourhood enlarged: 80 to 90 houses (59 + the east quarter), each with a number on a street of the neighbourhood', () => {
  assert.ok(HOUSES.length >= 80 && HOUSES.length <= 90, `houses: ${HOUSES.length}`);
  assert.ok(HOUSES.filter((h) => h.x > 300).length >= 20, 'houses in the east quarter');
  const ids = new Set(STREETS.map((s) => s.id));
  const seen = new Set<string>();
  for (const h of HOUSES) {
    assert.ok(ids.has(h.street), `street of house ${h.id}`);
    const key = `${h.street}#${h.number}`;
    assert.ok(!seen.has(key), `two houses at ${key}`);
    seen.add(key);
  }
});

test('varied houses: one or two storeys, red / grey / brown roofs, several wall colours, garages, porches, chimneys', () => {
  assert.ok(HOUSES.some((h) => h.storeys === 1) && HOUSES.some((h) => h.storeys === 2));
  assert.ok(new Set(HOUSES.map((h) => h.wall)).size >= 6);
  assert.ok(new Set(HOUSES.map((h) => h.roofColor)).size >= 6);
  assert.ok(HOUSES.some((h) => h.roof === 'gable') && HOUSES.some((h) => h.roof === 'hip'));
  for (const k of ['porch', 'chimney', 'fence', 'hedge', 'flowers', 'swing', 'pool', 'lit'] as const) {
    const n = HOUSES.filter((h) => h[k]).length;
    assert.ok(n > 0 && n < HOUSES.length, `${k}: ${n}`);
  }
});

test('plots do not overlap, hold their house and garage, and stay off the streets and inside the hedge', () => {
  for (const h of HOUSES) {
    const L = h.lot;
    assert.ok(L.x0 >= ER_BOUNDS.x0 && L.x1 <= ER_BOUNDS.x1 && L.z0 >= ER_BOUNDS.z0 && L.z1 <= ER_BOUNDS.z1, `plot ${h.id} inside the hedge`);
    for (const b of houseBoxes(h)) assert.ok(b.x0 >= L.x0 && b.x1 <= L.x1 && b.z0 >= L.z0 && b.z1 <= L.z1, `house ${h.id} on its plot`);
    for (let x = L.x0 + 0.5; x < L.x1; x += 1) for (let z = L.z0 + 0.5; z < L.z1; z += 1) assert.ok(!onStreet(x, z, ER_WALK - 0.6), `plot ${h.id} on a street at ${x}, ${z}`);
    for (const o of HOUSES) if (o.id > h.id) assert.ok(!(L.x0 < o.lot.x1 - 0.01 && L.x1 > o.lot.x0 + 0.01 && L.z0 < o.lot.z1 - 0.01 && L.z1 > o.lot.z0 + 0.01), `plots ${h.id} and ${o.id}`);
    assert.equal(houseAt(h.x, h.z), h);
    assert.ok(inBuilding(h.x, h.z));
  }
});

test('every house faces its street, its front garden deep enough', () => {
  for (const h of HOUSES) {
    const f = FACING_DIR[h.facing];
    // from the front door towards the street: the pavement within the front garden's depth, the roadway just beyond
    let d = h.d / 2;
    while (d < 40 && !onStreet(h.x + f.x * d, h.z + f.z * d, ER_WALK)) d += 0.25;
    assert.ok(d - h.d / 2 >= SETBACK - 0.3 && d - h.d / 2 <= SETBACK + 1.3, `house ${h.id} (${h.street}): front garden ${(d - h.d / 2).toFixed(2)} m`);
    const g = garageRect(h);
    const gd = Math.min(Math.abs(g.x0 - h.x), Math.abs(g.x1 - h.x), Math.abs(g.z0 - h.z), Math.abs(g.z1 - h.z));
    assert.ok(gd <= Math.max(h.w, h.d) / 2 + 0.01, `garage of ${h.id} against the house`);
  }
});

/** Each closed piece: every edge shared by exactly two triangles that run it opposite ways, a positive volume. */
function checkClosed(set: TriSet, who: string) {
  const key = (i: number) => `${Math.round(set.pos[i] * 1000)},${Math.round(set.pos[i + 1] * 1000)},${Math.round(set.pos[i + 2] * 1000)}`;
  for (const s of set.solids) {
    const edges = new Map<string, number>();
    let vol = 0;
    for (let t = s.from; t < s.from + s.count; t++) {
      const i = t * 9, p = set.pos;
      const ax = p[i], ay = p[i + 1], az = p[i + 2], bx = p[i + 3], by = p[i + 4], bz = p[i + 5], cx = p[i + 6], cy = p[i + 7], cz = p[i + 8];
      const nx = (by - ay) * (cz - az) - (bz - az) * (cy - ay), ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az), nz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      assert.ok(Math.hypot(nx, ny, nz) > 1e-6, `${who}: flat triangle in "${s.name}"`);
      vol += (ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx)) / 6;
      const k = [key(i), key(i + 3), key(i + 6)];
      for (let e = 0; e < 3; e++) {
        const a = k[e], b = k[(e + 1) % 3];
        edges.set(`${a}>${b}`, (edges.get(`${a}>${b}`) ?? 0) + 1);
      }
    }
    for (const [e, n] of edges) {
      const [a, b] = e.split('>');
      assert.equal(n, 1, `${who}: edge used ${n} times one way in "${s.name}"`);
      assert.equal(edges.get(`${b}>${a}`), 1, `${who}: open edge in "${s.name}" (${e})`);
    }
    assert.ok(vol > 1e-5, `${who}: "${s.name}" inside out (volume ${vol})`);
  }
}

test('geometry of all the houses: closed pieces, faces outwards, no flat triangle (near and far versions)', () => {
  let tris = 0;
  for (const h of HOUSES) {
    for (const detail of [true, false]) {
      const m = houseShape(h, detail);
      for (const set of [m.body, m.glass, m.lit]) {
        assert.equal(set.pos.length % 9, 0);
        assert.equal(set.pos.length, set.col.length);
        assert.ok(set.pos.every((v) => Number.isFinite(v)), `house ${h.id}: numbers`);
        assert.equal(set.solids.reduce((a, s) => a + s.count, 0), set.pos.length / 9, `house ${h.id}: every triangle belongs to a piece`);
        checkClosed(set, `house ${h.id}${detail ? '' : ' (far)'}`);
      }
      if (detail) tris += (m.body.pos.length + m.glass.pos.length + m.lit.pos.length) / 9;
      else assert.ok(m.body.pos.length / 9 <= 70, `far version of ${h.id}: ${m.body.pos.length / 9} triangles`);
    }
  }
  assert.ok(tris / HOUSES.length < 900, `triangles a house: ${(tris / HOUSES.length).toFixed(0)}`);
});

test('roofs cover the walls and overhang them, chimneys come out above the ridge, nothing below the ground', () => {
  for (const h of HOUSES) {
    const R = roofOf(h), m = houseShape(h, true).body;
    assert.ok(R.rise >= 1.8 && R.rise <= 3.2, `house ${h.id}: roof rise ${R.rise}`);
    const roof = m.solids.find((s) => s.name === 'roof')!;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, maxY = -Infinity, minY = Infinity;
    for (let i = roof.from * 9; i < (roof.from + roof.count) * 9; i += 3) {
      minX = Math.min(minX, m.pos[i]); maxX = Math.max(maxX, m.pos[i]);
      minY = Math.min(minY, m.pos[i + 1]); maxY = Math.max(maxY, m.pos[i + 1]);
      minZ = Math.min(minZ, m.pos[i + 2]); maxZ = Math.max(maxZ, m.pos[i + 2]);
    }
    assert.ok(minX <= -h.w / 2 - 0.3 && maxX >= h.w / 2 + 0.3 && minZ <= -h.d / 2 - 0.3 && maxZ >= h.d / 2 + 0.3, `house ${h.id}: roof overhang`);
    assert.ok(Math.abs(maxY - R.ridge) < 1e-6 && minY >= R.wallTop - 0.2, `house ${h.id}: roof height`);
    // (the eaves come down no lower than the top of the upstairs windows)
    for (const o of windowsOf(h).front) assert.ok(o.y + o.h + 0.1 < R.wallTop, `house ${h.id}: window under the eaves`);
    if (h.chimney) {
      const cap = m.solids.find((s) => s.name === 'chimney cap')!;
      assert.ok(m.pos[cap.from * 9 + 1] > R.ridge, `house ${h.id}: chimney`);
    }
    for (let i = 1; i < m.pos.length; i += 3) assert.ok(m.pos[i] >= 0, `house ${h.id}: below the ground`);
  }
});

test('doors and windows sit on the walls (proud of them, never in the same plane) and inside them', () => {
  for (const h of HOUSES) {
    const m = houseShape(h, true);
    for (const set of [m.body, m.glass, m.lit]) {
      for (const s of set.solids) {
        if (!/window|door|sill|glazing/.test(s.name) || s.name.startsWith('garage')) continue;
        let out = -Infinity;
        for (let i = s.from * 9; i < (s.from + s.count) * 9; i += 3) {
          const x = set.pos[i], y = set.pos[i + 1], z = set.pos[i + 2];
          out = Math.max(out, Math.abs(x) - h.w / 2, Math.abs(z) - h.d / 2);
          assert.ok(y > 0.25 && y < roofOf(h).wallTop, `house ${h.id}: "${s.name}" at height ${y}`);
          assert.ok(Math.abs(x) <= h.w / 2 + 0.2 && Math.abs(z) <= h.d / 2 + 0.2, `house ${h.id}: "${s.name}" off the wall`);
        }
        assert.ok(out >= 0.035, `house ${h.id}: "${s.name}" not proud of the wall (${out})`);
      }
    }
  }
});

test('a house turned to face its street stands where its collision boxes are', () => {
  for (const h of HOUSES) {
    const [body, garage] = houseBoxes(h);
    const m = houseShape(h, false).body;
    for (const s of m.solids) {
      if (s.name !== 'walls' && s.name !== 'garage') continue;
      const b = s.name === 'walls' ? body : garage;
      for (let i = s.from * 9; i < (s.from + s.count) * 9; i += 3) {
        const [x, , z] = houseToLocal(h, m.pos[i], m.pos[i + 1], m.pos[i + 2]);
        assert.ok(x >= b.x0 - 1e-6 && x <= b.x1 + 1e-6 && z >= b.z0 - 1e-6 && z <= b.z1 + 1e-6, `house ${h.id}: ${s.name} outside its box`);
      }
    }
    // the front door looks at the street
    const f = FACING_DIR[h.facing];
    const [dx, , dz] = houseToLocal(h, 0, 1, h.d / 2 + 1);
    assert.ok((dx - h.x) * f.x + (dz - h.z) * f.z > h.d / 2, `house ${h.id}: door towards the street`);
  }
});

test('places: a school, a church, a café, a grocery, a park, a market square, a sports field; none on a street or a plot', () => {
  for (const k of ['school', 'church', 'cafe', 'grocery', 'park', 'square', 'field']) assert.ok(PLACES.some((p) => p.kind === k), k);
  for (const p of PLACES) {
    const a = p.area;
    assert.ok(a.x0 >= ER_BOUNDS.x0 && a.x1 <= ER_BOUNDS.x1 && a.z0 >= ER_BOUNDS.z0 && a.z1 <= ER_BOUNDS.z1, `${p.id} inside the hedge`);
    for (let x = a.x0 + 0.5; x < a.x1; x += 1.5) for (let z = a.z0 + 0.5; z < a.z1; z += 1.5) {
      // (the park's corner is cut by the central roundabout)
      if (Math.hypot(x, z) < 20) continue;
      assert.ok(!onStreet(x, z), `${p.id} on a roadway at ${x}, ${z}`);
      assert.equal(houseAt(x, z), null, `${p.id} on a plot at ${x}, ${z}`);
    }
    if (p.building) assert.ok(p.building.x0 >= a.x0 && p.building.x1 <= a.x1 && p.building.z0 >= a.z0 && p.building.z1 <= a.z1, `${p.id}: building in its grounds`);
  }
});

test('streets: a grid, a main avenue, cul-de-sacs, a loop, a central roundabout; every junction joined', () => {
  assert.ok(STREETS.filter((s) => s.bulb).length >= 3);
  assert.ok(STREETS.some((s) => s.main));
  assert.ok(ER_JUNCTIONS.some((j) => j.kind === 'roundabout'));
  assert.ok(ER_EDGES.some((e) => e.street === 'mesanges'));
  for (const j of ER_JUNCTIONS) assert.ok(ER_EDGES.some((e) => e.a === j.id || e.b === j.id), `junction ${j.id}`);
  for (const e of ER_EDGES) for (const p of e.pts) assert.ok(onStreet(p.x, p.z, 0.5) || Math.hypot(p.x, p.z) < 10, `edge ${e.id} off its street at ${p.x}, ${p.z}`);
});

console.log(`\n${passed} tests passed`);
