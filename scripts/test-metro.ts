// The metro (npm test): its entrances free on the pavements of every town and
// district, the platforms and trains, the timetable, and the whole trip on
// foot with the game's own physics: down, through the gates, on the train by
// its doors, carried to the next station (round the end of the loop too), off, up.
import assert from 'node:assert/strict';
import '../ai/lab/headless';

const M = await import('../src/data/metro');
const { fullWorld } = await import('../ai/lab/fullWorld');
const { MetroSystem } = await import('../src/game/engine/MetroSystem');
const { buildMetro } = await import('../src/game/world/MetroBuilder');
const { HoverboardPhysics } = await import('../src/game/engine/HoverboardPhysics');
const { CollisionWorld } = await import('../src/game/engine/CollisionSystem');
const W = await import('../src/data/world');
const { PLACES, zoneOf } = await import('../src/data/places');
const { ALL_CHARGERS, chargerRadius } = await import('../src/data/curbChargers');
const { homeAt } = await import('../src/data/residentialLots');
const { RES } = await import('../src/data/residential');
const { blockDoors } = await import('../src/data/cityLots');
const G = await import('../src/data/gasStations');
const D = await import('../src/data/washDrive');
const { t } = await import('../src/utils/i18n');
const THREE = await import('three');

let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
};
console.log('Métro');
const S = M.METRO_STATIONS, N = S.length, B = M.METRO_BOX;
const world = fullWorld();

test('des stations dans chaque ville et quartier, noms et numéros tous différents', () => {
  const zones = new Set(S.map((s) => zoneOf(s)));
  for (const z of ['city', 'erables', 'residential', 'mountain', 'highway'] as const) assert.ok(zones.has(z), `aucune station : ${z}`);
  for (const z of ['city', 'cedres', 'erables'] as const) assert.ok(S.filter((s) => s.zone === z).length >= 2, z);
  assert.equal(new Set(S.map((s) => s.name)).size, N);
  assert.equal(new Set(S.map((s) => s.id)).size, N);
  for (const s of S) assert.equal(s.zone, { city: 'city', erables: 'erables', residential: 'cedres', mountain: 'mont', highway: 'a1' }[zoneOf(s)], s.name);
  assert.equal(PLACES.filter((p) => p.kind === 'metro').length, N);
});

test('les entrées : au niveau du trottoir, hors des rues, des maisons, des portes et des bornes ; la sortie est libre', () => {
  for (const s of S) {
    const g = W.getGroundHeight(s.x, s.z);
    for (let u = M.METRO_ENTRANCE.u0; u <= 4.6; u += 0.4) for (const v of [-1.3, 0, 1.3]) {
      const p = M.metroFront(s, u, v);
      assert.ok(Math.abs(W.getGroundHeight(p.x, p.z) - g) < 0.03, `${s.name} : pas à plat`);
      const k = W.getSurfaceKind(p.x, p.z);
      if (s.zone !== 'mont') assert.ok(k !== 'road' && k !== 'highway', `${s.name} : sur la rue`);
      assert.equal(homeAt(p.x - RES.x, p.z - RES.z), null, `${s.name} : chez quelqu'un`);
    }
    for (const u of [2.3, 3, 4]) {
      const p = M.metroFront(s, u);
      assert.ok(!world.isBlocked(p.x, p.z, 0.4, g), `${s.name} : sortie bouchée`);
    }
    for (const c of ALL_CHARGERS) assert.ok(Math.hypot(c.x - s.x, c.z - s.z) > chargerRadius(c) + 2.5, `${s.name} : sur ${c.name}`);
    assert.ok(world.isBlocked(M.metroFront(s, 0, 0).x, M.metroFront(s, 0, 0).z, 0.3, g), `${s.name} : l'escalier se traverse`);
    const f = M.metroFront(s);
    assert.equal(M.metroEntranceAt(f.x, f.z), S.indexOf(s));
  }
  // The cars of the gas stations and washes drive by without touching a shelter (a van: 2.2 m wide, swinging out in the turns)
  const seg = (p: { x: number; z: number }, a: { x: number; z: number }, b: { x: number; z: number }) => {
    const dx = b.x - a.x, dz = b.z - a.z, k = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
    return Math.hypot(p.x - a.x - dx * k, p.z - a.z - dz * k);
  };
  const ways: { x: number; z: number }[][] = [];
  for (const st of G.GAS_STATIONS) for (const lane of [0, 1]) for (const stop of [0, 1]) for (const pts of [G.gasArrivePath(lane, stop, st.loop?.lane), G.gasLeavePath(lane, stop, st.loop?.lane).pts]) ways.push(pts.map((p) => G.gasToWorld(st, p.x, p.z)));
  for (const st of D.WASH_DRIVES) for (const bay of [0, 1]) ways.push(D.washArrivePath(st, bay), D.washLeavePath(st, bay).pts, D.riderWashIn(st, bay), D.riderWashOut(st, bay).pts);
  for (const s of S) for (const w of ways) for (let i = 1; i < w.length; i++) {
    if (Math.hypot(w[i].x - s.x, w[i].z - s.z) > 60) continue;
    for (let u = M.METRO_ENTRANCE.u0; u <= M.METRO_ENTRANCE.front; u += 0.4) for (const v of [-M.METRO_ENTRANCE.half, 0, M.METRO_ENTRANCE.half]) {
      assert.ok(seg(M.metroFront(s, u, v), w[i - 1], w[i]) > 2.2, `${s.name} : sur le chemin des voitures d'une station-service ou d'un lavage`);
    }
  }
  for (const s of S.filter((q) => q.zone === 'city')) {
    const bx = W.blockCenterOf(s.x), bz = W.blockCenterOf(s.z);
    for (const d of blockDoors(bx, bz)) assert.ok(Math.hypot(d.x - s.x, d.z - s.z) > 3, `${s.name} : devant une porte`);
  }
});

test('le souterrain est à l\'écart de tout, plat, dans le monde', () => {
  for (let i = -1; i <= N - 1; i++) for (const dx of [0, 60]) {
    const x = M.metroCellX(i) + dx;
    if (!M.inMetro(x, M.METRO.z)) continue;
    assert.equal(W.getGroundHeight(x, M.METRO.z), M.METRO.y);
    assert.ok(W.isInsideWorld(x, M.METRO.z) && x > W.WORLD_BOUNDS.minX && M.METRO.z < W.WORLD_BOUNDS.maxZ);
    assert.ok(!W.isInsideWorld(x, M.METRO.z + 60) && !W.isInsideWorld(x, M.METRO.z - 60), 'trop près d\'une route');
  }
  for (const s of S) assert.ok(!M.inMetro(s.x, s.z));
  const p = M.metroStreet(M.metroCellX(3) + 5, M.METRO.z);
  assert.deepEqual([p.x, p.z], [M.metroFront(S[3]).x, M.metroFront(S[3]).z]);
});

test('les horaires : une rame par quai et par station toutes les 22 s, jamais deux au même endroit, sans saut', () => {
  for (const track of [1, -1] as const) {
    for (let c = 1000; c < 1000 + M.METRO_LEG.total * 2; c += 0.1) {
      const xs = Array.from({ length: N }, (_, n) => M.metroTrainX(track, n, c)).sort((a, b) => a - b);
      for (let i = 1; i < N; i++) assert.ok(xs[i] - xs[i - 1] > M.METRO.step - 0.01, 'deux rames trop proches');
      const f = M.metroPhase(track, c);
      assert.ok(f.doors === 0 || f.p === 0, 'portes ouvertes en roulant');
      assert.ok(f.speed <= 19, `trop vite : ${f.speed}`);
    }
    // (one train followed for a whole loop: it goes through every station, and never jumps but at the loop's end)
    const seen = new Set<number>();
    let last = M.metroTrainX(track, 0, 5000), jumps = 0;
    for (let c = 5000; c < 5000 + M.METRO_LEG.total * N; c += 0.05) {
      const x = M.metroTrainX(track, 0, c);
      if (Math.abs(x - last) > 2) jumps++;
      last = x;
      if (M.metroPhase(track, c).doors === 1) seen.add(M.metroCellAt(x));
    }
    assert.equal(seen.size, N);
    assert.equal(jumps, 1);
    assert.ok(M.metroWait(track, 1234.5) <= M.METRO_LEG.total);
  }
});

test('les gens : ils ne traversent ni meuble ni mur, ne sautent pas, montent et descendent portes ouvertes', () => {
  for (const track of [1, -1] as const) {
    const was = new Map<number, { x: number; z: number; ride: boolean }>();
    let on = 0;
    for (let c = 2000; c < 2000 + M.METRO_LEG.total * 3; c += 0.1) {
      const f = M.metroPhase(track, c), list = M.metroPeople(track, 4, c), tx = M.metroCellX(4) + track * f.p * M.METRO.step;
      assert.ok(list.length >= 4 && list.length <= 9, `${list.length} personnes`);
      assert.equal(new Set(list.map((p) => p.id)).size, list.length);
      for (const p of list) {
        const lx = p.x - M.metroCellX(4), lz = p.z - M.METRO.z, ride = p.task === 'ride';
        if (!ride && Math.abs(lz) < B.edge) for (const q of M.METRO_FURNITURE) assert.ok(Math.abs(lx - q.x) > q.hx + 0.1 || Math.abs(lz - q.z) > q.hz + 0.1, `dans un meuble (${q.kind})`);
        if (Math.abs(lz) > B.edge - 0.25 && Math.abs(lz) < M.METRO_TRAIN.in0 - 0.1) assert.ok(f.doors > 0.5, `dans la porte fermée (t ${f.t.toFixed(1)})`);
        if (Math.abs(lz) > B.edge) assert.ok(Math.abs(p.x - tx) < M.METRO_TRAIN.half, 'hors de la rame');
        const o = was.get(p.id);
        if (o && !(ride && f.p > 0)) assert.ok(Math.hypot(p.x - o.x, p.z - o.z) < 0.6 || (o.ride && ride), `saut de ${Math.hypot(p.x - o.x, p.z - o.z).toFixed(2)} m (t ${f.t.toFixed(1)}, ${p.task})`);
        if (o && !o.ride && ride) on++;
      }
      was.clear();
      for (const p of list) was.set(p.id, { x: p.x, z: p.z, ride: p.task === 'ride' });
    }
    assert.ok(on >= 4, `${on} montées`);
  }
});

// --- The whole trip, on foot, with the game's physics ---------------------------------------------
const w = new CollisionWorld(), visuals = buildMetro(new THREE.Scene(), w, { shadows: false });
let now = 0;
const realNow = Date.now;
/** The game's frame on foot underground; walks towards a point. */
function walker(cell: number) {
  const phys = new HoverboardPhysics(w), metro = new MetroSystem(), a = M.metroArrival(cell), k = { money: 20, asked: 0 };
  phys.teleport(a.x, a.z, a.heading);
  const dt = 1 / 30;
  const step = (dx: number, dz: number) => {
    now += dt * 1000;
    const x0 = phys.x, moved = metro.carry(phys);
    visuals.setDoors(metro.clock, phys.x, metro.gateOpen);
    phys.stepWalking(dt, dx, dz, true, false);
    metro.hold(phys);
    if (metro.gates(phys)) {
      k.asked++;
      if (k.money >= M.METRO_FARE) {
        k.money -= M.METRO_FARE;
        metro.ticket = true;
      }
    }
    assert.ok(Math.abs(phys.x - x0 - moved) < 0.5, `un saut (${(phys.x - x0 - moved).toFixed(2)} m, x ${phys.x.toFixed(1)}, ${JSON.stringify(metro.aboard)}, t ${M.metroPhase(1, metro.clock).t.toFixed(2)}, z ${(phys.z - M.METRO.z).toFixed(2)}, moved ${moved.toFixed(2)})`);
    assert.ok(Math.abs(phys.y - M.METRO.y) < 0.15, 'pas sur le sol');
    assert.ok(M.inMetro(phys.x, phys.z) && Math.abs(phys.z - M.METRO.z) < B.wall - 0.5, `dans le mur (x ${phys.x.toFixed(1)}, z ${(phys.z - M.METRO.z).toFixed(2)}, avant ${x0.toFixed(1)}, porté ${moved.toFixed(2)})`);
    if (!metro.aboard) assert.ok(Math.abs(phys.z - M.METRO.z) < B.train0, 'sur la voie');
    else assert.ok(Math.abs(phys.x - M.metroTrainX(metro.aboard.track, metro.aboard.train, metro.clock)) < M.METRO_TRAIN.half, 'hors de la rame');
  };
  const goTo = (tx: () => number, tz: number, max = 40) => {
    for (let i = 0; i < max * 30; i++) {
      const dx = tx() - phys.x, dz = tz - phys.z, d = Math.hypot(dx, dz);
      if (d < 0.25) return true;
      step(dx / d, dz / d);
    }
    return false;
  };
  return { phys, metro, step, goTo, k };
}
/** From the stairs of a station to the next one by a track, and up. */
function trip(cell: number, track: 1 | -1) {
  const k = walker(cell), { phys, metro } = k, cx = M.metroCellX(cell), Z = M.METRO.z;
  assert.ok(k.goTo(() => cx - 19, Z + track * 0.68) && k.goTo(() => cx - 15, Z + track * 0.68), 'les portillons');
  assert.ok(k.goTo(() => cx - 15, Z + track * 3.4) && k.goTo(() => cx - 9, Z + track * 3.4), 'le quai');
  // (the doors shut: against them, still on the platform)
  while (M.metroPhase(track, metro.clock).t < 14 || M.metroPhase(track, metro.clock).t > 15) k.step(0, 0);
  for (let i = 0; i < 60; i++) k.step(0, track);
  assert.ok(!metro.aboard && Math.abs(phys.z - Z) < B.edge, 'portes fermées : on passe');
  // (they open: in, to the middle of the car)
  while (M.metroPhase(track, metro.clock).doors < 1) k.step(0, 0);
  for (let i = 0; i < 45; i++) k.step(0, track);
  assert.ok(metro.aboard && metro.aboard.track === track, 'pas monté');
  // (walking against the walls all along: held in the car)
  let hud = metro.hud(phys.x)!;
  assert.equal(hud.aboard!.next, S[cell].name);
  const next = ((cell + track) % N + N) % N;
  while (M.metroPhase(track, metro.clock).t < M.METRO_LEG.stop + 3) k.step(Math.sin(now / 900), M.metroPhase(track, metro.clock).t > M.METRO_LEG.stop ? -track : track);
  hud = metro.hud(phys.x)!;
  assert.equal(hud.aboard!.next, S[next].name);
  while (M.metroPhase(track, metro.clock).t > M.METRO_LEG.stop) k.step(-0.6, Math.cos(now / 700));
  while (M.metroPhase(track, metro.clock).doors < 1) k.step(0, 0);
  // (the clock's train is where the player is: the next station)
  const nx = () => M.metroCellX(M.metroCellAt(phys.x));
  assert.equal(M.metroStation(M.metroCellAt(phys.x)).id, S[next].id, 'pas à la bonne station');
  const door = M.METRO_TRAIN.doors.reduce((a, b) => (Math.abs(nx() + b - phys.x) < Math.abs(nx() + a - phys.x) ? b : a));
  assert.ok(k.goTo(() => nx() + door, Z + track * 5.5, 4), 'vers la porte');
  for (let i = 0; i < 25; i++) k.step(0, -track);
  assert.equal(metro.aboard, null, 'pas descendu');
  assert.ok(k.goTo(() => nx() - 15, Z + track * 3.4) && k.goTo(() => nx() - 15, Z + track * 0.68) && k.goTo(() => nx() - 19.2, Z + track * 0.68), 'vers les escaliers');
  assert.ok(M.atMetroStairs(phys.x, phys.z));
  assert.deepEqual([k.k.money, metro.ticket], [20 - M.METRO_FARE, false], 'le trajet : payé une fois, ticket fini à la sortie');
  assert.equal(M.metroStation(M.metroCellAt(phys.x)).id, S[next].id);
}
test('le trajet complet à pied, dans les deux sens, et au bout de la boucle', () => {
  now = 1_900_000_000_000;
  Date.now = () => now;
  try {
    for (const [cell, track] of [[0, 1], [5, -1], [N - 1, 1], [0, -1]] as const) trip(cell, track);
  } finally {
    Date.now = realNow;
  }
});

test('le trajet est payant : sans argent on ne passe pas, un ticket reste bon tant qu\'on n\'a pas voyagé, sortir est gratuit', () => {
  now = 1_900_000_500_000;
  Date.now = () => now;
  try {
    const cx = M.metroCellX(4), Z = M.METRO.z, { gates } = M.METRO_STAIRS;
    // (no money: every way is shut, jumped at or not, and the fare is asked once each time one comes)
    for (const way of M.METRO_GATES.ways) {
      const p = walker(4);
      p.k.money = M.METRO_FARE - 0.01;
      p.goTo(() => cx - 19, Z + way * (Math.abs(way) > 1.7 ? 0.5 : 1), 5);
      p.goTo(() => cx - 15, Z + way, 4);
      assert.ok(p.phys.x < cx - gates, `passé sans payer (${way})`);
      assert.equal(p.k.asked, 1);
      assert.ok(!p.metro.ticket && !p.metro.hud(p.phys.x)!.ticket);
    }
    // (paid once: in, out and in again without a ride)
    const p = walker(4), z = Z + 0.675;
    for (let i = 0; i < 2; i++) {
      assert.ok(p.goTo(() => cx - 19, z, 6) && p.goTo(() => cx - 15, z, 6), 'payé : on passe');
      assert.ok(p.goTo(() => cx - 19.4, z, 6), 'sortir est libre');
    }
    assert.deepEqual([p.k.money, p.k.asked, p.metro.ticket], [20 - M.METRO_FARE, 1, true]);
    // (no money left inside: one still gets out)
    const q = walker(7);
    q.phys.teleport(M.metroCellX(7) + 14, z, 0);
    q.k.money = 0;
    q.step(0, 0);
    assert.ok(q.goTo(() => M.metroCellX(7) + 19.4, z, 8), 'bloqué dedans');
    assert.equal(q.k.asked, 0);
  } finally {
    Date.now = realNow;
  }
});

test('les textes en français, anglais, espagnol', () => {
  for (const k of ['metro_down', 'metro_up', 'metro_ticket', 'metro_fare', 'n_metro_paid', 'n_metro_money', 'metro_next', 'metro_doors', 'metro_now', 'metro_way1', 'metro_way2', 'nav_k_metro', 'npc_goal_metro', ...['city', 'a1', 'cedres', 'erables', 'mont'].map((z) => `metro_z_${z}`)]) {
    for (const l of ['fr', 'en', 'es'] as const) assert.notEqual(t(k, l), k, `${l} ${k}`);
  }
});
console.log(`${passed} ok`);
