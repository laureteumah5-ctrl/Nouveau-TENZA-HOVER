// Self-service washes in use (npm test): the ways of the cars and of the NPC
// riders through each site keep clear of what stands there; then minutes of
// traffic round a wash in town and one in the Quartier des Cèdres: cars turn in, are
// washed, drive off, never two in a bay nor in the player's, nobody stuck; the
// NPC hoverboarders go and wash their boards too.
import assert from 'node:assert/strict';

let seed = 777;
Math.random = () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 4294967296;
};
const ctx2d: object = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? () => ({ width: 10 }) : () => ctx2d), set: () => true });
const el = () => ({ width: 1, height: 1, getContext: () => ctx2d, style: {}, addEventListener: () => {}, removeEventListener: () => {}, setAttribute: () => {} });
(globalThis as unknown as { document: unknown }).document = { createElement: el, createElementNS: () => el() };

const W = await import('../src/data/washDrive');
const THREE = await import('three');
const { TrafficSystem } = await import('../src/game/engine/TrafficSystem');
const { PedestrianSystem } = await import('../src/game/engine/PedestrianSystem');
const { MountainRiders } = await import('../src/game/engine/MountainRiders');
const { CAR_DIMS, CAR_TYPES } = await import('../src/game/engine/CarModels');
const { CollisionWorld } = await import('../src/game/engine/CollisionSystem');
const { buildCityWashes } = await import('../src/game/world/CityWashBuilder');
const { ALL_CHARGERS } = await import('../src/data/curbChargers');
const { RES_CHARGERS } = await import('../src/data/districtChargers');
const { RES_LAMPS, resWorld } = await import('../src/data/residential');
const { RES_TREES } = await import('../src/data/residentialLots');
const { speedSignSpots } = await import('../src/game/world/SpeedSignBuilder');
const { NPC_TRANSLATIONS } = await import('../src/utils/i18n_npc');

let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
};
console.log('Lavages : voitures et PNJ');

type P = { x: number; z: number };
type Pose = P & { heading: number };
const outline = (p: Pose, w: number, l: number) => {
  const s = Math.sin(p.heading), c = Math.cos(p.heading), out: P[] = [];
  for (const a of [-1, -0.5, 0, 0.5, 1]) for (const b of [-1, 0, 1]) out.push({ x: p.x + ((a * l) / 2) * s + ((b * w) / 2) * c, z: p.z + ((a * l) / 2) * c - ((b * w) / 2) * s });
  return out;
};
const overlap = (a: Pose, da: { w: number; l: number }, b: Pose, db: { w: number; l: number }) => {
  const inside = (p: Pose, d: { w: number; l: number }, q: P) => {
    const dx = q.x - p.x, dz = q.z - p.z, s = Math.sin(p.heading), c = Math.cos(p.heading);
    return Math.abs(dx * s + dz * c) < d.l / 2 - 0.15 && Math.abs(dx * c - dz * s) < d.w / 2 - 0.15;
  };
  return outline(a, da.w, da.l).some((q) => inside(b, db, q)) || outline(b, db.w, db.l).some((q) => inside(a, da, q));
};
/** Every pose along a way. */
const along = (pts: P[], fn: (p: Pose) => void) => {
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1], len = Math.hypot(b.x - a.x, b.z - a.z), n = Math.max(1, Math.ceil(len / 0.4));
    for (let k = 0; k <= n; k++) fn({ x: a.x + ((b.x - a.x) * k) / n, z: a.z + ((b.z - a.z) * k) / n, heading: Math.atan2(b.x - a.x, b.z - a.z) });
  }
};

test('les huit sites : entrer et sortir sans toucher poteaux, laveuses, poubelles, panneaux, lampadaires, arbres ni bornes', () => {
  const world = new CollisionWorld();
  buildCityWashes(new THREE.Scene(), world, { shadows: false });
  const things: P[] = [...ALL_CHARGERS, ...RES_CHARGERS, ...speedSignSpots(), ...RES_LAMPS.map((l) => resWorld(l.x, l.z)), ...RES_TREES.map((t) => resWorld(t.x, t.z))];
  assert.equal(W.WASH_DRIVES.length, 8);
  for (const st of W.WASH_DRIVES) {
    const near = things.filter((t) => Math.hypot(t.x - st.x, t.z - st.z) < 45);
    for (let bay = 0; bay < 3; bay++) {
      const check = (pts: P[], w: number, l: number, what: string) => along(pts, (p) => {
        for (const q of outline(p, w, l)) {
          assert.ok(!world.isBlocked(q.x, q.z, 0.05, 0.3), `${st.id} ${what} bay ${bay}: collider at ${(q.x - st.x).toFixed(1)},${(q.z - st.z).toFixed(1)}`);
          for (const t of near) assert.ok(Math.hypot(t.x - q.x, t.z - q.z) > 0.35, `${st.id} ${what} bay ${bay}: something at ${(q.x - st.x).toFixed(1)},${(q.z - st.z).toFixed(1)}`);
        }
      });
      for (const type of CAR_TYPES) {
        check(W.washArrivePath(st, bay), CAR_DIMS[type].w, CAR_DIMS[type].l, type);
        check(W.washLeavePath(st, bay).pts, CAR_DIMS[type].w, CAR_DIMS[type].l, type);
      }
      check(W.riderWashIn(st, bay), 0.8, 1.8, 'rider');
      check(W.riderWashOut(st, bay).pts, 0.8, 1.8, 'rider');
      const at = W.washBayAt(st.bays[bay].x, st.bays[bay].z);
      assert.ok(at && at.st === st && at.bay === bay);
    }
  }
});

type V = Pose & { id: number; active: boolean; type: keyof typeof CAR_DIMS; speed: number; vanish: number; appear: number; snow?: number; y?: number; gas?: { phase: string; lane: number; st: { id: string } } };
const cars = (t: InstanceType<typeof TrafficSystem>) => (t as unknown as { vehicles: V[] }).vehicles;

for (const st of [W.WASH_DRIVES[0], W.WASH_DRIVES[2], ...W.WASH_DRIVES.filter((d) => d.res)]) {
  const minutes = st.res ? 14 : 10;
  test(`${st.name} : ${minutes} minutes, des voitures se font laver et repartent, rien ne se coince`, () => {
    const traffic = new TrafficSystem(new THREE.Scene(), false);
    traffic.setDensity(18, 8);
    // the player in the last bay: nobody else in it
    const player = { x: st.bays[2].x, z: st.bays[2].z, heading: 0, speed: 0, mounted: true };
    const dt = 1 / 25, since = new Map<number, number>();
    let longest = 0, sprayed = 0;
    for (let i = 0, time = 0; i < (minutes * 60) / dt; i++) {
      time += dt;
      traffic.update(dt, time, player);
      const here = cars(traffic).filter((v) => v.active && v.gas?.st.id === st.id);
      if (traffic.washBusy().size) sprayed += dt;
      for (const v of here) {
        const k = v.gas!.phase === 'fuel' ? 0 : (since.get(v.id) ?? 0) + dt;
        since.set(v.id, k);
        longest = Math.max(longest, k);
        if (v.gas!.phase !== 'out') assert.notEqual(v.gas!.lane, 2, 'in the player\'s bay');
        if (v.gas!.phase === 'fuel') assert.ok(Math.abs((v.y ?? 0) - 0.3) < 0.06, `on the slab (${v.y})`);
      }
      if (i % 5) continue;
      for (const a of here) for (const b of cars(traffic)) {
        if (a === b || !b.active || b.vanish > 0 || Math.hypot(a.x - b.x, a.z - b.z) > 7 || (b.gas && b.id < a.id)) continue;
        assert.ok(!overlap(a, CAR_DIMS[a.type], b, CAR_DIMS[b.type]), `${time.toFixed(0)} s: ${a.type} (${a.gas!.phase}) in ${b.type} (${b.gas?.phase ?? 'street'})`);
      }
    }
    const c = traffic.washCount;
    console.log(`      ${c.in} entrées, ${c.fuelled} lavages, ${c.out} sorties, lavage ${((100 * sprayed) / (minutes * 60)).toFixed(0)} % du temps, ${longest.toFixed(0)} s au plus en manœuvre`);
    assert.ok(c.in >= 3, `${c.in} turned in`);
    assert.ok(c.out >= 3, `${c.out} drove off`);
    assert.ok(longest < 75, `${longest.toFixed(0)} s to drive in or out`);
  });
}

test('un PNJ en hoverboard va au lavage de la ville : il entre, lave sa planche, ressort et reprend sa route', () => {
  for (const l of ['fr', 'en', 'es']) for (const k of ['npc_goal_wash', 'npc_goal_washing']) assert.ok((NPC_TRANSLATIONS as Record<string, Record<string, string>>)[l][k], `${l} ${k}`);
  const st = W.CITY_WASH_DRIVES[0], dt = 1 / 25;
  const player = { x: st.x + 60, z: st.z + 27, heading: 0, speed: 0, mounted: true };
  const traffic = new TrafficSystem(new THREE.Scene(), false), peds = new PedestrianSystem(new THREE.Scene(), false);
  traffic.setDensity(12, 0);
  peds.setTarget(26);
  traffic.setRiderSource(() => peds.getRiders());
  traffic.setPedestrianSource(() => peds.getPositions());
  traffic.setBayQuery((b) => peds.bayTaken(b));
  peds.setBayQuery((b) => traffic.bayTaken(b));
  peds.setVehicleSource(() => traffic.getNearby(player.x, player.z, 230));
  type Ped = P & { id: number; heading: number; y: number; washed?: boolean; walk?: unknown; stay?: { kind: string }; axis: string; road: number };
  const list = () => (peds as unknown as { peds: Ped[] }).peds;
  let time = 0, sent = 0, clash = 0;
  // (each visit counts: the same rider may come again)
  const washed = new Set<number>(), leaving = new Set<number>();
  let back = 0;
  for (let i = 0; i < 540 / dt && back < 4; i++) {
    time += dt;
    traffic.update(dt, time, player);
    peds.update(dt, time, player);
    if (i % 250 === 0 && peds.getBrainStats().now.toWash < 2 && peds.debugGoal('wash', st.x, st.z)) sent++;
    for (const p of list()) {
      if (p.stay?.kind === 'wash') {
        washed.add(p.id);
        leaving.add(p.id);
        const at = W.washBayAt(p.x, p.z);
        assert.ok(at, `washing out of a bay: ${p.x.toFixed(1)},${p.z.toFixed(1)}`);
        assert.ok(peds.washBusy().has(at.st.bays[at.bay].id));
        assert.ok(Math.abs(p.y - 0.3) < 0.08, `on the slab (${p.y})`);
        if (cars(traffic).some((v) => v.active && Math.hypot(v.x - p.x, v.z - p.z) < 1.8)) clash++;
      } else if (!p.walk && leaving.delete(p.id)) back++;
    }
  }
  console.log(`      ${sent} envoyés, ${washed.size} planches lavées, ${back} repartis en ${time.toFixed(0)} s`);
  assert.ok(back >= 3, `${back} back in the street`);
  assert.equal(clash, 0, 'in a bay with a car');
});

for (const st of W.RES_WASH_DRIVES) {
  test(`${st.name} : des PNJ en hoverboard dans les rues, certains au lavage`, () => {
    const dt = 1 / 25, player = { x: st.x + 5, z: st.z + 21, heading: 0, speed: 0, mounted: true };
    const traffic = new TrafficSystem(new THREE.Scene(), false), riders = new MountainRiders(new THREE.Scene(), false);
    traffic.setDensity(18, 8);
    player.x = st.x - 14;
    player.z = st.z + 10;
    traffic.setRiderSource(() => riders.moving());
    traffic.setBayQuery((b) => riders.bayTaken(b));
    riders.setSources((b) => traffic.bayTaken(b), () => traffic.getNearby(player.x, player.z, 330));
    type R = Pose & { id: number; y: number; speed: number; vanish: number; bay?: { phase: string }; link: { len: number } };
    const list = () => (riders as unknown as { riders: R[] }).riders;
    const washed = new Set<number>(), out = new Set<number>(), still = new Map<number, number>();
    let stuck = 0, clash = 0;
    for (let i = 0, time = 0; i < 600 / dt; i++) {
      time += dt;
      traffic.update(dt, time, player);
      riders.update(dt, time, player, true);
      for (const r of list()) {
        if (r.bay?.phase === 'wash') {
          washed.add(r.id);
          assert.ok(W.washBayAt(r.x, r.z), 'in a bay');
        } else if (washed.has(r.id) && !r.bay) out.add(r.id);
        const s = r.speed < 0.2 && r.bay?.phase !== 'wash' && r.vanish <= 0 ? (still.get(r.id) ?? 0) + dt : 0;
        still.set(r.id, s);
        stuck = Math.max(stuck, s);
        if (r.vanish <= 0 && cars(traffic).some((v) => v.active && v.vanish <= 0 && v.appear >= 1 && overlap(r, { w: 0.6, l: 1.5 }, v, CAR_DIMS[v.type]))) clash++;
      }
    }
    console.log(`      ${washed.size} planches lavées, ${out.size} repartis, ${stuck.toFixed(0)} s à l'arrêt au plus, ${(clash * dt).toFixed(1)} s contre une voiture`);
    assert.ok(washed.size >= 2 && out.size >= 1, `${washed.size} washed, ${out.size} out`);
    assert.ok(stuck < 45, `${stuck.toFixed(0)} s stopped`);
    assert.ok(clash * dt < 4, `${(clash * dt).toFixed(1)} s in a car`);
  });
}

console.log(`${passed} tests OK`);
