// Players' comments: from the game to the administrators' page.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { FileStore } from '../server/accounts';
import { attachAdmin } from '../server/admin';
import { FileCommentStore, attachComments, openCommentStore } from '../server/comments';
import { COMMENT_MAX, cleanComment } from '../src/data/comments';
import { t } from '../src/utils/i18n';

let ok = 0, ko = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    ok++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    ko++;
    console.log(`  ✗ ${name}\n    ${(e as Error).message}`);
  }
}
console.log('Commentaires des joueurs');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenza-comments-'));
const KEY = 'test-only-admin-key';
const app = express();
const store = new FileCommentStore(dir);
attachComments(app, Promise.resolve({ store }), 5);
attachAdmin(app, Promise.resolve({ store: new FileStore(dir) }), KEY, [], undefined, Promise.resolve({ store }));
const srv = http.createServer(app);
await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
const send = (body: unknown, ip = '10.0.0.1') =>
  fetch(`${base}/api/comments`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip }, body: JSON.stringify(body) }).then((r) => r.status);
const admin = async (p: string, body?: unknown, key = KEY) => {
  const r = await fetch(`${base}/api/admin${p}`, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', 'X-Admin-Key': key }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: (await r.json()) as { comments: { id: string; text: string; name: string; stars: number; kind: string; done: boolean }[]; total: number; todo: number } };
};

await test('un commentaire : nettoyé (longueur, sujet, étoiles, caractères cachés), vide refusé', () => {
  assert.equal(cleanComment({ text: '  ' }), null);
  assert.equal(cleanComment(null), null);
  assert.equal(cleanComment({ text: { a: 1 } }), null);
  const c = cleanComment({ text: `  Super\u202e jeu\n\n\n\n!${'x'.repeat(5000)}`, kind: 'hack', stars: 99, name: 'A\nB', lang: 'zz', version: '2.24', id: 'mine', done: true })!;
  assert.ok(c.text.startsWith('Super jeu\n\n!') && c.text.length <= COMMENT_MAX);
  assert.deepEqual([c.kind, c.stars, c.name, c.lang, c.version], ['other', 0, 'AB'.replace('B', ' B'), '', '2.24']);
  assert.ok(!('id' in c) && !('done' in c), 'nothing else is taken from the sender');
});

await test('envoyé par un joueur, lu par l’administrateur seulement, marqué lu, supprimé', async () => {
  assert.equal(await send({ text: 'Ajoutez des trottinettes', kind: 'idea', stars: 5, name: 'Emma', lang: 'fr' }), 200);
  assert.equal(await send({ text: '<img src=x onerror=alert(1)>', kind: 'bug' }), 200);
  assert.equal(await send({ text: '' }), 400);
  assert.equal((await admin('/comments', undefined, 'wrong-key-000')).status, 401);
  assert.equal((await fetch(`${base}/api/comments`)).status, 404, 'players cannot read them');
  const l = await admin('/comments');
  assert.equal(l.status, 200);
  assert.deepEqual([l.json.total, l.json.todo], [2, 2]);
  assert.equal(l.json.comments[0].text, '<img src=x onerror=alert(1)>', 'newest first, as typed (shown as text)');
  const e = l.json.comments[1];
  assert.deepEqual([e.name, e.stars, e.kind, e.done], ['Emma', 5, 'idea', false]);
  assert.ok(!JSON.stringify(l.json).includes('10.0.0.1'), 'no address kept');
  assert.equal((await admin('/comments/done', { id: e.id, done: true })).status, 200);
  assert.equal((await admin('/comments')).json.todo, 1);
  assert.equal((await admin('/comments/delete', { id: e.id }, 'wrong-key-000')).status, 401);
  assert.equal((await admin('/comments/delete', { id: e.id })).status, 200);
  assert.equal((await admin('/comments/delete', { id: e.id })).status, 404);
  assert.equal((await admin('/comments')).json.total, 1);
  const page = await (await fetch(`${base}/admin`)).text();
  assert.ok(page.includes('Commentaires des joueurs'));
  new Function(page.match(/<script>([\s\S]*)<\/script>/)![1]); // (the page's script is valid)
});

await test('trop de commentaires d’affilée : à plus tard ; gardés après un redémarrage ; désactivés sans stockage durable', async () => {
  const st: number[] = [];
  for (let i = 0; i < 7; i++) st.push(await send({ text: `message ${i}` }, '10.0.0.2'));
  assert.deepEqual(st, [200, 200, 200, 200, 200, 429, 429]);
  assert.equal(await send({ text: 'un autre joueur' }, '10.0.0.3'), 200);
  await new Promise((r) => setTimeout(r, 500));
  assert.equal((await new FileCommentStore(dir).list(100)).total, 7);
  assert.equal((await openCommentStore({ RENDER: '1' } as NodeJS.ProcessEnv)).store, null);
});

await test('textes en français, anglais et espagnol', () => {
  for (const k of ['fb_intro', 'fb_send', 'fb_sent', 'fb_err_offline', 'fb_err_disabled', 'fb_err_busy', 'fb_err_invalid', 'fb_err_server', 'app_d_feedback', 'adm_tab_comments']) {
    const all = (['fr', 'en', 'es'] as const).map((l) => t(k, l));
    assert.ok(all.every((x) => x && x !== k) && new Set(all).size === 3, k);
  }
});

await new Promise((r) => srv.close(r));
fs.rmSync(dir, { recursive: true, force: true });
console.log(`\n${ok} réussis, ${ko} échoués`);
process.exit(ko ? 1 : 0);
