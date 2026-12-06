// The account statement (npm test): every money move written with its date,
// time, game day, kind, label (the notice shown with it) and balance; ride
// earnings put together; loads of a whole save not written; the older
// insurance records shown too; lines grouped by day; kept in the save.
import assert from 'node:assert/strict';
import type { GameState } from '../src/types';

const mem = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
  key: (i: number) => [...mem.keys()][i] ?? null,
  get length() { return mem.size; },
} as Storage;

const { recordMoney, statement, byDay, totals, RIDE_MERGE_MS } = await import('../src/systems/moneyLog');
const { createDefaultGameState, extractPersisted } = await import('../src/systems/SaveSystem');
const { buyHoverboard, notify } = await import('../src/systems/GameRules');
const { CODES_TRANSLATIONS } = await import('../src/utils/i18n_codes');

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) {
  try { fn(); passed++; console.log(`  ✓ ${name}`); } catch (e) { failures.push(name); console.log(`  ✗ ${name}\n    ${(e as Error).message}`); }
}
const T0 = new Date(2026, 11, 6, 20, 41, 12).getTime();
const base = (): GameState => ({ ...createDefaultGameState(), money: 1000, currentInGameDay: 3, moneyLog: [] });

console.log('Relevé de compte');
test('a purchase: amount, balance, kind, label from its notice, date and game day', () => {
  const s = base();
  const r = buyHoverboard(s, 1);
  assert.ok(r.ok && 'state' in r);
  if (!('state' in r)) return;
  const bought = notify(r.state, '✅ Achat : Tenza Rolars', 'success');
  const next = recordMoney(s, bought, T0);
  const l = next.moneyLog![0];
  assert.equal(l.amount, Math.round((bought.money - 1000) * 100) / 100);
  assert.ok(l.amount < 0);
  assert.equal(l.balance, bought.money);
  assert.equal(l.kind, 'purchase');
  assert.equal(l.label, 'Achat : Tenza Rolars');
  assert.equal(l.at, T0);
  assert.equal(l.day, 3);
});
test('nothing written when the money does not move, or a whole save comes in', () => {
  const s = base();
  assert.equal(recordMoney(s, { ...s, weather: 'rain' } as typeof s, T0).moneyLog, s.moneyLog);
  const other = { ...s, money: 5, currentUserAccount: 'Autre' };
  assert.equal(recordMoney(s, other, T0).moneyLog, s.moneyLog);
  const cloud = { ...s, money: 99999, moneyLog: [] };
  assert.equal(recordMoney(s, cloud, T0).moneyLog!.length, 0);
});
test('ride earnings: one line per ride, growing', () => {
  let s = base();
  for (let i = 0; i < 5; i++) {
    const next = { ...s, money: s.money + 2, playerPosition: { x: i, y: 0, z: 0 } };
    s = recordMoney(s, next, T0 + i * 10_000);
  }
  assert.equal(s.moneyLog!.length, 1);
  assert.equal(s.moneyLog![0].kind, 'ride');
  assert.equal(s.moneyLog![0].amount, 10);
  const later = recordMoney(s, { ...s, money: s.money + 2, playerPosition: { x: 99, y: 0, z: 0 } }, T0 + 40_000 + RIDE_MERGE_MS + 1);
  assert.equal(later.moneyLog!.length, 2, 'a new ride later');
});
test('codes, gifts from the team, insurance: their kind', () => {
  const s = base();
  assert.equal(recordMoney(s, { ...s, money: 271000, redeemedCodes: ['NEW-YEAR'] }, T0).moneyLog![0].kind, 'code');
  assert.equal(recordMoney(s, notify({ ...s, money: 151670 }, '🎁 Cadeau de l’équipe TENZA : 150 670 $'), T0).moneyLog![0].kind, 'admin');
  const ins = { ...s, money: 990, subscriptionPaymentHistory: [{ id: 'pay_1765050000000_ab12', day: 3, dateStr: '', planName: 'Basic', amount: 10, status: 'renewed' as const }] };
  assert.equal(recordMoney(s, ins, T0).moneyLog![0].kind, 'insurance');
});
test('the statement: older insurance records too, newest first, grouped by day, totals', () => {
  const older = [{ id: 'pay_1764000000000_zz99', day: 1, dateStr: '', planName: 'Confort', amount: 25.5, status: 'renewed' as const }];
  const log = [{ id: 'a', at: T0, day: 3, amount: -100, balance: 900, kind: 'purchase' as const, label: 'x' }, { id: 'b', at: T0 - 86400000, day: 2, amount: 50, balance: 1000, kind: 'income' as const, label: 'y' }];
  const st = statement(log, older);
  assert.deepEqual(st.map((l) => l.id), ['a', 'b', 'ins_pay_1764000000000_zz99']);
  assert.equal(st[2].amount, -25.5);
  const days = byDay(st);
  assert.equal(days.length, 3);
  assert.equal(days[0].lines[0].id, 'a');
  assert.deepEqual(totals(st), { in: 50, out: 125.5 });
});
test('kept in the save; texts in FR / EN / ES', () => {
  const b = base();
  const s = recordMoney(b, { ...b, money: 1200, playerPosition: { x: 1, y: 0, z: 0 } }, T0);
  assert.equal(extractPersisted(s).moneyLog!.length, 1);
  for (const l of ['fr', 'en', 'es'] as const) for (const k of ['stm_tab', 'stm_balance', 'stm_receipt', 'stm_kind_ride', 'stm_kind_admin', 'stm_today', 'stm_game_day']) assert.ok(CODES_TRANSLATIONS[l][k], `${l} ${k}`);
});

console.log(`\n${passed} réussis, ${failures.length} échoués`);
if (failures.length) process.exit(1);
