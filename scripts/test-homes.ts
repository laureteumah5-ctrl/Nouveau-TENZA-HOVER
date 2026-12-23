// HoverHome's register (npm test): one owner per home, one home per player,
// with real HTTP requests on test accounts in a temporary folder. With
// TEST_DATABASE_URL, the same rules are checked on Postgres too.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import express from 'express';

const mem = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
  key: (i: number) => [...mem.keys()][i] ?? null,
  get length() { return mem.size; },
} as Storage;

const { attachAccounts, FileStore } = await import('../server/accounts');
const { FileHomeStore, HomeRegister, homeRoutes, openHomes, openPgHomeStore } = await import('../server/homes');
type HomeStore = import('../server/homes').HomeStore;
type AccountRecord = import('../server/accounts').AccountRecord;
const { RES_HOMES, RES_HOMES_FOR_SALE } = await import('../src/data/residentialLots');
const { createDefaultGameState } = await import('../src/systems/SaveSystem');
const { homesForSale, loseHome } = await import('../src/systems/HoverHome');
const { homeAccess } = await import('../src/game/engine/HomeSystem');
const reg = await import('../src/systems/homeRegister');
const { setLink } = await import('../src/systems/CloudAccounts');
type GS = ReturnType<typeof createDefaultGameState>;

let passed = 0;
const test = async (name: string, fn: () => void | Promise<void>) => {
  await fn();
  passed++;
  console.log(`  ✓ ${name}`);
};
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tenza-homes-'));
const [A, B, C] = RES_HOMES_FOR_SALE.map((h) => h.id);
const rec = (username: string, createdAt: number, home?: number, boughtAt?: number, savedAt = 1000): AccountRecord => ({
  username, hash: '', salt: '', session: 's', savedAt, createdAt,
  save: home === undefined ? null : { version: 2, savedAt, state: { ownedHome: home, moneyLog: boughtAt ? [{ at: boughtAt, amount: -RES_HOMES[home].price, label: `Bienvenue chez toi : ${RES_HOMES[home].address} !` }] : [] } },
});

console.log('HoverHome : registre des maisons');

async function rules(label: string, open: () => Promise<HomeStore>) {
  await test(`${label} : une maison, un seul propriétaire, même à la même seconde ; une seule maison par joueur`, async () => {
    const s = await open();
    const d = (home: number, key: string) => ({ home, key, created: 1, at: 1 });
    const same = await Promise.all(['ana', 'ben', 'cleo', 'dan', 'eve', 'fay'].map((k) => s.claim(d(A, k))));
    assert.equal(same.filter(Boolean).length, 1, 'un seul des six l’obtient');
    const owner = (await s.list())[0];
    assert.equal(owner.home, A);
    assert.equal(await s.claim(d(A, owner.key)), true, 'la sienne : toujours oui');
    // refusé ailleurs : il garde ce qu'il avait
    const other = owner.key === 'ana' ? 'ben' : 'ana';
    assert.equal(await s.claim(d(B, other)), true);
    assert.equal(await s.claim(d(A, other)), false);
    assert.deepEqual((await s.list()).map((x) => [x.home, x.key]).sort(), [[A, owner.key], [B, other]].sort());
    // une autre maison : la première est rendue
    assert.equal(await s.claim(d(C, other)), true);
    assert.deepEqual((await s.list()).filter((x) => x.key === other).map((x) => x.home), [C]);
    // seul son propriétaire la rend
    await s.release(d(C, owner.key));
    assert.equal((await s.list()).length, 2);
    await s.release(d(C, other));
    assert.equal((await s.list()).length, 1);
  });
}
await rules('fichier', async () => new FileHomeStore(tmp()));
const PG = process.env.TEST_DATABASE_URL;
if (PG) {
  const pg = await import('pg');
  const Pool = (pg as unknown as { default?: typeof pg }).default?.Pool ?? pg.Pool;
  const pool = new Pool({ connectionString: PG });
  await pool.query('DROP TABLE IF EXISTS tenza_homes');
  await rules('Postgres', () => openPgHomeStore(PG));
  await pool.end();
}

await test('achats d’avant le registre : le premier acheteur garde la maison (une seule fois, au premier démarrage)', async () => {
  const dir = tmp(), accounts = new FileStore(dir);
  await accounts.create('tard', rec('Tard', 10, A, 5000));
  await accounts.create('tot', rec('Tot', 20, A, 3000));
  await accounts.create('autre', rec('Autre', 30, B, 4000));
  await accounts.create('sans', rec('Sans', 40));
  const r = (await openHomes(accounts, { DATA_DIR: dir } as NodeJS.ProcessEnv))!;
  assert.deepEqual((await r.store.list()).map((d) => [d.home, d.key]).sort(), [[A, 'tot'], [B, 'autre']].sort());
  assert.deepEqual(await r.sync('tard', (await accounts.get('tard'))!, A), { mine: null, refused: true });
  assert.deepEqual(await r.sync('tot', (await accounts.get('tot'))!, A), { mine: A, refused: false });
  // au redémarrage : rien n'est refait
  await r.store.release({ home: B, key: 'autre', created: 30, at: 0 });
  const again = (await openHomes(accounts, { DATA_DIR: dir } as NodeJS.ProcessEnv))!;
  assert.deepEqual((await again.store.list()).map((d) => d.home), [A]);
  assert.equal(await openHomes(null), null);
});

await test('compte supprimé : sa maison est de nouveau à vendre ; vieil appareil resté ouvert : rien ne bouge', async () => {
  const accounts = new FileStore(tmp());
  let now = 1_000_000;
  const r = new HomeRegister(new FileHomeStore(tmp()), accounts, () => now);
  const ana = rec('Ana', 1), ben = rec('Ben', 2);
  await accounts.create('ana', ana);
  await accounts.create('ben', ben);
  assert.equal(await r.claim('ana', ana, A), true);
  assert.equal(await r.claim('ben', ben, A), false);
  // un vieil écran du même compte (sans maison, ou avec une autre) ne la rend pas
  assert.deepEqual(await r.sync('ana', ana, null), { mine: A, refused: false });
  assert.deepEqual(await r.sync('ana', ana, B), { mine: A, refused: false });
  assert.deepEqual(await r.taken(), [A]);
  // vendue sans réseau : la sauvegarde envoyée ensuite, sans maison, la libère
  const sold = { ...ana, savedAt: now + 120_000, save: { version: 2, savedAt: 1, state: { ownedHome: null } } };
  assert.deepEqual(await r.sync('ana', sold, null), { mine: null, refused: false });
  assert.equal(await r.claim('ben', ben, A), true);
  // le compte de Ben disparaît : libre tout de suite pour un autre
  await accounts.remove('ben');
  assert.equal(await r.claim('ana', ana, A), true);
  await accounts.remove('ana');
  now += 11 * 60 * 1000;
  assert.deepEqual(await r.taken(), []);
  for (const bad of [-1, 1.5, 'x', null, 99999, RES_HOMES.find((h) => !h.forSale)!.id]) assert.equal(await r.claim('ana', ana, bad), false, String(bad));
});

// --- the game against the server, over HTTP ---
const dir = tmp(), accounts = new FileStore(dir);
const opened = openHomes(accounts, { DATA_DIR: dir } as NodeJS.ProcessEnv);
const app = express();
await attachAccounts(app, Promise.resolve({ store: accounts, why: 'file' }), [], (api) => homeRoutes(api, opened));
const server = http.createServer(app);
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
const signUp = async (username: string) => {
  const r = await fetch(`${base}/api/accounts/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password: 'test1234', device: (await import('../src/systems/CloudAccounts')).deviceId(), deviceName: 'test' }) });
  const j = (await r.json()) as { token: string };
  setLink({ username, base, token: j.token, seen: 0 });
};
const anon = async (p: string, method = 'GET') => {
  const r = await fetch(`${base}/api/accounts${p}`, { method, headers: { 'Content-Type': 'application/json' }, body: method === 'POST' ? '{"home":3}' : undefined });
  return { status: r.status, json: (await r.json()) as Record<string, unknown> };
};
await signUp('Ana');
await signUp('Ben');

await test('jeu et serveur : la maison prise par Ana est refusée à Ben, et libre quand elle la revend', async () => {
  assert.equal(await reg.reserveHome(null, A), 'login', 'un invité ne peut pas réserver');
  assert.equal(await reg.reserveHome('Ana', A), 'ok');
  assert.ok(reg.homeRegister.taken.has(A));
  reg.setTaken([]);
  assert.equal(await reg.reserveHome('Ben', A), 'sold');
  assert.ok(reg.homeRegister.taken.has(A), 'retenue comme prise');
  assert.equal(await reg.reserveHome('Ben', B), 'ok');
  // Ben ne peut pas rendre la maison d'Ana
  await reg.freeHome('Ben', A);
  assert.ok(reg.homeRegister.taken.has(A));
  await reg.freeHome('Ana', A);
  assert.ok(!reg.homeRegister.taken.has(A));
  assert.equal(await reg.reserveHome('Ben', A), 'ok');
  assert.deepEqual([...reg.homeRegister.taken], [A], 'une seule maison par joueur');
});

await test('déjà achetée par deux joueurs : le second est remboursé en entier, le premier ne perd rien', async () => {
  const run = async (s: GS) => {
    let cur = s;
    await reg.checkHomes(() => cur, () => { cur = loseHome(cur)!.state; });
    return cur;
  };
  const d = createDefaultGameState();
  const ben = await run({ ...d, currentUserAccount: 'Ben', money: 100, ownedHome: A });
  assert.deepEqual([ben.ownedHome, ben.money], [A, 100]);
  const ana = await run({ ...d, currentUserAccount: 'Ana', money: 100, ownedHome: A });
  assert.deepEqual([ana.ownedHome, ana.money], [null, 100 + RES_HOMES[A].price]);
  // sa maison à elle, pas encore au registre : elle y entre
  const c = await run({ ...d, currentUserAccount: 'Ana', money: 100, ownedHome: C });
  assert.deepEqual([c.ownedHome, c.money], [C, 100]);
  assert.ok(reg.homeRegister.taken.has(C));
  // un compte qui n'est plus relié au serveur n'est jamais touché
  const off = await run({ ...d, currentUserAccount: 'Hors ligne', money: 100, ownedHome: A });
  assert.deepEqual([off.ownedHome, off.money], [A, 100]);
});

await test('HTTP : la liste ne dit que des numéros ; le reste demande un compte ; serveur éteint : rien n’est payé', async () => {
  const l = await anon('/homes');
  assert.equal(l.status, 200);
  assert.deepEqual(Object.keys(l.json), ['taken']);
  assert.ok((l.json.taken as unknown[]).every((n) => typeof n === 'number'));
  for (const p of ['sync', 'claim', 'release']) assert.equal((await anon(`/homes/${p}`, 'POST')).status, 401, p);
  await new Promise<void>((r) => { server.close(() => r()); server.closeAllConnections(); });
  assert.equal(await reg.reserveHome('Ana', B), 'offline');
});

await test('en jeu : une maison prise sort de la liste et ne se visite plus ; la sienne et celle d’un hôte, si', () => {
  const s = createDefaultGameState(), taken = new Set([A]);
  assert.ok(homesForSale(s).some((h) => h.id === A) && !homesForSale(s, taken).some((h) => h.id === A));
  assert.equal(homeAccess(RES_HOMES[A], null, null, taken), 'locked');
  assert.equal(homeAccess(RES_HOMES[A], A, null, taken), 'owner');
  assert.equal(homeAccess(RES_HOMES[A], null, { id: A, name: 'Ana', locked: false, tv: false }, taken), 'guest');
  assert.equal(homeAccess(RES_HOMES[B], null, null, taken), 'visit');
});

console.log(`\n${passed} réussis`);
process.exit(0);
