// The Quartier des Cèdres (data/residential.ts): its size and its hedge, its
// streets and the graph the traffic follows, the ground, what stands along
// the streets, its speed limits and signs (npm test).
import { strict as assert } from 'node:assert';
import {
  RES, RES_BOUNDS, RES_EDGES, RES_GATE_HALF, RES_JUNCTIONS, RES_KERB, RES_LAMPS, RES_PLOT_DEPTH, RES_STREETS, RES_STREET_TREES, RES_WALK, RES_WASH_HALF,
  insideResidential, onResStation, onResStore, onResWash, onResStreet, resStreetNameAt, resWoodTrees, resWorld, streetRect,
} from '../src/data/residential';
import { NORTH_ROAD, RES_GATE } from '../src/data/highway';
import { distanceToWorldEdge, getGroundHeight, isInsideWorld, zoneAt } from '../src/data/world';
import { speedLimitAt } from '../src/data/speedLimits';
import { speedSignSpots } from '../src/game/world/SpeedSignBuilder';
import { HOME_AREA, LOT_W, RES_HOMES, RES_TREES, homeAt, homeFloorAt, homeToLocal, localToHome } from '../src/data/residentialLots';
import { ADDRESS_PANEL, CX, CY, FRONT_OUT, HOME_PLAN, HOUSE_D, HOUSE_TOP, HOUSE_W, STEP_UP, Z_ET, Z_GAR, Z_R0, Z_RDC, Z_S0, inRect, planCeiling, planFloor, planOf } from '../src/data/homePlan';
import { houseTris, type HouseTris } from '../src/game/world/ModernHouse';
import { HOME_DOOR_REACH, HOME_RACK_REACH, HOME_VISIT_SECONDS, HomeSystem, homeAccess } from '../src/game/engine/HomeSystem';
import { youtubeEmbedUrl, youtubeSearchUrl, youtubeVideo } from '../src/systems/youtube';
import { applyQuad, homeTvScreen, rectToQuad, TV_PLAYER_H, TV_PLAYER_W, type Corners } from '../src/game/homeTvScreen';
import { ART_COUNT, artUv } from '../src/game/world/houseArt';
import type { ResidentialBuildResult } from '../src/game/world/ResidentialBuilder';
import { ER_CHARGERS, MT_CHARGERS, RES_CHARGERS } from '../src/data/districtChargers';
import { ALL_CHARGERS, HOME_CHARGER, findNearestCharger, getChargerById } from '../src/data/curbChargers';
import { ERABLES, insideErables } from '../src/data/erables';
import { ATLAS_ROWS, ATLAS_W, DIGIT_W, PLAQUE, nameRect, numberGlyphs, plaqueGlyphs } from '../src/game/world/addressPlaque';
const ERABLES_X = ERABLES.x, ERABLES_Z = ERABLES.z;
import { erablesParkedCars } from '../src/game/world/ErablesBuilder';
import { MT_PLATEAU, washStationAt } from '../src/data/mountain';
import {
  CITY_WASH_BAY_W, CITY_WASH_ROOF, RES_WASH_SITES, RES_WASH_STATIONS, SELF_WASH_MIDDLES, SELF_WASH_STATIONS, cityWashPosts, cityWashers,
} from '../src/data/cityWash';
import { LANDMARKS } from '../src/data/stations';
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

test('maisons : toutes bâties sur la Maison moderne du modèle, cadre de couleur, prix et surface', () => {
  const accents = new Set(RES_HOMES.map((h) => h.accent));
  assert.ok(accents.has('rouge') && accents.size >= 3, `accents ${[...accents]}`);
  for (const h of RES_HOMES) {
    assert.equal(h.kind, 'moderne');
    assert.equal(planOf(h), HOME_PLAN);
    assert.equal(h.area, HOME_AREA);
    assert.ok(Math.abs(h.w + h.garageW - HOUSE_W) < 1e-6 && Math.abs(h.d - HOUSE_D) < 1e-6, `home ${h.id}: size`);
    assert.ok(h.price >= 200_000 && h.price % 5000 === 0, `home ${h.id}: ${h.price} $`);
  }
  // the parts: every layer drawn, the shapes sound
  const p = HOME_PLAN;
  for (const l of ['outer', 'shell', 'furn', 'far', 'both'] as const) assert.ok(p.parts.some((q) => q.layer === l), `layer ${l}`);
  const far = houseTris(['far', 'both']), near = houseTris(['outer', 'both']), shell = houseTris(['shell']), furn = houseTris(['furn']);
  const n = (t: HouseTris) => (t.body.pos.length + t.frame.pos.length + t.glass.pos.length + t.lamp.pos.length + t.glow.pos.length) / 9;
  assert.ok(n(far) < 1500 && n(near) > 3 * n(far), `far ${n(far)}, near ${n(near)} triangles`);
  assert.ok(near.frame.pos.length && near.glass.pos.length && near.lamp.pos.length && shell.glow.pos.length && furn.body.pos.length);
  for (const t of [far, near, shell, furn]) for (const v of [...t.body.pos, ...t.frame.pos, ...t.glass.pos]) assert.ok(Number.isFinite(v));
  // (every point within the lot: the garden's olive trees included)
  for (const t of [near, shell, furn]) for (let i = 0; i < t.body.pos.length; i += 3) {
    assert.ok(Math.abs(t.body.pos[i]) < LOT_W / 2 && t.body.pos[i + 1] > -0.2 && t.body.pos[i + 1] <= HOUSE_TOP + 1e-6, 'a point off the lot');
  }
});

test('maisons : on y entre à pied — rue → séjour, escalier → étage, chambre, salle de bain ; en planche dans le garage', () => {
  const p = HOME_PLAN;
  /** A walk along points of the model (X, Y): blocked nowhere, never a step too high; where it ends (height). */
  const walk = (name: string, pts: [number, number][], r: number, y0?: number) => {
    let y = y0;
    for (let i = 0; i + 1 < pts.length; i++) {
      const [a, b] = [pts[i], pts[i + 1]], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.05);
      for (let k = 0; k <= n; k++) {
        const X = a[0] + ((b[0] - a[0]) * k) / n, Y = a[1] + ((b[1] - a[1]) * k) / n, x = X - CX, z = CY - Y;
        const f = planFloor(p, x, z, y) ?? 0;
        assert.ok(y === undefined || f <= y + STEP_UP, `${name}: a step at (${X.toFixed(2)}, ${Y.toFixed(2)})`);
        y = f;
        // (as CollisionSystem: what stands above the feet and starts below the head)
        const by = y + 0.05;
        const hit = p.colliders.find((c) => !(c.y1 <= by || (c.base !== undefined && c.base > by + 1.9)) && Math.hypot(Math.max(c.x0 - x, 0, x - c.x1), Math.max(c.z0 - z, 0, z - c.z1)) < r);
        assert.ok(!hit, `${name}: blocked at (${X.toFixed(2)}, ${Y.toFixed(2)}) by ${hit?.tag} ${JSON.stringify(hit)}`);
      }
    }
    return y!;
  };
  assert.equal(walk('front', [[6, -3], [6, -0.3], [6, 1.0], [8.0, 1.6], [9.6, 1.6], [9.9, 2.4]], 0.35), Z_RDC);
  // (the stairs along the mezzanine's edge: one goes round to their foot, by the side window, and up)
  assert.equal(walk('stairs', [[9.9, 2.4], [11.0, 5.0], [14.7, 5.0], [14.7, 6.0], [9.5, 6.0], [9.0, 7.5], [12, 8]], 0.35), Z_ET);
  // (and from the kitchen to the living room, under their high end)
  assert.equal(walk('under the stairs', [[9.9, 7.0], [10.3, 4.9]], 0.35), Z_RDC);
  walk('bedroom', [[9.5, 6.0], [8.0, 7.0], [5.7, 7.0], [5.7, 5.83], [4.6, 5.83], [4.16, 5.2], [4.16, 3.8], [3, 3]], 0.35, Z_ET);
  walk('bath', [[5.7, 7.0], [5.7, 8.4], [3, 8.5]], 0.35, Z_ET);
  walk('office', [[6.5, 7.0], [6.8, 5.0], [6.8, 3.5]], 0.35, Z_ET);
  assert.equal(walk('garage', [[2.8, -3], [2.8, 0], [2.8, 3.5]], 0.55), Z_GAR);
  walk('garage-house', [[2.8, 3.5], [3.6, 6.0], [3.7, 6.5], [4.2, 6.8], [4.2, 7.7], [4.4, 9.05], [5.7, 9.05], [5.7, 8.0], [8.0, 7.95], [9.2, 6.5], [9.6, 2.0], [8.0, 1.6], [6, 1.0]], 0.35);
  // the upper floor's walls do not stop one downstairs, nor the ground floor's upstairs
  assert.equal(planFloor(p, 12 - CX, CY - 8, 0.4), Z_RDC);
  assert.equal(planFloor(p, 12 - CX, CY - 8, Z_ET), Z_ET);
  assert.equal(planFloor(p, 12 - CX, CY - 3, Z_ET), Z_RDC, 'the living room is open to the roof');
  assert.ok(Math.abs(planFloor(p, 12.01 - CX, CY - 6.0, 2)! - (Z_RDC + Z_ET) / 2) < 0.1, 'halfway up the stairs');
  // the stairwell: open to the roof over the stairs, not a floor upstairs; the mezzanine behind it
  assert.equal(planCeiling(p, 12 - CX, CY - 6.0, Z_RDC), Z_R0);
  assert.notEqual(planFloor(p, 11 - CX, CY - 6.0, Z_ET), Z_ET);
  assert.equal(planFloor(p, 11 - CX, CY - 7.0, Z_ET), Z_ET);
  // ceilings: the garage's, under the upper floor, the living room's full height, upstairs
  assert.equal(planCeiling(p, 2.8 - CX, CY - 3, Z_GAR), p.garage.y1);
  assert.equal(planCeiling(p, 6 - CX, CY - 3, Z_RDC), Z_S0);
  assert.equal(planCeiling(p, 12 - CX, CY - 3, Z_RDC), Z_R0);
  assert.equal(planCeiling(p, 6 - CX, CY - 3, Z_ET), Z_R0);
  assert.equal(planCeiling(p, 6 - CX, CY + 3, Z_RDC), null);
  // the boards' rack in the garage
  assert.ok(p.rack.length >= 6, `${p.rack.length} places for boards`);
  for (const r of p.rack) assert.ok(inRect(p.garage, r.x, r.z), 'a board outside the garage');
  // in the world: on the living room's floor, upstairs, the lawn
  const h = RES_HOMES[0], at = (X: number, Y: number) => {
    const l = homeToLocal(h, X - CX, CY - Y);
    return resWorld(l.x, l.z);
  };
  const lv = at(10, 3), up = at(12, 8), lw = at(8, -8);
  assert.ok(Math.abs(getGroundHeight(lv.x, lv.z) - (RES_KERB + Z_RDC)) < 1e-6, 'standing on the living room floor');
  assert.ok(Math.abs(getGroundHeight(up.x, up.z, RES_KERB + Z_ET) - (RES_KERB + Z_ET)) < 1e-6, 'standing upstairs');
  assert.ok(Math.abs(getGroundHeight(up.x, up.z, RES_KERB + Z_RDC) - (RES_KERB + Z_RDC)) < 1e-6, 'under the mezzanine');
  assert.ok(Math.abs(getGroundHeight(lw.x, lw.z) - RES_KERB) < 1e-6, 'the lawn');
  assert.equal(homeFloorAt(lv.x - RES.x, lv.z - RES.z), Z_RDC);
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
    for (let t = 0; t < s * 30; t++) sys.update(1 / 30, w.x, RES_KERB + (homeFloorAt(w.x - RES.x, w.z - RES.z) ?? 0), w.z, () => [{ id: 1 }, { id: 2 }]);
  };
  const mine = RES_HOMES.find((h) => h.forSale)!, p = planOf(mine);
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
  // inside: under the ceiling (the hall's, the living room's full height)
  run(mine, 6 - CX, CY - 3, 0.2);
  assert.equal(sys.ceiling, Z_S0);
  run(mine, 12 - CX, CY - 3, 0.2);
  assert.equal(sys.ceiling, Z_R0);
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

test('garage : les planches du joueur sur le râtelier, E (ou un clic) en prend une', () => {
  let shown: number[] = [];
  const res = {
    setDoors: () => undefined,
    setActive: (_id: number | null, b: { id: number }[]) => { shown = b.map((x) => x.id); },
  } as unknown as ResidentialBuildResult;
  const sys = new HomeSystem(res);
  const mine = RES_HOMES.find((h) => h.forSale)!, p = planOf(mine);
  sys.owned = mine.id;
  const owned = [3, 5, 8];
  const at = (x: number, z: number, parked?: number) => {
    const l = homeToLocal(mine, x, z), w = resWorld(l.x, l.z);
    sys.update(1 / 30, w.x, RES_KERB + (homeFloorAt(l.x, l.z) ?? 0), w.z, () => owned.map((id) => ({ id })), parked);
  };
  // the rack shows the boards owned (not the one ridden), in its slots' order
  const s1 = p.rack[1], n1 = { x: Math.sin(s1.face), z: Math.cos(s1.face) };
  at(s1.x + n1.x * 0.6, s1.z + n1.z * 0.6, 8);
  assert.deepEqual(shown, owned);
  assert.equal(sys.prompt, 'board_take');
  assert.equal(sys.rackBoard?.id, 5);
  // on the board: no taking; one's own board nearer than the rack: E steps on it
  at(s1.x + n1.x * 0.6, s1.z + n1.z * 0.6);
  assert.notEqual(sys.prompt, 'board_take');
  at(s1.x + n1.x * 0.6, s1.z + n1.z * 0.6, 0.4);
  assert.equal(sys.prompt, null);
  // the charging point on the garage's wall: for the owner, on the board in front of it or on foot beside it
  const c = p.charger;
  assert.ok(inRect(p.garage, c.x, c.z), 'the charging point outside the garage');
  assert.ok(p.rack.every((r) => Math.hypot(r.x - c.x, r.z - c.z) > 0.7), 'a board of the rack before the charging point');
  assert.ok(!p.colliders.some((k) => k.tag === 'prop' && inRect(k, c.x - 0.1, c.z)), 'a piece of furniture before the charging point');
  at(c.x - 1.4, c.z);
  assert.ok(sys.atCharger && sys.chargerNow, 'on the board before it');
  at(c.x - 0.8, c.z, 1.2);
  assert.ok(sys.atCharger && sys.chargerNow, 'on foot beside it');
  at(c.x - 1.2, c.z, 0.3);
  assert.ok(sys.atCharger && !sys.chargerNow, 'one’s own board is nearer: E gets on it');
  sys.owned = null;
  at(c.x - 1.4, c.z);
  assert.ok(!sys.atCharger && !sys.chargerNow, 'not in a home that is not mine');
  sys.owned = mine.id;
  assert.equal(getChargerById(HOME_CHARGER.id), HOME_CHARGER);
  assert.ok(!ALL_CHARGERS.includes(HOME_CHARGER), 'not on the map: it is private');
  // far from the rack, in the garage: the garage's E
  at((p.garage.x0 + p.garage.x1) / 2 + 0.8, p.garage.z1 - 0.8, 8);
  const pr = sys.prompt as string | null;
  assert.ok(pr === 'garage_open' || pr === 'garage_close', String(pr));
  // on the board in the garage: E steps off (no prompt of the home)
  at((p.garage.x0 + p.garage.x1) / 2 + 0.8, p.garage.z1 - 0.8);
  assert.equal(sys.prompt, null);
  // each board taken is put down before its slot: in the garage, on its floor, clear of the furniture, within reach
  for (const id of owned) {
    const spot = sys.takeBoard(id)!;
    assert.ok(spot && spot.id === id);
    const h = localToHome(mine, spot.x - RES.x, spot.z - RES.z);
    assert.ok(inRect(p.garage, h.x, h.z), `board ${id} in the garage`);
    assert.ok(Math.abs(getGroundHeight(spot.x, spot.z) - (RES_KERB + Z_GAR)) < 1e-6, `board ${id} on the garage floor`);
    for (const c of p.colliders) {
      if ((c.base ?? c.y0) > Z_GAR + 1) continue;
      assert.ok(!(h.x > c.x0 - 0.3 && h.x < c.x1 + 0.3 && h.z > c.z0 - 0.3 && h.z < c.z1 + 0.3), `board ${id} clear of ${JSON.stringify(c)}`);
    }
    const slot = p.rack[spot.slot];
    assert.ok(Math.hypot(h.x - slot.x, h.z - slot.z) > HOME_RACK_REACH - 0.3, 'out from the rack');
  }
  assert.equal(sys.takeBoard(99), null, 'not on the rack');
  // 5 taken (1 ridden till now): 1 takes its slot, the others stay where they are
  const l0 = homeToLocal(mine, s1.x + n1.x * 0.6, s1.z + n1.z * 0.6), w0 = resWorld(l0.x, l0.z);
  sys.update(1 / 30, w0.x, RES_KERB, w0.z, () => [3, 8, 1].map((id) => ({ id })), 8);
  assert.deepEqual(shown, [3, 1, 8]);
  assert.equal(sys.rackBoard?.id, 1);
  // someone else's home: nothing to take
  const other = RES_HOMES.find((h) => !h.forSale)!;
  const l = homeToLocal(other, p.rack[0].x, p.rack[0].z), w = resWorld(l.x, l.z);
  sys.update(1 / 30, w.x, RES_KERB, w.z, () => owned.map((id) => ({ id })), 8);
  assert.deepEqual(shown, []);
  assert.equal(sys.takeBoard(3), null);
});

test('maisons : visite de 2 min 30 puis raccompagné dehors ; chez soi, E allume la télé (YouTube) ; des tableaux aux murs', () => {
  const doors = new Map<number, number>();
  const res = { setDoors: (id: number, d: number) => doors.set(id, d), setActive: () => undefined } as unknown as ResidentialBuildResult;
  const sys = new HomeSystem(res);
  const sale = RES_HOMES.find((h) => h.forSale)!, p = planOf(sale), doorX = (p.door.x0 + p.door.x1) / 2;
  const step = (x: number, z: number, s: number, parked?: number, up = 0) => {
    const l = homeToLocal(sale, x, z), w = resWorld(l.x, l.z);
    for (let t = 0; t < Math.round(s * 10); t++) sys.update(0.1, w.x, RES_KERB + (homeFloorAt(l.x, l.z) ?? 0) + up, w.z, () => [], parked);
  };
  // on its lot, before the door: the visit is not counted yet
  step(doorX, p.doorZ + 1.5, 5, 3);
  assert.equal(sys.access, 'visit');
  assert.equal(sys.visitLeft, null);
  assert.ok(doors.get(sale.id)! > 0.99, 'its door opens for the visitor');
  // inside: 2:30 from the first step in
  step(12 - CX, CY - 3, 1, 3);
  assert.ok(Math.abs(sys.visitLeft! - (HOME_VISIT_SECONDS - 1)) < 0.15, String(sys.visitLeft));
  step(12 - CX, CY - 3, HOME_VISIT_SECONDS - 1.5, 3);
  assert.ok(sys.visitLeft! > 0 && sys.visitLeft! < 1, String(sys.visitLeft));
  assert.equal(sys.showOut, false);
  step(12 - CX, CY - 3, 1, 3);
  assert.equal(sys.showOut, true, 'over: shown out');
  assert.equal(sys.visitLeft, null);
  // (the engine has moved the rider out) the door stays shut; E says why
  sys.showOut = false;
  step(doorX, p.doorZ + 1.5, 2, 3);
  assert.equal(sys.prompt, 'visit_over');
  assert.ok(doors.get(sale.id)! < 0.01, 'shut');
  step(12 - CX, CY - 3, 1, 3);
  assert.equal(sys.visitLeft, null, 'no second visit without leaving');
  // the lot left, back again: a new visit
  sys.update(0.1, RES.x, RES_KERB, RES.z, () => []);
  assert.equal(sys.home, null);
  step(doorX, p.doorZ + 1.5, 1, 3);
  assert.notEqual(sys.prompt, 'visit_over');
  step(12 - CX, CY - 3, 1, 3);
  assert.ok(sys.visitLeft! > HOME_VISIT_SECONDS - 2);
  // the TV: a visitor cannot switch it on; at home, on foot before it, E does
  const tvAt: [number, number] = [p.tv.x - 2.5, p.tv.z];
  step(...tvAt, 0.2, 3);
  assert.notEqual(sys.prompt, 'tv');
  sys.owned = sale.id;
  step(...tvAt, 0.2, 3);
  assert.equal(sys.prompt, 'tv');
  assert.equal(sys.visitLeft, null, 'at home: no time limit');
  step(...tvAt, 0.2);
  assert.notEqual(sys.prompt, 'tv', 'not on the board');
  step(...tvAt, 0.2, 3, Z_ET - Z_RDC);
  assert.notEqual(sys.prompt, 'tv', 'not from upstairs');
  step(p.tv.x + 0.5, p.tv.z, 0.2, 3);
  assert.notEqual(sys.prompt, 'tv', 'not from behind it');
  // the TV faces the sofa, in the living room, on the ground floor
  assert.ok(inRect(p.living, p.tv.x, p.tv.z) && p.tv.y > Z_RDC + 0.6 && p.tv.y < Z_RDC + 1.6);
  // the paintings: the 8 works, each flat on a wall inside, at eye level, none overlapping another on the same wall
  const ps = p.paintings;
  assert.ok(ps.length >= ART_COUNT);
  assert.deepEqual([...new Set(ps.map((a) => a.art))].sort(), [...Array(ART_COUNT).keys()]);
  for (const a of ps) {
    assert.equal(Math.hypot(a.nx, a.nz), 1);
    const fx = a.x + a.nx * 0.2, fz = a.z + a.nz * 0.2;
    assert.ok([p.living, p.garage, p.upper].some((r) => inRect(r, fx, fz)), `in front of ${JSON.stringify(a)}: in the house`);
    assert.ok(planFloor(p, fx, fz, a.y) !== null, `a floor before ${JSON.stringify(a)}`);
    const floor = planFloor(p, fx, fz, a.y)!;
    assert.ok(a.y - floor > 1.1 && a.y - floor < 2.4, `eye level: ${a.y - floor}`);
    assert.ok(a.w > 0.3 && a.h > 0.3 && a.w < 2.5);
    const [u0, v0, u1, v1] = artUv(a.art, a.w, a.h);
    assert.ok(u0 >= 0 && u1 <= 1 && v0 >= 0 && v1 <= 1 && u1 > u0 && v1 > v0);
    assert.ok(Math.abs((u1 - u0) * 4 / ((v1 - v0) * 2) - a.w / a.h) < 0.05, 'not stretched');
  }
  // YouTube links (the ids here are made up: only their form counts)
  const ID = 'A1b2C3d4E5f';
  assert.deepEqual(youtubeVideo(`https://www.youtube.com/watch?v=${ID}`), { id: ID, start: 0 });
  assert.deepEqual(youtubeVideo(`youtu.be/${ID}?t=42`), { id: ID, start: 42 });
  assert.deepEqual(youtubeVideo(`https://m.youtube.com/shorts/${ID}`), { id: ID, start: 0 });
  assert.deepEqual(youtubeVideo(`https://www.youtube.com/embed/${ID}?start=10`), { id: ID, start: 10 });
  assert.deepEqual(youtubeVideo(`https://music.youtube.com/watch?v=${ID}&t=1h2m3s`), { id: ID, start: 3723 });
  assert.deepEqual(youtubeVideo(`https://www.youtube.com/live/${ID}`), { id: ID, start: 0 });
  assert.deepEqual(youtubeVideo(`  ${ID}  `), { id: ID, start: 0 });
  for (const bad of ['', 'bonjour', `https://example.com/watch?v=${ID}`, 'https://www.youtube.com/watch?v=court', 'https://www.youtube.com/@chaine', 'javascript:alert(1)']) assert.equal(youtubeVideo(bad), null, bad);
  const embed = youtubeEmbedUrl({ id: ID, start: 42 });
  assert.ok(embed.startsWith(`https://www.youtube-nocookie.com/embed/${ID}?`) && embed.includes('autoplay=1') && embed.includes('start=42'), embed);
  assert.equal(youtubeSearchUrl(' lo-fi & chill '), 'https://www.youtube.com/results?search_query=lo-fi%20%26%20chill');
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

test('stations de lavage du quartier : 4 sites de 3 pistes sur des coins libres, rien dessus, chaque piste se lave et s’atteint depuis l’avenue', () => {
  assert.equal(RES_WASH_SITES.length, 4);
  assert.equal(RES_WASH_STATIONS.length, 12);
  assert.equal(new Set(SELF_WASH_STATIONS.map((w) => w.id)).size, SELF_WASH_STATIONS.length, 'ids unique');
  assert.equal(SELF_WASH_MIDDLES.length, 8);
  const things = [
    ...RES_LAMPS.map((p) => ({ ...p, r: 0.14 })), ...RES_TREES.map((p) => ({ x: p.x, z: p.z, r: 0.3 })),
    ...[...RES_CHARGERS, ...speedSignSpots()].map((p) => ({ x: p.x - RES.x, z: p.z - RES.z, r: 0.3 })),
  ];
  for (const site of RES_WASH_SITES) {
    const c = { x: site.x - RES.x, z: site.z - RES.z }, H = RES_WASH_HALF;
    assert.ok(insideResidential(site.x, site.z, -H), `${site.name} in the district`);
    for (let dx = -H; dx <= H; dx++) for (let dz = -H; dz <= H; dz++) {
      const x = c.x + dx, z = c.z + dz;
      assert.ok(!onResStreet(x, z, RES_WALK), `${site.name} on a street (${dx}, ${dz})`);
      assert.ok(!homeAt(x, z) && !onResStore(x, z, 2) && !onResStation(x, z, 2), `${site.name} on a lot (${dx}, ${dz})`);
    }
    assert.equal(things.filter((p) => onResWash(p.x, p.z) && Math.hypot(p.x - c.x, p.z - c.z) < 30).length, 0, `${site.name}: something on it`);
    // the avenue just in front (its pavement against the apron)
    assert.ok(onResStreet(c.x, c.z + H + 0.5, RES_WALK) && /^Avenue/.test(resStreetNameAt(site.x, site.z + H + 4) ?? ''), `${site.name}: on its avenue`);
    // each bay: washes there, a clear way in from the middle of the avenue
    const obstacles = [
      ...cityWashPosts(site).map((p) => ({ ...p, r: 0.2 })), ...cityWashers(site).map((p) => ({ ...p, r: 0.5 })),
      ...things.map((p) => ({ x: p.x + RES.x, z: p.z + RES.z, r: p.r })),
    ];
    const bays = RES_WASH_STATIONS.filter((w) => w.name === site.name);
    assert.equal(bays.length, 3);
    for (const w of bays) {
      assert.equal(washStationAt(w.x, w.z)?.id, w.id, `${w.id}: washes there`);
      assert.ok(Math.abs(getGroundHeight(w.x, w.z) - w.y) < 1e-6, `${w.id}: on the ground`);
      assert.ok(Math.abs(w.x - site.x) + CITY_WASH_BAY_W / 2 < CITY_WASH_ROOF.halfW, `${w.id}: under the canopy`);
      for (let z = w.z; z < site.z + 24; z += 0.5) {
        for (const o of obstacles) assert.ok(Math.hypot(o.x - w.x, o.z - z) > o.r + 0.6, `${w.id}: clear way in (z ${(z - site.z).toFixed(1)})`);
      }
    }
    assert.ok(LANDMARKS.some((l) => l.name === site.name), `${site.name}: in the GPS`);
  }
});

test('adresses : le numéro et la rue écrits sur la façade de chaque maison, le numéro sur la boîte aux lettres', () => {
  const streets = [...new Set(RES_HOMES.map((h) => h.streetName))];
  // (every street has its row in the atlas)
  assert.ok(streets.length <= ATLAS_ROWS, `${streets.length} streets, ${ATLAS_ROWS} rows`);
  // the plaque on the wooden panel, in front of the wall, under the porch's depth
  assert.ok(ADDRESS_PANEL.z > HOUSE_D / 2 && ADDRESS_PANEL.z < HOUSE_D / 2 + FRONT_OUT);
  assert.ok(Math.abs(ADDRESS_PANEL.x - (13.815 - CX)) < 1e-9 && PLAQUE.w <= 2.0);
  const inside = (v: number, lo: number, hi: number) => v >= lo - 1e-9 && v <= hi + 1e-9;
  for (const h of RES_HOMES) {
    assert.ok(h.address.startsWith(`${h.number}, `), h.address);
    // (a name's width as drawn: about 0.6 of the font's size a letter)
    const name = nameRect(streets.indexOf(h.streetName), h.streetName.length * 30);
    const gl = plaqueGlyphs(h.number, name), digits = String(h.number);
    assert.equal(gl.length, digits.length + 1);
    gl.forEach((g, i) => {
      assert.ok(inside(g.x0, -PLAQUE.w / 2 + PLAQUE.margin, PLAQUE.w / 2 - PLAQUE.margin) && inside(g.x1, -PLAQUE.w / 2 + PLAQUE.margin, PLAQUE.w / 2 - PLAQUE.margin), `${h.address}: glyph ${i} off the plaque`);
      assert.ok(inside(g.y0, -PLAQUE.h / 2, PLAQUE.h / 2) && inside(g.y1, -PLAQUE.h / 2, PLAQUE.h / 2));
      for (const u of [g.rect.u0, g.rect.u1, g.rect.v0, g.rect.v1]) assert.ok(inside(u, 0, 1));
      // the digits in their order, read left to right
      if (i < digits.length) assert.equal(Math.round((g.rect.u0 * ATLAS_W) / DIGIT_W), Number(digits[i]));
      if (i > 0 && i < digits.length) assert.ok(g.x0 >= gl[i - 1].x1 - 1e-9);
    });
    // the street under the number
    const nm = gl[digits.length];
    assert.ok(nm.y1 <= gl[0].y0 && Math.abs(nm.x0 + nm.x1) < 1e-9);
    // the letter box: the number fits its face (0.42 m)
    const box = numberGlyphs(h.number, 0.11, 0, 0.32);
    assert.ok(box[box.length - 1].x1 - box[0].x0 <= 0.32 + 1e-9);
  }
});

test('télé : la vidéo choisie passe sur l’écran 3D (lecteur calé en perspective sur ses 4 coins), grand écran ~86″, éteinte en partant', () => {
  // (the player's rectangle lands exactly on the 4 corners, even a slanted, foreshortened screen)
  const c: Corners = [[410, 230], [850, 210], [845, 490], [405, 470]];
  const corners: [number, number][] = [[0, 0], [TV_PLAYER_W, 0], [TV_PLAYER_W, TV_PLAYER_H], [0, TV_PLAYER_H]];
  corners.forEach(([x, y], i) => {
    const [px, py] = applyQuad(TV_PLAYER_W, TV_PLAYER_H, c, x, y);
    assert.ok(Math.abs(px - c[i][0]) < 1e-6 && Math.abs(py - c[i][1]) < 1e-6, `coin ${i}`);
  });
  const m = rectToQuad(TV_PLAYER_W, TV_PLAYER_H, c);
  assert.ok(m && m.startsWith('matrix3d(') && m.split(',').length === 16 && !m.includes('NaN'));
  // a plain rectangle: a plain scale and shift
  const r = rectToQuad(1280, 720, [[100, 50], [740, 50], [740, 410], [100, 410]]);
  assert.equal(r, 'matrix3d(0.5,0,0,0,0,0.5,0,0,0,0,1,0,100,50,0,1)');
  assert.equal(rectToQuad(1280, 720, [[0, 0], [0, 0], [0, 0], [0, 0]]), null);
  // on, off; each video started is told (the view frames the TV then)
  const t0 = homeTvScreen.watchToken;
  let heard = 0;
  const off = homeTvScreen.onVideo(() => heard++);
  homeTvScreen.setVideo({ id: 'abcdefghijk', start: 0 });
  assert.ok(homeTvScreen.on && homeTvScreen.watchToken === t0 + 1);
  homeTvScreen.setVideo({ id: 'abcdefghijk', start: 0 });
  assert.equal(heard, 1);
  homeTvScreen.setCorners(c);
  homeTvScreen.setVideo(null);
  assert.ok(!homeTvScreen.on && homeTvScreen.corners === null);
  assert.equal(heard as number, 2);
  off();
  assert.ok(HOME_PLAN.tv.w >= 1.85 && HOME_PLAN.tv.h >= 1.05, 'grand écran');
});

test('maisons en ligne : le propriétaire verrouille sa porte (R), les autres sonnent ; porte ouverte : invité, la télé de l’hôte', () => {
  const doors = new Map<number, number>();
  const res = { setDoors: (id: number, d: number) => doors.set(id, d), setActive: () => undefined } as unknown as ResidentialBuildResult;
  const sys = new HomeSystem(res);
  const home = RES_HOMES.find((h) => h.forSale)!, p = planOf(home), doorX = (p.door.x0 + p.door.x1) / 2;
  const step = (x: number, z: number, s: number, parked?: number) => {
    const l = homeToLocal(home, x, z), w = resWorld(l.x, l.z);
    for (let t = 0; t < Math.round(s * 10); t++) sys.update(0.1, w.x, RES_KERB + (homeFloorAt(l.x, l.z) ?? 0), w.z, () => [], parked);
  };
  // mine: on foot at my door, lock / unlock; on the board, not
  sys.owned = home.id;
  step(doorX, p.doorZ + 1, 0.5, 3);
  assert.equal(sys.prompt, 'unlock', 'locked at first');
  sys.locked = false;
  step(doorX, p.doorZ + 1, 0.2, 3);
  assert.equal(sys.prompt, 'lock');
  step(doorX, p.doorZ + 1, 0.2);
  assert.ok(sys.prompt !== 'lock' && sys.prompt !== 'unlock', 'not from the board');
  // the phone opens / shuts my garage from afar, at home only
  assert.ok(sys.setGarage(true));
  assert.equal(sys.garageOpen, true);
  assert.ok(sys.setGarage(false));
  assert.equal(sys.garageOpen, false);
  // another player's home, locked: shut, the doorbell on foot (on the board: private)
  sys.owned = null;
  sys.hosted = [{ id: home.id, name: 'Alice', locked: true, tv: false }];
  step(doorX, p.doorZ + HOME_DOOR_REACH - 0.3, 1, 3);
  assert.equal(homeAccess(home, null, sys.hosted[0]), 'locked');
  assert.equal(sys.access, 'locked');
  assert.equal(sys.prompt, 'bell');
  assert.ok((doors.get(home.id) ?? 0) < 0.01, 'its door stays shut');
  step(doorX, p.doorZ + HOME_DOOR_REACH - 0.3, 0.2);
  assert.equal(sys.prompt, 'locked');
  // unlocked: a guest, the front door opens, the doorbell still outside; not the garage
  sys.hosted = [{ id: home.id, name: 'Alice', locked: false, tv: false }];
  step(doorX, p.doorZ + 1, 1, 3);
  assert.equal(sys.access, 'guest');
  assert.equal(sys.setGarage(true), false, 'not another’s garage');
  assert.ok(doors.get(home.id)! > 0.99, 'open for the guest');
  step(home.garageX, home.garageZ + 2, 0.5, 3);
  assert.ok(sys.prompt !== 'garage_open', 'the garage stays the owner’s');
  // at the TV: watch the host's while it is on
  const tvAt: [number, number] = [p.tv.x - 2.5, p.tv.z];
  step(...tvAt, 0.3, 3);
  assert.notEqual(sys.prompt, 'guest_tv', 'off');
  sys.hosted = [{ id: home.id, name: 'Alice', locked: false, tv: true }];
  step(...tvAt, 0.3, 3);
  assert.equal(sys.prompt, 'guest_tv');
  assert.equal(sys.visitLeft, null, 'a guest: no time limit');
});

console.log(`\n${passed} réussis`);
