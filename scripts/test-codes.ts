// Reward codes (npm test): written any way (accents, capitals, spaces),
// NOËL = the TENZA NOËL 2026 board free from Christmas week (21 December
// 2026), never twice, not used when the board is already owned;
// NEW-YEAR = everything that can be bought, taxes in, rounded up to 10 000 $;
// each code once per save, kept in the save; every code expires after 11
// January 2027.
import assert from 'node:assert/strict';

const mem = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
  key: (i: number) => [...mem.keys()][i] ?? null,
  get length() { return mem.size; },
} as Storage;

const { normalizeCode, redeemCode, newYearReward, shopTotalBeforeTax } = await import('../src/systems/Codes');
const { createDefaultGameState, extractPersisted, loadGame, saveGame } = await import('../src/systems/SaveSystem');
const { NOEL_ID } = await import('../src/data/noel');
const { TAX_RATE } = await import('../src/utils/subscriptions');
const { CODES_TRANSLATIONS } = await import('../src/utils/i18n_codes');
const { PHONE_APP_IDS } = await import('../src/systems/Phone');
const { adminList, isAdminName } = await import('../src/systems/admins');

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) {
  try { fn(); passed++; console.log(`  ✓ ${name}`); } catch (e) { failures.push(name); console.log(`  ✗ ${name}\n    ${(e as Error).message}`); }
}
const XMAS = new Date(2026, 11, 24, 18);
console.log('Codes');

test('a code is read whatever its accents, capitals or spaces', () => {
  for (const c of ['Noël', 'noel', ' NOËL ', 'noël']) assert.equal(normalizeCode(c), 'NOEL', c);
  for (const c of ['New-Year', 'new year', 'NEW_YEAR', 'newyear'.replace('wy', 'w-y')]) assert.equal(normalizeCode(c), 'NEW-YEAR', c);
});

test('NOËL: the board free from Christmas week, not before, not after 11 January 2027', () => {
  const s = { ...createDefaultGameState(), money: 10 };
  const ok = redeemCode(s, 'Noël', XMAS);
  assert.ok(ok.ok && 'state' in ok);
  if (!('state' in ok)) return;
  assert.ok(ok.state.ownedHoverboardIds.includes(NOEL_ID));
  assert.equal(ok.state.money, 10, 'free');
  assert.deepEqual(ok.state.redeemedCodes, ['NOEL']);
  assert.equal(ok.state.equippedHoverboardId, s.equippedHoverboardId, 'not equipped by itself');
  assert.deepEqual(redeemCode(ok.state, 'noel', XMAS), { ok: false, reason: 'used' });
  assert.deepEqual(redeemCode(s, 'noel', new Date(2026, 11, 20, 23, 59)), { ok: false, reason: 'notYet' });
  assert.ok(redeemCode(s, 'noel', new Date(2026, 11, 21, 0, 0)).ok);
  assert.ok(redeemCode(s, 'noel', new Date(2026, 11, 28, 12)).ok);
  assert.ok(redeemCode(s, 'noel', new Date(2027, 0, 11, 23, 59)).ok);
  assert.deepEqual(redeemCode(s, 'noel', new Date(2027, 0, 12, 0, 0)), { ok: false, reason: 'expired' });
  const owner = { ...s, ownedHoverboardIds: [...s.ownedHoverboardIds, NOEL_ID] };
  assert.deepEqual(redeemCode(owner, 'noel', XMAS), { ok: false, reason: 'owned' });
});

test('NEW-YEAR: everything buyable, taxes in, rounded up to 10 000 $, once', () => {
  const total = shopTotalBeforeTax();
  assert.ok(total > 200_000, `total ${total}`);
  const reward = newYearReward();
  assert.equal(reward % 10_000, 0);
  assert.ok(reward >= total * (1 + TAX_RATE) && reward < total * (1 + TAX_RATE) + 10_000);
  const s = { ...createDefaultGameState(), money: 500 };
  const r = redeemCode(s, 'New-Year', new Date(2026, 5, 1));
  assert.ok('state' in r);
  if (!('state' in r)) return;
  assert.equal(r.state.money, 500 + reward);
  assert.deepEqual(redeemCode(r.state, 'NEW YEAR'), { ok: false, reason: 'used' });
  assert.ok(redeemCode(s, 'new-year', new Date(2027, 0, 11, 23, 59)).ok);
  assert.deepEqual(redeemCode(s, 'new-year', new Date(2027, 0, 12, 0, 0)), { ok: false, reason: 'expired' });
});

test('unknown / empty codes; the used codes kept in the save', () => {
  const s = createDefaultGameState();
  assert.deepEqual(redeemCode(s, 'HELLO', XMAS), { ok: false, reason: 'unknown' });
  assert.deepEqual(redeemCode(s, '   '), { ok: false, reason: 'empty' });
  const r = redeemCode(s, 'new-year', XMAS);
  assert.ok('state' in r);
  if (!('state' in r)) return;
  assert.deepEqual(extractPersisted(r.state).redeemedCodes, ['NEW-YEAR']);
  saveGame(r.state);
  assert.deepEqual(loadGame(r.state.currentUserAccount).state.redeemedCodes, ['NEW-YEAR']);
});

test('the « Codes » app is on the phone; texts in FR / EN / ES', () => {
  assert.ok((PHONE_APP_IDS as readonly string[]).includes('codes'));
  for (const l of ['fr', 'en', 'es'] as const)
    for (const k of ['code_err_unknown', 'code_err_used', 'code_err_notYet', 'code_err_expired', 'code_err_owned', 'code_err_empty', 'code_ok_board', 'code_ok_money', 'grant_received', 'app_d_codes'])
      assert.ok(CODES_TRANSLATIONS[l][k], `${l} ${k}`);
});

test('administrator accounts: SEVY-Creator by default, any case or accents; ADMIN_ACCOUNTS replaces the list', () => {
  assert.ok(isAdminName('SEVY-Creator') && isAdminName('sevy-creator') && isAdminName(' Sévy-CREATOR '));
  assert.equal(isAdminName('Laure'), false);
  assert.equal(isAdminName(null), false);
  assert.deepEqual(adminList('Alice, bob '), ['alice', 'bob']);
  assert.deepEqual(adminList(''), ['sevy-creator']);
  assert.ok((PHONE_APP_IDS as readonly string[]).includes('admin'));
  for (const l of ['fr', 'en', 'es'] as const) for (const k of ['app_d_admin', 'adm_give', 'adm_err_denied', 'adm_need_online']) assert.ok(CODES_TRANSLATIONS[l][k], `${l} ${k}`);
});

console.log(`\n${passed} réussis, ${failures.length} échoués`);
if (failures.length) process.exit(1);
