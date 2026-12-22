// Weak devices (npm test): the light shading still fits three's shaders, the
// far versions of the models, what is out of the picture is not drawn, the
// quality of a weak device; the sculpted passers-by (light, whole, dressed);
// and collisions that a slow frame must not jump over.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { liteChunks } from '../src/game/engine/liteShading';
import { FAR_FROM, FarView } from '../src/game/engine/farView';
import { FAR } from '../src/game/engine/cityLods';
import { loadCityModels } from '../src/game/engine/CityModels';
import * as shape from '../src/game/engine/PeopleShapes';
import * as brain from '../src/game/engine/NpcBrain';
import { AutoQuality, DynamicResolution, QUALITY_ORDER, deviceQuality } from '../src/game/engine/quality';
import { HoverboardPhysics } from '../src/game/engine/HoverboardPhysics';
import { CollisionWorld } from '../src/game/engine/CollisionSystem';
import { joinStill, mergeByArea } from '../src/game/world/geometry';

let passed = 0;
const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) {
  try { await fn(); passed++; console.log(`  ✓ ${name}`); } catch (e) { failures.push(name); console.log(`  ✗ ${name}\n    ${(e as Error).message}`); }
}
const tris = (g: THREE.BufferGeometry) => (g.index ? g.index.count : g.attributes.position.count) / 3;

async function main() {
  console.log('Appareils faibles, personnages légers, collisions');
  await test('light shading: every shader chunk it changes is still there in this version of three', () => {
    const src = THREE.ShaderChunk as unknown as Parameters<typeof liteChunks>[0];
    const c = liteChunks(src);
    assert.ok(c, 'three changed: the light shading no longer applies');
    assert.ok(Object.entries(c!).some(([k, v]) => v !== (src as unknown as Record<string, string>)[k]));
  });
  await test('far models: every car has a much lighter one, with the same points', async () => {
    const m = (await loadCityModels())!;
    const paints = [...m.keys()].filter((k) => /^car\/.*\/paint$/.test(k));
    assert.ok(paints.length >= 5, `${paints.length}`);
    for (const k of paints) {
      const near = m.get(k)!, far = m.get(k + FAR);
      assert.ok(far, k);
      assert.ok(tris(far!) < tris(near) * 0.5, `${k} ${tris(far!)} / ${tris(near)}`);
      assert.equal(far!.attributes.position, near.attributes.position);
    }
  });
  await test('view: behind = not drawn, near = in full, far = light, close by = always', () => {
    const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 1000);
    cam.position.set(0, 2, 0);
    cam.lookAt(0, 2, -100);
    cam.updateMatrixWorld(true);
    const v = new FarView();
    assert.equal(v.level(0, 0, 500, 2), 1, 'before the first frame: everything');
    v.set(cam, 'mobile', 0);
    assert.equal(v.level(0, 1, -20, 2), 1);
    assert.equal(v.level(0, 1, -FAR_FROM.mobile - 5, 2), 2);
    assert.equal(v.level(0, 1, 60, 2), 0);
    assert.equal(v.level(0, 1, 4, 2), 1, 'right behind: may come into the picture at once');
    for (let i = 1; i < QUALITY_ORDER.length; i++) assert.ok(FAR_FROM[QUALITY_ORDER[i]] > FAR_FROM[QUALITY_ORDER[i - 1]]);
  });
  await test('weak hardware starts light, never heavier than usual; very slow: down without waiting', () => {
    assert.equal(deviceQuality('light', { cores: 2, memoryGb: 2 }), 'mobile');
    assert.equal(deviceQuality('standard', { gpu: 'Google SwiftShader' }), 'mobile');
    assert.equal(deviceQuality('mobile', { cores: 4, memoryGb: 4 }), 'mobile');
    assert.equal(deviceQuality('standard', { cores: 8, memoryGb: 8, gpu: 'NVIDIA GeForce' }), 'standard');
    const a = new AutoQuality();
    let s = 0;
    while (!a.sample(9, 1, false) && s < 60) s++;
    assert.ok(s < 60, 'the resolution is not at its lowest, still steps down');
    assert.ok(DynamicResolution.VERY_LOW_FPS > AutoQuality.VERY_LOW_FPS, 'the resolution goes first');
  });
  await test('sculpted people: light, about a quarter far away, all sound', () => {
    const body = (far: boolean) => {
      const parts = [shape.torsoShape('f', far), shape.headShape('long', far)];
      for (const m of [false, true]) parts.push(shape.upperArmShape(true, m, far), shape.forearmShape(true, m, far), shape.thighShape(m, far), shape.shinShape(m, far), shape.footShape(m, far));
      for (const g of parts) {
        const n = g.attributes.position.count;
        for (const a of ['normal', 'color', 'chan']) assert.equal(g.attributes[a].count, n, a);
        for (const x of g.attributes.position.array) assert.ok(Number.isFinite(x));
        // turned outwards: a closed shape has a volume above 0
        const p = g.attributes.position, idx = g.index, v = [0, 1, 2].map(() => new THREE.Vector3());
        let vol = 0;
        for (let i = 0; i < tris(g) * 3; i += 3) {
          for (let k = 0; k < 3; k++) v[k].fromBufferAttribute(p, idx ? idx.getX(i + k) : i + k);
          vol += v[0].dot(v[1].clone().cross(v[2])) / 6;
        }
        assert.ok(vol > 0, 'inside out');
      }
      return parts.reduce((s, g) => s + tris(g), 0);
    };
    const near = body(false), far = body(true);
    assert.ok(near < 4800, `near ${near}`);
    assert.ok(far < near * 0.35, `far ${far} / ${near}`);
    for (const h of ['short', 'afro', 'bun', 'long', 'cap'] as const) assert.ok(tris(shape.headShape(h, true)) < tris(shape.headShape(h)));
  });
  await test('clothes: every style is seen, beards on men only, a size apart, cyclists reach the pedals', () => {
    const clothes = new Set<number>();
    let beards = 0;
    for (let id = 1; id <= 600; id++) {
      const kind = (['walker', 'jogger', 'cyclist', 'hoverboarder'] as const)[id % 4];
      const o = brain.outfitOf(id, kind), c = Math.floor(o.code);
      clothes.add(c & 7);
      assert.equal(Boolean(c & 8), o.body === 'f');
      if (c & 16) { beards++; assert.equal(o.body, 'm'); }
      assert.ok(o.size > 0.88 && o.size < 1.05 && (kind !== 'cyclist' || o.size === 1));
      if ((c & 7) === 1 || (c & 7) === 6) assert.equal(o.sleeves, 'long', 'a jacket has sleeves');
    }
    assert.equal(clothes.size, 7);
    assert.ok(beards > 30);
    const code = brain.styleCode({ clothes: 6, woman: true, beard: false, eyes: 3, shoes: 3, seed: 5 });
    assert.ok(Math.floor(code) === 6 + 8 + 96 + 384 && code % 1 > 0.9);
  });
  await test('still things: joined per material, and cut by area without losing a triangle', () => {
    const g = new THREE.Group(), mat = new THREE.MeshBasicMaterial(), other = new THREE.MeshBasicMaterial();
    for (let i = 0; i < 5; i++) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(), i < 4 ? mat : other);
      m.position.x = i * 3;
      g.add(m);
    }
    joinStill(g, [mat]);
    let n = 0;
    g.traverse((o) => { if ((o as THREE.Mesh).isMesh) n += tris((o as THREE.Mesh).geometry); });
    assert.equal(n, 60);
    assert.equal(g.children.length, 2);
    const parts = [0, 10, 900].map((x) => new THREE.BoxGeometry().toNonIndexed().translate(x, 0, 0));
    const areas = mergeByArea(parts);
    assert.equal(areas.length, 2);
    assert.equal(areas.reduce((s, a) => s + tris(a), 0), 36);
  });

  const params = {
    maxSpeed: 90, reverseMax: 14, accel: 4, brakeDecel: 7, steerRate: 2.5, grip: 8, hoverHeight: 0.2, jumpVelocity: 5,
    mass: 86, stabilization: 14, balanceTolerance: 1, fallImmune: true, instability: 0, airControl: 0.3, wheeled: false,
  };
  const none = { throttle: 0, brake: 0, steer: 0, jump: false, feetActive: false };
  await test('a slow frame (10 a second) at 300 km/h: what moves is looked for every metre', () => {
    const ph = new HoverboardPhysics(new CollisionWorld());
    ph.teleport(-16, 100, 0);
    ph.vx = 0;
    ph.vz = 300 / 3.6;
    let last = ph.z, gap = 0, n = 0;
    ph.stepMounted(0.1, none, params, true, () => { gap = Math.max(gap, Math.abs(ph.z - last)); last = ph.z; n++; });
    assert.ok(ph.z - 100 > 7 && gap < 0.9 && n >= 9, `${gap} ${n}`);
  });
  await test('thrown off at 300 km/h, a slow frame: a rail still stops the body', () => {
    const w = new CollisionWorld();
    w.addSegment(-40, 104, 20, 104, 0.15);
    const ph = new HoverboardPhysics(w);
    ph.teleport(-16, 100, 0);
    ph.vx = 0;
    ph.vz = 300 / 3.6;
    for (let i = 0; i < 20; i++) { ph.stepSliding(0.1); assert.ok(ph.z < 104, `through the rail (${ph.z})`); }
  });

  console.log(`\n${passed} réussis, ${failures.length} échoués`);
  if (failures.length) process.exit(1);
}
void main();
