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
import { RES_HOMES, homeFloorAt, homeToLocal } from '../src/data/residentialLots';
import { inRect, planOf } from '../src/data/homePlan';
import { carveTris } from '../src/game/world/HomeCarve';
import { HOME_DOOR_REACH, HomeSystem } from '../src/game/engine/HomeSystem';
import type { ResidentialBuildResult } from '../src/game/world/ResidentialBuilder';
import { ER_CHARGERS, MT_CHARGERS, RES_CHARGERS } from '../src/data/districtChargers';
import { ALL_CHARGERS, findNearestCharger } from '../src/data/curbChargers';
import { ERABLES, insideErables } from '../src/data/erables';
const ERABLES_X = ERABLES.x, ERABLES_Z = ERABLES.z;
import { erablesParkedCars } from '../src/game/world/ErablesBuilder';
import { MT_PLATEAU, washStationAt } from '../src/data/mountain';
import { NY_SUMMIT_STAND } from '../src/data/newYear';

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

test('maisons : on y entre — pièces dans la maison, meubles hors des passages, sols, garage pour les planches', () => {
  for (const h of RES_HOMES) {
    const p = planOf(h), L = p.living, G = p.garage, D = p.door, I = p.inner, W = (h.w + h.garageW) / 2;
    for (const r of [L, G]) assert.ok(r.x0 > -W - 0.01 && r.x1 < W + 0.01 && r.z0 > -h.d / 2 - 0.01 && r.z1 < h.d / 2 + 0.01, `home ${h.id}: a room outside the house`);
    assert.ok(L.y1 - L.y0 > 2.2 && G.y1 - G.y0 > 2.5, `home ${h.id}: ceilings`);
    assert.ok(D.x1 - D.x0 > 0.9 && p.garageDoor.x1 - p.garageDoor.x0 > 2.5, `home ${h.id}: doors`);
    // (the ways through: the front door, the door into the garage on both sides, the bedrooms' doors, the middle of the garage)
    const keep = [
      { x0: D.x0 + 0.1, x1: D.x1 - 0.1, z0: L.z1 - 1.3, z1: L.z1 }, { x0: L.x0, x1: L.x0 + 0.9, z0: I.z0 + 0.1, z1: I.z1 - 0.1 },
      { x0: G.x1 - 0.9, x1: G.x1, z0: I.z0 + 0.1, z1: I.z1 - 0.1 }, { x0: p.bedX - 1.3, x1: p.bedX - 0.5, z0: p.bedZ - 0.7, z1: p.bedZ + 0.7 },
      { x0: p.bedX + 0.5, x1: p.bedX + 1.3, z0: p.bedZ - 0.7, z1: p.bedZ + 0.7 }, { x0: p.garageDoor.x0 + 0.3, x1: p.garageDoor.x1 - 0.3, z0: G.z0 + 1.5, z1: G.z1 },
    ];
    for (const q of p.pieces) {
      if (!q.solid || q.kind === 'wall') continue;
      assert.ok(inRect(L, (q.x0 + q.x1) / 2, (q.z0 + q.z1) / 2) || inRect(G, (q.x0 + q.x1) / 2, (q.z0 + q.z1) / 2), `home ${h.id}: ${q.kind} outside the rooms`);
      for (const k of keep) assert.ok(!(q.x0 < k.x1 && q.x1 > k.x0 && q.z0 < k.z1 && q.z1 > k.z0), `home ${h.id}: ${q.kind} in a way through`);
    }
    // the walls leave the doors open
    for (const w of p.walls) {
      const mid = (D.x0 + D.x1) / 2;
      assert.ok(!(w.x0 < mid && w.x1 > mid && w.z0 < p.doorZ && w.z1 > L.z1 - 0.1), `home ${h.id}: a wall across the front door`);
    }
    assert.ok(p.rack.length >= 6, `home ${h.id}: ${p.rack.length} places for boards`);
    for (const r of p.rack) assert.ok(inRect(G, r.x, r.z), `home ${h.id}: a board outside the garage`);
  }
  // the floor: the rooms' over the lot, the garage's at the lot
  const h = RES_HOMES.find((x) => x.kind === 'maison')!, p = planOf(h);
  const at = (x: number, z: number) => homeToLocal(h, x, z);
  const lv = at((p.living.x0 + p.living.x1) / 2, (p.living.z0 + p.living.z1) / 2), gr = at((p.garage.x0 + p.garage.x1) / 2, p.garage.z0 + 0.3);
  assert.equal(homeFloorAt(lv.x, lv.z), p.living.y0);
  assert.equal(homeFloorAt(gr.x, gr.z), p.garage.y0);
  const w = resWorld(lv.x, lv.z);
  assert.ok(Math.abs(getGroundHeight(w.x, w.z) - (RES_KERB + p.living.y0)) < 1e-6, 'standing on the living room floor');
  const lawn = at(0, h.d / 2 + 6), lw = resWorld(lawn.x, lawn.z);
  assert.ok(Math.abs(getGroundHeight(lw.x, lw.z) - RES_KERB) < 1e-6, 'the lawn');
});

test('maisons : les ouvertures se découpent dans le modèle (une porte dans un mur)', () => {
  // a wall 4 × 3 (two triangles, z = 0) less a door 1 × 2
  const wall = [0, 0, 0, 4, 0, 0, 4, 3, 0, 0, 0, 0, 4, 3, 0, 0, 3, 0];
  let area = 0, n = 0;
  carveTris(wall, [{ x0: 1, x1: 2, y0: -1, y1: 2, z0: -0.5, z1: 0.5 }], (_s, a, b, c) => {
    n++;
    area += Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2;
  });
  assert.ok(Math.abs(area - 10) < 1e-6, `area ${area}`);
  assert.ok(n >= 4);
  let left = 0;
  carveTris(wall, [{ x0: -1, x1: 5, y0: -1, y1: 4, z0: -1, z1: 1 }], () => left++);
  assert.equal(left, 0);
});

test('maisons : la porte s’ouvre devant qui peut entrer, E ouvre le garage, les autres sont privées', () => {
  const doors = new Map<number, [number, number]>();
  let active: number | null = null, shown = 0;
  const res = {
    setDoors: (id: number, d: number, g: number) => doors.set(id, [d, g]),
    setActive: (id: number | null, b: unknown[]) => { active = id; shown = b.length; },
  } as unknown as ResidentialBuildResult;
  const sys = new HomeSystem(res);
  const world = (h: (typeof RES_HOMES)[number], x: number, z: number) => { const l = homeToLocal(h, x, z); return resWorld(l.x, l.z); };
  const run = (h: (typeof RES_HOMES)[number], x: number, z: number, s = 3) => {
    const w = world(h, x, z);
    for (let t = 0; t < s * 30; t++) sys.update(1 / 30, w.x, w.z, () => [{ id: 1 }, { id: 2 }]);
  };
  const mine = RES_HOMES.find((h) => h.forSale && h.kind === 'bungalow')!, p = planOf(mine);
  sys.owned = mine.id;
  // at the front door: it opens; the boards wait in the garage
  run(mine, (p.door.x0 + p.door.x1) / 2, p.doorZ + 1.2);
  assert.equal(sys.access, 'owner');
  assert.equal(active, mine.id);
  assert.equal(shown, 2);
  assert.ok(doors.get(mine.id)![0] > 0.99, 'front door open');
  // in front of the garage: E opens it, E again shuts it
  run(mine, mine.garageX, mine.garageZ + 2);
  assert.ok(doors.get(mine.id)![0] < 0.01, 'front door shut again');
  assert.equal(sys.prompt, 'garage_open');
  assert.ok(sys.interact());
  run(mine, mine.garageX, mine.garageZ + 2);
  assert.ok(doors.get(mine.id)![1] > 0.99, 'garage open');
  assert.equal(sys.prompt, 'garage_close');
  // inside: under the ceiling
  run(mine, (p.living.x0 + p.living.x1) / 2, (p.living.z0 + p.living.z1) / 2, 0.2);
  assert.equal(sys.ceiling, p.living.y1);
  // someone else's home: shut, private
  const other = RES_HOMES.find((h) => !h.forSale)!, q = planOf(other);
  run(other, (q.door.x0 + q.door.x1) / 2, q.doorZ + HOME_DOOR_REACH - 0.5);
  assert.equal(sys.access, 'locked');
  assert.equal(sys.prompt, 'locked');
  assert.equal(doors.get(other.id)?.[0] ?? 0, 0);
  assert.ok(!sys.interact());
  assert.equal(shown, 0);
  // the home left behind: its doors shut
  assert.deepEqual(doors.get(mine.id), [0, 0]);
  // a home for sale: one visits it
  const sale = RES_HOMES.find((h) => h.forSale && h.id !== mine.id)!, r = planOf(sale);
  run(sale, (r.door.x0 + r.door.x1) / 2, r.doorZ + 1);
  assert.equal(sys.access, 'visit');
  assert.ok(doors.get(sale.id)![0] > 0.99);
});

test('bornes de recharge aux Cèdres, aux Érables et au Mont Givré : sur le trottoir, dégagées, trouvées par l’app', () => {
  assert.ok(RES_CHARGERS.length >= 12, `${RES_CHARGERS.length} in the Cèdres`);
  assert.ok(ER_CHARGERS.length >= 5, `${ER_CHARGERS.length} in Les Érables`);
  assert.ok(MT_CHARGERS.length >= 6, `${MT_CHARGERS.length} on the Mont Givré`);
  const ids = new Set(ALL_CHARGERS.map((c) => c.id));
  assert.equal(ids.size, ALL_CHARGERS.length, 'ids unique');
  const signs = speedSignSpots();
  for (const c of RES_CHARGERS) {
    const lx = c.x - RES.x, lz = c.z - RES.z;
    assert.ok(onResStreet(lx, lz, RES_WALK) && !onResStreet(lx, lz, 0.3), `${c.id} on the pavement`);
    assert.ok(Math.abs(getGroundHeight(c.x, c.z) - RES_KERB) < 1e-6);
    for (const p of signs) assert.ok(Math.hypot(p.x - c.x, p.z - c.z) > 2, `${c.id} against a sign`);
    for (const h of RES_HOMES) assert.ok(!(lx > h.drive.x0 - 2 && lx < h.drive.x1 + 2 && lz > h.drive.z0 - 2 && lz < h.drive.z1 + 2), `${c.id} on a drive`);
  }
  for (const c of ER_CHARGERS) {
    assert.ok(insideErables(c.x, c.z), `${c.id} in Les Érables`);
    for (const car of erablesParkedCars()) assert.ok(!(c.x - ERABLES_X > car.box.x0 - 1 && c.x - ERABLES_X < car.box.x1 + 1 && c.z - ERABLES_Z > car.box.z0 - 1 && c.z - ERABLES_Z < car.box.z1 + 1), `${c.id} on a parked car`);
  }
  for (const c of MT_CHARGERS) {
    assert.ok(!washStationAt(c.x, c.z, 6), `${c.id} in a wash bay`);
    if (c.name === 'Borne du Sommet') {
      assert.ok(Math.hypot(c.x - MT_PLATEAU.x, c.z - MT_PLATEAU.z) < MT_PLATEAU.r - 6, `${c.id} on the plateau`);
      assert.ok(Math.hypot(c.x - NY_SUMMIT_STAND.x, c.z - NY_SUMMIT_STAND.z) > 8, `${c.id} by the stand`);
    }
    assert.ok(getGroundHeight(c.x, c.z) > 5, `${c.id} on the mountain`);
  }
  // the app finds one near: in the district, in Les Érables, at the summit
  const r = resWorld(300, -2500);
  assert.ok(findNearestCharger(r.x, r.z).dist < 900);
  assert.ok(findNearestCharger(MT_PLATEAU.x, MT_PLATEAU.z).dist < 40);
});

console.log(`\n${passed} réussis`);
