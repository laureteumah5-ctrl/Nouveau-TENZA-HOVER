// Yaoundé (data/yaounde.ts, public/worlds/yaounde/): its real size, relief and
// streets, the way through them, the solid buildings (npm test).
import { strict as assert } from 'node:assert';
import { readFileSync, statSync } from 'node:fs';
import { YDE, YDE_BOX, YDE_PLACES, YDE_START, Y_NET, Y_ONEWAY, Y_PAVED, insideYaounde, loadYaounde, ydeFile, ydeNearestStreet, ydeRush, ydeStreetAt, ydeStreetName, ydeStreets, yaoundeGroundHeight } from '../src/data/yaounde';
import { distanceToWorldEdge, getGroundHeight, isInsideWorld, zoneAt } from '../src/data/world';
import { speedLimitAt } from '../src/data/speedLimits';
import { linkPoint, linksFrom, nearestOnNet } from '../src/game/engine/OuterNet';
import { planFree, planRoute } from '../src/game/engine/RoutePlanner';
import { CollisionWorld } from '../src/game/engine/CollisionSystem';
import { isMoto } from '../src/game/engine/YaoundeFleet';
import { isTaxi, ydeHabit, ydeRoom, ydeVehicle, ydeWayRound } from '../src/game/engine/YaoundeTraffic';
import { outfitYde } from '../src/game/engine/NpcBrain';
import { STALL_R, stallsIn } from '../src/game/world/YaoundeStalls';
import { YDE_TEMP_MAX, YDE_TEMP_MIN, YDE_WEATHERS, skyOver, yaoundeTemp } from '../src/data/worlds';
import { forecast, weatherSlot } from '../src/utils/weatherSchedule';
import { YDE_STORES, ydeStoreAt, ydeStoreCorners } from '../src/data/yaoundeStores';
import { townHospitalAt, townHospitals } from '../src/data/yaoundePlaces';

const DIR = 'public/worlds/yaounde/';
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
const place = (id: string) => YDE_PLACES.find((p) => p.id === `YDE-${id}`)!;

test('nothing is there before it is read: no height, no lane, no crash', () => {
  assert.equal(getGroundHeight(YDE.x, YDE.z), 0);
  assert.equal(nearestOnNet(YDE.x, YDE.z), null);
  assert.ok(isInsideWorld(YDE.x, YDE.z) && zoneAt(YDE.x, YDE.z) === 'yaounde');
});
await loadYaounde(get);
const st = ydeStreets()!, file = ydeFile()!;

test('life size: 15 km by 16, 400,000 buildings, 3,000 km of streets', () => {
  assert.ok(YDE_BOX.x1 - YDE_BOX.x0 > 15000 && YDE_BOX.z1 - YDE_BOX.z0 > 16000);
  assert.deepEqual(file.box, [YDE_BOX.x0, YDE_BOX.x1, YDE_BOX.z0, YDE_BOX.z1]);
  assert.ok(file.buildings > 400000);
  let km = 0;
  for (let e = 0; e < st.count; e++) if (st.fl[e] & Y_NET) km += st.len[e] / 1000;
  assert.ok(km > 3000, `${km}`);
  assert.ok(file.names.includes('Boulevard du 20 Mai') || file.names.some((n) => n.includes('20 Mai')), 'the Boulevard du 20 Mai');
  // the real distance from the Poste Centrale to the Hôtel Mont Fébé: 6.6 km as the crow flies
  const a = place('poste'), b = place('febe');
  assert.ok(Math.abs(Math.hypot(a.x - b.x, a.z - b.z) - 6580) < 250, `${Math.hypot(a.x - b.x, a.z - b.z)}`);
});

test('the relief: the town on its hills, the Mont Fébé above it, no cliffs on the streets', () => {
  const alt = (id: string) => file.base + yaoundeGroundHeight(place(id).x, place(id).z);
  assert.ok(alt('poste') > 690 && alt('poste') < 760, `${alt('poste')}`);
  assert.ok(alt('febe') > alt('poste') + 120, `${alt('febe')}`);
  let steep = 0, n = 0;
  for (let e = 0; e < st.count; e += 7) {
    if (st.k[e] > 4) continue;
    for (let i = st.from[e]; i + 1 < st.from[e + 1]; i++) {
      const d = Math.hypot(st.px[i + 1] - st.px[i], st.pz[i + 1] - st.pz[i]);
      if (d < 15) continue;
      n++;
      if (Math.abs(getGroundHeight(st.px[i + 1], st.pz[i + 1]) - getGroundHeight(st.px[i], st.pz[i])) / d > 0.16) steep++;
    }
  }
  assert.ok(steep / n < 0.02, `${steep} of ${n}`);
});

test('in the world: its zone, its edge, its limits', () => {
  assert.ok(insideYaounde(YDE_START.x, YDE_START.z) && !insideYaounde(0, 0));
  assert.ok(distanceToWorldEdge(YDE.x, YDE.z) > 6000 && distanceToWorldEdge(YDE.x + YDE_BOX.x1 - 30, YDE.z) < 31);
  const l = speedLimitAt(YDE_START.x, YDE_START.z);
  assert.ok(l === 50 || l === 60, `${l}`);
});

test('lanes: on the right of the street, joined without a gap, one-way streets one way only', () => {
  let one = 0;
  for (const id of ['poste', 'gare', 'mokolo', 'mvolye', 'melen', 'uy1']) {
    const p = place(id);
    const near = nearestOnNet(p.x, p.z, { reach: 300 })!;
    assert.ok(near, id);
    let l = near.link;
    for (let i = 0; i < 60; i++) {
      const outs = linksFrom(l.to);
      assert.ok(outs.length, `a dead end near ${id}`);
      const next = outs[(i * 7) % outs.length];
      const a = linkPoint(l, l.len), b = linkPoint(next, 0);
      assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 0.01);
      assert.ok(a.dx * b.dx + a.dz * b.dz > 0.7, `a kink ${id} ${i}: ${a.dx * b.dx + a.dz * b.dz}`);
      if (next.kind === 'lane') {
        const e = next.street!, m = linkPoint(next, next.len / 2), s = ydeNearestStreet(m.x, m.z, 10)!;
        assert.ok(st.fl[e] & Y_NET);
        if (st.fl[e] & Y_ONEWAY) one++;
        else if (s.e === e && s.d > 0.5) assert.ok(((m.x - s.x) * -m.dz + (m.z - s.z) * m.dx) > 0, 'on the right');
      }
      l = next;
    }
  }
  assert.ok(one > 5, `${one}`);
});

test('the GPS: across the whole town, quickly, along real streets', () => {
  const pairs = [['poste', 'febe'], ['gare', 'mvolye'], ['mokolo', 'omnisport'], ['mvogbetsi', 'congres'], ['febe', 'mvolye']];
  for (const [a, b] of pairs) {
    const p = place(a), q = place(b), t0 = performance.now();
    const r = planRoute({ x: p.x, z: p.z, heading: 0 }, { x: q.x, z: q.z });
    const ms = performance.now() - t0;
    assert.ok(r, `${a} → ${b}`);
    const crow = Math.hypot(p.x - q.x, p.z - q.z);
    assert.ok(r.length > crow * 0.9 && r.length < crow * 2.6, `${a} → ${b}: ${Math.round(r.length)} m for ${Math.round(crow)}`);
    assert.ok(ms < 1500, `${ms} ms`);
    let off = 0;
    for (let i = 0; i < r.pts.length; i += 5) if (!ydeStreetAt(r.pts[i].x, r.pts[i].z, 7)) off++;
    assert.ok(off < 12, `${a} → ${b}: ${off} points off the streets`);
    const end = r.pts[r.pts.length - 1];
    assert.ok(Math.hypot(end.x - q.x, end.z - q.z) < 300);
  }
  // no road from one world to the other
  assert.equal(planRoute({ x: 0, z: 0, heading: 0 }, YDE_START), null);
  assert.ok(planFree({ x: YDE_START.x, z: YDE_START.z, heading: YDE_START.heading })!.path.length > 120);
});

test('main streets: named, tarred for the most part; the quarters: earth', () => {
  let main = 0, tar = 0, named = 0, small = 0, earth = 0;
  for (let e = 0; e < st.count; e++) {
    if (st.k[e] <= 3) {
      main += st.len[e];
      if (st.fl[e] & Y_PAVED) tar += st.len[e];
      if (ydeStreetName(e)) named += st.len[e];
    } else if (st.k[e] === 5) {
      small += st.len[e];
      if (!(st.fl[e] & Y_PAVED)) earth += st.len[e];
    }
  }
  assert.ok(tar / main > 0.85 && named / main > 0.4, `${tar / main} ${named / main}`);
  assert.ok(earth / small > 0.7, `${earth / small}`);
  assert.ok(ydeRush(7.5) > 0.9 && ydeRush(3) < 0.1);
});

test('files light enough: 2.7 MB to arrive, then a few hundred kB per square of 2 km', () => {
  const size = (f: string) => statSync(DIR + f).size;
  assert.ok(size('world.json') + size('streets.bin') + size('relief.bin') < 3.2e6);
  for (const p of file.packs) assert.ok(size(`b${p}.bin`) < 1.2e6, p);
});

test('solid shapes: pushed out by the nearest wall, seen by the sensors, taken out with their tile', () => {
  const W = new CollisionWorld();
  const g = W.addGroup(() => W.addPolygon(new Float64Array([0, 0, 10, 0, 10, 4, 4, 4, 4, 10, 0, 10]), 5));
  const p = { x: 9.5, z: 2 };
  assert.ok(W.resolveCircle(p, 0.4, 0, []) > 0 && p.x > 10.39, `${p.x}`);
  const q = { x: 7, z: 7 };
  assert.equal(W.resolveCircle(q, 0.4, 0, []), 0, 'the yard of the L is free');
  assert.equal(W.resolveCircle({ x: 2, z: 2 }, 0.4, 6, []), 0, 'over the roof');
  assert.ok(Math.abs(W.castRay(-20, 2, 1, 0, 50, 0.3, 0) - 19.7) < 0.01);
  assert.ok(Math.abs(W.nearestDistance(12, 2, 10) - 2) < 1e-6);
  W.removeGroup(g);
  assert.equal(W.castRay(-20, 2, 1, 0, 50, 0.3, 0), Infinity);
});
test('its traffic: two cars in five are yellow taxis, the motorcycles in the quarters, few in the centre', () => {
  const share = (k: number, paved: boolean, d: number, is: (v: ReturnType<typeof ydeVehicle>) => boolean) => {
    let n = 0;
    for (let i = 0; i < 4000; i++) if (is(ydeVehicle(k, paved, d, (i + 0.5) / 4000, (i * 0.618) % 1))) n++;
    return n / 4000;
  };
  assert.ok(share(1, true, 3000, isTaxi) > 0.3 && share(1, true, 500, isTaxi) > 0.4);
  const moto = (v: { type: string }) => isMoto(v.type);
  assert.ok(share(5, false, 4000, moto) > 0.55, 'the earth streets');
  assert.ok(share(1, true, 500, moto) < 0.06, 'the centre');
  // (a motorcycle keeps to the edge and slips past; a car stays behind when there is no room)
  const room = ydeRoom(3.5, false, 0.8), slow = { ahead: 8, right: 0, w: 1.8, l: 4.4, v: 0 };
  assert.ok(ydeHabit('moto', room.right, 0.5) > 0.3 && ydeHabit('corolla', 2, 0.5) === 0);
  assert.ok(ydeWayRound({ w: 0.8, l: 2, moto: true, now: 0 }, slow, [slow], room) !== null);
  assert.equal(ydeWayRound({ w: 2.5, l: 8, moto: false, now: 0 }, slow, [slow], { left: -0.4, right: 0.2 }), null);
});

test('its people: skins, wax cloths, basins on the head, the same person the same way', () => {
  let cloth = 0, load = 0;
  for (let id = 0; id < 1000; id++) {
    const o = outfitYde(id, 'walker');
    assert.deepEqual(o, outfitYde(id, 'walker'));
    if (o.skirt !== undefined) cloth++;
    if (o.load !== undefined) load++;
  }
  assert.ok(cloth > 200 && cloth < 600 && load > 30 && load < 200, `${cloth} ${load}`);
});

test('its stalls: along the streets, never on the roadway, the same every time', () => {
  const l = stallsIn(YDE.x - 2500, YDE.z - 1700, 500, []);
  assert.ok(l.length > 15, `${l.length}`);
  assert.deepEqual(l, stallsIn(YDE.x - 2500, YDE.z - 1700, 500, []));
  for (const q of l) {
    const n = ydeNearestStreet(q.x, q.z, 20)!;
    assert.ok(n && n.d >= st.half[n.e] + STALL_R[q.kind], 'off the roadway');
  }
});
test('its weather: rain, a clear sky or fog only, from 20 to 40 °C', () => {
  const seen = new Set<string>(), slot0 = weatherSlot(Date.UTC(2026, 11, 1));
  for (const w of ['clear', 'rain', 'fog', 'snow', 'blizzard', 'freezing'] as const) {
    for (let k = 0; k < 400; k++) {
      const y = skyOver('yaounde', w, slot0 + k);
      assert.ok(YDE_WEATHERS.includes(y), `${w} → ${y}`);
      if (w === 'clear' || w === 'rain' || w === 'fog') assert.equal(y, w, 'its own weathers stay as they are');
      seen.add(y);
    }
    assert.equal(skyOver('tenza', w, slot0), w, 'TENZA City keeps its sky');
  }
  assert.deepEqual([...seen].sort(), ['clear', 'fog', 'rain'], 'all three come');
  // the heat: never under 20 °C, never over 40 °C; hot afternoons, cool nights
  let lo = 99, hi = -99, hot = 0;
  for (let day = 1; day <= 200; day++) {
    for (let h = 0; h < 24; h += 0.5) {
      for (const w of YDE_WEATHERS) {
        const t = yaoundeTemp(day, h, w);
        assert.ok(t >= YDE_TEMP_MIN && t <= YDE_TEMP_MAX, `${t} °C`);
        lo = Math.min(lo, t); hi = Math.max(hi, t);
      }
    }
    if (yaoundeTemp(day, 15) > yaoundeTemp(day, 3) + 6) hot++;
  }
  assert.equal(YDE_TEMP_MIN, 20); assert.equal(YDE_TEMP_MAX, 40);
  assert.ok(lo <= 21 && hi >= 38, `from ${lo.toFixed(1)} to ${hi.toFixed(1)} °C`);
  assert.ok(hot > 180, 'warmer in the afternoon than at night');
  // the forecast as Yaoundé sees it, even on a snow day of TENZA City
  const ahead = forecast({ day: 3, hour: 8, weather: 'snow', seed: 'solo', hours: 48, auto: true, now: Date.UTC(2026, 11, 3, 8) });
  for (const a of ahead) assert.ok(YDE_WEATHERS.includes(skyOver('yaounde', a.weather, a.slot)));
});
test('its TENZA Stores: fifty, apart from each other, off the streets, their door to reach', () => {
  const st = ydeStreets()!;
  assert.equal(YDE_STORES.length, 50);
  for (const [i, s] of YDE_STORES.entries()) {
    assert.ok(insideYaounde(s.x, s.z));
    assert.ok(Math.abs(yaoundeGroundHeight(s.x, s.z) - s.y) < 1.5, `${s.name}: on the ground`);
    for (const o of YDE_STORES.slice(i + 1)) assert.ok(Math.hypot(o.x - s.x, o.z - s.z) >= 320, `${s.name} by ${o.name}`);
    const c = ydeStoreCorners(s);
    for (let k = 0; k < 4; k++) {
      const n = ydeNearestStreet(c[k * 2], c[k * 2 + 1], 25);
      assert.ok(!n || n.d > st.half[n.e], `${s.name}: off the roadway`);
    }
    assert.equal(ydeStoreAt(s.door.x, s.door.z)?.id, s.id);
    assert.equal(ydeStoreAt(s.x, s.z), null, 'not from inside its walls');
  }
});
test('its hospitals and clinics, from the maps: a desk at each, on the street', () => {
  const h = townHospitals('yaounde');
  assert.ok(h.length >= 15, `${h.length}`);
  for (const q of h) {
    assert.ok(insideYaounde(q.x, q.z), q.name);
    assert.ok(!/morgue|pharmac|v[eé]t[eé]rinaire/i.test(q.name), q.name);
    assert.equal(townHospitalAt('yaounde', q.x, q.z)?.name, q.name);
  }
});
console.log(`yaounde: ${passed} ok`);
