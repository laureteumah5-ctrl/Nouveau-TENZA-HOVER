// The TENZA charging stations of the Cèdres, Les Érables and the Mont Givré:
// real places, clear of everything, reached and left by the GPS.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CHARGING_STATIONS, STATION_INTERACT_RADIUS } from '../src/data/stations';
import { DISTRICT_STATIONS, DISTRICT_STATION_R as R, districtStationFront } from '../src/data/districtStations';
import { ALL_CHARGERS, chargerRadius, findNearestCharger, getChargerById } from '../src/data/curbChargers';
import { RES, RES_LAMPS, RES_WALK, insideResidential, onResStore, onResStreet, resLocal, resStreetNameAt } from '../src/data/residential';
import { RES_HOMES, RES_TREES, homeAt } from '../src/data/residentialLots';
import { ERABLES, ER_STORE_AREA, ER_WALK, erLocal, insideErables, onStreet, streetNameAt } from '../src/data/erables';
import { BENCHES, erablesLamps, erablesTrees, houseAt, inBuilding } from '../src/data/erablesLots';
import { MT_CHARGE_LAYBYS, MT_EDGE, MT_PLATEAU, MT_VIEWPOINT, WASH_STATIONS, laybyWidthAt, mountainFarHeight, mtFrame, mtProject, onMountain, washStationAt } from '../src/data/mountain';
import { NY_SUMMIT_STAND } from '../src/data/newYear';
import { getGroundHeight } from '../src/data/world';
import { nearestServiceStation } from '../src/systems/Repairs';
import { speedSignSpots } from '../src/game/world/SpeedSignBuilder';
import { summitBoxes } from '../src/game/world/MountainBuilder';
import { erablesParkedCars } from '../src/game/world/ErablesBuilder';
import { arrivalPointFor, planRoute } from '../src/game/engine/RoutePlanner';
import { CollisionWorld } from '../src/game/engine/CollisionSystem';

let failed = 0;
const test = (name: string, f: () => void) => {
  try {
    f();
    console.log(`✓ ${name}`);
  } catch (e) {
    failed++;
    console.error(`✗ ${name}\n  ${(e as Error).message}`);
  }
};
type P = { x: number; z: number };
const dist = (a: P, b: P) => Math.hypot(a.x - b.x, a.z - b.z);
const inRes = DISTRICT_STATIONS.filter((s) => insideResidential(s.x, s.z));
const inEr = DISTRICT_STATIONS.filter((s) => insideErables(s.x, s.z));
const onMt = DISTRICT_STATIONS.filter((s) => !inRes.includes(s) && !inEr.includes(s));
/** Points all over a station's site. */
const site = (s: P, r = R) => {
  const out: P[] = [];
  for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) if (Math.hypot(a, b) <= r) out.push({ x: s.x + a, z: s.z + b });
  return out;
};

test('cinq stations aux Cèdres, deux aux Érables, cinq au Mont Givré : de vraies stations, dans toutes les listes', () => {
  assert.deepEqual([inRes.length, inEr.length, onMt.length], [5, 2, 5]);
  assert.equal(new Set(ALL_CHARGERS.map((c) => c.id)).size, ALL_CHARGERS.length, 'ids unique');
  for (const s of DISTRICT_STATIONS) {
    assert.ok(CHARGING_STATIONS.includes(s) && s.maxKw === 350);
    assert.equal(chargerRadius(s), STATION_INTERACT_RADIUS);
    assert.equal(findNearestCharger(s.x, s.z).station?.id ?? '', s.id);
    assert.equal(getChargerById(s.id), s);
    assert.equal(nearestServiceStation(s.x, s.z).station.id, s.id);
  }
});

test('Cèdres : au coin d’un carrefour, hors des rues, des terrains, des arbres, des lampadaires et des panneaux', () => {
  const signs = speedSignSpots();
  for (const s of inRes) {
    for (const p of site(s)) {
      const l = resLocal(p.x, p.z);
      assert.ok(!onResStreet(l.x, l.z, RES_WALK), `${s.id} on a street or its pavement`);
      assert.ok(!homeAt(l.x, l.z) && !onResStore(l.x, l.z, 2), `${s.id} on a lot`);
    }
    const c = resLocal(s.x, s.z);
    assert.ok(!RES_TREES.some((t) => dist(t, c) < R + 1), `${s.id}: a tree`);
    assert.ok(!RES_LAMPS.some((t) => dist(t, c) < R + 1), `${s.id}: a lamp`);
    assert.ok(!RES_HOMES.some((h) => c.x > h.drive.x0 - R && c.x < h.drive.x1 + R && c.z > h.drive.z0 - R && c.z < h.drive.z1 + R), `${s.id}: a drive`);
    assert.ok(!signs.some((t) => dist(t, s) < R + 1), `${s.id}: a sign`);
    // its front opens onto the street
    const f = districtStationFront(s, 10);
    assert.ok(resStreetNameAt(f.x, f.z), `${s.id}: its front towards a street`);
  }
  // spread over the district
  for (const a of inRes) for (const b of inRes) assert.ok(a === b || dist(a, b) > 1400, `${a.id} / ${b.id}`);
  assert.ok(RES.x !== undefined);
});

test('Érables : hors des rues, des jardins, des bâtiments, des arbres, des bancs et des voitures garées', () => {
  const trees = erablesTrees(), lamps = erablesLamps(), cars = erablesParkedCars();
  for (const s of inEr) {
    for (const p of site(s)) {
      const l = erLocal(p.x, p.z);
      assert.ok(!onStreet(l.x, l.z, ER_WALK), `${s.id} on a street or its pavement`);
      assert.ok(!houseAt(l.x, l.z) && !inBuilding(l.x, l.z, 0.5), `${s.id} on a plot`);
      assert.ok(!(l.x > ER_STORE_AREA.x0 && l.x < ER_STORE_AREA.x1 && l.z > ER_STORE_AREA.z0 && l.z < ER_STORE_AREA.z1), `${s.id} on the store`);
    }
    const c = erLocal(s.x, s.z);
    for (const [what, l] of [['tree', trees], ['lamp', lamps], ['bench', BENCHES]] as const) assert.ok(!l.some((t) => dist(t, c) < R + 1), `${s.id}: a ${what}`);
    assert.ok(!cars.some((k) => c.x > k.box.x0 - R && c.x < k.box.x1 + R && c.z > k.box.z0 - R && c.z < k.box.z1 + R), `${s.id}: a parked car`);
    const f = districtStationFront(s, 13);
    assert.ok(streetNameAt(f.x, f.z), `${s.id}: its front towards a street`);
  }
  assert.ok(ERABLES.x !== undefined);
});

test('Mont Givré : chacune dans son dégagement à droite en montant, loin des lavages ; une sur le plateau du sommet', () => {
  for (const s of onMt) {
    assert.ok(site(s, 5).every((p) => onMountain(p.x, p.z)), `${s.id}: off the road's ground`);
    assert.ok(!washStationAt(s.x, s.z, 14), `${s.id}: against a wash bay`);
    const y = getGroundHeight(s.x, s.z);
    for (const p of site(s, 5)) assert.ok(Math.abs(getGroundHeight(p.x, p.z) - y) < 0.35, `${s.id}: flat ground`);
    if (s.id === 'STATION-MT-TOP') {
      assert.ok(dist(s, MT_PLATEAU) + R < MT_PLATEAU.r - 2, 'inside the railing');
      assert.ok(dist(s, MT_PLATEAU) - R > 14, 'off the turning circle');
      assert.ok(dist(s, NY_SUMMIT_STAND) > R + 6 && dist(s, MT_VIEWPOINT) > R + 6);
      for (const b of summitBoxes()) assert.ok(dist(s, { x: (b.x0 + b.x1) / 2, z: (b.z0 + b.z1) / 2 }) > R + 9);
      for (const o of ALL_CHARGERS) assert.ok(o === s || dist(o, s) > R + 4, `${o.id} by it`);
      continue;
    }
    const h = { ...mtProject(s.x, s.z)! };
    // (the lay-by goes all round it, the lanes stay free)
    assert.ok(h.d - 5 > MT_EDGE && h.d + 5 < laybyWidthAt(h.s) && laybyWidthAt(h.s - 6) > h.d + 5 && laybyWidthAt(h.s + 6) > h.d + 5, `${s.id}: ${h.d.toFixed(1)} m in ${laybyWidthAt(h.s)}`);
    assert.ok(Math.min(...WASH_STATIONS.map((w) => Math.abs(w.s - h.s))) > 3000, `${s.id}: half way between two washes`);
  }
  // no lay-by under the mountain (its land drawn lower than the ground there, wash stations too)
  for (const [s, w, half] of [...MT_CHARGE_LAYBYS.map((l) => [l.s, 16, 8]), ...WASH_STATIONS.filter((k) => !k.summit).map((k) => [k.s, 14, 20])]) {
    for (let a = -half; a <= half; a += 2) for (let d = 5; d <= w; d++) {
      const f = mtFrame(s + a);
      assert.ok(mountainFarHeight(f.x + f.rx * d, f.z + f.rz * d) < f.y - 0.2, `km ${(s / 1000).toFixed(1)}: covered ${d} m out`);
    }
  }
  // (the wash stations' lay-bys as before)
  assert.equal(laybyWidthAt(WASH_STATIONS[0].s), WASH_STATIONS[0].width);
  assert.equal(laybyWidthAt(3000), 0);
});

test('GPS : arrivée sous l’abri, à portée des bornes, sans heurter les poteaux ; on en repart par l’avant', () => {
  // (the station's own colliders: the two terminals at the back, the four legs)
  const starts: [typeof DISTRICT_STATIONS, P & { heading: number }][] = [
    [inRes, { x: RES.x + 3, z: RES.z - 60, heading: Math.PI }],
    [inEr, { x: ERABLES.x + 2.75, z: ERABLES.z + 60, heading: Math.PI }],
    [onMt, (() => { const f = mtFrame(500); return { x: f.x + f.rx * 1.75, z: f.z + f.rz * 1.75, heading: Math.atan2(f.dx, f.dz) }; })()],
  ];
  const canon = (st: P & { facing?: number }, p: P) => {
    const c = Math.cos(st.facing ?? 0), s = Math.sin(st.facing ?? 0), dx = p.x - st.x, dz = p.z - st.z;
    return { x: dx * c - dz * s, z: dx * s + dz * c };
  };
  const clear = (st: P & { facing?: number }, pts: P[], what: string) => {
    for (let i = 1; i < pts.length; i++) for (let u = 0; u <= 1; u += 0.1) {
      const p = canon(st, { x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * u, z: pts[i - 1].z + (pts[i].z - pts[i - 1].z) * u });
      for (const [lx, lz, r] of [[-4.2, -3.2, 0.35], [4.2, -3.2, 0.35], [-4.2, 3.2, 0.35], [4.2, 3.2, 0.35], [-2.1, -1.6, 0.8], [2.1, -1.6, 0.8]]) {
        assert.ok(Math.hypot(p.x - lx, p.z - lz) > r + 0.45, `${what}: against a post at (${lx}, ${lz})`);
      }
    }
  };
  for (const [list, from] of starts) for (const st of list) {
    const path = planRoute(from, st);
    assert.ok(path, `→ ${st.id}`);
    const end = path!.pts[path!.pts.length - 1];
    assert.ok(dist(end, st) < STATION_INTERACT_RADIUS - 3, `${st.id}: ${dist(end, st).toFixed(1)} m from it`);
    assert.ok(dist(arrivalPointFor(st.x, st.z), end) < 0.1);
    clear(st, path!.pts, `→ ${st.id}`);
    // and back to where one came from, and off the other way
    for (const h of [st.facing ?? 0, (st.facing ?? 0) + Math.PI]) {
      const back = planRoute({ x: end.x, z: end.z, heading: h }, from);
      assert.ok(back, `${st.id} →`);
      assert.ok(dist(back!.pts[back!.pts.length - 1], from) < 12, `${st.id} → back`);
      clear(st, back!.pts, `${st.id} →`);
    }
  }
});

// (the builder needs a canvas for its labels)
const ctx2d: object = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? () => ({ width: 10 }) : () => ctx2d), set: () => true });
const el = () => ({ width: 1, height: 1, getContext: () => ctx2d, style: {}, addEventListener: () => {}, removeEventListener: () => {}, setAttribute: () => {} });
(globalThis as unknown as { document: unknown }).document = { createElement: el, createElementNS: () => el() };
const { buildStations } = await import('../src/game/world/StationBuilder');
test('en 3D : bornes et abri construits, collisions, la baie de devant libre', () => {
  const world = new CollisionWorld(), scene = new THREE.Scene();
  const v = buildStations(scene, world, { shadows: false });
  assert.equal(v.anchors.length, CHARGING_STATIONS.length);
  const m = new THREE.Matrix4(), p = new THREE.Vector3();
  for (const st of DISTRICT_STATIONS) {
    const i = CHARGING_STATIONS.indexOf(st), y = getGroundHeight(st.x, st.z);
    v.rings.getMatrixAt(i, m);
    p.setFromMatrixPosition(m);
    assert.ok(Math.abs(p.x - st.x) < 0.01 && Math.abs(p.y - y - 0.32) < 0.01, `${st.id}: ring at its place`);
    assert.ok(Math.abs(v.anchors[i].y - y - 4) < 0.01);
    // the two terminals and the four legs stop a board; the way in from the front and the place to stop do not
    const c = Math.cos(st.facing!), s = Math.sin(st.facing!), at = (lx: number, lz: number) => ({ x: st.x + lx * c + lz * s, z: st.z - lx * s + lz * c });
    for (const [lx, lz] of [[-2.1, -1.6], [2.1, -1.6], [-4.2, -3.2], [4.2, -3.2], [-4.2, 3.2], [4.2, 3.2]]) {
      const q = at(lx, lz);
      assert.ok(world.isBlocked(q.x, q.z, 0.4, y), `${st.id}: solid at (${lx}, ${lz})`);
    }
    for (let d = 0.6; d < 8; d += 0.5) {
      const q = at(0, d);
      assert.ok(!world.isBlocked(q.x, q.z, 0.5, y), `${st.id}: free ${d} m in front`);
    }
  }
});

if (failed) {
  console.error(`\n${failed} test(s) en échec`);
  process.exit(1);
}
console.log('\nStations des quartiers : tout est bon');
