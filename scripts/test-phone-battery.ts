// The phone's own battery (npm test): empty in 2 game days, charged only on
// the hoverboard (2 game hours for a full charge, and only while the board has
// battery left), notices at 20 %, 5 %, empty and full; the HUD / status bar
// values; kept in the save; game time drives it (a midnight wrap counts).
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

const pb = await import('../src/systems/phoneBattery');
const { createDefaultGameState, extractPersisted } = await import('../src/systems/SaveSystem');
const { CODES_TRANSLATIONS } = await import('../src/utils/i18n_codes');

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) {
  try { fn(); passed++; console.log(`  ✓ ${name}`); } catch (e) { failures.push(name); console.log(`  ✗ ${name}\n    ${(e as Error).message}`); }
}
const base = () => ({ ...createDefaultGameState(), phoneBattery: 100, phoneDocked: false, currentBatteryKm: 10 });

console.log('Batterie du téléphone');
test('full to empty in 2 game days (48 game hours)', () => {
  let s = base();
  for (let h = 0; h < 47; h++) s = { ...s, phoneBattery: pb.phoneBatteryStep(s, 1).pct };
  assert.ok(s.phoneBattery! > 0 && s.phoneBattery! < 3, `${s.phoneBattery}`);
  const last = pb.phoneBatteryStep(s, 1);
  assert.equal(last.pct, 0);
  assert.equal(last.event, 'empty');
  assert.equal(pb.phoneBatteryOf({ phoneBattery: undefined }), 100, 'a new phone is full');
});
test('notices at 20 % and 5 % on the way down', () => {
  assert.equal(pb.phoneBatteryStep({ ...base(), phoneBattery: 20.5 }, 0.5).event, 'low20');
  assert.equal(pb.phoneBatteryStep({ ...base(), phoneBattery: 5.5 }, 0.5).event, 'low5');
  assert.equal(pb.phoneBatteryStep({ ...base(), phoneBattery: 50 }, 0.5).event, null);
});
test('charged only on the hoverboard, while the board has battery', () => {
  const docked = { ...base(), phoneBattery: 0, phoneDocked: true };
  assert.equal(pb.phoneBatteryStep(docked, 1).pct, 50);
  let s = docked;
  for (let i = 0; i < 4; i++) s = { ...s, phoneBattery: pb.phoneBatteryStep(s, 0.5).pct };
  assert.equal(s.phoneBattery, 100);
  assert.equal(pb.phoneBatteryStep({ ...docked, phoneBattery: 90 }, 1).event, 'full');
  assert.ok(pb.phoneBatteryStep({ ...docked, phoneBattery: 50, currentBatteryKm: 0 }, 1).pct < 50, 'an empty board does not charge it');
  assert.ok(pb.phoneBatteryStep({ ...base(), phoneBattery: 50 }, 1).pct < 50, 'in the pocket it runs down');
});
test('put on the board only when riding it or next to it', () => {
  assert.equal(pb.canDockPhone({ isMounted: true, nearbyInteraction: null }), true);
  assert.equal(pb.canDockPhone({ isMounted: false, nearbyInteraction: { kind: 'board', label: '' } }), true);
  assert.equal(pb.canDockPhone({ isMounted: false, nearbyInteraction: null }), false);
});
test('status bar: its own %, low under 15 %, a bolt while charging; kept in the save', () => {
  const st = pb.phoneStatusBattery({ ...base(), phoneBattery: 12.4, phoneDocked: true });
  assert.deepEqual(st, { pct: 12, low: true, charging: true });
  const p = extractPersisted({ ...base(), phoneBattery: 42, phoneDocked: true });
  assert.equal(p.phoneBattery, 42);
  assert.equal(p.phoneDocked, true);
  for (const l of ['fr', 'en', 'es'] as const) for (const k of ['phone_dock', 'phone_dead_title', 'n_phone_empty', 'n_phone_full', 'n_phone_low20', 'n_phone_low5', 'n_phone_docked']) assert.ok(CODES_TRANSLATIONS[l][k], `${l} ${k}`);
});

console.log(`\n${passed} réussis, ${failures.length} échoués`);
if (failures.length) process.exit(1);
