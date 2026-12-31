// The same game on every device of an account (npm test): two or three devices
// (each with its own storage) and the real accounts server. What is played on
// one is there on the other; nothing is lost when both were played apart; a
// game left open does not take the place of the one being played.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { attachAccounts, FileStore, type AccountRecord } from '../server/accounts';
import type { GameState } from '../src/types';

let passed = 0;
const failures: string[] = [];
async function test(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failures.push(name);
    console.log(`  ✗ ${name}\n    ${(e as Error).stack?.split('\n').slice(0, 6).join('\n    ')}`);
  }
}
console.log('La même partie sur tous les appareils');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenza-sync-'));
// (the real database gives the keys back in another order)
const turned = (v: unknown): unknown => (Array.isArray(v) ? v.map(turned) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).reverse().map(([k, x]) => [k, turned(x)])) : v);
class Turning extends FileStore {
  async get(key: string) {
    return turned(await super.get(key)) as AccountRecord | null;
  }
}
const app = express();
const store = new Turning(dir);
await attachAccounts(app, Promise.resolve({ store, why: 'file' }));
const server = http.createServer(app);
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

// --- devices ---------------------------------------------------------------------
let mem = new Map<string, string>();
let full = false;
const g = globalThis as unknown as Record<string, unknown>;
g.localStorage = {
  getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
  setItem: (k: string, v: string) => {
    if (full) throw new Error('QuotaExceededError');
    mem.set(k, String(v));
  },
  removeItem: (k: string) => void mem.delete(k),
};
g.window ??= { addEventListener() {}, removeEventListener() {} };
const runtimeWindow = g.window as { location?: { pathname?: string } };
runtimeWindow.location = { pathname: '/' };
g.location = { protocol: 'file:', host: '', origin: 'null' };
const cloud = await import('../src/systems/CloudAccounts');
const { createDefaultGameState, getSaveKey, loadGame, saveGame } = await import('../src/systems/SaveSystem');
const { readAside, saveSync, startSync } = await import('../src/systems/cloudSync');
const { forThisDevice, markOf } = await import('../src/systems/saveLineage');

await test('la zone de test a une sauvegarde distincte', async () => {
  assert.equal(getSaveKey('Admin'), 'TENZA_HOVER_SAVE_V1_ADMIN');
  runtimeWindow.location!.pathname = '/test';
  assert.equal(getSaveKey('Admin'), 'TENZA_HOVER_TEST_SAVE_V1_ADMIN');
  runtimeWindow.location.pathname = '/';
});

/** A copy of the game on one device. */
class Device {
  mem = new Map([['TENZA_CLOUD_URL', base]]);
  ref = { current: createDefaultGameState() };
  sync: ReturnType<typeof startSync> | null = null;
  adopted = 0;
  local = 0;
  constructor(public user: string, quality: GameState['performanceMode']) {
    this.ref.current = { ...this.ref.current, performanceMode: quality, settings: { ...this.ref.current.settings!, qualityChosen: true, masterVolume: quality === 'mobile' ? 0.2 : 0.9 } };
  }
  here() {
    mem = this.mem;
    return this;
  }
  async login(kind: 'cloudRegister' | 'cloudLogin' = 'cloudLogin') {
    this.here();
    const r = await cloud[kind](this.user, 'pass1234');
    assert.ok(r.ok, r.error);
    if (r.value.save && !cloud.readLocalSave(this.user)) cloud.writeLocalSave(this.user, forThisDevice(r.value.save, this.ref.current));
    return this;
  }
  /** The game opens: what this device had, then the online save. */
  async open(wait = true) {
    this.here();
    const res = loadGame(this.user);
    this.ref.current = { ...(res.found ? res.state : this.ref.current), currentUserAccount: this.user };
    this.sync = startSync({
      user: this.user, stateRef: this.ref, localOnly: () => void this.local++,
      adopt: () => {
        this.adopted++;
        this.ref.current = { ...loadGame(this.user).state, currentUserAccount: this.user };
      },
    });
    const p = this.sync.open();
    if (wait) await p;
    return this;
  }
  /** Rides (and earns) for some minutes; `idle`: nobody plays, the clock turns. */
  play(money: number, km: number, min = 5) {
    const s = this.here().ref.current;
    this.ref.current = { ...s, money: s.money + money, totalOdometerKm: (s.totalOdometerKm ?? 0) + km, totalPlayTimeSec: (s.totalPlayTimeSec ?? 0) + min * 60, timeOfDay: (s.timeOfDay + min / 60) % 24 };
    this.sync?.act();
    return this;
  }
  idle(min: number) {
    const s = this.here().ref.current;
    this.ref.current = { ...s, totalPlayTimeSec: (s.totalPlayTimeSec ?? 0) + min * 60, timeOfDay: (s.timeOfDay + min) % 24, phoneBattery: 50 - min };
    return this;
  }
  async tick() {
    await this.here().sync!.tick();
    return this;
  }
  /** The game closes (`lost`: before the server's answer came back). */
  async close(lost = false) {
    this.here();
    saveGame(this.ref.current);
    const real = globalThis.fetch;
    if (lost) globalThis.fetch = (async (...a: Parameters<typeof fetch>) => { await real(...a); throw new Error('page closed'); }) as typeof fetch;
    await this.sync!.leave();
    globalThis.fetch = real;
    this.sync!.stop();
    this.sync = null;
  }
  get money() { return Math.round(this.ref.current.money); }
}
const answer = (keep: 'mine' | 'online') => {
  const q = saveSync.question();
  assert.ok(q, 'a question');
  q.answer(keep);
  return q;
};
const settled = () => new Promise((r) => setTimeout(r, 120));
const online = async (user: string) => ((await store.get(user))!.save as { state: GameState }).state;
const start = createDefaultGameState().money;

try {
  await test('joué sur le PC puis ouvert sur le téléphone : la même partie, dans les deux sens, sans rien demander', async () => {
    const pc = await new Device('Milo', 'high').login('cloudRegister');
    await pc.open();
    await pc.play(900, 12).tick();
    await pc.close();
    const phone = await (await new Device('Milo', 'mobile').login()).open();
    assert.equal(phone.money, start + 900);
    await phone.close();
    for (let i = 1; i <= 4; i++) {
      // (the phone's own older game used to win here: dated « now » when it opened)
      await pc.open();
      assert.equal(pc.money, start + 900 + (i - 1) * 1500, `PC, day ${i}`);
      await pc.play(1000, 8).tick();
      await pc.play(200, 1, 1).close(i % 2 === 0);
      await phone.open();
      assert.equal(saveSync.question(), null);
      assert.equal(phone.money, start + 900 + (i - 1) * 1500 + 1200, `phone, day ${i}`);
      await phone.play(300, 3).tick();
      await phone.close(i > 2);
    }
    // Each one keeps its graphics and its volume
    assert.equal(phone.ref.current.performanceMode, 'mobile');
    assert.equal(pc.ref.current.performanceMode, 'high');
    assert.equal(phone.ref.current.settings!.masterVolume, 0.2);
    assert.equal(pc.ref.current.settings!.masterVolume, 0.9);
    const links = JSON.stringify(JSON.parse(phone.mem.get('TENZA_CLOUD_V1')!)).length;
    assert.ok(links < 8000, `${links} characters kept`);
  });

  await test('un PC laissé ouvert sans joueur suit la partie du téléphone, et ne l’écrase jamais', async () => {
    const pc = await (await new Device('Nora', 'high').login('cloudRegister')).open();
    await pc.play(500, 5).tick();
    const phone = await (await new Device('Nora', 'mobile').login()).open();
    for (let i = 1; i <= 6; i++) {
      await phone.play(100, 1, 1).tick();
      assert.equal(phone.adopted, 0, 'the game being played is left alone');
      await pc.idle(1).tick();
      assert.equal(pc.money, start + 500 + i * 100);
      assert.equal(saveSync.question(), null);
    }
    await pc.idle(60).close();
    assert.equal(Math.round((await online('nora')).money), start + 1100);
    await phone.close();
  });

  await test('joués chacun de son côté sans réseau : le jeu demande, garde l’autre partie de côté, et on peut la reprendre', async () => {
    const pc = await (await new Device('Zoe', 'high').login('cloudRegister')).open();
    await pc.play(1000, 10).tick();
    const phone = await (await new Device('Zoe', 'mobile').login()).open();
    // The phone is played without the network, the PC goes on
    phone.mem.set('TENZA_CLOUD_V1', phone.mem.get('TENZA_CLOUD_V1')!.replaceAll(base, 'http://127.0.0.1:9'));
    await phone.play(50, 2, 20).tick();
    await phone.close();
    await pc.play(4000, 30, 40).tick();
    await pc.close();
    phone.mem.set('TENZA_CLOUD_V1', phone.mem.get('TENZA_CLOUD_V1')!.replaceAll('http://127.0.0.1:9', base));
    await phone.open(false);
    await settled();
    // (nothing goes out while the question waits)
    await phone.play(1, 1).tick();
    assert.equal(Math.round((await online('zoe')).money), start + 5000);
    const q = answer('online');
    assert.equal(Math.round(q.mine.money), start + 1050);
    assert.equal(Math.round(q.online.money), start + 5000);
    await settled();
    assert.equal(phone.money, start + 5000);
    assert.equal(Math.round((readAside('Zoe')!.state as GameState).money), start + 1051, 'the other one is kept');
    // Changed their mind: that one goes on, everywhere, and the other one is put aside
    saveSync.restore();
    await settled();
    assert.equal(phone.money, start + 1051);
    assert.equal(phone.ref.current.performanceMode, 'mobile');
    assert.equal(Math.round((readAside('Zoe')!.state as GameState).money), start + 5000);
    await phone.close();
    await pc.open();
    assert.equal(saveSync.question(), null, 'already chosen');
    assert.equal(pc.money, start + 1051);
    assert.equal(Math.round((readAside('Zoe')!.state as GameState).money), start + 5000, 'kept here too: it had more');
    await pc.close();
  });

  await test('après la mise à jour, deux appareils déjà différents : il demande une fois, puis plus jamais', async () => {
    // Links and saves of the version before: no numbers
    const pc = await new Device('Max', 'high').login('cloudRegister');
    pc.ref.current = { ...pc.ref.current, currentUserAccount: 'Max', money: 9000, totalOdometerKm: 80, totalPlayTimeSec: 9000 };
    saveGame(pc.ref.current);
    const sent = await cloud.cloudPush(cloud.getLink('Max')!, cloud.readLocalSave('Max')!);
    assert.ok(sent.ok);
    assert.equal(cloud.getLink('Max')!.trail, undefined);
    const phone = await new Device('Max', 'mobile').login();
    phone.ref.current = { ...phone.ref.current, currentUserAccount: 'Max', money: 300, totalOdometerKm: 4, totalPlayTimeSec: 700 };
    saveGame(phone.ref.current);
    cloud.setLink({ ...cloud.getLink('Max')!, seen: sent.value.savedAt - 5 });
    await phone.open(false);
    await settled();
    answer('online');
    await settled();
    assert.equal(phone.money, 9000);
    await phone.play(10, 1).tick();
    await phone.close();
    await pc.open();
    assert.equal(saveSync.question(), null);
    assert.equal(pc.money, 9010);
    await pc.play(10, 1).close();
    await phone.open();
    assert.equal(phone.money, 9020);
    await phone.close();
  });

  await test('appareil neuf, appareil plein, compte resté sur un seul appareil', async () => {
    const pc = await (await new Device('Ivy', 'high').login('cloudRegister')).open();
    await pc.play(700, 7).tick();
    // A new game on the phone, then the account: the account's game comes, nothing asked
    const phone = await new Device('Ivy', 'mobile').login();
    phone.mem.delete('TENZA_HOVER_SAVE_V1_IVY');
    await phone.open();
    assert.equal(phone.money, start + 700);
    await pc.play(100, 1).tick();
    // No room left on the phone: nothing comes in, and the online game is not touched
    full = true;
    await phone.tick();
    assert.equal(phone.money, start + 700);
    full = false;
    assert.equal(Math.round((await online('ivy')).money), start + 800);
    await phone.tick();
    assert.equal(phone.money, start + 800, 'as soon as there is room');
    await phone.close();
    await pc.close();
    // Not linked online: the player is told
    phone.here();
    cloud.dropLink('Ivy');
    await phone.open();
    assert.equal(phone.local, 1);
    phone.sync!.stop();
  });

  await test('marque d’une partie : la même quand personne ne joue, une autre dès qu’on gagne ou qu’on achète', async () => {
    const s = createDefaultGameState(), save = (p: Partial<GameState>) => ({ version: 2, savedAt: 1, state: { ...s, ...p } });
    const m = markOf(save({}));
    assert.equal(markOf(save({ timeOfDay: 3, totalPlayTimeSec: 99, phoneBattery: 4, performanceMode: 'ultra' })), m);
    assert.equal(markOf(turned(save({})) as ReturnType<typeof save>), m, 'whatever the order of the keys');
    assert.notEqual(markOf(save({ money: s.money + 1 })), m);
    assert.notEqual(markOf(save({ ownedHoverboardIds: [0, 5] })), m);
  });
} finally {
  await new Promise((r) => setTimeout(r, 400)); // last writes
  await new Promise((r) => server.close(r));
  fs.rmSync(dir, { recursive: true, force: true });
}
console.log(`\n${passed} réussis, ${failures.length} échoués`);
if (failures.length) process.exit(1);
