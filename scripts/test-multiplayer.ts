// Multiplayer (npm test): friend codes, checks on what other players send,
// the friend handshake through presence only, smooth motion, and the game
// server's WebSocket relay with real sockets.
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { WebSocket } from 'ws';
import { PROTOCOL_VERSION, friendCode, isFriendCode, sanitizePresence, newPrivateWorld, isWorld } from '../src/multiplayer/protocol';
import {
  acceptFriend, emptyBook, incomingRequests, presenceFriendFields, reconcile, requestFriend, declineFriend, type FriendBook, type PeerProfile,
} from '../src/multiplayer/friends';
import { RideBuffer, INTERP_DELAY } from '../src/multiplayer/interp';
import { attachMpRelay } from '../server/mpRelay';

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

console.log('Multijoueur');

await test('codes ami : format lisible, stables, distincts', () => {
  const a = friendCode('player-1'), b = friendCode('player-2');
  assert.ok(isFriendCode(a) && isFriendCode(b), `${a} ${b}`);
  assert.equal(a, friendCode('player-1'));
  assert.notEqual(a, b);
  const seen = new Set<string>();
  for (let i = 0; i < 5000; i++) seen.add(friendCode(`u:${i}`));
  assert.ok(seen.size > 4990, `${seen.size} distinct codes out of 5000`);
  const w = newPrivateWorld();
  assert.ok(isWorld(w) && isWorld('public') && !isWorld('p-A!'), w);
});

await test('présence reçue : vérifiée et bornée (les autres ne sont pas fiables)', () => {
  const code = friendCode('x');
  assert.equal(sanitizePresence(null), null);
  assert.equal(sanitizePresence({ v: 99, code }), null);
  assert.equal(sanitizePresence({ v: PROTOCOL_VERSION, code: 'nope' }), null);
  const p = sanitizePresence({
    v: PROTOCOL_VERSION, code, name: '  <b>Hé​\u0007llo</b> with a very long name indeed ', color: 'red', world: 'p-../../etc',
    x: 1e9, y: NaN, z: -3, h: 1, sp: 5, b: 3.7, led: '#ff00ff', dc: 'evil', m: 1, rg: 'yes', req: ['ABCD-EFGH', 'bad', 3, ...Array(40).fill('WXYZ-2345')], acc: 'x',
  })!;
  assert.ok(p.name.length <= 20 && !/[\u0000-\u001f​]/.test(p.name), JSON.stringify(p.name));
  assert.equal(p.color, '#5eead4');
  assert.equal(p.world, 'public');
  assert.equal(p.x, 2000);
  assert.equal(p.y, 0);
  assert.equal(p.b, 4);
  assert.equal(p.dc, 'standard');
  assert.equal(p.rg, 0);
  assert.ok(p.req.length <= 16 && p.req.every(isFriendCode));
  assert.deepEqual(p.acc, []);
});

/** Two players who only see each other's presence. */
function handshake(aAsks: boolean, bAsks: boolean) {
  const A = friendCode('A'), B = friendCode('B');
  let a: FriendBook = emptyBook(), b: FriendBook = emptyBook();
  if (aAsks) a = requestFriend(a, B);
  if (bAsks) b = requestFriend(b, A);
  const profile = (code: string, name: string, book: FriendBook, other: PeerProfile[]): PeerProfile => ({ code, name, ...presenceFriendFields(book, code, other) });
  let pa = profile(A, 'Alice', a, []), pb = profile(B, 'Bob', b, []);
  for (let round = 0; round < 4; round++) {
    a = reconcile(a, A, [pb]).book;
    b = reconcile(b, B, [pa]).book;
    pa = profile(A, 'Alice', a, [pb]);
    pb = profile(B, 'Bob', b, [pa]);
  }
  return { A, B, a, b, pa, pb, profile, setA: (x: FriendBook) => (a = x), setB: (x: FriendBook) => (b = x) };
}

await test('amis : demande → reçue → acceptée → amis des deux côtés, plus rien en attente', () => {
  const A = friendCode('A'), B = friendCode('B');
  let a = requestFriend(emptyBook(), B);
  let b = emptyBook();
  const pf = (code: string, name: string, book: FriendBook, other: PeerProfile[]): PeerProfile => ({ code, name, ...presenceFriendFields(book, code, other) });
  let pa = pf(A, 'Alice', a, []);
  let pb = pf(B, 'Bob', b, [pa]);
  const inc = incomingRequests(b, B, [pa]);
  assert.deepEqual(inc.map((x) => x.name), ['Alice']);
  b = acceptFriend(b, A, 'Alice');
  pb = pf(B, 'Bob', b, [pa]);
  assert.ok(pb.acc.includes(A), 'B confirms while A still shows the request');
  const r = reconcile(a, A, [pb]);
  a = r.book;
  assert.deepEqual(r.added.map((f) => f.name), ['Bob']);
  assert.deepEqual(a.outgoing, []);
  pa = pf(A, 'Alice', a, [pb]);
  assert.deepEqual(pa.req, []);
  pb = pf(B, 'Bob', b, [pa]);
  assert.deepEqual(pb.acc, [], 'nothing left to confirm');
  assert.deepEqual(incomingRequests(b, B, [pa]), []);
});

await test('amis : demandes croisées → amis sans rien accepter ; refus → plus affiché', () => {
  const h = handshake(true, true);
  assert.deepEqual(h.a.friends.map((f) => f.code), [h.B]);
  assert.deepEqual(h.b.friends.map((f) => f.code), [h.A]);
  const C = friendCode('C');
  const pc: PeerProfile = { code: C, name: 'Carl', req: [friendCode('A')], acc: [] };
  let book = emptyBook();
  assert.equal(incomingRequests(book, friendCode('A'), [pc]).length, 1);
  book = declineFriend(book, C);
  assert.equal(incomingRequests(book, friendCode('A'), [pc]).length, 0);
});

await test('mouvement fluide : interpolé entre les échantillons, prolongé brièvement, pas de glissade après téléportation', () => {
  const buf = new RideBuffer();
  buf.push({ at: 1000, x: 0, y: 0, z: 0, h: 0, sp: 10 });
  buf.push({ at: 1100, x: 0, y: 0, z: 1, h: 0, sp: 10 });
  buf.push({ at: 1200, x: 0, y: 0, z: 2, h: 0, sp: 10 });
  const mid = buf.sample(1150 + INTERP_DELAY)!;
  assert.ok(Math.abs(mid.z - 1.5) < 1e-9, `z ${mid.z}`);
  const late = buf.sample(1200 + INTERP_DELAY + 200)!;
  assert.ok(Math.abs(late.z - 4) < 1e-9, `extrapolated z ${late.z}`);
  const veryLate = buf.sample(1200 + INTERP_DELAY + 5000)!;
  assert.ok(veryLate.z < 2 + 10 * 0.36, `extrapolation capped (${veryLate.z})`);
  // Heading across ±π takes the short way
  const b2 = new RideBuffer();
  b2.push({ at: 0, x: 0, y: 0, z: 0, h: 3.1, sp: 0 });
  b2.push({ at: 100, x: 0, y: 0, z: 0, h: -3.1, sp: 0 });
  const hm = b2.sample(50 + INTERP_DELAY)!.h;
  assert.ok(Math.abs(Math.abs(hm) - Math.PI) < 0.01, `heading ${hm}`);
  // Teleport: no sliding from the old place
  buf.push({ at: 1300, x: 500, y: 0, z: 500, h: 0, sp: 0 });
  const tp = buf.sample(1250 + INTERP_DELAY)!;
  assert.equal(tp.x, 500);
});

await test('relais du serveur : présences relayées, état complet pour un nouveau venu, départ annoncé', async () => {
  const server = http.createServer();
  attachMpRelay(server);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as { port: number }).port;
  const url = `ws://127.0.0.1:${port}/mp`;
  const open = (u = url) => new Promise<{ ws: WebSocket; msgs: { t: string; peer?: string; p?: { code?: string }; peers?: { peer: string; p: { code: string } }[] }[] }>((resolve, reject) => {
    const ws = new WebSocket(u);
    const msgs: never[] = [];
    ws.on('message', (d) => msgs.push(JSON.parse(String(d)) as never));
    ws.on('open', () => resolve({ ws, msgs }));
    ws.on('error', reject);
  });
  const until = async (fn: () => boolean, ms = 2000) => {
    const t0 = Date.now();
    while (!fn()) {
      if (Date.now() - t0 > ms) throw new Error('timeout');
      await new Promise((r) => setTimeout(r, 10));
    }
  };
  try {
    const A = await open(), B = await open();
    await until(() => A.msgs.length > 0 && B.msgs.length > 0);
    assert.equal(A.msgs[0].t, 'state');
    A.ws.send(JSON.stringify({ t: 'p', p: { code: 'AAAA-AAAA' } }));
    B.ws.send(JSON.stringify({ t: 'p', p: { code: 'BBBB-BBBB' } }));
    await until(() => B.msgs.some((m) => m.t === 'p' && m.p?.code === 'AAAA-AAAA') && A.msgs.some((m) => m.t === 'p' && m.p?.code === 'BBBB-BBBB'));
    assert.ok(!A.msgs.some((m) => m.t === 'p' && m.p?.code === 'AAAA-AAAA'), 'own presence not echoed');
    const C = await open();
    await until(() => C.msgs.length > 0);
    assert.equal(C.msgs[0].t, 'state');
    assert.deepEqual(C.msgs[0].peers!.map((x) => x.p.code).sort(), ['AAAA-AAAA', 'BBBB-BBBB']);
    // Not ours: other paths are refused
    await assert.rejects(open(`ws://127.0.0.1:${port}/other`));
    // Flood: past 30 a second the extra updates are dropped
    const before = B.msgs.length;
    for (let i = 0; i < 100; i++) A.ws.send(JSON.stringify({ t: 'p', p: { code: 'AAAA-AAAA', i } }));
    await new Promise((r) => setTimeout(r, 300));
    assert.ok(B.msgs.length - before <= 31, `relayed ${B.msgs.length - before} of 100`);
    A.ws.close();
    await until(() => B.msgs.some((m) => m.t === 'bye') && C.msgs.some((m) => m.t === 'bye'));
    B.ws.close();
    C.ws.close();
  } finally {
    await new Promise((r) => server.close(r));
  }
});

await test('deux joueurs complets (onglets reliés) : se voient, amis, trajets fluides, parties séparées', async () => {
  // Minimal browser surroundings for the service in Node (BroadcastChannel is built in)
  const g = globalThis as unknown as Record<string, unknown>;
  g.window ??= { addEventListener() {}, removeEventListener() {} };
  g.location ??= { protocol: 'file:', host: '' };
  const { MultiplayerService } = await import('../src/multiplayer/service');
  const { LocalTransport } = await import('../src/multiplayer/transports');
  // The tabs of this "browser" (no public server from the tests)
  const tabs = async () => new LocalTransport('tenza-test-mp');
  const a = new MultiplayerService(tabs), b = new MultiplayerService(tabs);
  a.useAccount('alice', 'Alice');
  b.useAccount('bob', 'Bob');
  const events: string[] = [];
  a.onEvent((e) => events.push(`A:${e.type}:${e.name}`));
  b.onEvent((e) => events.push(`B:${e.type}:${e.name}`));
  const ride = (x: number, z: number) => ({ x, y: 0.3, z, h: 0, sp: 10, b: 2, led: '#ff00aa', dc: 'standard', m: 1 as const, rg: 0 as const, pw: 1 as const, hl: 0 as const, od: 0 as const, ult: 0 as const, st: 0, pi: 0, ro: 0 });
  a.publishRide(ride(0, 0));
  b.publishRide(ride(5, 5));
  await a.connect();
  await b.connect();
  const until = async (fn: () => boolean, what: string, ms = 5000) => {
    const t0 = Date.now();
    while (!fn()) {
      if (Date.now() - t0 > ms) throw new Error(`timeout: ${what}`);
      await new Promise((r) => setTimeout(r, 20));
    }
  };
  try {
    assert.equal(a.getSnapshot().mode, 'local');
    await until(() => a.getSnapshot().players.some((p) => p.name === 'Bob') && b.getSnapshot().players.some((p) => p.name === 'Alice'), 'see each other');
    // Friend request by code, then acceptance
    assert.equal(b.requestFriend(a.getSnapshot().me.code), 'sent');
    await until(() => a.getSnapshot().incoming.some((r) => r.name === 'Bob'), 'request received');
    assert.ok(events.includes('A:request:Bob'));
    a.accept(b.getSnapshot().me.code);
    await until(() => b.getSnapshot().friends.some((f) => f.name === 'Alice' && f.online) && b.getSnapshot().outgoing.length === 0, 'friends both ways');
    assert.ok(a.getSnapshot().friends.some((f) => f.name === 'Bob'));
    assert.ok(events.includes('B:friend:Alice'));
    // Ride: Bob moves 1 m every 83 ms, Alice sees him smoothly (no jump, a little behind)
    let z = 5;
    const seen: number[] = [];
    for (let i = 0; i < 24; i++) {
      z += 1;
      b.publishRide(ride(5, z));
      await new Promise((r) => setTimeout(r, 85));
      const r = a.remoteRides(performance.now()).find((x) => x.name === 'Bob');
      if (r) seen.push(r.pose.z);
    }
    const steps = seen.slice(1).map((v, i) => v - seen[i]);
    assert.ok(seen.length > 20 && Math.max(...steps) < 2.2 && Math.min(...steps) > -0.2, `smooth: ${seen.map((v) => v.toFixed(1)).join(' ')}`);
    assert.ok(z - seen[seen.length - 1] < 4, `close behind (${(z - seen[seen.length - 1]).toFixed(1)} m)`);
    // Private game: Bob leaves the public world, Alice stops drawing him but still sees her friend's game
    b.setWorld('p-test42');
    await until(() => a.remoteRides(performance.now()).length === 0 && a.getSnapshot().friends[0].world === 'p-test42', 'other world');
    a.setWorld('p-test42');
    await until(() => a.remoteRides(performance.now()).some((r) => r.name === 'Bob' && r.friend), 'same private world');
    // Leaving: the other side sees it
    b.disconnect(true);
    await until(() => a.getSnapshot().players.length === 0 || Date.now() < 0, 'Bob gone', 6000);
    assert.ok(!a.getSnapshot().friends[0].online);
  } finally {
    a.disconnect();
    b.disconnect();
  }
});

await test('serveur public : deux joueurs s’y retrouvent sans compte ; serveur endormi → attente signalée, « continuer sans attendre » passe aux onglets', async () => {
  const g = globalThis as unknown as Record<string, unknown>;
  g.window ??= { addEventListener() {}, removeEventListener() {} };
  g.location ??= { protocol: 'file:', host: '' };
  const { MultiplayerService } = await import('../src/multiplayer/service');
  const { openTransport } = await import('../src/multiplayer/transports');
  const server = http.createServer();
  attachMpRelay(server);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const relay = `ws://127.0.0.1:${(server.address() as { port: number }).port}/mp`;
  // A server that accepts the connection but does not answer yet (asleep)
  const asleep = net.createServer(() => undefined);
  await new Promise<void>((r) => asleep.listen(0, '127.0.0.1', r));
  const sleepy = `ws://127.0.0.1:${(asleep.address() as { port: number }).port}/mp`;
  const until = async (fn: () => boolean, what: string, ms = 5000) => {
    const t0 = Date.now();
    while (!fn()) {
      if (Date.now() - t0 > ms) throw new Error(`timeout: ${what}`);
      await new Promise((r) => setTimeout(r, 20));
    }
  };
  const a = new MultiplayerService((c) => openTransport({ ...c, publicRelay: relay }));
  const b = new MultiplayerService((c) => openTransport({ ...c, publicRelay: relay }));
  const c = new MultiplayerService((ch) => openTransport({ ...ch, publicRelay: sleepy }));
  try {
    a.useAccount('ana', 'Ana');
    b.useAccount('ben', 'Ben');
    await Promise.all([a.connect(), b.connect()]);
    assert.equal(a.getSnapshot().mode, 'public');
    await until(() => a.getSnapshot().players.some((p) => p.name === 'Ben') && b.getSnapshot().players.some((p) => p.name === 'Ana'), 'see each other through the public server');
    b.requestFriend(a.getSnapshot().me.code);
    await until(() => a.getSnapshot().incoming.some((r) => r.name === 'Ben'), 'request through the server');
    a.accept(b.getSnapshot().me.code);
    await until(() => b.getSnapshot().friends.some((f) => f.name === 'Ana' && f.online), 'friends through the server');
    // Sleeping server: the wait is shown, then skipped on request
    c.useAccount('cid', 'Cid');
    const t0 = Date.now();
    const pending = c.connect();
    await until(() => c.getSnapshot().waking, 'waking shown', 4000);
    assert.equal(c.getSnapshot().status, 'connecting');
    c.skipPublic();
    await pending;
    assert.equal(c.getSnapshot().mode, 'local');
    assert.ok(!c.getSnapshot().waking && Date.now() - t0 < 5000, `skipped after ${Date.now() - t0} ms`);
  } finally {
    a.disconnect();
    b.disconnect();
    c.disconnect();
    await new Promise((r) => server.close(r));
    asleep.close();
  }
});

console.log(`\n${passed} réussis, ${failures.length} échoués`);
if (failures.length) process.exit(1);
