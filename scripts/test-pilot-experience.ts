// Experiences for TENZA PILOT's trainings (npm test): nothing without the
// player's agreement, nothing that says who, where or when, never too much;
// the player's ride seen as the pilot would have seen it; good rides told from
// bad ones; the server refuses what the game would not send.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import express from 'express';
import '../ai/lab/headless';
import type { Experience, PackedExperience } from '../src/ai/experience';
import type { RiddenMoment } from '../src/ai/riddenLine';

const { makeScenario } = await import('../ai/lab/scenarios');
const { LabEnv } = await import('../ai/lab/LabEnv');
const { referenceDrive } = await import('../ai/lab/reference');
const { AFTER, asSeenByPilot, stopFor } = await import('../src/ai/riddenLine');
const { OBS_AT, OBS_SIZE, castFan } = await import('../src/ai/observation');
const { EXP_FRAME, EXP_MAX, EXP_MIN, EXP_REFUSALS, factsOf, fromInts, judge, toInts, verdictOn } = await import('../src/ai/experience');
const { ExperienceRecorder, Tape } = await import('../src/ai/ExperienceRecorder');
const { EXP_BATCH, EXP_PER_DAY, LESSON_MAX, LESSON_TIME, experiences, pack } = await import('../src/systems/experiences');
const { FileExperienceStore, attachExperiences, openExperienceStore, openPacked } = await import('../server/experiences');
const { attachAdmin } = await import('../server/admin');
const { FileStore } = await import('../server/accounts');
const { mixFrom, sortExperiences, tally } = await import('../ai/learn/memory');
const { createDefaultGameState, sanitizeGameState } = await import('../src/systems/SaveSystem') as unknown as { createDefaultGameState: () => { settings: { pilotData?: boolean } }; sanitizeGameState: (r: unknown) => { settings: { pilotData?: boolean } } };
const { getSignal } = await import('../src/game/world/signals');
const { t } = await import('../src/utils/i18n');

let passed = 0;
const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failures.push(name);
    console.log(`  ✗ ${name}\n    ${(e as Error).message.split('\n').slice(0, 12).join('\n    ')}`);
  }
}
console.log('TENZA PILOT, expériences des joueurs');

/** Rides through the real city (the lab's), as the game would note them, and what the pilot really saw. */
function cityRides(from: number, to: number) {
  const out: { ride: RiddenMoment[]; truth: Float32Array[] }[] = [];
  for (let seed = from; seed < to; seed++) {
    const env = new LabEnv();
    env.reset(makeScenario('city', seed, 0.8));
    let ride: RiddenMoment[] = [], truth: Float32Array[] = [];
    while (env.outcome === 'running') {
      const s = env.sense(), d = referenceDrive(s), o = new Float32Array(OBS_SIZE), b = s.body, q = s.stopAt === null ? null : s.track.at(s.stopAt);
      env.observe(o);
      ride.push({
        body: { x: b.x, z: b.z, heading: b.heading, vx: b.vx, vz: b.vz, yawRate: b.yawRate, balance: b.balance, balanceVel: b.balanceVel, lateralG: b.lateralG, pitch: b.pitch, airborne: b.airborne },
        params: s.params, rays: castFan(b.heading, s.ray), movers: s.movers.map((m) => ({ x: m.x, z: m.z, heading: m.heading, speed: m.speed, hl: m.hl, hw: m.hw })), stop: q && { x: q.x, z: q.z }, drive: d.drive, steer: d.steer,
      });
      truth.push(o);
      env.step(d.drive, d.steer);
      if (ride.length === EXP_MAX + AFTER) {
        out.push({ ride, truth });
        ride = [];
        truth = [];
      }
    }
  }
  return out;
}
const rides = cityRides(5000, 5030);
const seen = rides.map((r) => ({ ...r, f: asSeenByPilot(r.ride) })).filter((r): r is typeof r & { f: Float32Array } => r.f !== null);
const goods = seen.filter((r) => judge(r.f)).map((r) => r.f);
const good = goods[0];
const change = (f: Float32Array, fn: (o: number, f: Float32Array) => void) => {
  const g = f.slice();
  for (let o = 0; o < g.length; o += EXP_FRAME) fn(o, g);
  return g;
};

await test('la conduite du joueur, revue comme le pilote l’aurait vue : la même chose au laboratoire', () => {
  assert.ok(seen.length > rides.length * 0.85, `${seen.length} of ${rides.length}`);
  let n = 0;
  const sum = new Float64Array(OBS_SIZE);
  for (const { f, truth } of seen) {
    let i0 = 0;
    while (i0 < truth.length && Math.abs(truth[i0][0] - f[0]) + Math.abs(truth[i0][2] - f[2]) + Math.abs(truth[i0][3] - f[3]) > 1e-6) i0++;
    assert.ok(i0 < truth.length, 'the same moments');
    for (let i = 0; i * EXP_FRAME < f.length; i++, n++) for (let k = 0; k < OBS_SIZE; k++) sum[k] += Math.abs(f[i * EXP_FRAME + k] - truth[i0 + i][k]);
  }
  const off = [...sum].map((s) => s / n);
  // The board, its place on the line, the line up to 14 m, the obstacles, what moves
  // (the last answer: unknown for the first moment only; further ahead the road they had not taken yet)
  for (const k of [...Array(14).keys(), OBS_AT.lat, OBS_AT.heading, ...Array.from({ length: 9 }, (_, i) => OBS_AT.preview + i), ...Array.from({ length: OBS_SIZE - OBS_AT.rays }, (_, i) => OBS_AT.rays + i)]) {
    // (the speeds a corner allows: a little off, they cut it their own way)
    const speed = k >= OBS_AT.preview && k < OBS_AT.preview + 9 && (k - OBS_AT.preview) % 3 === 2;
    assert.ok(off[k] < (speed ? 0.025 : 0.012), `number ${k}: ${off[k].toFixed(4)} away`);
  }
  assert.ok(off[OBS_AT.goal + 2] < 0.02, `the stop: ${off[OBS_AT.goal + 2]}`);
});

await test('feux : l’arrêt du joueur est la ligne du feu rouge ; carrefour à STOP ou clignotant : pas regardé', () => {
  let red = 0, free = 0;
  for (let time = 0; time < 120; time += 1.5) {
    const c = getSignal(60, 0, 'ew', time), at = stopFor(25, 7, Math.PI / 2, 8, time);
    if (c === 'red') {
      assert.ok(at && Math.abs(at.x - 43.4) < 0.01, JSON.stringify(at));
      red++;
    } else if (c === 'green') {
      assert.equal(at, null);
      free++;
    }
    // (just past the line: still seen, to know it was run)
    if (c === 'red') assert.ok(stopFor(45, 7, Math.PI / 2, 8, time), 'run through');
  }
  assert.ok(red > 5 && free > 5, `${red} red, ${free} green`);
  assert.equal(stopFor(575, 7, Math.PI / 2, 8, 0), undefined, 'the ring road has STOP signs');
});

await test('bonne ou mauvaise conduite : hors voie, trop vite, feu grillé, à contresens, zigzag : jamais un exemple', () => {
  assert.ok(goods.length > 40, `${goods.length} good rides`);
  assert.equal(judge(change(good, (o, f) => (f[o + OBS_AT.lat] = 0.4))), null, 'off the lane');
  assert.equal(judge(change(good, (o, f) => (f[o + OBS_AT.goal + 1] = 0.5))), null, '18 km/h over the limit');
  assert.equal(judge(change(good, (o, f) => { f[o] = 0.3; f[o + OBS_AT.goal + 2] = 1.02; })), null, 'through the red light');
  assert.equal(judge(change(good, (o, f) => (f[o + OBS_AT.heading] = -1))), null, 'the wrong way');
  assert.equal(judge(change(good, (o, f) => (f[o + OBS_SIZE + 1] = (o / EXP_FRAME) % 2 ? 0.6 : -0.6))), null, 'swerving');
  assert.equal(judge(change(good, (o, f) => (f[o] = 0.01))), null, 'standing');
  assert.equal(judge(good.subarray(0, (EXP_MIN - 1) * EXP_FRAME)), null, 'too short');
  // Someone 6 m ahead, closing at 36 km/h: braking hard is an example, going on is not
  const near = (drive: number) => change(good, (o, f) => {
    f.fill(0, o + OBS_AT.rays, o + OBS_SIZE);
    if (o !== 40 * EXP_FRAME) return;
    f.set([0.9, 0, 8.5 / 30, 0, -10 / 15, 0.15, 0.23], o + OBS_AT.movers);
    f[o + OBS_SIZE] = drive;
  });
  const calm = (drive: number) => change(near(drive), (o, f) => { if (o !== 40 * EXP_FRAME) f[o + OBS_SIZE] = Math.max(0, f[o + OBS_SIZE]); f[o + OBS_SIZE + 1] = 0; });
  assert.ok(factsOf(near(-1)).need > 4.5 && factsOf(near(-1)).need < 11, `${factsOf(near(-1)).need}`);
  assert.equal(judge(calm(-1)), 'avoided');
  assert.equal(judge(calm(0.5)), null, 'only lucky');
});

await test('anonyme : la même conduite ailleurs en ville donne exactement les mêmes nombres ; rien d’autre n’est envoyé', async () => {
  const r = seen.find((x) => judge(x.f))!, by = (v: number) => v + 120;
  const away = (m: RiddenMoment): RiddenMoment => ({ ...m, body: { ...m.body, x: by(m.body.x) }, movers: m.movers.map((q) => ({ ...q, x: by(q.x) })), stop: m.stop && { x: by(m.stop.x), z: m.stop.z } });
  const inside = Math.max(...r.ride.map((m) => m.body.x)) < 400 ? r : seen.find((x) => judge(x.f) && Math.max(...x.ride.map((m) => m.body.x)) < 400)!;
  const there = asSeenByPilot(inside.ride.map(away))!;
  assert.equal(there.length, inside.f.length);
  assert.ok(there.every((v, i) => Math.abs(v - inside.f[i]) < 2e-3), 'the place does not show');
  const p = await pack({ who: 'player', kind: 'good', frames: good });
  assert.deepEqual(Object.keys(p).sort(), ['data', 'kind', 'n', 'obs', 'v', 'who']);
  assert.ok(p.data.length < 20000, `${p.data.length} characters`);
  const back = (await openPacked(p))!;
  assert.ok(back && fromInts(back.ints).every((v, i) => Math.abs(v - good[i]) < 1e-4), 'packed and unpacked');
});

const noted: Experience[] = [];
const moments = (n: number) => rides.find((r) => judge(asSeenByPilot(r.ride) ?? new Float32Array(0)) && n <= r.ride.length)!.ride.slice(0, n);
await test('enregistreur : rien près d’un autre joueur ; un choc est gardé ; jamais trop à la fois', () => {
  const rec = new ExperienceRecorder((e) => noted.push(e));
  const play = (list: RiddenMoment[], near = false) => {
    for (const m of list) for (let k = 0; k < 6; k++) {
      rec.tick(1 / 60, near);
      rec.player(() => m);
    }
  };
  play(moments(EXP_MAX + AFTER), true);
  rec.mishap('hit');
  assert.equal(noted.length, 0, 'another player was near');
  play(moments(EXP_MAX + AFTER));
  assert.equal(noted.length, 1, JSON.stringify(rec.seen));
  assert.equal(noted[0].who, 'player');
  assert.ok(judge(noted[0].frames));
  // A hit: the moments before it; the ride that follows is no example
  for (let k = 0; k < 600; k++) rec.tick(0.1, false);
  play(moments(60));
  rec.mishap('hit');
  assert.equal(noted.length, 2);
  assert.equal(noted[1].kind, 'hit');
  rec.player(null);
  // Hits for ever: ten, then one a minute
  for (let k = 0; k < 400; k++) {
    play(moments(30));
    rec.mishap('hit');
  }
  assert.ok(noted.length < 2 + 10 + 400 * 3 / 60 + 2, `${noted.length} kept`);
});

await test('TENZA Pilote : garde les secondes d’avant un choc et quand le garde-fou a freiné, avec les réponses vraiment données', () => {
  const got: Experience[] = [], rec = new ExperienceRecorder((e) => got.push(e)), tape = new Tape('pilot', rec);
  const o = new Float32Array(OBS_SIZE);
  const run = (n: number, braking = false) => {
    for (let i = 0; i < n; i++) {
      rec.tick(0.1, false);
      o[0] = i / 100;
      o[14] = (i - 1) / 200;
      tape.see(o, 0);
      tape.guard(0.1, braking);
    }
  };
  run(120);
  tape.keep('hit');
  assert.equal(got.length, 1);
  assert.equal(got[0].frames.length, EXP_MAX * EXP_FRAME);
  assert.ok(Math.abs(got[0].frames[OBS_SIZE] - got[0].frames[0] / 2) < 1e-6, 'the answer to that moment, not to the one before');
  run(30);
  run(6, true);
  assert.equal(got.length, 1, 'not before it is over');
  run(12);
  assert.deepEqual(got.map((e) => e.kind), ['hit', 'guard']);
  rec.tick(0.1, true);
  tape.see(o, 0);
  tape.keep('hit');
  assert.equal(got.length, 2, 'another player near: forgotten');
});

// --- The server ------------------------------------------------------------
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenza-experiences-')), KEY = 'test-only-admin-key';
const app = express(), store = new FileExperienceStore(dir);
attachExperiences(app, Promise.resolve({ store }), 100);
attachAdmin(app, Promise.resolve({ store: new FileStore(dir) }), KEY, [], undefined, undefined, Promise.resolve({ store }));
const srv = http.createServer(app);
await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
const realFetch = globalThis.fetch;
const post = (body: unknown, ip = '10.0.0.1') => realFetch(`${base}/api/experiences`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip }, body: typeof body === 'string' ? body : JSON.stringify(body) });
const admin = (p: string, body?: unknown, key = KEY) => realFetch(`${base}/api/admin${p}`, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', 'X-Admin-Key': key }, body: body ? JSON.stringify(body) : undefined });
const zipped = (f: Float32Array, more: Partial<PackedExperience> = {}): PackedExperience => {
  const ints = toInts(f);
  return { v: 1, obs: 1, who: 'player', kind: 'good', n: f.length / EXP_FRAME, data: gzipSync(Buffer.from(ints.buffer)).toString('base64'), ...more };
};

await test('serveur : prend ce que le jeu envoie, refuse le reste (faux, trop gros, archive piégée, faux exemple)', async () => {
  const r = await post({ experiences: [zipped(goods[0]), zipped(goods[1]), zipped(goods[1])] });
  assert.equal(r.status, 200);
  assert.equal(((await r.json()) as { kept: number }).kept, 2, 'the same one twice counts once');
  const bad: unknown[] = [
    {}, { experiences: [] }, { experiences: 'x' }, { experiences: [null] }, { experiences: Array(9).fill(zipped(goods[2])) },
    { experiences: [zipped(goods[2], { who: 'Emma' as never })] }, { experiences: [zipped(goods[2], { kind: 'other' as never })] }, { experiences: [zipped(goods[2], { n: 30 })] },
    { experiences: [zipped(goods[2], { obs: 2 })] }, { experiences: [zipped(goods[2], { data: 'AAAA'.repeat(50) })] },
    { experiences: [zipped(goods[2], { data: gzipSync(Buffer.alloc(20e6)).toString('base64').slice(0, 39000) })] }, // (20 MB once unpacked)
    { experiences: [zipped(change(good, (o, f) => (f[o + 3] = 2.5)))] }, { experiences: [zipped(change(good, (o, f) => (f[o + OBS_AT.lat] = 1)))] }, // (called good: it is not)
    { experiences: [zipped(good, { who: 'pilot' })] }, // (the pilot is not its own example)
  ];
  for (const b of bad) assert.equal((await post(b)).status, 400, JSON.stringify(b).slice(0, 120));
  assert.equal((await post(JSON.stringify({ experiences: 'x'.repeat(400_000) }))).status, 413);
  assert.equal((await post('{oops')).status, 400);
  assert.equal((await store.count()).counts.reduce((s, c) => s + c.n, 0), 2);
  // Nothing more than the known fields is kept
  await post({ experiences: [{ ...zipped(goods[3]), name: 'Emma', x: 12, at: 5 }] }, '10.0.0.77');
  assert.deepEqual(Object.keys((await store.read(0, 9))[2]).sort(), ['data', 'day', 'id', 'kind', 'n', 'obs', 'v', 'who']);
  assert.match((await store.read(0, 9))[2].day, /^\d{4}-\d\d-\d\d$/);
});

await test('serveur : limite par adresse, au plus tant de chaque sorte, effacé après 180 jours, fermé sans base de données', async () => {
  let last = 0;
  for (let i = 0; i < 14; i++) last = (await post({ experiences: Array(8).fill({}) }, '10.0.0.9')).status;
  assert.equal(last, 429);
  assert.equal((await post({ experiences: [zipped(goods[4])] }, '10.0.0.10')).status, 200, 'the others go on');
  const d2 = fs.mkdtempSync(path.join(os.tmpdir(), 'tenza-experiences-')), few = new FileExperienceStore(d2, 5);
  const one = (k: number, kind: 'good' | 'hit') => ({ e: zipped(good, { kind }), sum: `${kind}${k}` });
  await few.add([one(0, 'hit')], '2026-01-01');
  for (let k = 0; k < 12; k++) await few.add([one(k, 'good')], '2026-06-01');
  let c = await few.count();
  assert.deepEqual(c.counts.map((x) => [x.kind, x.n]).sort(), [['good', 5], ['hit', 1]], 'the good ones do not push the hits out');
  await few.add([one(99, 'good')], '2026-08-01');
  c = await few.count();
  assert.deepEqual([c.counts.map((x) => x.kind), c.oldest], [['good'], '2026-06-01'], 'the old one is gone');
  await few.prune('2027-03-01');
  assert.equal((await few.count()).counts.length, 0, 'gone even when nothing new comes');
  assert.equal((await openExperienceStore({ RENDER: 'true' } as NodeJS.ProcessEnv)).store, null);
  const shut = express();
  attachExperiences(shut, Promise.resolve({ store: null }));
  const s2 = http.createServer(shut);
  await new Promise<void>((r) => s2.listen(0, '127.0.0.1', r));
  assert.equal((await realFetch(`http://127.0.0.1:${(s2.address() as { port: number }).port}/api/experiences`, { method: 'POST' })).status, 503);
  s2.close();
});

await test('administrateurs seulement : compte, téléchargement, effacement ; l’adresse n’est écrite nulle part', async () => {
  for (const p of ['/experiences', '/experiences/export']) assert.equal((await admin(p, undefined, 'wrong-key-000')).status, 401);
  assert.equal((await realFetch(`${base}/api/experiences`)).status, 404, 'players cannot read them');
  const r = (await (await admin('/experiences')).json()) as { total: number; kinds: { kind: string; player: number }[] };
  assert.equal(r.total, 4);
  assert.equal(r.kinds.reduce((s, k) => s + k.player, 0), 4);
  const x = (await (await admin('/experiences/export?after=1')).json()) as { experiences: { id: number }[]; next: number | null };
  assert.deepEqual([x.experiences.map((e) => e.id), x.next], [[2, 3, 4], null]);
  await new Promise((f) => setTimeout(f, 500));
  assert.ok(!fs.readFileSync(path.join(dir, 'experiences.json'), 'utf8').includes('10.0.0.'), 'no address');
  assert.equal(((await (await admin('/experiences/clear', {})).json()) as { erased: number }).erased, 4);
  assert.equal((await store.count()).counts.length, 0);
});

// --- The agreement -----------------------------------------------------------
await test('accord : non au départ, et seulement un vrai oui compte', () => {
  const s = createDefaultGameState();
  assert.ok(!s.settings.pilotData);
  assert.ok(!sanitizeGameState({ ...s, settings: { ...s.settings, pilotData: 'yes' } }).settings.pilotData);
  assert.equal(sanitizeGameState({ ...s, settings: { ...s.settings, pilotData: true } }).settings.pilotData, true);
  for (const l of ['fr', 'en', 'es'] as const) for (const k of ['title', 'what', 'never', 'agree', 'off', 'on', 'full', 'closed', 'saver', 'rights']) assert.notEqual(t(`xp_${k}`, l), `xp_${k}`, `${k} (${l})`);
  assert.ok(t('xp_on', 'fr', { n: 3, max: EXP_PER_DAY }).includes('3 sur 60'));
});

await test('leçon : tout est regardé, chaque refus dit pourquoi, rien près d’un autre joueur', () => {
  const got: Experience[] = [], why: string[] = [], rec = new ExperienceRecorder((e) => got.push(e), (w) => why.push(w));
  const play = (list: RiddenMoment[], near = false) => {
    for (const m of list) for (let k = 0; k < 6; k++) {
      rec.tick(1 / 60, near);
      rec.player(() => m);
    }
  };
  // The same good ride three times: three moments, no 40 s to wait in between
  for (let k = 0; k < 3; k++) {
    play(moments(EXP_MAX + AFTER));
    rec.player(null);
    rec.tick(1, false);
  }
  assert.deepEqual([got.length, why.length], [3, 0]);
  play(moments(EXP_MAX + AFTER), true);
  assert.deepEqual([got.length, rec.riding, rec.paused], [3, false, true]);
  // Far too fast: told, not kept
  play(moments(EXP_MAX + AFTER).map((m) => ({ ...m, body: { ...m.body, vx: m.body.vx * 4, vz: m.body.vz * 4 } })));
  assert.equal(got.length, 3);
  assert.ok(why.length === 1 && why[0] !== 'plain', why.join());
  // Every reason has its words, in the three languages; and the judge says the same as before
  for (const l of ['fr', 'en', 'es'] as const) for (const k of [...EXP_REFUSALS.map((r) => (r === 'close' ? 'close_to' : r)), 'title', 'how', 'private', 'start', 'end', 'give', 'erase', 'close', 'none', 'thanks', 'lost']) assert.notEqual(t(`xl_${k}`, l), `xl_${k}`, `${k} (${l})`);
  for (const f of goods) assert.equal(verdictOn(f), judge(f));
});

await test('leçon : rien ne part avant le oui ; « effacer » efface ; « donner » envoie tout, même sans l’accord général', async () => {
  const calls: string[] = [];
  let answer: number | null = null;
  globalThis.fetch = (async (u: string, o?: RequestInit) => {
    const url = String(u);
    if (url.endsWith('/needs')) return realFetch(`${base}/api/experiences/needs`);
    if (url.includes('/api/experiences')) {
      calls.push(String(o?.body ?? ''));
      if (answer) return new Response('{}', { status: answer });
      return realFetch(`${base}/api/experiences`, { method: 'POST', headers: { ...(o?.headers as object), 'X-Forwarded-For': '10.0.0.201' }, body: o?.body, signal: o?.signal });
    }
    return new Response(JSON.stringify({ enabled: true, ok: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;
  Object.assign(globalThis, { location: { protocol: 'http:', origin: base, hostname: '127.0.0.1' } });
  localStorage.clear();
  const total = async () => (await store.count()).counts.reduce((n, c) => n + c.n, 0), before = await total();
  let i = 0;
  const ride = (n: number, who: 'player' | 'npc' = 'player') => {
    const rec = experiences.recorder(false)!;
    for (let k = 0; k < n; k++) rec.offer({ who, kind: who === 'npc' ? 'stuck' : 'good', frames: goods[i++ % goods.length] });
  };
  const settled = async (until: () => boolean) => {
    for (let k = 0; k < 200 && !until(); k++) await new Promise((r) => setTimeout(r, 20));
  };
  assert.equal(await experiences.ask(), true);
  assert.equal(experiences.recorder(false), null, 'no lesson, no agreement: nothing recorded');
  assert.ok(experiences.startLesson() && !experiences.startLesson());
  ride(3);
  ride(1, 'npc');
  experiences.endLesson();
  assert.equal(experiences.recorder(false), null, 'over: nothing more recorded');
  await experiences.flush();
  assert.deepEqual([experiences.lessonNow()!.stage, experiences.lessonNow()!.good, experiences.lessonNow()!.hard, calls.length], ['done', 3, 0, 0]);
  experiences.dropLesson();
  await experiences.flush();
  assert.deepEqual([experiences.lessonNow(), calls.length, await total()], [null, 0, before], 'erased: nothing left the device');
  // Given: in as many envelopes as it takes
  const n = Math.min(goods.length, EXP_BATCH + 2);
  i = 0;
  experiences.startLesson();
  ride(n);
  experiences.endLesson();
  experiences.giveLesson();
  await settled(() => experiences.lessonNow()!.stage !== 'sending');
  const l = experiences.lessonNow()!;
  assert.deepEqual([l.stage, l.kept, calls.length, await total()], ['thanks', n, Math.ceil(n / EXP_BATCH), before + n]);
  assert.ok(calls.every((c) => Object.keys(JSON.parse(c)).join() === 'experiences'));
  assert.equal(experiences.recorder(false), null, 'giving one lesson is not agreeing to the rest');
  // Never too much, never too long
  experiences.startLesson();
  ride(LESSON_MAX + 5);
  assert.deepEqual([experiences.lessonNow()!.stage, experiences.lessonNow()!.good], ['done', LESSON_MAX]);
  experiences.dropLesson();
  experiences.startLesson();
  const rec = experiences.recorder(false)!;
  rec.tick(0.1, false);
  rec.player(() => moments(1)[0]);
  for (let k = 0; k <= LESSON_TIME; k++) experiences.tickLesson(1);
  assert.equal(experiences.lessonNow()!.stage, 'done');
  experiences.dropLesson();
  // The server does not want it: said, and nothing is kept
  answer = 400;
  experiences.startLesson();
  ride(1);
  experiences.endLesson();
  experiences.giveLesson();
  await settled(() => experiences.lessonNow()!.stage !== 'sending');
  assert.equal(experiences.lessonNow()!.stage, 'lost');
  // Erased while it is on its way: let go
  answer = 429;
  experiences.dropLesson();
  experiences.startLesson();
  ride(1);
  experiences.endLesson();
  experiences.giveLesson();
  await new Promise((r) => setTimeout(r, 60));
  const asked = calls.length;
  experiences.dropLesson();
  await experiences.flush();
  assert.deepEqual([experiences.lessonNow(), calls.length], [null, asked]);
  await store.clear();
  localStorage.clear();
  globalThis.fetch = realFetch;
});

await test('sans accord rien ne part ; avec accord oui ; accord retiré : ce qui attendait est effacé ; au plus 60 par jour', async () => {
  const calls: string[] = [];
  let answer: number | null = null;
  globalThis.fetch = (async (u: string, o?: RequestInit) => {
    const url = String(u);
    if (url.includes('/api/experiences')) {
      calls.push(String(o?.body ?? ''));
      if (answer) return new Response('{}', { status: answer });
      return realFetch(`${base}/api/experiences`, { method: 'POST', headers: { ...(o?.headers as object), 'X-Forwarded-For': '10.0.0.200' }, body: o?.body, signal: o?.signal });
    }
    return new Response(JSON.stringify({ enabled: true, ok: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;
  Object.assign(globalThis, { location: { protocol: 'http:', origin: base, hostname: '127.0.0.1' } });
  let i = 0;
  const give = (n: number) => {
    const rec = experiences.recorder(true)!;
    for (let k = 0; k < n; k++) {
      for (let j = 0; j < 700; j++) rec.tick(0.1, false);
      rec.offer({ who: 'player', kind: 'good', frames: goods[i++ % goods.length] });
    }
  };
  assert.equal(experiences.recorder(false), null);
  await experiences.flush();
  assert.equal(calls.length, 0);
  give(3);
  assert.equal(experiences.status().waiting, 3);
  assert.equal(experiences.recorder(false), null);
  assert.equal(experiences.status().waiting, 0, 'forgotten at once');
  await experiences.flush();
  assert.equal(calls.length, 0, 'nothing left');
  give(3);
  await experiences.flush();
  assert.equal(calls.length, 1);
  assert.deepEqual(Object.keys(JSON.parse(calls[0])), ['experiences']);
  assert.deepEqual([experiences.status().waiting, experiences.status().today, (await store.count()).counts[0].n], [0, 3, 3]);
  // Turned off while they are being sent
  give(2);
  const going = experiences.flush();
  experiences.recorder(false);
  await going;
  assert.deepEqual([calls.length, experiences.status().today], [1, 3], 'nothing went out');
  // Busy server: kept for later, never more than a few
  answer = 429;
  give(EXP_BATCH - 1);
  await experiences.flush();
  give(20);
  assert.ok(experiences.status().waiting <= 16, `${experiences.status().waiting}`);
  answer = 200;
  while (experiences.state() === 'on') {
    if (!experiences.status().waiting) give(1);
    await experiences.flush();
  }
  assert.deepEqual([experiences.state(), experiences.status().today, experiences.recorder(true)], ['full', EXP_PER_DAY, null]);
  // A server without storage: not asked again
  localStorage.clear();
  experiences.recorder(false);
  answer = 503;
  give(1);
  const before = calls.length;
  await experiences.flush();
  assert.deepEqual([experiences.state(), experiences.recorder(true), calls.length], ['closed', null, before + 1]);
  globalThis.fetch = realFetch;
});

await test('mémoire : les exemples et les erreurs ne se mélangent jamais ; un entraînement de plus sur ce qui a échoué', () => {
  const usual = { straight: 0.6, curves: 1, tight: 1.6, circuit: 1.4, obstacles: 2.6, stops: 1.1, traffic: 1.5, people: 1, surprise: 1.9, weather: 1, slopes: 0.8, city: 1.6 };
  // A walker crossing right in front, then hit
  const walker = (k: number) => change(good, (o, f) => {
    f.fill(0, o + OBS_AT.movers, o + OBS_SIZE);
    const left = f.length / EXP_FRAME - o / EXP_FRAME;
    if (left < 20) f.set([0.9, (left / 20) * 0.3, (left * 0.8 + 0.1 * k) / 30, -0.1, -8 / 15, 0.15, 0.23], o + OBS_AT.movers);
  });
  const lines = [
    ...goods.slice(0, 20).map((f) => zipped(f)), zipped(goods[0]),
    ...Array.from({ length: 25 }, (_, k) => zipped(walker(k), { kind: 'hit', who: k % 2 ? 'npc' : 'pilot' })),
    { ...zipped(change(good, (o, f) => (f[o + OBS_AT.lat] = 1))) },
  ].map((e) => JSON.stringify(e));
  const m = sortExperiences([...lines, '{broken', '']);
  assert.ok(m.examples.length + m.refused.alike === 20 && m.examples.length > 15, JSON.stringify(m.refused));
  assert.ok(m.examples.every((e) => e.who === 'player' && judge(e.frames)));
  assert.equal(m.situations.length, 25);
  assert.deepEqual([m.refused.twice, m.refused.broken], [1, 2]);
  const c = tally(m.situations);
  assert.equal((c.skills.people ?? 0) + (c.skills.surprise ?? 0), 25, JSON.stringify(c));
  const mix = mixFrom(usual, m.situations);
  assert.ok(mix.surprise + mix.people > usual.surprise + usual.people && mix.surprise <= usual.surprise * 2 && mix.straight === usual.straight, JSON.stringify(mix));
  assert.deepEqual(mixFrom(usual, m.situations.slice(0, 19)), usual, 'too few to say');
});

srv.close();
console.log(`${passed} ok${failures.length ? `, FAIL: ${failures.join(' | ')}` : ''}`);
process.exit(failures.length ? 1 : 0);
