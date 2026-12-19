// Painted skies (npm test): which picture at which game hour, the manual
// choices, the crossfades, the save, the files and the setting's texts.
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

const sky = await import('../src/data/skybox');
const { createDefaultGameState, sanitizeGameState } = await import('../src/systems/SaveSystem');
const { SKY_TRANSLATIONS } = await import('../src/utils/i18n_sky');

let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
};
console.log('Ciel');

test('auto : matin 5 h – 11 h 59, midi 12 h – 17 h 59, soir 18 h – 4 h 59', () => {
  for (const [h, id] of [[6, 'matin'], [9, 'matin'], [11.4, 'matin'], [12.6, 'midi'], [15, 'midi'], [17.4, 'midi'], [18.6, 'soir'], [22, 'soir'], [2, 'soir'], [4.4, 'soir']] as const) {
    assert.equal(sky.skyboxAt(h), id, `${h} h`);
    assert.equal(sky.skyboxWeights(h, 'auto').w[id], 1, `${h} h: only ${id}`);
  }
});

test('fondus d’une heure de jeu autour de 5 h, 12 h et 18 h', () => {
  for (const h of [5, 12, 18]) {
    const { w } = sky.skyboxWeights(h, 'auto');
    const vals = Object.values(w).filter((v) => v > 0);
    assert.equal(vals.length, 2, `${h} h: two pictures`);
    for (const v of vals) assert.ok(Math.abs(v - 0.5) < 1e-9, `${h} h: half and half`);
  }
  // weights always sum to 1, and change smoothly
  let prev = sky.skyboxWeights(0, 'auto');
  for (let h = 0.05; h <= 24; h += 0.05) {
    const cur = sky.skyboxWeights(h, 'auto');
    const sum = cur.w.matin + cur.w.midi + cur.w.soir;
    assert.ok(Math.abs(sum - 1) < 1e-9, `${h}: sum ${sum}`);
    for (const id of sky.SKYBOX_IDS) assert.ok(Math.abs(cur.w[id] - prev.w[id]) < 0.08, `${h}: ${id} jumps`);
    assert.ok(Math.abs(cur.amount - prev.amount) < 0.05, `${h}: amount jumps`);
    prev = cur;
  }
});

test('la nuit, le ciel du soir reste en fond, discret ; le jour, l’image entière', () => {
  assert.equal(sky.skyboxWeights(1, 'auto').amount, sky.NIGHT_AMOUNT);
  assert.equal(sky.skyboxWeights(13, 'auto').amount, 1);
  // (bright through the sunset, dimmed at night, at any setting)
  assert.equal(sky.skyboxWeights(19, 'auto').light, 1);
  assert.equal(sky.skyboxWeights(23, 'auto').light, sky.NIGHT_LIGHT);
  assert.equal(sky.skyboxWeights(23, 'midi').light, sky.NIGHT_LIGHT);
  assert.equal(sky.skyboxWeights(8, 'soir').light, 1);
});

test('manuel : toujours le même ciel ; classique : plus d’image', () => {
  for (const id of sky.SKYBOX_IDS) for (const h of [3, 9, 15, 21]) {
    const r = sky.skyboxWeights(h, id);
    assert.equal(r.w[id], 1);
    assert.equal(r.amount, 1);
  }
  assert.equal(sky.skyboxWeights(13, 'classic').amount, 0);
});

test('les images existent (2048 et 1024 px) ; le réglage est sauvegardé', () => {
  for (const id of sky.SKYBOX_IDS) for (const light of [false, true]) {
    const f = `public/${sky.skyboxUrl(id, light)}`;
    assert.ok(fs.existsSync(f), f);
    assert.ok(!sky.skyboxUrl(id, light).startsWith('/'), 'relative path (the preview)');
  }
  const s = sanitizeGameState(JSON.parse(JSON.stringify({ ...createDefaultGameState(), skybox: 'soir' })));
  assert.equal(s.skybox, 'soir');
  assert.equal(sanitizeGameState(JSON.parse(JSON.stringify({ ...createDefaultGameState(), skybox: 'nuit' }))).skybox, 'auto');
});

test('textes en français, anglais et espagnol', () => {
  const keys = Object.keys(SKY_TRANSLATIONS.fr).sort();
  for (const l of ['en', 'es'] as const) assert.deepEqual(Object.keys(SKY_TRANSLATIONS[l]).sort(), keys);
  for (const m of sky.SKYBOX_MODES) assert.ok(SKY_TRANSLATIONS.fr[`sky_${m}`], m);
});

console.log(`  ${passed} tests OK`);
