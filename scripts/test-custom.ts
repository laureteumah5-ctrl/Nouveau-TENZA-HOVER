// « Personnaliser » (npm test): the objects screwed on the boards. Catalogue
// complete in every language, room taken by each shape, where they may go on
// each board (feet, legs, over the edge, another object), the limit, bought
// once and free afterwards, the save (old ones unchanged), what comes from the
// other players, the screwing (about 3 s, ending exactly on the chosen place).
import '../ai/lab/headless';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const mem = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
  key: (i: number) => [...mem.keys()][i] ?? null,
  get length() { return mem.size; },
} as Storage;

const THREE = await import('three');
const G = await import('../src/data/boardGear');
const { BoardMesh, boardLook } = await import('../src/game/engine/BoardMesh');
const { boardSurface, gearPieces } = await import('../src/game/engine/BoardGear');
const { ownsGear, gearPrice, screwGear, unscrewGear } = await import('../src/systems/Gear');
const { createDefaultGameState, saveGame, loadGame } = await import('../src/systems/SaveSystem');
const { sanitizePresence, PROTOCOL_VERSION, friendCode } = await import('../src/multiplayer/protocol');
const { CUSTOM_TRANSLATIONS } = await import('../src/utils/i18n_custom');
const { t } = await import('../src/utils/i18n');
const { getEffectiveStats, getGameplayModifiers } = await import('../src/utils/stats');
type PlacedGear = import('../src/data/boardGear').PlacedGear;
type GearId = import('../src/data/boardGear').GearId;

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) {
  try { fn(); passed++; console.log(`  ✓ ${name}`); } catch (e) { failures.push(name); console.log(`  ✗ ${name}\n    ${(e as Error).message}`); }
}

/** A board as the game draws it, and what can be aimed at on it. */
function board(id: number) {
  const bm = new BoardMesh(false), look = boardLook(id, null);
  bm.update({ time: 0, dt: 0, boardId: id, ...look, ledColor: new THREE.Color(look.led), lowBattery: false, powered: true, mounted: false, ragdoll: false, speed: 0, speedRatio: 0, overdrive: false, headlightOn: false, groundOffset: 0.3, yawRate: 0 } as never);
  const s = boardSurface(bm.group)!;
  const aim = (g: GearId, x: number, z: number, r = 0) => {
    const h = s.hit(new THREE.Vector3(x, 1, z), new THREE.Vector3(0, -1, 0));
    return G.aimGear(g, r, h && h.p[1] > 0.02 ? h : { x, z }, s);
  };
  return { bm, s, aim, st: G.stanceOf(id) };
}
const BOARDS = [0, 9, 17].map((id) => ({ id, ...board(id) }));
/** The places where an object fits on a board (a 5 cm grid). */
function places(b: (typeof BOARDS)[number], g: GearId, others: PlacedGear[] = []): PlacedGear[] {
  const out: PlacedGear[] = [];
  for (let z = 1.25; z >= -1.25; z -= 0.05) for (let x = -0.55; x <= 0.55; x += 0.05) {
    const p = b.aim(g, x, z);
    if (G.gearFits(p, others, b.s, b.st) === 'ok') out.push(p);
  }
  return out;
}
/** `n` objects that all fit together on a board. */
function filled(b: (typeof BOARDS)[number], n = G.GEAR_MAX): PlacedGear[] {
  const list: PlacedGear[] = [];
  for (const m of G.GEAR) {
    if (list.length >= n) break;
    const p = places(b, m.id, list)[0];
    if (p) list.push(p);
  }
  return list;
}

console.log('Catalogue');
test('8 to 16 objects, small prices (the parts that improve the board cost more), 2 to 4 screws, one letter each', () => {
  assert.ok(G.GEAR.length >= 8 && G.GEAR.length <= 16);
  assert.equal(new Set(G.GEAR.map((m) => m.code)).size, G.GEAR.length);
  assert.equal(new Set(G.GEAR.map((m) => m.id)).size, G.GEAR.length);
  for (const m of G.GEAR) {
    assert.ok(m.fx ? m.price > 100 && m.price <= 400 : m.price >= 5 && m.price <= 100, m.id);
    assert.ok(m.screws.length >= 2 && m.screws.length <= 4, m.id);
    for (const [x, z] of m.screws) assert.ok(Math.abs(x) < m.base.w / 2 && Math.abs(z) < m.base.d / 2, `${m.id}: a screw beside the plate`);
  }
});
test('name and text of every object, and the whole menu, in French, English and Spanish', () => {
  const keys = Object.keys(CUSTOM_TRANSLATIONS.fr).sort();
  for (const l of ['fr', 'en', 'es']) {
    assert.deepEqual(Object.keys(CUSTOM_TRANSLATIONS[l]).sort(), keys, l);
    for (const m of G.GEAR) for (const k of [`gear_${m.id}`, `gear_${m.id}_d`]) {
      assert.ok(CUSTOM_TRANSLATIONS[l][k]?.trim(), `${l} ${k}`);
      assert.equal(t(k, l as never), CUSTOM_TRANSLATIONS[l][k]);
    }
    for (const f of ['ok', 'full', 'top', 'edgeOnly', 'steep', 'over', 'feet', 'legs', 'blocked', 'overlap']) assert.ok(CUSTOM_TRANSLATIONS[l][`cz_fit_${f}`], `${l} ${f}`);
  }
  const src = fs.readFileSync(new URL('../src/components/custom/BoardCustomizer.tsx', import.meta.url), 'utf8');
  for (const [, k] of src.matchAll(/t\('(cz_[a-zA-Z_0-9]+)'/g)) assert.ok(k in CUSTOM_TRANSLATIONS.fr, k);
});
test('every shape stays in the room it says it takes (the flag’s cloth aside) and is cheap', () => {
  for (const m of G.GEAR) for (const lite of [false, true]) {
    const g: PlacedGear = { id: m.id, p: [0, 0.07, 0.8], n: m.on === 'edge' ? [1, 0, 0] : [0, 1, 0], r: 0 };
    const k = gearPieces(g, lite), b = new THREE.Box3();
    let tris = 0;
    for (const part of [k.body, k.glow, k.glass]) if (part) {
      part.computeBoundingBox();
      b.union(part.boundingBox!);
      tris += part.getAttribute('position').count / 3;
    }
    assert.ok(tris < (lite ? 1500 : 3000), `${m.id}: ${tris} triangles`);
    if (m.id === 'flag' || m.on === 'edge') continue;
    assert.ok(b.max.x <= m.size.w / 2 + 0.004 && b.min.x >= -m.size.w / 2 - 0.004, `${m.id} width`);
    assert.ok(b.max.z <= m.size.d / 2 + 0.004 && b.min.z >= -m.size.d / 2 - 0.004, `${m.id} depth`);
    assert.ok(b.max.y <= m.size.h + 0.004 && b.min.y > -0.03, `${m.id} height`);
  }
});

console.log('Where it may go');
for (const b of BOARDS) {
  test(`board ${b.id}: every object has places, never on the feet, never in the legs`, () => {
    for (const m of G.GEAR) {
      const ps = places(b, m.id);
      assert.ok(ps.length > 0, `${m.id} fits nowhere`);
      for (const p of ps) {
        const box = G.gearBox(p);
        assert.ok(!G.feetBoxes(b.st).some((f) => G.boxesTouch(box, f)) && !G.touchesLegs(box, b.st), m.id);
        assert.equal(G.onEdge(p) ? m.on !== 'top' : m.on !== 'edge', true, m.id);
      }
    }
    for (const z of [0.45, -0.45]) assert.equal(G.gearFits(b.aim('bell', 0, z), [], b.s, b.st), 'feet');
  });
  test(`board ${b.id}: beside it, in the air, on another object: no`, () => {
    assert.equal(G.gearFits(b.aim('bell', 0, 2), [], b.s, b.st), 'over');
    assert.equal(G.gearFits({ id: 'bell', p: [0, 0.4, 0.8], n: [0, 1, 0], r: 0 }, [], b.s, b.st), 'over');
    const bell = places(b, 'bell')[0];
    assert.equal(G.gearFits({ ...bell, id: 'light' }, [bell], b.s, b.st), 'overlap');
  });
  test(`board ${b.id}: six at most`, () => {
    const six = filled(b);
    assert.equal(six.length, G.GEAR_MAX);
    const more = G.GEAR.find((m) => !six.some((g) => g.id === m.id))!;
    assert.equal(G.gearFits({ id: more.id, p: [0, 0.07, 0], n: [0, 1, 0], r: 0 }, six, b.s, b.st), 'full');
  });
}
test('RIDE-X is ridden facing the front: its feet are elsewhere', () => {
  assert.equal(G.stanceOf(15), 'front');
  assert.notDeepEqual(G.feetBoxes('front').map((f) => f.c), G.feetBoxes('side').map((f) => f.c));
});
test('the flag’s cloth stays out of the legs', () => {
  const b = BOARDS[0];
  // (its pole would fit between the feet, but the cloth would be in the back thigh)
  assert.equal(G.gearFits({ id: 'flag', p: [0, b.s.top(0, 0)!.y, 0], n: [0, 1, 0], r: 0 }, [], b.s, b.st), 'legs');
});

console.log('Bought once, then free');
const base = () => ({ ...createDefaultGameState(), money: 1000, equippedHoverboardId: 0 });
const B0 = BOARDS[0];
test('paid on the first screwing only; moved, taken off and put back free', () => {
  let s = base();
  const g = places(B0, 'light')[0], cost = gearPrice(s, 'light');
  const a = screwGear(s, g);
  assert.ok(a.ok);
  s = (a as { state: typeof s }).state;
  assert.ok(Math.abs(s.money - (1000 - cost)) < 0.011 && ownsGear(s, 'light'));
  assert.deepEqual(G.gearOf(s), [g]);
  const left = s.money, elsewhere = places(B0, 'light')[5];
  s = (screwGear(s, elsewhere) as { state: typeof s }).state;
  assert.deepEqual(G.gearOf(s), [elsewhere]);
  s = unscrewGear(s, 'light');
  assert.equal(s.customization.gear, undefined);
  assert.ok(ownsGear(s, 'light'));
  s = (screwGear(s, g) as { state: typeof s }).state;
  assert.equal(s.money, left);
});
test('not enough money: nothing changes; a seventh object is refused', () => {
  const s = { ...base(), money: 1 };
  assert.deepEqual(screwGear(s, places(B0, 'light')[0]), { ok: false, reason: 'funds' });
  let f = base();
  const six = filled(B0);
  for (const g of six) f = (screwGear(f, g) as { state: typeof f }).state;
  assert.equal(G.gearOf(f).length, 6);
  const more = G.GEAR.find((m) => !six.some((g) => g.id === m.id))!;
  assert.equal(screwGear(f, { id: more.id, p: [0, 0.07, 0.9], n: [0, 1, 0], r: 0 }).ok, false);
});

console.log('Save');
test('kept per board, the same after saving and loading', () => {
  let s = { ...base(), ownedHoverboardIds: [0, 9] };
  for (const g of filled(B0, 4)) s = (screwGear(s, g) as { state: typeof s }).state;
  const on = G.gearOf(s);
  s = { ...s, equippedHoverboardId: 9, customization: s.boardCustomizations?.[9] ?? { ...createDefaultGameState().customization } };
  const g9 = places(BOARDS[1], 'light')[0];
  s = (screwGear(s, g9) as { state: typeof s }).state;
  saveGame(s);
  const back = loadGame(null) as unknown as { state?: typeof s } & typeof s;
  const r = back.state ?? back;
  assert.deepEqual(G.gearOf(r, 0), on);
  assert.deepEqual(G.gearOf(r, 9), [g9]);
  assert.ok(ownsGear(r, 'light'));
});
test('an old save (no objects) comes back without any new field', () => {
  mem.clear();
  const s = base();
  saveGame(s);
  const back = loadGame(null) as unknown as { state?: typeof s } & typeof s;
  const r = back.state ?? back;
  assert.equal('gear' in r.customization, false);
  assert.deepEqual(r.customization, s.customization);
  assert.deepEqual(G.gearOf(r), []);
});
test('a broken save keeps what is right and drops the rest', () => {
  const g = places(B0, 'bell')[0], good = G.encodeGear([g]);
  assert.equal(G.cleanGear(good), good);
  for (const bad of [undefined, null, 5, {}, '', 'zzz', '!'.repeat(12), 'a'.repeat(5000)]) assert.equal(G.cleanGear(bad), undefined);
  assert.equal(G.cleanGear(`Z${good.slice(1)}${good}`), good);
});

console.log('The parts that improve the board');
const wearing = (id: GearId | null, board = 0) => {
  const s = { ...base(), equippedHoverboardId: board, ownedHoverboardIds: [0, board], customization: { ...base().customization } };
  if (!id) return s;
  const b = BOARDS.find((q) => q.id === board)!;
  return (screwGear(s, places(b, id)[0]) as { state: ReturnType<typeof base> }).state;
};
test('each one does what its card says, and nothing more; the others are only for the looks', () => {
  const read = (s: ReturnType<typeof base>) => ({ e: getEffectiveStats(s), m: getGameplayModifiers(s) }), was = read(wearing(null));
  for (const m of G.GEAR) {
    const now = read(wearing(m.id)), fx = { speed: 0, accel: 0, range: 0, steer: 0, balance: 0, ice: 0, snow: 0, ...m.fx }, near = (a: number, b: number, w: string) => assert.ok(Math.abs(a - b) < 1e-6, `${m.id} ${w}: ${a} / ${b}`);
    near(now.e.totalMaxSpeed, was.e.totalMaxSpeed * (1 + fx.speed), 'speed');
    near(now.e.totalMaxAutonomy, was.e.totalMaxAutonomy * (1 + fx.range), 'range');
    near(now.m.thrustMult, was.m.thrustMult * (1 + fx.accel), 'accel');
    near(now.m.steeringMult, was.m.steeringMult * (1 + fx.steer), 'steer');
    near(now.m.balanceTolerance, was.m.balanceTolerance + fx.balance, 'balance');
    near(now.m.iceMult, 1 - fx.ice, 'ice');
    near(now.m.snowMult, 1 - fx.snow, 'snow');
  }
  for (const id of ['blades', 'turbo', 'battery', 'wing'] as const) assert.ok(G.gearModel(id).fx, id);
});
test('they work on the board they are on, not on the others', () => {
  const s = wearing('turbo');
  assert.ok(getEffectiveStats(s, 0).totalMaxSpeed > getEffectiveStats(wearing(null), 0).totalMaxSpeed);
  assert.equal(getEffectiveStats(s, 9).totalMaxSpeed, getEffectiveStats(wearing(null), 9).totalMaxSpeed);
});
test('the spare battery taken off: never more charge than the board holds', () => {
  const s = wearing('battery'), full = { ...s, currentBatteryKm: getEffectiveStats(s).totalMaxAutonomy }, off = unscrewGear(full, 'battery');
  assert.equal(off.currentBatteryKm, getEffectiveStats(off).totalMaxAutonomy);
  assert.ok(off.currentBatteryKm < full.currentBatteryKm);
  const low = unscrewGear({ ...s, currentBatteryKm: 1 }, 'battery');
  assert.equal(low.currentBatteryKm, 1);
});

console.log('The other players');
const wire = (gr: unknown) => sanitizePresence({ v: PROTOCOL_VERSION, code: friendCode('custom-test'), name: 'Lou', x: 0, y: 0, z: 0, gr });
test('a rider’s objects go through as they are, six at most, one of each', () => {
  const six = filled(B0), code = G.encodeGear(six);
  assert.ok(wire(undefined), 'the presence of the test is accepted');
  assert.equal(wire(code)!.gr, code);
  assert.ok(code.length <= 72);
  assert.equal(wire(code + code)!.gr, code);
  const seven = [...six, { ...G.GEAR.find((m) => !six.some((g) => g.id === m.id))! }].map((g, i) => (i < 6 ? six[i] : { id: g.id, p: [0, 0.07, 0.9], n: [0, 1, 0], r: 0 })) as PlacedGear[];
  assert.equal(G.decodeGear(wire(G.encodeGear(seven))!.gr).length, 6);
});
test('unknown objects, far places, objects under the board, anything else: dropped', () => {
  for (const gr of ['Q'.repeat(12), 42, ['a'], '<script>alert(1)</script>', G.encodeGear([{ id: 'bell', p: [1.9, 0.07, 0], n: [0, 1, 0], r: 0 }]), G.encodeGear([{ id: 'bell', p: [0, 1.9, 0], n: [0, 1, 0], r: 0 }]), G.encodeGear([{ id: 'bell', p: [0, 0, 0], n: [0, -1, 0], r: 0 }])]) {
    const p = wire(gr);
    assert.ok(p);
    assert.equal(p.gr, undefined, String(gr));
  }
});
test('drawn with few meshes, taken off again, and in the board’s shadow', () => {
  const bm = new BoardMesh(true), look = boardLook(0, null);
  const st = { time: 0, dt: 0, boardId: 0, ...look, ledColor: new THREE.Color(look.led), lowBattery: false, powered: true, mounted: false, ragdoll: false, speed: 0, speedRatio: 0, overdrive: false, headlightOn: false, groundOffset: 0.3, yawRate: 0 };
  const count = () => { const l: import('three').Mesh[] = []; bm.group.getObjectByName('gear')?.traverse((o) => { if ((o as import('three').Mesh).isMesh && o.visible) l.push(o as import('three').Mesh); }); return l; };
  bm.update({ ...st, gear: G.encodeGear(filled(B0)) } as never);
  const l = count();
  assert.ok(l.length >= 1 && l.length <= 4, `${l.length} meshes`);
  assert.ok(l.some((m) => m.castShadow));
  let lights = 0;
  bm.group.getObjectByName('gear')!.traverse((o) => { if ((o as import('three').Light).isLight) lights++; });
  assert.equal(lights, 0);
  bm.update({ ...st, gear: undefined } as never);
  assert.equal(count().length, 0);
});

console.log('The screwing');
test('about 3 seconds: down, each screw in turn, the clic, exactly in its place', () => {
  assert.ok(Math.abs(G.SCREW_TIME - 3) <= 0.3);
  for (const m of G.GEAR) {
    const n = m.screws.length, seen = new Set<number>(), phases: string[] = [];
    let lift = Infinity;
    for (let t0 = 0; t0 <= G.SCREW_TIME + 0.001; t0 += 1 / 60) {
      const s = G.screwAt(t0, n);
      assert.ok(s.lift <= lift + 1e-9, 'it only comes down');
      lift = s.lift;
      if (s.screw >= 0) seen.add(s.screw);
      if (phases[phases.length - 1] !== s.phase) phases.push(s.phase);
      if (s.phase === 'screw') assert.equal(s.lift, 0);
    }
    const end = G.screwAt(G.SCREW_TIME, n);
    assert.deepEqual([end.phase, end.lift, end.lean, end.flash, ...end.out], ['done', 0, 0, 0, ...Array(n).fill(0)]);
    assert.equal(seen.size, n);
    assert.deepEqual(phases.slice(0, 3), ['down', 'screw', 'click']);
  }
  const g = places(B0, 'mirror')[0];
  assert.deepEqual(G.settled(g), g); // what is shown is what is saved
});
test('taking it off: the same backwards, shorter', () => {
  assert.ok(G.UNSCREW_TIME < 2);
  const a = G.unscrewAt(0, 3), z = G.unscrewAt(G.UNSCREW_TIME * 0.95, 3);
  assert.deepEqual([a.lift, ...a.out], [0, 0, 0, 0]);
  assert.ok(z.lift > 0.1);
});

console.log(`\n${passed} réussis, ${failures.length} échoués`);
if (failures.length) process.exit(1);
