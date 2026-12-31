// The pilot in the game (npm test): the ONNX file answers as PyTorch did when
// it was written, in the very engine the browser uses; it is the brain's
// current pilot; one run at a time for everyone; and whenever it cannot be
// trusted it says nothing (the game's usual driving takes over).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ort from 'onnxruntime-web/wasm';
import { ANSWER_LIFE, DECIDE_EVERY, PilotMind, unfit, type PilotCard, type PilotEngine } from '../src/ai/PilotMind';
import { ACT_SIZE, LAYOUTS, OBS_FULL } from '../src/ai/observation';
import { network } from '../ai/lab/network';
import type { LabEnv } from '../ai/lab/LabEnv';
import { strategyFor } from '../src/pwa/swRoutes';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f: string) => fs.readFileSync(path.join(ROOT, f));
const json = (f: string) => JSON.parse(read(f).toString());
const floats = (s: string) => new Float32Array(Uint8Array.from(Buffer.from(s, 'base64')).buffer);

let failed = 0, passed = 0;
async function test(name: string, f: () => void | Promise<void>) {
  try {
    await f();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failed++;
    console.log(`  ✗ ${name}\n    ${(e as Error).message.split('\n').join('\n    ')}`);
  }
}

console.log('TENZA PILOT, ONNX');
const card = json('src/ai/pilot/pilot.json') as PilotCard;
// (how many numbers it reads: an earlier pilot, the first ones only)
const OBS = card.obsSize;
const model = read('src/ai/pilot/pilot.onnx');
const brain = json('ai/brain/versions.json') as { current: number };
const check = json(`ai/brain/pilot-v${card.version}.check.json`) as { n: number; observations: string; actions: string };
const seen = floats(check.observations), want = floats(check.actions);

ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmBinary = read('node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm');
const session = await ort.InferenceSession.create(new Uint8Array(model), { executionProviders: ['wasm'] });
let running = 0, most = 0, batches: number[] = [];
const engine: PilotEngine = {
  async run(x, n) {
    most = Math.max(most, ++running);
    batches.push(n);
    const { action } = await session.run({ observation: new ort.Tensor('float32', x, [n, OBS]) });
    running--;
    return action.data as Float32Array;
  },
};
const worst = (a: ArrayLike<number>, b: ArrayLike<number>) => Array.from(a).reduce((m, v, i) => Math.max(m, Math.abs(v - b[i])), 0);

await test('le fichier est le pilote retenu par le cerveau, intact, fait pour ce que le jeu lui montre', () => {
  assert.equal(card.version, brain.current);
  assert.equal(card.bytes, model.length);
  assert.equal(card.sha256, createHash('sha256').update(model).digest('hex'));
  assert.equal(LAYOUTS[card.obsVersion], card.obsSize);
  assert.equal(unfit(card), null);
  assert.ok(unfit({ ...card, obsVersion: 99 }) && unfit({ ...card, obsSize: OBS - 1 }));
  assert.throws(() => new PilotMind({ ...card, obsVersion: 99 }, engine), /observation v99/);
});

await test('mêmes réponses que PyTorch et que le laboratoire, sur 64 moments de vrais trajets', async () => {
  assert.equal(seen.length, check.n * OBS);
  const all = await engine.run(seen, check.n);
  assert.ok(worst(all, want) < 1e-4, `PyTorch: ${worst(all, want)}`);
  // one at a time: the same as all together
  for (let i = 0; i < 8; i++) assert.ok(worst(await engine.run(seen.slice(i * OBS, (i + 1) * OBS), 1), want.slice(i * ACT_SIZE, (i + 1) * ACT_SIZE)) < 1e-4);
  const lab = network(json(`ai/brain/pilot-v${card.version}.json`));
  for (let i = 0; i < check.n; i++) {
    const a = lab({ observe: (out: Float32Array) => out.set(seen.subarray(i * OBS, (i + 1) * OBS)) } as unknown as LabEnv);
    assert.ok(worst([a.drive, a.steer], want.slice(i * ACT_SIZE, (i + 1) * ACT_SIZE)) < 1e-4, `lab ${i}`);
  }
});

const show = (i: number) => (out: Float32Array, at: number) => (out.set(seen.subarray(i * OBS, (i + 1) * OBS), at), true);

await test('80 pilotes, une seule session : une décision commune toutes les 0,1 s, jamais deux calculs à la fois', async () => {
  const mind = new PilotMind(card, engine);
  const seats = Array.from({ length: 80 }, (_, i) => mind.join(show(i % check.n)));
  most = 0;
  batches = [];
  for (let now = 0, k = 0; now < 2000; now += 16.7, k++) {
    const p = mind.update(now);
    // (asked again while it works: nothing more starts)
    assert.equal(mind.update(now + 1), null);
    await p;
  }
  assert.equal(most, 1);
  assert.ok(batches.length >= 18 && batches.length <= 21 && batches.every((n) => n === 80), `${batches.length} runs`);
  seats.forEach((s, i) => {
    const a = s.answer(2000)!, w = want.slice((i % check.n) * ACT_SIZE, (i % check.n + 1) * ACT_SIZE);
    assert.ok(a && worst([a.drive, a.steer], w) < 1e-4, `seat ${i}: its own answer`);
  });
  assert.ok(mind.stats.totalMs / mind.stats.runs < 60, `${(mind.stats.totalMs / mind.stats.runs).toFixed(1)} ms`);
  console.log(`    (80 pilotes : ${(mind.stats.totalMs / mind.stats.runs).toFixed(2)} ms par décision commune)`);
  // one gets off, one has nothing to decide: the others keep the right answers
  seats[0].leave();
  assert.equal(mind.seated, 79);
  assert.equal(seats[0].answer(2000), null);
});

await test('les pilotes d’avant roulent encore : chacun lit sa part de ce que le jeu montre', async () => {
  for (const size of Object.values(LAYOUTS)) {
    const got: number[] = [], mind = new PilotMind({ ...card, obsVersion: Number(Object.keys(LAYOUTS).find((v) => LAYOUTS[+v] === size)), obsSize: size }, { run: async (o, n) => { got.push(o.length); assert.ok(o.every((v, i) => v === Math.floor(i / size) * 1000 + (i % size))); return new Float32Array(n * ACT_SIZE); } });
    // (more seats than the first buffer holds)
    for (let k = 0; k < 40; k++) mind.join((o, at) => { for (let i = 0; i < OBS_FULL; i++) o[at + i] = k * 1000 + i; return true; });
    await mind.update(0);
    assert.deepEqual([got, mind.stats.failed], [[40 * size], 0]);
  }
});

await test('dans le doute il se tait : réponse trop vieille, chiffres impossibles, moteur en panne (puis arrêté), siège quitté', async () => {
  const mind = new PilotMind(card, engine), s = mind.join(show(3));
  let away = false;
  const idle = mind.join((out, at) => !away && show(5)(out, at));
  assert.equal(s.answer(0), null, 'nothing decided yet');
  await mind.update(1000);
  assert.ok(s.answer(1000) && s.answer(1000 + ANSWER_LIFE) && !s.answer(1000 + ANSWER_LIFE + 1) && !s.answer(999));
  away = true;
  await mind.update(1000 + ANSWER_LIFE + 1);
  assert.ok(s.answer(1360) && !idle.answer(1360), 'the one with nothing to decide gets no old answer');

  let mode = 'nan', runs = 0;
  const bad = new PilotMind(card, {
    async run(_x, n) {
      runs++;
      if (mode === 'nan') return new Float32Array(n * ACT_SIZE).fill(NaN);
      if (mode === 'big') return new Float32Array(n * ACT_SIZE).fill(7);
      if (mode === 'short') return new Float32Array(1);
      throw new Error('broken');
    },
  });
  const q = bad.join(show(0));
  await bad.update(0);
  assert.equal(q.answer(0), null, 'not a number');
  mode = 'big';
  await bad.update(DECIDE_EVERY);
  assert.deepEqual(q.answer(DECIDE_EVERY), { drive: 1, steer: 1 }, 'never more than the controls go');
  const warn = console.warn;
  console.warn = () => {};
  mode = 'short';
  await bad.update(1000);
  assert.ok(bad.alive, 'once is forgiven');
  mode = 'throw';
  await bad.update(2000);
  await bad.update(3000);
  console.warn = warn;
  assert.ok(!bad.alive && q.answer(3000) === null && bad.update(9000) === null, 'three in a row: left alone');
  assert.equal(runs, 5);

  // got off while it was thinking: no answer comes late
  let open!: (v: Float32Array) => void;
  const slow = new PilotMind(card, { run: () => new Promise((r) => { open = r; }) }), z = slow.join(show(0));
  const p = slow.update(0);
  z.leave();
  open(new Float32Array(ACT_SIZE));
  await p;
  assert.ok(z.last === null && slow.seated === 0 && slow.update(5000) === null);
});

await test('jamais téléchargé avec le jeu : hors de la liste d’installation, gardé à part une fois utilisé', () => {
  const plugin = read('scripts/vite-sw-plugin.ts').toString();
  assert.match(plugin, /wasm\|onnx/);
  assert.equal(strategyFor('/assets/ort-wasm-simd-threaded-abc.wasm', 'GET'), 'media');
  assert.equal(strategyFor('/assets/pilot-abc.onnx', 'GET'), 'media');
  assert.equal(strategyFor('/assets/index-abc.js', 'GET'), 'cache-first');
  // (only loaded on demand: the game's own code never imports it straight away)
  const engineFile = read('src/ai/pilotEngine.ts').toString();
  assert.ok(!/^import .*from 'onnxruntime-web(\/wasm)?'/m.test(engineFile));
});

console.log(`\n${passed} réussis, ${failed} échoués`);
process.exit(failed ? 1 : 0);
