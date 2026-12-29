// Gas stations (npm test): their blocks are free, the cars' ways keep clear of
// the pumps, posts and shop; the driver's walk; then twelve minutes of city
// round each station: cars turn in, their drivers fill up, they drive off into
// the street, no two cars in each other, nobody stuck; the same in a game
// that follows the host's (shared world), and when it takes the hosting over.
import assert from 'node:assert/strict';

let seed = 4242;
Math.random = () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 4294967296;
};
const ctx2d: object = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? () => ({ width: 10 }) : () => ctx2d), set: () => true });
const el = () => ({ width: 1, height: 1, getContext: () => ctx2d, style: {}, addEventListener: () => {}, removeEventListener: () => {}, setAttribute: () => {} });
(globalThis as unknown as { document: unknown }).document = { createElement: el, createElementNS: () => el() };

const G = await import('../src/data/gasStations');
const { getDistrict } = await import('../src/data/world');
const { blockDoors, blockFootprints } = await import('../src/data/cityLots');
const { ALL_CHARGERS } = await import('../src/data/curbChargers');
const THREE = await import('three');
const { TrafficSystem } = await import('../src/game/engine/TrafficSystem');
const { CAR_DIMS, CAR_TYPES } = await import('../src/game/engine/CarModels');
const { GasLife } = await import('../src/game/engine/GasLife');
const { CollisionWorld } = await import('../src/game/engine/CollisionSystem');
const { buildGasStations } = await import('../src/game/world/GasStationBuilder');
const R = await import('../src/data/residential');
const E = await import('../src/data/erables');
const { homeAt, RES_TREES } = await import('../src/data/residentialLots');
const EL = await import('../src/data/erablesLots');
const { DISTRICT_CHARGERS } = await import('../src/data/districtChargers');
const { DISTRICT_STATIONS } = await import('../src/data/districtStations');
const { speedSignSpots } = await import('../src/game/world/SpeedSignBuilder');
const { RADARS } = await import('../src/data/radars');
const { LANDMARKS } = await import('../src/data/stations');
const { NPC_TRANSLATIONS } = await import('../src/utils/i18n_npc');

let passed = 0;
// (a part of them: npx tsx scripts/test-gas.ts <words of the names>)
const only = process.argv[2] ? new RegExp(process.argv[2]) : null;
const test = (name: string, fn: () => void) => {
  if (only && !only.test(name)) return;
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
};
console.log('Stations-service');

type Pose = { x: number; z: number; heading: number };
/** The four corners and the middles of a car's sides. */
const outline = (p: Pose, w: number, l: number) => {
  const s = Math.sin(p.heading), c = Math.cos(p.heading), out: { x: number; z: number }[] = [];
  for (const a of [-1, -0.5, 0, 0.5, 1]) for (const b of [-1, 0, 1]) out.push({ x: p.x + (a * l / 2) * s + (b * w / 2) * c, z: p.z + (a * l / 2) * c - (b * w / 2) * s });
  return out;
};
const overlap = (a: Pose, da: { w: number; l: number }, b: Pose, db: { w: number; l: number }) => {
  const inside = (p: Pose, d: { w: number; l: number }, q: { x: number; z: number }) => {
    const dx = q.x - p.x, dz = q.z - p.z, s = Math.sin(p.heading), c = Math.cos(p.heading);
    return Math.abs(dx * s + dz * c) < d.l / 2 - 0.15 && Math.abs(dx * c - dz * s) < d.w / 2 - 0.15;
  };
  return outline(a, da.w, da.l).some((q) => inside(b, db, q)) || outline(b, db.w, db.l).some((q) => inside(a, da, q));
};

test('en ville : quatre stations, chacune sur un îlot à elle (pas d’immeuble, pas de porte, pas de borne dans le passage)', () => {
  assert.equal(G.CITY_GAS_STATIONS.length, 4);
  for (const st of G.CITY_GAS_STATIONS) {
    assert.equal(getDistrict(st.x, st.z), 'gas', st.id);
    assert.equal(blockFootprints(st.x, st.z).length, 0, st.id);
    assert.equal(blockDoors(st.x, st.z).length, 0, st.id);
    for (const c of ALL_CHARGERS) {
      const l = G.gasToLocal(st, c.x, c.z);
      assert.ok(!(Math.abs(l.x) < 20 && l.z > -7 && l.z < 8), `${st.id}: ${c.name} in the driveway`);
    }
  }
});

/** What stands along the streets of the districts (world). */
const districtThings = [
  ...DISTRICT_CHARGERS, ...DISTRICT_STATIONS, ...speedSignSpots(), ...RADARS, ...R.RES_LAMPS.map((l) => R.resWorld(l.x, l.z)), ...RES_TREES.map((t) => R.resWorld(t.x, t.z)),
  ...[...EL.erablesLamps(), ...EL.erablesTrees()].map((l) => E.erWorld(l.x, l.z)),
].map((p) => ({ x: p.x, z: p.z }));

test('dans les quartiers : trois aux Cèdres, une aux Érables, sur un terrain libre au bord de l’avenue', () => {
  assert.equal(G.LOOP_GAS_STATIONS.length, 4);
  for (const st of G.LOOP_GAS_STATIONS) {
    const H = 17;
    for (let dx = -H; dx <= H; dx++) for (let dz = -H; dz <= H; dz++) {
      const x = st.x + dx * 0.999, z = st.z + dz * 0.999;
      if (st.id === 'GAS-ER') {
        const l = E.erLocal(x, z);
        assert.ok(E.insideErables(x, z) && !E.onStreet(l.x, l.z, E.ER_WALK) && !EL.houseAt(l.x, l.z) && !EL.inBuilding(l.x, l.z, 2), `${st.id} ${dx},${dz}`);
        assert.ok(!EL.PLACES.some((p) => l.x > p.area.x0 && l.x < p.area.x1 && l.z > p.area.z0 && l.z < p.area.z1), `${st.id} on a place ${dx},${dz}`);
      } else {
        const lx = x - R.RES.x, lz = z - R.RES.z;
        assert.ok(R.insideResidential(x, z) && !R.onResStreet(lx, lz, R.RES_WALK) && !homeAt(lx, lz) && !R.onResStore(lx, lz, 2) && !R.onResStation(lx, lz, 2), `${st.id} ${dx},${dz}`);
        assert.ok(R.onResWash(lx, lz));
        assert.ok(![...R.RES_WASHES_LOCAL, ...R.RES_POLICE_LOCAL].some((s) => Math.abs(s.x - lx) <= H && Math.abs(s.z - lz) <= H), `${st.id} on another site`);
      }
    }
    for (const t of districtThings) assert.ok(Math.abs(t.x - st.x) > H || Math.abs(t.z - st.z) > H, `${st.id}: something at ${(t.x - st.x).toFixed(1)},${(t.z - st.z).toFixed(1)}`);
    // the avenue in front, its lane where the cars are taken from
    const lane = G.gasToWorld(st, st.loop!.lane, 0), kerb = G.gasToWorld(st, st.loop!.kerb - 0.2, 0), road = G.gasToWorld(st, st.loop!.kerb + 0.2, 0);
    assert.equal(G.gasCarHeight(lane.x, lane.z, 0.3), 0);
    const height = st.id === 'GAS-ER' ? E.erablesGroundHeight : R.residentialGroundHeight;
    assert.deepEqual([height(kerb.x, kerb.z), height(road.x, road.z)], [0.3, 0], `${st.id}: kerb`);
  }
  for (const st of G.GAS_STATIONS) assert.ok(LANDMARKS.some((l) => l.id === st.id && Math.hypot(l.x - st.x, l.z - st.z) < 30), `${st.id}: in the GPS`);
});

test('les voitures entrent, s’arrêtent et sortent sans toucher pompes, poteaux ni boutique', () => {
  const world = new CollisionWorld();
  const built = buildGasStations(new THREE.Scene(), world, { shadows: false });
  // (each station's models stand on its block)
  for (const st of G.GAS_STATIONS) {
    const box = new THREE.Box3(), R0 = st.loop ? 21.5 : 20;
    let n = 0;
    for (const m of built.group.children.flatMap((g) => g.children)) {
      if (!(m instanceof THREE.Mesh) || m instanceof THREE.InstancedMesh || m.geometry instanceof THREE.PlaneGeometry || m.position.x !== st.x || m.position.z !== st.z) continue;
      box.union(new THREE.Box3().setFromObject(m));
      n++;
    }
    assert.equal(n, 4, `${st.id}: ${n} meshes`);
    assert.ok(box.min.x > st.x - R0 && box.max.x < st.x + R0 && box.min.z > st.z - R0 && box.max.z < st.z + R0 && box.max.y > 5, `${st.id}: on its block`);
  }
  const near = new Map(G.GAS_STATIONS.map((st) => [st, st.loop ? districtThings.filter((t) => Math.hypot(t.x - st.x, t.z - st.z) < 45) : []]));
  for (const type of CAR_TYPES) for (let lane = 0; lane < 2; lane++) for (let stop = 0; stop < 2; stop++) for (const loop of [undefined, ...new Set(G.LOOP_GAS_STATIONS.map((g) => g.loop!.lane))]) {
    const obstacles = G.gasObstacles(loop !== undefined), sites = G.GAS_STATIONS.filter((g) => g.loop?.lane === loop);
    for (const pts of [G.gasArrivePath(lane, stop, loop), G.gasLeavePath(lane, stop, loop).pts]) {
      for (let i = 0; i + 1 < pts.length; i++) {
        const a = pts[i], b = pts[i + 1], heading = Math.atan2(b.x - a.x, b.z - a.z), n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.4));
        for (let k = 0; k <= n; k++) for (const q of outline({ x: a.x + ((b.x - a.x) * k) / n, z: a.z + ((b.z - a.z) * k) / n, heading }, CAR_DIMS[type].w, CAR_DIMS[type].l)) {
          assert.ok(!obstacles.some((o) => q.x > o.x0 && q.x < o.x1 && q.z > o.z0 && q.z < o.z1), `${type} ${lane}/${stop} at ${q.x.toFixed(1)},${q.z.toFixed(1)}`);
          for (const st of sites) {
            const w = G.gasToWorld(st, q.x, q.z);
            for (const t of near.get(st)!) assert.ok(Math.hypot(t.x - w.x, t.z - w.z) > 0.35, `${st.id} ${type}: something at ${q.x.toFixed(1)},${q.z.toFixed(1)}`);
            assert.ok(!world.isBlocked(w.x, w.z, 0.05, 0.3), `${st.id} ${type} ${lane}/${stop}: collider at ${q.x.toFixed(1)},${q.z.toFixed(1)}`);
          }
        }
      }
    }
  }
});

test('la boutique : on y entre par la porte, on fait le tour des rayons jusqu’à la caisse ; murs et vitrine arrêtent', () => {
  const world = new CollisionWorld();
  buildGasStations(new THREE.Scene(), world, { shadows: false });
  for (const st of G.GAS_STATIONS) {
    const S = G.gasLayout(st).shop, d = S.z1 - S.z0, step = 0.2;
    const free = (u: number, v: number) => { const p = G.gasToWorld(st, u, G.gasShopZ(st, v)); return !world.isBlocked(p.x, p.z, 0.35, 0.3); };
    // (everywhere a rider on foot gets from in front of the door, staying within 1.5 m of the shop)
    const seen = new Set<string>(), key = (i: number, k: number) => `${i},${k}`, todo: [number, number][] = [[-20, -5]];
    while (todo.length) {
      const [i, k] = todo.pop()!, u = i * step, v = k * step;
      if (seen.has(key(i, k)) || u < S.x0 - 1.5 || u > S.x1 + 1.5 || v < -1.5 || v > d + 1.5 || !free(u, v)) continue;
      seen.add(key(i, k));
      todo.push([i + 1, k], [i - 1, k], [i, k + 1], [i, k - 1]);
    }
    const at = (u: number, v: number) => seen.has(key(Math.round(u / step), Math.round(v / step)));
    for (const [u, v] of [[-4, 0], [-4, 1.6], [-7.6, 1.2], [-7.6, 3.2], [-10.1, 2.2], [-1.4, 3], [0, 1.6]]) assert.ok(at(u, v), `${st.id}: ${u},${v} out of reach`);
    // (from outside, only the door goes in: with it shut, nobody inside)
    for (const u of [-9, -7, -1, 1.5]) assert.ok(!at(u, 0.15), `${st.id}: through the glass at ${u}`);
    for (const v of [1, 2, 3]) assert.ok(!at(S.x0 + 0.15, v) && !at(S.x1 - 0.15, v), `${st.id}: through a side wall`);
    for (let u = S.x0; u <= S.x1; u += 0.5) assert.ok(!at(u, d - 0.15), `${st.id}: through the back wall`);
    const c = G.gasClerk(st), l = G.gasToLocal(st, c.x, c.z);
    assert.equal(G.gasShopAt(c.x, c.z), st);
    assert.ok(l.x > 1.15 && l.x < S.x1 - 0.3 && !world.isBlocked(c.x, c.z, 0.3, 0.3), `${st.id}: the clerk in something`);
    const out = G.gasToWorld(st, -4, G.gasShopZ(st, -0.5));
    assert.equal(G.gasShopAt(out.x, out.z), null);
  }
  for (const l of ['fr', 'en', 'es']) assert.ok((NPC_TRANSLATIONS as Record<string, Record<string, string>>)[l].npc_goal_till, l);
});

test('le conducteur : sort, va au réservoir, fait le plein, remonte ; jamais dans la voiture ni dans la pompe', () => {
  for (const type of CAR_TYPES) for (let lane = 0; lane < 2; lane++) for (let stop = 0; stop < 2; stop++) {
    const { w, l } = CAR_DIMS[type], total = G.fuelTime(0);
    let filling = 0, last: { x: number; z: number } | null = null;
    assert.equal(G.gasDriverState(lane, stop, w, l, 0, total), null);
    assert.equal(G.gasDriverState(lane, stop, w, l, total, total), null);
    for (let t = 0; t < total; t += 0.05) {
      const d = G.gasDriverState(lane, stop, w, l, t, total);
      if (!d) { last = null; continue; }
      if (d.filling) filling += 0.05;
      assert.ok(d.z > G.GAS_LANES[lane] + w / 2 + 0.25, 'outside the car');
      assert.ok(d.z < G.GAS_ISLANDS_Z[lane] - 0.31 - 0.25, 'clear of the pump');
      if (last) assert.ok(Math.hypot(d.x - last.x, d.z - last.z) < 0.08, 'walks, does not jump');
      last = d;
    }
    assert.ok(filling > 7, `${type}: ${filling.toFixed(1)} s with the nozzle in`);
  }
  assert.equal(G.fuelTimeOf(12), G.fuelTimeOf(12));
  for (const l of ['fr', 'en', 'es']) assert.ok((NPC_TRANSLATIONS as Record<string, Record<string, string>>)[l].npc_goal_fuel, l);
});

type V = Pose & { id: number; active: boolean; type: keyof typeof CAR_DIMS; speed: number; vanish: number; gas?: { phase: string; t: number; st: unknown }; y?: number };
const cars = (t: InstanceType<typeof TrafficSystem>) => (t as unknown as { vehicles: V[] }).vehicles;

for (const st of G.GAS_STATIONS) {
  test(`${st.name} : douze minutes, des voitures viennent faire le plein et repartent, rien ne se coince`, () => {
    const traffic = new TrafficSystem(new THREE.Scene(), false);
    traffic.setDensity(18, st.loop ? 8 : 0);
    const at = G.gasToWorld(st, 10, 13);
    const player = { x: at.x, z: at.z, heading: 0, speed: 0, mounted: false };
    const life = new GasLife();
    const dt = 1 / 25;
    let hosed = 0, longest = 0, seen = 0, joined = 0;
    const was = new Map<number, string>();
    const since = new Map<number, number>(), ids = new Set<number>();
    for (let i = 0, time = 0; i < 12 * 60 / dt; i++) {
      time += dt;
      traffic.update(dt, time, player);
      life.update(traffic.pumpCars(), (t) => CAR_DIMS[t]);
      if (life.hoses.length) hosed += dt;
      const here = cars(traffic).filter((v) => v.active && v.gas);
      seen = Math.max(seen, here.length);
      for (const v of here) {
        ids.add(v.id);
        const k = v.gas!.phase === 'fuel' ? 0 : (since.get(v.id) ?? 0) + dt;
        since.set(v.id, k);
        longest = Math.max(longest, k);
        if (v.gas!.phase === 'fuel') assert.ok(Math.abs((v.y ?? 0) - 0.3) < 0.06, `on the slab (${v.y})`);
      }
      // (back in the street it carries on, on the ground, without a jump)
      for (const v of cars(traffic)) {
        if (v.active && was.has(v.id) && !v.gas) {
          joined++;
          assert.ok(v.speed > 0.5 && Math.abs(v.y ?? 0) < 0.31, `${st.id}: back in the street at ${v.speed.toFixed(1)} m/s`);
          const q = was.get(v.id)!.split(',').map(Number);
          assert.ok(Math.hypot(v.x - q[0], v.z - q[1]) < 1, `${st.id}: jumps ${Math.hypot(v.x - q[0], v.z - q[1]).toFixed(2)} m back into the street`);
        }
      }
      was.clear();
      for (const v of here) was.set(v.id, `${v.x},${v.z}`);
      if (i % 5) continue;
      for (const a of here) for (const b of cars(traffic)) {
        if (a === b || !b.active || b.vanish > 0 || Math.hypot(a.x - b.x, a.z - b.z) > 7 || (b.gas && b.id < a.id)) continue;
        assert.ok(!overlap(a, CAR_DIMS[a.type], b, CAR_DIMS[b.type]), `${time.toFixed(0)} s: ${a.type} (${a.gas!.phase}) in ${b.type} (${b.gas?.phase ?? 'street'})`);
      }
    }
    const c = traffic.gasCount;
    console.log(`      ${c.in} entrées, ${c.fuelled} pleins, ${c.out} sorties, ${seen} voitures au plus, tuyau sorti ${(100 * hosed / 720).toFixed(0)} % du temps, ${longest.toFixed(0)} s au plus en manœuvre`);
    assert.ok(joined >= 4, `${joined} back in the street`);
    assert.ok(c.in >= 6, `${c.in} turned in`);
    assert.ok(c.out >= 6, `${c.out} drove off`);
    // (the districts are quieter than the city)
    assert.ok(hosed > (st.loop ? 110 : 200), `someone filling up ${hosed.toFixed(0)} s of 720`);
    assert.ok(longest < 75, `${longest.toFixed(0)} s to drive in or out`);
  });
}

test('une voiture de police fait le plein : c’est l’Agent Lucas qui sort, marche jusqu’à la pompe, tient le pistolet et remonte ; les autres ont leur conducteur', () => {
  const life = new GasLife(), st = G.GAS_STATIONS[0], total = G.fuelTime(0.5);
  let out = 0, held = 0;
  for (let t = 0; t <= total; t += 0.1) {
    life.update([{ id: 1, type: 'police', st, lane: 0, stop: 0, t, total }, { id: 2, type: 'suv', st, lane: 1, stop: 0, t, total }], (k) => CAR_DIMS[k]);
    assert.deepEqual(life.people.map((p) => p.role), life.people.length ? ['officer', 'driver'] : []);
    const him = life.people[0];
    if (!him) continue;
    out++;
    assert.equal(him.grip !== undefined, him.reach === true);
    if (!him.grip) continue;
    held++;
    const h = life.hoses[0];
    assert.ok(Math.hypot(him.grip.x - h.bx, him.grip.z - h.bz) < 0.01 && Math.hypot(him.grip.x - him.x, him.grip.z - him.z) < 0.75, 'the nozzle within his reach');
  }
  assert.ok(out > 200 && held > 100, `${out} / ${held}`);
});

for (const st of [G.CITY_GAS_STATIONS[0], G.LOOP_GAS_STATIONS[0]]) test(`partie en ligne (${st.id}) : les mêmes conducteurs chez l’invité ; il reprend la ville sans perdre les voitures aux pompes`, () => {
  const at = G.gasToWorld(st, 10, 13);
  const player = { x: at.x, z: at.z, heading: 0, speed: 0, mounted: false };
  const host = new TrafficSystem(new THREE.Scene(), false), guest = new TrafficSystem(new THREE.Scene(), false);
  host.setDensity(18, 0);
  guest.setDensity(18, 0);
  guest.setShared('puppet');
  const realNow = performance.now.bind(performance);
  let ms = 1000;
  performance.now = () => ms;
  let both = 0, onlyHost = 0;
  const a = new GasLife(), b = new GasLife();
  const dt = 1 / 20;
  for (let i = 0, time = 0; i < 100 / dt; i++) {
    time += dt;
    ms += dt * 1000;
    host.update(dt, time, player);
    if (i % 2 === 0) guest.pushShared(host.exportShared(20000, [player]), ms);
    guest.update(dt, time, player);
    if (time < 40) continue; // (the cars there from the start: their time at the pump is not known)
    a.update(host.pumpCars(), (t) => CAR_DIMS[t]);
    b.update(guest.pumpCars(), (t) => CAR_DIMS[t]);
    for (const p of a.people) {
      const q = b.people.find((o) => o.id === p.id);
      if (q && Math.hypot(q.x - p.x, q.z - p.z) < 0.8) both++;
      else onlyHost++;
    }
  }
  assert.ok(both > 100 && both > onlyHost * 8, `${both} frames the same, ${onlyHost} not`);
  // the host leaves while a car is filling up
  let time = 100;
  for (let k = 0; k < 4000 && guest.pumpCars().length === 0; k++) {
    time += dt;
    ms += dt * 1000;
    host.update(dt, time, player);
    if (k % 2 === 0) guest.pushShared(host.exportShared(20000, [player]), ms);
    guest.update(dt, time, player);
  }
  const before = guest.pumpCars().map((c) => c.id);
  assert.ok(before.length > 0);
  guest.setShared('local');
  guest.update(dt, time, player);
  const after = new Set(guest.pumpCars().map((c) => c.id));
  assert.ok(before.every((id) => after.has(id)), 'still at the pumps');
  performance.now = realNow;
  for (let k = 0; k < 60 / dt; k++) guest.update(dt, (time += dt), player);
  assert.ok(guest.gasCount.out > 0, 'and they drive off after');
});

console.log(`${passed} tests OK`);
