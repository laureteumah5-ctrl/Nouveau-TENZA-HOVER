// The vehicles' wipers (npm test): at rest in dry weather, sweeping in rain and
// snow, faster the harder it falls, a sweep begun always finished; the blades
// on the glass of every type of car and of the snowplow, never over its edge;
// the wiped part cleaner than the corners; a parked car left covered.
import '../ai/lab/headless';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

let seed = 77;
Math.random = () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 4294967296;
};
const THREE = await import('three');
const { loadCityModels } = await import('../src/game/engine/CityModels');
const { CAR_TYPES } = await import('../src/game/engine/CarModels');
const { TrafficSystem } = await import('../src/game/engine/TrafficSystem');
const W = await import('../src/game/engine/Wipers');
type State = import('../src/game/engine/Wipers').WiperState;
type Fall = import('../src/game/engine/Wipers').Fall;
type Pane = import('../src/game/engine/Wipers').Pane;

let n = 0;
const pending: Promise<void>[] = [];
const test = (name: string, fn: () => void) => { fn(); n++; console.log(`  ✓ ${name}`); };
console.log('Essuie-glaces');

const DRY: Fall = { rain: 0, snow: 0, blizzard: 0 };
const RAIN: Fall = { rain: 0.6, snow: 0, blizzard: 0 }, STORM: Fall = { rain: 1, snow: 0, blizzard: 0 }, DRIZZLE: Fall = { rain: 0.15, snow: 0, blizzard: 0 };
const SNOW: Fall = { rain: 0, snow: 1, blizzard: 0 }, BLIZZARD: Fall = { rain: 0, snow: 1, blizzard: 1 };
let now = 100;
/** `seconds` of this weather for one vehicle: how many sweeps it began, and its wipers after. */
const run = (w: State | undefined, f: Fall, seconds: number, on = true, id = 5) => {
  let sweeps = 0;
  for (let t = 0; t < seconds; t += 1 / 60) {
    now += 1 / 60;
    W.windscreens.update(1 / 60, f);
    const was = w?.k ?? 0;
    w = W.stepWipers(w, now, id, on, false);
    if (w.k < 1 && w.k < was) sweeps++;
  }
  return { w: w!, sweeps };
};

test('par temps sec, les balais restent en bas de la vitre', () => {
  const { w, sweeps } = run(undefined, DRY, 30);
  assert.equal(sweeps, 0);
  assert.ok(w.k >= 1 && W.sweepAt(w.k) === 0);
  assert.equal(W.wiperPace(DRY), null);
});

test('ils balaient sous la pluie et sous la neige, plus vite quand il en tombe plus', () => {
  const count = (f: Fall) => run(undefined, f, 60).sweeps;
  const drizzle = count(DRIZZLE), rain = count(RAIN), storm = count(STORM), snow = count(SNOW), blizzard = count(BLIZZARD);
  assert.ok(drizzle >= 6 && drizzle < rain && rain < storm, `rain: ${drizzle} < ${rain} < ${storm}`);
  assert.ok(storm >= 50 && storm <= 75, `${storm} a minute in a storm`);
  assert.ok(snow >= 10 && snow < blizzard, `snow: ${snow} < ${blizzard}`);
});

test('la pluie s’arrête : le balayage commencé se termine, puis plus rien', () => {
  let w: State | undefined;
  for (let i = 0; i < 2000 && !(w && w.k > 0.3 && w.k < 0.4); i++) w = run(w, RAIN, 1 / 60).w;
  assert.ok(w!.k > 0.3 && w!.k < 0.4);
  let last = W.sweepAt(w!.k), sweeps = 0;
  for (let i = 0; i < 600; i++) {
    const r = run(w, DRY, 1 / 60);
    const p = W.sweepAt(r.w.k);
    assert.ok(Math.abs(p - last) < 0.08, 'no jump back to the bottom');
    last = p;
    sweeps += r.sweeps;
  }
  assert.equal(sweeps, 0);
  assert.equal(last, 0);
});

test('les véhicules ne balaient pas tous ensemble', () => {
  const list: (State | undefined)[] = Array.from({ length: 12 }, () => undefined);
  for (let t = 0; t < 20 * 60; t++) {
    now += 1 / 60;
    W.windscreens.update(1 / 60, t < 60 ? DRY : RAIN);
    list.forEach((w, i) => { list[i] = W.stepWipers(w, now, i + 1, true); });
  }
  const spots = new Set(list.map((w) => Math.round(W.sweepAt(w!.k) * 10) + (w!.k < 0.5 ? 0 : 20)));
  assert.ok(spots.size >= 5, `${spots.size} different moments`);
});

test('la partie balayée est plus propre que les coins, et se recouvre jusqu’au passage suivant', () => {
  for (const f of [RAIN, STORM, SNOW, BLIZZARD]) {
    let w: State | undefined = run(undefined, f, 40).w;
    const D = W.windscreens.fall.value.z, rate = Math.max(W.windscreens.fall.value.x, W.windscreens.fall.value.y);
    let sum = 0, count = 0;
    for (let i = 0; i < 600; i++) {
      w = run(w, f, 1 / 60).w;
      for (const p of [0.1, 0.35, 0.6, 0.9]) {
        const film = Math.min(1, rate * W.wipedAgo(p, w.k, w.rest, D));
        assert.ok(film >= 0);
        sum += film;
        count++;
      }
    }
    assert.ok(sum / count < 0.6, `${(sum / count).toFixed(2)} of what the corners hold`);
    assert.ok(sum / count > 0.03, 'it does fill again');
  }
  // right behind the blade: nothing; a point it has yet to reach: since the sweep before
  const up = 0.3, p = W.sweepAt(up);
  assert.ok(W.wipedAgo(p - 0.01, up, 1, 1.4) < 0.05 && W.wipedAgo(p + 0.05, up, 1, 1.4) > 1.4);
  assert.ok(W.wipedAgo(0.5, 0.2, W.NEVER, 1.4) > 0.9 * W.NEVER === (W.sweepAt(0.2) < 0.5));
});

test('voiture garée, moteur éteint : jamais essuyée ; elle démarre sous la neige tombée : un balayage la dégage', () => {
  const { w, sweeps } = run(undefined, STORM, 30, false);
  assert.equal(sweeps, 0);
  assert.ok(w.k >= W.NEVER);
  W.windscreens.update(1, DRY);
  let k = w.k, begun = 0;
  for (let i = 0; i < 600; i++) {
    now += 1 / 60;
    W.stepWipers(w, now, 5, true, true);
    if (w.k < 1 && w.k < k) begun++;
    k = w.k;
  }
  assert.equal(begun, 1);
});

// --- On the glass -----------------------------------------------------------------------------

const models = (await loadCityModels())!;
/** Every corner of the blades of a pane, over a sweep, against what is drawn there: the glass, never the bodywork. */
const checkPane = (name: string, pane: Pane, solid: import('three').Mesh[], glass: string) => {
  const g = W.wiperGeometry(), p = g.attributes.position, m = new THREE.Matrix4(), v = new THREE.Vector3(), from = new THREE.Vector3(), ray = new THREE.Raycaster();
  const seen = new Set<string>();
  const pts: import('three').Vector3[] = [];
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const key = v.toArray().map((x) => x.toFixed(4)).join();
    if (!seen.has(key)) { seen.add(key); pts.push(v.clone()); }
  }
  for (const w of pane.wipers) for (let s = 0; s <= 10; s++) {
    W.wiperMatrix(pane, w, s / 10, m);
    assert.ok(m.determinant() > 0, 'not turned inside out');
    for (const q of pts) {
      v.copy(q).applyMatrix4(m);
      const off = from.copy(v).sub(pane.o).dot(pane.n);
      assert.ok(off > -0.001 && off < 0.04, `${name}: ${off.toFixed(3)} m off the glass`);
      ray.set(from.copy(v).addScaledVector(pane.n, 0.5), pane.n.clone().negate());
      const hit = ray.intersectObjects(solid, false)[0];
      assert.equal(hit?.object.name, glass, `${name}: a blade over the ${hit?.object.name ?? 'void'} at ${s * 10} % of its sweep (${v.toArray().map((x) => x.toFixed(2)).join(' ')})`);
    }
  }
};
const both = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
const solid = (geo: import('three').BufferGeometry, name: string) => { const o = new THREE.Mesh(geo, both); o.name = name; o.updateMatrixWorld(); return o; };

for (const type of CAR_TYPES) {
  test(`${type} : les balais posés sur le pare-brise et la lunette, jamais sur la carrosserie`, () => {
    const parts = ['paint', 'glass', 'trim', 'lights'].map((k) => solid(models.get(`car/${type}/${k}`)!, k));
    const geo = models.get(`car/${type}/glass`)!;
    const front = W.findPane(geo, 1, W.CAR_FRONT)!, rear = W.findPane(geo, -1, W.CAR_REAR)!;
    assert.ok(front && rear && front.n.z > 0 && rear.n.z < 0);
    assert.equal(front.wipers.length, 2);
    assert.equal(rear.wipers.length, 1);
    checkPane(`${type} front`, front, parts, 'glass');
    checkPane(`${type} rear`, rear, parts, 'glass');
  });
}

test('déneigeuse : ses deux balais restent sur son pare-brise', () => {
  const b = readFileSync(new URL('../public/models/camion-deneigeur.glb', import.meta.url)), len = b.readUInt32LE(12);
  const j = JSON.parse(b.subarray(20, 20 + len).toString()), bin = b.subarray(28 + len);
  const mesh = j.meshes[j.nodes.find((q: { name: string }) => q.name === 'Cabine_Pare_Brise').mesh];
  const prim = mesh.primitives.find((q: { material: number }) => j.materials[q.material].name === 'Verre_Teinte');
  const read = (i: number) => {
    const a = j.accessors[i], view = j.bufferViews[a.bufferView], at = (view.byteOffset ?? 0) + (a.byteOffset ?? 0), size = a.type === 'VEC3' ? 3 : 1;
    const step = a.componentType === 5126 ? 4 : a.componentType === 5125 ? 4 : 2;
    return Array.from({ length: a.count * size }, (_, k) => (a.componentType === 5126 ? bin.readFloatLE(at + k * step) : step === 4 ? bin.readUInt32LE(at + k * step) : bin.readUInt16LE(at + k * step)));
  };
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(read(prim.attributes.POSITION), 3));
  geo.setIndex(read(prim.indices));
  const pane = W.findPane(geo, 1, W.TRUCK_FRONT)!;
  assert.ok(pane && pane.h > 0.8 && pane.h < 0.9);
  checkPane('snowplow', pane, [solid(geo, 'glass')], 'glass');
});

// --- In the traffic -----------------------------------------------------------------------------

test('dans la circulation : les voitures qui roulent balaient, police comprise ; garées ou à la pompe, non', () => {
  const traffic = new TrafficSystem(new THREE.Scene(), false);
  const t = traffic as unknown as { vehicles: { active: boolean; type: string; id: number; gas?: unknown; wipe?: State }[]; parked: { x: number; z: number; wipe?: State; leave?: unknown; departAt?: number }[]; fleet: { blades: { n: number }; group: import('three').Group } | null; engineOn: (v: unknown) => boolean };
  return void pending.push((async () => {
    await new Promise((r) => setTimeout(r, 20));
    assert.ok(t.fleet, 'the models are read');
    traffic.setDensity(20, 8);
    const at = t.parked[0], player = { x: at.x + 6, z: at.z, heading: 0, speed: 0, mounted: true };
    const moved = new Set<string>(), swept = new Set<number>();
    let time = 0, blades = 0;
    for (let i = 0; i < 30 * 90; i++) {
      time += 1 / 30;
      W.windscreens.update(1 / 30, STORM);
      traffic.update(1 / 30, time, player);
      blades = Math.max(blades, t.fleet!.blades.n);
      for (const v of t.vehicles) if (v.active && v.wipe && v.wipe.k < 1) { swept.add(v.id); moved.add(v.type); }
      for (const c of t.parked) if (!c.leave && c.departAt === undefined && c.wipe) assert.ok(c.wipe.k >= 1, 'a parked car wipes nothing');
    }
    assert.ok(swept.size >= 10, `${swept.size} cars seen sweeping`);
    assert.ok(moved.has('police'), 'the police too');
    assert.ok(blades > 0 && blades % 3 === 0 && blades <= 240, `${blades} blades`);
    // one mesh for all the blades
    let meshes = 0;
    t.fleet!.group.traverse((o) => { if (o.name === 'wipers') meshes++; });
    assert.equal(meshes, 1);
    assert.equal(t.engineOn({ gas: { phase: 'fuel' } }), false);
    assert.equal(t.engineOn({ gas: { phase: 'out' } }), true);
    assert.equal(t.engineOn({ park: { phase: 'parked' } }), false);
    // the weather clears: every blade comes to rest
    for (let i = 0; i < 30 * 5; i++) {
      time += 1 / 30;
      W.windscreens.update(1 / 30, DRY);
      traffic.update(1 / 30, time, player);
    }
    for (const v of t.vehicles) if (v.active && v.wipe) assert.ok(v.wipe.k >= 1, 'at rest');
  })());
});
await Promise.all(pending);
console.log(`${n} tests OK`);
