// NaviCity (npm test): every destination is in the world and the GPS leads to
// it from the city, the Cèdres and Les Érables; every gas station, wash,
// store, police station… of the game is a destination; the search (accents,
// words, categories, streets, addresses); the favourites and the last
// destinations; the length and time of a route.
import assert from 'node:assert/strict';

const mem = new Map<string, string>();
(globalThis as unknown as { localStorage: Pick<Storage, 'getItem' | 'setItem'> }).localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, String(v)) };

const P = await import('../src/data/places');
const { planRoute } = await import('../src/game/engine/RoutePlanner');
const { isInsideWorld } = await import('../src/data/world');
const { GAS_STATIONS } = await import('../src/data/gasStations');
const { TENZA_STORES } = await import('../src/data/store');
const { POLICE_STATIONS } = await import('../src/data/police');
const { WASH_STATIONS } = await import('../src/data/mountain');
const { CITY_WASH_SITES, RES_WASH_SITES } = await import('../src/data/cityWash');
const { CHARGING_STATIONS } = await import('../src/data/stations');
const { REST_AREAS } = await import('../src/data/highway');
const { RES_HOMES } = await import('../src/data/residentialLots');
const { RES } = await import('../src/data/residential');
const { ERABLES } = await import('../src/data/erables');
const N = await import('../src/systems/navPlaces');

let n = 0;
const test = (name: string, f: () => void) => { f(); n++; console.log(`  ok  ${name}`); };

test('every place of the game is a destination, once', () => {
  const of = (k: string) => P.PLACES.filter((p) => p.kind === k && !p.post).length;
  assert.equal(of('gas'), GAS_STATIONS.length);
  assert.equal(of('store'), TENZA_STORES.length);
  assert.equal(of('police'), POLICE_STATIONS.length);
  assert.equal(of('wash'), WASH_STATIONS.length + CITY_WASH_SITES.length + RES_WASH_SITES.length);
  assert.equal(of('charge') + of('rest'), CHARGING_STATIONS.length);
  assert.equal(of('rest'), REST_AREAS.length);
  assert.equal(of('health'), 1);
  assert.equal(new Set(P.PLACES.map((p) => p.id)).size, P.PLACES.length, 'ids');
  for (const k of P.PLACE_KINDS) assert.ok(of(k) > 0 && P.PLACE_STYLE[k], k);
});

test('each is in the world, and the GPS leads to it from anywhere', () => {
  const from = [{ x: 7, z: 40, heading: Math.PI }, { x: RES.x + 3, z: RES.z - 1200, heading: Math.PI }, { x: ERABLES.x - 2, z: ERABLES.z - 60, heading: 0 }];
  const all = [...P.PLACES, ...P.streetsNear(0, 0)];
  all.forEach((p, i) => {
    assert.ok(isInsideWorld(p.x, p.z), `${p.id}: outside the world`);
    // (from the city all of them, from the districts one post in three)
    from.forEach((f, k) => {
      if (k && p.post && i % 3) return;
      const r = planRoute(f, p);
      assert.ok(r, `${p.id}: no route from ${k}`);
      const e = r!.pts[r!.pts.length - 1];
      assert.ok(Math.hypot(e.x - p.x, e.z - p.z) < 45, `${p.id}: stops ${Math.hypot(e.x - p.x, e.z - p.z).toFixed(0)} m away`);
    });
  });
});

test('the search: accents, words in any order, categories, streets, addresses', () => {
  const s = (q: string, x = 0, z = 0) => P.searchPlaces(q, x, z, { gas: 'Essence', health: 'Hôpital' });
  assert.equal(s('').length, 0);
  assert.equal(s('hopital')[0].id, 'HOSPITAL');
  assert.equal(s('HÔPITAL tenza')[0].id, 'HOSPITAL');
  const gas = s('essence');
  assert.equal(gas.filter((p) => p.kind === 'gas').length, GAS_STATIONS.length);
  assert.ok(['GAS-1', 'GAS-2'].includes(gas[0].id), 'the nearest first');
  assert.ok(s('sapins avenue').some((p) => p.kind === 'street' && p.name === 'Avenue des Sapins'));
  assert.ok(s('boulevard tenza').some((p) => p.kind === 'street'));
  assert.equal(s('zzzz').length, 0);
  const h = RES_HOMES[17], r = s(h.address);
  assert.ok(r.some((p) => p.kind === 'home' && p.name === h.address), h.address);
  assert.ok(planRoute({ x: 7, z: 40, heading: Math.PI }, r.find((p) => p.kind === 'home')!), 'a route to a home');
  assert.ok(s('a').length <= 40);
});

test('the nearest of each kind, the street of a point', () => {
  assert.equal(P.nearestPlace(ERABLES.x, ERABLES.z, 'gas')?.id, 'GAS-ER');
  assert.equal(P.nearestPlace(ERABLES.x, ERABLES.z, 'police')?.id, 'POLICE-ER');
  assert.equal(P.streetAt(100, 2), 'Boulevard Tenza');
  assert.ok(P.streetAt(RES.x, RES.z - 300)?.includes('Cèdres'));
});

test('favourites and last destinations: kept per account, bounded, bad data ignored', () => {
  const p = (i: number) => ({ x: i * 10, z: 0, name: `P${i}`, kind: 'pin' });
  let m = N.loadNav('zoe');
  assert.deepEqual(m, { favs: [], recent: [] });
  for (let i = 0; i < 20; i++) m = N.addRecent(N.toggleFav(m, p(i)), p(i));
  assert.equal(m.favs.length, N.MAX_FAVS);
  assert.deepEqual(m.recent.map((r) => r.name), ['P19', 'P18', 'P17', 'P16', 'P15']);
  m = N.addRecent(m, p(16));
  assert.deepEqual(m.recent.map((r) => r.name), ['P16', 'P19', 'P18', 'P17', 'P15']);
  assert.ok(N.isFav(m, p(19)) && !N.isFav(N.toggleFav(m, p(19)), p(19)));
  N.saveNav('zoe', m);
  assert.deepEqual(N.loadNav('zoe'), m);
  assert.deepEqual(N.loadNav(null), { favs: [], recent: [] });
  mem.set('TENZA_NAVICITY_V1:guest', '{"favs":[{"x":"a"},null,{"x":1,"z":2,"name":"ok","kind":"pin"}],"recent":7}');
  assert.equal(N.loadNav(null).favs.length, 1);
  mem.set('TENZA_NAVICITY_V1:guest', 'broken');
  assert.deepEqual(N.loadNav(null), { favs: [], recent: [] });
});

test('the time of a route: the limits, and never faster than the board', () => {
  const city = N.routeLeft([{ x: 0, z: 590 }], 0, 0, 200);
  assert.equal(Math.round(city.m), 590);
  assert.ok(city.s > 40 && city.s < 65, `${city.s}`);
  assert.ok(N.routeLeft([{ x: 0, z: 590 }], 0, 0, 25).s > city.s * 1.9);
  const far = planRoute({ x: 7, z: 40, heading: Math.PI }, P.nearestPlace(ERABLES.x, ERABLES.z, 'gas')!)!;
  const l = N.routeLeft(far.summary, 7, 40, 200);
  assert.ok(l.m > 12_000 && l.s > 400 && l.s < 1800, JSON.stringify(l));
});
console.log(`places: ${n} tests ok`);
