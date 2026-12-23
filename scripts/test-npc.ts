// The city's people (npm test): everyone dressed their own way (from their
// id, the same in every game), a name and a temper; the doors on the
// facades; walkers routed block by block (each street crossing brings them
// nearer, the person's habits choose between equal ways); riders choosing
// their turns towards where they go, and the way to a kerbside post on its
// side of the street; the TENZA car parks (free blocks, bays on the asphalt,
// ways through that keep off the cars, boards and posts, the rider's board
// into a free bay); then ten minutes of the city with nobody stuck: people
// go in through doors, look at the boards in the stores, unlock their cars,
// charge their boards, and only cross on red for the cars.
import assert from 'node:assert/strict';

// A seeded Math.random (the city's draws), a minimal document (labels drawn on canvases)
let seed = 12345;
Math.random = () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 4294967296;
};
const ctx2d: object = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? () => ({ width: 10 }) : () => ctx2d), set: () => true });
const el = () => ({ width: 1, height: 1, getContext: () => ctx2d, style: {}, addEventListener: () => {}, removeEventListener: () => {}, setAttribute: () => {} });
(globalThis as unknown as { document: unknown }).document = { createElement: el, createElementNS: () => el() };
const mem = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
  key: (i: number) => [...mem.keys()][i] ?? null,
  get length() { return mem.size; },
} as Storage;

const brain = await import('../src/game/engine/NpcBrain');
const { blockDoors, blockFootprints } = await import('../src/data/cityLots');
const parking = await import('../src/data/parking');
const world = await import('../src/data/world');
const store = await import('../src/data/store');
const { CURB_CHARGERS, LOT_CHARGERS, ALL_CHARGERS } = await import('../src/data/curbChargers');
const { lanePos, turnOptions } = await import('../src/game/engine/RiderNav');
const { getSignal } = await import('../src/game/world/signals');
const THREE = await import('three');
const fall = await import('../src/game/engine/FallMotion');
const { PedestrianSystem } = await import('../src/game/engine/PedestrianSystem');
const { TrafficSystem } = await import('../src/game/engine/TrafficSystem');
const { NPC_TRANSLATIONS } = await import('../src/utils/i18n_npc');

let passed = 0;
const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failures.push(name);
    console.log(`  ✗ ${name}\n    ${(e as Error).message.split('\n').join('\n    ')}`);
  }
}

const { BLOCK_COORDS, BLOCK_SIZE, CITY_HALF } = world;
const KINDS = ['walker', 'jogger', 'cyclist', 'hoverboarder'] as const;

console.log('PNJ : des gens uniques, leurs trajets, les parkings TENZA');

await test('tenues : tirées de l’id (les mêmes dans chaque partie), presque toutes différentes, couleurs valides', () => {
  const shirts = new Set<number>(), pants = new Set<number>(), hair = new Set<number>(), skins = new Set<number>(), looks = new Set<string>();
  for (let id = 1; id <= 400; id++) {
    const kind = KINDS[id % 4];
    const o = brain.outfitOf(id, kind);
    assert.deepEqual(o, brain.outfitOf(id, kind), 'deterministic');
    for (const c of [o.skin, o.shirt, o.pants, o.hair, o.sole, o.pack, o.headband, o.helmet, o.bike]) if (c !== null) assert.ok(Number.isInteger(c) && c >= 0 && c <= 0xffffff, `colour ${c}`);
    shirts.add(o.shirt);
    pants.add(o.pants);
    hair.add(o.hair);
    skins.add(o.skin);
    looks.add(`${o.shirt}|${o.pants}|${o.hair}|${o.style}`);
    if (kind === 'cyclist') assert.ok(o.helmet !== null && o.bike !== null, 'cyclists: a helmet and a bike in their colours');
    else assert.ok(o.helmet === null && o.bike === null);
    if (kind !== 'jogger') assert.equal(o.headband, null);
  }
  assert.ok(shirts.size >= 380, `${shirts.size} shirts of 400`);
  assert.ok(pants.size >= 300 && hair.size >= 150 && skins.size >= 200, `pants ${pants.size}, hair ${hair.size}, skin ${skins.size}`);
  assert.equal(looks.size, 400, 'no two dressed the same');
  // bags in many colours; the joggers' headbands
  const packs = new Set<number>(), bands = new Set<number>();
  for (let id = 1; id <= 400; id++) {
    const w = brain.outfitOf(id, 'walker');
    if (w.pack !== null) packs.add(w.pack);
    const j = brain.outfitOf(id, 'jogger');
    if (j.headband !== null) bands.add(j.headband);
  }
  assert.ok(packs.size > 80 && bands.size > 200, `bags ${packs.size}, headbands ${bands.size}`);
});

await test('personnalités : un prénom (différents pour les gens croisés ensemble), un tempérament de chacun', () => {
  const names = new Set<string>();
  for (let id = 100; id < 140; id++) names.add(brain.personaOf(id).name);
  assert.equal(names.size, 40, `${names.size} names for 40 people`);
  assert.equal(new Set(brain.NPC_NAMES).size, brain.NPC_NAMES.length, 'no name twice in the list');
  const pat: number[] = [], bias: number[] = [];
  for (let id = 1; id <= 300; id++) {
    const p = brain.personaOf(id);
    assert.deepEqual(p, brain.personaOf(id));
    assert.ok(p.pace >= 0.82 && p.pace <= 1.22 && p.patience >= 3 && p.patience <= 27 && p.chargeAt >= 0.15 && p.chargeAt <= 0.45);
    pat.push(p.patience);
    bias.push(p.axisBias);
  }
  const spread = (a: number[]) => Math.max(...a) - Math.min(...a);
  assert.ok(spread(pat) > 18 && spread(bias) > 0.9, 'tempers spread out');
});

await test('portes : sur les façades qui donnent sur une rue, la place du trottoir en face', () => {
  let n = 0;
  for (const bx of BLOCK_COORDS) for (const bz of BLOCK_COORDS) {
    const fps = blockFootprints(bx, bz);
    const d = world.getDistrict(bx, bz);
    if (['park', 'plaza', 'store', 'track', 'parking'].includes(d)) assert.equal(fps.length, 0, `${d} ${bx},${bz}`);
    for (const door of blockDoors(bx, bz)) {
      n++;
      const out = door.nx !== 0 ? (door.x - bx) * door.nx : (door.z - bz) * door.nz;
      assert.ok(out >= 11 && out <= 14.01, `door ${out.toFixed(2)} m out`);
      // on the face of one of the block's buildings
      assert.ok(fps.some((f) => (door.nx !== 0
        ? Math.abs(door.x - (f.cx + door.nx * f.w / 2)) < 1e-6 && Math.abs(door.z - f.cz) <= f.d / 2
        : Math.abs(door.z - (f.cz + door.nz * f.d / 2)) < 1e-6 && Math.abs(door.x - f.cx) <= f.w / 2)), 'on a facade');
      // the pavement in front: straight out of the door, the way in crosses no other building
      const r = brain.ringPos(bx, bz, brain.ringUFacing(door));
      const gap = (r.x - door.x) * door.nx + (r.z - door.z) * door.nz;
      assert.ok(gap > 1 && gap < 4.5 && Math.abs((r.x - door.x) * door.nz - (r.z - door.z) * door.nx) < 1e-6, `ring ${gap.toFixed(2)} m straight out`);
      for (let t = 0.05; t <= 1; t += 0.05) {
        const x = door.x + (r.x - door.x) * t, z = door.z + (r.z - door.z) * t;
        assert.ok(!fps.some((f) => Math.abs(x - f.cx) < f.w / 2 - 0.01 && Math.abs(z - f.cz) < f.d / 2 - 0.01), 'clear way out');
      }
    }
  }
  assert.ok(n > 3000, `${n} doors`);
});

await test('trottoir : paramètre ↔ point, coins, sens le plus court', () => {
  for (let u = 0; u < brain.PERIM; u += 3.7) {
    const p = brain.ringPos(90, -150, u);
    assert.ok(Math.abs(brain.ringU(90, -150, p.x, p.z) - u) < 1e-6 || Math.abs(Math.abs(brain.ringU(90, -150, p.x, p.z) - u) - brain.PERIM) < 1e-6, `u ${u}`);
  }
  brain.CORNER_U.forEach((u, i) => {
    const p = brain.ringPos(30, 30, u);
    const [sx, sz] = brain.CORNER_SIGNS[i];
    assert.ok(Math.abs(p.x - (30 + sx * brain.RING)) < 1e-9 && Math.abs(p.z - (30 + sz * brain.RING)) < 1e-9, `corner ${i}`);
  });
  const d = brain.ringDirTo(5, brain.PERIM - 5);
  assert.equal(d.dir, -1);
  assert.ok(Math.abs(d.dist - 10) < 1e-9);
});

await test('itinéraire à pied : chaque rue traversée rapproche, l’arrivée en autant de traversées que de pâtés', () => {
  const rnd = () => Math.random();
  for (let k = 0; k < 400; k++) {
    let bx = BLOCK_COORDS[Math.floor(rnd() * BLOCK_COORDS.length)], bz = BLOCK_COORDS[Math.floor(rnd() * BLOCK_COORDS.length)];
    const tx = BLOCK_COORDS[Math.floor(rnd() * BLOCK_COORDS.length)], tz = BLOCK_COORDS[Math.floor(rnd() * BLOCK_COORDS.length)];
    const p = brain.personaOf(k + 1);
    let u = rnd() * brain.PERIM, steps = 0;
    const need = (Math.abs(tx - bx) + Math.abs(tz - bz)) / BLOCK_SIZE;
    for (;;) {
      const c = brain.planCrossing(bx, bz, tx, tz, u, p, rnd());
      if (!c) break;
      assert.ok(brain.crossingHelps(bx, bz, c.corner, c.along, tx, tz), 'the planned crossing brings them nearer');
      const n = brain.crossTo(bx, bz, c.corner, c.along);
      assert.ok(Math.abs(n.bx) < CITY_HALF && Math.abs(n.bz) < CITY_HALF, 'stays in the city');
      // the light of the crossing: the junction at that corner, the cars crossed run along the other axis
      const j = brain.crossJunction(bx, bz, c.corner, c.along);
      assert.ok(Math.abs(Math.abs(j.ix - bx) - 30) < 1e-9 && Math.abs(Math.abs(j.iz - bz) - 30) < 1e-9);
      bx = n.bx;
      bz = n.bz;
      u = brain.CORNER_U[n.corner];
      steps++;
      assert.ok(steps <= need, 'no detour in the plan');
    }
    assert.equal(steps, need);
    assert.ok(bx === tx && bz === tz);
  }
});

await test('trajets uniques : pour le même trajet en diagonale, des gens différents passent par des rues différentes', () => {
  const ways = new Set<string>();
  for (let id = 1; id <= 60; id++) {
    const p = brain.personaOf(id);
    let bx = -210, bz = -210, u = 0;
    const path: string[] = [];
    for (;;) {
      const c = brain.planCrossing(bx, bz, 150, 150, u, p, brain.hash01(id, 900 + Math.round(bx / 60) * 41 + Math.round(bz / 60)));
      if (!c) break;
      const n = brain.crossTo(bx, bz, c.corner, c.along);
      path.push(c.along);
      bx = n.bx;
      bz = n.bz;
      u = brain.CORNER_U[n.corner];
    }
    ways.add(path.join(''));
  }
  assert.ok(ways.size >= 20, `${ways.size} different ways for 60 people`);
});

await test('destinations : maisons, bureaux, TENZA Store, sa voiture, parc, balade ; les joggeurs courent', () => {
  const kinds = new Map<string, number>();
  for (let i = 0; i < 1200; i++) {
    const p = brain.personaOf(i + 1);
    const bx = BLOCK_COORDS[3 + (i % 14)], bz = BLOCK_COORDS[2 + ((i * 7) % 15)];
    const g = brain.pickWalkGoal('walker', p, bx, bz, Math.random, i % 3 === 0 ? 1 : 0);
    kinds.set(g.kind, (kinds.get(g.kind) ?? 0) + 1);
    assert.ok(Math.abs(g.bx) < CITY_HALF && Math.abs(g.bz) < CITY_HALF);
    if (g.kind === 'home' || g.kind === 'work') {
      assert.ok(g.door && blockDoors(g.bx, g.bz).some((d) => d.x === g.door!.x && d.z === g.door!.z), 'a door of that block');
      assert.equal(world.getDistrict(g.bx, g.bz) === 'residential', g.kind === 'home');
    }
    if (g.kind === 'store') assert.ok(g.store && Math.hypot(g.store.x - bx, g.store.z - bz) < 420 && g.u !== undefined);
    if (g.kind === 'car') assert.ok(g.lot && parking.parkedCars(g.lot).some((c) => c.bay === g.carBay), 'one of the parked cars');
    if (g.kind === 'park') assert.ok(world.isParkBlock(g.bx, g.bz) && (g.laps ?? 0) > 0);
  }
  for (const k of ['home', 'work', 'store', 'car', 'park', 'stroll']) assert.ok((kinds.get(k) ?? 0) > 20, `${k}: ${kinds.get(k) ?? 0}`);
  for (let i = 0; i < 100; i++) assert.ok(['jog', 'park'].includes(brain.pickWalkGoal('jogger', brain.personaOf(i + 1), 90, 90, Math.random).kind));
});

await test('cyclistes et planchistes : à chaque carrefour le virage qui rapproche, chacun à sa façon', () => {
  let turns = 0;
  for (let k = 0; k < 300; k++) {
    const l = { axis: (k % 2 ? 'x' : 'z') as 'x' | 'z', dir: (k % 4 < 2 ? 1 : -1) as 1 | -1, road: 60 * ((k % 9) - 4), laneOff: 11.2 };
    const ix = l.axis === 'x' ? 60 * ((k % 7) - 3) : l.road, iz = l.axis === 'x' ? l.road : 60 * ((k % 7) - 3);
    const opts = turnOptions(l, ix, iz);
    const goal = brain.pickRideGoal(ix, iz, Math.random);
    const p = { ...brain.personaOf(k + 1), wander: 0 };
    const pick = brain.chooseTurn(l, ix, iz, opts, goal, p, 0.99);
    assert.ok(opts.includes(pick));
    const dist = (t: 'straight' | 'left' | 'right') => {
      const n = brain.laneAfter(l, t, ix, iz);
      const fx = n.axis === 'x' ? n.dir : 0, fz = n.axis === 'z' ? n.dir : 0;
      return Math.abs(goal.ix - (ix + fx * 60)) + Math.abs(goal.iz - (iz + fz * 60));
    };
    for (const o of opts) assert.ok(dist(pick) <= dist(o) + 12, 'the chosen way out is about the nearest');
    if (pick !== 'straight') turns++;
  }
  assert.ok(turns > 60, `${turns} turns`);
});

await test('aller recharger : chaque borne de trottoir à droite de sa voie, et on y arrive en roulant de carrefour en carrefour', () => {
  for (const st of CURB_CHARGERS) {
    const a = brain.postApproach(st);
    // the lane passes the post on the right, 1.7 m from the kerb half of the hover lane
    const at = lanePos({ ...a.lane, laneOff: 11.2 }, a.s, 1.7);
    assert.ok(Math.hypot(at.x - st.x, at.z - st.z) < 1e-6, `${st.id}: post on the right of its lane`);
    // the junction it is reached from, then the post before the next junction
    const along = a.lane.axis === 'x' ? a.ix : a.iz;
    assert.ok((a.s - along) * a.lane.dir > 0 && (a.s - along) * a.lane.dir < 60, `${st.id}: after its junction`);
    assert.equal(a.lane.axis === 'x' ? a.iz : a.ix, a.lane.road);
  }
  // riding there: junction after junction, they reach the post's junction and turn onto its street
  let reached = 0;
  for (let k = 0; k < 120; k++) {
    let l = { axis: (k % 2 ? 'x' : 'z') as 'x' | 'z', dir: (k % 4 < 2 ? 1 : -1) as 1 | -1, road: 60 * ((k % 13) - 6), laneOff: 11.2 };
    let at = 60 * ((k % 11) - 5);
    const g = brain.pickChargeGoal(l.axis === 'x' ? at : l.road, l.axis === 'x' ? l.road : at, 900)!;
    const p = brain.personaOf(k + 7);
    for (let n = 0; n < 40; n++) {
      const ix = l.axis === 'x' ? at + l.dir * 60 : l.road, iz = l.axis === 'x' ? l.road : at + l.dir * 60;
      if (Math.abs(ix) > 540 || Math.abs(iz) > 540) break;
      const opts = turnOptions(l, ix, iz);
      if (!opts.length) break;
      const t = brain.chooseTurn(l, ix, iz, opts, g, p, brain.hash01(k, n));
      const nl = brain.laneAfter(l, t, ix, iz);
      l = { ...nl, laneOff: 11.2 };
      at = l.axis === 'x' ? ix : iz;
      if (ix === g.ix && iz === g.iz && l.axis === g.lane!.axis && l.dir === g.lane!.dir && l.road === g.lane!.road) {
        reached++;
        break;
      }
    }
  }
  assert.equal(reached, 120, `${reached} of 120 reach their post`);
});

await test('parkings TENZA : un par magasin de la ville (pas au petit magasin des Érables), sur le pâté à côté, libre, dans la ville', () => {
  assert.equal(parking.TENZA_LOTS.length, store.CITY_STORES.length);
  assert.ok(store.CITY_STORES.length < store.TENZA_STORES.length);
  for (const lot of parking.TENZA_LOTS) {
    assert.equal(world.getDistrict(lot.x, lot.z), 'parking');
    assert.ok(BLOCK_COORDS.includes(lot.x) && BLOCK_COORDS.includes(lot.z) && Math.abs(lot.x) < CITY_HALF - 30 && Math.abs(lot.z) < CITY_HALF - 30);
    assert.equal(Math.hypot(lot.x - lot.store.x, lot.z - lot.store.z), 60);
    for (const st of store.CITY_STORES) {
      assert.ok(!(st.x === lot.x && st.z === lot.z), 'not a store');
      const t = store.trackBlock(st);
      assert.ok(!(Math.abs(t.x - lot.x) < 1 && Math.abs(t.z - lot.z) < 1), 'not a test track');
    }
    // the frame: local (0, 0) is the block centre, its +z faces the same street as the store's door
    const f = parking.lotToWorld(lot, 0, 10), s = store.toWorld(lot.store, 0, 10);
    assert.ok(Math.abs((f.x - lot.x) - (s.x - lot.store.x)) < 1e-9 && Math.abs((f.z - lot.z) - (s.z - lot.store.z)) < 1e-9);
  }
  assert.ok(parking.lotAt(parking.TENZA_LOTS[0].x + 10, parking.TENZA_LOTS[0].z - 10) === parking.TENZA_LOTS[0]);
});

await test('parkings TENZA : places sur le bitume, chemins à pied qui évitent voitures, planches, bornes et lampadaires', () => {
  const H = parking.LOT_HALF;
  for (const b of parking.CAR_BAYS) assert.ok(Math.abs(b.x) + parking.CAR_BAY.w / 2 <= H + 1e-9 && Math.abs(b.z) + parking.CAR_BAY.l / 2 <= H);
  for (const b of parking.BOARD_BAYS) assert.ok(Math.abs(b.x) + parking.BOARD_BAY.w / 2 <= H && Math.abs(b.x) - parking.BOARD_BAY.w / 2 >= parking.WALKWAY_HALF);
  // no two car bays overlap, nor a car bay a board bay
  for (let i = 0; i < parking.CAR_BAYS.length; i++) for (let j = i + 1; j < parking.CAR_BAYS.length; j++) {
    const a = parking.CAR_BAYS[i], b = parking.CAR_BAYS[j];
    assert.ok(Math.abs(a.x - b.x) >= parking.CAR_BAY.w - 1e-9 || Math.abs(a.z - b.z) >= parking.CAR_BAY.l);
  }
  parking.CAR_BAYS.forEach((_, i) => assert.ok(parking.lotWalkClear(parking.walkToCar(i), i), `walk to car bay ${i}`));
  parking.BOARD_BAYS.forEach((_, i) => assert.ok(parking.lotWalkClear(parking.walkToBoard(i)), `walk to board bay ${i}`));
  // the cars parked: the same in every game, only in bays, some bays free
  for (const lot of parking.TENZA_LOTS) {
    const cars = parking.parkedCars(lot);
    assert.deepEqual(cars, parking.parkedCars(lot));
    assert.ok(cars.length >= 4 && cars.length < parking.CAR_BAYS.length, `${lot.id}: ${cars.length} cars`);
    assert.equal(new Set(cars.map((c) => c.bay)).size, cars.length);
  }
});

await test('parkings TENZA : ta planche va dans une place libre (jamais sur une planche déjà garée) ; deux bornes par parking', () => {
  for (const lot of parking.TENZA_LOTS) {
    const taken = parking.takenBays(lot);
    for (const b of parking.BOARD_BAYS) {
      const w = parking.lotToWorld(lot, b.x, b.z + 1.5);
      assert.ok(parking.atLotBays(lot, w.x, w.z), 'on the bays');
      const free = parking.nearestFreeBay(lot, w.x, w.z, taken);
      if (free) {
        assert.ok(!taken.has(free.bay));
        assert.ok(Math.hypot(free.x - w.x, free.z - w.z) <= parking.BAY_REACH);
        assert.ok(Math.abs(free.heading - parking.lotHeading(lot, 0)) < 1e-9, 'nose to the street');
      }
    }
    const mid = parking.lotToWorld(lot, 0, -2);
    assert.ok(!parking.atLotBays(lot, mid.x, mid.z), 'the aisle is not a hoverboard bay');
  }
  assert.equal(LOT_CHARGERS.length, parking.TENZA_LOTS.length * 2);
  for (const c of LOT_CHARGERS) {
    assert.ok(ALL_CHARGERS.includes(c) && c.type === 'curb');
    const lot = parking.lotAt(c.x, c.z)!;
    const l = parking.lotToLocal(lot, c.x, c.z);
    assert.ok(Math.abs(l.x) > parking.WALKWAY_HALF && Math.abs(l.x) < 2.6, 'between the walkway and the first bay');
  }
});

await test('parkings TENZA : les voitures sortent en marche arrière, rejoignent la voie de la rue ; d’autres entrent se garer', () => {
  const cars = parking.CAR_BAYS;
  // a car (2 × 4.6 m) along the way, its body turned with it, never overlaps a car parked in another bay
  type Box = { x: number; z: number; h: number; w: number; l: number };
  const corners = (b: Box) => {
    const fx = Math.sin(b.h), fz = Math.cos(b.h), rx = -fz, rz = fx;
    return [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([a, c]) => ({ x: b.x + fx * (a * b.l) / 2 + rx * (c * b.w) / 2, z: b.z + fz * (a * b.l) / 2 + rz * (c * b.w) / 2 }));
  };
  const overlap = (a: Box, b: Box) => {
    const ca = corners(a), cb = corners(b);
    for (const h of [a.h, a.h + Math.PI / 2, b.h, b.h + Math.PI / 2]) {
      const ax = Math.sin(h), az = Math.cos(h);
      const pa = ca.map((q) => q.x * ax + q.z * az), pb = cb.map((q) => q.x * ax + q.z * az);
      if (Math.max(...pa) < Math.min(...pb) + 0.05 || Math.max(...pb) < Math.min(...pa) + 0.05) return false;
    }
    return true;
  };
  const clearOfOthers = (pts: { x: number; z: number; h: number }[], own: number) => {
    for (const q of pts) for (let j = 0; j < cars.length; j++) {
      if (j === own) continue;
      assert.ok(!overlap({ ...q, w: 2, l: 4.6 }, { x: cars[j].x, z: cars[j].z, h: cars[j].h, w: 2, l: 4.6 }), `bay ${own}: clear of the car in bay ${j} (${q.x.toFixed(1)}, ${q.z.toFixed(1)})`);
    }
  };
  const dense = (pts: { x: number; z: number }[]) => {
    const out: { x: number; z: number; h: number }[] = [];
    for (let i = 1; i < pts.length; i++) {
      const h = Math.atan2(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
      for (let t = 0; t < 1; t += 0.1) out.push({ x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * t, z: pts[i - 1].z + (pts[i].z - pts[i - 1].z) * t, h });
    }
    return out;
  };
  cars.forEach((b, i) => {
    const out = parking.leavePath(i);
    assert.deepEqual(out.pts[0], { x: b.x, z: b.z }, 'from its bay');
    const end = out.pts[out.pts.length - 1], before = out.pts[out.pts.length - 2];
    assert.ok(Math.abs(end.x - parking.EXIT_LANE_X) < 1e-9 && end.z > before.z, 'into the near lane, going along the car park');
    assert.ok(out.rev > 3 && out.hold > 0 && Math.abs(out.pts[out.hold].x - parking.EXIT_HOLD_X) < 1e-9, 'backs out, waits at the kerb');
    clearOfOthers(dense(out.pts), i);
    const inn = parking.arrivePath(i);
    const last = inn.pts[inn.pts.length - 1];
    assert.ok(Math.abs(last.x - b.x) < 1e-9 && Math.abs(last.z - b.z) < 1e-9, 'into its bay');
    assert.ok(Math.abs(inn.pts[0].x - parking.EXIT_LANE_X) < 1e-9 && inn.pts[0].z === inn.start, 'from the near lane');
    // nose first: the last move points the way the car parks
    const h = Math.atan2(last.x - inn.pts[inn.pts.length - 2].x, last.z - inn.pts[inn.pts.length - 2].z);
    assert.ok(Math.abs(Math.atan2(Math.sin(h - b.h), Math.cos(h - b.h))) < 0.35, `bay ${i}: nose first`);
    clearOfOthers(dense(inn.pts), i);
    // in the aisle, going out and coming in keep to their own halves
    for (const q of dense(out.pts)) if (q.x > b.x + 5 && q.x < parking.EXIT_HOLD_X) assert.ok(q.z > parking.AISLE.z + 0.5, 'out: its half');
    for (const q of dense(inn.pts)) if (q.x < parking.EXIT_HOLD_X && q.x > b.x + 4) assert.ok(q.z < parking.AISLE.z - 0.5, 'in: its half');
  });
  // the lane they join is a lane of a city street, out of the junctions
  for (const lot of parking.TENZA_LOTS) {
    const p = parking.leavePath(0).pts;
    const a = parking.lotToWorld(lot, p[p.length - 2].x, p[p.length - 2].z), e = parking.lotToWorld(lot, p[p.length - 1].x, p[p.length - 1].z);
    const alongX = Math.abs(e.x - a.x) > Math.abs(e.z - a.z);
    const road = alongX ? Math.round(e.z / 60) * 60 : Math.round(e.x / 60) * 60;
    const lane = Math.abs((alongX ? e.z : e.x) - road);
    assert.ok(Math.abs(lane - world.LANE_OUTER_CENTER) < 1e-6, `${lot.id}: outer lane (${lane.toFixed(2)})`);
    assert.ok(Math.abs(road) < CITY_HALF, 'a street inside the city');
    const s = alongX ? e.x : e.z;
    const toJunction = Math.abs(s - Math.round(s / 60) * 60);
    assert.ok(toJunction > world.ROAD_HALF + 4, `${lot.id}: joins ${toJunction.toFixed(1)} m from the junction`);
  }
});

await test('magasin : les gens entrent par la porte et regardent les planches dans les allées (loin des tables, vitrines, studio)', () => {
  const spots = new Set<string>();
  for (let k = 0; k < 400; k++) {
    const b = brain.browseSpot(Math.random);
    const pts = [{ x: 0, z: brain.RING }, { x: 0, z: 11.2 }, { x: 0, z: store.STORE_FRONT + 0.4 }, ...b.pts];
    spots.add(b.pts.map((q) => `${q.x.toFixed(1)}`).join('|'));
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], c = pts[i];
      for (let t = 0; t <= 1; t += 0.02) {
        const x = a.x + (c.x - a.x) * t, z = a.z + (c.z - a.z) * t;
        // through the doorway (no wall), inside from there on
        if (z < store.STORE_FRONT + 0.3 && z > store.IN_FRONT - 0.3) assert.ok(Math.abs(x) < store.DOOR_HALF - 0.3, 'through the door');
        if (z < store.IN_FRONT - 0.3) assert.ok(store.insideStoreLocal(x, z, 0.3), `inside (${x.toFixed(1)}, ${z.toFixed(1)})`);
        for (const tb of store.TABLES) assert.ok(!(Math.abs(x - tb.x) < tb.w / 2 + 0.2 && Math.abs(z - tb.z) < tb.d / 2 + 0.2), 'clear of the tables');
        for (const sp of store.SHOWCASE_SPOTS) assert.ok(Math.hypot(x - sp.x, z - sp.z) > store.PLINTH_R + 0.25, 'clear of the showcases');
        assert.ok(Math.hypot(x - store.STUDIO.x, z - store.STUDIO.z) > store.STUDIO.r + 0.3, 'clear of the studio');
      }
    }
    // facing a table (or a showcase) from where they stand
    const end = b.pts[b.pts.length - 1];
    const fx = Math.sin(b.heading), fz = Math.cos(b.heading);
    const look = { x: end.x + fx * 1.2, z: end.z + fz * 1.2 };
    assert.ok(store.TABLES.some((tb) => Math.abs(look.x - tb.x) < tb.w / 2 + 0.5 && Math.abs(look.z - tb.z) < tb.d / 2) || store.SHOWCASE_SPOTS.some((sp) => Math.hypot(look.x - sp.x, look.z - sp.z) < 2.4), `looking at the boards from (${end.x}, ${end.z.toFixed(1)})`);
  }
  assert.ok(spots.size >= 5, 'several places to look');
});

await test('prénoms et corps : Emma est une fille, Hugo un garçon, la coiffure va avec, en ville comme dans la boutique', () => {
  const women = ['Emma', 'Léa', 'Priya', 'Fatou', 'Olga'], men = ['Hugo', 'Noah', 'Kofi', 'Tariq', 'Paul'];
  let f = 0;
  for (const n of brain.FEMALE_NAMES) assert.ok(brain.NPC_NAMES.includes(n), `${n} is in the list`);
  for (let id = 1; id <= 400; id++) {
    const name = brain.personaOf(id).name;
    const o = brain.outfitOf(id, KINDS[id % 4]);
    assert.equal(o.body, brain.FEMALE_NAMES.has(name) ? 'f' : 'm', name);
    if (women.includes(name)) assert.equal(o.body, 'f', name);
    if (men.includes(name)) assert.equal(o.body, 'm', name);
    if (o.style === 'long' || o.style === 'bun') assert.equal(o.body, 'f', `${name}: ${o.style}`);
    if (o.style === 'short' || o.style === 'cap') assert.equal(o.body, 'm', `${name}: ${o.style}`);
    if (o.body === 'f') f++;
  }
  assert.ok(f > 150 && f < 250, `${f} women of 400`);
});

await test('chute : le corps bascule de plus en plus vite, touche le sol, y reste, se relève par les genoux ; sur le ventre ou le dos selon le choc', () => {
  const total = 3.6;
  const tg = fall.groundTime(1.9);
  assert.ok(tg > 0.35 && tg < 0.9 && fall.groundTime(3.2) < tg, `ground after ${tg} s`);
  let last = 0;
  for (let t = 0; t < tg; t += 0.02) {
    const f = fall.fallFrame(t, total, 0.5);
    assert.ok(f.tip >= last - 1e-6, 'never back up on the way down');
    last = f.tip;
  }
  // (faster at the end than at the start)
  const tip = (t: number) => fall.fallFrame(t, total, 0.5).tip;
  assert.ok(tip(tg) - tip(tg - 0.1) > 1.5 * (tip(0.1) - tip(0)), 'gravity speeds it up');
  for (let t = tg + 0.4; t < total - fall.RISE_SEC; t += 0.05) assert.ok(tip(t) > 0.97, `lying at ${t}`);
  const up = fall.fallFrame(total - 0.7, total, 0.5);
  assert.ok(up.kneel > 0.5 && up.tip < 0.1, 'on the knees');
  const end = fall.fallFrame(total, total, 0.5);
  assert.ok(end.tip < 1e-6 && end.kneel < 1e-6 && end.crumple < 1e-6, 'standing at the end');
  assert.equal(fall.fallDirection(0, 0, 1).back, false, 'pushed from behind: on the front');
  assert.equal(fall.fallDirection(0, 0, -1).back, true, 'pushed from the front: on the back');
});

await test('collisions : un PNJ heurté par moi, par un autre joueur ou par un autre PNJ tombe ; on ne le reheurte pas au sol', () => {
  type P = { id: number; kind: string; x: number; y: number; z: number; heading: number; speed: number; v: number; stumble: number; stumbleMax: number; fallBack?: boolean; stay?: unknown; bumped?: number };
  const make = () => {
    const peds = new PedestrianSystem(new THREE.Scene(), false);
    peds.setTarget(10);
    for (let i = 0; i < 40; i++) peds.update(1 / 30, i / 30, { x: 60, z: -20 });
    const inner = peds as unknown as { peds: P[]; collideNpcs(): void };
    inner.peds = inner.peds.filter((p) => p.kind === 'walker').slice(0, 2);
    assert.equal(inner.peds.length, 2);
    for (const p of inner.peds) Object.assign(p, { stumble: 0, stumbleMax: 0, stay: undefined, y: 0, speed: 1.4, heading: 0, bumped: undefined });
    return { peds, inner, a: inner.peds[0], b: inner.peds[1] };
  };
  const body = (x: number, z: number, vx: number, vz: number) => ({ x, y: 0, z, vx, vz }) as never;
  {
    // riding into them from the front at 6 m/s: on the back
    const { peds, a, b } = make();
    Object.assign(a, { x: 0, z: 0 });
    Object.assign(b, { x: 50, z: 0 });
    const v = peds.collidePlayer(body(0, 0.6, 0, -6), true);
    assert.ok(v > 6 && a.stumble > 2 && a.fallBack === true && b.stumble === 0, `${v} ${a.stumble}`);
    const t = a.stumble;
    peds.collidePlayer(body(0, 0.3, 0, -6), true);
    assert.equal(a.stumble, t, 'not hit again on the ground');
    assert.equal(peds.bumpStats.byPlayer, 1);
    // standing there while they walk into me: a stagger only; a storey above: nothing
    Object.assign(b, { x: 0, z: 10 });
    peds.collidePlayer(body(0, 10.4, 0, 0), false);
    assert.ok(b.stumble > 0 && b.stumbleMax < 1);
    b.stumble = 0;
    peds.collidePlayer({ x: 0, y: 4, z: 10.4, vx: 0, vz: -6 } as never, true);
    assert.equal(b.stumble, 0);
  }
  {
    // another player, from behind: on the front
    const { peds, a, b } = make();
    Object.assign(a, { x: 0, z: 0 });
    Object.assign(b, { x: 50, z: 0 });
    peds.collideOthers([{ x: 0, y: 0, z: -0.6, heading: 0, speed: 7, riding: true }]);
    assert.ok(a.stumble > 2 && a.fallBack === false && peds.bumpStats.byOthers === 1);
  }
  {
    // a rider into a walker: both down
    const { peds, inner, a, b } = make();
    Object.assign(a, { x: 0, z: 0 });
    Object.assign(b, { x: 0, z: -0.5, kind: 'cyclist', v: 5, heading: 0 });
    inner.collideNpcs();
    assert.ok(a.stumble > 2 && b.stumble > 2 && peds.bumpStats.byNpc === 2, `${a.stumble} ${b.stumble}`);
  }
});

await test('dix minutes de trottoirs : les gens s’évitent, quelques distraits se cognent et tombent, pas plus', () => {
  const peds = new PedestrianSystem(new THREE.Scene(), false);
  peds.setTarget(70);
  for (let i = 0, time = 0; i < 30 * 600; i++) {
    time += 1 / 30;
    peds.update(1 / 30, time, { x: 60 + Math.sin(time / 40) * 40, z: -20 });
  }
  const n = peds.bumpStats.byNpc;
  assert.ok(n >= 4 && n < 240, `${n} falls in ten minutes`);
});

await test('les gens se cognent au décor et aux voitures : ils contournent ce qu’ils voient, quelques-uns non ; au klaxon derrière, une planche accélère un peu puis ralentit, ou change de voie', async () => {
  const { CollisionWorld } = await import('../src/game/engine/CollisionSystem');
  const { buildCity } = await import('../src/game/world/CityBuilder');
  const cw = new CollisionWorld();
  buildCity(new THREE.Scene(), cw, { shadows: false, skyline: false });
  const traffic = new TrafficSystem(new THREE.Scene(), false), peds = new PedestrianSystem(new THREE.Scene(), false);
  traffic.setDensity(30, 10);
  peds.setTarget(70);
  peds.setScenery(cw);
  const player = { x: 60, z: -20, heading: 0, speed: 0, mounted: false };
  traffic.setPedestrianSource(() => peds.getPositions());
  traffic.setRiderSource(() => peds.getRiders());
  peds.setVehicleSource(() => traffic.getNearby(player.x, player.z, 230));
  type P = { id: number; kind: string; x: number; z: number; y: number; v: number; cruise: number; heading: number; hurryT?: number; shift?: number; walk?: unknown; stay?: unknown };
  const inner = peds as unknown as { peds: P[] };
  let seen = 0, inside = 0, faster = 0, eased = 0, slid = 0, jumps = 0;
  const last = new Map<number, { x: number; z: number }>();
  const dt = 1 / 30;
  for (let i = 0, time = 0; i < 30 * 200; i++) {
    time += dt;
    traffic.update(dt, time, player);
    peds.update(dt, time, player);
    for (const p of inner.peds) {
      if (p.hurryT !== undefined && p.v > p.cruise + 0.5 && p.v < p.cruise + 3) faster++;
      if ((p.hurryT ?? 0) > 5 && p.v < p.cruise * 0.92) eased++;
      if (p.shift) slid++;
      if (p.kind === 'walker' && !p.walk) {
        const l = last.get(p.id);
        if (l && Math.hypot(p.x - l.x, p.z - l.z) > 0.8) jumps++;
        last.set(p.id, { x: p.x, z: p.z });
      } else last.delete(p.id);
      if (i % 10 || p.walk || p.stay) continue;
      seen++;
      if (cw.isBlocked(p.x, p.z, 0.05, p.y + 0.3)) inside++;
    }
    if (i % 200 === 0) for (const p of inner.peds.filter((q) => q.kind === 'hoverboarder' && q.v > 2).slice(0, 3)) peds.hearHorn(p.x - Math.sin(p.heading) * 8, p.z - Math.cos(p.heading) * 8);
  }
  const b = peds.bumpStats;
  assert.ok(b.byThings >= 3 && b.byThings < 90, `${b.byThings} bumps into the scenery`);
  assert.ok(b.byCars < 40, `${b.byCars} bumps with cars`);
  assert.ok(inside / seen < 0.004, `${inside} of ${seen} inside a wall`);
  assert.ok(jumps <= 6, `${jumps} jumps on the pavement`);
  assert.ok(peds.hornStats.hurried > 3 && faster > 30 && eased > 10, `hurried ${peds.hornStats.hurried}, ${faster} / ${eased}`);
  assert.ok(peds.hornStats.movedOver >= 1 && slid > 20, `changed lane ${peds.hornStats.movedOver}, ${slid}`);
});

await test('carrefour : des vélos et des planches qui s’attendent les uns les autres finissent par passer', () => {
  const was = seed;
  // (draws that had riders stopped for good in a junction: each one before the other, or both turning left)
  for (const draw of [21, 65, 68, 78]) {
    seed = draw;
    const peds = new PedestrianSystem(new THREE.Scene(), false);
    peds.setTarget(70);
    const inner = peds as unknown as { peds: { id: number; kind: string; x: number; z: number; stumble: number }[] };
    const last = new Map<number, { x: number; z: number; t: number }>();
    let longest = 0;
    for (let i = 0; i < 30 * 180; i++) {
      const time = i / 30;
      peds.update(1 / 30, time, { x: 60 + Math.sin(time / 40) * 40, z: -20 });
      for (const p of inner.peds) {
        if (p.kind !== 'cyclist' && p.kind !== 'hoverboarder') continue;
        const l = last.get(p.id);
        if (!l || Math.hypot(p.x - l.x, p.z - l.z) > 0.5) last.set(p.id, { x: p.x, z: p.z, t: time });
        else if (p.stumble <= 0) longest = Math.max(longest, time - l.t);
      }
    }
    assert.ok(longest < 60, `draw ${draw}: a rider stood still ${longest.toFixed(0)} s`);
  }
  seed = was;
});

await test('dix minutes de ville : personne ne reste bloqué, ils entrent, achètent, repartent en voiture, rechargent, traversent au rouge des voitures', () => {
  const peds = new PedestrianSystem(new THREE.Scene(), false);
  peds.setTarget(70);
  let unlocks = 0;
  peds.onCarUnlock = () => unlocks++;
  const inner = peds as unknown as { peds: { id: number; kind: string; x: number; z: number; crossing: { fx: number; fz: number; tx: number; tz: number; t: number } | null; stay?: { kind: string }; stumble: number; bx: number; bz: number }[] };
  const player = { x: 60, z: -20 };
  const dt = 1 / 30;
  const last = new Map<number, { x: number; z: number; t: number }>();
  const crossingSeen = new Set<number>();
  let longest = 0, nan = 0, badCross = 0, crossings = 0;
  // (few boards run low near the player: when none did in ten minutes, riders are sent to a post, up to ten minutes more)
  for (let i = 0, time = 0; i < 30 * 600 || (i < 30 * 1200 && peds.getBrainStats().charged === 0); i++) {
    time += dt;
    // the player moves a little round the store and its car park
    player.x = 60 + Math.sin(time / 40) * 40;
    if (i >= 30 * 600 && i % 900 === 0) peds.debugGoal('charge', player.x, player.z);
    peds.update(dt, time, player);
    for (const p of inner.peds) {
      if (!Number.isFinite(p.x) || !Number.isFinite(p.z)) nan++;
      const l = last.get(p.id);
      if (!l || Math.hypot(p.x - l.x, p.z - l.z) > 0.5) last.set(p.id, { x: p.x, z: p.z, t: time });
      else if (p.stumble <= 0) longest = Math.max(longest, time - l.t);
      if (p.crossing && !crossingSeen.has(p.id * 1e6 + Math.round(p.crossing.fx * 7 + p.crossing.fz * 13))) {
        crossingSeen.add(p.id * 1e6 + Math.round(p.crossing.fx * 7 + p.crossing.fz * 13));
        crossings++;
        // just started: the cars crossed have the red light
        const c = p.crossing;
        const alongX = Math.abs(c.tx - c.fx) > Math.abs(c.tz - c.fz);
        const ix = alongX ? Math.round((c.fx + c.tx) / 2 / 60) * 60 : Math.round(c.fx / 60) * 60;
        const iz = alongX ? Math.round(c.fz / 60) * 60 : Math.round((c.fz + c.tz) / 2 / 60) * 60;
        if (c.t < 0.05 && getSignal(ix, iz, alongX ? 'ns' : 'ew', time) !== 'red') badCross++;
      }
    }
  }
  const s = peds.getBrainStats();
  assert.equal(nan, 0);
  assert.ok(longest < 60, `someone stood still ${longest.toFixed(0)} s`);
  assert.ok(crossings > 80 && badCross === 0, `${crossings} crossings, ${badCross} not on red`);
  assert.ok(s.entered >= 3, `${s.entered} went in through a door`);
  assert.ok(s.browsed >= 5, `${s.browsed} looked at the boards in the store`);
  assert.ok(s.cars >= 3 && unlocks === s.cars, `${s.cars} drove off (${unlocks} cars unlocked)`);
  assert.ok(s.cameOut >= 5, `${s.cameOut} came out of a door`);
  assert.ok(s.charged >= 1, `${s.charged} charged their board`);
  assert.ok(Object.keys(s.goals).length >= 6, `goals: ${JSON.stringify(s.goals)}`);
});

await test('quinze minutes au parking : les PNJ repartent en voiture dans la circulation, d’autres voitures viennent se garer, rien ne reste coincé', () => {
  const scene = new THREE.Scene();
  const traffic = new TrafficSystem(scene, false);
  const peds = new PedestrianSystem(scene, false);
  traffic.setDensity(30, 10);
  peds.setTarget(60);
  const player = { x: 60, z: -20, heading: 0, speed: 0, mounted: false };
  traffic.setPedestrianSource(() => peds.getPositions());
  traffic.setRiderSource(() => peds.getRiders());
  peds.setVehicleSource(() => traffic.getNearby(player.x, player.z, 230));
  peds.onCarUnlock = (lot, bay) => traffic.unlockParked(lot.id, bay);
  peds.setCarQuery((lot, bay) => traffic.parkedHere(lot.id, bay));
  const solid = new Map<string, boolean>();
  traffic.onParkedChange = (lot, bay, present) => solid.set(`${lot}:${bay}`, present);
  let drivers = 0;
  traffic.onParkedArrive = (lot, bay) => {
    drivers++;
    peds.driverOut(lot, bay);
  };
  const inner = traffic as unknown as { parked: { lot: { id: string }; bay: number; goneUntil?: number; leave?: { blockedT?: number; inbound?: boolean } }[]; vehicles: { active: boolean }[] };
  let maxBusy = 0, maxBlocked = 0;
  const dt = 1 / 30;
  for (let i = 0, time = 0; i < 30 * 900; i++) {
    time += dt;
    traffic.update(dt, time, player);
    peds.update(dt, time, player);
    const busy = new Map<string, number>();
    for (const c of inner.parked) {
      if (!c.leave) continue;
      busy.set(c.lot.id, (busy.get(c.lot.id) ?? 0) + 1);
      maxBlocked = Math.max(maxBlocked, c.leave.blockedT ?? 0);
    }
    for (const n of busy.values()) maxBusy = Math.max(maxBusy, n);
  }
  assert.ok(traffic.carsDrivenOff >= 5, `${traffic.carsDrivenOff} cars drove off into the traffic`);
  assert.ok(traffic.carsParkedIn >= 3 && drivers === traffic.carsParkedIn, `${traffic.carsParkedIn} cars came in to park, ${drivers} drivers got out`);
  // (two going out, two coming in at most)
  assert.ok(maxBusy <= 4, `${maxBusy} cars moving in one car park at once`);
  assert.ok(maxBlocked < 25, `a car waited ${maxBlocked.toFixed(0)} s`);
  // the bays' colliders follow their cars
  for (const c of inner.parked) {
    const there = c.goneUntil === undefined && !c.leave;
    const s2 = solid.get(`${c.lot.id}:${c.bay}`);
    if (s2 !== undefined) assert.equal(s2, there, `${c.lot.id}:${c.bay} collider`);
  }
  // the lot is not left empty
  const lot0 = inner.parked.filter((c) => c.lot.id === parking.TENZA_LOTS[0].id);
  const left = lot0.filter((c) => c.goneUntil === undefined && !c.leave).length;
  assert.ok(left >= lot0.length / 2, `the car park keeps its cars (${left} of ${lot0.length}; ${traffic.carsDrivenOff} drove off, ${traffic.carsParkedIn} came in)`);
});

await test('déneigeuses : partout sur les routes (ville, Les Érables, montagne), à 60 km/h au plus, sans s’arrêter ni se garer', async () => {
  const { ERABLES } = await import('../src/data/erables');
  const { WASH_STATIONS } = await import('../src/data/mountain');
  const wash = WASH_STATIONS.find((w) => !w.summit)!;
  const spots: [string, { x: number; z: number }, (v: Record<string, unknown>) => boolean][] = [
    ['ville', { x: 60, z: -20 }, (v) => !v.net && !v.highway],
    ['Les Érables', { x: ERABLES.x, z: ERABLES.z }, (v) => (v.net as { link: { zone: string } } | undefined)?.link.zone === 'erables'],
    ['montagne', { x: wash.x, z: wash.z }, (v) => (v.net as { link: { zone: string } } | undefined)?.link.zone === 'mountain'],
  ];
  for (const [name, at, onIt] of spots) {
    const traffic = new TrafficSystem(new THREE.Scene(), false);
    traffic.setDensity(30, 10);
    traffic.plowsWanted = 3;
    const player = { x: at.x, z: at.z, heading: 0, speed: 0, mounted: false };
    const inner = traffic as unknown as { vehicles: Record<string, unknown>[] };
    let seen = 0, fastest = 0;
    const dt = 1 / 20;
    for (let i = 0, time = 0; i < 20 * 120; i++) {
      time += dt;
      traffic.update(dt, time, player);
      for (const v of inner.vehicles) {
        if (!v.active || !v.plow) continue;
        if (onIt(v)) seen++;
        fastest = Math.max(fastest, v.speed as number);
        assert.ok(!v.park && !v.wash && !v.trip, `${name}: a snowplow does not stop, park or go home`);
      }
    }
    assert.ok(seen > 0, `${name}: a snowplow came by`);
    assert.ok(traffic.plows().length <= 3, `${name}: ${traffic.plows().length} plows round the player`);
    assert.ok(fastest <= 60 / 3.6 + 0.01, `${name}: ${(fastest * 3.6).toFixed(0)} km/h at most`);
  }
});

await test('garage des déneigeuses : un îlot à lui en ville ; leur travail fini, elles y rentrent par les rues', async () => {
  const D = await import('../src/data/plowDepot');
  const { blockFootprints } = await import('../src/data/cityLots');
  assert.equal(world.getDistrict(D.PLOW_DEPOT.x, D.PLOW_DEPOT.z), 'depot');
  assert.equal(blockFootprints(D.PLOW_DEPOT.x, D.PLOW_DEPOT.z).length, 0, 'no building of the city on it');
  // from every junction, whatever the way it is going, the turns lead past the gate going west
  const traffic = new TrafficSystem(new THREE.Scene(), false);
  for (const ix of [-600, -300, 0, 300, 480, 600]) for (const iz of [-600, -420, 0, 300, 600]) {
    for (const [axis, dir] of [['x', 1], ['x', -1], ['z', 1], ['z', -1]] as const) {
      let p = { x: ix, z: iz, a: axis as 'x' | 'z', d: dir as 1 | -1 }, ok = false;
      for (let k = 0; k < 60 && !ok; k++) {
        const c = traffic.depotTurn(p.x, p.z, p.a, p.d);
        const a: 'x' | 'z' = c === 'straight' ? p.a : p.a === 'x' ? 'z' : 'x';
        const d = (c === 'straight' ? p.d : p.a === 'z' ? (c === 'right' ? -p.d : p.d) : c === 'right' ? p.d : -p.d) as 1 | -1;
        const n = { x: a === 'x' ? p.x + d * 60 : p.x, z: a === 'z' ? p.z + d * 60 : p.z, a, d };
        assert.ok(Math.abs(n.x) <= 600 && Math.abs(n.z) <= 600, 'stays in town');
        if (n.a === 'x' && n.d === -1 && n.z === D.PLOW_DEPOT_STREET && p.x > D.PLOW_DEPOT_GATE.x && n.x < D.PLOW_DEPOT_GATE.x) ok = true;
        p = n;
      }
      assert.ok(ok, `from ${ix},${iz} going ${dir > 0 ? '+' : '-'}${axis}`);
    }
  }
  // in the traffic: plows out round the depot, then their work over, they come back in
  traffic.setDensity(30, 10);
  traffic.plowsWanted = 3;
  const player = { x: D.PLOW_DEPOT.x - 60, z: D.PLOW_DEPOT_STREET - 30, heading: 0, speed: 0, mounted: false };
  const dt = 1 / 20;
  let time = 0, out = 0;
  for (let i = 0; i < 20 * 60; i++) {
    time += dt;
    traffic.update(dt, time, player);
    out = Math.max(out, traffic.plows().length);
  }
  assert.ok(out >= 2, `${out} plows out`);
  traffic.plowsWanted = 0;
  for (let i = 0; i < 20 * 400 && traffic.plows().length > 0; i++) {
    time += dt;
    traffic.update(dt, time, player);
  }
  assert.ok(traffic.plowsBackHome >= 1, `${traffic.plowsBackHome} came back to the depot (${traffic.plows().length} still out)`);
});

await test('textes : ce que fait chacun, en français, anglais et espagnol', () => {
  const keys = Object.keys(NPC_TRANSLATIONS.fr);
  for (const l of ['en', 'es'] as const) for (const k of keys) assert.ok(NPC_TRANSLATIONS[l][k], `${l}: ${k}`);
  for (const g of ['home', 'work', 'store', 'car', 'park', 'stroll', 'jog', 'ride', 'charge']) assert.ok(NPC_TRANSLATIONS.fr[`npc_goal_${g}`], g);
});

for (const id of ['UT', 'UTE']) await test(`demi-tour du km 10 (${id === 'UT' ? 'vers la ville' : 'vers Les Érables'}) : des voitures sortent de l’A1, font la boucle, passent le pont et repartent dans l’autre sens, sans arrêt ni contresens`, async () => {
  const hw = await import('../src/data/highway');
  const u = hw.UTURNS.find((q) => q.id === id)!;
  const traffic = new TrafficSystem(new THREE.Scene(), false);
  traffic.setDensity(10, 30);
  // (the rider stands by the loop, off the roads: the cars come and go round them)
  const at = hw.hwPoint(u.s - u.dir * 250, u.dir * 40);
  const player = { x: at.x, z: at.z, heading: 0, speed: 0, mounted: false };
  const inner = traffic as unknown as { vehicles: { id: number; active: boolean; highway: boolean; hDir: number; hs: number; speed: number; x: number; z: number; y?: number; net?: { link: { zone: string; name?: string }; along: number } }[] };
  const on = new Map<number, { stopT: number; maxStop: number; along: number; top: number; seen: boolean }>();
  const done = new Set<number>();
  const dt = 1 / 20;
  for (let i = 0, time = 0; i < 20 * 600; i++) {
    time += dt;
    traffic.update(dt, time, player);
    for (const v of inner.vehicles) {
      if (!v.active) continue;
      const t = on.get(v.id);
      if (v.net?.link.zone === 'ut' && v.net.link.name === id) {
        const r = t ?? { stopT: 0, maxStop: 0, along: v.net.along, top: 0, seen: false };
        // always forwards along the loop
        assert.ok(v.net.along >= r.along - 1e-6, `car ${v.id} going backwards`);
        r.along = v.net.along;
        r.stopT = v.speed < 0.3 ? r.stopT + dt : 0;
        r.maxStop = Math.max(r.maxStop, r.stopT);
        const h = hw.hwProject(v.x, v.z, true)!;
        if (Math.abs(h.s - u.s) < 3 && Math.abs(h.off) < 14) { r.seen = true; r.top = Math.max(r.top, (v.y ?? 0) - hw.hwHeight(h.s)); }
        on.set(v.id, r);
      } else if (t && !done.has(v.id)) {
        // off the loop: on the other carriageway, the other way, past km 10
        assert.ok(v.highway && v.hDir === -u.dir && (u.s - v.hs) * u.dir > 400, `car ${v.id} after the U-turn: highway ${v.highway} dir ${v.hDir} s ${v.hs.toFixed(0)}`);
        done.add(v.id);
      }
    }
  }
  assert.ok(on.size >= 4, `${on.size} cars took the U-turn`);
  assert.ok(done.size >= 3, `${done.size} cars came out of it onto the other carriageway`);
  for (const [id, r] of on) {
    assert.ok(r.maxStop < 4, `car ${id} stopped ${r.maxStop.toFixed(1)} s on the loop`);
    if (r.seen) assert.ok(r.top > hw.UT.lift - 0.5, `car ${id} under the bridge? ${r.top.toFixed(1)} m`);
  }
});

await test('bout de l’A1 Nord : les voitures vers le nord continuent par la route du quartier des Cèdres', async () => {
  const hw = await import('../src/data/highway');
  const traffic = new TrafficSystem(new THREE.Scene(), false);
  traffic.setDensity(10, 30);
  const at = hw.hwPoint(hw.HW_START + 350, 40);
  const player = { x: at.x, z: at.z, heading: 0, speed: 0, mounted: false };
  type Car = { id: number; active: boolean; highway: boolean; hDir: number; hs: number; x: number; z: number; net?: { link: { zone: string; pts: { x: number; z: number }[] } } };
  const inner = traffic as unknown as { vehicles: Car[] };
  const north = new Set<number>(), onRoad = new Set<number>();
  const toGate = (c: Car) => {
    const p = c.net?.link.pts;
    return Boolean(p && Math.hypot(p[p.length - 1].x - hw.RES_GATE.x, p[p.length - 1].z - hw.RES_GATE.z) < 20);
  };
  const dt = 1 / 20;
  for (let i = 0, time = 0; i < 20 * 400; i++) {
    time += dt;
    traffic.update(dt, time, player);
    for (const v of inner.vehicles) {
      if (!v.active) continue;
      // on the highway, never past its end
      if (v.highway) assert.ok(v.hs > hw.HW_START - 1, `car ${v.id} past the end of the A1 Nord (s ${v.hs.toFixed(1)})`);
      if (v.highway && v.hDir === -1 && v.hs < hw.HW_START + 150) north.add(v.id);
      if (!v.highway && north.has(v.id) && toGate(v)) {
        onRoad.add(v.id);
        // (on the road to the district: on its tarmac)
        let d = Infinity;
        for (const p of hw.NORTH_ROAD.pts) d = Math.min(d, Math.hypot(p.x - v.x, p.z - v.z));
        assert.ok(d < hw.NORTH_ROAD.half + 3, `car ${v.id} off the road to the district (${d.toFixed(1)} m)`);
      }
    }
  }
  assert.ok(north.size >= 3, `${north.size} cars reached the end`);
  assert.ok(onRoad.size >= 2, `${onRoad.size} cars went on to the district`);
});

console.log(`\n${passed} réussis, ${failures.length} échoués`);
if (failures.length) process.exit(1);
