// The ground that answers (npm test): riding in the snow, the waves of the water,
// where the waters are, the board on the pond, and what each graphics quality gets.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { nearestWater, POND, pondDepth, shoreOf, WATERS } from '../src/data/waters';
import { getGroundHeight } from '../src/data/world';
import { CollisionWorld } from '../src/game/engine/CollisionSystem';
import { HoverboardPhysics } from '../src/game/engine/HoverboardPhysics';
import { addSnowLayer, setGroundDetail } from '../src/game/engine/SnowLayer';
import { getQualityProfile, QUALITY_ORDER } from '../src/game/engine/quality';
import { MOST_SNOW_DRAG, pressShare, snowDepthM, SnowRide, type SnowRideInput } from '../src/systems/snowRide';
import { WaterSurface } from '../src/systems/waterSurface';

let n = 0;
const test = (name: string, fn: () => void) => { fn(); n++; console.log(`  ✓ ${name}`); };
console.log('Sol : neige et eau');

const DT = 1 / 60;
const at = (o: Partial<SnowRideInput>): SnowRideInput => ({ x: 0, z: 0, speed: 8, depth: 0.25, wheeled: false, hoverCm: 15, falling: 0, wind: 0, airborne: false, ...o });
/** Rides 60 m straight along z at a speed; the mean drag. */
const ride = (s: SnowRide, speed: number, o: Partial<SnowRideInput> = {}) => {
  let sum = 0, k = 0;
  for (let z = 0; z < 60; z += speed * DT, k++) sum += s.step(DT, at({ ...o, z, speed })).drag;
  return sum / k;
};

test('sans neige : rien ne change pour la planche', () => {
  const s = new SnowRide();
  for (let i = 0; i < 100; i++) assert.deepEqual(s.step(DT, at({ depth: 0, z: i })), { drag: 0, sink: 0, fresh: 0, lift: 0 });
  assert.equal(s.remembered, 0);
  assert.equal(snowDepthM(0, 0), 0);
  assert.ok(snowDepthM(1, 0) < snowDepthM(1, 1) && snowDepthM(1, 1) <= 0.3);
});
test('la neige fraîche freine, jamais plus que sa limite ; la trace déjà faite freine moins', () => {
  for (const wheeled of [false, true]) for (const speed of [2, 6, 12, 40]) {
    const s = new SnowRide(), first = ride(s, speed, { wheeled, depth: 0.3 }), again = ride(s, speed, { wheeled, depth: 0.3 });
    assert.ok(first > 0.004 && first <= MOST_SNOW_DRAG, `${speed} m/s: ${first.toFixed(3)}`);
    assert.ok(again < first, `second pass easier (${again.toFixed(3)} < ${first.toFixed(3)})`);
  }
  assert.ok(ride(new SnowRide(), 7, { wheeled: true }) > ride(new SnowRide(), 7), 'wheels cut in, the cushion floats');
  assert.ok(pressShare(true, 0) > pressShare(false, 4) && pressShare(false, 4) > pressShare(false, 30));
});
test('vite, la planche glisse sur la neige : elle s’enfonce moins', () => {
  const sink = (v: number) => { const s = new SnowRide(); ride(s, v); return s.sink; };
  assert.ok(sink(20) < sink(8) && sink(8) < sink(2), `${sink(2).toFixed(3)} ${sink(8).toFixed(3)} ${sink(20).toFixed(3)}`);
  assert.ok(sink(2) < 0.25);
});
test('la neige qui tombe remplit les traces, et elles s’effacent quand tout a fondu', () => {
  const s = new SnowRide();
  ride(s, 8);
  const was = s.pressedAt(0, 30);
  assert.ok(was > 0.4);
  for (let i = 0; i < 60 * 60; i++) s.step(DT, at({ x: 500, falling: 1, wind: 8, speed: 0 }));
  assert.ok(s.pressedAt(0, 30) < was - 0.1, 'shallower after a minute of storm');
  s.step(DT, at({ depth: 0 }));
  assert.equal(s.remembered, 0);
  // (the memory never grows without end)
  for (let i = 0; i < 9000; i++) s.press(i, 0, 1);
  assert.ok(s.remembered <= 2400);
});
test('une image très lente ne fait jamais sauter la planche', () => {
  const s = new SnowRide();
  for (let i = 0; i < 400; i++) {
    const r = s.step([0.004, 0.5, 0.03, 0.2][i % 4], at({ z: i * 0.7, depth: 0.05 + 0.25 * ((i * 7) % 10) / 10, airborne: i % 37 === 0 }));
    for (const v of Object.values(r)) assert.ok(Number.isFinite(v) && v >= 0);
    assert.ok(r.sink <= 0.3 && r.lift < 0.15);
  }
});

const pond = (cells = 90) => new WaterSurface({ hx: POND.hx, hz: POND.hz, depth: POND.depth, shore: (x, z) => shoreOf(POND, x, z) }, cells, 0.2, 0.045);
const span = (s: WaterSurface) => { let lo = 0, hi = 0; for (let i = 0; i < s.nx * s.nz; i++) { lo = Math.min(lo, s.heightOf(i)); hi = Math.max(hi, s.heightOf(i)); } return [lo, hi]; };
test('l’eau calme reste calme', () => {
  const s = pond(60);
  for (let i = 0; i < 120; i++) s.step(DT);
  assert.equal(s.energy(), 0);
});
test('une vague part, arrive plus loin, puis s’éteint ; jamais sur la terre', () => {
  const s = pond();
  s.impact(0, 0, 1);
  let far = 0;
  for (let i = 0; i < 150; i++) { s.step(DT + 1e-9); far = Math.max(far, Math.abs(s.sample(4, 0))); }
  assert.ok(far > 0.0005, `felt 4 m away (${far.toFixed(4)} m)`);
  const e = s.energy();
  for (let i = 0; i < 900; i++) s.step(DT + 1e-9);
  assert.ok(s.energy() < e * 0.05, 'dies out');
  for (let j = 0; j < s.nz; j++) for (let i = 0; i < s.nx; i++) if (s.retention[j * s.nx + i] === 0) assert.equal(s.heightOf(j * s.nx + i), 0);
  assert.equal(s.sample(POND.hx + 5, 0), 0);
});
test('le sillage d’une planche : visible, sans jamais creuser jusqu’au fond peint ni s’emballer', () => {
  for (const v of [1.4, 5, 12, 40]) {
    const s = pond();
    let x = -9, lo = 0, hi = 0;
    for (let i = 0; i < 900; i++) {
      x = -9 + ((i * v) / 60) % 18;
      s.step(DT + 1e-9, () => s.moveBody(x, 0, 0.55, v, 0, 0.1));
      if (i % 5) continue;
      const [a, b] = span(s);
      lo = Math.min(lo, a); hi = Math.max(hi, b);
    }
    assert.ok(hi > 0.004 && hi < 0.2, `${v} m/s: crest ${hi.toFixed(3)}`);
    assert.ok(lo < -0.004 && lo > -0.045, `${v} m/s: hollow ${lo.toFixed(3)}`);
    assert.ok(Number.isFinite(s.energy()));
  }
});

test('les eaux du monde sont là où elles sont peintes', () => {
  assert.equal(new Set(WATERS.map((w) => w.id)).size, WATERS.length);
  assert.equal(WATERS.filter((w) => w.kind === 'pond').length, 1);
  assert.ok(WATERS.filter((w) => w.kind === 'fountain').length >= 10 && WATERS.filter((w) => w.kind === 'pool').length >= 50);
  for (const w of WATERS) {
    const h = w.y - getGroundHeight(w.x, w.z);
    assert.ok(h > 0.01 && h < 1, `${w.id}: ${h.toFixed(2)} m above the ground`);
    assert.ok(shoreOf(w, w.hx * 0.6, 0) > 0 && shoreOf(w, w.hx + 0.5, 0) < 0, w.id);
  }
  assert.equal(nearestWater(POND.x + 3, POND.z, 20), POND);
  assert.equal(nearestWater(-7, 4000, 20), null);
  assert.equal(pondDepth(POND.x + 30, POND.z), 0);
  assert.ok(Math.abs(pondDepth(POND.x, POND.z) - POND.depth) < 1e-9 && pondDepth(POND.x + 12.6, POND.z) < 0.2, 'a gentle slope');
});

const params = { maxSpeed: 14, reverseMax: 14, accel: 4, brakeDecel: 7, steerRate: 2.5, grip: 8, hoverHeight: 0.2, jumpVelocity: 5, mass: 86, stabilization: 14, balanceTolerance: 1, fallImmune: true, instability: 0, airControl: 0.3, wheeled: false };
const world = () => { const w = new CollisionWorld(); w.addCircle(POND.x, POND.z, 15, POND.y + 0.5, 'water'); return w; };
const under = { level: (x: number, z: number) => (pondDepth(x, z) > 0.02 ? POND.y + 0.05 * Math.sin(x * 2) : null), depth: pondDepth };
test('la planche traverse l’étang en flottant ; à pied on descend dans l’eau et on en ressort', () => {
  const ph = new HoverboardPhysics(world());
  ph.water = under;
  ph.teleport(POND.x + 22, POND.z, -Math.PI / 2);
  let over = 0;
  for (let i = 0; i < 60 * 8 && ph.x > POND.x - 20; i++) {
    ph.stepMounted(DT, { throttle: 1, brake: 0, steer: 0, jump: false, feetActive: false }, params, true);
    const w = under.level(ph.x, ph.z);
    if (w === null) continue;
    over++;
    assert.ok(ph.y > w - 0.02, `never under the water (${(ph.y - w).toFixed(3)})`);
  }
  assert.ok(ph.x < POND.x - 18 && over > 60, `went across (${(ph.x - POND.x).toFixed(1)})`);
  const w = new HoverboardPhysics(world());
  w.water = under;
  w.teleport(POND.x + 20, POND.z, 0);
  let deepest = 9;
  for (let i = 0; i < 60 * 30 && w.x > POND.x - 18; i++) { w.wade = pondDepth(w.x, w.z) / 0.6; w.stepWalking(DT, -1, 0, true, false); deepest = Math.min(deepest, w.y - getGroundHeight(w.x, w.z)); }
  assert.ok(Math.abs(deepest + POND.depth) < 0.06, `waded to the bed (${deepest.toFixed(2)})`);
  assert.ok(w.x <= POND.x - 18 && Math.abs(w.y - getGroundHeight(w.x, w.z)) < 0.05, 'and out on the other side');
});
test('ce qui conduit tout seul contourne toujours l’étang, et rien ne change sans eau', () => {
  const c = world(), hit: Parameters<CollisionWorld['resolveCircle']>[3] = [], p = { x: POND.x + 14.5, z: POND.z };
  c.resolveCircle(p, 0.55, POND.y, hit);
  assert.ok(hit.length > 0 && p.x > POND.x + 15, 'still in the way of the autopilots');
  assert.equal(new HoverboardPhysics(world()).water, null, 'the training lab stays dry');
});

test('réservé aux belles qualités : rien du tout en Mobile et Léger, une petite part en Standard, tout en Élevé et Ultra', () => {
  const q = Object.fromEntries(QUALITY_ORDER.map((m) => [m, getQualityProfile(m)]));
  for (const m of ['mobile', 'light'] as const) {
    const p = q[m];
    assert.deepEqual([p.trackMap, p.rippleMap, p.snowGlints, p.sprayGrains, p.waterCells], [0, 0, 0, 0, 0], m);
  }
  assert.ok(q.standard.trackMap > 0 && q.standard.trackMap <= 384 && q.standard.rippleMap === 0 && q.standard.waterCells === 0);
  for (const k of ['trackMap', 'rippleMap', 'sprayGrains', 'waterCells'] as const) assert.ok(q.high[k] > q.standard[k] && q.ultra[k] > q.high[k], k);
});
test('en qualité légère, le dessin du sol n’a pas un calcul de plus ; il reprend tout quand on monte la qualité', () => {
  const shader = () => {
    const m = new THREE.MeshStandardMaterial();
    addSnowLayer(m, 1, true);
    const s = { uniforms: {} as Record<string, unknown>, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
    m.onBeforeCompile(s as never, null as never);
    return { ...s, key: m.customProgramCacheKey(), m };
  };
  setGroundDetail(false);
  const poor = shader();
  for (const word of ['uTracks', 'uRipples', 'tzRelief', 'tzGlint']) assert.ok(!poor.fragmentShader.includes(word), word);
  assert.ok(!('uTracks' in poor.uniforms));
  const v = poor.m.version;
  setGroundDetail(true);
  const rich = shader();
  assert.ok(rich.fragmentShader.includes('uTracks') && rich.fragmentShader.includes('uRipples') && 'uTracks' in rich.uniforms);
  assert.ok(rich.key !== poor.key && poor.m.version > v, 'the materials already there are made again');
  setGroundDetail(false);
});
test('la licence de wobble-fx est gardée avec le jeu', () => {
  const t = readFileSync(new URL('../docs/licences/wobble-fx.txt', import.meta.url), 'utf8');
  assert.ok(/MIT/.test(t) && /dxu/.test(t) && /Permission is hereby granted/.test(t));
});
console.log(`${n} tests ok (sol)`);
