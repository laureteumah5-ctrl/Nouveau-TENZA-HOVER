// Exchanges between players (npm test): the server's gift mailbox (proof of
// who is who, handed out once), what the giver pays, what a received gift
// does, and the gifted insurance paying the recipient's periods (in play and
// while away), then ending or giving the way back to their own insurance.
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';

// Minimal localStorage for Node (debit history of the insurance)
const mem = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
  key: (i: number) => [...mem.keys()][i] ?? null,
  get length() { return mem.size; },
} as Storage;

const { attachGifts, FileGiftStore } = await import('../server/gifts');
const { friendCode } = await import('../src/multiplayer/protocol');
const gifts = await import('../src/systems/Gifts');
const { createDefaultGameState, sanitizeGameState } = await import('../src/systems/SaveSystem');
const { processSubscriptionPlayTimeTick, processOfflineSubscriptionCheck, INSURANCE_PLANS } = await import('../src/utils/subscriptions');
const { getHoverboard } = await import('../src/data/hoverboards');
type GS = import('../src/types').GameState;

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

console.log('Échanges entre joueurs');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenza-gifts-'));
const app = express();
attachGifts(app, Promise.resolve({ store: new FileGiftStore(dir), why: 'file' }));
const server = http.createServer(app);
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
const post = async (p: string, body: unknown) => {
  const r = await fetch(`${base}/api/gifts${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { status: r.status, cors: r.headers.get('access-control-allow-origin'), json: (await r.json().catch(() => ({}))) as Record<string, unknown> };
};

// Two players of the site (codes made from their secret ids) and one from claude.ai
const alicePid = 'pid-alice-0001-secret';
const alice = { code: friendCode(alicePid), name: 'Alice', key: 'k'.repeat(24) + 'alice', pid: alicePid };
const bobPid = 'pid-bob-0002-secret';
const bob = { code: friendCode(bobPid), name: 'Bob', key: 'k'.repeat(24) + 'bob00', pid: bobPid };
const claude = { code: friendCode('u:user-123'), name: 'Cleo', key: 'c'.repeat(30) };

try {
  await test('boîte aux cadeaux : envoi, retrait une seule fois, même si le destinataire était hors ligne', async () => {
    const sent = await post('/send', { from: alice, to: bob.code, gift: { kind: 'money', amount: 2500 }, paid: 2500 });
    assert.equal(sent.status, 201, JSON.stringify(sent.json));
    assert.equal(sent.cors, '*', 'open to every copy of the game');
    await post('/send', { from: alice, to: bob.code, gift: { kind: 'board', boardId: 3 }, paid: 355.68 });
    const got = await post('/claim', bob);
    assert.equal(got.status, 200);
    const list = got.json.gifts as { from: { name: string; code: string }; gift: { kind: string } }[];
    assert.deepEqual(list.map((g) => g.gift.kind), ['money', 'board']);
    assert.equal(list[0].from.name, 'Alice');
    assert.equal(list[0].from.code, alice.code);
    assert.deepEqual((await post('/claim', bob)).json.gifts, [], 'handed out once');
  });

  await test('boîte aux cadeaux : seul le propriétaire du code envoie et retire (clé, identifiant du site)', async () => {
    // Claude.ai player: the first key used ties the code
    assert.equal((await post('/claim', claude)).status, 200);
    await post('/send', { from: alice, to: claude.code, gift: { kind: 'money', amount: 10 }, paid: 10 });
    // Someone else knowing the code (and even the claude.ai id) cannot take them
    assert.equal((await post('/claim', { code: claude.code, key: 'x'.repeat(30), pid: 'u:user-123' })).status, 401);
    assert.equal((await post('/send', { from: { ...claude, key: 'y'.repeat(30) }, to: bob.code, gift: { kind: 'money', amount: 5 }, paid: 5 })).status, 401, 'cannot send as someone else');
    assert.equal(((await post('/claim', claude)).json.gifts as unknown[]).length, 1);
    // Site player on a new device (new key): the secret id proves the code again
    assert.equal((await post('/claim', { ...bob, key: 'n'.repeat(30) })).status, 200);
    assert.equal((await post('/claim', { code: bob.code, key: bob.key })).status, 401, 'the old key no longer works');
  });

  await test('boîte aux cadeaux : cadeaux non valables refusés (soi-même, montant, planche de départ, durée)', async () => {
    const bad = [
      { to: alice.code, gift: { kind: 'money', amount: 10 } },
      { to: bob.code, gift: { kind: 'money', amount: 0 } },
      { to: bob.code, gift: { kind: 'money', amount: 5_000_000 } },
      { to: bob.code, gift: { kind: 'board', boardId: 0 } },
      { to: bob.code, gift: { kind: 'insurance', tier: 'elite', periods: 500 } },
      { to: bob.code, gift: { kind: 'insurance', tier: 'gold', periods: 2 } },
      { to: 'nope', gift: { kind: 'money', amount: 10 } },
    ];
    for (const b of bad) assert.equal((await post('/send', { from: alice, paid: 10, ...b })).status, 400, JSON.stringify(b));
  });

  await test('ce que paie celui qui offre : argent, planche au prix boutique (réductions comprises), assurance × durée', () => {
    const s = { ...createDefaultGameState(), money: 100_000 };
    assert.equal(gifts.giftCost(s, { kind: 'money', amount: 1234 }), 1234);
    const plan = INSURANCE_PLANS.confort;
    assert.equal(gifts.giftCost(s, { kind: 'insurance', tier: 'confort', periods: 4 }), Math.round(plan.totalCostTtc * 4 * 100) / 100);
    const boardPrice = gifts.giftCost(s, { kind: 'board', boardId: 3 });
    assert.ok(boardPrice > getHoverboard(3).price, 'taxes included');
    const elite = gifts.giftCost({ ...s, subscriptionTier: 'elite' }, { kind: 'board', boardId: 3 });
    assert.ok(elite < boardPrice, 'the giver’s own insurance discount applies');
    assert.equal(gifts.checkGift({ ...s, money: 10 }, { kind: 'money', amount: 50 }), 'funds');
    assert.equal(gifts.checkGift({ ...s, loan: { amount: 5000 } as never }, { kind: 'money', amount: 50 }), 'loan');
    assert.equal(gifts.checkGift(s, { kind: 'board', boardId: 0 }), 'invalid');
    const paid = gifts.payForGift(s, { kind: 'money', amount: 1234 }, 'Bob');
    assert.equal(paid.money, 100_000 - 1234);
    assert.equal(paid.giftLog![0].dir, 'out');
    assert.equal(paid.giftLog![0].who, 'Bob');
  });

  const gift = (g: import('../src/multiplayer/giftProtocol').GiftContent, paid = 0): import('../src/multiplayer/giftProtocol').Gift => ({
    id: `g${Math.random()}`, from: { code: alice.code, name: 'Alice' }, to: bob.code, at: Date.now(), gift: g, paid,
  });

  await test('cadeau reçu : argent, hoverboard (ou sa valeur s’il est déjà là), notification avec le nom du donneur', () => {
    let s: GS = { ...createDefaultGameState(), money: 100 };
    let r = gifts.receiveGift(s, gift({ kind: 'money', amount: 900 }));
    assert.equal(r.state.money, 1000);
    assert.equal(r.key, 'n_gift_received');
    assert.equal(r.params.name, 'Alice');
    s = r.state;
    r = gifts.receiveGift(s, gift({ kind: 'board', boardId: 5 }, 800));
    assert.ok(r.state.ownedHoverboardIds.includes(5));
    assert.equal(r.state.money, 1000, 'free for the recipient');
    assert.equal(r.state.hoverboardBatteries![5], getHoverboard(5).autonomyKm);
    r = gifts.receiveGift(r.state, gift({ kind: 'board', boardId: 5 }, 800));
    assert.equal(r.key, 'n_gift_board_owned');
    assert.equal(r.state.money, 1800);
    assert.equal(r.state.giftLog!.length, 3);
    assert.equal(r.state.giftLog![0].dir, 'in');
  });

  await test('assurance offerte : payée période après période (0 $ pour le destinataire), puis elle s’arrête', () => {
    let s: GS = { ...createDefaultGameState(), money: 500, subscriptionTier: null, subscriptionPlayTimeMinutes: 100 };
    s = gifts.receiveGift(s, gift({ kind: 'insurance', tier: 'elite', periods: 3 })).state;
    assert.equal(s.subscriptionTier, 'elite', 'starts now');
    assert.equal(s.subscriptionGifts![0].periods, 2, 'first period being played');
    // 30 min of play: period 2 paid by the gift, then period 3
    for (let k = 0; k < 2; k++) {
      s = processSubscriptionPlayTimeTick(s, 30 * 60 + 1);
      assert.equal(s.subscriptionTier, 'elite');
      assert.equal(s.money, 500, 'nothing paid by the recipient');
      assert.equal(s.subscriptionPaymentHistory![0].status, 'gift');
    }
    // Then over: no insurance, nothing taken
    s = processSubscriptionPlayTimeTick(s, 30 * 60 + 1);
    assert.equal(s.subscriptionTier, null);
    assert.equal(s.money, 500);
    assert.match(s.subscriptionNoticeToast || '', /Alice/);
  });

  await test('assurance offerte : ensuite, retour à la propre assurance du destinataire (payée par lui)', () => {
    let s: GS = { ...createDefaultGameState(), money: 500, subscriptionTier: 'basic' as const, subscriptionPlayTimeMinutes: 0, subscriptionNextPaymentTimeMin: 30 };
    s = gifts.receiveGift(s, gift({ kind: 'insurance', tier: 'elite', periods: 1 })).state;
    assert.equal(s.subscriptionTier, 'elite');
    assert.equal(s.subscriptionAfterGift, 'basic');
    s = processSubscriptionPlayTimeTick(s, 30 * 60 + 1);
    assert.equal(s.subscriptionTier, 'basic', 'own plan back');
    assert.equal(Math.round(s.money * 100) / 100, Math.round((500 - INSURANCE_PLANS.basic.totalCostTtc) * 100) / 100, 'billed as usual');
    // Same plan as the rider's own: the next periods are free
    let t2: GS = { ...createDefaultGameState(), money: 500, subscriptionTier: 'confort' as const, subscriptionPlayTimeMinutes: 0, subscriptionNextPaymentTimeMin: 30 };
    t2 = gifts.receiveGift(t2, gift({ kind: 'insurance', tier: 'confort', periods: 2 })).state;
    t2 = processSubscriptionPlayTimeTick(t2, 30 * 60 + 1);
    t2 = processSubscriptionPlayTimeTick(t2, 30 * 60 + 1);
    assert.equal(t2.money, 500);
    t2 = processSubscriptionPlayTimeTick(t2, 30 * 60 + 1);
    assert.equal(t2.subscriptionTier, 'confort');
    assert.ok(t2.money < 500, 'then the rider pays again');
  });

  await test('assurance offerte : paie aussi pendant l’absence (hors ligne), gardée dans la sauvegarde', () => {
    let s: GS = { ...createDefaultGameState(), money: 50, subscriptionTier: null, subscriptionPlayTimeMinutes: 0 };
    s = gifts.receiveGift(s, gift({ kind: 'insurance', tier: 'basic', periods: 5 })).state;
    // Away 15 days: 2 cycles of 7 days, both paid by the gift
    s = processOfflineSubscriptionCheck({ ...s, lastActiveTimestamp: Date.now() - 15 * 24 * 3600 * 1000 });
    assert.equal(s.subscriptionTier, 'basic');
    assert.equal(s.money, 50);
    assert.equal(s.subscriptionGifts![0].periods, 2);
    const again = sanitizeGameState(JSON.parse(JSON.stringify(s)));
    assert.deepEqual(again.subscriptionGifts, s.subscriptionGifts);
    assert.equal(again.giftLog!.length, 1);
  });
} finally {
  await new Promise((r) => setTimeout(r, 400));
  await new Promise((r) => server.close(r));
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log(`\n${passed} réussis, ${failures.length} échoués`);
if (failures.length) process.exit(1);
