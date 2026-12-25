// TENZA AI CONTROL CENTER (npm test) : la page des développeurs montre ce que les
// entraînements et le juge ont écrit, et dit « inconnu » quand elle ne sait pas.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import express from 'express';
import { FileStore } from '../server/accounts';
import { attachAdmin } from '../server/admin';
import { Nights, REPO, REPORTS, ROUNDS, WORKFLOW, control, controlPage, nextRound, nightsFrom } from '../server/controlCenter';
import { sessionOf, withSession, type Session } from '../ai/learn/sessions';
import type { Book } from '../ai/learn/book';
import type { Report } from '../ai/learn/judge';

let passed = 0;
const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failures.push(name);
    console.log(`  ✗ ${name}\n    ${(e as Error).message.split('\n').join('\n    ')}`);
  }
}
const read = <T>(f: string) => JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, '..', f), 'utf8')) as T;
const book = read<Book>('ai/brain/versions.json'), here = read<Session[]>('ai/brain/sessions.json');
const now = Date.parse('2026-12-24T12:00:00Z');
/** GitHub, as it answers: what is not given fails. */
const github = (o: { flow?: unknown; runs?: unknown; file?: unknown; fileStatus?: number }) => {
  const asked: string[] = [];
  const get = (async (u: string) => {
    asked.push(u);
    const body = u.startsWith('https://raw.') ? o.file : u.includes('/runs') ? o.runs : o.flow;
    return body === undefined ? new Response('no', { status: u.startsWith('https://raw.') ? o.fileStatus ?? 500 : 500 }) : new Response(JSON.stringify(body));
  }) as unknown as typeof fetch;
  return { asked, nights: new Nights(get, () => now) };
};
const run = (conclusion: string | null, at = '2026-12-24T06:40:00Z') => ({ status: conclusion ? 'completed' : 'in_progress', conclusion, run_started_at: at, html_url: 'https://github.com/x/y/actions/runs/1' });
const marks = (success: number, hits = 0) => ({ trips: 6000, success, reward: 1, time: 47, guard: 0, over: 0.01, speed: 8, failures: hits ? { hitVehicle: hits } : {} });
const report = { accepted: false, why: 'exam hard: 98.3 % against 98.7 %', reasons: [], draw: 5, size: 1, against: { version: book.current }, tests: { fresh: { candidate: { all: marks(0.98, 1) }, current: { all: marks(0.991) } } }, towns: { candidate: [{ cars: 1 }, { cars: 0 }], current: [{ cars: 0 }, { cars: 0 }] } } as unknown as Report;
const log = [{ step: 'start', success: 0.95, reward: 1, time: 47, seconds: 9 }, { step: 'improve', moments: 5000, success: 0.97, reward: 2, time: 46, speed: 8, over: 0.02, seconds: 600 }].map((l) => JSON.stringify(l)).join('\n');

console.log('TENZA AI CONTROL CENTER');

await test('une séance est lue dans ses propres fichiers, et gardée une seule fois', () => {
  const s = sessionOf(log, { id: 'a', date: '2026-12-24T06:40Z', report, from: 2, where: 'github' });
  assert.deepEqual([s.minutes, s.steps.length, s.steps[1].success, s.steps[1].over, s.way], [10, 2, 0.97, 0.02, 'improve']);
  assert.deepEqual([s.judged!.accepted, s.judged!.against, s.judged!.town], [false, book.current, { minutes: 6, candidate: 1, current: 0 }]);
  assert.equal(sessionOf(log, { id: 'a', date: 'x' }).judged, null, 'sans rapport : pas de note inventée');
  assert.throws(() => sessionOf('', { id: 'a', date: 'x' }));
  assert.equal(withSession(withSession([], s), s).length, 1);
});

await test('les séances du dépôt sont vraies : dates, étapes, dans l’ordre', () => {
  assert.ok(here.length >= 7);
  assert.equal(nightsFrom(here).length, here.length);
  assert.deepEqual(here.map((s) => s.date), here.map((s) => s.date).sort());
});

await test('les chiffres affichés sont ceux des rapports', async () => {
  const g = github({ flow: { state: 'active' }, runs: { workflow_runs: [run(null), run('success')] }, file: [] });
  const c = await control(null, g.nights, book, here, []), v = book.versions.find((x) => x.id === book.current)!;
  assert.equal(c.version, book.current);
  const shown = c.versions.find((x) => x.id === book.current)!, exam = (v.exams as { hard: { all: { success: number; failures: Record<string, number> } } }).hard.all;
  assert.equal(shown.hard.success, exam.success);
  assert.equal(shown.hard.hits, (exam.failures.hitVehicle ?? 0) + (exam.failures.hitPerson ?? 0));
  assert.deepEqual([c.robot.running, c.robot.last!.ok, c.robot.next], [true, true, '2026-12-24T14:17:00.000Z']);
  assert.equal(c.experiences, null, 'sans base de données : inconnu, pas zéro');
  // An exam taken again by the same pilot: these are the marks shown
  const s = { ...sessionOf(log, { id: 'n', date: '2026-12-31T06:40Z', report }) };
  const d = await control(null, github({ file: [s] }).nights, book, here, []);
  assert.deepEqual([d.marks!.success, d.marks!.hits, d.marks!.from, d.sessions.length], [0.991, 0, 'fresh', here.length + 1]);
  // (a short trial, or the marks of a candidate, never pass for the pilot's)
  const e = await control(null, github({ file: [{ ...s, trial: true }] }).nights, book, here, []);
  assert.notEqual(e.marks!.date, s.date);
});

await test('distances de sécurité : mesurées sur le pilote qui roule, jamais sur un candidat refusé ni un essai', async () => {
  const at = (kept: number) => ({ ...marks(1), kept, ratio: 1 }), r = { ...report, tests: { ...(report as Report).tests, distances: { candidate: { all: at(0.8), '5 m': at(0.9), '60 m': at(0.7) }, current: { all: at(0.3), '5 m': at(0.6), '60 m': at(0) } } } } as unknown as Report;
  const s = sessionOf(log, { id: 'd', date: '2026-12-31T06:40Z', report: r }), seen = async (x: Session[], b: Book = book) => (await control(null, github({ file: x }).nights, b, [], [])).distances;
  assert.deepEqual(s.judged!.distances, { '5 m': { candidate: 0.9, current: 0.6 }, '60 m': { candidate: 0.7, current: 0 } });
  assert.deepEqual(await seen([s]), { kept: { '5 m': 0.6, '60 m': 0 }, date: s.date });
  const bare = { ...book, versions: book.versions.map((v) => ({ ...v, distances: undefined })) } as unknown as Book;
  assert.deepEqual([await seen([{ ...s, trial: true }], bare), await seen([], bare)], [null, null]);
});

await test('arrêtée : la page le dit', async () => {
  const c = await control(null, github({}).nights, { ...book, stopped: { date: '2026-12-24', why: 'essai' } }, here, []);
  assert.deepEqual([c.state, c.stopped!.why], ['stopped', 'essai']);
});

await test('GitHub muet, en panne ou bizarre : « inconnu », jamais inventé', async () => {
  const c = await control(null, github({}).nights, book, here, []);
  assert.deepEqual([c.robot.known, c.robot.next, c.robot.last, c.nightsKnown], [false, null, null, false]);
  const none = await control(null, github({ flow: { state: 'disabled_inactivity' }, runs: { workflow_runs: [] }, fileStatus: 404 }).nights, book, here, []);
  assert.deepEqual([none.robot.known, none.robot.active, none.robot.next, none.nightsKnown], [true, false, null, true]);
  for (const file of [{}, 'x', [null], [{ id: 'a' }], [{ id: 'a', date: '2026-12-24T06:40Z', minutes: 3, steps: [{ success: 'x' }], judged: null }]]) assert.equal((await control(null, github({ file }).nights, book, here, [])).sessions.length, here.length);
  const bad = github({ flow: { state: 'active' }, runs: { workflow_runs: [run('failure')] }, file: [] });
  assert.equal((await control(null, bad.nights, book, here, [])).robot.last!.ok, false);
});

await test('GitHub n’est pas dérangé à chaque visite, et rien de privé ne lui est envoyé', async () => {
  const g = github({ flow: { state: 'active' }, runs: { workflow_runs: [] }, file: [] });
  await Promise.all([g.nights.read(), g.nights.read()]);
  await g.nights.read();
  assert.equal(g.asked.length, 3);
  assert.ok(g.asked.every((u) => u.includes(REPO)));
});

await test('l’heure annoncée et la branche sont celles du robot', () => {
  const y = fs.readFileSync(path.resolve(import.meta.dirname, `../.github/workflows/${WORKFLOW}`), 'utf8');
  assert.ok(y.includes(`cron: '${ROUNDS.minute} ${ROUNDS.hour}-22/${ROUNDS.every} * * *'`));
  assert.ok(y.includes(`refs/heads/${REPORTS}`));
  const next = (at: string) => nextRound(Date.parse(at)).slice(0, 16);
  assert.equal(next('2026-12-24T00:00:00Z'), '2026-12-24T02:17');
  assert.equal(next('2026-12-24T06:16:00Z'), '2026-12-24T06:17');
  assert.equal(next('2026-12-24T06:17:00Z'), '2026-12-24T10:17');
  assert.equal(next('2026-12-24T22:17:00Z'), '2026-12-25T02:17', 'a day of 24 h: six rounds, evenly spread');
});

await test('réservée aux administrateurs ; la page vide ne dit rien', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenza-cc-')), app = express();
  attachAdmin(app, Promise.resolve({ store: new FileStore(dir) }), 'clef-de-test-1234', [], undefined, undefined, undefined, github({ file: [] }).nights);
  const srv = http.createServer(app);
  await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', ok));
  const at = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  try {
    assert.equal((await fetch(`${at}/api/admin/pilot`)).status, 401);
    const r = await fetch(`${at}/api/admin/pilot`, { headers: { 'X-Admin-Key': 'clef-de-test-1234' } });
    assert.equal(r.status, 200);
    assert.equal((await r.json()).version, book.current);
    const page = await (await fetch(`${at}/admin/pilot`)).text();
    assert.ok(page.includes('TENZA AI CONTROL CENTER') && page.includes('noindex'));
    assert.ok(!page.includes(here[0].id), 'aucun chiffre dans la page elle-même');
    assert.ok((await (await fetch(`${at}/admin`)).text()).includes("'/admin/pilot'"));
  } finally {
    srv.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
  for (const m of controlPage().matchAll(/<script>([\s\S]*?)<\/script>/g)) new vm.Script(m[1]);
});

console.log(`\n${passed} réussis, ${failures.length} échoués`);
if (failures.length) process.exit(1);
