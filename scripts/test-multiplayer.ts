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
  // Music of the board and the host's sky
  const withMusic = sanitizePresence({ v: PROTOCOL_VERSION, code, mu: 'ost_after_hours_rush', mt: 12.5, ws: { s: 1, k: 3, c: [], p: [], h: 21.5, e: 1, a: 0 } })!;
  assert.equal(withMusic.mu, 'ost_after_hours_rush');
  assert.equal(withMusic.mt, 12.5);
  assert.deepEqual([withMusic.ws?.h, withMusic.ws?.e, withMusic.ws?.a], [21.5, 1, 0]);
  const odd = sanitizePresence({ v: PROTOCOL_VERSION, code, mu: 'blob:https://x/secret-file', mt: 3, ws: { s: 1, k: 3, c: [], p: [], h: 'x', e: 7 } })!;
  assert.equal(odd.mu, undefined, 'an imported file is never played for the others');
  assert.deepEqual([odd.ws?.h, odd.ws?.e], [undefined, undefined]);
  assert.equal(sanitizePresence({ v: PROTOCOL_VERSION, code, mu: 'radio_preset_3' })!.mu, 'radio_preset_3');
  // Horn: which one, how many honks, held down (it sounds until let go)
  const horn = sanitizePresence({ v: PROTOCOL_VERSION, code, hk: 'vine_boom', hn: 4, hh: 1 })!;
  assert.deepEqual([horn.hk, horn.hn, horn.hh], ['vine_boom', 4, 1]);
  assert.equal(sanitizePresence({ v: PROTOCOL_VERSION, code, hk: 'vine_boom', hn: 4, hh: 'yes' })!.hh, 0, 'held only when 1');
  assert.equal(sanitizePresence({ v: PROTOCOL_VERSION, code, hk: '../x', hn: 4, hh: 1 })!.hh, undefined, 'no horn, nothing held');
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
  assert.equal(p.x, 30000); // (the world: the city, the highways, Les Érables, the Cèdres, the mountain)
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
    // World frames (shared traffic): passed on to the others, never kept for newcomers
    A.ws.send(JSON.stringify({ t: 'w', w: { s: 1, k: 2, c: [], p: [] } }));
    await until(() => B.msgs.some((m) => m.t === 'w'));
    assert.ok(!A.msgs.some((m) => m.t === 'w'), 'not echoed');
    const D = await open();
    await until(() => D.msgs.length > 0);
    assert.ok(!D.msgs.some((m) => m.t === 'w') && !JSON.stringify(D.msgs[0]).includes('"k"'), 'not stored');
    D.ws.close();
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
  a.onEvent((e) => events.push(`A:${e.type}:${'name' in e ? e.name : ''}`));
  b.onEvent((e) => events.push(`B:${e.type}:${'name' in e ? e.name : ''}`));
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

await test('planches des autres : la planche laissée (garée, rappelée) et le téléphone en main arrivent chez les autres, vérifiés', async () => {
  // checked on the way in: a pose of 5 finite numbers, bounded; anything else dropped
  const base = { v: PROTOCOL_VERSION, code: friendCode('board-test') };
  assert.deepEqual(sanitizePresence({ ...base, m: 0, bd: [12.345, 0.36, -40, 1.5, 1] })!.bd, [12.345, 0.36, -40, 1.5, 1]);
  assert.deepEqual(sanitizePresence({ ...base, bd: [1e9, -999, 5, 500, 9] })!.bd, [30000, -50, 5, 100, 2]);
  // the SUPPORTER badge: shown or absent, nothing else
  assert.equal(sanitizePresence({ ...base, sb: 1 })!.sb, 1);
  // wanted: the stars, the police cars after them, the host's cars among them
  const chase = [1000001, 120, -400, 1570, 250, 1, 42, 100, -390, -3000, 0, 0];
  const w = sanitizePresence({ ...base, wl: 5, pc: chase, pt: [42, -1, 'x', 1.5] })!;
  assert.deepEqual([w.wl, w.pc, w.pt], [5, chase, [42]]);
  for (const bad of [0, 6, 2.5, '5', null]) assert.ok(!('wl' in sanitizePresence({ ...base, wl: bad })!), String(bad));
  for (const bad of [chase.slice(1), Array(6 * 17).fill(1), [1, 1e6, 0, 0, 10, 1], [1, 0, 0, 0, 5000, 1], [1, 0, 0, NaN, 1, 1], 'x', []]) assert.ok(!('pc' in sanitizePresence({ ...base, pc: bad })!), JSON.stringify(bad).slice(0, 40));
  for (const bad of [undefined, 0, true, '1', 2]) assert.ok(!('sb' in sanitizePresence({ ...base, sb: bad })!), String(bad));
  for (const bad of [[1, 2, 3], [1, 2, 3, 4, 'x'], [1, 2, NaN, 4, 1], 'board', { x: 1 }, [1, 2, 3, 4, 5, 6]]) assert.equal(sanitizePresence({ ...base, bd: bad })!.bd, undefined, JSON.stringify(bad));
  // through the tabs of a browser: Bob parks his board, takes his phone out; Alice sees both
  const g = globalThis as unknown as Record<string, unknown>;
  g.window ??= { addEventListener() {}, removeEventListener() {} };
  g.location ??= { protocol: 'file:', host: '' };
  const { MultiplayerService } = await import('../src/multiplayer/service');
  const { LocalTransport } = await import('../src/multiplayer/transports');
  const tabs = async () => new LocalTransport('tenza-test-boards');
  const a = new MultiplayerService(tabs), b = new MultiplayerService(tabs);
  a.useAccount('alice2', 'Alice');
  b.useAccount('bob2', 'Bob');
  const ride = (m: 0 | 1, extra: Record<string, unknown> = {}) => ({ x: 20, y: 0.3, z: -10, h: 0, sp: 0, b: 3, led: '#22d3ee', dc: 'standard', m, rg: 0 as const, pw: 1 as const, hl: 0 as const, od: 0 as const, ult: 0 as const, st: 0, pi: 0, ro: 0, ...extra });
  // (the game publishes its ride every frame, the service sends what is due)
  let bobRide = ride(1);
  a.publishRide(ride(1));
  b.publishRide(bobRide);
  await a.connect();
  await b.connect();
  const until = async (fn: () => boolean, what: string, ms = 5000) => {
    const t0 = Date.now();
    while (!fn()) {
      if (Date.now() - t0 > ms) throw new Error(`timeout: ${what}`);
      b.publishRide(bobRide);
      await new Promise((r) => setTimeout(r, 20));
    }
  };
  const bob = () => a.remoteRides(performance.now()).find((r) => r.name === 'Bob');
  try {
    await until(() => Boolean(bob()), 'see Bob');
    assert.equal(bob()!.p.bd, undefined, 'riding: no board left anywhere');
    bobRide = ride(0, { bd: [23.456, 0.36, -11.2, 1.5708, 1], ph: 1 });
    const t0 = Date.now();
    await until(() => Boolean(bob()?.p.bd), 'Bob’s board parked');
    assert.ok(Date.now() - t0 < 600, `at once (${Date.now() - t0} ms), though he stands still`);
    assert.deepEqual(bob()!.p.bd, [23.46, 0.36, -11.2, 1.571, 1], 'where he left it');
    assert.equal(bob()!.p.ph, 1, 'his phone in his hand');
    assert.equal(bob()!.p.m, 0);
    // he calls it: it flies to him, each move goes out (he stands still meanwhile)
    const seen = new Set<number>();
    for (let i = 1; i <= 8; i++) {
      bobRide = ride(0, { bd: [23.46 - i, 0.36 + i * 0.3, -11.2, 1.5708, 1] });
      for (let k = 0; k < 6; k++) {
        b.publishRide(bobRide);
        await new Promise((r) => setTimeout(r, 20));
        const x = bob()?.p.bd?.[0];
        if (x !== undefined) seen.add(Math.round(x * 100));
      }
    }
    assert.ok(seen.size >= 6, `${seen.size} positions of the flight seen`);
    // back on it: nothing left behind
    bobRide = ride(1);
    await until(() => bob()?.p.bd === undefined && bob()?.p.m === 1, 'back on it');
    // his SUPPORTER badge: over him, in the players' list and beside his lines; hidden again when he hides it
    const listed = () => a.getSnapshot().players.find((x) => x.name === 'Bob')?.supporter;
    assert.equal(listed(), false, 'no badge by default');
    bobRide = ride(1, { sb: 1 });
    await until(() => bob()?.p.sb === 1, 'Bob’s badge');
    assert.equal(b.sendChat('salut'), 'sent');
    await until(() => a.getSnapshot().chat.some((c) => c.text === 'salut'), 'Bob’s line');
    assert.equal(a.getSnapshot().chat.find((c) => c.text === 'salut')!.supporter, true, 'the badge beside his line');
    assert.equal(listed(), true, 'the badge in the list');
    bobRide = ride(1);
    await until(() => bob()?.p.sb === undefined, 'badge hidden');
  } finally {
    a.disconnect();
    b.disconnect();
  }
});

await test('policier à pied d’un autre joueur : on le voit courir jusqu’à lui et lui passer les menottes, puis repartir', async () => {
  // checked on the way in: 7 finite numbers, near the player, bounded
  const base = { v: PROTOCOL_VERSION, code: friendCode('officer-test'), x: 100, z: -50 };
  assert.deepEqual(sanitizePresence({ ...base, of: [101, 0.1, -48, 1.5, 5.4, 0, -1] })!.of, [101, 0.1, -48, 1.5, 5.4, 0, -1]);
  assert.deepEqual(sanitizePresence({ ...base, of: [101, 9e9, -48, 500, 99, 'x', 1].map((n) => (n === 'x' ? 5 : n)) })!.of, [101, 3000, -48, 100, 8, 0, 1]);
  for (const bad of [[101, 0, -48, 0, 0, 0], [101, 0, NaN, 0, 0, 0, -1], [900, 0, -48, 0, 0, 0, -1], ['101', 0, -48, 0, 0, 0, -1], 'agent', { x: 1 }, null]) assert.equal(sanitizePresence({ ...base, of: bad })!.of, undefined, JSON.stringify(bad));
  const { MultiplayerService } = await import('../src/multiplayer/service');
  const { LocalTransport } = await import('../src/multiplayer/transports');
  const { PoliceOfficer, CUFF_GAP } = await import('../src/game/engine/PoliceOfficer');
  const tabs = async () => new LocalTransport('tenza-test-officer');
  const a = new MultiplayerService(tabs), b = new MultiplayerService(tabs);
  a.useAccount('alice3', 'Alice');
  b.useAccount('bob3', 'Bob');
  // Bob stands still; his game runs the officer (the real one), out of a car 6 m away
  const rider = { x: 20, y: 0, z: -10, heading: 0, vx: 0, vz: 0, mounted: false, ragdoll: false, hidden: false };
  const car = { x: 20, y: 0, z: -4, heading: Math.PI / 2, l: 4.6, w: 1.9 };
  const world = { cars: () => [car], solid: () => false };
  let officer: InstanceType<typeof PoliceOfficer> | null = null, last = performance.now();
  const step = () => {
    const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (officer?.update(dt, rider, car, world) === 'gone') officer = null;
    if (officer?.rider) rider.heading = officer.rider.heading;
    b.publishRide({ x: rider.x, y: 0.3, z: rider.z, h: rider.heading, sp: 0, b: 3, led: '#22d3ee', dc: 'standard', m: 0, rg: 0, pw: 1, hl: 0, od: 0, ult: 0, st: 0, pi: 0, ro: 0, ...(officer ? { of: officer.shared } : {}) });
  };
  await a.connect();
  await b.connect();
  a.publishRide({ x: 0, y: 0.3, z: 0, h: 0, sp: 0, b: 3, led: '#22d3ee', dc: 'standard', m: 1, rg: 0, pw: 1, hl: 0, od: 0, ult: 0, st: 0, pi: 0, ro: 0 });
  const bob = () => a.remoteRides(performance.now()).find((r) => r.name === 'Bob');
  const until = async (fn: () => boolean, what: string, ms = 5000) => {
    const t0 = Date.now();
    while (!fn()) {
      if (Date.now() - t0 > ms) throw new Error(`timeout: ${what}`);
      step();
      await new Promise((r) => setTimeout(r, 12));
    }
  };
  try {
    await until(() => Boolean(bob()), 'see Bob');
    assert.equal(bob()!.officer, undefined, 'no officer yet');
    officer = new PoliceOfficer(1, car, 1);
    const seen: { at: number; x: number; z: number; h: number; c: number | null; held: boolean; bob: number }[] = [];
    await until(() => {
      const r = bob();
      if (r?.officer) seen.push({ at: performance.now(), x: r.officer.x, z: r.officer.z, h: r.officer.heading, c: r.officer.cuffT, held: r.officer.holding, bob: r.pose.h });
      return (r?.officer?.cuffT ?? 0) > 1.5;
    }, 'the arrest seen', 9000);
    // he comes from his car to right behind Bob, never faster than he runs
    assert.ok(Math.hypot(seen[0].x - rider.x, seen[0].z - rider.z) > 4, 'from his car');
    let far = 0;
    for (let i = 5; i < seen.length; i++) far = Math.max(far, Math.hypot(seen[i].x - seen[i - 5].x, seen[i].z - seen[i - 5].z) / ((seen[i].at - seen[i - 5].at) / 1000));
    assert.ok(far > 3 && far < 9, `${far.toFixed(1)} m/s at most`);
    const end = seen[seen.length - 1];
    assert.ok(Math.abs(Math.hypot(end.x - rider.x, end.z - rider.z) - CUFF_GAP) < 0.03, 'right behind him');
    assert.ok(end.held && Math.abs(Math.sin(end.h - end.bob)) < 0.02 && Math.cos(end.h - end.bob) > 0, 'both facing the same way');
    // the arrest runs on by itself, never back
    const c = seen.filter((s) => s.c !== null).map((s) => s.c!);
    assert.ok(c.length > 20 && c[0] < 0.4 && c.every((v, i) => !i || (v >= c[i - 1] - 0.05 && v - c[i - 1] < 0.35)), c.map((v) => v.toFixed(2)).join(' '));
    assert.ok(officer.cuffT! - end.c! < 0.5, `${(officer.cuffT! - end.c!).toFixed(2)} s behind`);
    // the fine answered: Bob is free, he goes back to his car, and is gone
    officer.release();
    await until(() => bob()?.officer?.holding === false && bob()!.officer!.cuffT === null, 'let go');
    await until(() => bob()?.officer === undefined, 'gone', 8000);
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
    const pending = c.connect();
    await until(() => c.getSnapshot().waking, 'waking shown', 4000);
    assert.equal(c.getSnapshot().status, 'connecting');
    const skipAt = Date.now();
    c.skipPublic();
    await pending;
    assert.equal(c.getSnapshot().mode, 'local');
    assert.ok(!c.getSnapshot().waking && Date.now() - skipAt < 5000, `skipped after ${Date.now() - skipAt} ms`);
  } finally {
    a.disconnect();
    b.disconnect();
    c.disconnect();
    await new Promise((r) => server.close(r));
    asleep.close();
  }
});

await test('présence : chat nettoyé et borné, trame du monde vérifiée (données abîmées refusées)', async () => {
  const { cleanChat, sanitizeWorld, CAR_FIELDS } = await import('../src/multiplayer/protocol');
  const code = friendCode('chat');
  assert.equal(cleanChat('  salut\u0007 \n  tout\tle   monde  '), 'salut tout le monde');
  assert.equal(cleanChat('x'.repeat(500)).length, 120);
  const p = sanitizePresence({ v: PROTOCOL_VERSION, code, chat: [{ i: 'a1', x: ' hé ', t: 5 }, { i: 'BAD!', x: 'nope', t: 1 }, { i: 'b2', x: '', t: 1 }, 'x'], act: 0, since: 42 })!;
  assert.deepEqual(p.chat, [{ i: 'a1', x: 'hé', t: 5 }]);
  assert.equal(p.act, 0);
  assert.equal(p.since, 42);
  const car = [1, 0, 0, 100, 200, 1570, 120, 0];
  assert.deepEqual(sanitizeWorld({ s: 3, k: 12.5, c: car, p: [] }), { s: 3, k: 12.5, c: car, p: [] });
  assert.equal(sanitizeWorld({ s: 3, k: 1, c: car.slice(0, CAR_FIELDS - 1), p: [] }), undefined, 'partial record');
  assert.equal(sanitizeWorld({ s: 3, k: 1, c: [...car.slice(0, 7), 'x'], p: [] }), undefined, 'not a number');
  assert.equal(sanitizeWorld({ s: 3, k: 1, c: Array(CAR_FIELDS * 500).fill(0), p: [] }), undefined, 'too many');
  assert.equal(sanitizeWorld({ s: 3, c: car, p: [] }), undefined, 'no clock');
});

await test('monde partagé : voitures de l’hôte lissées (entre deux trames, prolongées un moment si une trame tarde)', async () => {
  const { RecordBuffer, WORLD_DELAY, encodeHeading, fitRecords } = await import('../src/multiplayer/worldSync');
  const buf = new RecordBuffer({ fields: 8, lerp: [3, 4, 6], heading: 5, x: 3, z: 4, speed: 6 });
  // A car going +z at 10 m/s (100 dm/s), frames 250 ms apart
  buf.push(1000, [7, 0, 0, 0, 0, 0, 100, 0]);
  buf.push(1250, [7, 0, 0, 0, 25, 0, 100, 0, 9, 1, 0, 50, 0, 0, 0, 0]);
  const mid = buf.sample(1125 + WORLD_DELAY);
  assert.ok(Math.abs(mid.get(7)![4] - 12.5) < 1e-6, `z ${mid.get(7)![4]}`);
  assert.deepEqual(mid.get(9)!.slice(3, 5), [50, 0], 'a new car shows at its first place');
  const late = buf.sample(1450 + WORLD_DELAY);
  assert.ok(Math.abs(late.get(7)![4] - 45) < 1e-6, `carried on: ${late.get(7)![4]}`);
  const veryLate = buf.sample(5000 + WORLD_DELAY);
  assert.ok(veryLate.get(7)![4] <= 25 + 100 * 0.45 + 1e-6, 'not carried on forever');
  // Heading across ±π the short way
  const hb = new RecordBuffer({ fields: 8, lerp: [3, 4, 6], heading: 5, x: 3, z: 4, speed: 6 });
  hb.push(0, [1, 0, 0, 0, 0, encodeHeading(3.1), 0, 0]);
  hb.push(100, [1, 0, 0, 0, 0, encodeHeading(-3.1), 0, 0]);
  assert.ok(Math.abs(Math.abs(hb.sample(50 + WORLD_DELAY).get(1)![5]) - 3141.6) < 2);
  // Frame size: nearest first, within the byte budget
  const fitted = fitRecords([{ d: 50, rec: [2, 2, 2] }, { d: 5, rec: [1, 1, 1] }, { d: 500, rec: [3, 3, 3] }], 10, 16);
  assert.deepEqual(fitted, [1, 1, 1, 2, 2, 2]);
});

await test('en ligne : chat entre joueurs (une fois chacun, masquable), hôte du monde choisi, trames reçues, relève quand l’hôte s’en va, quitter = solo', async () => {
  const g = globalThis as unknown as Record<string, unknown>;
  g.window ??= { addEventListener() {}, removeEventListener() {} };
  g.location ??= { protocol: 'file:', host: '' };
  // This browser's storage (the choice to leave the multiplayer is kept there)
  const mem = new Map<string, string>();
  g.localStorage ??= { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, String(v)), removeItem: (k: string) => void mem.delete(k) };
  const { MultiplayerService } = await import('../src/multiplayer/service');
  const { LocalTransport } = await import('../src/multiplayer/transports');
  const tabs = async () => new LocalTransport('tenza-test-world');
  const a = new MultiplayerService(tabs), b = new MultiplayerService(tabs);
  const until = async (fn: () => boolean, what: string, ms = 6000) => {
    const t0 = Date.now();
    while (!fn()) {
      if (Date.now() - t0 > ms) throw new Error(`timeout: ${what}`);
      await new Promise((r) => setTimeout(r, 25));
    }
  };
  try {
    a.useAccount('ana2', 'Ana');
    b.useAccount('ben2', 'Ben');
    assert.equal(a.getSnapshot().autoConnect, true, 'online by itself by default');
    await a.connect();
    await new Promise((r) => setTimeout(r, 30));
    await b.connect();
    await until(() => a.getSnapshot().inWorld === 1 && b.getSnapshot().inWorld === 1, 'see each other');
    // Chat
    assert.equal(a.sendChat('   '), 'empty');
    assert.equal(a.sendChat('Salut Ben !'), 'sent');
    assert.equal(a.sendChat('trop vite'), 'slow');
    await until(() => b.getSnapshot().chat.some((c) => c.text === 'Salut Ben !' && c.name === 'Ana'), 'line received');
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(b.getSnapshot().chat.filter((c) => c.text === 'Salut Ben !').length, 1, 'once');
    b.mute(a.getSnapshot().me.code);
    assert.equal(b.getSnapshot().chat.length, 0, 'muted: hidden');
    await new Promise((r) => setTimeout(r, 1300));
    a.sendChat('encore moi');
    await new Promise((r) => setTimeout(r, 400));
    assert.ok(!b.getSnapshot().chat.some((c) => c.text === 'encore moi'), 'muted: not shown');
    b.unmute(a.getSnapshot().me.code);
    // Shared world: Ana was there first → she hosts, Ben shows her frames
    await until(() => a.updateWorld().role === 'host', 'Ana hosts');
    const frame = { s: 1, k: 42, c: [1, 0, 0, 10, 20, 0, 100, 0], p: [] };
    a.publishWorld(frame);
    await until(() => {
      const w = b.updateWorld();
      return w.role === 'follower' && w.frame?.w.k === 42;
    }, 'Ben gets the frame');
    assert.equal(b.getSnapshot().hostName, 'Ana');
    // Ana's game hidden: Ben takes over
    a.setActive(false);
    await until(() => b.updateWorld().role === 'host', 'Ben takes over');
    b.publishWorld({ ...frame, s: 2, k: 50 });
    // Ana back: Ben already sends frames, he keeps hosting (no ping-pong)
    a.setActive(true);
    await until(() => a.updateWorld().role === 'follower' && a.updateWorld().frame?.w.k === 50, 'Ana follows Ben');
    // Leaving the multiplayer: solo, and no longer online by itself
    a.disconnect(true);
    assert.equal(a.updateWorld().role, 'solo');
    assert.equal(a.getSnapshot().autoConnect, false);
    const again = new MultiplayerService(tabs);
    again.useAccount('ana2', 'Ana');
    assert.equal(again.getSnapshot().autoConnect, false, 'remembered');
    await until(() => b.getSnapshot().inWorld === 0, 'Ben alone');
    assert.equal(b.updateWorld().role, 'solo');
  } finally {
    a.disconnect();
    b.disconnect();
  }
});

await test('maisons en ligne : porte verrouillée ou non, sonnette (une fois par coup), télé vue ensemble (position qui avance)', async () => {
  // checked on the way in
  const { POS_MIN } = await import('../src/multiplayer/protocol');
  const base = { v: PROTOCOL_VERSION, code: friendCode('home-test') };
  const ok = sanitizePresence({ ...base, x: -5331, z: -19436, y: 1950, hm: [12, 1], tv: { i: 'dQw4w9WgXcQ', p: 42.5, s: 1 }, bl: ['ABCD-EFGH.12.1', 'bad', '12.3', 'ABCD-EFGH.12.2'] })!;
  assert.equal(ok.z, -19436, 'Quartier des Cèdres');
  assert.equal(ok.y, 1950, 'the mountain');
  assert.ok(POS_MIN <= -19436);
  assert.deepEqual(ok.hm, [12, 1]);
  assert.deepEqual(ok.tv, { i: 'dQw4w9WgXcQ', p: 42.5, s: 1 });
  assert.deepEqual(ok.bl, ['ABCD-EFGH.12.1', 'ABCD-EFGH.12.2']);
  for (const bad of [[12], [-1, 0], [1.5, 1], 'x', [99999, 0]]) assert.equal(sanitizePresence({ ...base, hm: bad })!.hm, undefined, JSON.stringify(bad));
  for (const bad of [{ i: 'short' }, { i: '<script>xxxx' }, 'dQw4w9WgXcQ', null]) assert.equal(sanitizePresence({ ...base, tv: bad })!.tv, undefined, JSON.stringify(bad));
  assert.equal(sanitizePresence({ ...base, tv: { i: 'dQw4w9WgXcQ', p: 1e9, s: 'x' } })!.tv!.p, 360000);
  assert.equal(sanitizePresence({ ...base, bl: Array(10).fill('ABCD-EFGH.1.1') })!.bl!.length, 4);
  // through the tabs: Alice's home, Bob at her door
  const g = globalThis as unknown as Record<string, unknown>;
  g.window ??= { addEventListener() {}, removeEventListener() {} };
  g.location ??= { protocol: 'file:', host: '' };
  const { MultiplayerService } = await import('../src/multiplayer/service');
  const { LocalTransport } = await import('../src/multiplayer/transports');
  const tabs = async () => new LocalTransport('tenza-test-homes');
  const a = new MultiplayerService(tabs), b = new MultiplayerService(tabs);
  a.useAccount('alice-h', 'Alice');
  b.useAccount('bob-h', 'Bob');
  const bells: string[] = [];
  a.onEvent((e) => e.type === 'doorbell' && bells.push(e.name));
  b.onEvent((e) => e.type === 'doorbell' && bells.push(`B:${e.name}`));
  const ride = (x: number, z: number) => ({ x, y: 0.3, z, h: 0, sp: 0, b: 2, led: '#ff00aa', dc: 'standard', m: 0 as const, rg: 0 as const, pw: 1 as const, hl: 0 as const, od: 0 as const, ult: 0 as const, st: 0, pi: 0, ro: 0 });
  a.publishRide(ride(-5331, -19436));
  b.publishRide(ride(-5330, -19430));
  a.setHome(12, true);
  b.setHome(7, false);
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
    const alice = () => b.remoteHomes().find((h) => h.name === 'Alice');
    await until(() => alice()?.id === 12, 'her home seen');
    assert.equal(alice()!.locked, true);
    assert.equal(alice()!.tv, null);
    assert.equal(alice()!.code, a.getSnapshot().me.code);
    a.setHome(12, false);
    await until(() => alice()?.locked === false, 'unlocked');
    // her TV: the video, its position going on while it plays, paused
    a.setTv({ id: 'dQw4w9WgXcQ', time: 30, playing: true });
    await until(() => alice()?.tv?.id === 'dQw4w9WgXcQ', 'her TV seen');
    const t0 = alice()!.tv!.time;
    assert.ok(t0 >= 30 && t0 < 31.5, `position ${t0}`);
    await new Promise((r) => setTimeout(r, 600));
    assert.ok(alice()!.tv!.time > t0 + 0.4, 'the position goes on');
    a.setTv({ id: 'dQw4w9WgXcQ', time: 31, playing: false });
    await until(() => alice()?.tv?.playing === false, 'paused');
    const p0 = alice()!.tv!.time;
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(alice()!.tv!.time, p0, 'paused: it stays');
    a.setTv(null);
    await until(() => alice()?.tv === null, 'TV off');
    // the doorbell: Alice hears Bob ring, once per ring; a ring at another code's home 12 is not hers
    b.ring('WXYZ-2345', 12);
    await new Promise((r) => setTimeout(r, 300));
    assert.deepEqual(bells, []);
    b.ring(a.getSnapshot().me.code, 12);
    await until(() => bells.length === 1, 'rang');
    assert.deepEqual(bells, ['Bob']);
    b.publishRide(ride(-5330, -19431));
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(bells.length, 1, 'once per ring');
    b.ring(a.getSnapshot().me.code, 12);
    await until(() => bells.length === 2, 'rang again');
    b.ring('ZZZZ-ZZZZ', 12); // (not a friend code: nothing sent)
  } finally {
    a.disconnect();
    b.disconnect();
  }
});

console.log(`\n${passed} réussis, ${failures.length} échoués`);
if (failures.length) process.exit(1);
