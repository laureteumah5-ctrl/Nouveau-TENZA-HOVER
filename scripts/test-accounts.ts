// Online accounts (npm test): the server API with real HTTP requests, and the
// game's side (log in from "another device", saves that never overwrite a
// newer one, transfer code).
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { attachAccounts, FileStore, openAccountStore, removeDuplicateAccounts, type AccountRecord } from '../server/accounts';
import { attachAdmin } from '../server/admin';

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
const fstore = new FileStore(dir);
await attachAccounts(app, Promise.resolve({ store: fstore, why: 'file' }));
const ADMIN = 'test-admin-key-123';
attachAdmin(app, Promise.resolve({ store: fstore }), ADMIN);
const server = http.createServer(app);
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
// Each copy of the game sends its device id (one account: at most 3 devices)
const req = async (method: string, p: string, body?: unknown, token?: string, device = 'device-A-0001') => {
  const r = await fetch(`${base}/api/accounts${p}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Tenza-Device': device, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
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

  await test('serveur : un compte sur 3 appareils au plus (4e refusé, retrait, déconnexion, remplacement avec le mot de passe, 60 jours)', async () => {
    const reg = await req('POST', '/register', { username: 'Nina', password: 'nina123', deviceName: 'Windows · Chrome' }, undefined, 'dev-nina-1');
    assert.equal(reg.status, 201);
    const t1 = reg.json.token as string;
    assert.equal((await req('POST', '/login', { username: 'Nina', password: 'nina123' }, undefined, 'dev-nina-2')).status, 200);
    assert.equal((await req('POST', '/login', { username: 'Nina', password: 'nina123' }, undefined, 'dev-nina-3')).status, 200);
    // The same device again: no new place taken
    assert.equal((await req('POST', '/login', { username: 'Nina', password: 'nina123' }, undefined, 'dev-nina-3')).status, 200);
    const fourth = await req('POST', '/login', { username: 'Nina', password: 'nina123' }, undefined, 'dev-nina-4');
    assert.equal(fourth.status, 403);
    assert.equal(fourth.json.error, 'devices');
    const list = fourth.json.devices as { id: string; name: string }[];
    assert.equal(list.length, 3);
    assert.ok(list.some((d) => d.name === 'Windows · Chrome'), 'devices named');
    // A token only works from a device on the list
    assert.equal((await req('GET', '/save', undefined, t1, 'dev-nina-4')).json.error, 'device');
    assert.equal((await req('GET', '/save', undefined, t1, 'dev-nina-1')).status, 200);
    // The account's list, then one let go from device 1
    const devs = await req('GET', '/devices', undefined, t1, 'dev-nina-1');
    assert.equal(devs.json.max, 3);
    const ds = devs.json.devices as { id: string; current: boolean }[];
    assert.equal(ds.filter((d) => d.current).length, 1);
    const other = ds.find((d) => !d.current)!;
    const left = await req('POST', '/devices/remove', { id: other.id }, t1, 'dev-nina-1');
    assert.equal((left.json.devices as unknown[]).length, 2);
    // Room again: device 4 gets in
    assert.equal((await req('POST', '/login', { username: 'Nina', password: 'nina123' }, undefined, 'dev-nina-4')).status, 200);
    // Full again: with the password, device 5 takes the place of one of them
    const full = await req('POST', '/login', { username: 'Nina', password: 'nina123' }, undefined, 'dev-nina-5');
    assert.equal(full.status, 403);
    const victim = (full.json.devices as { id: string }[])[0].id;
    assert.equal((await req('POST', '/login', { username: 'Nina', password: 'wrong00', evict: victim }, undefined, 'dev-nina-5')).status, 401, 'never without the password');
    const t5 = await req('POST', '/login', { username: 'Nina', password: 'nina123', evict: victim }, undefined, 'dev-nina-5');
    assert.equal(t5.status, 200);
    assert.ok(!((await req('GET', '/devices', undefined, t5.json.token as string, 'dev-nina-5')).json.devices as { id: string }[]).some((d) => d.id === victim));
    // Logging out frees the place
    assert.equal((await req('POST', '/logout', {}, t5.json.token as string, 'dev-nina-5')).status, 200);
    assert.equal((await req('POST', '/login', { username: 'Nina', password: 'nina123' }, undefined, 'dev-nina-6')).status, 200);
    // A device let go does not come back with its old token (even with room), only with the password
    const devs6 = await req('GET', '/devices', undefined, (await req('POST', '/login', { username: 'Nina', password: 'nina123' }, undefined, 'dev-nina-6')).json.token as string, 'dev-nina-6');
    assert.ok((devs6.json.devices as unknown[]).length <= 3);
    // An account from before the device list: the devices already logged in keep going (3 at most)
    const old = await req('POST', '/register', { username: 'Oldie', password: 'old1234' }, undefined, 'dev-old-1');
    const ot = old.json.token as string;
    const orec = (await fstore.get('oldie'))!;
    await fstore.put('oldie', { ...orec, devices: undefined });
    for (const d of ['dev-old-1', 'dev-old-2', 'dev-old-3']) assert.equal((await req('GET', '/save', undefined, ot, d)).status, 200, d);
    assert.equal((await req('GET', '/save', undefined, ot, 'dev-old-4')).json.error, 'device', 'a 4th one is refused');
    // Let go from the list: its token no longer opens the account, though there is room again
    const ol = (await req('GET', '/devices', undefined, ot, 'dev-old-1')).json.devices as { id: string; current: boolean }[];
    await req('POST', '/devices/remove', { id: ol.find((d) => !d.current)!.id }, ot, 'dev-old-1');
    const removedOk = await Promise.all(['dev-old-2', 'dev-old-3'].map(async (d) => (await req('GET', '/save', undefined, ot, d)).status));
    assert.deepEqual(removedOk.sort(), [200, 401], 'the one let go is out');
    // A device not used for 60 days no longer takes a place
    const rec = (await fstore.get('nina'))!;
    await fstore.put('nina', { ...rec, devices: rec.devices!.map((d, i) => (i === 0 ? { ...d, lastSeen: Date.now() - 61 * 24 * 3600 * 1000 } : d)) });
    assert.equal((await req('POST', '/login', { username: 'Nina', password: 'nina123' }, undefined, 'dev-nina-7')).status, 200);
  });

  await test('serveur : même nom = même compte (accents et majuscules), doublons supprimés au démarrage (le premier reste)', async () => {
    assert.equal((await req('POST', '/register', { username: 'Léa', password: 'lea1234' })).status, 201);
    assert.equal((await req('POST', '/register', { username: 'lea', password: 'other12' })).status, 409);
    assert.equal((await req('POST', '/register', { username: 'LÉA', password: 'other12' })).status, 409);
    // Typed without the accent: the account of that name
    const ok = await req('POST', '/login', { username: 'Lea', password: 'lea1234' });
    assert.equal(ok.status, 200);
    assert.equal(ok.json.username, 'Léa');
    // Accounts made twice before: the first one made stays, the others are archived
    const d2 = fs.mkdtempSync(path.join(os.tmpdir(), 'tenza-dup-'));
    const st = new FileStore(d2);
    const rec = (username: string, createdAt: number): AccountRecord => ({ username, hash: 'x', salt: 'y', session: 's', save: { money: createdAt }, savedAt: 0, createdAt });
    await st.create('léo', rec('Léo', 1000));
    await st.create('leo', rec('Leo', 2000));
    await st.create('lèo', rec('Lèo', 3000));
    await st.create('max', rec('Max', 1500));
    const app2 = express();
    await attachAccounts(app2, Promise.resolve({ store: st, why: 'file' }));
    const left = (await st.list()).map((e) => e.username).sort();
    assert.deepEqual(left, ['Léo', 'Max']);
    assert.deepEqual(await removeDuplicateAccounts(st), [], 'nothing more to remove');
    await new Promise((r) => setTimeout(r, 400));
    const onDisk = JSON.parse(fs.readFileSync(path.join(d2, 'accounts.json'), 'utf8')) as { archived: { rec: { username: string } }[] };
    assert.deepEqual(onDisk.archived.map((a) => a.rec.username).sort(), ['Leo', 'Lèo'], 'kept aside, not lost');
    fs.rmSync(d2, { recursive: true, force: true });
  });

  await test('serveur : compte supprimé — « supprimé par les administrateurs » à la connexion (son mot de passe), jeton refusé', async () => {
    const reg = await req('POST', '/register', { username: 'Gone1', password: 'gone123' });
    const tok = reg.json.token as string;
    await fstore.archive('gone1', 'removed by the administrators');
    const r = await req('POST', '/login', { username: 'Gone1', password: 'gone123' });
    assert.equal(r.status, 410);
    assert.equal(r.json.error, 'deleted');
    // Without its password nothing is told about it
    assert.equal((await req('POST', '/login', { username: 'Gone1', password: 'nope999' })).json.error, 'unknown');
    // Its session: told too (the game logs out with the message)
    assert.equal((await req('GET', '/save', undefined, tok)).json.error, 'deleted');
  });

  await test('admin : liste des comptes (jamais les mots de passe), suppression, clé exigée, page /admin', async () => {
    const admin = async (method: string, p: string, key: string, body?: unknown) => {
      const r = await fetch(`${base}/api/admin${p}`, { method, headers: { 'Content-Type': 'application/json', 'X-Admin-Key': key }, body: body ? JSON.stringify(body) : undefined });
      return { status: r.status, text: await r.text() };
    };
    assert.equal((await admin('GET', '/accounts', 'wrong-key-000')).status, 401);
    const list = await admin('GET', '/accounts', ADMIN);
    assert.equal(list.status, 200);
    const j = JSON.parse(list.text) as { accounts: { username: string; devices: unknown[] }[]; archived: { username: string; reason: string }[] };
    assert.ok(j.accounts.some((a) => a.username === 'Laure') && j.accounts.some((a) => a.username === 'Nina'));
    assert.ok(j.archived.some((a) => a.username === 'Gone1'));
    assert.ok(!/"hash"|"salt"|"session"|"recovery"|secret1|nina123/.test(list.text), 'no password, hash or session');
    // Taking an account out: its player is told at the next login
    assert.equal((await admin('POST', '/accounts/delete', ADMIN, { username: 'Nina' })).status, 200);
    assert.equal((await req('POST', '/login', { username: 'Nina', password: 'nina123' }, undefined, 'dev-nina-1')).json.error, 'deleted');
    assert.equal((await admin('POST', '/accounts/delete', ADMIN, { username: 'Nobody' })).status, 404);
    // Money given to an account: picked up once by the player's game
    const zl = await req('POST', '/register', { username: 'Sevy', password: 'sevy123' }, undefined, 'dev-sevy-1');
    assert.equal((await admin('POST', '/accounts/grant', ADMIN, { username: 'Sevy', amount: 150670, note: 'Bravo' })).status, 200);
    assert.equal((await admin('POST', '/accounts/grant', ADMIN, { username: 'Sevy', amount: -5 })).status, 400);
    assert.equal((await admin('POST', '/accounts/grant', 'wrong-key-000', { username: 'Sevy', amount: 10 })).status, 401);
    assert.equal((await admin('POST', '/accounts/grant', ADMIN, { username: 'Nobody', amount: 10 })).status, 404);
    assert.ok((await admin('GET', '/accounts', ADMIN)).text.includes('"grants":150670'));
    const got = await req('POST', '/grants/claim', {}, zl.json.token as string, 'dev-sevy-1');
    assert.deepEqual((got.json.grants as { amount: number; note: string }[]).map((g) => [g.amount, g.note]), [[150670, 'Bravo']]);
    assert.deepEqual((await req('POST', '/grants/claim', {}, zl.json.token as string, 'dev-sevy-1')).json.grants, [], 'handed out once');
    assert.equal((await req('POST', '/grants/claim', {})).status, 401);
    // The administrator account (SEVY-Creator): its name and password on the page, its token in the game
    const sv = await req('POST', '/register', { username: 'SEVY-Creator', password: 'sevy-admin-1' }, undefined, 'dev-sevy-admin');
    // An administrator account has no device limit (a player stays at 3)
    for (let i = 2; i <= 6; i++) assert.equal((await req('POST', '/login', { username: 'SEVY-Creator', password: 'sevy-admin-1' }, undefined, `dev-sevy-admin-${i}`)).status, 200, `admin device ${i}`);
    const adminDevs = await req('GET', '/devices', undefined, sv.json.token as string, 'dev-sevy-admin');
    assert.equal(adminDevs.json.max, 0, 'no limit');
    assert.equal((adminDevs.json.devices as unknown[]).length, 6);
    const as = async (p: string, headers: Record<string, string>, body?: unknown) => {
      const r = await fetch(`${base}/api/admin${p}`, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined });
      return { status: r.status, json: await r.json().catch(() => ({})) as Record<string, unknown> };
    };
    assert.equal((await as('/login', {}, { username: 'sevy-creator', password: 'wrong-pass' })).status, 401);
    assert.equal((await as('/login', {}, { username: 'Laure', password: 'secret1' })).status, 401, 'not an administrator');
    const lg = await as('/login', {}, { username: 'sevy-creator', password: 'sevy-admin-1' });
    assert.equal(lg.status, 200);
    assert.equal(lg.json.username, 'SEVY-Creator');
    const sess = { 'X-Admin-Session': lg.json.session as string };
    const listed = await as('/accounts', sess);
    assert.equal(listed.status, 200);
    assert.ok((listed.json.accounts as { username: string; admin: boolean }[]).some((a) => a.username === 'SEVY-Creator' && a.admin));
    assert.equal((await as('/accounts', { 'X-Admin-Session': `${(lg.json.session as string).slice(0, -3)}xyz` })).status, 401, 'signature checked');
    // In the game: the account's own token, from its device
    const game = { Authorization: `Bearer ${sv.json.token}`, 'X-Tenza-Device': 'dev-sevy-admin' };
    assert.equal((await as('/accounts', game)).status, 200);
    assert.equal((await as('/accounts', { ...game, 'X-Tenza-Device': 'other-device-1' })).status, 401, 'only from its devices');
    assert.equal((await as('/accounts', { Authorization: `Bearer ${zl.json.token}`, 'X-Tenza-Device': 'dev-sevy-1' })).status, 401, 'a player is not an administrator');
    assert.equal((await as('/accounts/grant', game, { username: 'Sevy', amount: 1000 })).status, 200);
    // An administrator account cannot be taken out
    assert.equal((await as('/accounts/delete', sess, { username: 'SEVY-Creator' })).status, 403);
    // The page itself
    const pg = await fetch(`${base}/admin`);
    assert.ok((await pg.text()).includes('TENZA HOVER · Comptes'));
    // Without an ADMIN_KEY on the server: off
    const offApp = express();
    attachAdmin(offApp, Promise.resolve({ store: fstore }), '', []);
    const s3 = http.createServer(offApp);
    await new Promise<void>((r) => s3.listen(0, '127.0.0.1', r));
    const b3 = `http://127.0.0.1:${(s3.address() as { port: number }).port}`;
    assert.equal((await fetch(`${b3}/api/admin/accounts`, { headers: { 'X-Admin-Key': '' } })).status, 404);
    assert.ok((await (await fetch(`${b3}/admin`)).text()).includes('désactivée'));
    await new Promise((r) => s3.close(r));
    // Guessing the key: stopped after a few tries
    let last = 0;
    for (let i = 0; i < 12; i++) last = (await admin('GET', '/accounts', `guess-${i}-xxxxxx`)).status;
    assert.equal(last, 429);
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
    // Taken out by the administrators: the game is told so
    await fstore.archive('milo', 'removed by the administrators');
    assert.equal((await cloud.cloudLogin('Milo', 'fresh999')).error, 'deleted');
    // Accounts made twice on a device under the same name: one stays (here the most played)
    const accs = await import('../src/systems/AccountSystem');
    const saves: string[] = [];
    accs.saveUserAccount({ username: 'Léa', createdAt: 1 });
    accs.saveUserAccount({ username: 'lea', createdAt: 2 });
    accs.saveUserAccount({ username: 'Tom', createdAt: 3 });
    const gone = accs.removeDuplicateLocalAccounts({ linked: () => false, playedAt: (n) => (n === 'lea' ? 50 : 10), removeSave: (n) => saves.push(n) });
    assert.deepEqual(gone, ['Léa']);
    assert.deepEqual(saves, ['Léa'], 'its progression too');
    assert.ok(accs.getAccount('lea') && accs.getAccount('Tom') && !accs.getAccount('Léa'));
    assert.equal(accs.findAccountByName('LÉA')?.username, 'lea', 'found whatever the accents');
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
