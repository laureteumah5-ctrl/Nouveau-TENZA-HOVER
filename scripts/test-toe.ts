// TENZA OPTIMIZATION ENGINE: far things put away and brought back, the other world put away whole,
// what the game needs never touched, distances and particles that follow the computer's speed.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Toe } from '../src/game/engine/Toe';

let passed = 0;
const failures: string[] = [];
const test = (name: string, f: () => void) => {
  try {
    f();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failures.push(name);
    console.log(`  ✗ ${name}\n    ${(e as Error).message}`);
  }
};

const box = (x: number, z: number, s = 4) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(s, s, s));
  m.position.set(x, s / 2, z);
  return m;
};
/** A scene: decor every 100 m along x, shops every 200 m, a police car, and a city-wide piece. */
function world() {
  const scene = new THREE.Scene(), decor = new THREE.Group(), shops = new THREE.Group(), city = new THREE.Group();
  scene.add(decor, shops, city);
  for (let x = 0; x <= 1000; x += 100) decor.add(box(x, 0));
  for (let x = 0; x <= 1000; x += 200) shops.add(box(x, 50, 20));
  const police = box(800, 0);
  scene.add(police);
  city.add(box(1500, 0, 3000));
  return { scene, decor, shops, city, police };
}
const inScene = (o: THREE.Object3D, scene: THREE.Scene) => {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) if (p === scene) return true;
  return false;
};

test('les décors loin du joueur sont rangés, ceux près de lui restent, et reviennent quand il s’approche', () => {
  const w = world(), t = new Toe();
  t.setDistances(240, 750, 1);
  assert.equal(t.addChildren(w.decor, 'detail'), 11);
  t.refresh(0, 0, 'tenza');
  const near = w.decor.children.filter(() => true);
  assert.equal(near.length, 3, 'within 240 m: 0, 100, 200');
  assert.equal(t.stats().away, 8);
  t.refresh(1000, 0, 'tenza');
  assert.deepEqual(w.decor.children.map((c) => Math.round(c.position.x)).sort((a, b) => a - b), [800, 900, 1000]);
  t.dispose();
  assert.equal(w.decor.children.length, 11, 'all back where they were');
});

test('les bâtiments restent jusqu’au bout de la vue ; les objets importants ne sont jamais touchés', () => {
  const w = world(), t = new Toe();
  t.setDistances(240, 750, 1);
  t.addChildren(w.shops, 'landmark');
  assert.equal(t.add(w.police, 'critical'), false, 'critical: not handed over');
  // (a piece spread over the whole city: left as it is)
  assert.equal(t.addChildren(w.city, 'detail', 90), 0);
  t.refresh(0, 0, 'tenza');
  assert.equal(w.shops.children.length, 4, 'shops up to 600 m (750 m from their edge): 800 and 1000 too far');
  t.refresh(-700, 0, 'tenza');
  assert.equal(w.shops.children.length, 1, 'from -700 m: only the first');
  assert.ok(inScene(w.police, w.scene), 'the police car stays');
});

test('l’autre monde est rangé en entier, puis remis au retour', () => {
  const w = world(), t = new Toe(), yde = new THREE.Group();
  w.scene.add(yde);
  t.addWorld(w.city, 'tenza');
  t.addWorld(yde, 'yaounde');
  t.update(30000, 0, 'yaounde');
  assert.ok(!inScene(w.city, w.scene) && inScene(yde, w.scene));
  assert.deepEqual(t.stats().worlds, { tenza: false, yaounde: true });
  t.update(0, 0, 'tenza');
  assert.ok(inScene(w.city, w.scene) && !inScene(yde, w.scene));
});

test('vu de l’avion (de haut) : tout le monde où l’on est est montré', () => {
  const w = world(), t = new Toe();
  t.setDistances(240, 750, 1);
  t.addChildren(w.decor, 'detail');
  t.refresh(0, 0, 'tenza');
  assert.equal(w.decor.children.length, 3);
  t.update(0, 0, 'tenza', 100, true);
  assert.equal(w.decor.children.length, 11);
  t.update(0, 0, 'yaounde', 100, true);
  assert.equal(w.decor.children.length, 0, 'not the other world');
});

test('les décors d’un monde sont rangés dans l’autre, même tout près', () => {
  const w = world(), t = new Toe();
  t.addChildren(w.decor, 'detail');
  t.refresh(0, 0, 'yaounde');
  assert.equal(w.decor.children.length, 0);
});

test('pas de clignotement au bord : un peu plus loin pour partir que pour revenir', () => {
  const w = world(), t = new Toe();
  t.setDistances(240, 750, 1);
  t.addChildren(w.decor, 'detail');
  const at = (x: number) => { t.refresh(x, 0, 'tenza'); return w.decor.children.some((c) => c.position.x === 500); };
  // (the box's edge 3.5 m before its centre)
  assert.equal(at(500 - 300), false);
  assert.equal(at(500 - 250), false, 'edge 246 m away: still away');
  assert.equal(at(500 - 240), true, 'back within 240 m');
  assert.equal(at(500 - 255), true, 'kept up to 255 m');
  assert.equal(at(500 - 262), false);
});

test('suit la vitesse de l’ordinateur : distances et particules plus petites sous 40 i/s, plus grandes au-dessus de 57', () => {
  const t = new Toe();
  t.setDistances(240, 750, 1.2);
  assert.equal(t.sample(30), false);
  assert.equal(t.sample(30), true, 'after 2 s');
  assert.equal(t.scale, 0.9);
  for (let i = 0; i < 20; i++) t.sample(10);
  assert.equal(t.scale, Toe.MIN_SCALE, 'not below 0.6');
  assert.equal(t.particles, 0.6);
  assert.equal(t.limit('landmark'), 750 * 0.9, 'buildings: at most down to 0.9');
  assert.equal(t.limit('critical'), Infinity);
  for (let i = 0; i < 200; i++) t.sample(60);
  assert.equal(t.scale, 1.2, 'up to 1.2 on HIGH and ULTRA');
  assert.equal(t.particles, 1, 'never more particles than the quality’s');
  t.setDistances(160, 520, 1);
  assert.equal(t.scale, 1, 'a lighter quality: back to 1 at most');
  for (let i = 0; i < 10; i++) assert.equal(t.sample(48), false, 'between 40 and 57: unchanged');
});

console.log(`\n${passed} réussis, ${failures.length} échoués`);
if (failures.length) process.exit(1);
