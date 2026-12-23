// The anime speed effect (npm test): its strength by speed, the steps, the
// cars brushed past, the record, the setting, what it costs, its sounds.
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { LINES, SpeedLines } from '../src/game/engine/SpeedLines';
import { RUSH_COLORS } from '../src/game/engine/speedColors';
import { QUALITY_ORDER } from '../src/game/engine/quality';
import { NEAR_WINDOW, SpeedRush, TIERS_KMH, rushLevel, speedFxOn, type NearCar, type RushEvent } from '../src/systems/SpeedRush';
import { t } from '../src/utils/i18n';
import * as THREE from 'three';

const src = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
let n = 0;
const test = (name: string, fn: () => void) => { fn(); n++; console.log(`  ✓ ${name}`); };
const DT = 1 / 30;
/** Rides `seconds` at the speeds of `at` (s → km/h), with the cars of `cars`. */
const ride = (r: SpeedRush, seconds: number, at: (s: number) => number, o: { cars?: (s: number) => NearCar[]; mph?: boolean; record?: number } = {}) => {
  const out: RushEvent[] = [];
  for (let s = 0; s < seconds; s += DT) out.push(...r.update(DT, at(s), o.cars?.(s) ?? [], o.mph ?? false, o.record ?? 0));
  return out;
};
const tiers = (e: RushEvent[]) => e.flatMap((x) => (x.type === 'tier' ? [x.value] : []));
console.log('Effet de vitesse');

test('rien en roulant doucement, puis de plus en plus fort, à fond vers 210 km/h', () => {
  for (const v of [0, 10, 20, 50]) assert.equal(rushLevel(v, false), 0);
  assert.equal(rushLevel(20, true), 0, 'the boost alone at a crawl: nothing');
  let last = 0;
  for (let v = 55; v <= 210; v += 5) { const k = rushLevel(v, false); assert.ok(k > last); last = k; }
  assert.equal(rushLevel(320, true), 1);
  assert.ok(rushLevel(65, true) > rushLevel(65, false) + 0.2, 'the boost is felt on the small boards too');
});

test('un palier une fois en montant, pas à chaque aller-retour autour', () => {
  const r = new SpeedRush();
  assert.deepEqual(tiers(ride(r, 70, (s) => Math.min(320, s * 5))), [...TIERS_KMH]);
  assert.equal(r.tier, 5);
  const w = new SpeedRush();
  assert.deepEqual(tiers(ride(w, 40, (s) => 100 + 8 * Math.sin(s * 2))), [100], 'around 100');
  assert.deepEqual(tiers(ride(w, 20, (s) => (s < 10 ? 60 : 110))), [100], 'after really slowing down: again');
});

test('plusieurs paliers d’un coup : seulement le plus haut ; en mph : 60, 90…', () => {
  assert.deepEqual(tiers(ride(new SpeedRush(), 1, () => 260)), [250]);
  assert.deepEqual(tiers(ride(new SpeedRush(), 70, (s) => Math.min(320, s * 5), { mph: true })), [60, 90, 120, 150, 180]);
});

test('une voiture frôlée compte une fois, une touchée, lente ou loin jamais', () => {
  const pass = (min: number, rel: number, id = 1, t0 = 0) => (s: number): NearCar[] => (Math.abs(s - t0 - 1) < 1 ? [{ id, gap: min + Math.abs(s - t0 - 1) * 10, rel, side: 1 }] : []);
  const near = (e: RushEvent[]) => e.flatMap((x) => (x.type === 'near' ? [x.combo] : []));
  assert.deepEqual(near(ride(new SpeedRush(), 3, () => 90, { cars: pass(0.6, 90) })), [1]);
  assert.deepEqual(near(ride(new SpeedRush(), 3, () => 90, { cars: pass(0, 90) })), [], 'touched');
  assert.deepEqual(near(ride(new SpeedRush(), 3, () => 90, { cars: pass(0.6, 15) })), [], 'riding beside it');
  assert.deepEqual(near(ride(new SpeedRush(), 3, () => 90, { cars: pass(2.4, 90) })), [], 'the next lane');
  const r = new SpeedRush();
  const three = (s: number) => [0, 2.5, 5].flatMap((at, i) => pass(0.5, 100, i + 1, at)(s));
  assert.deepEqual(near(ride(r, 8, () => 100, { cars: three })), [1, 2, 3], 'one after the other');
  ride(r, NEAR_WINDOW + 1, () => 100);
  assert.equal(r.combo, 0);
});

test('un record est dit une fois par trajet, avec la vitesse atteinte', () => {
  const rec = (e: RushEvent[]) => e.flatMap((x) => (x.type === 'record' ? [Math.round(x.kmh)] : []));
  // (the game raises the saved record while riding: the one at the start counts)
  assert.deepEqual(rec(ride(new SpeedRush(), 60, (s) => Math.min(142, s * 4), { record: 120 })), [142]);
  assert.deepEqual(rec(ride(new SpeedRush(), 60, (s) => Math.min(110, s * 4), { record: 120 })), []);
  assert.deepEqual(rec(ride(new SpeedRush(), 60, (s) => Math.min(40, s * 4), { record: 0 })), [], 'a first ride');
});

test('le réglage : allumé par défaut, gardé par la sauvegarde, dans la pause', () => {
  assert.equal(speedFxOn(undefined), true);
  assert.equal(speedFxOn({ speedFx: false } as never), false);
  assert.match(src('systems/SaveSystem.ts'), /settingsRaw\.speedFx/);
  assert.match(src('components/PauseModal.tsx'), /setSetting\('speedFx'/);
  for (const l of ['fr', 'en', 'es', 'de', 'ja'] as const) for (const k of ['speed_fx', 'rush_1', 'rush_2', 'rush_3', 'rush_4', 'rush_5', 'rush_near', 'rush_record']) assert.notEqual(t(k, l), k, `${l} ${k}`);
});

test('léger : moins de lignes sur les petits appareils, rien de dessiné sous 50 km/h', () => {
  let last = 0;
  for (const q of QUALITY_ORDER) { assert.ok(LINES[q] > last && LINES[q] <= 190); last = LINES[q]; }
  assert.equal(RUSH_COLORS.length, TIERS_KMH.length + 1);
  const l = new SpeedLines(), cam = new THREE.PerspectiveCamera(62, 1.6, 0.1, 1000);
  l.update(DT, 0, 0, 0, 1, cam, 'light');
  assert.ok(l.group.children.every((m) => !m.visible));
  for (let i = 0; i < 60; i++) l.update(DT, 0.8, 2, 0, 1, cam, 'light');
  assert.equal(l.state.lines, LINES.light);
  assert.deepEqual(l.state.centre.map((v) => Math.abs(Math.round(v))), [0, 0], 'looking back: from the middle');
  for (let i = 0; i < 90; i++) l.update(DT, 0, 0, 0, 1, cam, 'light');
  assert.equal(l.state.lines, 0, 'gone once slow again');
});

test('les sons sont là, petits, et leur source CC0 est notée', () => {
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  for (const f of ['speed-boom', 'near-miss-a', 'near-miss-b']) {
    assert.ok(statSync(new URL(`../src/assets/sounds/${f}.mp3`, import.meta.url)).size < 40_000);
    assert.match(src('utils/soundSamples.ts'), new RegExp(f));
  }
  for (const id of ['755054', '877978', '536017']) assert.ok(readme.includes(id), id);
});

console.log(`${n} tests OK`);
