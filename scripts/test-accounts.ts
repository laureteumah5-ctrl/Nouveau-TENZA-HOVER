// Online accounts (npm test): the server API with real HTTP requests, and the
// game's side (log in from "another device", saves that never overwrite a
// newer one, transfer code).
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { attachAccounts, FileStore, openAccountStore } from '../server/accounts';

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

console.log('Comptes en ligne');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenza-acc-'));
const app = express();
await attachAccounts(app, Promise.resolve({ store: new FileStore(dir), why: 'file' }));
const server = http.createServer(app);
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
const req = async (method: string, p: string, body?: unknown, token?: string) => {
  const r = await fetch(`${base}/api/accounts${p}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: r.status, cors: r.headers.get('access-control-allow-origin'), json: (await r.json().catch(() => ({}))) as Record<string, unknown> };
};

try {
  await test('serveur : inscription, connexion, mauvais mot de passe, nom déjà pris (sans tenir compte des majuscules)', async () => {
    const st = await req('GET', '/status');
    assert.equal(st.json.enabled, true);
    assert.equal(st.cors, '*', 'open to every copy of the game');
    const reg = await req('POST', '/register', { username: 'Laure', password: 'secret1' });
    assert.equal(reg.status, 201);
    assert.equal(typeof reg.json.token, 'string');
    assert.equal((await req('POST', '/register', { username: 'laure', password: 'other12' })).status, 409);
    assert.equal((await req('POST', '/register', { username: 'x', password: 'secret1' })).status, 400);
    assert.equal((await req('POST', '/login', { username: 'LAURE', password: 'nope' })).status, 401);
    assert.equal((await req('POST', '/login', { username: 'Nobody', password: 'secret1' })).status, 404);
    const ok = await req('POST', '/login', { username: 'LAURE', password: 'secret1' });
    assert.equal(ok.status, 200);
    assert.equal(ok.json.username, 'Laure', 'name as created');
    await new Promise((r) => setTimeout(r, 400)); // written shortly after
    const raw = fs.readFileSync(path.join(dir, 'accounts.json'), 'utf8');
    assert.ok(!raw.includes('secret1'), 'password never stored');
  });

  await test('serveur : sauvegarde versionnée (jamais écrasée par un appareil en retard), jeton invalidé au changement de mot de passe', async () => {
    const t1 = (await req('POST', '/login', { username: 'Laure', password: 'secret1' })).json.token as string;
    assert.equal((await req('GET', '/save')).status, 401);
    const s1 = await req('PUT', '/save', { base: 0, save: { version: 2, savedAt: 1, state: { money: 100 } } }, t1);
    assert.equal(s1.status, 200);
    const v1 = s1.json.savedAt as number;
    // Another device, still on version 0, is refused and gets the newer one
    const stale = await req('PUT', '/save', { base: 0, save: { version: 2, savedAt: 2, state: { money: 5 } } }, t1);
    assert.equal(stale.status, 409);
    assert.deepEqual((stale.json.save as { state: unknown }).state, { money: 100 });
    const s2 = await req('PUT', '/save', { base: v1, save: { version: 2, savedAt: 3, state: { money: 150 } } }, t1);
    assert.equal(s2.status, 200);
    assert.ok((s2.json.savedAt as number) > v1);
    const got = await req('GET', '/save', undefined, t1);
    assert.deepEqual((got.json.save as { state: unknown }).state, { money: 150 });
    assert.equal((await req('PUT', '/save', { base: 0, save: 'x'.repeat(10) }, t1)).status, 400);
    // New password: the old token stops working
    const pw = await req('POST', '/password', { old: 'secret1', password: 'newpass' }, t1);
    assert.equal(pw.status, 200);
    assert.equal((await req('GET', '/save', undefined, t1)).status, 401);
    assert.equal((await req('GET', '/save', undefined, pw.json.token as string)).status, 200);
    assert.equal((await req('POST', '/login', { username: 'Laure', password: 'secret1' })).status, 401);
    // The current password may be left out (the session is enough); a wrong one is still refused
    const t2 = pw.json.token as string;
    assert.equal((await req('POST', '/password', { old: 'wrong', password: 'other12' }, t2)).status, 401);
    assert.equal((await req('POST', '/password', { password: 'other12' })).status, 401, 'never without a session');
    const bare = await req('POST', '/password', { password: 'other12' }, t2);
    assert.equal(bare.status, 200);
    assert.equal((await req('POST', '/login', { username: 'Laure', password: 'other12' })).status, 200);
    assert.equal((await req('POST', '/password', { password: 'newpass' }, bare.json.token as string)).status, 200);
  });

  await test('serveur : mot de passe oublié — clé de secours du code de transfert, une seule fois', async () => {
    const reg = await req('POST', '/register', { username: 'Zoe', password: 'first1' });
    assert.equal(reg.status, 201);
    const t1 = reg.json.token as string;
    await req('PUT', '/save', { base: 0, save: { version: 2, savedAt: 1, state: { money: 77 } } }, t1);
    // The key needs the password again (a session alone is not enough)
    assert.equal((await req('POST', '/recovery', { password: 'nope' }, t1)).status, 401);
    assert.equal((await req('POST', '/recovery', { password: 'first1' })).status, 401);
    const rk = await req('POST', '/recovery', { password: 'first1' }, t1);
    assert.equal(rk.status, 200);
    const key = rk.json.recovery as string;
    assert.ok(typeof key === 'string' && key.length >= 20, 'key given');
    await new Promise((r) => setTimeout(r, 400));
    assert.ok(!fs.readFileSync(path.join(dir, 'accounts.json'), 'utf8').includes(key), 'key never stored as is');
    // Wrong key, unknown name, too short: refused
    assert.equal((await req('POST', '/reset', { username: 'Zoe', recovery: 'x'.repeat(24), password: 'new123' })).json.error, 'recovery');
    assert.equal((await req('POST', '/reset', { username: 'Nobody', recovery: key, password: 'new123' })).status, 404);
    assert.equal((await req('POST', '/reset', { username: 'Zoe', recovery: key, password: 'ab' })).status, 400);
    // The right key: new password, progression kept, older sessions closed
    const ok = await req('POST', '/reset', { username: 'zoe', recovery: key, password: 'new123' });
    assert.equal(ok.status, 200);
    assert.equal(ok.json.username, 'Zoe');
    assert.deepEqual((ok.json.save as { state: unknown }).state, { money: 77 });
    assert.equal((await req('GET', '/save', undefined, t1)).status, 401);
    assert.equal((await req('GET', '/save', undefined, ok.json.token as string)).status, 200);
    assert.equal((await req('POST', '/login', { username: 'Zoe', password: 'first1' })).status, 401);
    assert.equal((await req('POST', '/login', { username: 'Zoe', password: 'new123' })).status, 200);
    // Used once: the same code no longer works
    assert.equal((await req('POST', '/reset', { username: 'Zoe', recovery: key, password: 'again1' })).status, 401);
    // A password change also voids a key not used yet
    const t2 = ok.json.token as string;
    const k2 = (await req('POST', '/recovery', { password: 'new123' }, t2)).json.recovery as string;
    const t3 = (await req('POST', '/password', { old: 'new123', password: 'third1' }, t2)).json.token as string;
    assert.ok(t3);
    assert.equal((await req('POST', '/reset', { username: 'Zoe', recovery: k2, password: 'again1' })).status, 401);
  });

  await test('serveur : essais de mot de passe limités, comptes gardés après redémarrage, désactivés sans stockage durable', async () => {
    let last = 0;
    for (let i = 0; i < 22; i++) last = (await req('POST', '/login', { username: 'Laure', password: `bad${i}xx` })).status;
    assert.equal(last, 429);
    await new Promise((r) => setTimeout(r, 400));
    const again = new FileStore(dir);
    assert.equal((await again.get('laure'))?.username, 'Laure', 'kept on disk');
    const off = await openAccountStore({ RENDER: 'true' } as NodeJS.ProcessEnv);
    assert.equal(off.store, null, off.why);
    const offApp = express();
    await attachAccounts(offApp, Promise.resolve(off));
    const s2 = http.createServer(offApp);
    await new Promise<void>((r) => s2.listen(0, '127.0.0.1', r));
    const b2 = `http://127.0.0.1:${(s2.address() as { port: number }).port}`;
    assert.equal(((await (await fetch(`${b2}/api/accounts/status`)).json()) as { enabled: boolean }).enabled, false);
    assert.equal((await fetch(`${b2}/api/accounts/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 503);
    await new Promise((r) => s2.close(r));
  });

  await test('jeu : compte créé sur un appareil, connecté sur un autre, progression la plus récente gardée, code de transfert', async () => {
    // A browser (storage, page address) for the game's code
    const mem = new Map<string, string>();
    const g = globalThis as unknown as Record<string, unknown>;
    g.localStorage = {
      getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
      setItem: (k: string, v: string) => void mem.set(k, String(v)),
      removeItem: (k: string) => void mem.delete(k),
    };
    g.window ??= { addEventListener() {}, removeEventListener() {} };
    g.location = { protocol: 'file:', host: '', origin: 'null' };
    mem.set('TENZA_CLOUD_URL', base);
    const cloud = await import('../src/systems/CloudAccounts');
    // Device A: creates the account, plays, sends its save
    const reg = await cloud.cloudRegister('Milo', 'pass1234');
    assert.ok(reg.ok, reg.error);
    const linkA = cloud.getLink('milo')!;
    assert.equal(linkA.seen, 0);
    const saveA = { version: 2, savedAt: 1000, state: { money: 900 } };
    const pushA = await cloud.cloudPush(linkA, saveA);
    assert.ok(pushA.ok && !pushA.value.newer, JSON.stringify(pushA));
    // Device B (empty browser): logs in with the name and password, gets the progression
    mem.clear();
    mem.set('TENZA_CLOUD_URL', base);
    const login = await cloud.cloudLogin('milo', 'pass1234');
    assert.ok(login.ok, login.error);
    assert.equal(login.value.link.username, 'Milo');
    assert.deepEqual(login.value.save?.state, { money: 900 });
    assert.equal((await cloud.cloudLogin('milo', 'wrong999')).error, 'password');
    // B had not seen A's save yet (fresh link): its push is refused and A's comes back
    const linkB = cloud.getLink('Milo')!;
    const pushB = await cloud.cloudPush(linkB, { version: 2, savedAt: 500, state: { money: 1 } });
    assert.ok(pushB.ok && pushB.value.newer, 'refused, newer returned');
    assert.deepEqual(pushB.value.newer!.state, { money: 900 });
    // Transfer code: same account, password hash and progression, without any server
    const code = await cloud.makeTransferCode({ username: 'Milo', passwordHash: 'sha256$abc', save: saveA });
    assert.ok(code.startsWith('TZ1:'), code.slice(0, 10));
    const back = await cloud.readTransferCode(`  ${code.slice(0, 20)}\n${code.slice(20)} `);
    assert.deepEqual(back, { username: 'Milo', passwordHash: 'sha256$abc', save: saveA, recovery: undefined });
    assert.equal(await cloud.readTransferCode('TZ1:zGARBAGE'), null);
    // Forgotten password: the code made on A carries a key that sets a new password on B
    const key = await cloud.cloudRecoveryKey(cloud.getLink('Milo')!, 'pass1234');
    assert.ok(key.ok, key.error);
    const withKey = await cloud.readTransferCode(await cloud.makeTransferCode({ username: 'Milo', save: saveA, recovery: key.value.recovery }));
    assert.equal(withKey?.recovery, key.value.recovery);
    mem.clear();
    mem.set('TENZA_CLOUD_URL', base);
    const reset = await cloud.cloudReset('Milo', withKey!.recovery!, 'fresh999');
    assert.ok(reset.ok, reset.error);
    assert.deepEqual(reset.value.save?.state, { money: 900 });
    assert.equal(cloud.getLink('milo')?.token, reset.value.link.token, 'linked on this device');
    assert.equal((await cloud.cloudReset('Milo', withKey!.recovery!, 'other999')).error, 'recovery', 'once only');
    assert.ok((await cloud.cloudLogin('Milo', 'fresh999')).ok);
    // No server reachable: the game says so (the account stays on the device)
    mem.set('TENZA_CLOUD_URL', 'http://127.0.0.1:9');
    cloud.forgetCloudServer();
    const off = await cloud.cloudLogin('nobody', 'pass1234');
    assert.equal(off.error, 'offline');
  });
} finally {
  await new Promise((r) => setTimeout(r, 400)); // last writes
  await new Promise((r) => server.close(r));
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log(`\n${passed} réussis, ${failures.length} échoués`);
if (failures.length) process.exit(1);
