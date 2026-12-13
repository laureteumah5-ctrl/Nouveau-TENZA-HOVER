// The Quartier des Cèdres (data/residential.ts): its size and its hedge, its
// streets and the graph the traffic follows, the ground, what stands along
// the streets, its speed limits and signs (npm test).
import { strict as assert } from 'node:assert';
import {
  RES, RES_BOUNDS, RES_EDGES, RES_GATE_HALF, RES_JUNCTIONS, RES_KERB, RES_LAMPS, RES_PLOT_DEPTH, RES_STREETS, RES_STREET_TREES, RES_WALK,
  insideResidential, onResStreet, resStreetNameAt, resWoodTrees, resWorld, streetRect,
} from '../src/data/residential';
import { NORTH_ROAD, RES_GATE } from '../src/data/highway';
import { distanceToWorldEdge, getGroundHeight, isInsideWorld, zoneAt } from '../src/data/world';
import { speedLimitAt } from '../src/data/speedLimits';
import { speedSignSpots } from '../src/game/world/SpeedSignBuilder';

let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
};

console.log('Quartier des Cèdres');

test('6 × 6 km au bout de la route de l’A1 Nord, fermé par une haie, ouvert à l’entrée seulement', () => {
  const area = ((RES_BOUNDS.x1 - RES_BOUNDS.x0) * (RES_BOUNDS.z1 - RES_BOUNDS.z0)) / 1e6;
  assert.ok(area >= 34 && area <= 42, `${area} km²`);
  const end = NORTH_ROAD.pts[NORTH_ROAD.pts.length - 1];
  assert.ok(Math.hypot(end.x - RES.x, end.z - RES.z) < 0.5, 'the road ends at the gate');
  assert.ok(Math.hypot(RES.x - RES_GATE.x, RES.z - RES_GATE.z) < 0.01);
  const c = resWorld(0, -3000);
  assert.equal(zoneAt(c.x, c.z), 'residential');
  assert.ok(isInsideWorld(c.x, c.z));
  // beyond the hedge (not by the road): out of the world
  for (const [x, z] of [[-3020, -3000], [3020, -3000], [0, -6020], [-1500, 20], [1500, 20]]) {
    const p = resWorld(x, z);
    assert.ok(!isInsideWorld(p.x, p.z), `(${x}, ${z}) inside the world`);
  }
  // near the hedge: close to the edge; at the gate: open
  const h = resWorld(-1500, -3);
  assert.ok(distanceToWorldEdge(h.x, h.z) < 4);
  const g = resWorld(0, -3);
  assert.ok(distanceToWorldEdge(g.x, g.z) > RES_GATE_HALF - 1);
});

test('rues : dans la haie, reliées entre elles depuis l’entrée ; les tronçons suivent les rues', () => {
  for (const st of RES_STREETS) {
    const r = streetRect(st, RES_WALK);
    assert.ok(r.x0 >= RES_BOUNDS.x0 && r.x1 <= RES_BOUNDS.x1 && r.z0 >= RES_BOUNDS.z0 && r.z1 <= RES_BOUNDS.z1 + RES_WALK, `${st.name} beyond the hedge`);
  }
  const seen = new Set(['QG']), todo = ['QG'];
  while (todo.length) {
    const j = todo.pop()!;
    for (const e of RES_EDGES) {
      const o = e.a === j ? e.b : e.b === j ? e.a : null;
      if (o && !seen.has(o)) {
        seen.add(o);
        todo.push(o);
      }
    }
  }
  assert.equal(seen.size, RES_JUNCTIONS.length, 'every junction reached from the gate');
  for (const e of RES_EDGES) {
    const [a, b] = [e.pts[0], e.pts[e.pts.length - 1]];
    for (let t = 0; t <= 1; t += 0.05) {
      const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
      // (the lane on each side of the centre line too)
      for (const o of [-e.lane, 0, e.lane]) {
        const px = x + (a.z === b.z ? 0 : o), pz = z + (a.z === b.z ? o : 0);
        assert.ok(onResStreet(px, pz) || Math.hypot(px, pz + 700) < 11.5, `edge ${e.id} off the road at (${px.toFixed(0)}, ${pz.toFixed(0)})`);
      }
    }
  }
  assert.equal(resStreetNameAt(RES.x, RES.z - 300), 'Boulevard des Cèdres');
});

test('sol : les rues au niveau 0, trottoirs et terrains une bordure plus haut', () => {
  for (const st of RES_STREETS) {
    const m = resWorld((st.a.x + st.b.x) / 2 + (st.a.z === st.b.z ? 37 : 0), (st.a.z + st.b.z) / 2 + (st.a.z === st.b.z ? 0 : 37));
    assert.equal(getGroundHeight(m.x, m.z), 0, st.name);
    const off = st.half + 1;
    const w = resWorld((st.a.x + st.b.x) / 2 + (st.a.z === st.b.z ? 37 : off), (st.a.z + st.b.z) / 2 + (st.a.z === st.b.z ? off : 37));
    assert.equal(getGroundHeight(w.x, w.z), RES_KERB, `${st.name}: pavement`);
  }
  // the gate: level with the road from the A1 Nord
  assert.equal(getGroundHeight(RES.x, RES.z - 1), 0);
});

test('lampadaires sur les trottoirs, arbres et bois hors des rues', () => {
  assert.ok(RES_LAMPS.length > 600, `${RES_LAMPS.length} lamps`);
  for (const l of RES_LAMPS) {
    assert.ok(!onResStreet(l.x, l.z, 0.2) && onResStreet(l.x, l.z, RES_WALK), `lamp at (${l.x}, ${l.z})`);
    // its arm turned to the roadway
    assert.ok(onResStreet(l.x + Math.cos(l.h) * 3, l.z - Math.sin(l.h) * 3), `lamp arm at (${l.x}, ${l.z})`);
  }
  for (const t of RES_STREET_TREES) assert.ok(!onResStreet(t.x, t.z, RES_WALK + 0.5), `tree at (${t.x}, ${t.z})`);
  let n = 0;
  for (let x = RES_BOUNDS.x0; x < RES_BOUNDS.x1; x += 1000) {
    for (const t of resWoodTrees(x, -3500, 1000)) {
      n++;
      assert.ok(!onResStreet(t.x, t.z, RES_WALK + RES_PLOT_DEPTH - 0.5), `wood tree at (${t.x.toFixed(0)}, ${t.z.toFixed(0)})`);
    }
  }
  assert.ok(n > 100, `${n} trees in the woods`);
  // the same trees each time
  assert.deepEqual(resWoodTrees(-1000, -2000, 500), resWoodTrees(-1000, -2000, 500));
});

test('vitesses : 50 km/h sur le boulevard, 40 dans les autres rues ; panneaux sur les trottoirs', () => {
  const b = resWorld(0, -2500), a = resWorld(900, -1800), s = resWorld(-1400, -2500);
  assert.equal(speedLimitAt(b.x, b.z), 50);
  assert.equal(speedLimitAt(a.x, a.z), 40);
  assert.equal(speedLimitAt(s.x, s.z), 40);
  const spots = speedSignSpots().filter((p) => insideResidential(p.x, p.z));
  assert.ok(spots.length >= 15, `${spots.length} signs`);
  for (const p of spots) {
    const lx = p.x - RES.x, lz = p.z - RES.z;
    assert.ok(!onResStreet(lx, lz, 0.3) && onResStreet(lx, lz, RES_WALK), `sign at (${lx.toFixed(1)}, ${lz.toFixed(1)}) not on a pavement`);
    for (const l of RES_LAMPS) assert.ok(Math.hypot(l.x - lx, l.z - lz) > 1.5, `sign at (${lx.toFixed(1)}, ${lz.toFixed(1)}) against a lamp`);
  }
});

console.log(`\n${passed} réussis`);
