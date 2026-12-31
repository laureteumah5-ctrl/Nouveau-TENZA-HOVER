// Dakar (data/dakar.ts, public/worlds/dakar/): built from the same open data as
// Yaoundé, the right way round, its sea, its relief, its airport, its streets,
// its people and its cars (npm test).
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { AIRPORTS, planeFare } from '../src/data/airports';
import {
  DAKAR, DAKAR_CREDITS, DKR, DKR_BOX, DKR_PLACES, DKR_RUNWAY, DKR_SEA, DKR_TERMINAL, dakarEdgeDistance, dakarGroundHeight, dakarLandAt, dakarRoadPoint, dakarRoadsNear, dakarRoute, insideDakar,
} from '../src/data/dakar';
import { Y_NET } from '../src/data/openCity';
import { getGroundHeight, getSurfaceKind, isInsideWorld } from '../src/data/world';
import { linksFrom, nearestOnNet, netRoute, yaoundeLane } from '../src/game/engine/OuterNet';
import { dakarArrival, dakarHospital, dakarPolice, dakarTemp, skyOver, worldAt } from '../src/data/worlds';
import { planRoute } from '../src/game/engine/RoutePlanner';
import { outfitDkr } from '../src/game/engine/NpcBrain';
import { dakarVehicle } from '../src/game/engine/DakarTraffic';
import { yaoundeCar } from '../src/game/engine/YaoundeCars';
import { YDE_CAR_DIMS } from '../src/game/engine/YaoundeFleet';
import { stallsIn } from '../src/game/world/YaoundeStalls';
import { DKR_STORES, YDE_STORES, ydeStoreAt } from '../src/data/yaoundeStores';
import { dkrPlaces, nearestTownHospital, townHospitalAt, townHospitals } from '../src/data/yaoundePlaces';

const DIR = 'public/worlds/dakar/';
const get = async (f: string) => {
  const b = readFileSync(DIR + f);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};
let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
};
const place = (id: string) => DKR_PLACES.find((p) => p.id === `DKR-${id}`)!;

test('nothing is there before it is read: no height, no crash', () => {
  assert.equal(dakarGroundHeight(place('independance').x, place('independance').z), 0);
  assert.equal(dakarRoute(place('independance'), place('gare')), null);
  assert.equal(worldAt(place('independance').x, place('independance').z), 'dakar');
});
await DAKAR.load(get);
const st = DAKAR.streets()!, file = DAKAR.file()!;

test('life size: the peninsula from the Almadies to Pikine, 200,000 buildings, 2,500 km of streets', () => {
  assert.deepEqual(file.box, [DKR_BOX.x0, DKR_BOX.x1, DKR_BOX.z0, DKR_BOX.z1]);
  assert.ok(file.buildings > 200000, `${file.buildings}`);
  let km = 0;
  for (let e = 0; e < st.count; e++) if (st.fl[e] & Y_NET) km += st.len[e] / 1000;
  assert.ok(km > 2500, `${km}`);
  assert.ok(file.names.some((n) => n.includes('Cheikh Anta Diop')), 'Avenue Cheikh Anta Diop');
  assert.ok(file.names.some((n) => n.includes('Corniche')), 'la Corniche');
  assert.ok(DAKAR_CREDITS.includes('Sentinel-2') && DAKAR_CREDITS.includes('Overture'));
});

test('the right way round: north is up, the Plateau to the south-east of Yoff and the Almadies', () => {
  // (the old Dakar was mirrored north to south)
  assert.ok(place('independance').z > place('yoff').z + 8000, 'the Plateau south of Yoff');
  assert.ok(place('independance').x > place('phare').x + 6000, 'the Plateau east of the Mamelles');
  assert.ok(place('pikine').x > place('independance').x, 'Pikine east');
});

test('the sea round the peninsula; nobody goes into it', () => {
  assert.equal(file.sea, true);
  const ocean = { x: DKR.x - 13500, z: DKR.z + 2500 }, plateau = place('independance');
  assert.ok(DAKAR.seaAt(ocean.x, ocean.z) && !dakarLandAt(ocean.x, ocean.z) && !isInsideWorld(ocean.x, ocean.z));
  assert.ok(dakarLandAt(plateau.x, plateau.z) && isInsideWorld(plateau.x, plateau.z));
  // (the land stands out of the water, the sea's floor under it)
  assert.ok(dakarGroundHeight(plateau.x, plateau.z) > DKR_SEA + 1 && dakarGroundHeight(ocean.x, ocean.z) < DKR_SEA);
  // (no street in the sea)
  let wet = 0, n = 0;
  for (let e = 0; e < st.count; e += 13) if (st.fl[e] & Y_NET) {
    n++;
    if (DAKAR.seaAt(st.px[st.from[e]], st.pz[st.from[e]])) wet++;
  }
  assert.ok(wet / n < 0.003, `${wet} / ${n}`);
  assert.ok(dakarEdgeDistance(plateau.x, plateau.z) > 50);
});

test('the relief: the Mamelles above the town', () => {
  const h = (id: string) => getGroundHeight(place(id).x, place(id).z);
  assert.ok(h('phare') > h('independance') + 40, `${h('phare')} ${h('independance')}`);
});

test('its airport where it really is: runway 03/21 even, no house on it, the doors on a street', () => {
  const r = DKR_RUNWAY, L = Math.hypot(r.bx - r.ax, r.bz - r.az);
  assert.ok(Math.abs(L - 3490) < 60, `${L}`);
  // (on one even slope: no bump of more than 0.3 m from the line)
  const y = (s: number) => dakarGroundHeight(DKR.x + r.ax + ((r.bx - r.ax) * s) / L, DKR.z + r.az + ((r.bz - r.az) * s) / L);
  for (let s = 100; s < L - 100; s += 50) assert.ok(Math.abs(y(s) - (y(100) + ((y(L - 100) - y(100)) * (s - 100)) / (L - 200))) < 0.3, `${s}`);
  // the buildings of the tiles round it: none on the runway nor on the terminal
  const view = (tx: number, tz: number) => {
    const id = `${Math.floor(tx / file.pack)}_${Math.floor(tz / file.pack)}`;
    if (!file.packs.includes(id)) return null;
    const b = readFileSync(`${DIR}b${id}.bin`);
    return new DataView(b.buffer, b.byteOffset, b.byteLength);
  };
  let checked = 0;
  for (let tx = Math.floor((-10700 - DKR_BOX.x0) / 500); tx <= Math.floor((-8100 - DKR_BOX.x0) / 500); tx++) {
    for (let tz = Math.floor((-4300 - DKR_BOX.z0) / 500); tz <= Math.floor((-600 - DKR_BOX.z0) / 500); tz++) {
      const v = view(tx, tz);
      if (!v) continue;
      const i = (tx % 4) + (tz % 4) * 4, u = (k: number) => v.getUint32(i * 28 + k * 4, true);
      const cx = DKR_BOX.x0 + 500 * (tx + 0.5), cz = DKR_BOX.z0 + 500 * (tz + 0.5);
      let at = 16 * 28 + u(0);
      for (let q = 0; q < u(1); q++) {
        const np = v.getUint8(at + 1);
        let x = 0, z = 0;
        for (let p = 0; p < np; p++) {
          x += cx + v.getInt16(at + 4 + p * 4, true) / 20;
          z += cz + v.getInt16(at + 6 + p * 4, true) / 20;
        }
        x /= np;
        z /= np;
        at += 4 + np * 4;
        const s = ((x - r.ax) * (r.bx - r.ax) + (z - r.az) * (r.bz - r.az)) / L, d = Math.abs(((x - r.ax) * (r.bz - r.az) - (z - r.az) * (r.bx - r.ax)) / L);
        assert.ok(!(s > -50 && s < L + 50 && d < r.half + 40), `a building on the runway at ${x}, ${z}`);
        assert.ok(Math.hypot(x - DKR_TERMINAL.x, z - DKR_TERMINAL.z) > 60, `a building on the terminal at ${x}, ${z}`);
        checked++;
      }
    }
  }
  assert.ok(checked > 100, `${checked}`);
  const a = AIRPORTS.dakar, n = DAKAR.nearestStreet(a.exit.x, a.exit.z, 200, true);
  assert.ok(n && n.d < 120, `${n?.d}`);
  assert.ok(dakarLandAt(a.stand.x, a.stand.z) && dakarLandAt(a.door.x, a.door.z));
  assert.equal(stallsIn(a.door.x - 250, a.door.z - 250, 500, [], DAKAR, a.door).filter((s) => Math.hypot(s.x - a.door.x, s.z - a.door.z) < 34).length, 0);
});

test('the way through its streets, one-ways kept', () => {
  const from = place('independance'), to = place('stade');
  const way = dakarRoute(from, to)!;
  assert.ok(way && way.length > 10);
  let l = 0;
  for (let i = 1; i < way.length; i++) l += Math.hypot(way[i].x - way[i - 1].x, way[i].z - way[i - 1].z);
  const crow = Math.hypot(from.x - to.x, from.z - to.z);
  assert.ok(l > crow && l < crow * 1.8, `${l} ${crow}`);
  assert.ok(planRoute({ x: from.x, z: from.z, heading: 0 }, to));
  const p = dakarRoadPoint(from, () => 0.3, 250, 900)!;
  assert.ok(p && Math.hypot(p.x - from.x, p.z - from.z) <= 900);
});

test('where one arrives, the hospital, the police: in the Plateau, on a street', () => {
  for (const q of [dakarArrival(), dakarHospital(), dakarPolice()]) {
    assert.ok(insideDakar(q.x, q.z) && dakarLandAt(q.x, q.z));
    assert.ok(Math.hypot(q.x - place('independance').x, q.z - place('independance').z) < 1500);
    const n = DAKAR.nearestStreet(q.x, q.z, 20, true);
    assert.ok(n && n.d < st.half[n.e] + 1);
  }
});

test('its fifty TENZA Stores: on land, by a street, the Plateau first; one walks in at the door', () => {
  assert.equal(DKR_STORES.length, 50);
  assert.equal(new Set([...DKR_STORES, ...YDE_STORES].map((s) => s.id)).size, 100);
  for (const s of DKR_STORES) {
    assert.ok(insideDakar(s.x, s.z) && dakarLandAt(s.x, s.z) && dakarLandAt(s.door.x, s.door.z), s.id);
    const n = DAKAR.nearestStreet(s.door.x, s.door.z, 40, true);
    assert.ok(n && n.d < 20, `${s.id} ${n?.d}`);
    assert.ok(Math.abs(s.y - dakarGroundHeight(s.x, s.z)) < 1, `${s.id} floor`);
    assert.equal(ydeStoreAt(s.door.x, s.door.z)?.id, s.id);
  }
  assert.ok(DKR_STORES.filter((s) => Math.hypot(s.x - place('independance').x, s.z - place('independance').z) < 1500).length >= 8, 'the Plateau');
  assert.equal(dkrPlaces().filter((p) => p.kind === 'store').length, 50);
});

test('its hospitals: the Hôpital Principal and the clinics the maps name; their desks; one wakes up at the nearest', () => {
  const h = townHospitals('dakar');
  assert.ok(h.length >= 6, `${h.length}`);
  assert.ok(/H[oô]pital Principal/.test(h[0].name), h[0].name);
  for (const q of h) {
    assert.ok(dakarLandAt(q.x, q.z), q.name);
    assert.ok(!/morgue|pharmac|v[eé]t[eé]rinaire/i.test(q.name), q.name);
    assert.equal(townHospitalAt('dakar', q.x + 1, q.z + 1)?.name, q.name);
  }
  assert.equal(townHospitalAt('dakar', place('stade').x, place('stade').z), null);
  const far = h[h.length - 1];
  assert.equal(nearestTownHospital('dakar', far.x + 30, far.z)?.name, far.name);
});

test('its weather: 20 to 30 °C, rain, clear or fog; its fares', () => {
  for (let day = 1; day <= 20; day++) for (let hour = 0; hour <= 24; hour += 3) {
    for (const weather of ['clear', 'rain', 'fog'] as const) {
      const t = dakarTemp(day, hour, weather);
      assert.ok(t >= 20 && t <= 30, `${day} ${hour} ${weather}: ${t}`);
      assert.ok(['clear', 'rain', 'fog'].includes(skyOver('dakar', weather)));
    }
  }
  assert.equal(planeFare('tenza', 'dakar'), 500);
  assert.equal(planeFare('dakar', 'tenza'), 500);
  assert.equal(planeFare('dakar', 'yaounde'), planeFare('yaounde', 'dakar'));
});

test('its traffic: yellow taxis everywhere, cars rapides, no carts on the Plateau, on its real streets', () => {
  const share = (k: number, paved: boolean, d: number, type: string) => {
    let n = 0;
    for (let i = 0; i < 4000; i++) if (dakarVehicle(k, paved, d, (i + 0.5) / 4000, (i * 0.618) % 1).type === type) n++;
    return n / 4000;
  };
  assert.ok(share(1, true, 500, 'dktaxi') > 0.3 && share(5, true, 5000, 'dktaxi') > 0.2);
  assert.equal(share(1, true, 500, 'charrette'), 0, 'no carts on the Plateau');
  assert.ok(share(5, false, 5000, 'charrette') > 0.18, 'the sand streets');
  assert.ok(share(1, true, 5000, 'carrapide') > 0.08 && share(1, true, 5000, 'ndiaga') > 0.08);
  for (const type of ['dktaxi', 'carrapide', 'ndiaga', 'charrette'] as const) {
    const car = yaoundeCar(type), size = new THREE.Box3().setFromBufferAttribute(car.trim.attributes.position as THREE.BufferAttribute).getSize(new THREE.Vector3());
    assert.ok(size.z < YDE_CAR_DIMS[type].l + 0.7 && size.x < YDE_CAR_DIMS[type].w + 0.8, `${type} ${size.x} ${size.z}`);
  }
  const roads = dakarRoadsNear(place('independance').x, place('independance').z, 300);
  assert.ok(roads.filter((r) => r.flags & 4).length > 20 && roads.every((r) => r.points.length >= 2 && r.width > 0));
});

test('the same engine as the other worlds: its ground, its lanes and their junctions, the way along them', () => {
  const c = place('independance');
  // (on a street: road; beside it: the ground of the quarter; the sea: never ridden)
  const n = DAKAR.nearestStreet(c.x, c.z, 300, true)!;
  assert.equal(getSurfaceKind(n.x, n.z), 'road');
  let side = 0, checked = 0;
  for (let a = 0; a < 40 && checked < 20; a++) {
    const x = c.x + Math.cos(a) * (60 + a * 9), z = c.z + Math.sin(a) * (60 + a * 9);
    if (!dakarLandAt(x, z) || DAKAR.streetAt(x, z, 3)) continue;
    checked++;
    if (getSurfaceKind(x, z) === 'sidewalk') side++;
  }
  assert.ok(checked > 5 && side === checked, `${side}/${checked}`);
  // the lanes everybody drives on, made where somebody looks: Dakar's, not Yaoundé's
  const pos = nearestOnNet(n.x, n.z, { reach: 60 })!;
  assert.ok(pos && pos.link.zone === 'yde' && pos.link.city === DAKAR && pos.d < 8, `${pos?.d}`);
  const lane = yaoundeLane(pos.link.street!, 0, DAKAR) ?? yaoundeLane(pos.link.street!, 1, DAKAR)!;
  assert.ok(lane.city === DAKAR && linksFrom(lane.to).length > 0, 'turns at its junction');
  // a way along the streets to a place 1.5 km off, all of it in Dakar
  const far = DAKAR.nearestStreet(c.x + 1200, c.z - 900, 400, true)!;
  const to = nearestOnNet(far.x, far.z, { reach: 60 })!;
  const r = netRoute(pos.link.from, to.link.to);
  assert.ok(r && r.links.length > 3 && r.links.every((l) => l.city === DAKAR), `${r?.links.length}`);
});

test('its people', () => {
  let robe = 0, wrap = 0, kufi = 0;
  for (let id = 0; id < 1000; id++) {
    const o = outfitDkr(id, 'walker');
    assert.deepEqual(o, outfitDkr(id, 'walker'));
    if (o.robe !== undefined) robe++;
    if (o.wrap !== undefined) { wrap++; assert.equal(o.body, 'f'); }
    if (o.kufi !== undefined) { kufi++; assert.equal(o.body, 'm'); }
  }
  assert.ok(robe > 300 && robe < 600 && wrap > 150 && kufi > 60, `${robe} ${wrap} ${kufi}`);
});

console.log(`dakar: ${passed} ok`);
