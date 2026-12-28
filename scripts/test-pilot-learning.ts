// TENZA PILOT's continuous improvement (npm test): the judge lets nothing worse
// in, a real older pilot is refused on real trips, going back puts the very file
// that drove before in the game again, and the server only says what goes wrong.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { Brain, type Book } from '../ai/learn/book';
import { exams, fresh, judge, tests } from '../ai/learn/judge';
import { CRUISE, FRESH, ON_ICE, PASSING, duel, heads, verdict, type Played, type Town, type Trip } from '../ai/learn/verdict';
import { FileExperienceStore, needsOf } from '../server/experiences';
import { EXP_FRAME, EXP_VERSION } from '../src/ai/experience';
import { OBS_AT, OBS_VERSION } from '../src/ai/observation';

const ROOT = path.resolve(import.meta.dirname, '..');
let passed = 0;
const failures: string[] = [];
async function test(name: string, f: () => void | Promise<void>) {
  try {
    await f();
    passed++;
    console.log(`ok   ${name}`);
  } catch (e) {
    failures.push(name);
    console.log(`FAIL ${name}\n     ${(e as Error).message.split('\n').join('\n     ')}`);
  }
}

// --- the verdict, on results made up for the purpose --------------------------
const KIND = ['city', 'tight', 'people', 'stops'];
/** `n` new trips and two exams; `bad`: which trips fail (by number), and how. */
function played(bad: Record<number, string> = {}, o: { reward?: number; guard?: number; over?: number; exam?: Record<number, string>; towns?: Partial<Town>[] } = {}): Played {
  const make = (t: string, n: number, b: Record<number, string>): Trip[] => Array.from({ length: n }, (_, i) => ({
    test: t, id: `${i}`, kind: KIND[i % 4], ok: !b[i], out: b[i] ?? 'arrived', reward: 30 + (i % 7) + (o.reward ?? 0) * (0.5 + (i % 3) / 2), time: 30, guard: o.guard ?? 0.004, over: o.over ?? 0.05, speed: 8,
  }));
  return { trips: [...make('exam normal', 200, o.exam ?? {}), ...make(FRESH, 1200, bad)], towns: (o.towns ?? [{}, {}]).map((t, seed) => ({ seed, ridden: 20, cars: 0, things: 0, npcs: 0, reds: 0, stuck: 0, ...t })) };
}
const some = (from: number, n: number, how = 'offTrack', step = 5) => Object.fromEntries(Array.from({ length: n }, (_, i) => [from + i * step, how]));
const now = played(some(0, 20));

await test('le hasard est compté juste : pile ou face', () => {
  assert.ok(Math.abs(heads(5, 5) - 1 / 32) < 1e-12 && Math.abs(heads(1, 2) - 0.75) < 1e-12 && heads(0, 9) === 1);
  assert.ok(Math.abs(heads(500, 1000) - 0.5126) < 0.001, `${heads(500, 1000)}`);
  assert.ok(heads(9, 10) < 0.05 && heads(7, 10) > 0.05);
  // Trip by trip, and only on the same trips
  const d = duel('x', played(some(0, 5)).trips, now.trips);
  assert.deepEqual([d.trips, d.won, d.lost], [1400, 15, 0]);
  assert.throws(() => duel('x', now.trips.slice(1), now.trips), /against/);
  assert.throws(() => duel('x', [{ ...now.trips[0], id: 'other' }], now.trips), /not ridden by both/);
});

await test('refusé : un choc, un moins bon, un pareil, un chanceux ; accepté : un meilleur seulement', () => {
  const says = (p: Played, about: RegExp, accepted = false) => {
    const v = verdict(p, now);
    assert.equal(v.accepted, accepted, v.reasons.join(' ; '));
    assert.match(v.reasons.join(' ; '), about);
  };
  says(now, /not better/);
  says(played(some(0, 5)), /more new trips succeed: 15 won, 0 lost/, true);
  says(played(some(0, 20), { reward: 1 }), /rides better/, true);
  // One vehicle touched is enough, however good the rest
  says(played({ 3: 'hitVehicle' }, { reward: 5 }), /1 vehicles or people touched/);
  says(played({}, { reward: 5, towns: [{ cars: 1 }, {}] }), /touched/);
  // (even when the current pilot touches some too)
  assert.equal(verdict(played({ 3: 'hitPerson' }), played(some(0, 60, 'hitPerson'))).accepted, false);
  says(played(some(0, 40)), /fresh: .*20 trips lost, 0 won/);
  says(played({}, { exam: { 7: 'offTrack' }, reward: 5 }), /exam normal: 99.5 % against 100.0 %/);
  says(played(some(0, 17)), /not better/); // 3 won, 0 lost: luck
  says(played(some(0, 20), { reward: -2 }), /rides less well/);
  says(played({}, { reward: 5, guard: 0.01 }), /guard brakes/);
  says(played({}, { reward: 5, over: 0.07 }), /over the speed limits more often \(7.0 % of the time against 5.0 %\)/);
  says(played({}, { reward: 5, over: 0 }), /more new trips/, true);
  says(played({}, { reward: 5, towns: [{ things: 5 }, {}] }), /town, things/);
  says(played({}, { reward: 5, towns: [{}] }), /town was not ridden/);
  says(played({}, { reward: NaN }), /impossible numbers/);
  // Better as a whole, worse at one skill
  const mixed = { ...Object.fromEntries(Array.from({ length: 20 }, (_, i) => [2 + i * 4 + 400, 'offTrack'])) };
  says(played(mixed), /new trips, people: 20 lost, 5 won/);
  // The player's rules, however good the rest: 5 km/h over at most, quick, slow vehicles gone past
  const better = played({}, { reward: 5 }), change = (f: (t: Trip, i: number) => Partial<Trip>): Played => ({ ...better, trips: better.trips.map((t, i) => ({ ...t, ...f(t, i) })) });
  says(change((_, i) => ({ fast: i === 900 ? 0.1 : 0 })), /more than 5 km\/h over the limit on 1 trips/);
  says(change(() => ({ speed: 7.4 })), /too slow: 26.6 km\/h against 28.8/);
  says(change(() => ({ speed: 7.8, fast: 0 })), /more new trips/, true);
  const past = (n: number): Trip[] => Array.from({ length: 100 }, (_, i) => ({ test: PASSING, id: `${i}`, kind: 'city', ok: true, out: 'arrived', reward: -7, time: 70, guard: 0, passed: i < n ? 2 : 0 }));
  const both = (n: number) => verdict({ ...better, trips: [...better.trips, ...past(n)] }, { ...now, trips: [...now.trips, ...past(0)] });
  assert.equal(both(80).accepted, true, both(80).why);
  const set = (held: number, above: number): Trip[] => [30, 110].map((k) => ({ test: CRUISE, id: `${k}`, kind: `${k} km/h`, ok: true, out: 'arrived', reward: 5, time: 45, guard: 0, clear: 30, held: 30 * (k === 110 ? held : 1), above }));
  const chose = (held: number, above: number) => verdict({ ...better, trips: [...better.trips, ...set(held, above)] }, { ...now, trips: [...now.trips, ...set(1, 0)] });
  assert.equal(chose(0.97, 2).accepted, true, chose(0.97, 2).why);
  assert.match(chose(0.4, 2).why, /chosen speed of 110 km\/h held 40.0 % of the time only/);
  assert.match(chose(1, 5.4).why, /5.4 km\/h above the chosen speed of 30 km\/h/);
  assert.match(both(70).why, /goes past 70.0 % of the slow vehicles only/);
  // Straight and bold: refused when it zigzags (it then starts its lesson again) or is slower than the usual autopilot alone
  const inTown = (sway: number, time: number): Trip[] => Array.from({ length: 50 }, (_, i) => ({ test: 'autopilot', id: `${i}`, kind: 'city', ok: true, out: 'arrived', reward: -7, time, guard: 0, sway, usual: 70 }));
  const rode = (sway: number, time: number) => verdict({ ...better, trips: [...better.trips, ...inTown(sway, time)] }, { ...now, trips: [...now.trips, ...inTown(0.05, 70)] });
  assert.equal(rode(0.06, 68).accepted, true, rode(0.06, 68).why);
  assert.match(rode(0.2, 68).why, /zigzags in town: 0.200 m\/s/);
  assert.match(rode(0.06, 73).why, /slower in town than the autopilot alone/);
  const swaying = (a: number, b: number) => verdict({ ...now, trips: now.trips.map((t) => ({ ...t, sway: a })) }, { ...now, trips: now.trips.map((t) => ({ ...t, sway: b })) });
  assert.match(swaying(0.2, 0.15).why, /zigzags more than the current pilot/);
  assert.ok(swaying(0.2, 0.15).again && !swaying(0.15, 0.15).again);
  assert.match(swaying(0.1, 0.15).why, /zigzags far less/);
  assert.equal(swaying(0.1, 0.15).accepted, true);
  // Sheets of ice: better there is a progress when it is no luck, worse there is a no, somebody touched too
  const onIce = (bad: Record<number, string>): Trip[] => Array.from({ length: 2400 }, (_, i) => ({ test: ON_ICE, id: `${i}`, kind: 'ice', ok: !bad[i], out: bad[i] ?? 'arrived', reward: 60, time: 40, guard: 0.004, over: 0.05, speed: 8 }));
  const icy = (mine: Record<number, string>, p: Played = now) => verdict({ ...p, trips: [...p.trips, ...onIce(mine)] }, { ...now, trips: [...now.trips, ...onIce(some(0, 36))] });
  assert.equal(icy(some(0, 12)).accepted, true, icy(some(0, 12)).why);
  assert.match(icy(some(0, 12)).why, /more trips on ice succeed: 24 won, 0 lost out of 2400/);
  assert.match(icy(some(0, 31)).why, /not better/); // 5 won, 0 lost: 1 chance in 32, not enough here
  assert.match(icy(some(0, 60), better).why, /ice: .*24 trips lost, 0 won/);
  assert.match(icy({ 9: 'hitPerson' }, better).why, /1 vehicles or people touched/);
  assert.equal(icy(some(0, 12), played(some(0, 22))).accepted, false, 'not at the price of the other trips');
  // Not one new trip: no way in
  const only = (p: Played): Played => ({ ...p, trips: p.trips.filter((t) => t.test !== FRESH) });
  assert.match(verdict(only(played({}, { reward: 5 })), only(now)).why, /no new trip/);
});

await test('les trajets du juge : les deux examens de toujours, et des nouveaux à chaque tirage, jamais ceux des entraînements', () => {
  assert.deepEqual(Object.values(exams()).map((l) => l.length), [1200, 600]);
  const a = fresh(20261223, 500), b = fresh(20261224, 500), seeds = (l: typeof a) => new Set(l.map((t) => t[1]));
  assert.equal(a.length, 6000);
  assert.ok([...seeds(b)].every((s) => !seeds(a).has(s)), 'other trips the next day');
  for (let d = 20261201; d < 20261600; d++) for (const [, s] of fresh(d, 1)) assert.ok(s >= 50_000 && s + 500 < 1_000_000);
  // Both pilots get the very same jobs
  for (const [, jobs] of tests(20261223, 0.1)) assert.deepEqual(jobs('b').map((j) => ({ ...j, pilot: 'a' })), jobs('a'));
});

const book = JSON.parse(fs.readFileSync(path.join(ROOT, 'ai/brain/versions.json'), 'utf8')) as Book;
await test('pour de vrai : la version 1, moins bonne, est refusée par le juge, et le livre ne bouge pas', async () => {
  const files = ['ai/brain/versions.json', 'src/ai/pilot/pilot.json'].map((f) => path.join(ROOT, f)), before = files.map((f) => fs.readFileSync(f, 'utf8'));
  const r = await judge({ candidate: path.join(ROOT, 'ai/brain/pilot-v1.json'), against: path.join(ROOT, `ai/brain/pilot-v${book.current}.json`), version: book.current, draw: 7, size: 0.05 });
  assert.equal(r.accepted, false, r.why);
  assert.ok(Object.keys(r.tests).length >= 1 && r.tests['exam normal'].candidate.all.trips === 60);
  assert.deepEqual(files.map((f) => fs.readFileSync(f, 'utf8')), before);
});

// --- going back, on a copy ------------------------------------------------------
await test('retour en arrière : le fichier exact qui roulait avant revient ; sinon, arrêt ; tout est noté', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenza-brain-'));
  fs.mkdirSync(path.join(dir, 'ai/brain'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'src/ai/pilot'), { recursive: true });
  const put = (f: string, d: unknown) => fs.writeFileSync(path.join(dir, f), Buffer.isBuffer(d) ? d : JSON.stringify(d));
  const model = (id: number) => Buffer.from(`model ${id}`), card = (id: number) => ({ version: id, bytes: model(id).length, sha256: createHash('sha256').update(model(id)).digest('hex') });
  const v = (id: number, accepted = true) => ({ id, file: `pilot-v${id}.pt`, date: '2026-12-23', accepted, why: '' });
  // (1 never drove in the game, 3 was refused)
  put('ai/brain/versions.json', { current: 4, versions: [v(1), v(2), v(3, false), v(4)] });
  for (const id of [2, 4]) {
    put(`ai/brain/pilot-v${id}.onnx`, model(id));
    put(`ai/brain/pilot-v${id}.card.json`, card(id));
  }
  const brain = new Brain(dir, () => '2026-12-24');
  const game = () => [fs.readFileSync(path.join(dir, 'src/ai/pilot/pilot.onnx'), 'utf8'), JSON.parse(fs.readFileSync(path.join(dir, 'src/ai/pilot/pilot.json'), 'utf8'))];
  brain.place();
  assert.deepEqual(game(), ['model 4', card(4)]);
  assert.throws(() => brain.back('x', 3), /cannot go/);
  assert.throws(() => brain.back('x', 1), /cannot go/);
  assert.match(brain.back('hits walls'), /version 2 is back/);
  assert.deepEqual(game(), ['model 2', card(2)]);
  assert.deepEqual([brain.book.current, brain.book.versions[3].withdrawn], [2, { date: '2026-12-24', why: 'hits walls' }]);
  // No earlier one: nobody rides with a model, until asked again
  assert.match(brain.back('again'), /usual autopilot.*no earlier/);
  assert.deepEqual(game(), ['model 2', { ...card(2), stopped: 'again' }]);
  brain.resume();
  assert.deepEqual(game(), ['model 2', card(2)]);
  assert.throws(() => brain.resume(), /not stopped/);
  brain.back('better after all', 4);
  assert.deepEqual([game()[0], brain.book.versions[3].withdrawn], ['model 4', undefined]);
  assert.deepEqual(brain.journal.map((l) => [l.what, l.version]), [['back', 2], ['stopped', 2], ['resumed', 2], ['back', 4]]);
  // Refused, but chosen by the owner of the game: it drives, and one can go back to it
  put('ai/brain/versions.json', { current: 4, versions: [v(1), v(2), { ...v(3, false), chosen: { date: '2026-12-24', why: 'asked' } }, v(4)] });
  put('ai/brain/pilot-v3.onnx', model(3));
  put('ai/brain/pilot-v3.card.json', card(3));
  assert.match(brain.back('x'), /version 3 is back/);
  brain.back('y', 4);
  // A file changed since it was checked never goes in
  put('ai/brain/pilot-v2.onnx', Buffer.from('model X'));
  assert.throws(() => brain.back('x', 2), /not the file/);
  assert.deepEqual([game()[0], brain.book.current], ['model 4', 4]);
  fs.rmSync(dir, { recursive: true });
});

await test('le jeu a bien le pilote du livre, et son fichier est gardé pour un retour', () => {
  const k = new Brain().kept(book.current)!;
  assert.ok(k.model.equals(fs.readFileSync(path.join(ROOT, 'src/ai/pilot/pilot.onnx'))));
  const { stopped, ...card } = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/ai/pilot/pilot.json'), 'utf8'));
  assert.deepEqual(card, k.card);
  assert.equal(stopped, book.stopped?.why);
  assert.ok(!book.versions.find((v) => v.id === book.current)!.withdrawn);
});

await test('serveur : dit seulement quelles situations ratent, et rien sous 20', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenza-needs-')), store = new FileExperienceStore(dir);
  // Hits with somebody walking right in front
  const clip = (k: number, kind: 'hit' | 'good') => {
    const a = new Int16Array(30 * EXP_FRAME);
    for (let i = 0; i < 30; i++) {
      const o = i * EXP_FRAME;
      a[o + OBS_AT.movers] = 12000;
      a[o + OBS_AT.movers + 2] = 1000 + k;
      a[o + OBS_AT.movers + 5] = 1800;
    }
    return { e: { v: EXP_VERSION, obs: OBS_VERSION, who: 'player' as const, kind, n: 30, data: gzipSync(Buffer.from(a.buffer)).toString('base64') }, sum: `${kind} ${k}` };
  };
  await store.add(Array.from({ length: 30 }, (_, k) => clip(k, 'good')), '2026-12-23');
  await store.add(Array.from({ length: 19 }, (_, k) => clip(k, 'hit')), '2026-12-23');
  assert.deepEqual(await needsOf(store), { situations: 19, needs: {} });
  await store.add([clip(19, 'hit')], '2026-12-23');
  const n = await needsOf(store);
  assert.equal(n.situations, 20);
  assert.ok(Object.keys(n.needs).length === 1 && ['people', 'surprise'].includes(Object.keys(n.needs)[0]) && Object.values(n.needs)[0] === 2, JSON.stringify(n));
  await new Promise((r) => setTimeout(r, 400)); // (the store writes a moment later)
  fs.rmSync(dir, { recursive: true });
});

console.log(`${passed} ok${failures.length ? `, FAIL: ${failures.join(' | ')}` : ''}`);
process.exit(failures.length ? 1 : 0);
