// The phone's own battery (npm test): empty in 2 game days, charged only on
// the hoverboard (2 game hours for a full charge, and only while the board has
// battery left), notices at 20 %, 5 %, empty and full; the HUD / status bar
// values; kept in the save; game time drives it (a midnight wrap counts);
// put on the board only when it is stopped, lying on the deck in 3D.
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
const THREE = await import('three');
const { BoardMesh } = await import('../src/game/engine/BoardMesh');
const { DEFAULT_RULE, deckSpot } = await import('../src/game/engine/DeckSpot');
const { PHONE_SCALE, PHONE_SIZE } = await import('../src/game/engine/PhoneModel');
const { ESKATE_ID } = await import('../src/data/eskate');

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
test('put on the board only when it is stopped', () => {
  const riding = { isMounted: true, nearbyInteraction: null };
  assert.equal(pb.canDockPhone(riding, 0), true);
  assert.equal(pb.canDockPhone(riding, 0.6), true, 'a creep under 1 km/h counts as stopped');
  assert.equal(pb.canDockPhone(riding, 1), false);
  assert.equal(pb.canDockPhone(riding, 45), false);
  assert.equal(pb.canDockPhone(riding, -8), false, 'going backwards too');
  assert.equal(pb.dockPhoneBlock(riding, 30), 'moving');
  assert.equal(pb.dockPhoneBlock({ isMounted: false, nearbyInteraction: null }, 0), 'far');
  assert.equal(pb.dockPhoneBlock(riding, 0), null);
  for (const l of ['fr', 'en', 'es'] as const) for (const k of ['phone_dock_moving', 'phone_dock_moving_short', 'phone_dead_moving']) assert.ok(CODES_TRANSLATIONS[l][k], `${l} ${k}`);
});
test('the phone lies on the deck, in front of the feet (code-built deck and e-skate)', () => {
  // (a minimal document while the boards are built: their glows and decals are drawn on canvases)
  const ctx2d: object = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? () => ({ width: 10 }) : () => ctx2d), set: () => true });
  const el = () => ({ width: 1, height: 1, getContext: () => ctx2d, style: {}, addEventListener: () => {}, removeEventListener: () => {}, setAttribute: () => {} });
  const g = globalThis as unknown as { document?: unknown };
  g.document = { createElement: el, createElementNS: () => el(), baseURI: 'http://localhost/' };
  try { deckSpotsOnBoards(); } finally { delete g.document; }
});
function deckSpotsOnBoards() {
  // (the rule's size is the phone's, as it is drawn)
  assert.ok(Math.abs(DEFAULT_RULE.half.w - (PHONE_SIZE.w * PHONE_SCALE) / 2) < 0.002 && Math.abs(DEFAULT_RULE.half.l - (PHONE_SIZE.h * PHONE_SCALE) / 2) < 0.002, 'the phone\'s size');
  for (const boardId of [1, 5, ESKATE_ID]) {
    const bm = new BoardMesh(false);
    bm.update({
      time: 0, dt: 0.016, boardId, bodyColor: 0x222222, bodyMetal: 0.5, bodyRough: 0.5, decal: 'standard', ledColor: new THREE.Color(0x00e0ff),
      animatedLed: false, lowBattery: false, powered: true, mounted: true, ragdoll: false, speed: 0, speedRatio: 0, overdrive: false,
      headlightOn: false, headlightColor: '#ffffff', isUltimate: false, groundOffset: 0.3, yawRate: 0,
    });
    // (tilted, as when riding: the spot is in the board's own space)
    bm.group.rotation.set(0.1, 1.2, -0.15);
    const spot = deckSpot(bm.group);
    assert.ok(spot, `board ${boardId}: a spot`);
    const half = spot!.across ? DEFAULT_RULE.half.w : DEFAULT_RULE.half.l;
    assert.ok(spot!.pos.z - half >= DEFAULT_RULE.frontFoot!, `board ${boardId}: in front of the front foot (z ${spot!.pos.z.toFixed(2)}, ${spot!.across ? 'across' : 'lengthwise'})`);
    assert.ok(Math.abs(spot!.pos.x) < 0.01, `board ${boardId}: in the middle`);
    assert.ok(spot!.pos.y > -0.1 && spot!.pos.y < 0.3, `board ${boardId}: on the deck (y ${spot!.pos.y.toFixed(3)})`);
    assert.ok(spot!.normal.y > 0.8, `board ${boardId}: a flat surface`);
  }
}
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
